#Requires -Version 5.1
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$address = '10.77.0.1'
try {
    $manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'build-manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.role -ne 'client') { exit 10 }
    $wired = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceType -eq 6 })
    if ($wired.Count -ne 1) { exit 31 }
    $index = $wired[0].ifIndex
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4)
    $local = @($addresses | Where-Object { $_.InterfaceIndex -eq $index })
    if (@($addresses | Where-Object { $_.IPAddress -eq $address -and $_.InterfaceIndex -ne $index }).Count) { exit 32 }
    $target = @($local | Where-Object { $_.IPAddress -eq $address })
    if ($target.Count -eq 1 -and $target[0].PrefixLength -eq 22 -and $target[0].AddressState -eq 'Preferred') { exit 0 }
    $configuration = Get-NetIPConfiguration -InterfaceIndex $index
    if ($configuration.IPv4DefaultGateway -or
        @($local | Where-Object { $_.IPAddress -ne $address -and $_.IPAddress -notlike '169.254.*' }).Count) { exit 32 }
    if ($target.Count -gt 1 -or ($target.Count -and $target[0].AddressState -eq 'Duplicate')) { exit 33 }
    if ($CheckOnly) { exit 15 }
    $dhcp = (Get-NetIPInterface -InterfaceIndex $index -AddressFamily IPv4).Dhcp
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
