# Lesender HSES-Diagnoseadapter

`src/hses-monitor.js` nutzt den Roboterkanal (standardmäßig UDP 10040, processing division 1). Der Dateiadapter bleibt separat auf UDP 10041. Es gibt keine öffentliche Schreib-/Steuerfunktion und keinen frei übergebbaren Service oder Payload. Alle erlaubten Abfragen haben null Nutzdaten und Service Get All (`0x01`) oder Get Single (`0x0E`).

| Lesen | Command / Instance / Attribute | Antwortnutzdaten |
|---|---|---|
| Status | 0x72 / 1 / 0 | 8 Bytes, zwei LE-UInt32 |
| Aktiver Job | 0x73 / 1 / 0 | 32 Bytes Name, UInt32 Zeile, Step, Override-Rohwert |
| Aktueller Alarm | 0x70 / 1 / 0 | 3 UInt32, 16 Bytes Zeit, 32 Bytes Meldung |
| Systeminformation Roboter 1 | 0x89 / 11 / 0 | 24 Bytes Software, 16 Modell-/Anwendungskennung, 8 Parameterstand |
| I/O-Gruppe | 0x78 / Byteadresse / 1 | UInt8 |
| Register | 0x79 / Nummer / 1 | UInt16 |
| B / I / D / R / S | 0x7A…0x7E / Nummer / 1 | UInt8 / Int16 / Int32 / Float32 / 16 Bytes Text |

Mehrbytezahlen sind Little Endian, Text wird als Shift-JIS gelesen. IN#(1…4096) wird auf HSES-Bytegruppen 1…512 abgebildet, OT# entsprechend auf 1001…1512; Bitnummer ist `(n-1) % 8`. `IO[n]` adressiert ausdrücklich eine HSES-Bytegruppe, nicht die angezeigte Pendant-Signalnummer.

Die Antwort muss von exakt der konfigurierten IPv4-Adresse und dem Diagnoseport kommen, Kennung, Division, ACK und Antwortservice müssen passen. Header-/Nutzdatenlängen werden geprüft; nur Block 0 oder finaler Einzelblock `0x80000000` werden angenommen. Andere Pakete werden verworfen oder als Protokollfehler gemeldet. Status ungleich null ergibt einen Controllerfehler; solche einzelnen nicht unterstützten Felder führen zu einem Teilergebnis. Verbindungsfehler invalidieren das gesamte Sample.

Statuswort 1: Bits 0 Step, 1 Cycle, 2 Continuous, 3 Running, 4 Safeguard, 5 Teach, 6 Play, 7 Remote. Statuswort 2: Bits 1 Hold Pendant, 2 Hold extern, 3 Hold Befehl, 4 Alarm, 5 Fehler, 6 Servo. Diese Statusbits sind Diagnoseinformationen und keine sicherheitsgerichtete Freigabe.

Quellen für die eigenständige Implementierung:

- [Yaskawa: Paketheader](https://knowledge.motoman.com/hc/en-us/articles/21740538183959-High-Speed-Ethernet-Server-Packet-Header)
- [Yaskawa: Controllerstatus](https://knowledge.motoman.com/hc/en-us/articles/21804200504087-High-Speed-Ethernet-Server-Controller-Status-Reading)
- [Yaskawa: Systeminformation](https://knowledge.motoman.com/hc/en-us/articles/21743780618135-High-Speed-Ethernet-Server-System-Info-Request)
- [FS100-Implementierung des Autors: Job-/Alarm-/Variablenlayouts](https://github.com/hsinkoyu/fs100/blob/master/fs100.py), als zusätzliche Referenz; kein kopierter Implementierungscode.

Physisch geprüft wurden Status, Job, Systeminformation, B/I sowie einzelne IN/OT-Bits am freigegebenen YRC1000micro. Der finale Antwortblock wurde anhand des tatsächlichen Headers verifiziert. Die übrigen Decoder und Fehlerfälle sind mit lokalen UDP-Fixtures getestet. Die Verfügbarkeit einzelner Felder und Adressbereiche hängt vom Controller und dessen Konfiguration ab.

## User Input/Output Groups aus USRGRPIN.DAT und USRGRPOT.DAT

Die gleiche Anzeige steht für **User Output Groups** unter **Engineering → I/Os → OGU · User Output Groups** bereit. Deren lokale `USRGRPOT.DAT` enthält `//USRGRPOT n`, Namen und `Start,Länge,Zusatzfeld`. Startadressen beziehen sich auf `OT#(1)`–`OT#(4096)` und werden auf HSES-Ausgangsbytes 1001–1512 abgebildet. Die DInt-/DWord-Auswahl wird für Ein- und Ausgangsgruppen unabhängig gespeichert. Auch Ausgangsgruppen sind in dieser Ansicht ausschließlich lesbar; Definitionen, ungültige Bereiche und unterbrochene Abfragen werden wie bei Eingangsgruppen behandelt.

Unter **Engineering → I/Os → IGU · User Input Groups** liest der Symbolkatalog die lokale `USRGRPIN.DAT` des ausgewählten Roboters, auch aus dessen `Data/DAT`-Unterordner. Nach dem Laden oder Ändern der Datei **Aktualisieren** wählen. Bei verbundenem Roboter werden die sichtbaren, konfigurierten Gruppen automatisch gelesen; **Lesen** fragt die ausgewählte Gruppe einmal ab.

Unterstützt wird das in vorhandenen Controllerexporten bestätigte Format `//USRGRPIN n`, `///NAME Name`, `Start,Länge,Zusatzfeld`, mit Gruppen 1–64 und Eingangsbereichen innerhalb `IN#(1)`–`IN#(4096)`. `0,0,0` bezeichnet einen nicht konfigurierten Platz. Namen und Jobverwendungen werden mit lokalen Anzeigenamen zusammengeführt. Fehlende, ungültige oder doppelte Definitionen werden nicht abgefragt.

Startadresse und Länge (1–32 Bit) bestimmen die HSES-Bytes. Das Bit an der Startadresse ist das niederwertigste Bit. Auch nicht bytebündige Bereiche werden vollständig gelesen (maximal fünf Bytes); überlappende Gruppen und Einzelbits teilen sich die Byteabfragen eines Abfragezyklus. In der Spalte **Anzeige** lässt sich je Gruppe **DWord** (ohne Vorzeichen, 0 bis 4294967295; Standard) oder **DInt** (32-Bit-Zweierkomplement, −2147483648 bis 2147483647) wählen. So wird `0xFFFFFFFF` als DWord zu `4294967295` und als DInt zu `-1`. Kürzere Gruppen werden mit Nullen auf 32 Bit aufgefüllt; das Vorzeichen ist immer Bit 31. Der Hexwert zeigt weiterhin die unveränderten Rohbits. Die Auswahl wird im lokalen Studio-Ansichtszustand pro Projekt, Roboter und Gruppe gespeichert und gilt auch für weitere Livewerte. Das dritte Dateifeld wird erhalten, aber nicht als Vorzeichen-, BCD- oder Paritätsregel interpretiert. Die Anzeige bildet somit keine parametrierte INFORM-Auswertung nach.

Mehrere Byteabfragen sind kein atomarer Controller-Snapshot. Bei Abbruch oder Fehler wird kein Teilwert angezeigt. Die Gruppen sind ausschließlich lesbar. Ein Aktualisieren der Definitionen verwirft alte Werte und laufende Antworten. Die Watchliste unter Diagnose bleibt auf ihre bisherigen Adresstypen beschränkt; IGU-/OGU-Livewerte stehen in der I/O-Ansicht bereit.

## Online-Ansicht im Ladder Editor

Den zugehörigen Roboter in Studio verbinden, dessen lokale CIOPRG.LST im Ladder Editor öffnen und **Online** wählen. Ungespeicherte Änderungen müssen vorher gespeichert werden. Die Zuordnung erfolgt anhand der Datei im Roboterprojekt; die Auswahl eines anderen Roboters schaltet die Ansicht nicht um.

Die Ansicht liest sichtbare Netzwerke in dem konfigurierten Monitorintervall (standardmäßig eine Sekunde). Kontakte und Spulen zeigen den tatsächlichen Bitwert 0/1. Grün bedeutet beim Kontakt geschlossen und bei der Spule EIN; ein Öffner ist deshalb bei Bitwert 0 grün. Funktionsbausteine zeigen Register-, Byte- und Wortwerte neben ihren Operanden. Leitungen zeigen den aus den aktuellen Kontaktwerten abgeleiteten Signalpfad grün. Reihen- und Parallelzweige sowie Öffner werden berücksichtigt. Hinter einem offenen Kontakt bleibt der Pfad neutral; unbekannte Werte werden nicht als aktiv angenommen. Die Spule zeigt weiterhin ihren tatsächlichen Controllerwert. Der interne Fertigzustand von Zeit-/Zählbausteinen wird nicht aus einem Registerwert geraten. Kurze Flanken zwischen zwei Abfragen können nicht erfasst werden.

Die bestehende Studio-Verbindung und deren Sitzungssperre werden verwendet. Alle Abfragen sind lesend; während Online ist die lokale Bearbeitung gesperrt. **Online anhalten** gibt sie wieder frei. Ausgeblendete Editorfenster pausieren Abfragen. Verbindungsfehler und veraltete Samples entfernen die Livewerte; unbekannte bzw. nicht unterstützte Adressen zeigen ein Fragezeichen. Eine geänderte Roboterzuordnung beendet die Anzeige.

Vor jedem Online-Start wird die lokale LST-Datei einmal bytegenau mit der Roboterdatei verglichen. Bei Abweichungen kann die Anzeige mit **Trotzdem online** gestartet werden; ein Hinweis bleibt sichtbar. Der Dateivergleich bestätigt nicht die auf dem Controller aktivierte oder übersetzte Logik. **Senden** und **Laden** verwenden die bestehenden gesicherten Studio-Transfers; siehe [Kontaktplan-Editor](LADDER-EDITOR.md). Die Anzeige ist kein atomarer Scan-Snapshot und bildet keine Ausführungssimulation ab. Die Implementierung ist mit dem Loopback-Simulator, UDP-Fixtures und der synthetischen Editorvorschau geprüft; dieser Online-View wurde noch nicht an einem echten Controller getestet.
