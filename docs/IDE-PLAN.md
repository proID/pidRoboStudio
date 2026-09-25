# pidRoboStudio – Machbarkeit und Umsetzungsplan

Stand des ursprünglichen Plans: 23.09.2026, Quellstand 0.1.19. Umsetzung: interner Dateipilot **0.2.1**, seit **0.2.2** unter dem bestätigten Namen **pidRoboStudio**, erweitert in **0.3.0** um Diagnose, Stände, Traces und Engineering-Ansichten. Aktueller Umfang: [Engineering-Funktionen](ENGINEERING.md). Die folgenden Abschnitte dokumentieren den ursprünglichen Pilotplan und den damaligen Stand.

## Umsetzungsstand 0.2.1

Projektmodell, getrennte Geräteindizes, grafische Gerätesitzungen, Datei-/Vergleichstabellen, unveränderliche Diff-Momentaufnahmen, geprüfte Transferpläne, Rücklesen und Sicherungsverlauf sind implementiert. Ein separates portables Windows-Paket auf einer festgelegten VSCodium-/Code-OSS-Version integriert die Erweiterung. Die vorhandene VS-Code-Erweiterung bleibt separat nutzbar.

Der autorisierte YRC1000micro unter 192.168.11.90 wurde ausschließlich gelesen: sechs Dateitypen aufgelistet, zwei Jobs lokal geladen, alle 38 Jobs verglichen; zwei bytegleich und 36 nur online, keine Vergleichsfehler, null Uploads. Schreib-, Konflikt- und Abbruchfälle wurden lokal getestet. Eine Hardwarefreigabe für Upload/Wiederherstellung oder weitere Controllerstände ist damit noch nicht erfolgt.

Bewusste Pilot-Abweichungen: Die neuen Module verwenden wie die vorhandene Erweiterung CommonJS-JavaScript; eine TypeScript-Migration steht aus. Der Sitzungsdienst läuft im lokalen Extension-Host, mit prozessübergreifender Sperre je Ziel und seriellen Transfers; konkurrierende Aktionen werden abgewiesen statt dauerhaft eingereiht. „HSES erreichbar“ zeigt die Dateikanal-Erreichbarkeit; Betriebsart, Servo- und Alarmzustand werden noch nicht abgefragt. Berichte werden im Erweiterungsspeicher aufbewahrt; Projektarchiv-/Migrationsassistent und Aufbewahrungsregeln fehlen noch. Distribution ist portabel, ohne eigenen signierten Installer und automatischen Updater. Damit sind die folgenden Etappen die ursprüngliche Zielplanung, keine Behauptung vollständiger Produktfreigabe.

## Entscheidungsvorschlag

Eine eigenständige Engineering-IDE ist machbar. Empfehlung: **Die grafischen Engineering-Funktionen zuerst als modulare pidRoboStudio-Erweiterung entwickeln und anschließend in einer schlanken, eigenen Code-OSS-Distribution ausliefern.** So bleibt der bestehende Editor nutzbar, während die Fachoberfläche entsteht. Bestätigter Produktname: „pidRoboStudio“.

Das Ziel ist ein durchgängiger Ablauf nach dem Vorbild von TIA Portal: Projekt öffnen → Gerät auswählen → verbinden → online lesen/vergleichen → offline bearbeiten → Änderungen prüfen → gezielt übertragen. Siemens beschreibt TIA Portal V21 als integrierte Engineering-Umgebung; hier dient das Bedienprinzip als Vorbild, nicht dessen gesamter PLC-/HMI-/Simulationsumfang. [Siemens V21](https://press.siemens.com/global/en/pressrelease/tia-portal-v21-combines-engineering-efficiency-higher-plant-availability)

Bestätigte Vorgabe: **zunächst ein internes Werkzeug**. Deshalb hat der nutzbare Engineering-Ablauf Vorrang vor eigener Distribution und Kundenprodukt-Funktionen. Arbeitsannahmen bis zur Konkretisierung: Windows x64, YRC1000 und YRC1000micro, ein aktiv bearbeiteter Roboter pro Sitzung; Projektformat für mehrere Geräte vorbereitet. Die erste Version umfasst Dateibearbeitung und kontrollierte Übertragung. Ein grafischer INFORM-Ablaufeditor, vollständige 3D-Simulation und Bewegungssteuerung sind eigene spätere Vorhaben.

## Welche Basis passt?

| Basis | Eigenständige Anwendung | Freie Gestaltung | Wiederverwendung | Bewertung |
|---|---|---|---|---|
| VS Code mit proInform-Erweiterung | Benutzer benötigt VS Code | Eigene Ansichten und Editorseiten, bestehender Rahmen | Unmittelbar | Schnellster Weg, Bedienkonzept im Alltag zu prüfen |
| Eigene Code-OSS-Distribution mit eingebautem proInform | Ja, eigener Name und Installer | Erweiterungs-UI plus gezielte Anpassungen am Rahmen | Sehr hoch; Kompatibilität pro festgelegter Version testen | Empfohlenes Ziel, wenn „auf VS Code basierend“ wörtlich gemeint ist |
| Eclipse Theia | Ja | Plattform für tief angepasste Engineering-Werkzeuge | Viele VS-Code-Erweiterungen kompatibel; konkreten Port testen | Alternative bei stark abweichender Oberfläche; keine VS-Code-Codebasis |
| Electron und Monaco allein | Ja | Sehr hoch | Fachlogik nutzbar, Extension-Integration müsste ersetzt werden | Nicht empfohlen: Projekt-, Editor- und Workbench-Funktionen unnötig neu bauen |

VS Code bietet Tree Views, Webviews, Menüs und Editorintegration. Eine Erweiterung kann aber nicht beliebig auf das Workbench-DOM zugreifen. Deshalb native Bäume für Navigation, eine Webview für Geräteverwaltung und Vergleichstabelle und die normalen Editoren für JBI/Diffs kombinieren. [VS Code Erweiterungsmöglichkeiten](https://code.visualstudio.com/api/extension-capabilities/overview), [Workbench](https://code.visualstudio.com/api/extension-capabilities/extending-workbench)

Code-OSS steht unter MIT, die fertige Microsoft-Distribution enthält zusätzliche proprietäre Komponenten. Eigenes Branding, Lizenzhinweise und eine passende Erweiterungsverteilung gehören zum Produktaufbau; Microsoft nennt den Marketplace für fremde Distributionen ausdrücklich nicht zulässig. Mitgelieferte Erweiterungen einzeln auf Verteilungsrechte prüfen; zunächst nur proInform und erforderliche geprüfte Komponenten ausliefern, später Open VSX oder ein eigenes Repository erwägen. [Microsoft FAQ](https://code.visualstudio.com/docs/supporting/faq#_licensing)

Theia ist eine unabhängige Plattform mit VS-Code-Erweiterungskompatibilität. Bei einem wesentlich anderen Fenster-/Docking-Konzept lohnt ein kurzer Vergleichsprototyp vor der Plattformentscheidung. Eine vollständige Portierung würde ich erst nach diesem Nachweis planen. [Theia FAQ](https://theia-ide.org/docs/faq/)

## Was vorhanden ist und was fehlt

| Bereich | Vorhandene Grundlage | Arbeit für die IDE |
|---|---|---|
| INFORM-Editor | `src/language-service.js`, `src/controller-diagnostics.js`, Grammar, Folding, Snippets | In neuer Anwendung integrieren; kein vollständiger Controllercompiler vorhanden |
| Projektanalyse | `src/project-index.js`, `src/project-features.js`, `src/symbol-map.js` | Index je Gerät isolieren; gleiche Jobnamen verschiedener Roboter unterscheiden |
| Grafische Darstellung | `src/job-graph-view.js`, vorhandene Tree Views | Einheitliche Navigation, Geräteseite, Tabellen und Aktionen |
| Dateizugriff | `src/hses-client.js`: Node.js-UDP, List/Download/Upload | Sitzungen, zentraler Scheduler, Zustandsereignisse, Gerätedaten und Hardwaretests |
| Vergleich | `src/hses-compare.js`: Dateitypfilter, Bytevergleich, Snapshots | Dauerhafte Ergebnisansicht, Aktualisieren, Ordnerzuordnung, schreibgeschützte Momentaufnahmen |
| Übertragung | `src/hses-commands.js`: Sicherung, JBI-Vorprüfung, Zielbestätigung, Rücklesen | Transferplan als UI-unabhängiger Dienst, Warteschlange und nachvollziehbare Teilergebnisse |
| Datenaustausch | Storage-Card-, Namensdatei- und Dokumentationsmodule | Projektgebundene Ablage, Migration und Wiederherstellung |
| Auslieferung | VSIX, Node-Tests, lokaler UDP-Simulator | Reproduzierbarer IDE-Build, Installer, Signierung, Updateprozess und UI-Tests |

Wichtiger Befund: Der aktuelle Projektindex scannt workspaceweit JBI-Dateien. Für mehrere Roboter und Backupstände müssen Suchbereiche explizit werden, bevor diese in einem Projektbaum zusammen erscheinen. Andernfalls können gleichnamige Jobs und Referenzen vermischt werden.

Der HSES-Client ist bereits von VS Code getrennt. Dialoge, Transferentscheidungen und Dateiverwaltung sind hingegen noch gekoppelt. Diese Trennung ist der erste Architekturumbau; eine komplette Neuentwicklung der Fachlogik ist nicht erforderlich.

## Geplante Oberfläche

| Bereich | Inhalt und Bedienung |
|---|---|
| Startseite | Neues Projekt, Projekt öffnen, letzte Projekte, Offline arbeiten |
| Links: Projektbaum | Anlage → Roboter → Jobs, Variablen/Namen, Positionen, I/O, Sicherungen, Vergleiche |
| Geräteübersicht | Gerätekarten mit Name, IP, Profil, letzter Antwort und Aktionen „Verbinden“/„Trennen“ |
| Oben: aktives Gerät | Eindeutiger Gerätename und IP, Verbindungszustand, „Vom Roboter laden“, „Vergleichen“, „Auf Roboter laden“ |
| Mitte | INFORM-Editor, Jobgraph, Eigenschaften oder Online/Offline-Tabelle als Tabs |
| Vergleichstabelle | Dateitypfilter, Dateiname, Offline-/Online-Status, Aufnahmezeit, Unterschied öffnen, Auswahl für Transfer vorbereiten |
| Rechts: Eigenschaften | Controllerprofil, Sprachumfang, Optionen und Eigenschaften des gewählten Objekts |
| Unten | Diagnosen, Transferfortschritt, Meldungen und Historie |

„Vom Roboter laden“ und „Auf Roboter laden“ bleiben ausgeschrieben, weil Upload/Download je nach Engineering-System unterschiedlich verstanden werden. Verbindung und Synchronität sind getrennte Anzeigen: Ein erreichbarer Roboter kann einen abweichenden Programmstand haben. Veraltete Statusdaten erhalten Zeitstempel und den Zustand „Unbekannt“ statt einer dauerhaft grünen Anzeige.

Die erste grafische Version verwaltet Dateien, Projekte und Geräte. Der vorhandene Jobgraph visualisiert Abhängigkeiten; daraus wird nicht automatisch ein ausführbarer grafischer Programmeditor.

## Architektur

```mermaid
flowchart TB
  Shell[Code-OSS Desktop mit proInform] --> UI[Projektbaum, Geräteseite, Vergleich, Editor]
  UI --> Services[Projekt-, Vergleichs- und Transferdienste]
  Services --> Core[INFORM-Analyse und Projektindex]
  Services --> Storage[Projektdateien, Snapshots und Berichte]
  Services --> Connection[Lokaler Verbindungsdienst mit Warteschlange]
  Connection --> File[HSES-Dateizugriff]
  Connection --> Status[HSES-Status und Systeminformationen]
  File --> Robot[Yaskawa Controller]
  Status --> Robot
```

Neue Dienste mit TypeScript und klaren Datenmodellen entwickeln; bestehende JavaScript-Kernmodule schrittweise übernehmen. Kein gleichzeitiger Komplettumbau. Ein Language Server ist für den ersten Pilot nicht erforderlich; später sinnvoll, wenn mehrere Editoroberflächen denselben Sprachdienst benötigen.

Der Verbindungsdienst beginnt als separates Modul hinter einer Schnittstelle. Für die eigene IDE sollte er als lokaler Prozess mit kontrollierter IPC-Verbindung laufen und Zugriffe pro Gerät koordinieren, auch bei mehreren Fenstern. Die UI sendet typisierte Aktionen, keine frei ausführbaren Befehle. Webview-Nachrichten und Dateinamen werden validiert; Roboterinhalte werden als Daten dargestellt.

Die aktuelle Einstellung `extensionKind: workspace` kann HSES bei SSH/WSL auf einen entfernten Host verlagern. Die Produktversion benötigt einen ausdrücklich bestimmten Verbindungsort. Empfehlung: standardmäßig der lokale Engineering-PC; entfernte Gateways später als sichtbare Option. Reines Browserhosting ersetzt diesen Dienst nicht, da der Browser-Extension-Host keine Node.js-Netzwerkmodule bereitstellt. [Web Extensions](https://code.visualstudio.com/api/extension-guides/web-extensions)

### Verbindungsmodell

HSES-Dateizugriff über UDP besitzt keine dauerhafte TCP-Verbindung. „Verbinden“ bedeutet hier eine logische Sitzung mit geprüftem Ziel und wiederholter Zustandsprüfung:

1. Gespeichertes Geräteprofil wählen: IP, Dateikanal, Controllerprofil, zugeordneter Projektordner.
2. Erreichbarkeit durch eine erfolgreiche Protokollantwort prüfen; konfiguriertes Profil von tatsächlich gelesenen Gerätedaten unterscheiden.
3. Unterstützte Status-/Systeminformationen ergänzen. Nicht verfügbare Informationen sichtbar als unbekannt behandeln.
4. Statusabfragen mit begrenzter Frequenz und Rücknahme bei Fehlern; Transfers priorisieren und nur einen Dateitransfer pro Ziel gleichzeitig zulassen.
5. Bei Verbindungsverlust Zustand invalidieren; keine automatische Wiederaufnahme eines unklar abgeschlossenen Schreibvorgangs.

Yaskawa dokumentiert separate HSES-Anfragen für Controllerstatus und Systeminformationen. Diese Fähigkeiten fehlen bislang in unserem Dateiclient und müssen als eigener Adapter hinzukommen. Die genaue Unterstützung ist je Steuerung und Softwarestand zu prüfen. [Controllerstatus](https://knowledge.motoman.com/hc/en-us/articles/21804200504087-High-Speed-Ethernet-Server-Controller-Status-Reading), [Systeminformationen](https://knowledge.motoman.com/hc/en-us/articles/21743780618135-High-Speed-Ethernet-Server-System-Info-Request)

Für einen späteren Ausbau auf Online-Variablen und I/O ist YMConnect eine mögliche Alternative hinter derselben Schnittstelle. Die Herstellerbibliothek bietet solche Funktionen; ihre Einbindung würde zusätzliche native Integration und Verteilung erfordern. Für den Dateipiloten rechtfertigt das noch keinen Austausch des bestehenden Clients. [YMConnect](https://knowledge.motoman.com/hc/en-us/articles/21550281015319-YMConnect-Overview)

### Projekt- und Transfermodell

Ein versioniertes `proinform.project.json` enthält Projektname, Geräte-IDs, Profil und relative Quellordner. Gerätezuordnungen und IPs sind explizit; gegebenenfalls PC-spezifische Adressen getrennt von gemeinsam versionierten Projektdaten speichern. Jobidentität ist mindestens `(Geräte-ID, Jobname)`, nicht nur der Jobname.

Editierbare Quellen liegen getrennt von Snapshots und Backups. Eine Projektkonfiguration bestimmt, welche Ordner indiziert werden. Bestehende Ordner lassen sich importieren, ohne JBI-Dateien umzuformatieren. Archivierung umfasst Quellen, Konfiguration und ausgewählte Berichte; große Sicherungen erhalten eine getrennte Aufbewahrungsregel.

Ein Transferplan enthält Zielgerät, konkrete Dateien, Hashes, Unterschiede, Vorprüfungen und Sicherungen. Der Nutzer bestätigt diesen vorbereiteten Satz. Die Anwendung prüft den Zielstand erneut, überträgt seriell und liest zurück. Mehrdateiübertragungen sind nicht atomar: Bei Fehlern muss pro Datei klar bleiben, was übertragen, bestätigt, verifiziert oder ungeklärt ist. Ein Rückspielen ist eine neue, geprüfte Aktion.

Bytevergleich bleibt die verbindliche Ebene; zusätzlich später semantische Unterschiede zwischen Code, Positionen, Metadaten und Formatierung anzeigen. Formatierungsunterschiede dürfen nicht pauschal als semantisch gleich bewertet werden, solange Parser und Controllerverhalten das nicht belegen. Dateilesen ist kein vollständiges Controller-/CMOS-Backup. [HSES-Dateioperationen](https://knowledge.motoman.com/hc/en-us/articles/21743066078871-High-Speed-Ethernet-Server-File-Operations)

## Umsetzung in sechs Etappen

Aufwände sind eigene grobe Planungsschätzungen in Personentagen für eine erfahrene Vollzeitkraft, keine Zusage. Testcontroller und regelmäßiges Anwenderfeedback werden vorausgesetzt. Wartezeit auf Hardware/Freigaben und größere Protokollabweichungen sind nicht enthalten.

| Etappe | Umfang | Abnahme | Aufwand |
|---|---|---|---|
| 0 – Technischer Nachweis | Zielcontroller festlegen; aktuelle Übertragung auf Testcontroller prüfen; Code-OSS startet mit unserer VSIX; grobe Geräteansicht | Lesen, Vergleich, kontrollierter Testupload und Rücklesen dokumentiert; Anwendung startet reproduzierbar | 3–5 Tage |
| 1 – Fachkern und Projekte | UI von Datei-/Transferdiensten trennen; versioniertes Projektmodell; Indizes je Gerät | Zwei Geräte mit gleichnamigem Job bleiben vollständig getrennt; Altprojekt öffnet unverändert | 5–8 Tage |
| 2 – Grafische Verbindung | Gerätekarten, Profile, Zustände, Trennen, Zeitstempel, Transferwarteschlange | Netzwerkausfall erzeugt keinen falschen Onlinezustand; Gerätewechsel verändert kein laufendes Transferziel | 6–10 Tage |
| 3 – Engineering-Oberfläche | Projektnavigation, Datei-/Namensansichten, dauerhafte Vergleichstabelle, schreibgeschützte Snapshots | Vollständiger Ablauf ohne Befehlspalette; Dateitypfilter und aktuelle Unterschiede nachvollziehbar | 6–10 Tage |
| 4 – Belastbarer Pilot | Vorbereiten/Übertragen/Prüfen, Konflikte und Teilfehler, Historie, Wiederherstellung aus Sicherung | Verbindungsverlust und geänderter Roboterstand führen zu eindeutigen Ergebnissen; echte Controller-Matrix bestanden | 7–12 Tage |
| 5 – Eigene Distribution | Branding, Installer, Signierung, reproduzierbare Builds, freigegebene Updates, Migration, Installations- und UI-Tests | Saubere Windows-Installation ohne vorheriges VS Code; Offlinebetrieb; Update erhält Projekte und Gerätedaten | 10–15 Tage |

Gesamt: etwa **37–60 Personentage** plus Unsicherheit. Als Kalenderrahmen für eine Person ungefähr **10–16 Wochen** bis zu einer brauchbaren eigenen Desktop-IDE einplanen. Eine sichtbare GUI-Demo ist deutlich früher möglich (etwa 1–2 Wochen), ein interner Pilot als Erweiterung eher nach 6–10 Wochen. Für die bestätigte interne Nutzung ist Etappe 4 der erste Nutzungsmeilenstein; Etappe 5 folgt bei Bedarf nach erfolgreichem Pilot. Umfangreiche Kundenfreigabe, zusätzliche Controller und laufender Support erweitern den Aufwand.

Die Plattformarbeit aus Etappe 5 bekommt bereits in Etappe 0 einen kleinen Nachweis, damit kein Installations- oder Erweiterungsproblem erst am Ende entdeckt wird. Alle Fachfunktionen bleiben möglichst in der eingebauten Erweiterung; Änderungen am Code-OSS-Kern werden auf Branding und notwendige Produktoberfläche begrenzt. Die Build-Anleitung des gewählten Upstream-Stands und dessen Runtime-Versionen werden fixiert. [Code-OSS Build](https://github.com/microsoft/vscode/wiki/How-to-Contribute)

## Qualitätskriterien und offene Entscheidungen

Vor interner Freigabe prüfen: Protokollfehler und Paketverlust; Abbruch; Verbindungsverlust nach Upload; geänderter Zielstand; wiederholte/nicht aktuelle Antworten; große Dateimengen; Zeichencodierungen; volle Datenträger; mehrere Fenster; gleiche Jobnamen je Gerät; schreibgeschützte Snapshots; reproduzierbarer Installer. Die bisherigen Tests sind eine Grundlage, keine Hardwarefreigabe. Für jede unterstützte Controller-/Softwarekombination einen dokumentierten Testlauf führen.

Fortlaufend werden Upstream-/Electron-Aktualisierungen, Projektformatmigrationen und Installationstests benötigt. Das gehört zur Verantwortung für eine eigene IDE und ist mehr Aufwand als das bisherige VSIX-Paket.

Noch festzulegen: gewünschte Controller-/Softwarestände; bereitstehender Testroboter; Dateizugriff allein oder zusätzlich lesende Live-Diagnose in Version 1; Produktname und interne Verteilung. Bis dahin ist der oben beschriebene Dateipilot die Arbeitsannahme. Ein vollständiger Ersatz für Herstellerengineering, Teach Pendant oder Simulation ist damit nicht zugesagt.

Hinweis zur vorhandenen Roadmap: Ihre historischen Versionsangaben (beispielsweise 0.10.0) passen nicht zur aktuellen Paketversion 0.1.19. Für diese Planung wurden die Fähigkeiten deshalb am Quellcode geprüft. Bei der nächsten Pflege der Projekt-Roadmap sollten die Versionsangaben vereinheitlicht werden.

**Nächster konkreter Meilenstein:** Ein Projekt öffnen, einen Roboter grafisch auswählen, den geprüften Verbindungszustand sehen und einen gefilterten Online/Offline-Vergleich in einer dauerhaften Tabelle bedienen. Erst nach diesem Nachweis die vollständige eigene Distribution ausbauen.
