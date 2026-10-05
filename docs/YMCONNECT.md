# Direkte Live-Gelenkwinkel ab 0.5.2

YMConnect läuft auf dem Engineering-PC. Der mitgelieferte Windows-x64-Hilfsprozess fragt mit der offiziellen Yaskawa-Bibliothek 1.1.10 Systeminformationen und Gelenkwinkel ab und kann gespeicherte Pulse über die Herstellerkinematik in Gelenkwinkel umrechnen. Auf dem geprüften YRC1000micro ist weder eine Installation noch eine Änderung an Parametern, Jobs oder Optionen erforderlich.

## Benutzung

1. pidRoboStudio 0.5.2 starten und das vorhandene Geräteprojekt öffnen.
2. **Verbinden → 3D-Roboter** öffnen. Für den geprüften Roboter ist **HC20DTP** das passende Modell; bereits importierte identische Modelle funktionieren weiter.
3. **Pose einmal lesen** oder **Live-Achsen lesen** wählen. Die Tabelle zeigt Pulse sowie Gelenkwinkel in Grad, Quelle, Abfragedauer und tatsächliches Intervall. Das Modell folgt den Winkeln automatisch, wenn die unten genannten Prüfungen passen.

`inform.hses.poseSource` ist standardmäßig `auto`: HSES-Pulse plus YMConnect-Winkel. `hses` deaktiviert den Winkelhelfer und nutzt ausschließlich die bisherige Pulsabfrage. Diese Einstellung wirkt bei der nächsten Abfrage. Ohne bestätigte Pulszuordnung folgt das Modell dann nicht. Rohwerte benötigen kein URDF.

`inform.hses.poseIntervalMs` bleibt bei 500 ms, Diagnose bei 1.000 ms; beide sind zwischen 250 und 5.000 ms einstellbar. YMConnect läuft unter derselben Sitzungssperre und Zeitplanung wie Datei- und Diagnoseabfragen. Pulse und Winkel werden **nacheinander** gelesen und besitzen eigene Zeitstempel; sie bilden keine synchrone Messung. Verbindung und Modellkennung werden je Hilfsprozess zwischengespeichert. Trennen, Anhalten oder Gerätewechsel schließen ihn.

## Modellprüfung

Die automatische Zuordnung verlangt sechs gelesene Achsen in Reihenfolge S/L/U/R/B/T, eine bekannte passende Modellkennung und exakt die Kinematik eines mitgelieferten HC20- bzw. HC20DTP-URDF. Für HC20DTP wird auch die am geprüften Controller gelieferte verkürzte Kennung `1-06VXCP20-B0*(H` erkannt. Die Winkel werden in Radiant umgerechnet und den Gelenken `joint_1_s` bis `joint_6_t` zugewiesen; Gelenkgrenzen werden geprüft.

Andere/abgeänderte URDF-Modelle werden nicht anhand ähnlicher Gelenknamen zugeordnet. Ihre Winkel bleiben in der Tabelle sichtbar; die Anzeige nennt den fehlenden Modellabgleich. Eine bereits ausdrücklich bestätigte Pulszuordnung kann weiterhin verwendet werden. Die automatische Winkelzuordnung überschreibt und bestätigt keine gespeicherten Pulsfaktoren.

Die Hardwareprüfung erfolgte am HC20DTP, nicht an allen HC20-Varianten. Der rechnerische FK-Abgleich und seine Grenzen stehen in [PULSE-CONVERSION.md](PULSE-CONVERSION.md). Die 3D-Ansicht steuert keine Bewegung; Werkzeug-/User-Frame-Kalibrierung und Kollisionsprüfung bleiben getrennte Aufgaben.

## Fehler und Plattformen

- Bei SDK-/Verbindungsfehlern bleiben erfolgreiche HSES-Pulse sichtbar. Der konkrete Fehler erscheint in der Ansicht; nach zehn Sekunden wird die Winkelabfrage erneut versucht. Ein unbekannter Modelltyp ist kein Netzwerkfehler und unterdrückt die Winkeltabelle nicht.
- Ungültige Protokollkennungen, Einheiten, SDK-Versionen, Werte und alte Zeitstempel werden verworfen. Fehlen gültige Winkel und eine bestätigte Pulszuordnung, bleibt die letzte 3D-Pose eingefroren und wird nicht als aktuelle Livepose bezeichnet.
- Veraltete Daten werden nach fünf Sekunden oder drei Zielintervallen (dem größeren Wert) ungültig. Beim Abbruch wird der Hilfsprozess beendet; die Sitzungssperre wird erst nach seinem Ende freigegeben. Es entsteht keine Warteschlange paralleler Winkelabfragen.
- Der mitgelieferte Helfer unterstützt **Windows x64** und die Standardports **10040/10041**. Linux, macOS, Windows ARM64 oder Geräte mit eigenen Ports behalten die HSES-Anzeige und erhalten einen Hinweis. Es wird bei einem Gerät mit abweichenden Ports nicht heimlich auf Standardports verbunden.
- .NET und die benötigten Visual-C++-Laufzeitdateien sind mitgeliefert. Ein .NET-SDK oder YMConnect-Setup ist auf dem Anwender-PC nicht erforderlich. Netzwerkzugriff vom PC zum Controller muss möglich sein.

## Nachweis vom 24.09.2026

Am freigegebenen `192.168.11.90` wurden ausschließlich Leseaufrufe ausgeführt. Über zwölf Sekunden nach dem Start: **25 Winkel-/Pulssamples, zwölf Diagnosesamples, keine Fehler**, Verbindungszustand durchgehend `online`, HC20DTP-Modellqualität durchgehend gültig. Der erste Verbindungsaufbau dauerte etwa 1,1 Sekunden; typische Abfragestartabstände lagen bei 511 ms für Achsen und 1.019 ms für Diagnose. Dies ist eine Stichprobe, keine garantierte Zeitgrenze. Das Geräteprojekt und seine unbestätigte Pulszuordnung blieben bytegleich.

`test/ymconnect.test.js` prüft Transport, Abbruch/Timeout, Wiederanlauf, Modellgrenzen, FK mit gemessenen Winkeln, sichtbaren Rückfall und die ausschließlich lesende native Schnittstelle. Der Browserprüflauf bestätigt Winkelübernahme, eingefrorene Pose bei Fehlern, unveränderten Canvas und erhaltenen Fokus. Native Pakete werden zusätzlich im echten Extension-Host geprüft. Lokaler Messbericht: `tmp/angles-readonly-20260924.json`.

Implementierung: `native/ymconnect/`, `src/ymconnect-client.js`, `src/ymconnect-model.js`, `src/studio-robot.js`. Der private JSONL-Helfer akzeptiert ausschließlich `readAngles` und `convertPulses`; er bietet keine generische SDK-Ausführung und keine Schreiboperationen an. Er ist keine weitere MCP-Schnittstelle. SDK-Status wird explizit auf `StatusCode == 0` geprüft, da `IsOk()` in der geprüften .NET-Ausgabe 1.1.10 invertiert reagierte.

Build auf Windows: `npm ci`, `npm run build:assets`, `npm run build:native`, anschließend `npm test`; `npm run package` erzeugt die VSIX, `npm run studio:build` das portable Paket. Für den nativen Build werden .NET SDK 10 und Visual Studio 2022 mit den freigegebenen C++-Redistributables benötigt. SDK-Archiv und Laufzeitdateien sind versioniert bzw. mit Prüfsummen im Manifest erfasst. [Lizenzen und Herkunft](THIRD-PARTY-YMCONNECT.md).
