# Arbeiten mit Codex-Worktrees

Repository: [proID/pidRoboStudio](https://github.com/proID/pidRoboStudio). Der Integrationsbranch bleibt `devel`.

In Codex eine neue Aufgabe im Projekt **pidRoboStudio** anlegen, **Worktree** wählen und vom aktuellen `devel` starten. Pro Aufgabe einen eigenen Worktree verwenden; bei Bedarf einen Branch `codex/<thema>` erstellen. Die lokale Umgebung führt `npm run setup:worktree` aus.

Manuell funktioniert dasselbe Setup im jeweiligen Checkout:

```powershell
npm run setup:worktree
npm test
```

Voraussetzungen: Git, Node.js und npm. Für einen neuen Windows-Native-Build zusätzlich .NET 10 SDK und Visual Studio 2022 C++-Redistributables (siehe `docs/YMCONNECT.md`). Die Build-Skripte verwenden die mit Windows gelieferte Windows PowerShell; PowerShell 7 ist nicht erforderlich. Das Setup baut die Frontend-Bundles und, falls nötig, den nativen Helper. Codex übernimmt über `.worktreeinclude` eine bereits vorhandene Windows-Laufzeit; nach Änderungen am nativen Quellcode trotzdem `npm run build:native` ausführen.

`node_modules`, `tmp`, `dist`, Logs und native Build-Zwischendateien bleiben unversioniert und je Worktree getrennt. Produktive Roboterprojekte und deren Sicherungen gehören nicht in dieses Quellrepository.

Der Windows-Starter wird mit den Visual Studio C++ Build Tools kompiliert und bindet die C++-Laufzeit statisch ein. `npm run build:launcher` baut nur `native/launcher/bin/win32-x64/pidRoboStudio.exe`; `npm run build:native` baut zusätzlich den YMConnect-Helper. `npm run test:launcher` prüft den Starter mit einem lokalen Ersatzprozess. Die Paketerstellung baut den Starter neu und legt ihn neben `VSCodium.exe` ab. Auf dem Ziel-PC benötigt der Starter keine zusätzliche Laufzeitinstallation.

Nützliche Befehle: `npm test`, `npm run build:assets`, `npm run build:native`, `node tools/preview-studio.js`, `npm run studio:build`. Der UI-Preview verwendet Port 4179; nur eine Instanz gleichzeitig starten.

Die Erweiterungs-ID `local.yaskawa-inform` und bestehende Projektdateinamen bleiben aus Kompatibilitätsgründen erhalten.

## Einmalige Umbenennung des bisherigen Projektordners

Falls Windows den Ordner `proInform` wegen laufender Prozesse sperrt, kann `tools/rename-project-root.ps1` aus einem anderen Arbeitsverzeichnis gestartet werden. Der Helfer wartet bis zu 30 Minuten, benennt ausschließlich den Hauptcheckout in den benachbarten Ordner `pidRoboStudio` um und erhält `proInform` als Junction für bestehende Codex-Aufgaben und gespeicherte Projektpfade. Ein bereits vorhandener Zielordner wird niemals überschrieben. Status: `%TEMP%/pidRoboStudio-root-rename.log`. Nach erfolgreicher Umbenennung für neue Werkzeuge den Pfad `pidRoboStudio` verwenden.

Offizielle Dokumentation: [lokale Umgebungen](https://learn.chatgpt.com/docs/environments/local-environment), [Worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees).
