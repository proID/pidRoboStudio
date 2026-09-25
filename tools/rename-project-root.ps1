param(
  [string]$SourceRoot = (Split-Path $PSScriptRoot -Parent),
  [int]$WaitSeconds = 1800,
  [string]$LogPath = (Join-Path $env:TEMP 'pidRoboStudio-root-rename.log')
)
$ErrorActionPreference = 'Stop'
$source = [IO.Path]::GetFullPath($SourceRoot).TrimEnd('\')
$parent = Split-Path $source -Parent
$target = [IO.Path]::GetFullPath((Join-Path $parent 'pidRoboStudio'))
if ((Split-Path $source -Leaf) -cne 'proInform' -or (Split-Path $target -Parent) -ne $parent) { throw 'Expected proInform and pidRoboStudio as sibling directories.' }
if (!(Test-Path -LiteralPath (Join-Path $source '.git') -PathType Container)) { throw 'Source is not the primary Git checkout.' }
$sourceItem = Get-Item -LiteralPath $source
if ($sourceItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Source is already a link; no migration needed.' }
if (Test-Path -LiteralPath $target) { throw 'Destination already exists; nothing changed.' }
Set-Location -LiteralPath $env:TEMP
"Waiting for Windows to release $source" | Set-Content -LiteralPath $LogPath
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ($true) {
  try {
    Rename-Item -LiteralPath $source -NewName 'pidRoboStudio' -ErrorAction Stop
    break
  } catch {
    if ((Get-Date) -ge $deadline -or !(Test-Path -LiteralPath $source) -or (Test-Path -LiteralPath $target)) {
      "Not renamed: $($_.Exception.Message)" | Add-Content -LiteralPath $LogPath
      throw
    }
    Start-Sleep -Seconds 5
  }
}
"Renamed to $target" | Add-Content -LiteralPath $LogPath
try {
  # Existing Codex tasks and saved project paths can keep using their original path.
  New-Item -ItemType Junction -Path $source -Target $target | Out-Null
  "Compatibility junction: $source -> $target" | Add-Content -LiteralPath $LogPath
} catch {
  "Folder renamed, but compatibility junction could not be created: $($_.Exception.Message)" | Add-Content -LiteralPath $LogPath
  throw
}
"Completed $(Get-Date -Format o)" | Add-Content -LiteralPath $LogPath
