$ErrorActionPreference = 'Stop'
$repository = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$source = Join-Path $repository 'native/launcher'
$output = Join-Path $source 'bin/win32-x64'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$version = (Get-Content -LiteralPath (Join-Path $repository 'package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$') { throw 'Invalid package version for the Windows launcher.' }
$numericVersion = "$($Matches[1]),$($Matches[2]),$($Matches[3]),0"
@"
#define LAUNCHER_VERSION $numericVersion
#define LAUNCHER_VERSION_TEXT "$version\0"
"@ | Set-Content -LiteralPath (Join-Path $output 'launcher-version.h') -Encoding ascii

# The static CRT needs no extra installation on the destination PC.
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
if (!(Test-Path -LiteralPath $vswhere)) { throw 'Visual Studio C++ Build Tools are required to build the Windows launcher.' }
$vsInstall = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vsInstall) { throw 'Visual Studio C++ Build Tools not found.' }
$devCmd = Join-Path $vsInstall 'Common7/Tools/VsDevCmd.bat'
$environment = & $env:ComSpec /d /c "`"$devCmd`" -no_logo -arch=x64 -host_arch=x64 >nul && set"
if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the Visual C++ build environment.' }
foreach ($line in $environment) {
    if ($line -match '^([^=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process') }
}

# Encode the existing, unchanged PIDVISION logo as a multi-size Windows icon.
Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile((Join-Path $repository 'resources/pidvision-logo.png'))
$frames = @()
try {
    foreach ($size in @(16, 24, 32, 48, 64, 128, 256)) {
        $bitmap = New-Object Drawing.Bitmap($size, $size)
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        $stream = New-Object IO.MemoryStream
        try {
            $graphics.Clear([Drawing.Color]::Transparent)
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $graphics.DrawImage($logo, 0, 0, $size, $size)
            $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
            $frames += @{ Size = $size; Bytes = $stream.ToArray() }
        } finally { $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
    }
} finally { $logo.Dispose() }
$icon = [IO.File]::Create((Join-Path $output 'pidRoboStudio.ico'))
$writer = New-Object IO.BinaryWriter($icon)
try {
    $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $dimension = [byte]($frame.Size % 256)
        $writer.Write($dimension); $writer.Write($dimension); $writer.Write([byte]0); $writer.Write([byte]0)
        $writer.Write([uint16]1); $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Bytes.Length); $writer.Write([uint32]$offset)
        $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Bytes) }
} finally { $writer.Dispose() }

Push-Location $output
try {
    & rc.exe /nologo /i $output /fo launcher.res (Join-Path $source 'launcher.rc')
    if ($LASTEXITCODE -ne 0) { throw 'Launcher icon/resource compilation failed.' }
    & cl.exe /nologo /std:c++17 /utf-8 /O2 /MT /EHsc /W4 /WX /DUNICODE /D_UNICODE (Join-Path $source 'main.cpp') launcher.res /Fe:pidRoboStudio.exe /link /SUBSYSTEM:WINDOWS /MACHINE:X64 /DYNAMICBASE /NXCOMPAT user32.lib
    if ($LASTEXITCODE -ne 0) { throw 'Windows launcher compilation failed.' }
} finally { Pop-Location }
Write-Output "Windows launcher ready: $output/pidRoboStudio.exe"
