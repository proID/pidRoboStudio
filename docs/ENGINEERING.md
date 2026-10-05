# pidRoboStudio – Engineering-Funktionen

Seit **0.4.0** zusätzlich verfügbar: [URDF/WebGL, Kinematik und lesende Live-Achsen](ROBOT-3D.md) sowie das [vollständige dokumentierte HSES-Befehlszentrum](HSES-CAPABILITIES.md). Die folgende Tabelle beschreibt den bisherigen Ausbau in 0.3.0; die damalige Kinematik-Einschränkung der statischen JBI-Vorschau gilt nicht für den separaten neuen URDF-Reiter.

Die Feature-Roadmap ist als interner Engineering-Ausbau umgesetzt. Die folgende Tabelle beschreibt den tatsächlich verfügbaren Umfang; native Herstellersimulation und signierte Updates bleiben gesonderte Integrationsarbeiten.

| Roadmap | Umsetzung in 0.3.0 | Grenze |
|---|---|---|
| Live-Diagnose | Betriebsart, Lauf-/Servo-/Hold-/Alarmstatus, aktiver Job, Controllerzeile und gelesener Softwarestand; bis zu 32 Watchadressen mit Namen, Zeit und Qualität | Rein lesend; keine Echtzeitmessung. Aktiven Job bytegleich prüfen und öffnen; automatische Zeilenmarkierung bleibt bis zur validierten Pendant-/Quellzeilen-Zuordnung deaktiviert. |
| Semantischer Vergleich | Inhaltsansicht für JBI-Logik, Bewegungsparameter, Positionen, Tool/Frame, Metadaten und Kommentare; Namen aus sechs DAT-Namensformaten; Koordinatendifferenzen bei gleichem Bezug | Unbekannte Bereiche bleiben sichtbar. DAT-Rohdarstellung bleibt zusätzlich als ungeklärt erhalten. Kein allgemeiner Controllerdaten-Parser. |
| Projektstände | Benannte Online-Basis mit unveränderten Bytes und SHA-256; Drei-Wege-Klassifikation einschließlich Löschungen und beidseitiger Konflikte | Keine automatische Zusammenführung; nur vollständig gelesene Vergleiche als Basis. Dateisatz ist keine atomare Controlleraufnahme. |
| Positionen / Tool / Frame | Gespeicherte Positionen, Komponenten, Koordinatentyp, Tool und User Frame, Verwendungen; TCP aus TOOL.CND und BUSER aus UFRAME.CND mit betroffenen Jobs und Rohdaten | Offline-Momentaufnahme. PULSE bleibt PULSE, dynamische Positionen werden nicht als aktuelle Laufzeitwerte ausgegeben. |
| Transferabhängigkeiten | Rekursive statische CALL-/JUMP-JOB-Ziele optional einbeziehen; fehlende Jobs, dynamische Aufrufe und doppelte Jobdeklarationen erkennen | Kein vollständiger dynamischer Aufrufgraph; bestehende Zielbestätigung, Sicherung und Rücklesen gelten weiter. |
| Signaltrace / WAIT | JSONL-Aufnahme, Zeitstempel je Messwert, Änderungen, Lücken, Offline-Wiedergabe mit Schieberegler; beobachtete WAIT-Operanden aus dem aktiven Job | Keine aktive WAIT-Zeilen-Erkennung und keine vollständige Bedingungsauswertung; kurze Pulse können zwischen Leseabfragen liegen. |
| Assistenten / Vorlagen | Importvorschau für Roboterordner in leeres Geräteprojekt; Namenübernahme; leere Jobs und Handshake-Vorlage als Editorvorschau; Demo-Projekt und lokaler Protokollsimulator | Demo und Vorlagen müssen vor Nutzung an realer Hardware geprüft und angepasst werden. |
| Interne Auslieferung | Projektarchiv mit Prüfsummen und Basisblobs; Import ausschließlich in neuen Ordner; lokale Download-Sicherungen wiederherstellen; alte Vergleiche bereinigen; kompatible Projektdefaults | Portable Ausgabe. Signierter Installer und automatische Updates benötigen eine separate Vertrauens-/Signaturinfrastruktur. |
| Räumliche Vorschau / Simulation | Drehbare statische 3D-Zielprojektion; getrennte Frames/Tools; Dateiübergabe mit Manifest und Prüfsummen für manuelle Simulator-Einrichtung | Kein virtueller Controller, keine Kinematik, Bahninterpolation, Kollisions- oder Zykluszeitprüfung. Keine native MotoSim-/RoboDK-API-Anbindung. |
| Programmierhilfe | Lokale INFORM-Hilfe, Suche in eigenen Text-/Markdown-Dateien, Hilfe zur zuletzt aktiven Editorzeile, Formatänderung als Diff mit Übernahme in den Editor | Regelbasierte Hilfe und Formatierung; keine generative Programmänderung. |

## Live-Diagnose und Aufzeichnung

Nach **Verbinden** oder **Alle verbinden** zeigt **Live & 3D** automatisch Diagnosekacheln für die verbundenen Roboter oberhalb des Viewers. Unter **Mehr → Diagnose & Aufzeichnung** stehen die ausführlichen Messwerte und Watchlisten des ausgewählten Geräts. **Einmal lesen** fragt einmal ab; **Live lesen** verwendet ab 0.5.1 standardmäßig 1.000 ms zwischen Abfragestarts. `inform.hses.monitorIntervalMs` erlaubt 250 bis 5.000 ms. Langsame Antworten, Watchlisten und andere Sitzungsaktionen verlängern das tatsächliche Intervall; Soll, Ist und Dauer stehen in der Ansicht. Diagnose, Achsen und Hintergrund-Verbindungsprüfung werden je Sitzung serialisiert. Dateiübertragungen teilen dieselbe Sitzungssperre und haben Vorrang. Ein Watchsatz ist eine Folge einzelner Abfragen, keine gleichzeitige Aufnahme.

Watchadressen zeilenweise oder mit Komma trennen: `B9`, `I0`, `D100`, `R10`, `S0`, `IN#(1)`, `OT#(1)`, `MREG#(0)`, `IO[1]`. Nummern müssen auf dem jeweiligen Controller existieren. Nicht unterstützte Abfragen zeigen „Unbekannt“; Werte nach Verbindungsfehler, Anhalten oder Gerätewechsel werden nicht als gültig angezeigt. Die Altersgrenze beträgt mindestens fünf Sekunden bzw. drei konfigurierte Intervalle. `.inform-symbols.json` liefert die Anzeigenamen.

**Aufzeichnen** startet eine lokale JSONL-Datei im Erweiterungsspeicher. Nach 10.000 Samples endet die Aufnahme. Ein Abstand größer als 2,5 nominelle Intervalle zählt als Lücke; über Lücken werden keine Flanken behauptet. **Aufzeichnung öffnen** beendet Live-Diagnose und lädt bis zu 64 MiB für die Offline-Wiedergabe. Wiedergabe läuft in nominellen Schritten, tatsächliche Zeitstempel und Lücken bleiben sichtbar.

Für WAIT-Hilfe zunächst unter **Positionen & Bahn → Quellen analysieren** die gespeicherten Jobs einlesen. Anschließend werden in der Diagnose die statisch erkannten WAIT/CWAIT/TWAIT-Operanden des aktiven Jobs mit passenden Watchwerten angezeigt. Ein Jobwechsel oder abweichende lokale Quelle verhindert keine statische Hilfe; diese ist ausdrücklich keine Aussage über die aktuell ausgeführte WAIT-Zeile.

## Vergleich und Basisstand

Gewünschte Dateitypen auswählen und **Vergleichen**. **Inhalt** zeigt erkannte Änderungen (online links, offline rechts); **Unterschied** öffnet weiterhin den vollständigen Textdiff aus unveränderten Byteaufnahmen. Koordinatendifferenzen werden nur bei gleichem Typ, Frame, Tool und RCONF berechnet.

**Online-Stand als Basis** speichert einen vollständigen Vergleich mit Namen. Der nächste Vergleich kennzeichnet unverändert, nur offline geändert, nur online geändert, beidseitig identisch geändert oder Konflikt. Nur die in der Basis enthaltenen Dateitypen werden klassifiziert. Eine fehlende Datei innerhalb eines abgedeckten Typs gilt als nicht vorhanden; nicht abgedeckte Typen haben keine Basis. Die Basis gehört zu Geräte-ID, Host und Dateiport.

## Projektarchive und Sicherungen

**Werkzeuge & Hilfe → Projektarchiv exportieren** erzeugt eine neue `.pidarchive`-Datei (Gzip/JSON, Formatversion 1). Der Speicherdialog schlägt den übergeordneten Ordner der Projektwurzel und den Dateinamen `<Projektordner>_YYYYMMTT.pidarchive` mit dem aktuellen lokalen Datum vor. Speicherort und Name lassen sich im Dialog ändern. Enthalten sind Projektkonfiguration, unterstützte Quelltypen, Namenszuordnungen, eigene `.inform-help`-Texte und der aktuelle Basisstand jedes Geräts einschließlich Byteblobs. Jede enthaltene Datei hat eine SHA-256-Prüfsumme. Maximal 128 MiB unkomprimierte Dateidaten und 10.000 Dateien. Ungespeicherte Quelldateien verhindern den Export.

**Archiv öffnen** prüft Pfade, Größen und Prüfsummen vor dem Import in einen neu benannten Unterordner. Existierende Projekte werden nicht überschrieben. Projektformat 1 bleibt kompatibel; ältere Geräte erhalten im Speicher Diagnoseport 10040, leere Watchliste und standardmäßig Schreibschutz. Unbekannte Formatversionen werden abgewiesen. Projektdateien werden nicht allein durch das Öffnen geändert.

Transferhistorie, ältere Basen und Traces sind nicht Teil des Projektarchivs. Für eine vollständige Arbeitsumgebung weiterhin Projektordner und portable `data`-Ablage sichern. **Verlauf & Sicherungen → Alte Vergleiche bereinigen** zeigt konkret die zu löschenden Vergleiche; die letzten 20 bleiben erhalten, Transfer- und Download-Sicherungen sowie Basisblobs werden behalten. Eine aktuell angezeigte Aufnahme kann nach Bereinigung nicht mehr geöffnet werden, falls sie zu den alten Aufnahmen gehört.

Bei einem Download mit gesicherten Originalen bietet der Verlauf **Lokal wiederherstellen**. Sicherung und aktueller Zielstand werden erneut geprüft, ungespeicherte Dateien bleiben geschützt, und der ersetzte aktuelle Stand wird wiederum gesichert. Es erfolgt keine Roboterübertragung.

## Offline-Demo und Entwicklung

Ohne geöffnetes Geräteprojekt bietet die Startansicht **Demo-Projekt erstellen**. Das neue Projekt nutzt ausschließlich `127.0.0.1`, Dateiport 11441 und Diagnoseport 11440; es ist standardmäßig schreibgeschützt. Quellen, Positionsvorschau, Abhängigkeiten und Hilfesuche funktionieren offline.

Optional den lesenden HSES-Protokollsimulator im Quellrepository starten:

```powershell
npm run studio:simulator
# Oder zusätzlich ein neues Demo-Projekt anlegen:
node tools/studio-simulator.js --project C:/Projekte/pidRoboStudio-Demo
```

Danach im Demo-Projekt **Verbinden** und **Live lesen**. Der Simulator bindet nur Loopback, erzeugt synthetische Signaländerungen, unterstützt mehrteilige Dateiantworten und weist Uploads zurück. Er führt keine INFORM-Programme aus.

## Verifikation

`npm test` umfasst Sprach-/Projektprüfungen und 46 HSES-/Studio-Tests einschließlich realer Loopback-UDP-Pakete. Neue Prüfungen decken Antwortzuordnung, Finale-Block-Varianten, reine Lesedienste, Fehler/Abbruch, fehlende Werte, verspätete Samples nach Pause, Semantik, Frames, dynamische Ziele, Abhängigkeiten, Basisstände, lokale Wiederherstellung, Archive samt Basisblobs und Trace-Lücken ab.

Am 23.09.2026 wurden am ausdrücklich nur lesend freigegebenen YRC1000micro `192.168.11.90` drei Diagnose-Samples erfolgreich gelesen: Status, aktiver Job/Zeile, Softwarestand sowie B9, I0, IN#(1), OT#(1). Gelesener Softwarestand: `YBS4.24.01A(EN/DA)-00`. Null Schreib-/Steuerbefehle. Das Gerät setzt im Antwortblock das finale Bit `0x80000000`; dafür besteht ein Regressionstest. Alarmdetail, weitere Variablentypen und andere Controllerstände sind hier nur per Protokollfixture geprüft. Lokaler Nachweis: `tmp/monitor-readonly-validated-20260923.json` (nicht im Releasepaket).
