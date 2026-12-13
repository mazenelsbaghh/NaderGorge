$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $fixture | Out-Null
$helper = Join-Path $fixture 'repair-client-cable.ps1'
Copy-Item (Join-Path (Split-Path $PSScriptRoot -Parent) 'repair-client-cable.ps1') $helper
# Model the direct cable; no test touches a runner network interface.
$nic = [pscustomobject]@{ Status='Up'; InterfaceType=6; ifIndex=8 }
$state = @{ nics=@($nic); ips=@(); gateway=$null; writes=0; dhcp='Enabled' }
function Get-NetAdapter { param([switch]$Physical) $state.nics }
function Get-NetIPAddress { param($AddressFamily,$InterfaceIndex,$IPAddress) $state.ips | Where-Object { -not $IPAddress -or $_.IPAddress -eq $IPAddress } }
function Get-NetIPConfiguration { param($InterfaceIndex) @{ IPv4DefaultGateway=$state.gateway } }
function Get-NetIPInterface { param($InterfaceIndex,$AddressFamily) @{ Dhcp=$state.dhcp } }
function New-NetIPAddress {
    param($InterfaceIndex,$AddressFamily,$IPAddress,$PrefixLength)
    $state.writes++
    $state.ips+=@([pscustomobject]@{InterfaceIndex=$InterfaceIndex; IPAddress=$IPAddress; PrefixLength=$PrefixLength; AddressState='Preferred'})
}
function Set-NetIPAddress { throw 'Unexpected prefix mutation' }
function Remove-NetIPAddress { throw 'Unexpected removal' }
function Set-NetIPInterface { throw 'Unexpected DHCP mutation' }
function Check-Result([int]$Expected, [switch]$CheckOnly) {
    & $helper -CheckOnly:$CheckOnly
    if ($LASTEXITCODE -ne $Expected) { throw "Cable repair returned $LASTEXITCODE instead of $Expected" }
}
try {
    '{"role":"host"}' | Set-Content (Join-Path $fixture 'build-manifest.json')
    Check-Result 10
    '{"role":"client"}' | Set-Content (Join-Path $fixture 'build-manifest.json')
    $state.nics=@(); Check-Result 31
    $state.nics=@($nic,$nic); Check-Result 37
    $state.nics=@($nic); $state.gateway='router'; Check-Result 32
    $state.gateway=$null; Check-Result 15 -CheckOnly
    if ($state.writes -ne 0) { throw 'Preflight changed a network setting' }
    Check-Result 0
    Check-Result 0 -CheckOnly
    Check-Result 0
    if ($state.writes -ne 1 -or $state.ips[0].IPAddress -ne '10.77.0.1' -or $state.ips[0].PrefixLength -ne 22) {
        throw 'Client cable address or repeat repair was incorrect'
    }
    $helper = Join-Path $fixture 'repair-host-cable.ps1'
    Copy-Item (Join-Path $fixture 'repair-client-cable.ps1') $helper
    Check-Result 10
    '{"role":"host"}' | Set-Content (Join-Path $fixture 'build-manifest.json')
    Check-Result 32
    $state.ips=@()
    $state.gateway='router'; Check-Result 32
    $state.gateway=$null; Check-Result 15 -CheckOnly
    Check-Result 0
    Check-Result 0 -CheckOnly
    $state.nics=@($nic,[pscustomobject]@{ Status='Up'; InterfaceType=6; ifIndex=9 })
    Check-Result 0
    if ($state.writes -ne 2 -or $state.ips[0].IPAddress -ne '10.77.0.10' -or $state.ips[0].PrefixLength -ne 22) {
        throw 'Host cable address or repeat repair was incorrect'
    }
    $state.nics=@($nic)
    $state.ips=@([pscustomobject]@{InterfaceIndex=8; IPAddress='192.168.99.2'; PrefixLength=24; PrefixOrigin='Manual'})
    $state.gateway='router'
    Check-Result 32
    $state.dhcp='Disabled'
    Check-Result 35 -CheckOnly
    Check-Result 35
    & $helper -AddCableAddress
    if ($LASTEXITCODE -ne 0 -or $state.ips.Count -ne 2 -or $state.ips[0].IPAddress -ne '192.168.99.2' -or $state.ips[1].IPAddress -ne '10.77.0.10') {
        throw 'Explicit direct cable repair must retain the previous static IP.'
    }
    Check-Result 0 -CheckOnly
} finally { Remove-Item -LiteralPath $fixture -Recurse -Force }
