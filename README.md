# pidRoboStudio

Neu: **Live & 3D** zeigt Roboter, Live-Status, Cube-Zonen, TCP und Tool-Interferenz in einer Ansicht. Die Geometrie kann aus lokalen Controllerexporten oder ausschließlich lesend über HSES geladen werden. Sichtbarkeit, einzelne Zonen, Werkzeugwahl und Modellbezüge werden pro Gerät gespeichert. Bedienung und unterstützte Formate: [3D-Bedienung](docs/ROBOT-3D.md).

**Alle verbinden** verbindet die Roboter im Projekt und überspringt bereits bestehende Verbindungen. In **Live & 3D** stehen Diagnosekacheln oberhalb des Viewers; die Live-Achsen aller verbundenen Roboter werden automatisch gelesen. Projektroboter, STEP-Anlagenimport und Modellsetup liegen im aufklappbaren Bereich **Roboter im Projekt & Anlagenmodell** unterhalb des Viewers.

Language support for Yaskawa/Motoman INFORM job files (`.JBI`) and pidRoboStudio, a graphical engineering workspace for internal use.

Repository: [proID/pidRoboStudio](https://github.com/proID/pidRoboStudio). Entwicklung mit Codex: [Worktree-Setup](docs/WORKTREES.md).

## pidRoboStudio 0.5.13

**Namen vom Roboter importieren** steht unter **Projektdateien** neben **Jobgraph** und unter **Werkzeuge & Hilfe**. Nach **Verbinden** lädt der Button automatisch alle unterstützten Online-Namensdateien, sichert bisherige lokale Stände und aktualisiert die Anzeigenamen dieses Roboters – ohne Dateiauswahldialog. Dateityp-Häkchen und ausgewählte Projektzeilen spielen dabei keine Rolle. Für Dateien vom PC gibt es separat **Werkzeuge & Hilfe → Lokale Namensdateien importieren …**. Unterstützt: VARNAME, IONAME, EXIONAME, TMNAME, IOMNAME und FLNAME.DAT.

Beim Herunterladen einer solchen Datei werden die Namen automatisch für diesen Roboter aktualisiert. Beim Zuweisen eines roboterweiten Variablen-/Signalnamens im JBI-Editor wird die passende lokale DAT-Datei direkt mitgeschrieben. Dafür muss die originale Namensdatei mit einem passenden/freien Platz bereits geladen oder importiert sein. Jobbezogene Anzeigenamen bleiben auf den Job beschränkt. Die Dateien werden dabei nicht automatisch zum Roboter hochgeladen. Details: [Namenssynchronisierung](docs/NAME-SYNC.md).

Neu in 0.5.10: Über **Markierung** in einer Dateizeile lassen sich JBI-Jobs **als archiviert markieren** und beliebige Einzeldateien **vom Vergleich ausschließen**. Archivierte Jobs dienen als Referenz; der Ausschluss eignet sich beispielsweise für Laufzeitdaten. Beide Markierungen blenden die Dateien sofort aus **Online / Offline** aus und überspringen ihre Inhalte bei späteren Vergleichen. **Ausgeblendete anzeigen** macht die Markierungen sichtbar und ermöglicht das Aufheben, auch ohne Verbindung. Die Anzahl ausgenommener Dateien bleibt sichtbar. Nach dem Aufheben eine zuvor übersprungene Datei erneut vergleichen.

Die Listen `archivedJobs` und `comparisonExcludedFiles` werden pro Roboter in `proinform.project.json` gespeichert. Es werden keine Dateien gelöscht, verschoben oder auf dem Roboter verändert. Projektdateien, Downloads und Sicherungen bleiben verfügbar; Archivierung ist eine manuelle Kennzeichnung und keine automatische Feststellung, dass ein Job unbenutzt ist. Dateien werden nicht pauschal nach Dateityp ausgeschlossen.

Neu in 0.5.9: Einzelne Projektdateien direkt über **Vergleichen** oder **Vom Roboter laden** in der jeweiligen Zeile bearbeiten. Für mehrere Dateien die Kästchen markieren und **Auswahl vergleichen** bzw. **Auswahl laden** verwenden. **Einzelne Dateien laden …** öffnet eine durchsuchbare Online-Dateiauswahl für die markierten Dateitypen, auch wenn die Dateien lokal noch fehlen. Bestehende lokale Dateien werden nach Bestätigung mit Sicherung ersetzt.

Neu in 0.5.8: **Roboter hinzufügen** vergibt immer eine neue Geräte-ID. Das Formular trennt Anlegen und Bearbeiten ausdrücklich; auch nach dem Bearbeiten oder Abbrechen eines anderen Geräts bleiben vorhandene Roboter unverändert. Mehrere Roboter behalten getrennte Quellordner und Einstellungen.

Übertragungen aktualisieren die betroffenen Vergleichszeilen direkt aus den empfangenen Daten, ohne weitere Roboterabfrage oder Gesamtvergleich. Rückleseabweichungen bleiben als Unterschied prüfbar. Tabelle, Auswahl und Scrollposition bleiben erhalten. **Datei aktualisieren** prüft eine ungeklärte Zeile gezielt; **Dateitypen vergleichen** startet ohne Dateiauswahl den vollständigen Vergleich der markierten Typen.

Neu in 0.5.2: **YMConnect liest Gelenkwinkel direkt vom Controller**. Unter **Verbinden → Live & 3D → Live-Achsen lesen** erscheinen Pulse und Winkel in Grad; das passende HC20DTP-Modell folgt ohne manuelle Pulsfaktoren. Die Windows-x64-Pakete enthalten den lesenden Hilfsprozess und seine Laufzeitdateien. Auf dem Roboter muss dafür nichts installiert werden. Einstellungen, Modellprüfung und Fehlerverhalten: `docs/YMCONNECT.md`.

Neu: **Live & 3D → HC20-Modell wählen** lädt die mitgelieferten ROS-Industrial-Modelle samt Meshes für HC20/HC20DT/HC20XP oder HC20DTP. **KI / MCP** verbindet einen lokalen KI-Client mit Projektdateien, Analysen und HSES. Änderungen werden in der IDE geprüft und bestätigt; „Nur lesend“ bleibt verbindlich. Einrichtung und Grenzen stehen in `docs/MCP.md` und `docs/ROBOT-3D.md` (im Paket enthalten).

**INFORM: pidRoboStudio öffnen** öffnet die Geräte- und Projektoberfläche: Roboterprofile mit eigenen Quellordnern, Verbinden/Trennen, „Alles laden“, Online/Offline-Vergleich nach Dateityp, schreibgeschützte Diffs, Transfer-Vorschau und Sicherungsverlauf. Neue Geräte sind standardmäßig **nur lesend**. Es erfolgt keine automatische Roboterverbindung.

Zusätzlich zur VSIX gibt es ein eigenständig startbares Windows-x64-Paket auf Code-OSS-/VSCodium-Basis: Das aktuelle ZIP aus `dist/` vollständig entpacken und **`pidRoboStudio.exe` per Doppelklick starten**. Der Starter trägt das PIDVISION-Symbol und öffnet kein CMD-Fenster. Für den Desktop eine Verknüpfung zur EXE erstellen; die EXE selbst muss im vollständigen Programmordner bleiben. VS Code muss dafür nicht installiert sein. Dies ist ein internes portables Pilotpaket; signierter Installer und automatische Updates gehören noch nicht dazu.

Neu in 0.5.1: Live-Pulse funktionieren auch ohne bestätigte 3D-Zuordnung. Die Oberfläche behält Zeichenfläche und Eingabefelder bei Live-Updates. Achsen werden standardmäßig alle 500 ms, Diagnosedaten alle 1.000 ms gelesen; Soll-/Istintervall und Abfragedauer sind sichtbar. Einstellungen: `inform.hses.poseIntervalMs` und `inform.hses.monitorIntervalMs`. Ursachen und Messungen: `docs/LIVE-UPDATES.md`.

Projektformat, Bedienung, Build und dokumentierte Testgrenzen stehen in `docs/STUDIO.md`, der Umsetzungsstand zum IDE-Plan in `docs/IDE-PLAN.md` (beide im Paket enthalten).

Neu in 0.4.0: lesende Live-Diagnose und Watchlisten, Signalaufzeichnung mit Offline-Wiedergabe, semantische Vergleiche, Basisstände mit Drei-Wege-Konflikten, Positions-/Tool-/Frame-Inspektor, statische räumliche Zielvorschau, Transferabhängigkeiten, Projektarchive, lokale Wiederherstellung, Demo und Programmierhilfe. Bedienung und konkrete Grenzen: `docs/ENGINEERING.md`. Der Herstellervergleich steht in `docs/FEATURE-RESEARCH.md`.

## Features

- Lokale Variablen werden je Job gegen `///LVARS LB,LI,LD,LR,LS,LP,LBP,LEX` geprüft: Anzahl 1 erlaubt Index 0. Fehlende Reservierungen und direkte Indexüberschreitungen sind Fehler am Zugriff; fehlerhafte oder mehrfache Header werden am Header gemeldet. Dynamische Indizes werden nicht geschätzt, direkt verwendete lokale Indexvariablen aber geprüft. Kommentare, Strings, ARGINFO-Texte und COMM sind ausgenommen. LPX wird ohne belegte Gruppenzuordnung nicht auf eine Reservierungsfamilie abgebildet. Die Prüfung verändert keine Reservierungen und gilt für Editor, Projektanalyse und Upload. Quelle: [Yaskawa INFORM Header Fields, Abschnitt 2.17](https://knowledge.motoman.com/hc/en-us/articles/21577951275031-INFORM-Header-Fields).

- Befehls-Hover zeigt die erwartete Syntax als Codeblock, einschließlich optionaler Parameter und Alternativen. Die Angaben verwenden die Regeln der Syntaxprüfung. Unvollständig dokumentierte Optionsbefehle zeigen bestätigte Beispiele oder einen Hinweis auf fehlende Parametersyntax; vorhandene Beschreibungen und Quellen bleiben erhalten.

Positionsheader werden ausschließlich über **Rechtsklick im JBI-Editor → INFORM: Job-Header generieren** ergänzt. Öffnen, Bearbeiten und Speichern starten keine Header-Erzeugung. Der Befehl ändert den Editorinhalt und kann rückgängig gemacht werden; gespeichert wird anschließend wie gewohnt. Vorhandene Punkte bleiben erhalten; nur fehlende direkt verwendete Positionen werden ergänzt und NPOS angepasst.

- Positionsheader über das Kontextmenü: Fehlende direkt verwendete P-Punkte werden aus aktuellen Online-Werten des zugeordneten Roboters oder eindeutigen Datensätzen im Geräteprojekt ergänzt, einschließlich Tool, Koordinatentyp, User-Frame und RCONF. Aktuelle Werte aus der Variablentabelle werden wiederverwendet; weitere fehlende P-Werte werden über die bestehende Verbindung ausschließlich lesend abgefragt. Das Nachladen ist auf 800 ms begrenzt und öffnet keine Verbindung. Online-Werte haben für fehlende Punkte Vorrang vor historischen JBI-Ständen; vorhandene Punkte bleiben erhalten. Online-Ergänzungen unterstützen einzelne RB1-Jobs mit sechs Achsen, ohne erweiterte Konfiguration oder belegte Zusatzachsen. Offene Jobs liefern ihren aktuellen Editorstand; `///NPOS` zählt C- und P-Datensätze neu. Fehlende oder widersprüchliche Quelldaten werden gemeldet und lassen den Positionsheader unverändert. C-Punkte sind joblokal und werden nicht aus anderen Jobs übernommen. Bei Dateien außerhalb eines Projekts wird nur der eigene Ordner durchsucht. Die frühere Einstellung `inform.positions.updateHeaderOnSave` hat keine Wirkung mehr. Datenformate: [Yaskawa HSES-Positionsdaten](https://knowledge.motoman.com/hc/en-us/articles/21820464217239-High-Speed-Ethernet-Server-Read-Position-Data) und [INFORM-Header](https://knowledge.motoman.com/hc/en-us/articles/21577951275031-INFORM-Header-Fields).

- Grafischer KOP-Editor für `CIOPRG.LST`: Kontakte, Parallelzweige, Zeit-/Zähl- und Rechenbausteine, Netzwerksuche, Querverweise und separat gespeicherte JSON-Kommentare. Systemlogik bleibt lesend; lokale Sicherungen und Konfliktprüfung schützen die Dateien. Bedienung und Grenzen: [Kontaktplan-Editor](docs/LADDER-EDITOR.md).

- Syntax highlighting, command completion and unknown-command diagnostics share a catalog verified against Yaskawa INFORM manual 181276-1CD.
- Nested folding for `IFTHEN`/`IFTHENEXP`, `SWITCH`, `FOR`, `WHILE` and `WHILEEXP` blocks.
- Highlighting for instructions, structured control words, comments, strings, numbers, operators, job headers, labels, signals, controller values and INFORM variables.
- Direct, local, `$`, negative and indexed variable forms such as `I090`, `LI001`, `$B[1]`, `LPX001` and `-D001`.
- Snippets for IF/ELSE, SWITCH, FOR and WHILE blocks.
- Completion for all imported instructions, local labels and `JOB:` targets in the workspace.
- Hover help for structured language and common instructions.
- Live diagnostics for block pairing, branch placement, labels, NEXT variables and documented length limits.
- Go to Definition, Find References and Rename for local labels; Go to Definition for workspace jobs.
- Job-Navigation: Doppelklick auf `CALL` oder `JOB:NAME` in einem statischen `CALL JOB:NAME` öffnet den lokalen Zieljob desselben Roboters. Der Zurück-Pfeil in der Editor-Titelleiste (**Zurück zum aufrufenden Job**) kehrt zur gespeicherten Auswahl und Scrollposition zurück. Der Verlauf unterstützt beliebig viele Ebenen; beide Dateien bleiben als Tabs geöffnet, ungespeicherte Änderungen bleiben erhalten. Alternativ steht **INFORM: Aufgerufenen Job öffnen** im Kontextmenü und in der Befehlspalette bereit. Fehlende oder mehrdeutige Ziele werden gemeldet. Technisch wird die vollständige Wortauswahl per Maus erkannt; auch das exakte Markieren desselben Wortes mit der Maus kann den Aufruf öffnen.
- Document symbols and an INFORM formatter (`Format Document`) using YRC1000micro indentation, three-digit direct variables such as `D000`, CRLF, and final-line conventions.
- Project-wide reference counts appear only when hovering a variable, position, signal, or register; the hover link opens all live locations without adding permanent editor decorations. Rebuild the remaining project index on demand with **INFORM: Projektindex und Verweise aktualisieren**.
- Virtual variable names from `.inform-symbols.json`: inlay hints, hover text and alias completion without changing the JBI file.

Die Syntaxprüfung kontrolliert auch die JBI-Formatkonvention: **ein Tabulator je Blockebene**, anschließend **ein Leerzeichen vor eingerückten Befehlen**; vor eingerückten Apostrophkommentaren steht kein zusätzliches Leerzeichen. `CASE` und `DEFAULT` stehen auf der Ebene ihres `SWITCH`, Header beginnen in Spalte 0. Zwischen Befehl und Argumenten wird ein Leerzeichen erwartet (auch zwei nach DIV, nach SET-/MUL-/DIV-Zielvariablen sowie vor Exponentialkonstanten in SET EXPRESS); Tabulatoren, mehrfache Trennleerzeichen und Leerzeichen am Befehlsende werden gemeldet. Zeichenketten, Kommentartexte und Positionsdaten werden dabei ausgespart. **Dokument formatieren** korrigiert die Einrückung und Trennzeichen, unabhängig von der eingestellten Tabulatorbreite des Editors.

Diese Meldungen heißen `inform-indentation` und `inform-spacing` und sind standardmäßig **Formatwarnungen**. Das Handbuch beschreibt auf Seite 1-30 die einstellbare Anzeigeeinrückung über S2C693; daraus folgt keine allgemeine Vorschrift für Tabulatorbytes in externen JBI-Dateien. Die Prüfung verwendet deshalb die bestehende Projektkonvention. Formatwarnungen allein blockieren keinen Upload; unbekannte Befehle und strukturelle Syntaxfehler bleiben Fehler.

## Watchwerte und Programmprüfung (0.5.19)

In **Mehr → Diagnose & Aufzeichnung → Variablen, I/O & Aufzeichnung** steht neben jedem Istwert ein Schreibfeld mit **Schreiben**. **Alle schreiben** übernimmt die eingegebenen Werte; Live-Updates behalten Eingaben bei. Das Gerät muss verbunden und zum Schreiben freigegeben sein. Der Bestätigungsdialog listet Ziel und Werte. Vorwerte werden lokal gesichert, Schreibwerte zurückgelesen. Sammelaufträge stoppen beim ersten Fehler; bereits geschriebene Werte bleiben bestehen. IN#/OT# sind nur lesbar; IO-Bytes 2701–2956 und Register 0–559 sind gemäß HSES-Schreibgrenzen freigegeben.

Leerzeilen (auch nur Leerzeichen/Tabs) im `//INST`-Teil werden mit `empty-instruction-line` als Fehler markiert und von der Upload-Prüfung abgewiesen. Zeile entfernen oder mit `'` als Kommentar kennzeichnen. Ein abschließender Zeilenumbruch ist gültig.

## Gemeinsame 3D-Szene und automatische Diagnose (0.5.11)

**Positionen & Bahn** zeigt jetzt das gespeicherte Robotermodell und eigene STEP-/STP-Modelle zusammen. Über **STEP hinzufügen** importieren; anschließend Position, Drehung, Skalierung, Sichtbarkeit und Bezug (Basis oder Roboter-Link) einstellen. **Job räumlich anzeigen** ergänzt die Zielpunkte nach ausdrücklicher Zuordnung des Bezugssystems. Einzelheiten: [3D-Bedienung](docs/ROBOT-3D.md).

Die Diagnose in **Live & 3D** startet beim Öffnen automatisch für alle verbundenen Roboter. Die Live-Achsen werden auch in **Positionen & Bahn** automatisch gelesen. Beim Verlassen der jeweiligen Ansicht und beim Ausblenden/Schließen des Studio-Fensters pausieren die Abfragen; beim Zurückkehren starten sie erneut. Eine Verbindung zum Roboter wird weiterhin ausdrücklich hergestellt.

## URDF und erweiterte HSES-Funktionen (0.4.0)

Der Reiter **Live & 3D** importiert URDF mit STL-/DAE-Meshes, zeigt Gelenkregler, FK und Offline-IK und liest Live-Achsen. Für die Nachführung wird eine zum Modell passende Winkelzuordnung oder eine bestätigte Pulszuordnung benötigt; seit 0.5.2 ist die HC20-Konvention für passende mitgelieferte Modelle hinterlegt. **HSES-Steuerung** erschließt die 44 dokumentierten Roboterbefehle mit Schreibsperre, Zielbestätigung und Protokoll; zusätzlich Joblöschung mit Sicherung und CMOS-Backup-Download. Details und tatsächliche Grenzen: `docs/ROBOT-3D.md` und `docs/HSES-CAPABILITIES.md`.

In **Modell bewegen** bietet **Position** die lokalen P-Datensätze aus `VAR.DAT` mit Namen aus `VARNAME.DAT` bzw. `.inform-symbols.json` sowie Jobpositionen mit Jobname und Adresse an. **Position übernehmen** setzt ausschließlich die lokale 3D-Pose. Pulspositionen benötigen eine bestätigte Modellzuordnung; kartesische Positionen in Basis- oder User-Koordinaten benötigen das zugehörige Werkzeug und den User Frame. Ungeklärte Gruppen, Roboter-/Tool-Koordinaten und externe kartesische Achsen bleiben mit einem Hinweis gesperrt. Kartesische Ziele werden aus der aktuellen Modellpose gelöst; die Controller-Konfiguration (RCONF) wird dabei nicht nachgebildet.

## Install

Open the generated `.vsix` in VS Code with **Extensions: Install from VSIX...**, or run:

```powershell
code --install-extension yaskawa-inform-0.5.8.vsix
```

Restart/reload VS Code if an already-open `.JBI` file does not switch automatically. The language shown in the status bar should be **Yaskawa INFORM**.

### Dateien direkt mit dem Roboter austauschen (HSES)

In den VS-Code-Einstellungen `inform.hses.host` auf die IPv4-Adresse des Controllers setzen. Ohne Eintrag fragt der Befehl die Adresse für diese Aktion ab. `inform.hses.port` ist standardmäßig **10041/UDP**; Wartezeit und Wiederholungen sind über `inform.hses.timeoutMs` und `inform.hses.retries` einstellbar. Der High Speed Ethernet Server muss am Controller verfügbar und freigegeben sein; Netzwerk und Firewall müssen UDP-Antworten zulassen. Controllerabhängige Freigaben und Schreibrechte gemäß Ethernet-Handbuch einrichten. In Remote/SSH/WSL-Workspaces läuft die Verbindung vom Extension-Host aus, der den Roboter erreichen können muss.

- **INFORM: Dateien vom Roboter laden (HSES)**: **Alles laden** wählen, um sämtliche über HSES aufgelisteten Dateien der Typen JBI, DAT, CND, PRM, SYS und LST in einen gewählten Zielordner zu laden. Alternativ einen Dateityp wählen und einzelne Dateien markieren. Bereits vorhandene lokale Dateien werden nur nach Bestätigung überschrieben. Ungespeicherte Editoränderungen verhindern das Überschreiben. „Alles laden“ ist kein vollständiges Controller-Systembackup; es umfasst die über diese HSES-Dateilisten verfügbaren Dateien.
- **INFORM: Datei auf Roboter laden (HSES)**: gespeicherte Datei auswählen, Vergleich zum Roboterstand prüfen und Zieladresse/Dateiname bestätigen. Auch im JBI-Kontextmenü verfügbar. Vorhandene Roboterdateien werden vorher gesichert; JBI-Dateien werden auf Jobname, Struktur und Controllerdiagnosen geprüft. Nach dem Upload wird die Datei zurückgelesen und bytegenau verglichen.

Uploads speichern Original, Upload-Snapshot und `transfer.json` im globalen Erweiterungsspeicher unter `hses/<Zeitstempel>/`. Der genaue Pfad steht im Ausgabekanal **INFORM HSES**. Die Vergleichsansicht zeigt Textänderungen; die Bestätigung nennt erkannte Codierung und Zeilenenden. Übertragene Bytes werden nicht umcodiert oder formatiert. DAT/CND/PRM/SYS/LST erhalten keine inhaltliche Controllerprüfung. Statische JBI-Prüfungen garantieren keine sichere Roboterbewegung.

HSES-Aktionen benötigen Workspace-Vertrauen und laufen einzeln. Fortschrittsmeldungen bieten einen Abbruch. Bei einem Mehrfachdownload bleiben bereits vollständig gespeicherte Dateien erhalten. Nach abgebrochenem oder fehlgeschlagenem Upload kann der Roboterstand ungewiss sein; Bericht, Backup und Controller prüfen. Ein Rückleseunterschied wird gemeldet, auch wenn der Controller die Datei beim Laden normalisiert. Es gibt kein automatisches Löschen, Zurückrollen oder Starten von Jobs. Ob bestehende Dateien überschrieben werden dürfen, entscheidet der Controller; Fehler zeigen deutsche Beschreibungen, Dateiname und Übertragungsrichtung sowie den vollständigen Status und Zusatzstatus an. Unbekannte Codes bleiben ausdrücklich als nicht zugeordnet gekennzeichnet.

Protokollreferenz: [Yaskawa HSES File Operations](https://knowledge.motoman.com/hc/en-us/articles/21743066078871-High-Speed-Ethernet-Server-File-Operations). Die Implementierung wurde mit einem lokalen UDP-Simulator getestet; die Inbetriebnahme an einem realen Controller steht noch aus.

### Online/Offline-Vergleich

**INFORM: Online/Offline vergleichen (HSES)** ist über die Befehlspalette und das JBI-Kontextmenü verfügbar. Einen oder mehrere Dateitypen (JBI, DAT, CND, PRM, SYS, LST) und den Offline-Ordner auswählen. Verglichen werden die gespeicherten Dateien direkt in diesem Ordner, ohne Unterordner. Dateinamen werden ohne Unterscheidung der Groß-/Kleinschreibung zugeordnet; mehrdeutige lokale Namen brechen den Vergleich ab.

Die Ergebnisliste zeigt **Gleich**, **Geändert**, **Nur online**, **Nur offline** oder **Fehler** und lässt sich nach Dateiname und Status durchsuchen. Gleichheit bedeutet Bytegleichheit, einschließlich Codierung und Zeilenenden. Ungespeicherte Editoränderungen und fehlgeschlagene Downloads werden als Fehler angezeigt. Datei auswählen, um Online links und Offline rechts als Momentaufnahmen zu öffnen; bei einseitig vorhandenen Dateien ist die fehlende Seite leer. Mit Esc die Ergebnisliste schließen.

Die Originaldateien und der Roboter werden nicht verändert. Momentaufnahmen und `compare.json` mit SHA-256-Prüfsummen liegen im Erweiterungsspeicher unter `hses/compare-…`; der Ausgabekanal **INFORM HSES** nennt den Pfad. Der Vergleich erfasst jede Datei zum jeweiligen Lesezeitpunkt, keinen atomaren Gesamtstand des laufenden Controllers. Für einen aktuellen Stand den Befehl erneut ausführen.

### Automatic COMM version on save

When a changed JBI file with a line such as `///COMM v1.0.0 02.04.2026 LJ` is saved, the extension updates the date using the local `DD.MM.YYYY` format. If the version still matches the last saved file, its patch component is incremented (`v1.0.0` becomes `v1.0.1`). If the version was changed manually before saving, that exact version is retained and only the date changes. Prefix spacing and the complete author suffix are preserved; files without a valid `///COMM` line remain untouched. Set `inform.metadata.updateCommOnSave` to `false` to disable this behavior.

## Virtual variable names

Studio stores `.inform-symbols.json` separately in each robot’s source folder. Without a Studio project, use the root of the opened VS Code folder:

```json
{
  "globals": {
    "I090": {
      "name": "teileZaehler",
      "description": "Anzahl der fertig bearbeiteten Teile"
    },
    "B001": "greiferGeschlossen"
  },
  "jobs": {
    "HANDLING": {
      "LI001": "schleifenIndex"
    }
  }
}
```

The JBI still contains `I090`; VS Code displays `teileZaehler` after it as an inlay hint. Typing the alias in completion inserts the real variable. Job names are resolved from `//NAME`, falling back to the JBI filename. Job mappings override global mappings for that job.

Use the Command Palette commands **INFORM: Variablennamen öffnen** and **INFORM: Anzeigename für Variable setzen**. The latter is also available in the JBI editor context menu and automatically suggests job scope for `L...` local variables.

### Import from a Yaskawa controller backup

Run **INFORM: Yaskawa VARNAME.DAT importieren** and select the controller's `VARNAME.DAT`. Sections `B`, `I`, `D`, `R`, `S`, `P`, `BP`, and `EX` are imported into the global mapping. The original file is copied into the target robot folder, and its represented sections become authoritative for robot-wide names. Existing descriptions on retained names are preserved; original local files and aliases are backed up.

The importer detects UTF-8, UTF-16LE/BE and Shift-JIS, preserves commas and spaces in controller names, removes names cleared in represented sections and rejects malformed or duplicate records. Existing alias spellings are retained, while matching `D090` and `D0090` as the same numeric variable identity.

For a complete controller backup, run **INFORM: Yaskawa-Namensdateien importieren** and select any combination of:

- `VARNAME.DAT` for B/I/D/R/S/P/BP/EX variables;
- `TMNAME.DAT` for TM and TF variables;
- `IONAME.DAT` for `IN#(n)` and `OT#(n)` signals;
- `EXIONAME.DAT` for `EXIN#(n)` and `EXOUT#(n)` names;
- `IOMNAME.DAT` for zero-based `MREG#(n)` register names.
- `FLNAME.DAT` for zero-based `FL000` through `FL1023` flag-variable names.

To import a complete backup in one operation, run **INFORM: Vollständigen Storage-Card-Ordner importieren** and select the card root. The extension recursively inventories supported DAT and JBI files, detects encodings, duplicate job names, duplicate name files, and missing name files, then shows an exact dry-run summary. `.inform-symbols.json` is only changed after explicit confirmation. A machine-readable inventory and result report is written to `.inform-reports/`.

Signal and register names are stored under `signals` in `.inform-symbols.json` and appear as inlay hints, hover information, and completion entries whenever a statically numbered address occurs in JBI. Indirect forms such as `IN#(I010)` and `MREG#(B000)` cannot be resolved statically and therefore remain unchanged. Legacy `IOM#(n)` entries created by version 0.5.0 are read as `MREG#(n)` and migrated on the next import.

### Export back to Yaskawa name files

Run **INFORM: Yaskawa-Namensdateien exportieren**. Select an original Storage-Card folder as the structural template and a different destination folder. The extension prepares every supported file, shows a change count, asks for explicit confirmation, and asks again before overwriting existing destination files.

The template approach preserves section layout, empty slot numbering, VARNAME status fields, line endings, and supported source encoding. New VARNAME mappings are inserted into free section slots. Before any file is written, every prepared file is encoded, decoded, parsed, and checked against its named source slots. The original source folder is never accepted as the destination. UTF-8, UTF-16 and Shift-JIS are written losslessly; characters that cannot be represented in the original encoding are rejected rather than silently replaced.

Each successful export also creates `inform-export-manifest.json` and `inform-export-report.json`. The manifest records source and output SHA-256 checksums, encoding, change count, and the number of verified named slots for every exported file.

The shared project index classifies jobs, calls, labels, variables, signals/registers, spelling variants, and read/write usages for the explorer, reference search, and job graph.

### Project explorer, references, and job graph

Open the **INFORM** activity-bar container for the project explorer and caller/callee tree. Jobs, variables, positions, I/O signals, and MREG registers are grouped separately; mapped display names and every indexed occurrence are navigable. Set `inform.project.accessFilter` to show all, unused, read-only, write-only, or read/write entries. Open-document edits refresh the shared index after a short debounce.

The **Unbenannte Variablen und I/Os** view lists only symbols without a valid display name, grouped into variables, positions, I/O signals, and MREG registers. Expand a symbol to see every unnamed usage by job and line and select a usage to open its exact location. Job-scoped variable names suppress only usages in that job; global variable and signal names apply project-wide. The same view can be opened from the Command Palette with **INFORM: Unbenannte Variablen und I/Os anzeigen**.

VS Code **Find All References** works across the workspace for static variables, numeric signals/registers, and job callers. CodeLens shows project usage counts on the first occurrence of each symbol in a job and caller/callee totals above the job. Comments, quoted strings, and indirect runtime signal addresses are excluded by the scanner.

Use **INFORM: Job-Abhängigkeitsgraph öffnen** for the interactive node graph and select the source folder to analyze. Only JBI files below that folder contribute nodes, static `CALL JOB:` and `JUMP JOB:` edges, missing targets, reachability, and cycles. Jobs are arranged in dependency layers with curved, directed edges; CALL, JUMP, entry, unreachable, and cycle states are visually distinct. Hover a job to isolate its direct path, use search and zoom for large projects, drag the background to pan, and click a job to open it. The caller/callee tree continues to represent the complete workspace index; configure intentional roots with `inform.project.entryJobs`.

### Controller profiles and diagnostics

Select `yrc1000micro` or `yrc1000` with `inform.controller.profile` and configure the controller language level through `inform.controller.languageLevel`. The default is `expanded`, matching Storage Cards that use local or array variables. Every editor and project diagnostic shows the active profile and language level.

The manual-derived checks cover TM, MREG, tool and P/BP/EX ranges; SETTM/SETREG/GETREG operand types; VJ, PL, ACC and DEC constants; language-level restrictions; and optional motion tags. Configure installed options with `inform.controller.installedOptions`. Supported option identifiers are `servo-float`, `axis-endless`, `conditional-nwait`, `search-in-motion`, `coordinated-control`, and `point-variable`.

Any diagnostic can be disabled or assigned a different severity through `inform.diagnostics.rules`, keyed by its diagnostic code. For example: `{ "controller-option-required": "info", "unreachable-job": "off" }`.

### Project documentation

Run **INFORM: Projektdokumentation erzeugen**, first select the source folder containing the jobs to document, and then select a destination folder. Only JBI files found recursively below the selected source folder are indexed, so backups elsewhere in the workspace are excluded. After an explicit summary and overwrite confirmation, the extension writes deterministic `inform-project.md`, `inform-project.html`, and `inform-project.pdf` files.

All formats contain job summaries, static call edges, variables, positions, I/O signals, MREG registers, virtual display names, access classification, indexed locations, and current diagnostics. The diagnostics section also lists every unnamed variable and position with its first location, usage count, and affected jobs. The HTML includes print styles; the PDF uses fixed A4 margins, wrapped lines, stable headers, and page numbers without requiring an external PDF runtime.

## Development

```powershell
node tools/generate-grammar.js
npm test
npx @vscode/vsce package --allow-missing-repository
```

Press `F5` in VS Code to launch an Extension Development Host when working from the source directory.

## Language details verified against 181276-1CD

`resources/inform-keywords.json` records the command catalog and PDF page references for [Yaskawa 181276-1CD](https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD), extended by reviewed Yaskawa documentation and confirmed external JBI forms recorded under `supplementalSources`. Unknown commands outside that combined catalog and the owning robot's custom list produce an `unknown-instruction` error. This applies to both controller profiles and to transfer preflight. Documented tags and attached instructions are proposed after the command and are not accepted as standalone commands. Comments, labels, job headers and position records are excluded from this command check. Instruction operands are not fully parsed by this check.

To add commands for a particular robot, open its **⋯ → Eigenschaften → Zusätzliche INFORM-Befehle**, enter names such as `PSTART, PWAIT` separated by commas or spaces, and select **Gerät speichern**. Entries are normalized to uppercase and duplicates are removed. No restart is needed: open editors, completion, project diagnostics, documentation and upload preflight use the same robot-specific list. Removing a custom-only name restores the unknown-command error. Commands belonging to another robot are not inherited when switching the active robot. This registers command names only; it does not define or validate their parameter syntax or bypass other diagnostics and transfer protections.

The list is saved with the device in `proinform.project.json`, so it travels with the project. It can also be edited there as `"customInstructions": ["PSTART", "PWAIT"]` and reloaded with **Ansicht aktualisieren**. The source catalog does not need to be changed.

`COMM`, `SETLOAD`, and `SMOOTH` are included by default. `COMM <instruction>` is an inactive external JBI record: its payload is excluded from syntax/block checks, variables/signals, references, job calls, navigation and rewiring, and preserved by the formatter. It is highlighted as a comment; the keyword retains instruction-style indentation. The 32-character apostrophe-comment warning does not apply to a disabled instruction. The [Knowledge Base comment-out article](https://knowledge.motoman.com/hc/en-us/articles/4410271736471-DX200-Comment-Out-Function) documents skipping commented-out instructions and their pendant `//` display; the external `COMM` spelling is confirmed by the supplied YRC1000micro exports. This differs from the [job header `///COMM`](https://knowledge.motoman.com/hc/en-us/articles/21577951275031-INFORM-Header-Fields).

The Knowledge Base confirms [SETLOAD and SMOOTH availability](https://knowledge.motoman.com/hc/en-us/articles/24943774676242-Missing-INFORM-Commands): SETLOAD requires YRC1000 YAS 5.26 / YRC1000micro YBS 4.13 or newer; SMOOTH requires YAS 4.13 / YBS 2.49 or newer and S2C1596=1. The [HC-series instructions, sections 3.3.1–3.3.2](https://www.motoman.com/getmedia/9fd7788c-4de0-4c2b-a353-62d50e0d16a3/203585-1CD#page=80) document `SMOOTH ADDRATIO=100`, `SMOOTH NEUTRAL`, and tool-weight settings such as `SETLOAD TL#(1) TOOLW=8.000`. Hover and completion help show these prerequisites and sources. Catalog recognition does not verify firmware, parameter enablement or permissible weight limits on the actual controller.

The catalog also retains `END` (CALL job stack explanation), `AOUT` (GETARG example), and the optional `HSEN`, `SYSTART` and `STCH` instructions named in the GETS system-variable table. Their presence in this manual does not establish availability on a particular controller. Update the catalog with manual evidence and regenerate the grammar; the old broad UDL is no longer imported.

System jobs are recognized by the exact `SY` attribute in the instruction header (`///ATTR SC,RW,SY`). `DELAY` is accepted and suggested in those jobs; a `SYS_` filename alone does not enable it. Editor diagnostics, completion, project analysis and upload preflight use the same context. See the [Yaskawa System Job overview](https://www.yaskawa.eu.com/_downloads/download_d10227) and the supplied `SYS_MAIN_LOOP.JBI` (`DELAY 50`). Operands are not yet validated. Ordinary jobs still need an explicit custom registration for this command.

The supplied YRC1000micro INFORM manual describes the structured forms `SWITCH`–`ENDSWITCH`, `WHILE`–`ENDWHILE`, `FOR`–`NEXT`, and `IFTHEN`–`ENDIF`. External `.JBI` files require `IFTHENEXP`, `ELSEIFEXP`, and `WHILEEXP`, with `ANDEXP`/`OREXP` for multiple conditions (section 1.7.4). `IFTHEN`, `ELSEIF`, and `WHILE` produce `external-instruction-form` errors naming the required replacement and are excluded from command suggestions, even when registered as custom commands. Folding and block recovery still recognize them while the user corrects the source. Comments and strings are unaffected.

Direct WAIT conditions also report `inform-condition-syntax`: `WAIT IN#(148)OFF` must be `WAIT IN#(148)=OFF`. Optional `T=...` timeouts are separated from the condition, so their equals sign cannot hide a missing comparison operator. Timed-only WAIT remains supported. The separate `WAIT FOR(...)` / `FOREXPRESS` attachment and timeout types/ranges are not covered by this structural check (181276-1CD, PDF pages 53–57 and 333).

For the three external expression forms, `inform-condition-syntax` reports malformed conditions as errors, including missing comparison operators (`IFTHENEXP B020 1` must contain a comparison such as `B020=1`), missing operands, invalid operators, missing `ANDEXP`/`OREXP`, and unbalanced groups. Each comparison uses `=`, `<>`, `>`, `>=`, `<`, or `<=`; standalone `ON` and `OFF` remain valid (manual section 1.7, PDF pages 37 and 43–44). Quoted strings, indirect signal/array operands and comments are respected. This structural check runs in the editor, project analysis, documentation and upload preflight; it does not validate every operand type or runtime address. Formatting never guesses a missing operator.

The manual specifies apostrophe line comments (up to 32 characters in the documented COMMENT instruction) and `*label` targets (documented as up to eight characters). The grammar highlights eight label characters and treats the remainder independently, making overlong labels visible instead of silently accepting them.

The variable patterns follow both the supplied UDL and the manual's documented byte, integer, double-precision, real, character, timer, flag, local and array forms. Controller/option-specific variables present in the UDL remain supported even where the supplied YRC1000micro options manual does not define their complete semantics.

## Scope

This is lexical editor support, not a compiler or controller validator. It does not prove that a command is enabled by the selected controller language level, hardware options, or safety configuration.

## References

- Microsoft, VS Code Language Extensions: https://code.visualstudio.com/api/language-extensions/overview
- Microsoft, Syntax Highlight Guide: https://code.visualstudio.com/api/language-extensions/syntax-highlight-guide
- Microsoft, Programmatic Language Features: https://code.visualstudio.com/api/language-extensions/programmatic-language-features
- Microsoft, Publishing Extensions / VSIX: https://code.visualstudio.com/api/working-with-extensions/publishing-extension
- Yaskawa, *YRC1000micro Options Instructions for INFORM Language*, document 181276-1CD (November 2021), supplied by the user.

### Grouped robot files

The Explorer section **Roboterdateien** groups files automatically by type (JBI, DAT, CND, PRM, SYS, LST and other files). Existing directories remain navigable. The Studio file list uses the same collapsible groups. Grouping changes only the display; downloads and file paths stay unchanged. New or deleted files refresh the Explorer automatically; its refresh button also reloads files changed outside the workspace.

### Umverdrahten

Use **Umverdrahten** in the Studio Project Files toolbar or the JBI editor context menu to move a direct global variable or I/O address to an address of the same type. The selected robot is the scope. Load its matching controller name file first. The preview lists all changed jobs, controller names, global/job-specific display names and watch entries, with per-file before/after diffs. Confirm to apply locally with original-byte backups in `.inform-reports/rewire-*`.

Existing target names require explicit overwrite confirmation and are included in the preview and backups. Targets already used in jobs require explicit confirmation listing those jobs: existing uses remain, and source uses share the target address. The editor command saves its current dirty job and asks directly for the target number, inheriting the source type; other dirty editors, changed snapshots, ambiguous filenames and linked directories block the operation. Indirect and grouped accesses are reported for manual review; CLEAR range bases are blocked. Comments, strings, labels, local/system variables, other robots, backup folders and saved variable values (including VAR.DAT) stay unchanged. Parameter and CIO logic files are not rewritten. Local checks cannot establish that an address is unused on the controller. Compare and upload the changed jobs and name files through the normal checked transfer workflow; no automatic robot access occurs.
