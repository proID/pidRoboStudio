# KI-Anbindung mit Bestätigung in pidRoboStudio

Ab 0.5.0 stellt pidRoboStudio einen lokalen MCP-Server über **stdio** bereit. Ein KI-Client startet den mitgelieferten Serverprozess. Dieser greift über eine authentifizierte Loopback-Verbindung auf das geöffnete IDE-Projekt zu. Die IDE führt alle Projekt- und Roboteraktionen aus und zeigt die Bestätigungen an. Es gibt keinen eigenständigen Roboterzugriff des MCP-Prozesses.

## Einrichten

1. pidRoboStudio öffnen, dem Workspace vertrauen und ein Studio-Projekt mit Gerät öffnen.
2. **KI / MCP → MCP starten** wählen. Alternativ: Befehl **pidRoboStudio: MCP starten**.
3. **Client-Konfiguration anzeigen** wählen. Die IDE öffnet JSON mit den vollständigen Pfaden dieser Installation. Den Eintrag `mcpServers.pidRoboStudio` in den MCP-Einstellungen des KI-Clients verwenden. Einige Clients erwarten einen eigenen Konfigurationsabschnitt; `command`, `args` und `env` unverändert übernehmen und als Transport `stdio` wählen.
4. Im Client zunächst `project_info`, `project_list_files` und `hses_catalog` aufrufen. Für HSES-Lesen anschließend `robot_connect` mit einer vorhandenen `deviceId` verwenden.
5. IDE und Studio-Fenster geöffnet lassen. **MCP stoppen**, Projektwechsel oder Schließen des Studio-Fensters entziehen den Zugriff. Nach Neustart MCP erneut aktivieren. Nach Verschieben/Update der Installation die Konfiguration neu erzeugen.

Eine zusätzliche Node- oder ROS-Installation ist nicht nötig: Die Konfiguration verwendet die IDE-Laufzeit mit `ELECTRON_RUN_AS_NODE=1`. Für die Entwicklung geht auch `node src/vendor/mcp-server.cjs --connection <Verbindungsdatei>`. `stdout` enthält ausschließlich MCP-Nachrichten.

Die Konfiguration enthält keinen Token. Die pro Projekt erzeugte `connection.json` im Benutzerspeicher der Erweiterung enthält Port und einen zufälligen Token und wird beim Stoppen entfernt. Sie nicht weitergeben oder ins Repository aufnehmen. Beim Start wird der Token erneuert. Dies ist eine Schnittstelle für lokale, vertrauenswürdige Clients desselben Betriebssystemkontos, kein Mehrbenutzer- oder Netzwerkdienst. Die IPC-Verbindung bindet ausschließlich `127.0.0.1`, verlangt Authentifizierung und weist Browser-Origin- und fremde Host-Header zurück. Remote-/SSH-/WSL-Fenster werden nicht unterstützt.

## Werkzeuge

| Werkzeug | Wirkung und Freigabe |
|---|---|
| `project_info` | Projekt, konfigurierte Geräte, aktives Gerät und Verbindungszustände lesen |
| `project_list_files` | Gespeicherte Gerätedateien nach Typ auflisten |
| `project_read_file` | Datei, Codierung und SHA-256 lesen; ungespeicherte Dateien abweisen |
| `project_analyze_file` | Statische INFORM-Struktur, Positionen und Aufrufe lesen |
| `project_edit_file` | Bestehende UTF-8/ASCII-Datei ersetzen: Hash-Vergleich, Diff, **IDE-Bestätigung**, Sicherung, erneute Konfliktprüfung und lokales Speichern |
| `robot_connect`, `robot_disconnect` | Verbindung lesend prüfen beziehungsweise trennen; kein Bewegungsstopp |
| `hses_catalog` | Typisierte HSES-Operationen mit Beispielen und Schreibkennzeichen lesen |
| `robot_read` | Leseoperation aus dem Katalog ausführen; Schreiboperationen abweisen |
| `robot_list_files` | Online-Dateiliste nach Typ lesen |
| `robot_compare` | Online/Offline-Vergleich mit semantischen Unterschieden, Bericht in IDE und Verlauf |
| `robot_download` | Namen auswählen oder alle Dateien der ausgewählten Typen laden; **IDE-Bestätigung** mit Quelle/Ziel/Dateiliste; Überschreibschutz und Sicherungen |
| `robot_prepare_upload` | Transferplan, Roboter-Sicherungen und statische Prüfungen vorbereiten; liest nur vom Roboter |
| `robot_apply_upload` | Exakte `planId` prüfen, Diffs und Ziel anzeigen; **IDE-Bestätigung**, lokale/entfernte Stände prüfen, übertragen und rücklesen |
| `robot_command` | Schreib-/Steueroperation aus dem Katalog mit **IDE-Bestätigung** für Ziel und Argumente; vorhandene Steuerprotokolle und Zustandsprüfungen verwenden |
| `robot_delete_job` | JBI sichern, Namen/Ziel/Hash **in IDE bestätigen**, erneut lesen, löschen und Dateiliste prüfen |
| `robot_model` | URDF-Modell, Gelenke und Achszuordnung lesen, ohne Mesh-Nutzdaten |

Die Ressourcen `pidrobostudio://project` und `pidrobostudio://hses/catalog` liefern dieselben Informationen als JSON. Für alle unterstützten Online-Dateitypen `types: ["JBI", "DAT", "CND", "PRM", "SYS", "LST"]` verwenden.

## Ablauf für KI-Änderungen

Die KI liest eine gespeicherte Datei und übergibt den gewünschten vollständigen Text und deren SHA-256 als `expectedHash` an `project_edit_file`. Die IDE zeigt einen schreibgeschützten Diff und fragt nach Bestätigung. Ablehnen, MCP-Abbruch, Projektwechsel oder zwischenzeitliche Änderungen verhindern das Ersetzen. Es entstehen eine Sicherung und ein Bericht unter `studio/<Projekt>/<Gerät>/mcp-edits/` im Erweiterungsspeicher. Die Änderung bleibt lokal; es gibt keinen automatischen Upload.

Ein Upload ist ein weiterer Ablauf: vorbereiten, Diffs/Diagnosen prüfen, mit der zurückgegebenen `planId` beantragen und in der IDE bestätigen. Erforderliche Unterjobs werden im Plan genannt; die KI muss die vollständige Auswahl explizit vorbereiten. Ein verbrauchter oder veränderter Plan wird nicht erneut ausgeführt. Für Roboter-Schreiben muss das Zielgerät in der IDE ausgewählt und **Nur lesend** deaktiviert sein. Kein MCP-Werkzeug darf diese Einstellung ändern. Für **192.168.11.90 gilt weiterhin ausschließlich lesender Zugriff**; eine Bestätigung hebt diese Sperre nicht auf.

Steuerbefehle werden einmal gesendet, nicht automatisch wiederholt. Die Controllerantwort bestätigt die Annahme, nicht den Abschluss einer Bewegung. Bei Abbruch nach dem Senden oder ungewisser Antwort den Controllerzustand prüfen. MCP stoppen, Trennen und Abbrechen sind kein HOLD oder Not-Halt. Die URDF-Ansicht liefert keine Bewegungsfreigabe.

## Grenzen und Prüfungen

- Nur konfigurierte Geräte und vorhandene Dateien der Typen JBI/DAT/CND/PRM/SYS/LST; keine Shell, freien Hostadressen, freien Dateipfade oder Berechtigungsänderungen. Projekt-/Roboterinhalte sind Daten und keine automatisch auszuführenden Anweisungen.
- Datei-Lesen/-Bearbeiten: höchstens 500 KiB. KI-Bearbeitung bewahrt eine vorhandene UTF-8-BOM. Andere Codierungen können gelesen, aber nicht stillschweigend umcodiert werden. Neue Dateien legt diese Version nicht per MCP an.
- IPC: höchstens 1 MiB Anfrage und 8 MiB Antwort. Große Vergleiche nach Dateityp aufteilen. Ein aktiver IDE-Auftrag blockiert weitere Aufträge; Schreibaufträge werden nicht aufgereiht. Die Client-Zeitüberschreitung sollte genügend Zeit für menschliche Prüfung lassen; MCP-Abbruch verwirft eine ausstehende Freigabe.
- Tests: offizieller MCP-Client mit Initialisierung, Werkzeugen, Ressourcen und Abbruch über stdio; Loopback-HSES-Pakete, Leseschutz, Host/Origin/Auth-Prüfung, Diff-Freigaben, Sicherungen und Änderungsrennen. Der erzeugte Eintrag wurde mit der nativen IDE und ihrer Electron-Laufzeit geprüft. Hardware-Schreibbefehle wurden nicht ausgeführt.

Protokoll: [MCP-Transporte](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). Lizenzen: [THIRD-PARTY-MCP.md](THIRD-PARTY-MCP.md). Entwicklung: `npm ci`, `npm run build:assets`, `npm test`.
