# pidRoboStudio 0.4.0 – HSES-Funktionsumfang

Das Befehlszentrum implementiert die 44 Roboter-Kommandonummern aus Kapitel 3.3.3 des offiziellen YRC1000micro-Ethernet-Handbuchs HW1484452. Damit ist der dokumentierte Befehlskatalog abgedeckt; die Verfügbarkeit auf einem konkreten Controller hängt weiterhin von Software, Optionen, Parametern, Betriebsart und Berechtigungen ab. [Yaskawa-Handbuch](https://www.motoman.com/getmedia/992F83D8-CF68-4D50-8F2C-EB1E940478ED/181259-1cd)

## Bedienung

**Verbinden → HSES-Steuerung** öffnen, einen Befehl auswählen und die Parameter eingeben. Skalare erscheinen als Eingabefelder, Vektoren und Positionsobjekte als JSON. **Abfragen** liest; **Auftrag prüfen …** zeigt vor einem Schreibauftrag Zielgerät und konkrete Parameter in einem modalen Dialog. Ein abgebrochener Dialog sendet keinen Schreibauftrag. Antworten und Fehler erscheinen im Reiter; Schreibprotokolle liegen im lokalen Erweiterungsspeicher unter `studio/<Projekt>/<Gerät>/control/`.

**Nur lesend** sperrt sämtliche neuen Schreib- und Steuerbefehle serverseitig, einschließlich Joblöschung. Die bestehende Upload-Sperre bleibt erhalten. Start und Bewegung verlangen zusätzlich einen unmittelbar zuvor gelesenen Zustand: Remote, Play, Servo ein, nicht laufend, kein Alarm/Fehler/Hold. Die Anwendung schaltet diese Voraussetzungen nicht selbst ein. Die Prüfung ersetzt keine sichere Steuerung; die Controller- und Anlagenverriegelungen bleiben maßgeblich.

Steuerbefehle werden genau einmal gesendet. Fehlende oder beschädigte Antworten nach dem Senden führen zu **ungewissem Zustand**, nicht zu automatischer Wiederholung. Eine normale HSES-Antwort bestätigt die Annahme, nicht die abgeschlossene Bewegung. **Abbrechen** und **Trennen** beenden die Kommunikation, nicht einen bereits gestarteten Job. HOLD ist ein eigener Befehl; die Anwendung ist kein Not-Halt.

## Roboterkanal – UDP 10040

| Befehle | Funktion | Umsetzung / Grenzen |
|---|---|---|
| `0x70`, `0x71` | Aktuelle Alarme / Historie | Code, Subcode, Typ, Zeit, Text; Historienbereiche getrennt adressierbar |
| `0x30A`, `0x30B` | Erweiterte Alarme / Historie | Zusätzlich Subcode-Texte und Hervorhebungsinformation |
| `0x72`, `0x73` | Status / laufender Job | Statuswörter; Jobname, Zeile, Schritt, Geschwindigkeitsrohwert pro Task |
| `0x74`, `0x75` | Achsnamen / Istposition | Pulse oder kartesische Basisposition. Kein direktes Auslesen beliebiger User-/Tool-Koordinaten; µm und 0,0001° bei kartesischen Werten |
| `0x76`, `0x77` | Positionsfehler / Drehmomente | Achswerte; nicht als kalibrierte Nm ausgegeben |
| `0x78`, `0x300` | I/O einzeln / Block | Byteadressen; nur Netzwerk-Eingänge 2701…2956 schreibbar. Block maximal 474 Bytes, gerade Anzahl |
| `0x79`, `0x301` | Register einzeln / Block | Lesen 0…999; Schreiben 0…559. Maximal 237 Register pro Block |
| `0x7A`…`0x7E`, `0x302`…`0x306` | B/I/D/R/S16 einzeln / Block | uint8, int16, int32, float32, 16 Byte Text. Maximal 474/237/118/118/29 Werte; B-Anzahl im Block gerade |
| `0x7F`…`0x81`, `0x307`…`0x309` | P/BP/EX einzeln / Block | Vollständige Positionsobjekte inkl. Typ, bei P auch Figure/Tool/User/Extended. Maximal 9/13/13 Positionen |
| `0x8C`, `0x30C` | S32 einzeln / Block | 32 Byte Text; maximal 14 Werte pro Block |
| `0x82` | Alarmreset / Fehlerquittierung | Zwei explizite Einzelaufträge |
| `0x83` | HOLD, Servo, HLOCK | Ein/Aus. HLOCK verriegelt Pendant-/I/O-Bedienwege gemäß Handbuch; keine Sicherheitsfunktion |
| `0x84` | Schritt / Einzelzyklus / Auto | Zyklusart; kein Umschalten des physischen Teach-/Play-Schalters |
| `0x85` | Pendant-Meldung | Maximal 30 ASCII-Zeichen, 32-Byte-Payload |
| `0x86`, `0x87` | Jobstart / Job- und Masterjobauswahl | Jobname, Startzeile und Task; Auswahl und Start bleiben getrennte Aktionen |
| `0x88`, `0x89` | Betriebszeiten / Systemdaten | Steuerungs-/Servo-/Playback-/Bewegungszeiten, Software-, Modell- und Parameterstand |
| `0x8A` | Kartesische Bewegung | Gelenk-absolut, linear-absolut, linear-inkrementell; Roboter ODER Station; Basis-/Zusatzachsen, Tool, User, Figure und Extended |
| `0x8B` | Pulsbewegung | Gelenk-absolut oder linear-absolut, acht Roboterpulse, drei Basis- und sechs Stationsachsen |
| `0x411`, `0x413` | Encoder-/Konvertertemperatur | Rohwerte; beim micro ab YBS3.10 bzw. YBS4.10 |

Bewegungen: `motion=1` benutzt `speedType=0` mit 0,01 % pro Einheit; lineare Varianten `speedType=1` mit 0,1 mm/s oder `2` mit 0,1 °/s. Die Eingaben sind ausdrücklich Controller-Rohwerte. Bei `0x8A`: Koordinaten 16=Basis, 17=Roboter, 18=User, 19=Tool. **Positionsvariablen haben eine andere Kodierung für Tool/User:** 18=Tool, 19=User. Keine gemeinsame, unzutreffende Enum wird verwendet.

Erweiterte Variablenadressen bis 65535 sind protokollseitig zulässig, müssen aber installiert/parametriert sein. Blockgrenzen und Datentypen werden vor dem Senden geprüft. Einzelzugriffe lesen/schreiben vollständige Variablen; selektive Attribute strukturierter Positionen werden nicht separat angeboten. Kein frei editierbarer Rohpaket-Sender.

Texte werden beim Lesen als Shift-JIS dekodiert. Schreibtexte sind bewusst auf unverändert kodierbares ASCII beschränkt; landesspezifische Mehrbyte-Schreibtexte sind in dieser Version nicht implementiert. Das Handbuch widerspricht sich bei einzelnen Registerangaben (559/599); verwendet wird die im Einzel- und Blockadressbereich übereinstimmende Schreibgrenze 559. Für Jobauswahl wird Attribut 0 mit Set-All entsprechend der [offiziellen Jobauswahlbeschreibung](https://knowledge.motoman.com/hc/en-us/articles/21743915585431-High-Speed-Ethernet-Server-Job-Selection-and-Start) verwendet.

## Dateikanal – UDP 10041

| Service | Funktion | Bedienung |
|---|---|---|
| `0x32` | Dateien auflisten | Dateitypauswahl und Vergleich |
| `0x16` | Dateien herunterladen | Auswahl, **Alles laden**, Vergleiche und Sicherungen |
| `0x15` | Datei hochladen | Bestehende Upload-Vorschau, Sicherung und bytegenaues Rücklesen |
| `0x09` | Job löschen | **Dateibefehle → Joblöschung vorbereiten**; Backup, Zielbestätigung, Änderungsprüfung, einmaliger Löschauftrag und anschließende Listenprüfung |
| `0x16` mit `/SPDRV/CMOSBK.BIN` | Vorhandenes Batch-Backup laden | **CMOS-Backup laden**; RAMDISK-/Batch-Backup muss am Controller bereits eingerichtet und verfügbar sein |

Dateilöschung ist entsprechend der Dokumentation auf `.JBI` beschränkt. Der CMOS-Download verändert keine Controllerparameter und richtet kein Backup ein; am Controller kann dessen Erstellung etwa zehn Minuten dauern. Die Dateiübertragung begrenzt Dateien weiterhin auf 32 MiB. **Alles laden** umfasst die vorhandenen JBI/DAT/CND/PRM/SYS/LST-Dateilisten und ist kein CMOS-Backup. [Offizielle Dateioperationen](https://knowledge.motoman.com/hc/en-us/articles/21743066078871-High-Speed-Ethernet-Server-File-Operations)

## Verifikation und Einordnung

Am 23.09.2026 wurden am ausdrücklich nur lesend freigegebenen YRC1000micro `192.168.11.90` Systemdaten, SLURBT-Achsnamen, Pulsposition, kartesische Basisposition, Drehmomentdaten und Encoder-/Konvertertemperaturen erfolgreich abgefragt. Gelesener Softwarestand: `YBS4.24.01A(EN/DA)-00`. Puls- und Drehmomentantworten enthalten dort sechs statt acht Achsen; der Decoder akzeptiert nur passende 32-Bit-Achsgrößen und erhält die tatsächliche Achsanzahl. Dieses Verhalten ist durch einen unabhängigen UDP-Regressionsfall abgedeckt.

Alle 44 Befehlscodes werden mit dem Loopback-Protokollsimulator geprüft. Zusätzliche Tests prüfen konkrete Bytefolgen, Endianness, Bewegungsfeldpositionen, Adressgrenzen, Schreibsperren, Dialogabbruch, Zustandsprüfung und ausbleibende Bestätigungen. Schreib-, Lösch- und Bewegungsbefehle wurden **nicht an realer Hardware ausgeführt**. Der Simulator bestätigt Pakete und speichert Variablen; er simuliert weder Roboterbahnen noch Anlagenlogik.

HSES stellt kein kontinuierliches Echtzeit-Jogging, keinen virtuellen Controller, keine Kollisionserkennung und keine Sicherheits-SPS bereit. Motoman-Optionen oder weitere Schnittstellen werden durch diese Implementierung nicht automatisch verfügbar. Das YRC1000-Profil ist implementiert, seine erweiterten Gruppenumfänge wurden jedoch nicht an einem YRC1000 verifiziert.

Quellen: [Paketheader und Befehlskatalog](https://knowledge.motoman.com/hc/en-us/articles/21740538183959-High-Speed-Ethernet-Server-Packet-Header), [Positionsdaten](https://knowledge.motoman.com/hc/en-us/articles/21820464217239-High-Speed-Ethernet-Server-Read-Position-Data), [vollständiges HW1484452](https://www.motoman.com/getmedia/992F83D8-CF68-4D50-8F2C-EB1E940478ED/181259-1cd).
