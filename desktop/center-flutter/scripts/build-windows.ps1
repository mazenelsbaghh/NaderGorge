param(
    [string]$OutputDirectory = "dist",
    [switch]$ClientOnly,
    [switch]$SkipTests,
    [ValidatePattern('^[a-zA-Z0-9_-]+$')]
    [string]$OutputTag = "release"
)
$ErrorActionPreference = "Stop"
$AppRoot = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot "build-exam-windows.ps1")
$ExamRoot = Join-Path (Split-Path (Split-Path $AppRoot -Parent) -Parent) "exam-room"

function Assert-RunnerIdentity {
    $ResourcePath = Join-Path $AppRoot "windows/runner/Runner.rc"
    $Resource = Get-Content -LiteralPath $ResourcePath -Raw
    foreach ($Entry in @(@("CompanyName", "com.massar"), @("ProductName", "Massar Center"))) {
        $Key = [regex]::Escape($Entry[0])
        $Value = [regex]::Escape($Entry[1])
        $Pattern = '(?m)^\s*VALUE\s+"' + $Key + '"\s*,\s*"' + $Value + '"\s*"\\0"\s*$'
        $Definitions = [regex]::Matches($Resource, '(?m)^\s*VALUE\s+"' + $Key + '"\s*,')
        if ($Definitions.Count -ne 1 -or -not [regex]::IsMatch($Resource, $Pattern)) {
            throw "Runner.rc $($Entry[0]) must remain $($Entry[1]); changing it changes the existing data profile."
        }
    }
}

function Copy-VisualCppRuntime([string]$Directory) {
    $VsWhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/Installer/vswhere.exe"
    if (-not (Test-Path -LiteralPath $VsWhere)) { throw "Visual Studio locator is missing." }
    $Installation = & $VsWhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($LASTEXITCODE -ne 0 -or -not $Installation) { throw "Visual Studio C++ tools are missing." }
    $Runtime = Get-ChildItem (Join-Path $Installation "VC/Redist/MSVC") -Directory |
        Sort-Object { if ($_.Name -match '^\d+(\.\d+){1,3}$') { [version]$_.Name } else { [version]'0.0' } } -Descending |
        ForEach-Object { Join-Path $_.FullName "x64/Microsoft.VC143.CRT" } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Container } | Select-Object -First 1
    if (-not $Runtime) { throw "Visual C++ x64 redistributable files are missing." }
    foreach ($Name in @("msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll")) {
        $Source = Join-Path $Runtime $Name
        if (-not (Test-Path -LiteralPath $Source -PathType Leaf)) { throw "Missing Visual C++ runtime: $Name" }
        Copy-Item -LiteralPath $Source -Destination $Directory -Force
    }
}

function Assert-NoRuntimeData([string]$Directory) {
    $PrivateNames = @("identity.json", "devices.json", "lan-settings.json", "lan-pending-command.json", "last-opened-build.json", "center.sqlite.lock", "data-repair-status.json", "network.json", "leases.json", "heartbeat.json", "adapter-backup.json", "portal-mode.json", "capport-public.json", "omada-controller.enc")
    foreach ($File in Get-ChildItem -LiteralPath $Directory -File -Recurse) {
        foreach ($PrivateName in $PrivateNames) {
            if ($File.Name -eq $PrivateName -or $File.Name.StartsWith($PrivateName + ".", [StringComparison]::OrdinalIgnoreCase)) {
                throw "Release contains private runtime metadata; refusing to package."
            }
        }
        if ($File.Name -match '(?i)\.(sqlite3?|db)(-wal|-shm|-journal)?$') {
            throw "Release contains a database; refusing to package."
        }
        if ($File.Extension -in @(".pem", ".key", ".pfx") -or $File.Name -eq ".env") {
            throw "Release contains a certificate, private key or environment file; refusing to package."
        }
        $Stream = [System.IO.File]::OpenRead($File.FullName)
        try {
            $Header = New-Object byte[] 16
            $Read = $Stream.Read($Header, 0, 16)
            if ($Read -eq 16 -and [System.Text.Encoding]::ASCII.GetString($Header) -eq "SQLite format 3`0") {
                throw "Release contains a database; refusing to package."
            }
        }
        finally { $Stream.Dispose() }
        if ($File.Extension -eq ".json") {
            $Content = Get-Content -LiteralPath $File.FullName -Raw
            if ($Content -match '"format"\s*:\s*"massar-center-backup"') {
                throw "Release contains a private runtime backup; refusing to package."
            }
        }
    }
}

$BuildLock = $null
$AssetStageOwned = $false
$AssetOwner = [Guid]::NewGuid().ToString("N")
$AssetTool = Join-Path $PSScriptRoot "windows_package_assets.py"
Push-Location $AppRoot
try {
    if (-not $IsWindows -and $env:OS -ne "Windows_NT") {
        throw "Build this package on Windows with Flutter 3.41.0 and Visual Studio C++ desktop tools."
    }
    & python -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
    if ($LASTEXITCODE -ne 0) { throw "Packaging requires Python 3.9 or newer." }
    $BuildLock = [System.IO.File]::Open((Join-Path $AppRoot ".massar-windows-build.lock"), [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    & python $AssetTool assert-clean
    if ($LASTEXITCODE -ne 0) { throw "Resolve the interrupted asset staging before building." }
    Assert-RunnerIdentity
    $PackageMode = if ($ClientOnly) { "client" } else { "host" }
    $ClientDefine = if ($ClientOnly) { "true" } else { "false" }
    $SeedSource = Join-Path $AppRoot "assets/installation_seed.json"
    $Seed = $null
    if (-not $ClientOnly) {
        if (-not (Test-Path -LiteralPath $SeedSource -PathType Leaf)) {
            throw "The host package requires assets/installation_seed.json."
        }
        $Seed = Get-Content -LiteralPath $SeedSource -Raw | ConvertFrom-Json
        $HistoryKeys = @("sessions", "packages", "attendances", "payments", "academics", "academicActivities", "audit", "staff", "reviews", "closings", "paymentChecks", "corrections", "refunds", "cardPayments", "cardReceipts", "debtSettlements", "centerFees")
        foreach ($Key in $HistoryKeys) {
            if ($null -ne $Seed.state.$Key -and @($Seed.state.$Key).Count -ne 0) { throw "First-install seed contains operational history: $Key" }
        }
    }
    else {
        $AssetStageOwned = $true
        & python $AssetTool begin --owner $AssetOwner
        if ($LASTEXITCODE -ne 0) { throw "Could not prepare the public client asset manifest." }
    }
    & flutter pub get
    if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }
    & flutter analyze
    if ($LASTEXITCODE -ne 0) { throw "Analysis failed." }
    # Fail Windows credential protection before native or Flutter release builds.
    & flutter test test/windows_exam_engine_runtime_test.dart --plain-name 'first startup protects an Arabic directory before launching a child' --reporter expanded | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Windows credential protection preflight failed.' }
    & flutter test test/omada_profile_store_test.dart --reporter expanded | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Windows Omada profile protection and persistence failed.' }
    & flutter test test/app/staff_login_test.dart --reporter expanded | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Windows login and pre-login setup checks failed.' }
    & flutter test test/exam_login_network_test.dart test/omada_setup_panel_test.dart --reporter expanded | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Windows pre-login network and Omada setup checks failed.' }
    if (-not $SkipTests) {
        & flutter test
        if ($LASTEXITCODE -ne 0) { throw "Tests failed." }
    }
    $LanRoot = Join-Path (Split-Path $AppRoot -Parent) "center-lan"
    Push-Location $LanRoot
    try {
        if (-not $SkipTests) {
            & go test ./...
            if ($LASTEXITCODE -ne 0) { throw "LAN gateway tests failed." }
        }
    }
    finally { Pop-Location }
    $LanBuildDirectory = Join-Path $AppRoot 'build/lan-native'
    New-Item -ItemType Directory -Path $LanBuildDirectory -Force | Out-Null
    $LanExecutable = Join-Path $LanBuildDirectory 'massar-lan-host.exe'
    Push-Location $LanRoot
    try {
        & go build -trimpath -ldflags="-s -w" -o $LanExecutable .
        if ($LASTEXITCODE -ne 0) { throw "LAN gateway compilation failed." }
    }
    finally { Pop-Location }
    $PreviousLanTestExecutable = $env:MASSAR_LAN_TEST_EXECUTABLE
    try {
        $env:MASSAR_LAN_TEST_EXECUTABLE = $LanExecutable
        & flutter test test/lan_services_test.dart test/lan_background_refresh_test.dart test/lan_snapshot_transfer_test.dart test/client_only_startup_test.dart test/lan_firewall_repair_test.dart --reporter expanded | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Packaged Windows host/client LAN integration checks failed.' }
    }
    finally { $env:MASSAR_LAN_TEST_EXECUTABLE = $PreviousLanTestExecutable }
    & flutter test test/features/lan_settings_page_test.dart --plain-name 'Windows host ' --reporter expanded | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'In-app host network repair UI checks failed.' }
    if ($ClientOnly) {
        & (Join-Path $PSScriptRoot 'tests/test-client-cable-windows.ps1')
    } else {
        & (Join-Path $PSScriptRoot 'tests/test-lan-firewall-windows.ps1') -GatewayExecutable $LanExecutable
    }
    Build-ExamFrontend $ExamRoot
    $NativeVerification = Test-ExamNativeRuntime $ExamRoot (Join-Path $AppRoot 'build/exam-native')
    $ExamFingerprints = @(Exam-InputFingerprints $ExamRoot)
    $PackagingFingerprints = Get-ChildItem -LiteralPath $PSScriptRoot -File | Where-Object { $_.Extension -in @(".ps1", ".py") } | Sort-Object FullName | ForEach-Object { $_.Name + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash }
    $SourceFingerprints = Get-ChildItem (Join-Path $AppRoot "lib") -Filter *.dart -Recurse |
        Sort-Object FullName | ForEach-Object { (Get-FileHash $_.FullName -Algorithm SHA256).Hash }
    $LanFingerprints = Get-ChildItem $LanRoot -Filter *.go -Recurse | Sort-Object FullName |
        ForEach-Object { (Get-FileHash $_.FullName -Algorithm SHA256).Hash }
    $AssetInputs = if ($ClientOnly) {
        $PublicAssets = & python $AssetTool client-inputs
        if ($LASTEXITCODE -ne 0) { throw "Could not resolve public client assets." }
        $PublicAssets | ForEach-Object { Get-Item -LiteralPath (Join-Path $AppRoot $_) }
    }
    else { Get-ChildItem (Join-Path $AppRoot "assets") -File -Recurse }
    $AssetFingerprints = $AssetInputs |
        Sort-Object FullName | ForEach-Object {
            $_.FullName.Substring($AppRoot.Length) + (Get-FileHash $_.FullName -Algorithm SHA256).Hash
        }
    $SourceFingerprintText = ($SourceFingerprints -join "") + ($LanFingerprints -join "") +
        ($AssetFingerprints -join "") + ($ExamFingerprints -join "") + ($PackagingFingerprints -join "") + $PackageMode +
        (Get-FileHash (Join-Path $LanRoot "go.mod") -Algorithm SHA256).Hash +
        (Get-FileHash "pubspec.yaml" -Algorithm SHA256).Hash +
        (Get-FileHash "pubspec.lock" -Algorithm SHA256).Hash
    $Digest = [System.Security.Cryptography.SHA256]::Create()
    try {
        $DigestBytes = $Digest.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($SourceFingerprintText))
    }
    finally { $Digest.Dispose() }
    $BuildId = [BitConverter]::ToString($DigestBytes).Replace("-", "").ToLowerInvariant().Substring(0, 16)
    $VersionLines = [regex]::Matches((Get-Content -LiteralPath "pubspec.yaml" -Raw), '(?m)^version:\s*([^\s#]+)\s*(?:#.*)?$')
    if ($VersionLines.Count -ne 1) { throw "pubspec.yaml must declare one application version." }
    $AppVersion = $VersionLines[0].Groups[1].Value.Trim([char[]]@('"', "'"))
    if ($AppVersion -notmatch '^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,31})?\+\d{1,10}$') {
        throw "Application version must include a bounded numeric build number."
    }
    $ReleaseDirectory = Join-Path $AppRoot "build/windows/x64/runner/Release"
    $CompiledAot = Join-Path $AppRoot "build/windows/app.so"
    $PackagedAot = Join-Path $ReleaseDirectory "data/app.so"
    # Require this Flutter build to produce both AOT outputs when switching roles.
    foreach ($AotFile in @($CompiledAot, $PackagedAot)) {
        if (Test-Path -LiteralPath $AotFile) { Remove-Item -LiteralPath $AotFile -Force }
    }
    & flutter build windows --release "--dart-define=MASSAR_BUILD_ID=$BuildId" "--dart-define=MASSAR_CLIENT_ONLY=$ClientDefine" "--dart-define=MASSAR_APP_VERSION=$AppVersion"
    if ($LASTEXITCODE -ne 0) { throw "Windows compilation failed." }
    $CmakeConfig = Get-Content -LiteralPath "windows/flutter/ephemeral/generated_config.cmake" -Raw
    $DefinesMatch = [regex]::Matches($CmakeConfig, '(?m)^\s*"DART_DEFINES=([A-Za-z0-9+/=,]+)"\s*$')
    if ($DefinesMatch.Count -ne 1) { throw "Could not verify the compiled Flutter defines." }
    $CompiledDefines = $DefinesMatch[0].Groups[1].Value.Split(',') | ForEach-Object {
        [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($_))
    }
    foreach ($Expected in @("MASSAR_BUILD_ID=$BuildId", "MASSAR_CLIENT_ONLY=$ClientDefine", "MASSAR_APP_VERSION=$AppVersion")) {
        $Key = $Expected.Split('=')[0] + '='
        $Definitions = @($CompiledDefines | Where-Object { $_.StartsWith($Key, [StringComparison]::Ordinal) })
        if ($Definitions.Count -ne 1 -or $Definitions[0] -cne $Expected) { throw "Compiled application role or build identity does not match the package." }
    }
    $AotSha256 = (Get-FileHash -LiteralPath $CompiledAot -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($AotSha256 -ne (Get-FileHash -LiteralPath $PackagedAot -Algorithm SHA256).Hash.ToLowerInvariant()) {
        throw "Packaged AOT differs from this build's compiled application."
    }
    if (-not (Test-Path (Join-Path $ReleaseDirectory "massar_center.exe"))) {
        throw "Release executable was not found."
    }
    $Version = [System.Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $ReleaseDirectory "massar_center.exe"))
    if ($Version.CompanyName -ne "com.massar" -or $Version.ProductName -ne "Massar Center") {
        throw "Compiled application identity differs from the existing Windows data profile."
    }
    $PackagedAssets = Join-Path $ReleaseDirectory "data/flutter_assets/assets"
    if ($ClientOnly) {
        & python $AssetTool verify-client --bundle $ReleaseDirectory
        if ($LASTEXITCODE -ne 0) { throw "Client asset privacy verification failed." }
    }
    elseif (-not (Test-Path -LiteralPath (Join-Path $PackagedAssets "installation_seed.json") -PathType Leaf)) {
        throw "The compiled host package is missing installation_seed.json."
    }
    Copy-Item -LiteralPath $LanExecutable -Destination (Join-Path $ReleaseDirectory 'massar-lan-host.exe') -Force
    if ((Get-FileHash -LiteralPath $LanExecutable).Hash -ne (Get-FileHash -LiteralPath (Join-Path $ReleaseDirectory 'massar-lan-host.exe')).Hash) {
        throw 'Packaged LAN gateway differs from the tested executable.'
    }
    $ExamRuntime = Build-ExamRuntime $ExamRoot $ReleaseDirectory $NativeVerification $AppVersion
    Copy-VisualCppRuntime $ReleaseDirectory
    $RoleProbe = Start-Process -FilePath (Join-Path $ReleaseDirectory 'massar_center.exe') -WorkingDirectory $ReleaseDirectory -ArgumentList '--verify-windows-role' -PassThru
    try {
        if (-not $RoleProbe.WaitForExit(180000)) {
            $RoleProbe.Kill()
            throw 'Packaged app did not finish the isolated startup role check.'
        }
        $ExpectedRoleCode = if ($ClientOnly) { 71 } else { 72 }
        if ($RoleProbe.ExitCode -ne $ExpectedRoleCode) {
            throw "Packaged app startup did not open the expected $PackageMode workspace (code $($RoleProbe.ExitCode))."
        }
        Write-Output "Packaged Windows startup verified: $PackageMode"
    } finally { $RoleProbe.Dispose() }
    $Manifest = [ordered]@{
        role = $PackageMode
        verifiedStartupRole = $PackageMode
        appVersion = $AppVersion
        buildId = $BuildId
        aotSha256 = $AotSha256
        sourceCommit = $env:GITHUB_SHA
        builtAt = [DateTime]::UtcNow.ToString("o")
        testsSkipped = [bool]$SkipTests
        examRuntime = $ExamRuntime
        seedId = if ($ClientOnly) { $null } else { $Seed.state.installationSeedId }
        students = if ($ClientOnly) { 0 } else { @($Seed.state.students).Count }
        groups = if ($ClientOnly) { 0 } else { @($Seed.state.groups).Count }
        seedSha256 = if ($ClientOnly) { $null } else { (Get-FileHash $SeedSource -Algorithm SHA256).Hash.ToLowerInvariant() }
    }
    $Manifest | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $ReleaseDirectory "build-manifest.json") -Encoding utf8
    foreach ($Helper in @('repair-lan-firewall.ps1', 'repair-lan-firewall.cmd')) {
        $Target = Join-Path $ReleaseDirectory $Helper
        if ($ClientOnly) {
            if (Test-Path -LiteralPath $Target) { Remove-Item -LiteralPath $Target }
        } else {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot $Helper) -Destination $Target
        }
    }
    $CableRole = if ($ClientOnly) { 'client' } else { 'host' }
    foreach ($RoleName in @('client', 'host')) {
        $CableHelper = Join-Path $ReleaseDirectory "repair-$RoleName-cable.ps1"
        if ($RoleName -eq $CableRole) {
            Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'repair-client-cable.ps1') -Destination $CableHelper -Force
        } elseif (Test-Path -LiteralPath $CableHelper) { Remove-Item -LiteralPath $CableHelper -Force }
    }
    Assert-RunnerIdentity
    Assert-NoRuntimeData $ReleaseDirectory
    $Destination = Join-Path $AppRoot $OutputDirectory
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    $Archive = Join-Path $Destination "massar-center-windows-$PackageMode-$OutputTag-$BuildId.zip"
    if (Test-Path -LiteralPath $Archive) { throw "Output archive already exists; choose a new OutputTag." }
    Compress-Archive -Path "$ReleaseDirectory/*" -DestinationPath $Archive
    (Get-FileHash $Archive -Algorithm SHA256).Hash.ToLowerInvariant() | Set-Content "$Archive.sha256" -Encoding ascii
    Write-Output "Windows bundle: $Archive"
    Write-Output "Extract the whole archive; keep DLLs and data next to massar_center.exe."
    Write-Output "For updates, replace the same host/client application files only; preserve the existing user data and LAN settings folders."
    Write-Output "Bundled students/groups seed only a genuinely new database. Updates never reseed existing data and do not require device pairing again."
}
finally {
    try {
        if ($AssetStageOwned) {
            & python $AssetTool restore --owner $AssetOwner
            if ($LASTEXITCODE -ne 0) { throw "Client manifest restoration failed; run the recovery command after reviewing pubspec.yaml." }
        }
    }
    finally {
        if ($null -ne $BuildLock) { $BuildLock.Dispose() }
        Pop-Location
    }
}
