param([string]$VCRedistDir)
$ErrorActionPreference = 'Stop'
$repoPath = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$sdkVersion = '1.1.10'
$zipHash = '0297438252d903e3c02c9a469543be70181c69db119794dce12468caefdd8d5e'
$sdkPath = Join-Path $repoPath "tmp/ymconnect-sdk/$sdkVersion"
$zip = Join-Path $sdkPath 'YMConnectDotNet_1_1_10_Windows.zip'
$url = 'https://github.com/Yaskawa-Global/YMConnect/releases/download/v1.1.10/YMConnectDotNet_1_1_10_Windows.zip'
$output = Join-Path $repoPath 'resources/native/win32-x64'
New-Item -ItemType Directory -Force -Path $sdkPath,$output | Out-Null
if (!(Test-Path -LiteralPath $zip)) {
  $researchCache = Join-Path $repoPath 'tmp/pulse-research/YMConnectDotNet_1_1_10_Windows.zip'
  if (Test-Path -LiteralPath $researchCache) { Copy-Item -LiteralPath $researchCache -Destination $zip }
  else { Invoke-WebRequest $url -OutFile $zip }
}
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $zipHash) { throw 'YMConnect archive hash mismatch' }
Expand-Archive -LiteralPath $zip -DestinationPath $sdkPath -Force
dotnet publish (Join-Path $repoPath 'native/ymconnect/PidRoboStudio.YmConnect.csproj') -c Release -o $output "-p:YmConnectSdkDir=$sdkPath" --nologo
if ($LASTEXITCODE -ne 0) { throw 'YMConnect helper build failed' }
# Ship the release CRT app-locally; end users need no developer tools or installer.
if (!$VCRedistDir) {
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
  if (!(Test-Path -LiteralPath $vswhere)) { throw 'Visual C++ redistributables missing. Supply -VCRedistDir from a licensed Visual Studio VC/redist installation.' }
  $vsInstall = & $vswhere -latest -products '*' -version '[17.0,18.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
  if (!$vsInstall) { throw 'Visual Studio 2022 C++ redistributables not found. Supply -VCRedistDir explicitly.' }
  $redistRoot = Join-Path $vsInstall 'VC/Redist/MSVC'
  $redistVersion = Get-ChildItem -LiteralPath $redistRoot -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
  $VCRedistDir = Join-Path $redistVersion.FullName 'x64/Microsoft.VC143.CRT'
}
foreach ($dll in @('msvcp140.dll','msvcp140_atomic_wait.dll','vcruntime140.dll','vcruntime140_1.dll')) {
  Copy-Item -LiteralPath (Join-Path $VCRedistDir $dll) -Destination $output -Force
}
$assets = Get-Content -LiteralPath (Join-Path $repoPath 'native/ymconnect/obj/project.assets.json') -Raw | ConvertFrom-Json
$packageRoot = $assets.packageFolders.PSObject.Properties.Name | Select-Object -First 1
$runtimePackage = Join-Path $packageRoot 'microsoft.netcore.app.runtime.win-x64/10.0.12'
Copy-Item -LiteralPath (Join-Path $runtimePackage 'LICENSE.TXT') -Destination (Join-Path $output 'DOTNET-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $runtimePackage 'THIRD-PARTY-NOTICES.TXT') -Destination (Join-Path $output 'DOTNET-THIRD-PARTY-NOTICES.txt') -Force
Copy-Item -LiteralPath (Join-Path $repoPath 'docs/THIRD-PARTY-YMCONNECT.md') -Destination $output -Force
& (Join-Path $output 'pidrobostudio-ymconnect.exe') --self-test
if ($LASTEXITCODE -ne 0) { throw 'YMConnect helper self-test failed' }
$license = Join-Path $repoPath 'docs/YMCONNECT-LICENSE.txt'
if (!(Test-Path -LiteralPath $license)) { Invoke-WebRequest 'https://raw.githubusercontent.com/Yaskawa-Global/YMConnect/v1.1.10/LICENSE' -OutFile $license }
Copy-Item -LiteralPath $license -Destination (Join-Path $output 'YMCONNECT-LICENSE.txt') -Force
$manifest = [ordered]@{ sdkVersion=$sdkVersion; source=$url; sourceSha256=$zipHash; runtime='Microsoft.NETCore.App 10.0.12 win-x64 self-contained'; visualCppRuntime=(Get-Item -LiteralPath (Join-Path $output 'vcruntime140.dll')).VersionInfo.FileVersion; files=[ordered]@{} }
Get-ChildItem -LiteralPath $output -File | Where-Object { $_.Name -ne 'manifest.json' } | ForEach-Object { $manifest.files[$_.Name]=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $output 'manifest.json') -Encoding utf8
Write-Output "YMConnect helper ready: $output"
