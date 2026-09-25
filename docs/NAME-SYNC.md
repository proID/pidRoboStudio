# Namensdateien und Anzeigenamen (0.5.13)

## Import finden

Im Studio den Roboter links wählen und **Verbinden**. Unter **Projektdateien → Namen vom Roboter importieren** (neben **Jobgraph**) werden alle verfügbaren unterstützten Namensdateien automatisch ausgewählt, geladen und für genau diesen Roboter importiert. Derselbe Online-Button steht unter **Werkzeuge & Hilfe**. Es öffnet sich kein Dateiauswahldialog; Dateityp-Häkchen und markierte Projektdateien werden ignoriert. Vorherige lokale Stände werden automatisch gesichert. Unterstützt sind VARNAME, IONAME, EXIONAME, TMNAME, IOMNAME und FLNAME.DAT. Andere DAT-Dateien werden nicht geladen. Die Statuszeile nennt die importierten Datei- und Namenszahlen; bei fehlenden Namensdateien erscheint ein Hinweis.

Für vorhandene Dateien auf dem PC: **Werkzeuge & Hilfe → Lokale Namensdateien importieren …** oder **Strg+Umschalt+P → INFORM: Yaskawa-Namensdateien importieren**. Nur diese lokale Option öffnet einen Dateidialog. Die Befehlspalette nutzt den Geräteordner des aktiven Editors, sonst den im Studio gewählten Roboter; der Studio-Button übergibt den ausgewählten Roboter ausdrücklich.

Der lokale Dateidialog nennt das Zielgerät. Der Import kopiert die Originale in dessen Geräteordner und aktualisiert dort .inform-symbols.json. Bereits vorhandene Dateistände werden unter .inform-reports/name-sync-* gesichert.

## Download und direkte Bearbeitung

Alle Studio-Downloads (einzelne Datei, Auswahl, Alles laden, Online übernehmen und MCP-Download) führen dieselbe Namenssynchronisierung aus. Die Datei wird erst nach Prüfung zusammen mit der Anzeigenamenzuordnung gespeichert. Ein reiner Online-/Offline-Vergleich importiert keine Namen aus seinen Momentaufnahmen.

Geladene Namen sind für die enthaltenen Namensabschnitte maßgeblich: geänderte Namen werden ersetzt und nicht mehr vorhandene Namen entfernt. Beschreibungen fortbestehender Namen, andere Namensabschnitte und jobbezogene Zuordnungen bleiben erhalten. Kein anderer Roboterordner wird bearbeitet.

Im JBI-Editor den Cursor auf eine Variable oder ein Signal setzen und **INFORM: Anzeigename für Variable setzen** aufrufen. **Roboterweit** schreibt den Namen in .inform-symbols.json und den passenden Platz der lokalen Namensdatei. Der Import/Download der vollständigen Controllerdatei muss vorher erfolgt sein; fehlende Dateien oder belegte/fehlende Namensplätze werden gemeldet, ohne nur einen Teil der Änderung zu speichern. **Nur Job …** speichert ausschließlich eine jobbezogene Anzeigezuordnung. Lokale/indirekte Variablen ohne Controller-Namensplatz können nur jobbezogen benannt werden. Signale werden roboterweit benannt.

| Adresse | Namensdatei |
| --- | --- |
| B, I, D, R, S, P, BP, EX | VARNAME.DAT |
| IN, OT | IONAME.DAT |
| EXIN, EXOUT | EXIONAME.DAT |
| TM, TF | TMNAME.DAT |
| MREG / IOM | IOMNAME.DAT |
| FL | FLNAME.DAT |

Ungespeicherte Änderungen an der DAT-Datei oder .inform-symbols.json müssen zuerst gespeichert werden. Gleichzeitige Namensänderungen innerhalb eines Roboters laufen nacheinander. Die vorhandene Codierung (UTF-8 einschließlich BOM, UTF-16 oder Shift-JIS), Zeilenenden und nicht bearbeitete Namensplätze bleiben erhalten. Nicht darstellbare Zeichen werden abgewiesen, statt sie durch Fragezeichen zu ersetzen.

Es erfolgt kein automatischer Upload. Die lokal geänderte DAT-Datei kann anschließend über den normalen geprüften Transfer zum Roboter übertragen werden.
