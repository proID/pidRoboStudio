# Arbeiten mit Codex-Worktrees

Repository: [proID/pidRoboStudio](https://github.com/proID/pidRoboStudio). Der Integrationsbranch bleibt `devel`.

In Codex eine neue Aufgabe im Projekt **pidRoboStudio** anlegen, **Worktree** wählen und vom aktuellen `devel` starten. Pro Aufgabe einen eigenen Worktree verwenden; bei Bedarf einen Branch `codex/<thema>` erstellen. Die lokale Umgebung führt `npm run setup:worktree` aus.

Manuell funktioniert dasselbe Setup im jeweiligen Checkout:

```powershell
npm run setup:worktree
npm test
```

Voraussetzungen: Git, Node.js und npm. Für einen neuen Windows-Native-Build zusätzlich PowerShell 7, .NET 10 SDK und Visual Studio 2022 C++-Redistributables (siehe `docs/YMCONNECT.md`). Das Setup baut die Frontend-Bundles und, falls nötig, den nativen Helper. Codex übernimmt über `.worktreeinclude` eine bereits vorhandene Windows-Laufzeit; nach Änderungen am nativen Quellcode trotzdem `npm run build:native` ausführen.

`node_modules`, `tmp`, `dist`, Logs und native Build-Zwischendateien bleiben unversioniert und je Worktree getrennt. Produktive Roboterprojekte und deren Sicherungen gehören nicht in dieses Quellrepository.

Nützliche Befehle: `npm test`, `npm run build:assets`, `npm run build:native`, `node tools/preview-studio.js`, `npm run studio:build`. Der UI-Preview verwendet Port 4179; nur eine Instanz gleichzeitig starten.

Die Erweiterungs-ID `local.yaskawa-inform` und bestehende Projektdateinamen bleiben aus Kompatibilitätsgründen erhalten.

Offizielle Dokumentation: [lokale Umgebungen](https://learn.chatgpt.com/docs/environments/local-environment), [Worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees).
