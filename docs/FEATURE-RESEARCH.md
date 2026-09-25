# pidRoboStudio – sinnvolle Erweiterungen im Herstellervergleich

Stand: 23.09.2026. Grundlage sind offizielle Herstellerseiten und Dokumentationen sowie der pidRoboStudio-Code. Die Vergleichsprodukte wurden für diese Recherche nicht installiert oder praktisch getestet. Funktionsumfang und Verfügbarkeit hängen teils von Edition, Lizenz und Controller ab. Die folgenden Empfehlungen waren die Grundlage für den Ausbau 0.3.0. Der tatsächliche Implementierungsumfang einschließlich offener Integrationen steht in [Engineering-Funktionen](ENGINEERING.md).

## Was andere Umgebungen gut abdecken

| Umgebung | Dokumentierte Schwerpunkte | Sinnvolle Anregung für pidRoboStudio |
|---|---|---|
| [ABB RobotStudio](https://www.abb.com/global/en/areas/robotics/products/software/robotstudio-suite) | Virtueller Controller, Offline-Programmierung, Bewegungs-/Signalanalyse, Bahnplanung und Zusammenarbeit | Signale und Programmzusammenhang gemeinsam anzeigen; Diagnoseaufzeichnungen und später eine Simulationsanbindung |
| [KUKA.WorkVisual](https://www.kuka.com/de-de/produkte-leistungen/robotersysteme/software/systemsoftware/kuka_systemsoftware/kuka_work-visual) | Gemeinsame Projektdaten, Offline-Entwicklung, Online-Diagnose, I/O-Konfiguration und Roundload für Online-/Offline-Konsistenz | Gerätebezogene Projektstruktur vertiefen; I/O-Namen, Verwendungen und Onlinewerte verknüpfen; Änderungen nachvollziehbar abgleichen |
| [Yaskawa MotoSim EG-VRC](https://portal.motoman.com/en-US/product/-/-/170723-1) | Virtueller Motoman-Controller mit Pendant-Oberfläche, Reichweiten- und Zykluszeitprüfung, Kollisionen, System- und Condition-Dateien | Bestehende Jobs/Backups gezielt für MotoSim bereitstellen; Positions-, Werkzeug- und Frame-Daten im Editor verständlich machen |
| [FANUC ROBOGUIDE](https://www.fanuc.eu/uk-en/accessory/software/simulation-software-roboguide) | Virtueller Controller, Zell-/Zykluszeitbewertung, CAD-Import und Assistenten für komplexe Zellen | Geführte Projektanlage, wiederverwendbare Zell-/Jobvorlagen und nachvollziehbare Inbetriebnahmeschritte |
| [RoboDK: Werkzeuge und Frames](https://robodk.com/doc/en/General.html), [Kollisionsprüfung](https://robodk.com/doc/en/Collision-Avoidance.html) | TCP-/Referenzrahmenkalibrierung, CAD-Modelle und konfigurierbare Kollisionsprüfungen | Werkzeug-/Koordinatensystem-Inspektor und nachvollziehbare Bahnvorschau; Simulationsgenauigkeit hängt von den Eingangsdaten ab |
| [Universal Robots PolyScope X SDK](https://docs.universal-robots.com/PolyScopeX_SDK_Documentation/build/SDK-v0.15/Setup.html) | Dokumentierter Entwicklungsablauf mit VS Code, Dev Container und Simulator | Eine mitgelieferte Demo-Anlage und reproduzierbare Offline-Tests erleichtern Entwicklung und Schulung |

Diese Werkzeuge haben unterschiedliche Aufgaben: WorkVisual ist besonders als Projektierungs-/Diagnoseumgebung relevant; MotoSim und ROBOGUIDE sind vor allem Beispiele für controllernahe Simulation. Ein einfacher 3D-Viewer erreicht deren Ausführungs- und Zeitmodell nicht.

## Priorisierte Empfehlungen

Priorität 1 bedeutet: zuerst für den bestehenden internen Yaskawa-Ablauf entwickeln. Aufwand beschreibt die relative technische Größe, keine Terminzusage.

| Priorität | Funktion | Konkreter Nutzen und erster Umfang | Aufwand / Abhängigkeiten |
|---|---|---|---|
| 1 | **Live-Diagnose, zunächst nur lesend** | Betriebsart, Servo-/Alarmstatus, aktiver Job und Programmzeile; ausgewählte Variablen und I/O mit vorhandenen Namen beobachten. Zeilenverfolgung nur bei nachgewiesen passender lokaler Jobversion. | Mittel bis groß: Status-/Job-/Variablenadapter und Controllerprüfung; reine HSES-Dateierreichbarkeit reicht nicht. |
| 1 | **Semantischer Online-/Offline-Vergleich** | Änderungen nach Programmlogik, Positionen, Geschwindigkeit, Werkzeug/Frame, Namen und Metadaten gruppieren. Beispiel: „Nur COMM-Datum geändert“ oder „P003: X geändert“. Bytevergleich und Originaldaten bleiben verfügbar. | Mittel bis groß: Parser für JBI-Positionen und unterstützte DAT-Typen; unbekannte Abschnitte als ungeklärt kennzeichnen. |
| 1 | **Projektstände und Konfliktvergleich** | Einen geprüften Roboterstand als Basis speichern. Beim nächsten Vergleich lokale und online erfolgte Änderungen getrennt erkennen; gleichzeitige Änderungen als Konflikt zeigen. Vorhandenes Git mit einer einfachen Freigabe-/Standansicht ergänzen. | Mittel: Drei-Wege-Vergleich, Standmanifest, Gerätekontext und Archivimport/-export. |
| 1 | **Positions-, Tool- und Frame-Inspektor** | Positionen tabellarisch mit Jobverwendung, Koordinatentyp, Tool-/Frame-Bezug und Vorher/Nachher-Werten sehen. Änderungen an TCP/Frames mit betroffenen Jobs verknüpfen. | Mittel: zuerst offline; Pulspositionen ohne passende Roboterdaten nicht als sichere kartesische Werte darstellen. |
| 2 | **Abhängigkeiten im Transferplan** | Beim Übertragen eines Hauptjobs benötigte statische Unterjobs mit anbieten; fehlende Jobs, Namenskonflikte und noch nicht aufgelöste dynamische Aufrufe sichtbar machen. | Mittel: nutzt den vorhandenen Jobgraph. Keine automatische Annahme, dass ein kompletter Aufrufgraph bekannt ist. |
| 2 | **Signalaufzeichnung und Ablaufdiagnose** | Watchwerte mit Zeitstempel aufnehmen, Flanken anzeigen und Aufnahmen offline abspielen. Bei einem WAIT die gelesenen Werte der beteiligten Signale daneben anzeigen. | Mittel bis groß; benötigt Live-Diagnose. Abtastrate, Lücken und veraltete Werte sichtbar machen; kurze Pulse können zwischen Abfragen liegen. |
| 2 | **Assistenten und Teamvorlagen** | Geführter Import vorhandener Roboterordner, konsistente Jobköpfe, dokumentierte Handshake-Vorlagen und offline prüfbare Beispielanlage. Generierung als Vorschau im Editor. | Klein bis mittel; kann weitgehend auf Snippets, Diagnose und Projektmodell aufbauen. |
| 2 | **Robuste interne Auslieferung** | Projektarchiv mit Prüfsummen, begrenzte Snapshot-Aufbewahrung, Wiederherstellung lokaler Download-Sicherungen, Projektmigration und später signierte Updates. | Mittel bis groß; einige Punkte schließen bestehende Pilotlücken, bevor mehr Funktionen dazukommen. |
| 3 | **3D-Bahnvorschau und Simulationsübergabe** | Offline-Punkte und Bahnen mit eindeutigem Tool-/Frame-Bezug darstellen; einen nachvollziehbaren Job-/Backupstand an MotoSim oder ein anderes geprüftes Werkzeug übergeben. | Groß: Koordinaten, Robotermodell und mögliche Hersteller-Schnittstellen zuerst prüfen. Kollisionsprüfung und verlässliche Zykluszeiten benötigen mehr als einen Viewer. |
| 3 | **Kontextbezogene Programmierhilfe** | Eigene Vorlagen und freigegebene Handbuchstellen durchsuchen; INFORM erklären und Änderungen als prüfbaren Diff vorschlagen. | Mittel bis groß; vorhandene Diagnose und Quellenbezug zuerst. Generierte Änderungen nicht automatisch übertragen. |

Die ersten vier Funktionen verbinden die vorhandene Dateiverwaltung mit dem tatsächlichen Engineering-Alltag: sehen, was läuft; verstehen, was sich geändert hat; einen geprüften Stand wiederfinden; Positionsänderungen bewerten. Die Priorisierung ist eine Ableitung aus unserem Projekt, keine Rangliste der Herstellerprodukte.

## Technischer Weg für Live-Diagnose

Der vorhandene Dateidienst listet und überträgt Dateien. Er liefert noch keine Livewerte. Für die erste Erweiterung passt ein separater **lesender HSES-Adapter** hinter der bestehenden Sitzungsschnittstelle. Leseabfragen und Transfers müssen gemeinsam begrenzt werden; Anzeigezustände enthalten Aufnahmezeit, Qualität und „unbekannt“. Geräteeinstellungen speichern unterstützte Fähigkeiten und den tatsächlich gelesenen Softwarestand getrennt vom gewählten Profil.

Alternativ unterstützt **YMConnect** laut Yaskawa YRC1000 und YRC1000micro und stellt unter anderem Positions-, I/O-, Variablen- und Zustandszugriffe bereit. Die dokumentierten Bindings sind C++/C#; für unsere JavaScript-Erweiterung wäre ein lokaler Hilfsprozess oder eine native Anbindung erforderlich. Yaskawa beschreibt Standard-Ethernet ausdrücklich als nicht deterministisch. Deshalb sind Watch/Trace hier Diagnosefunktionen, keine garantierte Echtzeitmessung. [Yaskawa: Entwicklerwerkzeuge](https://knowledge.motoman.com/hc/en-us/articles/33634309555730-Programming-Languages-Developer-Tools), [YMConnect FAQ](https://knowledge.motoman.com/hc/en-us/articles/33634471611154-YMConnect-Frequently-Asked-Questions).

Der bereitgestellte Roboter unter 192.168.11.90 bleibt für unsere Arbeiten **ausschließlich lesend**. Diese Recherche hat keine neue Roboterverbindung hergestellt. Start/Stop, Joggen, I/O-Forcen, Parameteränderungen und Alarmquittierung gehören nicht zum vorgeschlagenen ersten Diagnoseumfang.

## Vorschlag für die nächsten Ausbauschritte

1. **Diagnosebasis:** Statuskarte, Controllerdaten, Watchliste und Verbindungsqualität. Abnahme: keine Schreibtelegramme; nach Ausfall werden Werte ungültig; Gerätewechsel zeigt keine Werte des vorherigen Roboters.
2. **Änderungen verstehen:** semantischer Vergleich sowie Positions-/Tool-/Frame-Tabelle. Abnahme: Metadaten, Bewegungsparameter und Positionen werden in Testdateien getrennt erkannt; unbekannte Daten werden nicht als bedeutungslos ausgeblendet.
3. **Stände beherrschen:** Basisstand, Drei-Wege-Konflikte, Projektarchiv und abhängige Jobs im Transferplan. Abnahme: parallele Online-/Offline-Änderungen werden erkannt; ein exportierter Stand lässt sich mit denselben Hashes wieder öffnen.
4. **Abläufe untersuchen:** Signalaufzeichnung, WAIT-Hilfe und Offline-Wiedergabe. Danach eine begrenzte Machbarkeitsprüfung für MotoSim-Übergabe und 3D-Bahnvorschau durchführen.

Diese Schritte erweitern den bestehenden IDE-Plan. Native Hersteller-Simulatoren werden nicht als frei integrierbare Bibliotheken vorausgesetzt; konkrete Automatisierungsschnittstellen und Verteilungsbedingungen sind vor einer Integration zu prüfen.
