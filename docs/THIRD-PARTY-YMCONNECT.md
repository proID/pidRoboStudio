# YMConnect and Windows runtime notices

The Windows x64 packages include the following components in `resources/native/win32-x64/`:

- **Yaskawa YMConnect 1.1.10**, Copyright Yaskawa. Apache License 2.0; the full license is included as `YMCONNECT-LICENSE.txt`. The unmodified native DLL is shipped alongside the helper; the unmodified managed assembly is bundled in the helper. Source and release: https://github.com/Yaskawa-Global/YMConnect/tree/v1.1.10
- **Microsoft .NET 10.0.12**, self-contained Windows x64 runtime, bundled in the helper. MIT license and third-party notices are included as `DOTNET-LICENSE.txt` and `DOTNET-THIRD-PARTY-NOTICES.txt`. Source: https://github.com/dotnet/runtime
- **Microsoft Visual C++ v143 release runtime**, unmodified `msvcp140.dll`, `msvcp140_atomic_wait.dll`, `vcruntime140.dll`, and `vcruntime140_1.dll` from the licensed build machine's Visual Studio `VC/Redist/MSVC/.../x64/Microsoft.VC143.CRT` directory. These Microsoft components remain subject to their respective license terms, not this project's MIT license. Redistribution list: https://learn.microsoft.com/en-us/visualstudio/releases/2022/redistribution

`manifest.json` records the source archive SHA-256, versions and each shipped file's SHA-256. No robot-side software is included or installed. The helper source is `native/ymconnect/`; `tools/build-ymconnect.ps1` downloads the pinned official SDK archive, validates its hash, publishes the helper and collects runtime files and notices. Building requires .NET SDK 10 and a licensed Visual Studio installation with the C++ redistributables (or an explicit `-VCRedistDir`). Running requires neither SDK nor a separate .NET installation.
