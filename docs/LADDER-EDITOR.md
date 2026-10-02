# Kontaktplan für Concurrent I/O

`CIOPRG.LST` öffnet sich in pidRoboStudio und der VS-Code-Erweiterung als grafischer Kontaktplan. Der häufig verwendete Schreibfehler `COIPRG.LST` wird beim Öffnen ebenfalls erkannt; der Dateiname wird nicht automatisch geändert. Alternativ **pidRoboStudio: Kontaktplan öffnen (CIOPRG.LST)** in der Befehlspalette verwenden. Andere LST-Dateien bleiben normale Dateien. Über **Erneut öffnen mit … → Text-Editor** ist die ursprüngliche Liste erreichbar.

## Bedienung

Der Button **Ladder** direkt neben **Engineering** öffnet die lokale `CIOPRG.LST` des ausgewählten Roboters. Ohne vorhandene Datei erscheint eine Dateiauswahl im Roboterordner. Eine Roboterverbindung ist dafür nicht erforderlich.

Links stehen die Netzwerke getrennt nach **Anwender (PART 2)** und **System (PART 1)**. Die Suche findet Adressen, Namen und Kommentare. Systemlogik lässt sich ansehen und kommentieren; logische Änderungen sind ausschließlich im Anwenderbereich möglich.

In der Mitte stehen alle Netzwerke des gewählten Bereichs untereinander. Mit dem Mausrad oder der Bildlaufleiste lässt sich durch das Programm scrollen. Jedes Netzwerk zeigt Nummer, Titel und Kommentar direkt über dem Kontaktplan. Ein Klick in der linken Liste springt zum Netzwerk; ein Klick auf den Netzwerkkopf oder einen Baustein wählt es zum Bearbeiten aus. Die Suche filtert sowohl die Liste als auch die Kontaktpläne. Beim Bearbeiten bleibt die Scrollposition erhalten.

Ein Klick auf einen Kontakt, eine Spule oder einen Funktionsbaustein öffnet rechts seine Operanden und direkten Querverweise. **Öffner / Schließer** negiert Kontakte. **In Reihe** und **Parallelzweig** ergänzen einen Kontakt an der Auswahl. **Kontakt entfernen** entfernt den gewählten Kontakt; der letzte Eingang bleibt erforderlich. **Baustein** fügt TMR/CNT vor dem Ausgang ein oder ersetzt den bisherigen Ausgang durch eine Spule, Flankenauswertung oder Rechenfunktion. Ein CNT erhält einen getrennten Rücksetzeingang. TMR-Sollwerte sind in 100 ms angegeben.

**Netzwerk** fügt ein Kontakt-/Spulennetzwerk oder eine Byte-Gruppenübertragung ein. Die Pfeile ändern die Ausführungsreihenfolge, **Entfernen** löscht nach einem Dialog. Änderungen werden erst mit **Speichern / Strg+S** auf die lokalen Dateien geschrieben. **Rückgängig / Strg+Z** und **Wiederholen / Strg+Y** verwenden den Verlauf des Editors; auch Kommentaränderungen sind enthalten. Eingaben für Titel und Kommentare werden unmittelbar als ungespeicherte Dokumentänderungen geführt. Operanden werden ausdrücklich mit **Übernehmen** angewendet.

Die Kontaktpläne passen sich zunächst an die Fensterbreite an; feste Zoomstufen ermöglichen Detailarbeit. Unter den Plänen lassen sich die tatsächliche Anweisungsliste des ausgewählten Netzwerks und die Prüfhinweise aufklappen. **Speichern unter …** schreibt LST und JSON gemeinsam an einen neuen, freien lokalen Dateinamen.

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

Die grafische Darstellung unterstützt STR/STR-NOT, AND/AND-NOT, OR/OR-NOT, AND-STR/OR-STR, OUT, PLS/PLF, GSTR/GOUT, TMR, CNT und die dokumentierten Rechen-/Transferanweisungen ADD, SUB, MUL, DIV, MOD, BIN, BCD, MOV, WAND, WOR, WXOR, WNOT, SHL, SHR, ROL, ROR, BMOV und CMP. CNT-Zähl- und Rücksetzeingang werden getrennt dargestellt. Die Querverweise zeigen direkte Operanden; implizite Folgebytes/-register eines Blocks werden nicht als direkte Verweise aufgelistet.

Die Strukturprüfung kontrolliert Programmgrenzen, Operandenformen, logische Verknüpfungen, doppelte Relaisausgänge (einschließlich Byte-, Word- und Blockzielen) sowie mehrfach verwendete bzw. überschriebene Timer-/Zählregister. Unbekannte Anweisungen und Netzwerke mit mehr als 400 Anweisungen bleiben als unveränderte Liste mit Kommentarzugriff erhalten. Dasselbe gilt für unabhängig ausgewertete Zeit-/Zählzweige, deren Ergebnis anschließend mit einem vorherigen Zweig per AND-STR verknüpft wird: Ein einfacher Reihenplan würde deren Eingangsbedingungen falsch darstellen. Solche Netzwerke können nicht grafisch bearbeitet werden.

Dies ist ein Offline-Editor mit statischen Prüfungen, kein vollständiger Yaskawa-Compiler: Controlleroptionen, profilspezifische Adressfreigaben, sämtliche Ressourcengrenzen und das Laufzeitverhalten werden nicht vollständig geprüft. Vor einer Übertragung die geänderte Datei im Yaskawa Ladder Editor prüfen. Drag-and-drop-Verdrahtung, Live-Stromfluss, Simulation sowie das Editieren von Systemkopf und Alarm-/Meldungstabellen sind nicht enthalten. Die Speichergrenzen für M-Register und TMR beziehen sich auf die dokumentierten Standardanweisungen; zusätzliche controllerspezifische Befehle werden nicht geraten.

## Referenzen und Prüfung

Grundlagen: Yaskawa **Ladder Editor32 for YRC1000**, HW1483921 Rev. 4, insbesondere Kapitel 5, 7, 12 und 17; **YRC1000 Concurrent I/O**, RE-CKI-A467 Rev. 6, insbesondere Kapitel 12.2. Die Handbücher werden nicht mit diesem Repository verteilt.

Die vom Nutzer bereitgestellte Unwrapper-Datei aus dem Backup `20250923-01` wurde ausschließlich lesend geprüft: 456 Netzwerke (20 System, 436 Anwender), vollständige Darstellung und bytegleicher unveränderter Rückexport. Die private Datei bleibt außerhalb des Repositorys.

`npm test` enthält synthetische Tests zu Verzweigungen, Funktionsbausteinen, Dateierhaltung, JSON-Zuordnung, Speicherkonflikten, Sicherungen, Wiederherstellung und Transfersperren. `node tools/preview-ladder.js` startet unter `http://127.0.0.1:4174` eine bedienbare Vorschau mit ausschließlich synthetischen Daten in `tmp/ladder-preview`. Sie setzt diese Demodaten bei jedem Start zurück. `npm run test:host` prüft zusätzlich das Öffnen des Custom Editors im nativen VS-Code-Host.
