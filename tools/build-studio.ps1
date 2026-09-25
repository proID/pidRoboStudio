param([string]$Version = '0.5.11')
$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$outputRoot = Join-Path $repository 'dist'
$destination = [IO.Path]::GetFullPath((Join-Path $outputRoot "pidRoboStudio-$Version-win32-x64"))
if (-not $destination.StartsWith($outputRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid output path' }
if (Test-Path -LiteralPath $destination) { throw "Output already exists: $destination" }
$baseVersion = '1.135.06055'
$baseHash = '0bec978f201238624bc9ad43966f5e201ed8afacc37d77035a822252d9c9c200'
$baseUrl = "https://github.com/VSCodium/vscodium/releases/download/$baseVersion/VSCodium-win32-x64-$baseVersion.zip"
$cache = Join-Path $repository "tmp\VSCodium-win32-x64-$baseVersion.zip"
New-Item -ItemType Directory -Force -Path (Split-Path $cache),$outputRoot | Out-Null
if (-not (Test-Path -LiteralPath $cache)) { Invoke-WebRequest -Uri $baseUrl -OutFile $cache }
if ((Get-FileHash -LiteralPath $cache -Algorithm SHA256).Hash.ToLowerInvariant() -ne $baseHash) { throw 'Code-OSS base checksum mismatch' }
Expand-Archive -LiteralPath $cache -DestinationPath $destination
$app = Join-Path $destination 'resources\app'
$productPath = Join-Path $app 'product.json'
$product = Get-Content -LiteralPath $productPath -Raw | ConvertFrom-Json
$product.nameShort = 'pidRoboStudio'
$product.nameLong = 'pidRoboStudio'
$product.applicationName = 'pidrobostudio'
$product.dataFolderName = '.pidrobostudio'
$product.win32AppUserModelId = 'pidRoboStudio'
# Keep upstream assets and notices, but never use upstream update services for a modified product.
foreach ($property in @('updateUrl','extensionsGallery')) { $product.PSObject.Properties.Remove($property) }
$product | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $productPath -Encoding utf8
$extension = Join-Path $app 'extensions\proinform'
New-Item -ItemType Directory -Path $extension | Out-Null
foreach ($entry in @('src','resources','schemas','syntaxes','snippets','docs','package.json','language-configuration.json','README.md','CHANGELOG.md','LICENSE')) {
  Copy-Item -LiteralPath (Join-Path $repository $entry) -Destination $extension -Recurse
}
# Portable data lives in this distribution only; existing VS Code profiles are untouched.
$settingsDirectory = Join-Path $destination 'data\user-data\User'
New-Item -ItemType Directory -Path $settingsDirectory -Force | Out-Null
@{
  'inform.studio.openOnStartup' = $true
  'workbench.startupEditor' = 'none'
  'window.title' = '${activeEditorShort}${separator}${rootName}${separator}pidRoboStudio'
  'telemetry.telemetryLevel' = 'off'
  'update.mode' = 'none'
  'extensions.autoUpdate' = $false
  'extensions.autoCheckUpdates' = $false
  'chat.disableAIFeatures' = $true
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $settingsDirectory 'settings.json') -Encoding utf8
@'
@echo off
set "ELECTRON_RUN_AS_NODE="
start "" "%~dp0VSCodium.exe" %*
'@ | Set-Content -LiteralPath (Join-Path $destination 'pidRoboStudio.cmd') -Encoding ascii
@"
pidRoboStudio $Version - internal Windows x64 pilot

Start: pidRoboStudio.cmd (no existing VS Code installation required).
Open a trusted project folder, then create/open proinform.project.json in Studio.
New device profiles are read-only by default. No automatic robot connection.

Base: VSCodium $baseVersion / Code-OSS. Upstream executable/icon assets and
LICENSE/ThirdPartyNotices remain included. This is a locally customized portable
distribution, not a Microsoft VS Code distribution and not a signed installer.

Updates: close Studio, extract the next release into a NEW directory and copy
the data directory from this release to the next. Keep project directories and
this version as a fallback. Never extract an update over a running installation.
No upstream automatic updates or extension gallery are configured.
"@ | Set-Content -LiteralPath (Join-Path $destination 'START-HERE.txt') -Encoding utf8
@{ studioVersion = $Version; baseVersion = $baseVersion; baseUrl = $baseUrl; baseSha256 = $baseHash; builtAt = [DateTime]::UtcNow.ToString('o'); source = 'Code-OSS via VSCodium'; distribution = 'internal-portable' } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $destination 'build-manifest.json') -Encoding utf8
Write-Output "Studio directory ready: $destination"
$archive = "$destination.zip"
Compress-Archive -LiteralPath $destination -DestinationPath $archive -CompressionLevel Fastest
(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() | Set-Content -LiteralPath "$archive.sha256" -Encoding ascii
Write-Output "Studio archive ready: $archive"
