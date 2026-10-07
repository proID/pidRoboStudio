# Kontaktplan für Concurrent I/O

`CIOPRG.LST` öffnet sich in pidRoboStudio und der VS-Code-Erweiterung als grafischer Kontaktplan. Der häufig verwendete Schreibfehler `COIPRG.LST` wird beim Öffnen ebenfalls erkannt; der Dateiname wird nicht automatisch geändert. Alternativ **pidRoboStudio: Kontaktplan öffnen (CIOPRG.LST)** in der Befehlspalette verwenden. Andere LST-Dateien bleiben normale Dateien. Über **Erneut öffnen mit … → Text-Editor** ist die ursprüngliche Liste erreichbar.

## Bedienung

Der Menüpunkt **Engineering → Ladder** öffnet die lokale `CIOPRG.LST` des ausgewählten Roboters. Ohne vorhandene Datei erscheint eine Dateiauswahl im Roboterordner. Eine Roboterverbindung ist dafür nicht erforderlich.

Links stehen die Netzwerke getrennt nach **Anwender (PART 2)** und **System (PART 1)**. Die Suche findet Adressen, Namen und Kommentare. Systemlogik lässt sich ansehen und kommentieren; logische Änderungen sind ausschließlich im Anwenderbereich möglich.

In der Mitte stehen alle Netzwerke des gewählten Bereichs untereinander. Mit dem Mausrad oder der Bildlaufleiste lässt sich durch das Programm scrollen. Jedes Netzwerk zeigt Nummer, Titel und Kommentar direkt über dem Kontaktplan. Ein Klick in der linken Liste springt zum Netzwerk; ein Klick auf den Netzwerkkopf oder einen Baustein wählt es zum Bearbeiten aus. Die Suche springt zur Fundstelle; alle Netzwerke bleiben sichtbar. Enter springt zum nächsten Treffer, Umschalt+Enter zum vorherigen. Beim Bearbeiten bleibt die Scrollposition erhalten.

Parallelzweige am Netzwerkanfang beginnen direkt an der linken Stromschiene, auch wenn sie innerhalb weiterer Gruppen liegen. Ihre ersten Kontakte stehen bündig untereinander. Verzweigungen hinter einem Kontakt behalten ihren gemeinsamen Anschluss hinter diesem Kontakt, damit keine Bedingung überbrückt wird. Direkt verbundene OR-/OR-STR-Zweige teilen ihre Sammellinien; die Anweisungsfolge in der LST wird durch diese Darstellung nicht verändert.

Ein Klick auf einen Kontakt, eine Spule oder einen Funktionsbaustein öffnet rechts beschriftete Operandenfelder, Funktionsbeschreibung, zulässige Werte und Querverweise mit Lese-/Schreibzugriff. **Öffner / Schließer** negiert Kontakte. **In Reihe** und **Parallelzweig** ergänzen einen Kontakt an der Auswahl. **Kontakt entfernen** entfernt den gewählten Kontakt; der letzte Eingang bleibt erforderlich. **Baustein** fügt TMR/MLTMR/CNT vor dem Ausgang ein oder ersetzt den bisherigen Ausgang durch eine Spule, Flankenauswertung oder Rechenfunktion. Ein CNT erhält einen getrennten Rücksetzeingang.

Die Bausteine folgen den Rollen aus Kapitel 12: **S/S1/S2** sind Quellen bzw. Sollwerte, **D** ist das Ziel bzw. Istwertregister und **n** die Bit-/Byteanzahl. TMR arbeitet in 100 ms, MLTMR in 1 ms; die Zeichnung zeigt zusätzlich die entsprechende Dauer für konstante Sollwerte. CNT zählt bei positiver C-Flanke abwärts und besitzt einen unabhängigen R-Eingang mit Vorrang. `GSTR/GOUT` erscheint als gemeinsamer **GRP**-Block; obere und untere Hälfte wählen die Quell- bzw. Zielanweisung. PLS/PLF erscheinen als abschließende Pulsbausteine. Rechen-, Transfer- und Vergleichsblöcke enden am Baustein. CMP hat zwei Quellen und liefert sein Ergebnis über Carry/Zero, nicht über ein Zielregister.

**Netzwerk** fügt ein Kontakt-/Spulennetzwerk oder eine Byte-Gruppenübertragung ein. Die Pfeile ändern die Ausführungsreihenfolge, **Entfernen** löscht nach einem Dialog. Änderungen werden erst mit **Speichern / Strg+S** auf die lokalen Dateien geschrieben. **Rückgängig / Strg+Z** und **Wiederholen / Strg+Y** verwenden den Verlauf des Editors; auch Kommentaränderungen sind enthalten. Eingaben für Titel und Kommentare werden unmittelbar als ungespeicherte Dokumentänderungen geführt. Operanden werden ausdrücklich mit **Übernehmen** angewendet.

Der Editor verwendet dieselbe Farbpalette und Theme-Umschaltung wie RoboStudio. Kontakte, Beschriftungen und Funktionsblöcke behalten ihre feste Größe; standardmäßig gilt 100 % für alle Netzwerke. Breite Netzwerke lassen sich horizontal scrollen, ihre Höhe wächst mit den Zweigen. Der Zoom verändert alle Netzwerke gemeinsam und bleibt beim Ändern der Fensterbreite konstant. Auch CNT behält feste Abmessungen; umfangreiche Eingangszweige werden an seine festen C-/R-Anschlüsse geführt. Unter den Plänen lassen sich die tatsächliche Anweisungsliste des ausgewählten Netzwerks und die Prüfhinweise aufklappen. **Speichern unter …** schreibt LST und JSON gemeinsam an einen neuen, freien lokalen Dateinamen.

## Kommentare und Dateierhaltung

Die Begleitdatei heißt **`CIOPRG.LST.comments.json`** und liegt neben der LST. Sie enthält Version, SHA-256 des zugehörigen Programms, Netzwerkkennungen mit Inhaltssignaturen, Titel, mehrzeilige Kommentare und Signalbeschreibungen. Das Format ist in `schemas/ladder-comments.schema.json` beschrieben.

Die LST erhält keine Kommentare, UI-Daten oder zusätzlichen Kopfzeilen. Unveränderte Netzwerke, Systemlogik, Kopf, Alarm-/Meldungstabellen, Textkodierung und Zeilenenden bleiben bytegenau erhalten. Reine Kommentaränderungen schreiben ausschließlich JSON; Inhalt und Änderungszeit der LST bleiben gleich. Operandänderungen ändern nur die ausgewählte Anweisung. Bei strukturellen Änderungen wird nur das betroffene Netzwerk neu erzeugt.

Netzwerkkennungen bleiben bei Änderungen und Verschiebungen erhalten. Nach einer externen Änderung werden Kommentare ausschließlich anhand eindeutiger Inhaltssignaturen zugeordnet. Nicht eindeutig zuordenbare Kommentare bleiben in `unassigned` erhalten und werden in den Prüfhinweisen angezeigt. Es erfolgt keine stille Zuordnung anhand verschobener Zeilennummern. JSON ist kein unterstützter Roboter-Dateityp und wird von den bestehenden Dateilisten/Transfers nicht ausgewählt.

## Speichern und Schutzmechanismen

- Vor dem Schreiben werden LST und JSON auf externe Änderungen und ungespeicherte Texteditoren geprüft.
- Die bisherigen Dateien werden unter `.inform-studio/ladder-backups/<Kennung>/` gesichert. `manifest.json` enthält Dateinamen und Prüfsummen; `source.bin` enthält die originale LST, `comments.json` gegebenenfalls die originalen Kommentare.
- Temporäre Dateien werden vorbereitet, die Originalstände erneut geprüft, anschließend ersetzt und zurückgelesen. Scheitert der zweite Schreibvorgang, werden eigene Änderungen zurückgesetzt. Die zwei Dateiersetzungen sind keine gemeinsame Dateisystemtransaktion; die Sicherungen bleiben auch bei einem Prozess-/Rechnerausfall erhalten.
- Schließen, Rückgängig und Wiederherstellung ungespeicherter Änderungen verwenden den nativen Custom-Editor-Vertrag. Nicht gespeicherte KOP-Änderungen werden von den bestehenden HSES-Transferpfaden erkannt.
- Bearbeiten und Speichern benötigen einen vertrauenswürdigen Workspace. Der Editor öffnet keine Roboterverbindung. Die vorhandenen Nur-Lesen-Profile und Transferfreigaben bleiben zuständig für Roboterzugriffe.

## Unterstützter Umfang und Grenzen

Die grafische Darstellung unterstützt STR/STR-NOT, AND/AND-NOT, OR/OR-NOT, AND-STR/OR-STR, OUT, PLS/PLF, GSTR/GOUT, TMR, MLTMR, CNT und die dokumentierten Rechen-/Transferanweisungen ADD, SUB, MUL, DIV, MOD, BIN, BCD, MOV, WAND, WOR, WXOR, WNOT, SHL, SHR, ROL, ROR, BMOV und CMP. WNOT akzeptiert auch dezimale Konstanten. Querverweise berücksichtigen direkte Operanden, Byte-/Word- und BMOV-Folgeadressen, das MUL-High-Word und die impliziten Rechenflags #51400–#51402. Diese abgeleiteten Verwendungen sind entsprechend beschriftet. Ein ungerader BMOV umfasst nur das Low-Byte seines letzten Registers; ein Registerverweis bedeutet dann keinen vollständigen Word-Schreibzugriff.

Die Strukturprüfung kontrolliert Programmgrenzen, Operandenformen, logische Verknüpfungen, doppelte Relaisausgänge (einschließlich Byte-, Word- und Blockzielen), mehrfach beschriebene BMOV-Zielregister sowie mehrfach verwendete bzw. überschriebene Timer-/Zählregister. Mehrfache Ziele gewöhnlicher Rechenanweisungen bleiben zulässig. Ein konstanter Divisor 0 wird mit seiner dokumentierten Wirkung als Hinweis angezeigt. Unbekannte Anweisungen und Netzwerke mit mehr als 400 Anweisungen bleiben als unveränderte Liste mit Kommentarzugriff erhalten. Dasselbe gilt für unabhängig ausgewertete Zeit-/Zählzweige, deren Ergebnis anschließend mit einem vorherigen Zweig per AND-STR verknüpft wird: Ein einfacher Reihenplan würde deren Eingangsbedingungen falsch darstellen. Solche Netzwerke können nicht grafisch bearbeitet werden; ihre lesbaren Anweisungen bleiben für Querverweise und Prüfungen verfügbar.

Dies ist ein Offline-Editor mit statischen Prüfungen, kein vollständiger Yaskawa-Compiler: Controlleroptionen, profilspezifische Adressfreigaben und das Laufzeitverhalten werden nicht vollständig geprüft. Vor einer Übertragung die geänderte Datei im Yaskawa Ladder Editor prüfen. Drag-and-drop-Verdrahtung, Live-Stromfluss, Simulation sowie das Editieren von Systemkopf und Alarm-/Meldungstabellen sind nicht enthalten. Die Speichergrenzen für M-Register und Timer beziehen sich auf die dokumentierten Standardanweisungen; zusätzliche controllerspezifische Befehle werden nicht geraten.

## Handbuchreferenz im Editor

**Programm & Handbuch** zeigt die Anzahl der Programmschritte nach Ein-/Zweischrittanweisungen, einschließlich PART/END. Unbekannte Anweisungen machen die Zählung zu einer Untergrenze. Die Grenzen von 1500 Schritten und 560 Zeit-/Zähl-/Rechenbausteinen stammen aus dem **YRC1000micro**-Handbuch und erzeugen Hinweise, keine pauschale Speichersperre für andere Controller. Die nominelle Scanzeit 1 ms ist eine Referenzangabe, kein gemessener Wert.

Die Eigenschaften bieten Signal- und Registerbereiche, 131 dokumentierte Einzel-/Gruppenbezeichnungen mit Seitenzuordnung sowie Halte-/Löschparameter. Handbuchnamen werden separat als Referenz angezeigt und bei der Suche berücksichtigt; eigene Signalnamen und JSON-Kommentare werden dadurch nicht ersetzt. Die Zuordnung hängt von Anwendung, Optionen und Controller-Software ab. Die Felder zeigen keine Online-Istwerte und lesen oder ändern keine Controllerparameter.

| Handbuchkapitel | Berücksichtigung im Editor |
| --- | --- |
| 1–2 | System-/Anwendertrennung, Schrittzählung, Relaiskanäle mit 8 Bits, Word-Breite und Registerbereiche |
| 3–9, 11 | Signalarten und dokumentierte Bezeichnungen als Referenz; GP-, Analog- und Systemregister werden unterschieden |
| 10 | Hinweis, dass EXESP/SAFF außerhalb des Concurrent I/O liegen; keine Darstellung als frei programmierbare Sicherheitsfunktion |
| 12.1–12.3 | Anweisungen, Blockrollen, Timerbasis, Zählpriorität, Speicherbelegung und Rechenflags |
| 12.4–12.5 | Systemschutz, Erhaltung von Alarm-/Meldungstabellen; anwendungsspezifische Interlock-Schaltungen werden nicht automatisch in ein Projekt eingesetzt |
| 13 | Signalnamen, Suche, Querverweise und getrennte Programmbereiche; Live-Monitoring und Signalforcing sind keine Offline-Editoraktionen |
| 14 | Getrennte Operandeneingaben, Änderungshistorie und Sicherungen; lokales Speichern bleibt vom Übersetzen/Aktivieren im Controller getrennt |
| 15 | Parameterhinweise für Einschalten und Moduswechsel, einschließlich S2C488 für TMR/MLTMR/CNT; tatsächliche Einstellungen bleiben unbekannt |

Das Handbuch enthält einzelne widersprüchliche Angaben. Bei BCD nennt Tabelle 12-1 die Quellregistergrenze M599, Abschnitt 12.2.23 dagegen M999. Die bestehende konservative Grenze M599 bleibt erhalten und wird in der Bausteinhilfe erklärt. Die Zählerbeschreibung in 12.2 wird zusammen mit der Retentionsoption S2C488 aus 15.4 erläutert. Offensichtliche Tippfehler (z. B. ROL im ROR-Beispiel) werden nicht als alternative Syntax übernommen.

## Referenzen und Prüfung

Grundlagen: Yaskawa **Ladder Editor32 for YRC1000**, HW1483921 Rev. 4, insbesondere Kapitel 5, 7, 12 und 17; **YRC1000 Concurrent I/O**, RE-CKI-A467 Rev. 6, insbesondere Kapitel 12.2. Die Handbücher werden nicht mit diesem Repository verteilt.

Zusätzliche Referenz: [YRC1000micro Concurrent I/O, 181275-1CD / RE-CKI-A469 Rev. 4](https://www.motoman.com/getmedia/9a0480d1-aa8b-4aca-83c6-e7e88b4eaa4c/181275-1cd), 258 PDF-Seiten. Kapitel 12 liegt auf PDF-Seiten 122–168; die Bausteinhilfe verlinkt auf die jeweilige Beschreibungsseite. Der gemeinsame Anweisungskatalog liegt in `src/ladder-reference.js`; Zeichnung, Formulare und Prüfungen verwenden ihn gemeinsam.

Die vom Nutzer bereitgestellte Unwrapper-Datei aus dem Backup `20250923-01` wurde ausschließlich lesend geprüft: 456 Netzwerke (20 System, 436 Anwender), vollständige Darstellung, 1412 Programmschritte und bytegleicher unveränderter Rückexport. Die private Datei bleibt außerhalb des Repositorys.

`npm test` enthält synthetische Tests zu Verzweigungen, Funktionsbausteinen, Dateierhaltung, JSON-Zuordnung, Speicherkonflikten, Sicherungen, Wiederherstellung und Transfersperren. `node tools/preview-ladder.js` startet unter `http://127.0.0.1:4174` eine bedienbare Vorschau mit ausschließlich synthetischen Daten in `tmp/ladder-preview`. Sie setzt diese Demodaten bei jedem Start zurück. `npm run test:host` prüft zusätzlich das Öffnen des Custom Editors im nativen VS-Code-Host.

## Online, Senden und Laden

Vor jedem **Online**-Start wird die geöffnete LST-Datei einmal bytegenau mit dem Stand des zugehörigen verbundenen Roboters verglichen. Bei Abweichungen ist **Trotzdem online** möglich; ein sichtbarer Hinweis kennzeichnet, dass die Livewerte im lokalen Programm angezeigt werden. Bei einem Vergleichsfehler startet Online nicht. Ungespeicherte Änderungen müssen zuerst gespeichert werden.

**Senden** überträgt ausschließlich die geöffnete LST-Datei nach Strukturprüfung, Sicherung des Roboterstands, Differenzvorschau und Bestätigung. Der Zielstand wird erneut geprüft und die übertragene Datei bytegenau zurückgelesen. Schreibgeschützte Profile erlauben kein Senden. **Laden** übernimmt die LST-Datei vom Roboter nach Vergleich und Bestätigung, sichert die bisherige lokale Datei und lädt den Editor neu. Die separate Kommentardatei bleibt erhalten; nicht mehr zuordenbare Kommentare erscheinen in den Prüfhinweisen. Transfers halten den Online-Modus an.
