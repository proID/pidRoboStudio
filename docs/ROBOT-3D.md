# pidRoboStudio 0.5.2 – URDF und 3D

Unter **3D-Roboter** arbeitet jetzt eine lokale Three.js/WebGL-Szene mit URDF-Modell. Der bisherige Reiter **Positionen & Bahn** bleibt die getrennte statische JBI-Zielvorschau. Zwischen ihren Koordinaten und der URDF-Basis wird keine ungeprüfte Transformation angenommen.

## Modell importieren

**HC20-Modell wählen** bietet das mitgelieferte **HC20 / HC20DT / HC20XP** und **HC20DTP** aus [ROS-Industrial motoman_hc20_support](https://github.com/ros-industrial/motoman/tree/846fbbc57c60223f12bf4795ea6404982d57709e/motoman_hc20_support). Die Meshes liegen lokal bei; ROS, Xacro oder Downloads sind dafür nicht erforderlich. Die DTP-Variante besitzt eigene Handgelenk-Meshes und einen S-Achsbereich von ±210° gegenüber ±180° beim HC20. Das tatsächliche Typenschild prüfen und die passende Variante wählen. Die Pulszuordnung beginnt unbestätigt.

Original-Xacro, DAE/STL, Materialdefinitionen, Paketmetadaten, Lizenzhinweise und SHA-256-Liste sind unter `resources/models/` enthalten. Quellrevision: `846fbbc57c60223f12bf4795ea6404982d57709e`. `tools/build-hc20.js` prüft die Originaldateien gegen diese Liste und expandiert ausschließlich die mitgelieferten Makros zu URDF. Fremde Xacro-Dateien werden weiterhin nicht ausgeführt. HC30PL wird nicht als HC20-Variante angeboten.

Voreingestellter Ausgabelink ist `tool0`, sofern vorhanden. In der HC20-Nullpose liegt dieser relativ zu `base_link` bei **1080 / 0 / 1200 mm**. Der zusätzliche Herstellerframe `base` liegt **380 mm oberhalb von `base_link`**. Diese Frames und das wirkliche Controller-Werkzeug müssen bei Vergleichen berücksichtigt werden; der Viewer setzt sie nicht gleich. Das Modell allein bestätigt keine Pulsübersetzung oder Kalibrierung des angeschlossenen Roboters.

1. Geräteprojekt öffnen und **3D-Roboter → URDF importieren** wählen.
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

IK-Lösungen werden niemals automatisch in Roboterbefehle umgesetzt. **Kollisionsgeometrie** schaltet lediglich die URDF-Geometrieansicht um. Es gibt keine Kollisionsprüfung, keinen virtuellen Yaskawa-Controller, keine validierte MOVJ/MOVL/MOVC-Interpolation, Dynamik oder Zykluszeitberechnung. Yaskawa-Konfigurationsbits, Werkzeugdaten und User Frames werden nicht automatisch auf die generische URDF-IK übertragen.

Implementierung: `src/robot-model.js`, `frontend/robot-viewer.js`, `frontend/kinematics.mjs`, `src/studio-robot.js`. Gebündelte Ausgabe: `resources/robot-viewer.js` und `src/vendor/xml.cjs`; reproduzierbar mit `npm ci && npm run build:assets`. Lizenzen: [THIRD-PARTY-3D.md](THIRD-PARTY-3D.md).
