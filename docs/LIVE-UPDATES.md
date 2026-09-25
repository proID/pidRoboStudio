# Live-Achsen und HSES-Aktualisierung – Korrektur 0.5.1

Ergänzung 0.5.2: [YMConnect liefert direkte Gelenkwinkel und ermöglicht die geprüfte HC20DTP-Zuordnung](YMCONNECT.md). Die unten dokumentierte fehlende Umrechnung beschreibt den damaligen Stand 0.5.1; die Polling- und Oberflächenkorrekturen gelten weiterhin.

## Ursachen

Im geprüften HC20DTP-Projekt enthielt `robot-model.json` eine leere, unbestätigte Pulszuordnung. Bisher brach die Live-Funktion deshalb vor der ersten Positionsabfrage ab. Der Viewer zeigte den Abbruchgrund nicht. Jetzt sind das Lesen und Anzeigen der Pulse unabhängig von der Umrechnung in URDF-Gelenkwinkel. Die fehlende Zuordnung ist sichtbar; Gelenkwinkel werden nicht geschätzt.

Bei jeder Zustandsnachricht entfernte die Oberfläche den 3D-Canvas aus dem DOM und hängte ihn wieder ein. Diagnosefelder und Gerätebaum wurden ebenfalls neu aufgebaut. Ein Browser-Reproduktionstest mit acht Zustandsupdates zählte vorher acht Canvas-Entfernungen, nach der Korrektur null. Zeichenfläche, Karten, Watchtexte und Eingabefokus bleiben bestehen.

Die Verbindungsprüfung setzte alle 15 Sekunden den Status kurz auf „Wird geprüft“; Hintergrundabfragen schalteten zusätzlich die globale Beschäftigt-Anzeige um. Jetzt behalten Hintergrundabfragen den zuletzt bekannten Verbindungsstatus, während erfolgreiche Antworten die Verbindungszeit erneuern. Echte Fehler bleiben sichtbar. Eine zusätzliche Verbindungsprüfung ist erst nach 15 Sekunden ohne erfolgreiche Abfrage fällig.

Der Diagnosetimer prüfte im Sekundentakt, setzte den nächsten Termin aber auf eine Sekunde nach Abschluss. Bei kurzen Antwortzeiten fiel die folgende Prüfung zu früh aus: effektiv entstanden häufig ungefähr zwei Sekunden Abstand. Der gemeinsame Poller verwendet jetzt Starttermine und bedient die am längsten fällige Abfrage zuerst. Langsame Antworten erzeugen weder Parallelzugriffe noch eine Warteschlange veralteter Abfragen. Vordergrundaktionen warten eine laufende Hintergrundabfrage ab, statt beim Klick verloren zu gehen.

## Intervalle

| Funktion | Standard | Einstellung |
|---|---:|---|
| Live-Achsen | 500 ms | `inform.hses.poseIntervalMs` |
| Live-Diagnose | 1.000 ms | `inform.hses.monitorIntervalMs` |
| Verbindungsprüfung ohne laufende Leseantworten | 15 s | Intern |

Die beiden Einstellungen erlauben 250–5.000 ms und gelten ab dem nächsten Sample. „Ist“ ist der Abstand zwischen den letzten beiden erfolgreichen Abfragestarts; „Abfrage“ zeigt die Dauer eines vollständigen Samples einschließlich Sitzungssperre. Bei Timeouts verlängert sich der Abstand durch Fehlerwartezeiten. Ein Diagnose-Sample umfasst mehrere HSES-Nachrichten; mit vielen Watchwerten dauert es länger. HSES ist gemäß Yaskawas Handbuch HW1484452 ein Best-Effort-Protokoll, keine garantierte Echtzeitschnittstelle. Siehe [Yaskawa HSES-Dokumentation](https://knowledge.motoman.com/hc/en-us/sections/21740431993751-High-Speed-Ethernet-Server).

## Prüfung am 24.09.2026

Nur lesender Zugriff auf den freigegebenen YRC1000micro, `192.168.11.90`. Keine Bewegungen, Uploads, Variablenänderungen oder Steuerbefehle. Projekt und Pulszuordnung wurden nur gelesen.

- Vorprüfung: 20/20 Positionsabfragen erfolgreich; Antwortzeit Median 8,46 ms, Maximum 33,41 ms. Vollständiges Diagnose-Sample ohne Watches: 43,61 ms.
- Gemeinsamer Poller nach Korrektur über zwölf Sekunden: 24 Positions-Samples, 12 Diagnose-Samples, keine Fehler und ausschließlich Verbindungsstatus „online“.
- Positionsintervalle: Median 509 ms, Bereich 505–544 ms; maximale Abfragedauer 32 ms.
- Diagnoseintervalle: Median 1.018 ms, Bereich 1.008–1.022 ms; maximale Abfragedauer 53 ms.
- Physische Achsnamen S/L/U/R/B/T gelesen. Das importierte HC20DTP-Modell hat weiterhin keine bestätigte Puls-/Winkelumrechnung. Seine echte 3D-Nachführung ist daher noch nicht validiert.

Lokale Messberichte: `tmp/live-axes-readonly-20260924.json` und `tmp/live-fixed-readonly-20260924.json`. Dies ist eine kurze Stichprobe auf diesem Netzwerk und Controller; die gemessenen Zeiten sind keine garantierten Maximalwerte.

Regressionen: `test/live-updates.test.js` prüft Verbindungsstatus, Zeitplanung, Serialisierung, Hintergrundpausen, Wiederanlauf, Sitzungsabbruch und Pulse ohne Kalibrierung. `tools/verify-live-ui.js` läuft über Playwright CLI gegen `tools/preview-studio.js --hc20` und prüft stabile Canvas-/Diagnoseelemente, Fokus, aktualisierte Pulse sowie unbekannte und veraltete Werte.
