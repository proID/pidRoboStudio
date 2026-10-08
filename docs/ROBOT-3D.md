# Live & 3D: Roboter und Controllergeometrie

Über [MCP](MCP.md#3d-ansicht-über-mcp) lässt sich die sichtbare Szene auslesen, die Kamera steuern, eine Offlinepose setzen, Geometrie ein-/ausblenden, Zielpunkte markieren und ein PNG des Viewports abrufen. Diese Werkzeuge verändern ausschließlich die lokale Darstellung.

**Live & 3D** zeigt oberhalb des Viewers eine Diagnosekachel je verbundenem Roboter sowie für das ausgewählte Gerät. Die Kacheln enthalten Betriebsart, Programmstatus, Servo, aktiven Job, Controllerzeile und Alarm. Detaillierte Diagnose, Watchwerte und Aufzeichnungen bleiben unter **Mehr → Diagnose & Aufzeichnung** erreichbar. Bei sichtbarem Viewer werden die Achsen aller verbundenen Roboter automatisch gelesen; gültige Controllerwinkel oder bestätigte Pulszuordnungen führen die jeweiligen Modelle nach. **Positionen & Bahn** nutzt dieselbe Szene und automatische Achsabfrage.

## Modell von Hand bewegen

Die Auswahl eines anderen Roboters erhält den offenen Reiter sowie Kamera und Zoom. In jeder Diagnosekachel schaltet **Modell bewegen** die Nachführung nur dieses Robotermodells ab und wählt es zur Bearbeitung aus. Die letzte gültige Pose bleibt erhalten. Die Verbindung, Diagnose und Nachführung anderer Roboter können weiterlaufen. **Trennen** beendet zusätzlich die Verbindung des ausgewählten Roboters.

Das kompakte Bedienfeld innerhalb der ausgewählten Roboterkachel bietet **Joint** mit Plus/Minus pro Gelenk und **Linear** mit XYZ- und Rx/Ry/Rz-Schritten. Bei **Live folgen** wird es ausgeblendet; die gemeinsame Anlagenansicht bleibt unterhalb aller Kacheln. Lineare Schritte verwenden die eingerichtete Roboterbasis, den ausgewählten Werkzeug-TCP oder einen geladenen User Frame. Werkzeuge und User Frames stammen aus der Controllergeometrie; fehlende Bezüge werden gemeldet. Winkel lassen sich mit 0,1°, 1° oder 5°, Wege mit 0,1, 1, 10 oder 100 mm einstellen. Grenzen und nicht lösbare IK-Ziele lassen die Pose unverändert. Lineare Ziele werden in maximal 2-mm-/1°-Zwischenschritten geprüft, ohne Kollisionsprüfung.

Plus/Minus wiederholt bei gedrückter Taste nach kurzer Verzögerung die gewählte Schrittweite. Loslassen, Fokusverlust, Ausblenden oder Wechsel des Roboters beendet die Wiederholung. Achswinkel und kartesische Werte lassen sich direkt eingeben: Enter oder Fokuswechsel übernimmt, Escape verwirft. Dezimalkomma und Dezimalpunkt sind erlaubt. Basis-/User-Frame-Werte sind absolute Zielkoordinaten; im TCP-Bezug ist die Eingabe ein Versatz von der aktuellen Werkzeugpose.

Manuelle Posen bleiben während der Sitzung bei Roboter- und Reiterwechsel erhalten. **Auf letzte Live-Pose** übernimmt die letzte gültige Pose bei weiterhin pausierter Nachführung. **Live folgen** schaltet wieder auf aktuelle Controllerdaten. Sämtliche Plus/Minus-Aktionen ändern ausschließlich das lokale 3D-Modell.

## Cube-Zonen, TCP und Tool-Interferenz

Beim Öffnen werden gespeicherte Cubes aller Projektroboter geladen, auch wenn deren Robotermesh ausgeblendet ist. Die Legende oberhalb des Viewers zeigt je Roboter eine feste Farbe und einen Sichtbarkeitsschalter. **Cubes aller Roboter laden** lädt die gespeicherten Snapshots beziehungsweise lokalen Projektdateien erneut. Basisversatz, Basiszuordnung und User Frames werden je Roboter berücksichtigt. Neue Controllerdaten liest weiterhin **Geometrie vom Roboter lesen** für das ausgewählte Gerät.

- **Geometrie vom Roboter lesen** listet CND/DAT über HSES und lädt ausschließlich CUBEINTF.CND, TOOL.CND, TOOLINTF.DAT (alternativ TOOLINTF.CND) und UFRAME.CND. Der Befehl funktioniert auch mit einem nur lesenden Profil. Er schreibt keine Controllerdaten und überschreibt keine Projektdateien. Die Originalbytes, Quelle, Zeitpunkt und SHA-256 werden im Geräteordner unter .inform-studio/controller-geometry.json gespeichert. Die Dateien sind nacheinander gelesene Momentaufnahmen.
- **Lokale Geometrie laden** liest die vorhandenen Exporte dieses Geräts. Beim Öffnen wird ein vorhandener HSES-Snapshot derselben IP verwendet, ansonsten werden Projektdateien geladen.
- **Cube-Zonen**, **TCP** und **Tool-Interferenz** lassen sich unabhängig schalten. Unter **Einzelne Cube-Zonen** können einzelne Zonen und ihre Bezüge gewählt werden. Die pro Roboter eingefärbten Flächen und Kanten zeigen Cube-Grenzen, das grüne Achskreuz mit Punkt den TCP, rosa Hüllen die Tool-Interferenz.
- **Automatisch: Live-Werkzeug** benutzt die Werkzeugnummer der HSES-Pulsposition. TCP und Werkzeughülle erscheinen dabei nur mit einer gültigen, zugeordneten Livepose. Ein ausdrücklich ausgewähltes Werkzeug zeigt dessen Geometrie an der aktuellen Modellpose, auch offline. Fehlende TCP-Daten werden nicht durch einen Null-TCP ersetzt.
- **Controller-Bezüge im Modell** ordnet die Controller-Basis und den Werkzeug-Nullframe dem URDF zu. Bei den mitgelieferten HC20-Modellen sind dies base und tool0: base enthält den Hersteller-Basisversatz, tool0 die Controller-Achsrichtung am T-Flansch. Der ROS-Link flange besitzt eine andere Orientierung. Für eigene Modelle den Bezug wählen und nötige Versätze in mm/Grad speichern. Fehlende Links oder User-Frames werden gemeldet und ausgeblendet.

CUBEINTF-Koordinaten der unterstützten Exporte werden von µm nach mm umgerechnet. Die erste Headerzahl bezeichnet die Koordinaten: 0 = Achspulse (keine Cube-Darstellung), 1 = Controller-Basis, 2 = Roboterbezug (explizit zuordnen), 3 = User-Frame. Typ 1 wird direkt in der Controller-Basis dargestellt; die zweite Headerzahl wird dabei nicht als User-Frame verwendet. Typ 3 mit User-Frame-Nummer wird über den kartesischen BUSER aus UFRAME.CND in die Controller-Basis transformiert. Andere räumliche Header benötigen eine ausdrücklich gewählte Zuordnung; Achseninterferenz, leere Ausdehnungen und ungültige Definitionen werden nicht als Cubes dargestellt. TOOL.CND enthält XYZ in mm und Rx/Ry/Rz in Grad; die Transformation verwendet Rz·Ry·Rx. TOOLINTF.DAT enthält bis zu fünf Segmente mit zwei Endpunkten und zwei Radien in mm; die Darstellung verwendet Zylinder/Kegelstümpfe und Endkugeln. Nicht unterstützte Dateien/Datensätze liefern Hinweise, gültige Datensätze bleiben nutzbar.

Sichtbarkeit, Werkzeugauswahl, ausgeblendete Zonen und Bezüge werden pro Gerät in .robot-scene/geometry-settings.json gespeichert und zusammen mit dem Snapshot im Projektarchiv exportiert. Sie ändern weder die Controllerdateien noch das Projektschema. Liveupdates und Schalter erhalten die Kamera. **Einpassen** bezieht sichtbare Controllergeometrie ein. Die Visualisierung führt keine Kollisionsprüfung aus.


**Positionen & Bahn** und **Live & 3D** verwenden dieselbe lokale Three.js/WebGL-Szene mit dem für das Gerät gespeicherten URDF-Modell. Positionen & Bahn ergänzt die Positionstabellen und Job-Zielpunkte.

## Gemeinsame Anlagenansicht

**Live & 3D** und **Positionen & Bahn** zeigen die gemeinsame Projektszene. Unterhalb des Viewers liegt der aufklappbare Bereich **Roboter im Projekt & Anlagenmodell**. Dort lassen sich Geräte einzeln mit **In Szene** oder gemeinsam mit **Alle Roboter hinzufügen** aufnehmen. Jeder Roboter verwendet das Modell aus seinem Geräteprojekt. Fehlende oder beschädigte Modelle werden beim jeweiligen Roboter gemeldet; über die Geräteauswahl und **Robotermodell einrichten** ein HC20-Modell wählen oder URDF importieren.

Den Roboter aufklappen und XYZ in mm sowie Roll/Pitch/Yaw in Grad (ZYX) eingeben. **Verschieben** und **Drehen** aktivieren Achsgriffe im Viewport. Während des Ziehens pausiert die Kamerabedienung, Escape blendet die Griffe aus. **Platzierung speichern** sichert den Basisversatz; Gelenke, angehängte STEP-Modelle, Controllergeometrie und bestätigte Job-Zielpunkte folgen diesem Versatz. STEP-Anbauten wie Greifer erscheinen an allen eingeblendeten Robotern und folgen deren Basis oder gewähltem Link. Verbundene Roboter verwenden jeweils ihre eigenen gültigen Live-Achsen und Modellzuordnungen. Controllergeometrie und Job-Zielpunkte gelten weiterhin für das ausgewählte Gerät. Neue Roboter beginnen entlang X mit 2 m Abstand und lassen sich anschließend passend ausrichten.

**STEP-Anlagenmodell hinzufügen** importiert ein gemeinsames Anlagenmodell am Anlagenursprung. Anlagenmodelle und Roboterplatzierungen liegen in der Projektwurzel unter **.robot-scene/scene.json**. Sie bleiben bei Gerätewechseln und erneutem Öffnen erhalten und werden einschließlich STEP-Originalen und Meshes im Projektarchiv gesichert. Gerätespezifische STEP-Modelle bleiben unter **Geometrie und Zielpunkte des ausgewählten Roboters** erhalten und werden über **STEP am Roboter hinzufügen** ergänzt.

**STEP-Anlagenmodell hinzufügen** und das Modellsetup liegen ebenfalls unter **Roboter im Projekt & Anlagenmodell**. Unter **Live-Achsen · Messwerte** liest **Pose einmal lesen** das ausgewählte Gerät; **Live anhalten** pausiert die Achsabfrage aller Roboter. Controllergeometrie und Offline-Achsen/IK sind separat aufklappbar. Beim Verlassen der Viewer-Reiter oder Ausblenden des Studio-Fensters pausiert die automatische Achsabfrage; beim Zurückkehren startet sie für verbundene Geräte erneut. **Einpassen** richtet die Kamera auf die sichtbaren Roboter und Modelle aus; Speichern und Liveupdates erhalten die Kamera. Platzierungsänderungen betreffen ausschließlich die Darstellung.

## STEP-Modelle hinzufügen

1. **Geometrie und Zielpunkte des ausgewählten Roboters → STEP am Roboter hinzufügen**: eine oder mehrere lokale .step/.stp-Dateien wählen. Die Konvertierung läuft lokal in einem separaten Worker. STEP-Einheiten werden in Meter umgerechnet.
2. Unter **STEP-Modelle** das Modell aufklappen. Position XYZ in mm, Drehung Roll/Pitch/Yaw in Grad (ZYX) und Skalierung in den kompakten Feldern eingeben. Gültige Eingaben werden sofort in der 3D-Ansicht angezeigt.
3. Als Bezug **URDF-Basis** für Werkstücke/Vorrichtungen oder einen **Roboter-Link** für beispielsweise einen Greifer wählen. **Platzierung speichern** übernimmt die Werte im Geräteprojekt; angehängte Modelle folgen den Gelenken. Ein nach einem URDF-Wechsel fehlender Link blendet das Modell aus, bis ein gültiger Bezug gewählt wird.
4. **Sichtbar** und Modellbezug wirken ebenfalls sofort in der Vorschau. **Platzierung speichern** sichert die Änderungen dauerhaft; Kameraperspektive, aufgeklappte Modellfelder und weitere ungespeicherte Eingaben bleiben erhalten. Mit **Einpassen** lässt sich die Ansicht ausdrücklich neu ausrichten. Alternativ **Aus Szene entfernen** wählen. Beim Entfernen werden die ursprünglichen STEP-Dateien und konvertierten Geometrien für eine mögliche Wiederherstellung behalten.

Die Dateien liegen im Geräteordner unter .robot-scene: scene.json enthält die aktive Modellliste, Platzierungen und Bezüge; pro Modell werden das Original und ein Dreiecksmesh gespeichert. Maximal 24 Modelle, 32 MiB je STEP-Datei, 1 Million Dreiecke je Modell; Konvertierung höchstens 90 Sekunden. Abbrechen beendet den Konverter. Modellfarben werden übernommen; einzelne Flächenfarben und CAD-Baugruppenstruktur werden nicht separat bearbeitbar. STEP allein enthält keine Roboter-Achskinematik; hierfür URDF verwenden.

## Job-Zielpunkte gemeinsam darstellen

**Job räumlich anzeigen** wählt einen Job. Unter **Zielpunkte im 3D-Raum** die Frame-/Werkzeuggruppe auswählen, ihre Transformation zur URDF-Wurzel eingeben und **Bezug zur Roboterbasis übernehmen** wählen. Auch ROBOT wird nicht automatisch mit der URDF-Wurzel gleichgesetzt. Bei identischen Frames die Nulltransformation ausdrücklich übernehmen. Diese Ausrichtung gilt nur für die aktuelle Vorschau; bei Job-, Frame- oder Gerätewechsel erneut prüfen.

Gelbe Punkte sind statische Ziele, blaue Linien verbinden aufeinanderfolgende Ziele derselben Gruppe. Keine MOVJ/MOVL/MOVC-Interpolation und keine automatische Nachführung des Roboters auf Job-Zielpunkte. Nicht auflösbare/dynamische Positionen und der ursprüngliche Bericht bleiben unter **Zielpunkte und Bezugssysteme im Detail** sichtbar.

## Modell importieren

**Robotermodell einrichten → HC20-Modell wählen** bietet das mitgelieferte **HC20 / HC20DT / HC20XP** und **HC20DTP** aus [ROS-Industrial motoman_hc20_support](https://github.com/ros-industrial/motoman/tree/846fbbc57c60223f12bf4795ea6404982d57709e/motoman_hc20_support). Die Meshes liegen lokal bei; ROS, Xacro oder Downloads sind dafür nicht erforderlich. Die DTP-Variante besitzt eigene Handgelenk-Meshes und einen S-Achsbereich von ±210° gegenüber ±180° beim HC20. Das tatsächliche Typenschild prüfen und die passende Variante wählen. Die Pulszuordnung beginnt unbestätigt.

Original-Xacro, DAE/STL, Materialdefinitionen, Paketmetadaten, Lizenzhinweise und SHA-256-Liste sind unter `resources/models/` enthalten. Quellrevision: `846fbbc57c60223f12bf4795ea6404982d57709e`. `tools/build-hc20.js` prüft die Originaldateien gegen diese Liste und expandiert ausschließlich die mitgelieferten Makros zu URDF. Fremde Xacro-Dateien werden weiterhin nicht ausgeführt. HC30PL wird nicht als HC20-Variante angeboten.

Voreingestellter Ausgabelink ist `tool0`, sofern vorhanden. In der HC20-Nullpose liegt dieser relativ zu `base_link` bei **1080 / 0 / 1200 mm**. Der zusätzliche Herstellerframe `base` liegt **380 mm oberhalb von `base_link`**. Diese Frames und das wirkliche Controller-Werkzeug müssen bei Vergleichen berücksichtigt werden; der Viewer setzt sie nicht gleich. Das Modell allein bestätigt keine Pulsübersetzung oder Kalibrierung des angeschlossenen Roboters.

1. Geräteprojekt öffnen und **Live & 3D → Roboter im Projekt & Anlagenmodell → Robotermodell einrichten → URDF importieren** wählen.
2. Eine `.urdf` und anschließend den Paketordner auswählen. Dieser muss URDF, Meshes und Texturen enthalten. Für `package://mein_paket/...` entweder `mein_paket` selbst oder dessen übergeordneten Paketordner wählen.
3. Gelenke über Regler bewegen, Ansicht mit der Maus drehen/verschieben/zoomen und mit **Einpassen** ausrichten. **Demo-Modell** importiert eine künstliche Sechsachs-Kette; es ist kein Modell eines bestimmten Yaskawa-Roboters.

Unterstützt werden STL, Collada/DAE, PNG/JPEG-Texturen, Box/Kugel/Zylinder, `fixed`, `revolute`, `continuous`, `prismatic`, Gelenkgrenzen und Mimic-Gelenke. URDF verwendet Meter und Radiant; die Szene verwendet Z nach oben. FK-Ausgaben zeigen Millimeter und Grad, RPY in URDF-Reihenfolge `Rz(yaw) Ry(pitch) Rx(roll)`.

Xacro zuerst extern zu URDF expandieren. DTD, externe Entitäten, Web-URLs, Dateien außerhalb des ausgewählten Paketordners sowie nicht unterstützte Geometrien/Gelenktypen werden abgewiesen. Importgrenze: 256 Links, 128 Assets, insgesamt 64 MiB; XML höchstens 8 MiB. STL-Einheiten müssen über den URDF-Maßstab korrekt beschrieben sein.

Die Dateien werden mit Prüfsummen unter `<Geräteordner>/.inform-studio/model-<ID>/` abgelegt. `robot-model.json` enthält die aktive Version und Achszuordnung. Die Originaldateien werden nicht verändert. Projektarchive enthalten Modell, Meshes, Texturen und Zuordnung. Ein neuer Import setzt die Zuordnung zurück. Alte Modellordner bleiben als lokale Daten erhalten; nur das aktive Modell wird exportiert. Kein CDN, kein Cloud-Dienst und keine ROS-Installation sind zum Anzeigen erforderlich.

## Live-Achsen: nur lesen

Seit 0.5.2 liest die Windows-x64-Ausgabe zusätzlich **Gelenkwinkel über YMConnect**. Bei bekannter Modellkennung, passender HC20-/HC20DTP-Kinematik und gelesenen S/L/U/R/B/T-Achsen folgt das Modell ohne manuelle Pulsfaktoren. **Verbinden → Pose einmal lesen / Live-Achsen lesen** genügt. Die Tabelle zeigt Quelle, Pulse und Gradwerte. Einrichtung, Abbruch und Rückfall sind in [YMCONNECT.md](YMCONNECT.md) beschrieben.

Für eigene Modelle oder reinen HSES-Betrieb kann weiterhin eine geprüfte Pulszuordnung gepflegt werden. **Controller-Pulse den URDF-Gelenken zuordnen** öffnen:

```json
{
  "confirmed": false,
  "group": 1,
  "joints": [
    {"name": "joint1", "scales": [0.00001, 0, 0, 0, 0, 0, 0, 0], "offset": 0}
  ]
}
```

Die Zahlen sind ein Formatbeispiel und keine Yaskawa-Kalibrierung. Pro unabhängigem Gelenk gilt `q = offset + Σ(scales[i] × pulse[i])`. Acht Faktoren erlauben auch Achskopplungen. Rotationsgelenke benötigen rad/Puls und rad, Linearachsen m/Puls und m. Die Achsreihenfolge stammt aus HSES `0x74`, nicht aus einer angenommenen URDF-Namenskonvention. Gelenk-Nullpunkte, Vorzeichen, Getriebeübersetzungen, Kopplungen und Basis müssen zum tatsächlichen Manipulator passen.

**Verbinden → Pose einmal lesen** oder **Live-Achsen lesen** zeigt Controller-Pulse auch ohne Modell oder Zuordnung. Die Abfrage liest Achsnamen `0x74` einmal je Gruppe und Pulsposition `0x75` standardmäßig alle 500 ms unter der gemeinsamen Sitzungssperre. Das Zielintervall ist über `inform.hses.poseIntervalMs` zwischen 250 und 5.000 ms einstellbar. Die Ansicht zeigt Sollintervall, tatsächlichen Abstand zwischen Abfragestarts und Abfragedauer. [Details zu Polling und Fehlerkorrektur](LIVE-UPDATES.md).

Für eine Nachführung über Pulse alle unabhängigen Gelenke zuordnen, anhand der Roboterdaten prüfen und erst dann `confirmed: true` speichern. Nicht gelieferte Achsen dürfen nicht verwendet werden. Grenzverletzungen, Fehler und veraltete Werte werden nicht als gültige Livepose angezeigt. Nach mehr als fünf Sekunden oder drei eingestellten Intervallen (je nachdem, was länger ist) wird die letzte Pose als eingefroren markiert. Trennen, Gerätewechsel und Anhalten verwerfen die Livequalität. Vorübergehende Lesefehler werden angezeigt und bei eingeschalteter Live-Abfrage erneut versucht.

Die Roboterdaten unter `192.168.11.90` wurden am 24.09.2026 ausschließlich lesend geprüft. Das importierte HC20DTP-Modell erhielt 25 gültige Winkelposen über YMConnect; seine gespeicherte Pulszuordnung blieb leer, unbestätigt und unverändert. Die Herstellerumrechnung und ein rechnerischer FK-Abgleich sind in [PULSE-CONVERSION.md](PULSE-CONVERSION.md) dokumentiert. Aus den URDF-Geometrien allein werden weiterhin keine Pulsfaktoren abgeleitet.

## Offline-Kinematik

Der gewählte Link erhält ein Achskreuz und eine FK-Pose relativ zur URDF-Basis. **Offline-Zielpose / inverse Kinematik** berechnet eine lokale numerische Lösung für XYZ/RPY, einschließlich Gelenkgrenzen und Mimic-Abhängigkeiten. Toleranzen: 0,1 mm Position und 0,001 rad Orientierung. Bei fehlender Konvergenz bleibt die bisherige Pose erhalten. Vor manueller Änderung Live-Achsen anhalten.

IK-Lösungen werden niemals automatisch in Roboterbefehle umgesetzt. **Kollisionsgeometrie** schaltet lediglich die URDF-Geometrieansicht um. Es gibt keine Kollisionsprüfung, keinen virtuellen Yaskawa-Controller, keine validierte MOVJ/MOVL/MOVC-Interpolation, Dynamik oder Zykluszeitberechnung. Yaskawa-Konfigurationsbits werden nicht auf die generische URDF-IK übertragen. Das neue Linear-Bedienfeld berücksichtigt ausdrücklich die geladenen Werkzeugdaten und gewählten User Frames; das ältere freie IK-Zielfeld bleibt auf den gewählten URDF-Link bezogen.

Implementierung: `src/robot-model.js`, `frontend/robot-viewer.js`, `frontend/kinematics.mjs`, `src/studio-robot.js`. Gebündelte Ausgabe: `resources/robot-viewer.js` und `src/vendor/xml.cjs`; reproduzierbar mit `npm ci && npm run build:assets`. Lizenzen: [THIRD-PARTY-3D.md](THIRD-PARTY-3D.md).

Gespeicherte Joint-/Pulspositionen können unter **Modell bewegen → Position übernehmen** bei verbundenem Roboter über YMConnect in Winkel umgerechnet werden. Dafür ist keine manuelle Pulszuordnung nötig. Die Umrechnung verwendet die Pulse aus der Projektdatei, prüft die bekannte HC20-/HC20DTP-Modellkinematik, Achsreihenfolge und Gelenkgrenzen und setzt ausschließlich das lokale 3D-Modell. Ohne Verbindung bleibt eine bestätigte Pulszuordnung erforderlich.

Die Live-Diagnose zeigt pro Roboter eine kompakte Positionsanzeige mit **Joint**, **World** (Controller-Basis) und **User Frame**. Joint zeigt gelesene Winkel bzw. die geprüfte Gelenkpose. Kartesische Werte werden aus der geprüften Live-Modellpose und dem aktuellen Tool-TCP berechnet; der User Frame ist auswählbar. Fehlende Daten werden als unbekannt angezeigt, angehaltene Messwerte entsprechend markiert. **Einpassen** und **Cubes aller Roboter laden** stehen unter dem Viewer.

User-Frame-Auswahllisten enthalten auch Definitionen mit ungeklärtem Basisbezug oder fehlenden BUSER-Daten. Diese sind mit „Bezug prüfen“ markiert; bei Auswahl wird der konkrete Grund angezeigt, statt Koordinaten zu schätzen.

Die Roboterkacheln zeigen 14 Statuslampen für die empfangenen PLC-Eingänge #20070–#20076, #20080 und #20082–#20087. Die beiden Reservezeilen werden ausgelassen. Grün bedeutet EIN, dunkel AUS, ein gepunkteter Ring mit Fragezeichen unbekannt/veraltet. Die Diagnose liest dafür nur die CIO-Bytes 2007 und 2008; Watchlisten und Roboterparameter bleiben unverändert. Die Lampen stellen die Eingänge dar, nicht die nachgeschalteten Systemsignale.
