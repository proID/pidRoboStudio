# pidRoboStudio – internes Engineering 0.5.8

Neu in 0.5.8: Über **＋ / Roboter hinzufügen** wird stets ein neues Gerät mit eigener ID angelegt. **Eigenschaften** bearbeitet ausschließlich das gewählte Gerät. Eine zuvor bearbeitete Geräte-ID bleibt beim erneuten Hinzufügen nicht im Formular stehen. Bereits vorhandene Geräte samt Einstellungen bleiben erhalten; jedes Gerät benötigt weiterhin einen eigenen, nicht überlappenden Quellordner.

Die Vergleichsanzeige übernimmt nach Einzel- und Mehrfachübertragungen die bereits empfangenen Daten direkt. Es gibt keine zusätzliche Roboterabfrage zur Aktualisierung. Uploads lesen weiterhin zur Transferprüfung zurück; diese Rücklesung wird gespeichert und auch bei Abweichungen für die betroffene Zeile verwendet. Unterschiedliche Bytes bleiben als **Geändert** mit Hinweis sichtbar, ohne Fehler-Popup oder automatischen Gesamtvergleich. **Unterschied** zeigt beide Stände; **Online übernehmen** übernimmt den tatsächlichen Roboterstand lokal. Unbekannte Übertragungsergebnisse werden nicht als erfolgreich bestätigt.

Hat sich eine Datei seit dem Vergleich geändert, wird ausschließlich ihre Zeile aus den beim Transfercheck gelesenen Daten aktualisiert. Der Transfer wird dabei noch nicht ausgeführt; die gewünschte Aktion erneut anklicken. Ungeklärte Zeilen können über **Datei aktualisieren** gezielt neu gelesen werden. Die übrigen Vergleichsergebnisse bleiben mit ihrem bisherigen Stand sichtbar; Tab, Auswahl, Dateitypen und Scrollposition bleiben erhalten. **Vergleichen** startet bei Bedarf einen neuen vollständigen Vergleich.

**Online übernehmen** lädt die Online-Datei aus einer Vergleichszeile in das lokale Geräteprojekt; **Zum Roboter senden** überträgt ihren Offline-Stand. Beide Aktionen übertragen direkt per Klick, ohne automatischen Unterschied oder Bestätigungs-Popup. **Unterschied** öffnet die schreibgeschützte Vorschau bei Bedarf. Andere angehakte Dateien und Unterjobs werden nicht mitübertragen. Der vorherige Stand wird gesichert, ein Upload anschließend zurückgelesen und geprüft. Bei gleichen oder fehlerhaften Zeilen erscheinen keine Transferbuttons, bei einseitigen Dateien nur die passende Richtung. „Nur lesend“, Abbrechen, Verbindungsstatus und ungespeicherte Editoränderungen bleiben berücksichtigt. MCP-/KI-Aufträge benötigen weiterhin die Bestätigung in der IDE.

Seit 0.5.3 öffnet die Projektauswahl den zugehörigen Ordner auch im Explorer und stellt die Studio-Ansicht nach einem notwendigen Fensterneustart wieder her.

Neu in 0.5.2: [YMConnect-Gelenkwinkel, automatische Zuordnung passender HC20-Modelle und mitgelieferter Windows-Hilfsprozess](YMCONNECT.md). Die Winkelabfrage arbeitet ausschließlich lesend.

Neu in 0.5.1: [Live-Pulse ohne Kalibrierungsblockade, stabile Oberfläche und einstellbare HSES-Intervalle](LIVE-UPDATES.md).

Neu in 0.5.0: mitgelieferte [HC20-/HC20DTP-Modelle](ROBOT-3D.md) und [MCP für KI-Clients mit Bestätigung in der IDE](MCP.md).

Seit 0.2.2 heißt die Anwendung **pidRoboStudio**. Die technische Erweiterungs-ID `local.yaskawa-inform`, Befehle und Einstellungen unter `inform.*` sowie `proinform.project.json` bleiben kompatibel. Beim Wechsel vom bisherigen portablen Paket nach dem Schließen die vorhandene `data`-Ablage übernehmen; dadurch bleiben Profile und Historie erhalten. Die Binärdatei des zugrunde liegenden Code-OSS-Pakets heißt weiterhin `VSCodium.exe`; der Einstieg ist **`pidRoboStudio.exe`** mit PIDVISION-Symbol. Die bisherige `pidRoboStudio.cmd` bleibt als Weiterleitung für vorhandene Verknüpfungen erhalten.

Neu in 0.4.0: [URDF/WebGL und Live-Achsen](ROBOT-3D.md) sowie [HSES-Steuerung und genaue Grenzen](HSES-CAPABILITIES.md).

Seit 0.3.0: [Live-Diagnose, Traces, Basisstände, Semantik, Positionen und Projektarchive](ENGINEERING.md). Herstellervergleich und ursprüngliche Priorisierung: [Feature-Recherche](FEATURE-RESEARCH.md).

## Start

Windows x64: das aktuelle ZIP aus `dist/` vollständig in einen beschreibbaren Ordner entpacken und **`pidRoboStudio.exe` per Doppelklick starten**. Es öffnet sich kein CMD-Fenster. Auch laufende Fenster und die Taskleiste verwenden das PID-Symbol. Nach einem Update die Anwendung neu starten; eine früher angeheftete VSCodium-Verknüpfung gegebenenfalls lösen und das laufende pidRoboStudio erneut anheften. Für einen Start vom Desktop eine Verknüpfung zur EXE anlegen; die EXE nicht aus dem Programmordner herauskopieren. Editor, INFORM-Erweiterung, Studio und YMConnect-Laufzeit sind enthalten; eine vorhandene VS-Code-Installation ist nicht erforderlich. Einstellungen und Historie liegen in der portablen `data`-Ablage. Beim Start wird Studio geöffnet, ohne automatisch eine Roboterverbindung aufzubauen.

Alternativ `yaskawa-inform-0.5.8.vsix` in VS Code installieren und **INFORM: pidRoboStudio öffnen** ausführen. Das INFORM-Symbol in der Aktivitätsleiste enthält zusätzlich den Gerätebaum und die bestehenden Projekt-/Variablenansichten.

## Projekt und Geräte

1. Einen lokalen, vertrauenswürdigen Projektordner öffnen. In Studio **Neues Projekt** wählen oder die vorhandene `proinform.project.json` über **Projekt öffnen** auswählen.
2. Mit **＋** einen Roboter hinzufügen: Name, IPv4-Adresse, UDP-Dateiport (Standard 10041), Profil und Sprachumfang eintragen. Ohne Pfadangabe entsteht `Robots/<Name>/Data`; ein vorhandener relativer Datenordner kann weiterhin angegeben werden.
3. **Nur lesender Roboterzugriff** bleibt zunächst aktiviert. Dieses Geräteprofil sperrt Upload, Wiederherstellung, Löschung sowie alle Schreib- und Steuerbefehle auf dem Roboter. Offline-Dateien können weiterhin bearbeitet werden.
4. **Verbinden** prüft den HSES-Dateikanal und wird bei bestehender Verbindung zu **Trennen**. **Alle verbinden** verbindet die Projektroboter nacheinander; bestehende Verbindungen bleiben erhalten, einzelne Fehler verhindern die übrigen Verbindungsversuche nicht. Die Geräteauswahl bleibt bestehen und das Ergebnis nennt verbundene Geräte und Fehler. **HSES erreichbar** bedeutet eine aktuelle Antwort, keine Aussage über Betriebsart, Servos oder sichere Bewegungszustände. Das Controllerprofil ist die Benutzervorgabe, keine automatische Erkennung. **Trennen** beendet die Verbindung des ausgewählten Roboters und bricht einen laufenden Sammelverbindungsauftrag ab; andere bestehende Verbindungen bleiben erhalten.

Neue Projekte erhalten diese Ablage:

```text
Projektordner/
├── proinform.project.json
├── Doku/                       Projektweite Dokumente
└── Robots/
    └── <frei gewählter Name>/
        ├── Data/
        │   ├── JBI/
        │   ├── DAT/
        │   ├── CND/
        │   ├── PRM/
        │   ├── SYS/
        │   └── LST/
        └── Doks/               Roboterspezifische Dokumente
```

**Doku (Projekt)** und **Doks (Roboter)** öffnen die jeweilige Ablage im Dateimanager. Dort lassen sich beispielsweise PDF-Dateien, Tabellen mit Variablenbereichen und weitere Unterordner ablegen. Die Ansicht **Roboterdateien** zeigt dieselbe Struktur. Projektarchive nehmen beide Dokumentbereiche einschließlich Unterordnern und beliebiger Dateitypen mit auf; ungespeicherte Dokumente verhindern den Export.

Neue Roboter verwenden standardmäßig ihren Namen als Ordnernamen; für das Dateisystem unzulässige Zeichen werden ersetzt. Der Datenpfad bleibt beim späteren Umbenennen des Anzeigenamens erhalten. Downloads, **Alles laden** und der Importassistent sortieren neue Dateien in `Data/<Dateityp>/`. Bereits vorhandene Dateien werden an ihrem bisherigen Ort aktualisiert und weiterhin vor dem Überschreiben gesichert. Leere Ordner werden beim Öffnen wiederhergestellt.

Bestehende Projekte behalten ihre bisherigen Datenpfade und Dateien. Bei einem bisherigen Ordner wie `robots/r1` wird `robots/r1/Doks` ergänzt. Der Eintrag `folder` in `proinform.project.json` bezeichnet weiterhin die Datenquelle; bei der neuen Struktur ist dies `Robots/<Name>/Data`. `Doku` und `Doks` werden von Datenvergleich, Upload und Jobindex ausgeschlossen, auch wenn darin JBI- oder DAT-Dateien liegen.

Jedes Gerät erhält einen eigenen Datenordner. Ordner dürfen sich nicht überlappen; Dateinamen innerhalb eines Geräts müssen auch über Unterordner eindeutig sein. Gleichnamige Jobs verschiedener Geräte werden getrennt indiziert. `.git`, `node_modules`, `.inform-studio`, `.inform-reports`, `backups` und `snapshots` sowie symbolische Verknüpfungen werden beim Quellscan ausgelassen. `.inform-symbols.json` liegt im jeweiligen Geräteordner. Vorhandene JBI-Dateien werden beim Anlegen eines Projekts nicht verändert.

Minimales Projekt:

```json
{
  "version": 1,
  "name": "Anlage 01",
  "devices": [{
    "id": "r1",
    "name": "Roboter 1",
    "host": "192.168.11.90",
    "port": 10041,
    "profile": "yrc1000micro",
    "folder": "Robots/Roboter 1/Data",
    "readOnly": true,
    "languageLevel": "expanded",
    "installedOptions": []
  }]
}
```

Externe Änderungen der Projektdatei mit **Ansicht aktualisieren** einlesen. Ein bereits geöffnetes Projekt wird beim Speichern nicht unbemerkt überschrieben. Roboterverbindungen im Studio sind auf lokale Windows-Fenster beschränkt; SSH/WSL-Fenster werden abgewiesen.

## Dateien laden und vergleichen

- **Alles laden** lädt sämtliche HSES-Dateilisten für JBI, DAT, CND, PRM, SYS und LST und anschließend deren Dateien. Dies ist kein CMOS-/Systembackup. Nicht unterstützte Listen oder Lesefehler werden gemeldet.
- **Vom Roboter laden** berücksichtigt die markierten Dateitypen und gegebenenfalls ausgewählte Dateizeilen. Ohne Zeilenauswahl werden alle Dateien der markierten Typen geladen. Vorhandene lokale Dateien benötigen eine Überschreibbestätigung und werden vorher gesichert. Ungespeicherte oder während des Downloads geänderte Dateien werden nicht überschrieben.
- **Vergleichen** erstellt eine dauerhafte Tabelle: Gleich, Geändert, Nur online, Nur offline oder Fehler. Maßgeblich sind die gespeicherten Bytes einschließlich Codierung und Zeilenenden. **Unterschied** öffnet schreibgeschützte Momentaufnahmen; links online, rechts offline.
- Vergleiche werden pro Datei aufgenommen, nicht atomar für den gesamten Controller. Erneut vergleichen, um Änderungen seit der Aufnahme zu sehen. Der Jobgraph und die normalen JBI-Editoren bleiben verfügbar.

## Transfers und Sicherungen

In einem ausdrücklich zum Schreiben freigegebenen Geräteprofil: Dateien auswählen → **Upload prüfen** → Unterschiede prüfen → **Auf Roboter laden** → konkrete Zieldateien und Adresse bestätigen. Die Vorbereitung liest und sichert den vorhandenen Roboterstand, prüft JBI-Struktur und Controllerdiagnosen und fixiert die Nutzdaten über SHA-256. Vor dem ersten Schreiben wird der gesamte lokale Satz erneut geprüft; unmittelbar vor jeder Datei wird der Roboterstand erneut gelesen. Dateien werden seriell übertragen und zurückgelesen.

Ein Fehler beendet den Satz. Mehrdateiübertragungen sind nicht atomar und werden nicht automatisch zurückgerollt. Der Bericht unterscheidet vorbereitet, übertragen/bestätigt, bytegleich verifiziert und ungewiss. Nach einem Prozessabbruch können Berichte auf `running`, `validating` oder `uploading` stehen bleiben: Sie dokumentieren den letzten gespeicherten Schritt, keinen weiterhin laufenden Prozess. Solche Schreibvorgänge gelten bis zum erneuten Lesen als ungeklärt und werden nicht automatisch wiederholt.

**Verlauf & Sicherungen** zeigt bis zu 100 aktuelle Berichte. **Bericht** öffnet Prüfsummen, Ergebnisse und lokale Snapshotpfade. **Sicherung vorbereiten** bereitet vorhandene Originaldateien als neuen Transfer vor; erneut prüfen und bestätigen. Neu angelegte Roboterdateien werden beim Wiederherstellen nicht gelöscht. **Lokal wiederherstellen** stellt geprüfte Download-Sicherungen im Geräteordner wieder her und sichert den zuvor aktuellen Stand.

Berichte und unveränderte Dateibytes liegen im Erweiterungsspeicher unter `studio/<Projektkennung>/<Geräte-ID>/<Vorgang>/`. Sie werden nicht als Projektquellen indiziert. Für eine vollständige Sicherung der Arbeitsumgebung Projektordner und portable `data`-Ablage gemeinsam sichern. Projektarchive, Basisstände und die ausdrücklich bestätigte Bereinigung alter Vergleiche sind in [Engineering-Funktionen](ENGINEERING.md) beschrieben.

## Entwicklung und Auslieferung

```powershell
npm ci
npm run build:assets
npm run build:native
npm test
npm run test:host
npm run package
npm run studio:build
```

`test:host` nutzt standardmäßig die lokal installierte Microsoft-VS-Code-Anwendung mit einem isolierten Testprojekt und Profil. Abweichender Host: `node tools/test-studio-host.js <Pfad-zur-EXE>`. Für die bereits gebündelte Erweiterung `--packaged` ergänzen. Tests bauen nur lokale Daten auf und verbinden keinen Roboter.

`tools/build-studio.ps1` lädt den offiziellen Windows-x64-Archivstand **VSCodium 1.135.06055**, prüft den fest hinterlegten SHA-256-Wert, integriert diese Erweiterung und schreibt Manifest, ZIP und ZIP-Prüfsumme nach `dist`. Ein vorhandenes Zielverzeichnis wird nicht überschrieben. Der Build legt die Eingaben fest; Zeitstempel führen zu unterschiedlichen ZIP-Hashes bei erneuten Builds. Upstream-Lizenzen, Drittanbieterhinweise und Binärressourcen bleiben enthalten. Das Paket verwendet keinen Microsoft Marketplace und keinen automatischen Upstream-Updater. [Upstream-Release](https://github.com/VSCodium/vscodium/releases/tag/1.135.06055).

Updates: Studio schließen, neue Version in einen neuen Ordner entpacken und die bestehende `data`-Ablage übernehmen. Projektordner bleiben separat. Vorversion und Sicherung bis zur Prüfung behalten. Ältere Projekte im bestehenden Format 1 erhalten kompatible Diagnose-Defaults; unbekannte Versionen werden abgewiesen. Ein eigener signierter Installer und automatische Updates sind spätere Ausbauschritte.

## Verifikation am 23.09.2026

- Bestehende Sprach-/Projekt-Tests sowie 46 HSES-/Studio-Testfälle bestanden: UDP-Simulator, Bytevergleich, Timeout/Abbruch, lokale und entfernte Konflikte, Sicherungsmanipulation, Schreibschutz, Rücklesen, Wiederherstellung, Teilfehler und Gerätesperren.
- Reale Extension-Host-Prüfung sowohl in Microsoft VS Code als auch im gebauten Code-OSS-/VSCodium-Paket mit der gebündelten Erweiterung: Aktivierung, Studio-Webview, Öffnen/erneutes Anzeigen, getrennte Definitionen und Variablenverweise zweier Geräte mit gleichnamigen Jobs. Beide Prozesse beendeten den Test mit Exitcode 0; Profile und Projekte waren isoliert.
- Browserprüfung der echten Studio-HTML/CSS/JS-Oberfläche mit synthetischen Daten; dieser Harness stellt keinen Roboterverkehr her.
- Autorisierter YRC1000micro, **192.168.11.90, ausschließlich lesend**: 38 JBI, 55 DAT, 6 CND, 19 PRM, 1 SYS und 2 LST aufgelistet. Zwei Jobs heruntergeladen; Vergleich aller 38 Jobs: 2 gleich, 36 nur online, 0 Fehler. **Keine Uploads oder Steuerbefehle.** Lokale Nachweise: `tmp/studio-hardware-readonly-20260923/hardware-result.json`.

Realer Upload/Wiederherstellung und andere Controller-/Softwarestände sind nicht hardwarevalidiert. Das interne Werkzeug enthält keinen Controllercompiler und keine Bewegungssteuerung. Die neue räumliche Ansicht zeigt statische Zielpunkte, keine simulierte Roboterbewegung. Der Diagnose-Hardwaretest und neue Engineering-Tests sind in [Engineering-Funktionen](ENGINEERING.md) dokumentiert; der ursprüngliche [IDE-Plan](IDE-PLAN.md) bleibt als Architekturgrundlage erhalten.
