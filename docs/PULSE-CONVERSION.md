# HC20DTP: Puls-/Winkelumrechnung gefunden und lesend geprüft

Prüfdatum: 24.09.2026. Ziel: freigegebener YRC1000micro `192.168.11.90`, Gruppe R1. Im vorhandenen `SYSTEM.SYS` steht `1-06VXCP20-B0*(HC20DTP)`; Software `YBS4.24.01A(EN/DA)-00`.

## Ergebnis

Die offizielle Herstellerbibliothek **YMConnect 1.1.10** kann auf diesem Controller sowohl Pulse in Gelenkwinkel umrechnen als auch Gelenkwinkel direkt lesen. Alle geprüften Funktionen lieferten Statuscode `0` (`OK`). Es waren keine Controlleränderungen, zusätzlichen Programme auf dem Roboter oder Bewegungen erforderlich.

Verwendete C#-Schnittstellen:

```csharp
controller.ControlGroup.ReadPositionData(
    ControlGroupId.R1, CoordinateType.Pulse, 0, 0, out PositionData pulses);

controller.Kinematics.ConvertPosition(
    ControlGroupId.R1, pulses, KinematicConversions.PulseToJointAngle,
    out PositionData angles);

controller.ControlGroup.ReadPositionData(
    ControlGroupId.R1, CoordinateType.Angle, 0, 0, out PositionData liveAngles);
```

`AxisData` enthält hier **Grad** in der Reihenfolge S, L, U, R, B, T; für das URDF gilt `rad = Grad × π / 180`. Die beiden weiteren Slots gehören nicht zu den sechs vorhandenen Roboterachsen.

Seit pidRoboStudio **0.5.2** ist das direkte Lesen mit `CoordinateType.Angle` integriert: ein kleiner lokaler Helfer mit der offiziellen Bibliothek, aufgerufen unter der vorhandenen Sitzungssperre. Die Winkel werden nach Modellprüfung den vorhandenen URDF-Gelenken `joint_1_s` bis `joint_6_t` zugeordnet. Rückgabestatus, endliche Werte, Achsanzahl, Gelenkgrenzen und Zeitstempel werden geprüft. [Benutzung und Fehlerverhalten](YMCONNECT.md).

## Konkrete Messung

Lesung und Umrechnung um 07:17:38 UTC / 09:17:38 MESZ:

| Achse | Gelesene Pulse | Vom Controller berechneter Winkel |
|---|---:|---:|
| S | 545425 | 142,4379° |
| L | 75659 | 19,7583° |
| U | -117730 | -42,3005° |
| R | -151711 | -56,7928° |
| B | 171944 | 73,2482° |
| T | 54294 | 23,1292° |

Direktes Winkellesen ergab dieselben Werte. Die Umkehrfunktion `JointAngleToPulse` gab für diese Stichprobe sämtliche Ausgangspulse exakt zurück.

## Näherungsweise Faktoren

Zusätzlich wurden Nullpulse und sechs Basisvektoren mit jeweils 100.000 Pulsen **nur an die Rechenfunktion** übergeben. Kein Testvektor wurde auf eine Positionsvariable geschrieben oder als Bewegung ausgeführt.

| Achse | Grad/Puls, näherungsweise | rad/Puls, näherungsweise |
|---|---:|---:|
| S | 0,000261150 | 0,000004557927342 |
| L | 0,000261150 | 0,000004557927342 |
| U | 0,000359301 | 0,000006270985456 |
| R | 0,000374348 | 0,000006533605148 |
| B | 0,000426000 | 0,000007435102613 |
| T | 0,000426000 | 0,000007435102613 |

Für diese Rechenproben waren die Offsets null und es wurden keine Kreuzterme angezeigt. Die Winkelausgabe ist auf vier Nachkommastellen begrenzt; die daraus abgeleiteten Faktoren sind daher Näherungen und keine ausgelesenen exakten Parameter. An der aktuellen Pose betrug die größte Abweichung der Näherung gegenüber der Herstellerfunktion etwa 0,0001613°. Das ist keine Fehlergrenze für alle Posen oder andere Roboter.

Die Kandidatenzuordnung liegt unter `tmp/pulse-research/hc20dtp-mapping-candidate.json`, ausdrücklich mit `confirmed: false`. Sie wurde nicht in das Geräteprojekt übernommen. Die direkte Herstellerfunktion vermeidet diese zusätzliche Rundungsnäherung.

## Abgleich mit dem vorhandenen URDF

Die sechs Herstellerwinkel wurden unverändert, nur von Grad nach Radiant umgerechnet, in das mitgelieferte HC20DTP-URDF eingesetzt. Für den Vergleich wurde der URDF-Link `tool0` auf den Herstellerframe `base` bezogen; dieser liegt 380 mm über `base_link`.

- Nullpulse, Werkzeug 0: Herstellerfunktion ergibt XYZ `1080 / 0 / 820 mm`, passend zum URDF im Herstellerframe.
- Aktuelle Pulse, Werkzeug 0: Herstellerfunktion ergibt XYZ `-543,771 / 620,331 / -7,473 mm`.
- URDF-FK mit denselben Gelenkwinkeln: `-543,771079 / 620,330710 / -7,473160 mm`.
- Rechnerische Positionsabweichung: etwa **0,00034 mm**; Orientierungsabweichung: etwa **0,000064°**.

Das bestätigt die Achsreihenfolge und Konvention für diese Vergleichspose. Es ist ein Vergleich zweier Kinematikberechnungen, keine physische Genauigkeitsmessung oder vollständige Kalibrierungsabnahme.

## Implementierungshinweis zur SDK-Version

Die geladene .NET-Bibliothek 1.1.10 lieferte im lokalen Test bei `StatusCode = 0` für `StatusInfo.IsOk()` den Wert `false`, bei `StatusCode = 1` dagegen `true`. Deshalb prüft das Testskript explizit **`StatusCode == 0`**, passend zur dokumentierten Ausgabe `Code (0): OK`. Bei einer Integration diesen Fall als Regression abdecken und die Bibliotheksversion festhalten.

Download: `YMConnectDotNet_1_1_10_Windows.zip` aus dem offiziellen Release. SHA-256, mit GitHub-Asset-Metadaten verglichen:

```text
0297438252d903e3c02c9a469543be70181c69db119794dce12468caefdd8d5e
```

Lokale Nachweise:

- `tmp/pulse-research/read-joint-conversion.ps1`: ausschließlich Verbindungs-, Lese- und Umrechnungsaufrufe.
- `tmp/pulse-research/joint-conversion-readonly.json`: Status und Ergebnisse der Herstellerfunktionen.
- `tmp/pulse-research/conversion-analysis.json`: Faktoren, Rundungsabweichungen und FK-Vergleich.

## Primärquellen

- [Yaskawa: KinematicsInterface (C#)](https://developer.motoman.com/en/YMConnect/KinematicsCS) – `PulseToJointAngle`, `JointAngleToPulse`, kartesische Umrechnung; Winkel in Grad.
- [Yaskawa: YMConnect-Releases](https://github.com/Yaskawa-Global/YMConnect/releases) – direktes Lesen von Gelenkwinkeln seit 1.1.5; geprüfte Version 1.1.10.
- [Yaskawa: YMConnect-Kompatibilität](https://developer.motoman.com/en/YMConnect) – YRC1000 und YRC1000micro, Windows und .NET-Anforderungen.
- [ROS-Industrial: CtrlGroup.c](https://github.com/ros-industrial/motoman/blob/noetic-devel/motoman_driver/MotoPlus/CtrlGroup.c) – bezieht Umrechnungsfaktoren aus dem Controller; Feedbackpulse und mögliche Kopplungskorrekturen werden getrennt behandelt.
- [ROS-Industrial: ParameterExtraction.h](https://github.com/ros-industrial/motoman/blob/noetic-devel/motoman_driver/MotoPlus/ParameterExtraction.h) – Schnittstellen `GP_getPulseToRad` und `GP_getFBPulseCorrection`.

Eine Installation von MotoROS ist für den hier erfolgreich geprüften YMConnect-Weg nicht nötig. Fremde Roboterfaktoren, beispielsweise für MH6, wurden nicht verwendet.
