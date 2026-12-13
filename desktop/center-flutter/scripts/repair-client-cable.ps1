#Requires -Version 5.1
param([switch]$CheckOnly, [switch]$AddCableAddress)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# The packager installs this helper under exactly one role-specific name.
$role = switch ($MyInvocation.MyCommand.Name) {
    'repair-host-cable.ps1' { 'host' }
    'repair-client-cable.ps1' { 'client' }
    default { exit 10 }
}
$address = if ($role -eq 'host') { '10.77.0.10' } else { '10.77.0.1' }
try {
    $manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'build-manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.role -ne $role) { exit 10 }
    $wired = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceType -eq 6 })
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4)
    # Never guess between adapters. An existing target identifies its own cable.
    $configured = @($addresses | Where-Object { $_.IPAddress -eq $address })
    if ($configured.Count -gt 1) { exit 32 }
    if ($configured.Count -eq 1) {
        $wired = @($wired | Where-Object { $_.ifIndex -eq $configured[0].InterfaceIndex })
    }
    if ($wired.Count -gt 1) {
        $unused = @($wired | Where-Object {
            $candidate = $_.ifIndex
            @($addresses | Where-Object { $_.InterfaceIndex -eq $candidate -and $_.IPAddress -notlike '169.254.*' }).Count -eq 0
        })
        if ($unused.Count -ne 1) { exit 37 }
        $wired = $unused
    }
    if ($wired.Count -eq 0) { exit 31 }
    $index = $wired[0].ifIndex
    $local = @($addresses | Where-Object { $_.InterfaceIndex -eq $index })
    $target = @($local | Where-Object { $_.IPAddress -eq $address })
    if ($target.Count -eq 1 -and $target[0].PrefixLength -eq 22 -and $target[0].AddressState -eq 'Preferred') { exit 0 }
    $configuration = Get-NetIPConfiguration -InterfaceIndex $index
    $dhcp = (Get-NetIPInterface -InterfaceIndex $index -AddressFamily IPv4).Dhcp
    $other = @($local | Where-Object { $_.IPAddress -ne $address -and $_.IPAddress -notlike '169.254.*' })
    if ($configuration.IPv4DefaultGateway -or $other.Count) {
        # A separate, explicit direct-link choice can retain the old static
        # host IP. Never disable an active lease or replace a default route.
        if ($role -ne 'host' -or $target.Count -ne 0 -or $dhcp -ne 'Disabled' -or
            $other.Count -ne 1 -or $other[0].PrefixOrigin -ne 'Manual' -or
            $other[0].IPAddress -ne '192.168.99.2' -or $other[0].PrefixLength -ne 24 -or
            @($addresses | Where-Object { $_.IPAddress -like '10.77.*' }).Count) { exit 32 }
        if (-not $AddCableAddress) { exit 35 }
    }
    if ($target.Count -gt 1 -or ($target.Count -and $target[0].AddressState -eq 'Duplicate')) { exit 33 }
    if ($CheckOnly) { exit 15 }
    $current = $null
    $created = $false
    $changedPrefix = $false
    try {
        if ($target.Count -eq 0) {
            New-NetIPAddress -InterfaceIndex $index -AddressFamily IPv4 -IPAddress $address -PrefixLength 22 | Out-Null
            $created = $true
        } elseif ($target[0].PrefixLength -ne 22) {
            Set-NetIPAddress -InputObject $target[0] -PrefixLength 22
            $changedPrefix = $true
        }
        for ($n = 0; $n -lt 20; $n++) {
            $current = Get-NetIPAddress -InterfaceIndex $index -IPAddress $address -AddressFamily IPv4
            if ($current.AddressState -eq 'Preferred' -and $current.PrefixLength -eq 22) { exit 0 }
            if ($current.AddressState -eq 'Duplicate') { break }
            Start-Sleep -Milliseconds 300
        }
    } finally {
        if (-not ($current -and $current.AddressState -eq 'Preferred' -and $current.PrefixLength -eq 22)) {
            if ($created) { Remove-NetIPAddress -InterfaceIndex $index -IPAddress $address -Confirm:$false }
            if ($changedPrefix) { Set-NetIPAddress -InterfaceIndex $index -IPAddress $address -PrefixLength $target[0].PrefixLength }
            if ($created -and $dhcp -eq 'Enabled') { Set-NetIPInterface -InterfaceIndex $index -AddressFamily IPv4 -Dhcp Enabled }
        }
    }
    exit 33
} catch { exit 34 }
