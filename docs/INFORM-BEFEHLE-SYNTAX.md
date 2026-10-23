# INFORM-Befehle und Syntax

Deutschsprachige Referenz zum **YRC1000micro**, zusammengestellt aus dem Yaskawa-Handbuch **181276-1CD, RE-CKI-A468, Revision 3** (*YRC1000micro Options: Instructions for INFORM Language*).

- **Quelle:** [Originalhandbuch von Yaskawa/Motoman](https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD)
- **Abgerufen und geprüft:** 08.10.2026; 358 PDF-Seiten.
- **SHA-256 des ausgewerteten PDFs:** `f0e34a90ef589e956e55e9fe415dbf462455341d42b410913d3ab861093b021d`.
- **Umfang:** sämtliche Befehlseinträge der Abschnitte 2.1 bis 2.7, die zugehörigen Blockabschlüsse und die externen Schreibweisen aus 1.7.4. Zusätzlich sind nur erwähnte Optionsbefehle gesondert aufgeführt.

Die Syntaxdiagramme sind hier in eine lesbare Textnotation übertragen; die Erklärungen sind eigenständig auf Deutsch formuliert. „Alle“ bezieht sich auf dieses Handbuch. Andere Controller, neuere Software, Technologiepakete und benutzerdefinierte Makrobefehle können weitere Befehle besitzen. Verfügbarkeit und zulässige Kombinationen hängen von Sprachstufe, Optionen und Kontrollgruppen des Jobs ab. Die Datei ist eine Syntaxreferenz, kein ausführbarer Roboterjob.

Seitenverweise nennen die **PDF-Seite**, beginnend mit dem Deckblatt als Seite 1. In Kapitel 2 entspricht beispielsweise PDF-Seite 45 der gedruckten Seite 2-1.

## Inhaltsverzeichnis

1. [Notation, Variablen und Bedingungen](#notation)
2. [I/O-Befehle](#io)
3. [Ablaufsteuerung und Bedienung](#ablauf)
4. [Strukturierte Sprache](#bloecke)
5. [Zuweisungen und Berechnungen](#berechnung)
6. [Positionen, Koordinaten und Systemdaten](#positionen)
7. [Zeichenketten](#zeichenketten)
8. [Argumente, Namen, Dateien, Register und Parameter](#daten)
9. [Bewegungsbefehle](#bewegung)
10. [Verschiebungen](#verschiebungen)
11. [Angehängte Anweisungen und Ausdrücke](#anhaenge)
12. [Allgemeine Anwendungsbefehle](#anwendung)
13. [Nur erwähnte Optionsbefehle](#optionen)
14. [Widersprüche und Grenzen der Quelle](#quellenhinweise)
15. [Alphabetischer Index](#index)

<a id="notation"></a>
## 1. Notation, Variablen und Bedingungen

### 1.1 So sind die Syntaxzeilen zu lesen

| Schreibweise | Bedeutung |
| --- | --- |
| `MOVJ`, `T=`, `OT#`, `ON` | Wörtlicher Bestandteil der Anweisung. |
| `<ziel>`, `<nr>`, `<wert>` | Platzhalter, der durch einen passenden Operanden ersetzt wird. |
| `[ ... ]` | Optionaler Bestandteil dieser Referenz; diese Klammern werden nicht eingegeben. |
| `{ A \| B }` | Genau eine der Alternativen; weder geschweifte Klammern noch Trennstrich eingeben. |
| `...` | Wiederholung bzw. Jobinhalt, kein INFORM-Schlüsselwort. |
| `(...)`, `#(...)`, `"..."` | Runde Klammern, Adressklammern und Anführungszeichen sind Bestandteil der jeweiligen Syntax. |
| `B[I000]` | Tatsächliche INFORM-Arrayadressierung; diese eckigen Klammern sind wörtlich. |

Bei langen Bewegungsformen stehen zusammengehörige Syntaxteile aus Lesbarkeitsgründen auf mehreren Zeilen. Sie ergeben **eine** Anweisungszeile. Eingerückte Inhalte zwischen Blocköffner und Blockabschluss sind dagegen mehrere Anweisungen.

Das `END` am Ende eines Syntaxdiagramms im Handbuch markiert häufig nur das **Diagrammende**. Es wird nicht an jeden Befehl angehängt. Der eigenständige Jobabschluss `END` ist unten gesondert beschrieben. [PDF-S. 28-30][p28]

### 1.2 Operandentypen

| Platzhalter | Zulässige Familien, soweit beim Befehl nicht eingeschränkt |
| --- | --- |
| `<Bv>` | Bytevariable: `B`, `LB`, `B[...]`, `LB[...]`. |
| `<Iv>` | Ganzzahlvariable: `I`, `LI`, `I[...]`, `LI[...]`. |
| `<Dv>` | Doppelt genaue Ganzzahlvariable: `D`, `LD`, `D[...]`, `LD[...]`; kein Gleitkommatyp. |
| `<Rv>` | Realvariable: `R`, `LR`, `R[...]`, `LR[...]`. |
| `<Sv>` | Zeichenkettenvariable: `S`, `LS`, `S[...]`, `LS[...]`. |
| `<Pv>` | Roboterposition: `P`, `LP`, `P[...]`, `LP[...]`. |
| `<BPv>` | Basisachsenposition: `BP`, `LBP`, `BP[...]`, `LBP[...]`. |
| `<EXv>` | Stationsachsenposition: `EX`, `LEX`, `EX[...]`, `LEX[...]`. |
| `<PXv>` | Erweiterte Position: `PX`, `LPX`, `PX[...]`, `LPX[...]`; umfasst die Kontrollgruppen des Jobs. |
| `<Nv>` | Numerische Variable aus `<Bv>`, `<Iv>`, `<Dv>`, `<Rv>`. |
| `<Ganzv>` | Ganzzahlvariable aus `<Bv>`, `<Iv>`, `<Dv>`. |
| `<Byte>` | Bytekonstante oder `<Bv>`. |
| `<DatenD>` | D-Konstante oder `<Dv>`. |
| `<Text>` | Zeichenkettenkonstante in geraden doppelten Anführungszeichen oder `<Sv>`. |
| `<nr>` | Adressnummer; eine Konstante oder eine für den betreffenden Tag zugelassene indirekte Variable. |

Beispiele für vollständige Variablen: `B000`, `I010`, `D150`, `R003`, `S000`, `P001`, `PX010`, `LI000`. Lokale Variablen und Arrayformen gehören zur Sprachstufe **EXPANDED**. Die benötigten lokalen Variablen müssen im Job deklariert sein. [PDF-S. 15][p15]

`PX` bezeichnet keine zusätzliche einzelne Roboterachse: Bei einer Robotergruppe steht `PX000` für `P000`, bei Robotern mit Basis-/Stationsgruppe umfasst es zusätzlich deren Positionsdaten. [PDF-S. 171-173][p171]

### 1.3 Konstanten und Variablenwerte haben nicht immer dieselbe Skalierung

Eine Zeitkonstante `T=1.000` bedeutet eine Sekunde. Bei `T=I000` wird der Variableninhalt in Millisekunden interpretiert: `I000=1000` ergibt ebenfalls eine Sekunde. Entsprechende Skalierungen gibt es bei Geschwindigkeit, Abstand und Winkel; sie sind am jeweiligen Tag zu prüfen. Dezimalzahlen verwenden einen **Punkt**. [PDF-S. 15 und 86][p15]

### 1.4 Vergleichsausdrücke

Die sechs allgemeinen Vergleichsoperatoren lauten `=`, `<>`, `<`, `<=`, `>`, `>=`. Nicht jeder Operandentyp erlaubt jeden Operator:

| Linker Operand bei `IF` / `RELEXPR` | Operatoren | Rechter Operand |
| --- | --- | --- |
| `IN#(...)`, `OT#(...)`, `FL...`, `TF...` | `=` | `ON`, `OFF` oder `<Bv>`; bei Bytevariablen zählt das niederwertigste Bit. |
| `IG#(...)`, `OG#(...)` | `=`, `<>` | `<Byte>`. |
| `IGU#(...)`, `OGU#(...)` | alle sechs | `<DatenD>`. |
| Numerische Variable | alle sechs | Numerische Variable oder zum Vergleich passende Konstante. |
| `TM...` | alle sechs | Operand des D-Vergleichszweigs. |
| `<Sv>` | alle sechs | `<Text>`. |

Für `WAIT` gelten die engeren, dort angegebenen Zweige. `TF` als Variablenpräfix in einem Vergleich ist von `TF` als Werkzeugkoordinatensystem in einer Bewegungsanweisung zu unterscheiden. [PDF-S. 313-324 und 335-346][p313]

### 1.5 Bediengerät und externe JBI-Datei

| Anzeige bzw. Bezeichnung am Bediengerät | Gespeicherte externe Form |
| --- | --- |
| `IF (B000=1) THEN` / `IFTHEN` | `IFTHENEXP B000=1` |
| `ELSEIF (B000=2) THEN` / `ELSEIF` | `ELSEIFEXP B000=2` |
| `WHILE (B000=1)` / `WHILE` | `WHILEEXP B000=1` |
| `AND` innerhalb dieser Blockbedingungen | `ANDEXP` |
| `OR` innerhalb dieser Blockbedingungen | `OREXP` |

Die externen Blockbedingungen enthalten kein zusätzliches `THEN`. `ELSE`, `ENDIF`, `ENDWHILE`, `SWITCH`, `CASE`, `DEFAULT`, `ENDSWITCH`, `FOR` und `NEXT` behalten ihre Namen. Diese ausdrücklich dokumentierte Umwandlung darf nicht ohne Beleg auf sämtliche anderen Ausdrucksarten übertragen werden. [PDF-S. 43-44][p43]

### 1.6 Bestätigte Schreibweisen lokaler externer JBI-Exporte

Beim Abgleich der Syntaxprüfung am 09.10.2026 wurden 41 bereitgestellte YRC1000micro-JBI-Dateien aus dem lokalen Storage-Card-Bestand gelesen. Folgende externe Schreibweisen ergänzen die Handbuchdarstellung. Beispiele sind auf neutrale Namen und Adressen vereinfacht:

| Externe Schreibweise | Bedeutung und Beleg |
| --- | --- |
| `SET D000 EXPRESS (D001-1)*50+400` | Arithmetischer Ausdruck mit dem gespeicherten `EXPRESS`-Marker; unter anderem in `SYS_RCP_LOAD.JBI` und `SYS_RCP_SAVE.JBI` vorhanden. |
| `SET I000 TM000`, `SET D000 EXPRESS TM000` | Timerwert als numerische Quelle; direkte Form in `SYS_MAIN_LOOP.JBI`, Ausdrucksform in `SYS_INTERFACE.JBI` vorhanden. |
| `FOR I000 START=0 TO 24` … `NEXT I000` | Externe FOR-Schreibweise mit `START=`; in den beiden Rezeptjobs vorhanden. Leerzeichen nach `START=` werden toleriert. |
| `CALL JOB:SUB ARGFP001 UF#(1)` | Gespeicherter Argumentmarker `ARGF` unmittelbar vor dem Argument (Variable oder Konstante); `ARGFP`, `ARGFLP` und `ARGFD` in den bereitgestellten Aufrufen vorhanden. Mehrere Argumente besitzen jeweils einen Marker. |
| `CALL JOB:FC_MODULO ARGFB032 ARGF2` | Vom Nutzer bestätigter Controller-Aufruf vom 09.10.2026: Bytevariable `B032` und numerische Konstante `2`. `ARGF` ist kein Variablentyp; die Argumenttypen entsprechen `CALL`, einschließlich Zahlen- und Zeichenkettenkonstanten. |
| `SET D140  EXPRESS D140 * 1000` | Der Controller erzeugt nach der SET-Zielvariable auch zwei ASCII-Leerzeichen. Ein oder zwei Leerzeichen sind dort zulässig und bleiben beim Formatieren erhalten; diese Doppelung erzeugt keine Formatwarnung. |

Diese Formen wurden anhand lokaler Dateien und der vom Nutzer bereitgestellten Controller-Auszüge bestätigt; damit ist keine allgemeine Freigabe für andere Firmwarestände verbunden. Die übrigen Abschnitte behalten die Darstellung des Handbuchs bei. Robo Studio prüft beide beschriebenen Darstellungen, ohne beim Formatieren automatisch zwischen ihnen umzuschreiben.

### 1.7 Ergänzende Befehle aus bereitgestellten Yaskawa-Jobs

Die am 09.10.2026 bereitgestellten Jobs enthalten folgende bestätigte Befehlsformen. Beide besitzen `///ATTR SC,RW,MC` ohne Systemjob-Attribut `SY` und `///DATE 2024/07/29 10:05`.

| Job | Bestätigte Anweisung |
| --- | --- |
| `PLTZON` | `OPTOF` |
| `PLTZOF` | `OPTON FUNC=203 PRM1=1` |

Robo Studio erkennt `OPTON` und `OPTOF` sowie die Tags `FUNC` und `PRM1`. Diese Beispiele ergänzen den Katalog unabhängig vom Grundhandbuch 181276-1CD. Die vollständige optionsabhängige Parametersyntax, die Bedeutung von Funktion 203 und ihre Wertebereiche sind damit nicht festgelegt; weitere Operanden werden nicht anhand einer aus diesen Einzelbeispielen abgeleiteten Grammatik abgewiesen.

<a id="io"></a>
## 2. I/O-Befehle

<a id="cmd-dout"></a>
### DOUT

Schaltet einen Ausgang oder schreibt ein Ausgangsmuster.

```text
DOUT OT#(<nr>) { ON | OFF | <Bv> | INVERT }
DOUT { OG#(<nr>) | OGH#(<nr>) } { <Byte> | INVERT }
DOUT OGU#(<nr>) <DatenD>
```

`OT#` ist ein Bit, `OG#` eine Gruppe mit acht Bits, `OGH#` eine Gruppe mit vier Bits, `OGU#` eine konfigurierte Benutzergruppe. Bei `OT#` und Byteoperand zählt Bit 0. `INVERT` kehrt den aktuellen Zustand um. Beispiel: `DOUT OT#(12) ON`. [PDF-S. 45-48][p45]

<a id="cmd-din"></a>
### DIN

Liest einen Signalzustand oder eine Signalgruppe in eine Variable.

```text
DIN <Bv> { IN#(<nr>) | IG#(<nr>) | OT#(<nr>) | OG#(<nr>) | SIN#(<nr>) | SOUT#(<nr>) | IGH#(<nr>) | OGH#(<nr>) }
DIN <Dv> { IGU#(<nr>) | OGU#(<nr>) }
```

`SIN#` und `SOUT#` sind spezifische Ein- und Ausgänge. Beispiel: `DIN B000 IG#(1)`. [PDF-S. 49-52][p49]

<a id="cmd-wait"></a>
### WAIT

Wartet auf eine Bedingung; mit `T=` wird nach Ablauf der Zeit auch bei unerfüllter Bedingung fortgesetzt.

```text
WAIT { IN#(<nr>) | OT#(<nr>) | SIN#(<nr>) | SOUT#(<nr>) }={ ON | OFF | <Bv> } [T=<zeit>]
WAIT { IG#(<nr>) | OG#(<nr>) | IGH#(<nr>) | OGH#(<nr>) | <Bv> } { = | <> } <Byte> [T=<zeit>]
WAIT { IGU#(<nr>) | OGU#(<nr>) } <vergleich> <DatenD> [T=<zeit>]
WAIT FOR(<bedingung>) [T=<zeit>]
```

Die letzte Zeile ist die im Handbuch gezeigte Darstellung des `FOREXPRESS`-Zweigs. Zeitkonstante: 0.001 bis 65.535 s; alternativ `<Iv>` in 0.001 s. Beispiel: `WAIT IN#(12)=ON T=3.000`. Das Gleichheitszeichen ist erforderlich. [PDF-S. 53-57 und 333][p53]

<a id="cmd-pulse"></a>
### PULSE

Gibt einen zeitlich begrenzten Ausgangsimpuls aus. Der Job wartet grundsätzlich nicht auf dessen Ende.

```text
PULSE OT#(<nr>) [T=<zeit>] [<IFEXPRESS-Anhang>]
PULSE { OG#(<nr>) | OGH#(<nr>) } <Byte> [T=<zeit>] [<IFEXPRESS-Anhang>]
PULSE OGU#(<nr>) <DatenD> [T=<zeit>] [<IFEXPRESS-Anhang>]
```

Zeitkonstante: 0.001 bis 65.535 s; `<Iv>` in Millisekunden. Ohne `T=` dauert der Impuls 0.300 s. Beispiel: `PULSE OT#(5) T=1.000`. [PDF-S. 58-61][p58]

<a id="cmd-antout"></a>
### ANTOUT

Verschiebt den Zeitpunkt eines zugeordneten Ausgangssignals relativ zur Bewegung.

```text
ANTOUT AT#(<nr>) { ON | OFF } [{ ANT=<zeit> | ANTDIS=<abstand> }]
ANTOUT AG#(<nr>) <Byte> [{ ANT=<zeit> | ANTDIS=<abstand> }]
```

`AT#`: Antizipationsausgang 1-32; `AG#`: Antizipationsgruppe 1-16. `ANT=` bezeichnet Sekunden, `ANTDIS=` Millimeter. Als Variable jeweils `<Iv>` mit 0.001 s bzw. 0.01 mm. Ohne diese Angabe gilt die Einstellung der Antizipationsdatei. Negative Zeitwerte ziehen die Ausgabe vor. [PDF-S. 62-66][p62]

<a id="ablauf"></a>
## 3. Ablaufsteuerung und Bedienung

<a id="cmd-nop"></a>
### NOP

```text
NOP
```

Leeranweisung; typischer erster Befehl eines Jobs. [PDF-S. 92][p92]

<a id="cmd-end"></a>
### END

```text
END
```

Jobabschluss. Bei einem per `CALL` aufgerufenen Job wird anhand des Aufrufstapels zum aufrufenden Job zurückgekehrt. `JUMP JOB:...` legt keinen solchen Rücksprung an. [PDF-S. 83][p83]

<a id="cmd-jump"></a>
### JUMP

Wechselt zu einem Label desselben Jobs oder zu einem anderen Job.

```text
JUMP *<label> [LBLST=<start>] [LBLDF=<richtung>] [<bedingungsanhang>]
JUMP LABEL:{ <Bv> | IG#(<nr>) | <Sv> } [LBLST=<start>] [LBLDF=<richtung>] [<bedingungsanhang>]
JUMP JOB:<jobname> [UF#(<nr>)] [<bedingungsanhang>]
JUMP { <Bv> | <Iv> | <Dv> | <Sv> | IG#(<nr>) | QUE } [UF#(<nr>)] [<bedingungsanhang>]
JUMP JET#(<tabelle>) ENTRY=<eintrag> [UF#(<nr>)] [<bedingungsanhang>]
```

`<bedingungsanhang>` ist `IF <vergleichsbedingung>` oder der unter `IFEXPRESS` beschriebene Ausdruck. `LBLST=` wählt den Suchbeginn, `LBLDF=` die Suchrichtung. `QUE` benötigt die Queuefunktion, `JET#` die Jobregistrierungstabelle; `UF#` betrifft relative Jobs. Beispiel: `JUMP *ENDE IF B000=1`. [PDF-S. 67-70][p67]

<a id="cmd-call"></a>
### CALL

Ruft einen Job mit Rückkehrmöglichkeit auf.

```text
CALL JOB:<jobname> [(<arg1>, ..., <arg8>)] [UF#(<nr>)] [<bedingungsanhang>]
CALL { <Bv> | <Iv> | <Dv> | <Sv> | IG#(<nr>) | QUE } [UF#(<nr>)] [<bedingungsanhang>]
CALL JET#(<tabelle>) ENTRY=<eintrag> [UF#(<nr>)] [<bedingungsanhang>]
```

Der Argumentzweig wird im Diagramm am expliziten `JOB:`-Aufruf gezeigt. Maximal acht Argumente; das Handbuch zeigt numerische/Zeichenkettenkonstanten sowie globale oder lokale Variablen einschließlich Positionen. Der aufgerufene Job liest sie mit `GETARG` in lokale Variablen. Beispiel: `CALL JOB:PRUEFEN (1, 5, 7)`. [PDF-S. 71-85][p71]

<a id="cmd-ret"></a>
### RET

```text
RET [<rueckgabewert>] [<bedingungsanhang>]
```

Kehrt aus einem aufgerufenen Job zurück. Ein Rückgabewert kann eine numerische oder Zeichenkettenvariable bzw. eine entsprechende Konstante sein; Positionsvariablen sind ausgeschlossen. Der Aufrufer liest den Wert mit `GETS <ziel> $RV`. Beispiele: `RET IF IN#(12)=ON`, `RET LI000`. [PDF-S. 89-91][p89]

<a id="cmd-timer"></a>
### TIMER

```text
TIMER T=<zeit>
```

Zeitverzögerung. Konstante in Sekunden, Bereich 0.001-65.535; alternativ `<Iv>` in Millisekunden. Beispiel: `TIMER T=0.500`. [PDF-S. 86][p86]

<a id="cmd-label"></a>
### *LABEL

```text
*<label>
```

Definiert eine Sprungmarke mit bis zu acht Zeichen, gültig im aktuellen Job. `LABEL` ist hier eine Bezeichnung und kein voranzustellendes Schlüsselwort. Beispiel: `*ENDE`. [PDF-S. 87][p87]

<a id="cmd-comment"></a>
### 'COMMENT

```text
'<kommentar>
```

Kommentarzeile, laut Handbuch maximal 32 Zeichen Kommentartext. Ein gerades Apostroph leitet den Kommentar ein. Beispiel: `'Warte auf Freigabe`. [PDF-S. 88][p88]

<a id="cmd-pause"></a>
### PAUSE

```text
PAUSE [<bedingungsanhang>]
```

Unterbricht die Jobausführung vorübergehend. [PDF-S. 93][p93]

<a id="cmd-cwait"></a>
### CWAIT

```text
CWAIT
```

Synchronisiert nach einer mit `NWAIT` begonnenen Bewegung: Die nachfolgenden Anweisungen warten auf das Bewegungsende. [PDF-S. 94][p94]

<a id="cmd-msg"></a>
### MSG

```text
MSG <Text>
```

Zeigt eine Meldung an. Für eine direkt eingegebene Meldung nennt das Handbuch 32 Zeichen. Beispiel: `MSG "Bereit"`. [PDF-S. 95][p95]

<a id="cmd-input"></a>
### INPUT

```text
INPUT { <globale-B-Variable> | <globale-I-Variable> | <globale-D-Variable> | <globale-R-Variable> }
```

Öffnet die Werteingabe für die gewählte Variable. Die jeweiligen Arrayformen sind aufgeführt, lokale Variablen in diesem Diagramm nicht. Beispiel: `INPUT I000`. [PDF-S. 96-97][p96]

<a id="cmd-advinit"></a>
### ADVINIT

```text
ADVINIT
```

Steuert den internen Zeitpunkt der Variablendatenänderung bei mehreren Systemen der unabhängigen Steuerungsfunktion. Sprachstufe EXPANDED. [PDF-S. 98][p98]

<a id="cmd-advstop"></a>
### ADVSTOP

```text
ADVSTOP
```

Steuert den internen Variablenzugriff bei mehreren Systemen der unabhängigen Steuerungsfunktion. Sprachstufe EXPANDED. [PDF-S. 99][p99]

<a id="cmd-print"></a>
### PRINT

```text
PRINT ["<formattext>"] [<numerische-oder-Zeichenkettenvariable>]
```

Schreibt in die Terminalanzeige. Optionaler Variablenoperand: `<Bv>`, `<Iv>`, `<Dv>`, `<Rv>` oder `<Sv>`. Formatangaben: `%x`, `%o`, `%d`, `%s`, `%f`, `%e`; `\n` erzeugt einen Zeilenwechsel. Beispiel: `PRINT "Anzahl=%d\n" I000`. [PDF-S. 100-103][p100]

<a id="cmd-cls"></a>
### CLS

```text
CLS
```

Löscht die Terminalanzeige. [PDF-S. 104][p104]

<a id="cmd-abort"></a>
### ABORT

```text
ABORT [<bedingungsanhang>]
```

Bricht den Wiedergabebetrieb ab. Laut Handbuch muss anschließend der Job neu ausgewählt werden, bevor erneut gestartet werden kann. [PDF-S. 105][p105]

<a id="cmd-setualm"></a>
### SETUALM

```text
SETUALM <alarmnummer> [<Text>] <Byte> [SMODE=<Byte>]
```

Erzeugt einen Anwenderalarm. `<alarmnummer>`: Konstante 8000-8999 oder `<Iv>`; das folgende `<Byte>` ist der Subcode. `SMODE=0`: alle Tasks stoppen; `1`: kein Jobstopp; `2`: betroffenen Task stoppen. Beispiel: `SETUALM 8000 "Freigabe fehlt" 0`. [PDF-S. 106-107][p106]

<a id="cmd-dialog"></a>
### DIALOG

```text
DIALOG <globale-B-Variable> <DIALSB-1> [<DIALSB-2>] [<DIALSB-3>] [<DIALSB-4>] [<DIALSB-5>]
```

Öffnet einen Dialog und wartet auf die Auswahl. Ziel ist `B...` oder `B[...]`. Der Rückgabewert bezeichnet den gewählten Button (1-5). Die Struktur der ein bis fünf `DIALSB`-Anhänge ist in Abschnitt 11 erklärt. [PDF-S. 108-111][p108]

<a id="cmd-settm"></a>
### SETTM

```text
SETTM TM<nr> { TSTART | TSTOP | TRESET | <DatenD> | TM<andere-nr> }
```

Startet, stoppt oder löscht eine Zeitmessung. Bei Übergabe eines Wertes oder einer anderen Timervariablen wird dieser Messwert gesetzt und die Messung gestartet. Timer laut Handbuch: `TM000` bis `TM059`. Beispiel: `SETTM TM000 TSTART`. [PDF-S. 124-125][p124]

<a id="bloecke"></a>
## 4. Strukturierte Sprache

Die folgenden Blockbeispiele verwenden für IF und WHILE die **externe JBI-Schreibweise**. `...` steht für den jeweiligen Blockinhalt. Die Handbuchbezeichnungen `IFTHEN`, `ELSEIF` und `WHILE` sind als Alias ausdrücklich mit aufgeführt.

<a id="cmd-ifthen"></a>
<a id="cmd-ifthenexp"></a>
### IFTHEN / IFTHENEXP

```text
IFTHENEXP <bedingung>
    ...
ENDIF
```

Führt den Block bei wahrer Bedingung aus. Beispielbedingung: `IN#(1)=ON ANDEXP B000=0`. Verknüpfungen, Klammergruppen und erzwungene Bedingungen `ON`/`OFF` sind dokumentiert. Zur maximalen Anzahl der Teilbedingungen enthält das Handbuch unterschiedliche Angaben: sechs in Kapitel 2, 15 auf PDF-Seite 38. [PDF-S. 37-38, 43 und 119][p119]

<a id="cmd-elseif"></a>
<a id="cmd-elseifexp"></a>
### ELSEIF / ELSEIFEXP

```text
IFTHENEXP <bedingung1>
    ...
ELSEIFEXP <bedingung2>
    ...
ENDIF
```

Zusätzlicher Prüfzweig, wenn die vorherigen IF-/ELSEIF-Bedingungen nicht erfüllt sind. Mehrere ELSEIF-Zweige sind möglich, jeweils vor einem eventuellen `ELSE`. [PDF-S. 43 und 120-121][p120]

<a id="cmd-else"></a>
### ELSE

```text
ELSE
```

Optionaler letzter Zweig innerhalb von `IFTHENEXP ... ENDIF`; höchstens einmal. Wird ausgeführt, wenn kein vorheriger Zweig zutrifft. [PDF-S. 43 und 122-123][p122]

<a id="cmd-endif"></a>
### ENDIF

```text
ENDIF
```

Schließt den IF-Block. [PDF-S. 33 und 43][p33]

<a id="cmd-while"></a>
<a id="cmd-whileexp"></a>
### WHILE / WHILEEXP

```text
WHILEEXP <bedingung>
    ...
ENDWHILE
```

Wiederholt den Block, solange die am Blockanfang geprüfte Bedingung wahr ist. Extern werden Teilbedingungen mit `ANDEXP` und `OREXP` verknüpft. [PDF-S. 44 und 117][p117]

<a id="cmd-endwhile"></a>
### ENDWHILE

```text
ENDWHILE
```

Schließt die WHILE-Schleife. [PDF-S. 33 und 44][p44]

<a id="cmd-for"></a>
### FOR

```text
FOR <I-oder-LI-Zaehler>=<start> TO <ende> [STEP <schritt>]
    ...
NEXT <derselbe-I-oder-LI-Zaehler>
```

Zählschleife mit `I`- oder `LI`-Variable. Ohne `STEP` beträgt die Schrittweite 1. Beispiel: `FOR I000=1 TO 10 STEP 1`, abgeschlossen durch `NEXT I000`. Der korrekte Abschluss ist **NEXT mit dem zugehörigen Zähler**; die abweichende Zeile auf PDF-Seite 118 ist ein Widerspruch der Quelle. [PDF-S. 33-34, 41-44 und 118][p118]

<a id="cmd-next"></a>
### NEXT

```text
NEXT <I-oder-LI-Zaehler>
```

Schließt die FOR-Schleife und leitet deren nächsten Durchlauf ein. Der Zähler entspricht dem FOR-Öffner. Die verschachtelten Beispiele zeigen `NEXT I001` und `NEXT I000`. [PDF-S. 34 und 41-42][p41]

<a id="cmd-switch"></a>
### SWITCH

```text
SWITCH <I-oder-LI-Variable> CASE <wert1>
    ...
CASE <wert2>
    ...
DEFAULT
    ...
ENDSWITCH
```

Mehrfachauswahl anhand einer `I`- oder `LI`-Variablen. Das Handbuch stellt den ersten `CASE` in derselben Zeile wie `SWITCH` dar; der Bildschirm auf PDF-Seite 32 zeigt `SWITCH I000 CASE 1`. Weitere CASE-Zweige und `DEFAULT` sind optional; mindestens die erste Fallangabe ist erforderlich. [PDF-S. 32 und 112-116][p112]

<a id="cmd-case"></a>
### CASE

```text
CASE <fallwert>
```

Zusätzlicher Fall innerhalb eines SWITCH-Blocks. Weitere Fälle stehen vor `DEFAULT`. [PDF-S. 113-114][p113]

<a id="cmd-default"></a>
### DEFAULT

```text
DEFAULT
```

Optionaler Standardzweig eines SWITCH-Blocks, wenn kein CASE passt. Höchstens einmal und nach den CASE-Zweigen. [PDF-S. 115-116][p115]

<a id="cmd-endswitch"></a>
### ENDSWITCH

```text
ENDSWITCH
```

Schließt den SWITCH-Block. [PDF-S. 33 und 112-116][p112]

<a id="berechnung"></a>
## 5. Zuweisungen und Berechnungen

<a id="cmd-clear"></a>
### CLEAR

```text
CLEAR <Nv> { <anzahl-als-Bytekonstante> | ALL }
CLEAR { STACK | QUE | MPF | <numerische-Systemvariable> | $ERRNO }
```

Löscht einen Variablenbereich ab der angegebenen Startvariable oder den gewählten internen Speicher. `ALL` betrifft den Bereich ab der Startnummer. Systemvariablenzweige: `$B`, `$I`, `$D`, `$R` einschließlich ihrer Arrayformen. `QUE`, `MPF` und `$ERRNO` sind an die entsprechenden Optionen gebunden. Beispiele: `CLEAR B003 10`, `CLEAR STACK`. [PDF-S. 126-129][p126]

<a id="cmd-inc"></a>
### INC

```text
INC <Ganzv>
```

Erhöht eine Byte-, I- oder D-Variable um 1. Beispiel: `INC I000`. [PDF-S. 130-131][p130]

<a id="cmd-dec"></a>
### DEC

```text
DEC <Ganzv>
```

Verringert eine Byte-, I- oder D-Variable um 1. Beispiel: `DEC I000`. [PDF-S. 132-133][p132]

<a id="cmd-set"></a>
### SET

```text
SET <Nv> { <numerische-Variable-oder-Konstante> | <arithmetischer-ausdruck> }
SET <Sv> <Text>
SET <Pv-ziel> <Pv-quelle>
SET <BPv-ziel> <BPv-quelle>
SET <EXv-ziel> <EXv-quelle>
SET { OG#(<nr>) | OGU#(<nr>) } <arithmetischer-ausdruck>
SET { OT#(<nr>) | FL<nr> } LOGICEXP(<bedingung>)
```

Numerische Konstanten müssen zum Zieltyp passen; numerische Variablen dürfen aus den im Handbuch genannten B-/I-/D-/R-Familien stammen. Positionskopien bleiben innerhalb derselben Positionsfamilie. Arithmetische Ausdrücke verwenden unter anderem `+`, `-`, `*`, `/` und runde Klammern. Beispiele: `SET P010 P001`, `SET D000 (D001+D002)*2`. Die `LOGICEXP`-Form ist hier in der Darstellung des Handbuchs angegeben. [PDF-S. 19-22 und 134-142][p134]

<a id="cmd-add"></a>
### ADD

```text
ADD <Nv-ziel> <numerische-Variable-oder-passende-Konstante>
ADD <Pv-ziel> <Pv-quelle>
ADD <BPv-ziel> <BPv-quelle>
ADD <EXv-ziel> <EXv-quelle>
```

Berechnet `Ziel = Ziel + Quelle`. Positionsaddition ist keine allgemeine Verkettung räumlicher Transformationen; dafür existiert `MULMAT`. [PDF-S. 143-149][p143]

<a id="cmd-sub"></a>
### SUB

```text
SUB <Nv-ziel> <numerische-Variable-oder-passende-Konstante>
SUB <Pv-ziel> <Pv-quelle>
SUB <BPv-ziel> <BPv-quelle>
SUB <EXv-ziel> <EXv-quelle>
```

Berechnet `Ziel = Ziel - Quelle`. [PDF-S. 150-156][p150]

<a id="cmd-mul"></a>
### MUL

```text
MUL <Nv-ziel> <numerische-Variable-oder-passende-Konstante>
MUL { <Pv> | <BPv> | <EXv> } [(<element>)] <DatenD>
```

Multipliziert das Ziel mit dem zweiten Operanden. Bei Positionen kann ein Element ausgewählt werden; ohne Elementangabe werden alle Elemente multipliziert. Beispiel: `MUL P000 (3) 2`. [PDF-S. 157-163][p157]

<a id="cmd-div"></a>
### DIV

```text
DIV <Nv-ziel> <numerische-Variable-oder-passende-Konstante>
DIV { <Pv> | <BPv> | <EXv> } [(<element>)] <DatenD>
```

Dividiert das Ziel durch den zweiten Operanden. Der Positionszweig entspricht dem Elementaufbau von `MUL`. [PDF-S. 164-170][p164]

<a id="cmd-and"></a>
### AND

```text
AND <Bv-ziel> <Byte>
```

Bitweises UND; Ergebnis ersetzt das Ziel. Nicht mit `AND` als Ausdrucksverknüpfung verwechseln. [PDF-S. 174-175][p174]

<a id="cmd-or"></a>
### OR

```text
OR <Bv-ziel> <Byte>
```

Bitweises ODER; Ergebnis ersetzt das Ziel. [PDF-S. 176-177][p176]

<a id="cmd-not"></a>
### NOT

```text
NOT <Bv-ziel> <Byte>
```

Bitweise Negation des **zweiten** Operanden, Ergebnis im ersten. `NOT` besitzt hier zwei Operanden. [PDF-S. 178-179][p178]

<a id="cmd-xor"></a>
### XOR

```text
XOR <Bv-ziel> <Byte>
```

Bitweises exklusives ODER; Ergebnis ersetzt das Ziel. [PDF-S. 180-181][p180]

<a id="cmd-sqrt"></a>
### SQRT

```text
SQRT <Rv-ziel> { <Rv-quelle> | <realkonstante> }
```

Quadratwurzel des zweiten Operanden. [PDF-S. 198-199][p198]

<a id="cmd-sin"></a>
### SIN

```text
SIN <Rv-ziel> { <Rv-winkel> | <winkelkonstante> }
```

Sinus; der Winkel wird in Grad angegeben. [PDF-S. 200-201][p200]

<a id="cmd-cos"></a>
### COS

```text
COS <Rv-ziel> { <Rv-winkel> | <winkelkonstante> }
```

Kosinus; der Winkel wird in Grad angegeben. [PDF-S. 202-203][p202]

<a id="cmd-atan"></a>
### ATAN

```text
ATAN <Rv-ziel> { <Rv-quelle> | <realkonstante> }
```

Arkustangens; das Ergebnis ist ein Winkel in Grad. [PDF-S. 204-205][p204]

<a id="positionen"></a>
## 6. Positionen, Koordinaten und Systemdaten

<a id="cmd-cnvrt"></a>
### CNVRT

```text
CNVRT <PXv-ziel> <PXv-quelle> { BF | RF | TF | UF#(<nr>) | MTF } [TL#(<nr>)]
```

Wandelt eine Pulsposition in eine kartesische Position im gewählten Koordinatensystem um. `BF`: Basis; `RF`: Roboter; `TF`: Werkzeug; `UF#`: Benutzerkoordinaten; `MTF`: Master-Werkzeugkoordinaten der entsprechenden Option. [PDF-S. 171-173][p171]

<a id="cmd-mframe"></a>
### MFRAME

```text
MFRAME { UF#(<ziel-nr>) | <Pv-ziel> } <PXv-ORG> <PXv-XX> <PXv-XY>
MFRAME { UF#(<ziel-nr>) | <Pv-ziel> } <Pv-pose> [<BPv>] { BF | UUF#(<bezugs-nr>) }
```

Erzeugt ein Benutzerkoordinatensystem aus drei Definitionspunkten oder einer direkt angegebenen Pose. `UUF#` bezeichnet im zweiten Zweig das Bezugssystem und ist nicht durch `UF#` zu ersetzen. [PDF-S. 182-185][p182]

<a id="cmd-sete"></a>
### SETE

```text
SETE { <Pv> | <BPv> | <EXv> } (<element>) <DatenD>
SETE <Pv> TL#(<werkzeug-nr>)
```

Schreibt ein Positionselement oder die Werkzeugnummer einer Roboterposition. Werkzeugzuweisung ist nicht für BP-/EX-Positionen angegeben. `<element>`: 1-255 bzw. eine B-/LB-Variable, soweit das Element für die Positionsart existiert. [PDF-S. 186-188][p186]

<a id="cmd-gete"></a>
### GETE

```text
GETE <Dv-ziel> { <Pv> | <BPv> | <EXv> } (<element>)
```

Liest ein Positionselement. Bei XYZ-Roboterpositionen: 1=X, 2=Y, 3=Z, 4=Rx, 5=Ry, 6=Rz, 7=Re; bei Pulspositionen sind es Achsdaten. Der D-Wert ist eine ganzzahlige Repräsentation; Einheiten und Skalierung dürfen nicht allein aus dem Variablennamen abgeleitet werden. [PDF-S. 163 und 189-190][p189]

<a id="cmd-gets"></a>
### GETS

```text
GETS <Bv> { <$B-systemvariable> | $RV }
GETS <Iv> { <$I-systemvariable> | $RV }
GETS <Dv> { <$D-systemvariable> | $ERRNO | $RV }
GETS <Rv> { <$R-systemvariable> | $RV }
GETS <PXv> <$PX-systemvariable>
GETS <Sv> $RV
```

Liest typgerechte Systemdaten. Beispiele: `GETS B000 $B002`, `GETS PX000 $PX000`, `GETS I000 $RV`. Systemvariablen sind keine frei austauschbaren Adressen; ihre Bedeutung ist in den Tabellen dieses Abschnitts definiert. [PDF-S. 191-197][p191]

<a id="cmd-mulmat"></a>
### MULMAT

```text
MULMAT <Pv-ziel> <Pv-links> <Pv-rechts>
```

Multipliziert die durch zwei Positionen dargestellten Matrizen und speichert das Ergebnis im ersten Operanden. [PDF-S. 206-207][p206]

<a id="cmd-invmat"></a>
### INVMAT

```text
INVMAT <Pv-ziel> <Pv-quelle>
```

Invertiert die durch die Quellposition dargestellte Matrix. [PDF-S. 208][p208]

<a id="cmd-getpos"></a>
### GETPOS

```text
GETPOS <PXv-ziel> STEP#(<schritt-nr>)
```

Liest die Positionsdaten eines Jobschritts in eine erweiterte Positionsvariable. [PDF-S. 209][p209]

<a id="zeichenketten"></a>
## 7. Zeichenketten

<a id="cmd-val"></a>
### VAL

```text
VAL <Nv-ziel> <Text> [RADIX=<basis>]
```

Wandelt eine numerische Zeichenkette in einen Zahlenwert um. Beispiel: `VAL B000 "111" RADIX=2` ergibt 7. [PDF-S. 210-212][p210]

<a id="cmd-val2str"></a>
### VAL2STR

```text
VAL2STR <Sv-ziel> <Nv-quelle>
```

Wandelt den Inhalt einer numerischen Variable in eine Zeichenkette um. [PDF-S. 213-214][p213]

<a id="cmd-asc"></a>
### ASC

```text
ASC <Bv-ziel> <Text>
```

Liest den ASCII-Code des ersten Zeichens. [PDF-S. 215-216][p215]

<a id="cmd-chr-dollar"></a>
### CHR$

```text
CHR$ <Sv-ziel> <Byte>
```

Erzeugt das ASCII-Zeichen zum angegebenen Code. Beispiel: `CHR$ S000 65` ergibt `A`. [PDF-S. 217-218][p217]

<a id="cmd-mid-dollar"></a>
### MID$

```text
MID$ <Sv-ziel> <Text> <start> [<laenge>]
```

Extrahiert einen Teilstring. Start und optionale Länge sind Bytekonstanten oder `<Ganzv>`; die Zählung beginnt im Handbuchbeispiel bei 1. Beispiel: `MID$ S000 "123ABC456" 4 3` ergibt `ABC`. Das Verhalten ohne Länge wird in der Erläuterung nicht näher spezifiziert, der Diagrammzweig erlaubt deren Auslassung. [PDF-S. 219-221][p219]

<a id="cmd-len"></a>
### LEN

```text
LEN <Ganzv-ziel> <Text>
```

Ermittelt die Länge der ASCII-Zeichenkette in Bytes. [PDF-S. 222-223][p222]

<a id="cmd-cat-dollar"></a>
### CAT$

```text
CAT$ <Sv-ziel> <Text-links> <Text-rechts>
```

Verkettet zwei Zeichenketten. [PDF-S. 224-225][p224]

<a id="cmd-strstr"></a>
### STRSTR

```text
STRSTR <Bv-ergebnis> <Sv-durchsuchter-text> <Text-suchmuster> [<Bv-startposition>]
```

Sucht das erste Vorkommen des Suchmusters im Inhalt der zweiten Variable. Beispiel: `STRSTR B000 S000 "DEF"` liefert bei `S000="ABCDEFGHI"` den Wert 4. Die Operandenzuordnung folgt der Tabelle und dem Beispiel; der einleitende englische Funktionssatz vertauscht die Rollen. [PDF-S. 226-227][p226]

<a id="daten"></a>
## 8. Argumente, Namen, Dateien, Register und Parameter

<a id="cmd-getarg"></a>
### GETARG

```text
GETARG <lokale-zielvariable> IARG#(<argument-nr>)
```

Empfängt ein CALL- oder Makroargument. Ziele: `LB`, `LI`, `LD`, `LR`, `LS`, `LP`, `LBP`, `LEX` einschließlich Arrayformen. Der Zieltyp muss zum Argument passen. Beispiel: `GETARG LI000 IARG#(1)`. Sprachstufe EXPANDED. [PDF-S. 228-229][p228]

<a id="cmd-getname"></a>
### GETNAME

```text
GETNAME <Sv-ziel> { <globale-B-I-D-R-P-BP-EX-Variable> | IN#(<nr>) | OT#(<nr>) }
```

Liest den hinterlegten Namen einer globalen Variable oder eines I/O-Signals. Die jeweiligen globalen Arrayformen sind eingeschlossen; lokale Variablen und S-Variablen sind als Quelle nicht aufgeführt. [PDF-S. 230-231][p230]

<a id="cmd-setfile"></a>
### SETFILE

```text
SETFILE { WEV#(<datei-nr>) | PDF#(<datei-nr>) } (<element>) <DatenD>
```

Schreibt ein Element einer Bedingungsdatei: `WEV#` für Pendelbedingungen, `PDF#` für Lackierdaten. Dies ist kein allgemeiner Dateischreibbefehl. Beispiel: `SETFILE WEV#(1) (5) 3500`. [PDF-S. 232-234][p232]

<a id="cmd-getfile"></a>
### GETFILE

```text
GETFILE <Dv-ziel> { WEV#(<datei-nr>) | PDF#(<datei-nr>) } (<element>)
```

Liest ein Element der entsprechenden Bedingungsdatei. Elementnummer: Konstante bzw. B-/LB-Variable; Bedeutung und Skalierung richten sich nach der Datei. [PDF-S. 235-236][p235]

<a id="cmd-setreg"></a>
### SETREG

```text
SETREG MREG#(<nr>) [{ LOW | HIGH }] { <Iv> | <I-konstante> }
```

Schreibt ein Register oder dessen untere/obere acht Bits. Das Handbuch nennt hier Register 0-599. [PDF-S. 237-238][p237]

<a id="cmd-getreg"></a>
### GETREG

```text
GETREG <Iv-ziel> MREG#(<nr>) [{ LOW | HIGH }]
```

Liest ein Register oder dessen untere/obere acht Bits. Das Handbuch nennt hier Register 0-999; dieser abweichende Bereich gegenüber `SETREG` wird bewusst nicht vereinheitlicht. [PDF-S. 239][p239]

<a id="cmd-getprm"></a>
### GETPRM

```text
GETPRM <Dv-ziel> KIND=<art> PRMNO=<parameter-nr> [{ MAX | MIN | GRPNO=<gruppe> }]
```

Liest einen Controllerparameter. Nur in Makrojobs mit freigeschalteter Makrofunktion. `KIND`: 4=S1CxG, 5=S2C, 6=S3C, 7=S4C. Bei `KIND=4` ist einer der Gruppen-/Extremwertzusätze erforderlich. Beispiel: `GETPRM D000 KIND=4 PRMNO=800 GRPNO=1`. [PDF-S. 240-241][p240]

<a id="cmd-setprm"></a>
### SETPRM

```text
SETPRM KIND=<art> PRMNO=<parameter-nr> [GRPNO=<gruppe>] <Dv-quelle>
```

Schreibt einen Controllerparameter aus einer D-Variable. Nur in Makrojobs mit Makrofunktion. Diese Revision dokumentiert `KIND=5` (S2C, Parameter 3-194) und `KIND=6` (S3C, Parameter 64-1087). `GRPNO=` ist im Diagramm vorhanden, wird aber im Text als für zukünftige Verwendung reserviert bezeichnet. [PDF-S. 242-243][p242]

<a id="bewegung"></a>
## 9. Bewegungsbefehle

### 9.1 Zielpositionen und gemeinsame Platzhalter

Die Bewegungsdiagramme enthalten gespeicherte Teachpositionen sowie Positionsvariablen. Ein im Bediengerät unsichtbarer Teachpositionsbezug ist im externen Job Bestandteil der Positionseinträge. Die nachstehenden Formen mit Variablen zeigen die direkt lesbaren Operanden.

```text
<Roboterziel> = <Pv> [<BPv>] [<EXv>]
              oder <Roboter-Teachposition> <zugehoerige-Basis-/Stations-Teachpositionen> [T<punktvariable>]
<Stationsziel> = <EXv>
               oder <Stations-Teachposition> [T<punktvariable>]
```

Basis-/Stationsdaten gehören nur zu tatsächlich vorhandenen Kontrollgruppen. Welche Teachpositionen erforderlich sind, ergibt sich aus der Jobgruppe; die Platzhalter sind keine wörtlichen INFORM-Tokens. `T<punktvariable>` gehört zur optionalen Punktvariablenfunktion. Für koordinierte Jobs gelten zusätzlich die Master-Anhänge. [PDF-S. 244-255][p244]

<a id="cmd-movj"></a>
### MOVJ

```text
MOVJ <Roboterziel> [CHK] [VJ=<geschwindigkeit>] [{ PL=<stufe> | SPDL=0 }]
     [MT=<umdrehungen>] [MTE=<umdrehungen>] [{ NWAIT | <ENWAIT-Anhang> }]
     [{ <UNTIL-Anhang> | <NSRCH-Anhang> }] [ACC=<prozent>] [DEC=<prozent>]
     [<TRAP-Anhang>] [<Master-Bewegungsanhang>]

MOVJ <Stationsziel> [CHK] [VJ=<geschwindigkeit>] [<gruppenabhaengige-tags>]
```

Achsinterpolierte Bewegung. `CHK` gehört zu den Positionsvariablenzweigen, nicht zu den Teachpositionszweigen. Die Stationsvariante darf nur die für ihre Jobgruppe freigegebenen Tags verwenden. Beispiel: `MOVJ P001 VJ=20.00 PL=0`. [PDF-S. 244-256][p244]

<a id="cmd-movl"></a>
### MOVL

```text
MOVL <Roboterziel> [{ V=<geschwindigkeit> | VR=<winkelgeschwindigkeit> | VE=<achsprozent> | VMAX=<prozent> }]
     [{ PL=<stufe> | CR=<radius> | SPDL=0 | PD=<abstand> }]
     [MTE=<umdrehungen>] [{ NWAIT | <ENWAIT-Anhang> }]
     [{ <UNTIL-Anhang> | <SRCH-Anhang> | <ASRCH-Anhang> | <HPSRCH-Anhang> | <NSRCH-Anhang> }]
     [ACC=<prozent>] [DEC=<prozent>] [<TRAP-Anhang>] [<Master-Bewegungsanhang>]
```

Lineare Bewegung. Beispiel: `MOVL P010 V=100.0 PL=0`. Suchanhänge benötigen ihre jeweilige Option und deren zusätzliche Syntaxdokumentation. [PDF-S. 257-267][p257]

<a id="cmd-movc"></a>
### MOVC

```text
MOVC <Roboterziel> [{ V=<geschwindigkeit> | VR=<winkelgeschwindigkeit> | VE=<achsprozent> }]
     [{ PL=<stufe> | SPDL=0 }] [MTE=<umdrehungen>] [{ NWAIT | <ENWAIT-Anhang> }]
     [ACC=<prozent>] [DEC=<prozent>] [COORD=<modus>] [FPT]
     [<TRAP-Anhang>] [<Master-Bewegungsanhang>]
```

Kreisinterpolation; der Kreisbogen entsteht im Zusammenhang mit den zugehörigen Bewegungspunkten. `COORD=` beeinflusst die Orientierungsführung, `FPT` kennzeichnet einen Bogenendpunkt. Die Tagreihenfolge oben folgt dem Diagramm; das Beispiel auf PDF-Seite 276 zeigt `FPT` an einer abweichenden Position. [PDF-S. 268-277][p268]

<a id="cmd-movs"></a>
### MOVS

```text
MOVS <Roboterziel> [{ V=<geschwindigkeit> | VR=<winkelgeschwindigkeit> | VE=<achsprozent> }]
     [{ PL=<stufe> | SPDL=0 }] [{ NWAIT | <ENWAIT-Anhang> }]
     [ACC=<prozent>] [DEC=<prozent>] [<TRAP-Anhang>] [<Master-Bewegungsanhang>]
```

Splineinterpolation über die zugehörige Punktfolge. [PDF-S. 278-286][p278]

<a id="cmd-imov"></a>
### IMOV

```text
IMOV <Pv-inkrement> [<BPv>] [<EXv>]
     [{ V=<geschwindigkeit> | VR=<winkelgeschwindigkeit> | VE=<achsprozent> }]
     [PL=<stufe>] [NWAIT] { BF | RF | TF | UF#(<nr>) | MTF }
     [{ <UNTIL-Anhang> | <SRCH-Anhang> | <NSRCH-Anhang> }]
     [ACC=<prozent>] [DEC=<prozent>] [<TRAP-Anhang>] [<Master-IMOV-Anhang>]

IMOV <EXv-inkrement> [VJ=<geschwindigkeit>]
     [ACC=<prozent>] [DEC=<prozent>] [<TRAP-Anhang>] [<Master-IMOV-Anhang>]
```

Inkrementelle Bewegung ausgehend von der aktuellen Position; Roboterzweig mit linearer Interpolation. Das Koordinatensystem ist im Roboterzweig erforderlich. Der reine Stationszweig umgeht diesen Teil des Diagramms; Master-Anhänge bleiben auf koordinierte Jobs beschränkt. Beispiel: `IMOV P020 V=50.0 RF`. [PDF-S. 287-293][p287]

<a id="cmd-speed"></a>
### SPEED

```text
SPEED [VJ=<achsprozent>] [V=<geschwindigkeit>] [VR=<winkelgeschwindigkeit>] [VE=<achsprozent>]
```

Legt die Vorgabegeschwindigkeiten für nachfolgende Bewegungsbefehle ohne eigene Geschwindigkeitsangabe fest. Tags müssen zur Jobgruppe passen. Beispiel: `SPEED VJ=25.00 V=100.0 VR=30.0`. [PDF-S. 294-296][p294]

<a id="cmd-refp"></a>
### REFP

```text
REFP <referenz-nr> [RB<roboternr>] <Roboterziel-ohne-T-tag>
REFP <referenz-nr> [ST<stationsnr>] <Stationsziel-ohne-T-tag>
```

Speichert einen Hilfs-/Referenzpunkt, beispielsweise für die Pendelrichtung; Referenznummer 1-8. `RBn` bzw. `STn` ist nur in den entsprechenden koordinierten Jobgruppen vorgesehen. Bei Teachpositionen ist der Positionsbezug in der Anzeige verborgen; daher zeigt das Handbuch auch `REFP 1`. [PDF-S. 297-303][p297]

### 9.2 Wichtige Bewegungstags

| Tag | Bedeutung / Syntaxhinweis |
| --- | --- |
| `VJ=<wert>` | Achsgeschwindigkeit in Prozent; typischer Handbuchbereich 0.01-100.00 %. Ganzzahlvariable: 0.01 %. |
| `V=<wert>` | Bahngeschwindigkeit; angezeigte Einheit hängt von den Controller-/Bedienbedingungen ab. Ganzzahlvariable laut Tabellen in 0.1 mm/s. |
| `VR=<wert>` | Orientierungsgeschwindigkeit; Ganzzahlvariable in 0.1 Grad/s. |
| `VE=<wert>` | Geschwindigkeit externer Achsen in Prozent; Ganzzahlvariable in 0.01 %. |
| `VMAX=<wert>` | MOVL-Geschwindigkeit bezogen auf die maximalen Achsgeschwindigkeiten. |
| `PL=<wert>` | Positionier-/Annäherungsstufe 0-8. |
| `SPDL=0` | Optionaler Servofloat-Zweig. |
| `CR=<wert>` | MOVL-Eckenradius. |
| `PD=<wert>` | MOVL-Positionierabstand. |
| `MT=<wert>`, `MTE=<wert>` | Umdrehungsangaben für endlose T-/Stationsachsen, entsprechende Option erforderlich. |
| `NWAIT` | Nachfolgende Nichtbewegungsanweisungen schon während der Bewegung ausführen. |
| `ACC=<wert>`, `DEC=<wert>` | Beschleunigungs-/Verzögerungsanpassung; in diesen Tabellen 20-100 %. |
| `CHK` | MOVJ-Prüfung des Positionsvariablenziels; Ergebnis in `$B050`. |
| `COORD=<wert>` | MOVC-Orientierungsführung; beschrieben sind 0 und 1. |
| `FPT` | MOVC-Bogenendpunktkennzeichnung. |

Tags sind keine frei kombinierbaren eigenständigen Befehle. Maßgeblich bleiben das jeweilige Diagramm und die Tabellen zur Jobgruppe. [PDF-S. 244-296][p244]

<a id="verschiebungen"></a>
## 10. Verschiebungen

<a id="cmd-sfton"></a>
### SFTON

```text
SFTON [RB<roboternr>] <Pv-versatz> [<BPv>] [<EXv>] { BF | RF | TF | UF#(<nr>) }
SFTON [RB<roboternr>] <BPv-versatz>
SFTON [RB<roboternr>] <EXv-versatz>
```

Aktiviert eine Parallelverschiebung. Das Bezugssystem im ersten Zweig bezieht sich auf den Roboterpositionsversatz. `RBn`, Basis- und Stationszweige sind nur in den im Handbuch zugeordneten Jobgruppen zulässig. Beispiel: `SFTON P010 UF#(1)`. [PDF-S. 304-307][p304]

<a id="cmd-sftof"></a>
### SFTOF

```text
SFTOF [{ RB<roboternr> | ST }]
```

Beendet die Parallelverschiebung. `ST` steht hier ohne Stationsnummer. Gruppenauswahl nur im entsprechenden koordinierten Job. [PDF-S. 308-309][p308]

<a id="cmd-mshift"></a>
### MSHIFT

```text
MSHIFT <PXv-ziel> { BF | RF | TF | UF#(<nr>) | MTF } <PXv-referenz> <PXv-versetzte-position>
```

Berechnet einen Versatz aus Referenz- und Zielposition. Aktiviert den Versatz nicht selbst. Beispiel: `MSHIFT PX010 BF PX000 PX001`. [PDF-S. 310-312][p310]

<a id="anhaenge"></a>
## 11. Angehängte Anweisungen und Ausdrücke

Diese Einträge aus Abschnitt 2.6 sind **keine selbstständigen Jobzeilen**. Sie gehören zu einem passenden Hauptbefehl. Die Bezeichnungen `IFEXPRESS`, `FOREXPRESS` und `RELEXPR` in den Syntaxdiagrammen stimmen nicht durchgehend mit der sichtbaren Ausdrucksdarstellung in den Beispielen überein; beides wird hier unterschieden.

<a id="cmd-if"></a>
### IF

```text
<hauptbefehl> IF <linker-operand><vergleich><rechter-operand>
```

Einzelbedingung für unter anderem `JUMP`, `CALL`, `RET`, `PAUSE`, `ABORT`. Die Operandengruppen und zulässigen Operatoren stehen in Abschnitt 1.4. Beispiel: `CALL JOB:PRUEFEN IF B000=1`. [PDF-S. 313-324][p313]

<a id="cmd-until"></a>
### UNTIL

```text
<bewegungsbefehl> ... UNTIL IN#(<nr>)={ ON | OFF | <Bv> }
```

Prüft den Eingang während der Bewegung und beendet den aktuellen Bewegungsschritt vorzeitig, sobald die Bedingung erfüllt ist. Im vorliegenden Handbuch bei `MOVJ`, `MOVL` und `IMOV` aufgeführt. [PDF-S. 325-326][p325]

Neuere Controller unterstützen außerdem `UNTIL LOGICEXP <bedingung>`, beispielsweise `MOVL P033 V=250.0 PL=0 UNTIL LOGICEXP IGU#(9)>0`. Der gemeinsame Bedingungsprüfer validiert dabei Operanden und logische Verknüpfungen; nachfolgende Bewegungstags werden weiterhin geprüft. Yaskawa dokumentiert logische UNTIL-Ausdrücke für YRC1000 ab YAS4.41.00-00. Die statische Prüfung ermittelt keinen Firmwarestand. Quelle: [MOV UNTIL Instruction](https://knowledge.motoman.com/hc/en-us/articles/20895894514455-MOV-UNTIL-Instruction).

<a id="cmd-enwait"></a>
### ENWAIT

```text
<bewegungsbefehl> ... ENWAIT { T=<zeit> | DIS=<abstand> }
```

Startet nachfolgende Nichtbewegungsanweisungen eine bestimmte Zeit oder Strecke vor Erreichen des Ziels. `T=`: 0.001-65.535 s bzw. `<Iv>` in Millisekunden. `DIS=`: 0.0-6553.5 mm bzw. `<Ganzv>` in 0.1 mm. Option über S2C714. [PDF-S. 327-328][p327]

<a id="cmd-dialsb"></a>
### DIALSB

```text
DIALSB <Bv-text-x> <Bv-text-y> <Sv-text> <Bv-button-x> <Bv-button-y> <Sv-buttontext>
DIALSB <Bv-text-x> <Bv-text-y> <Sv-text>
```

Definiert Text und optional einen Button innerhalb von `DIALOG`. Beim **ersten** DIALSB ist der Buttonteil erforderlich; ab dem zweiten darf der komplette Buttonteil entfallen. Koordinaten und Texte sind Variablen, keine direkt eingesetzten Zahlen-/Textkonstanten. [PDF-S. 329-331][p329]

<a id="cmd-ifexpress"></a>
### IFEXPRESS

Diagrammform:

```text
<hauptbefehl> IFEXPRESS <RELEXPR-Bedingung> [{ AND | OR } <RELEXPR-Bedingung> ...]
```

Darstellung in den Handbuchbeispielen:

```text
JUMP *ZIEL IF(IN#(1)=ON AND IN#(2)=ON)
CALL B000 IF(B000=0 OR B000=1)
```

Mehrteilige Ausführungsbedingung. Die Beispielschreibweise ist die Handbuchdarstellung; Abschnitt 1.7.4 belegt die externe Umwandlung ausdrücklich für die strukturierten Blöcke, nicht pauschal für diesen Anhang. [PDF-S. 332][p332]

<a id="cmd-forexpress"></a>
### FOREXPRESS

Diagrammform:

```text
WAIT FOREXPRESS <RELEXPR-Bedingung> [{ AND | OR } <RELEXPR-Bedingung> ...] [T=<zeit>]
```

Darstellung in den Handbuchbeispielen:

```text
WAIT FOR(IN#(1)=ON AND IN#(2)=ON)
```

Mehrteilige Wartebedingung. Der hier dargestellte `FOR(...)`-Anhang ist vom eigenständigen `FOR ... NEXT`-Block zu unterscheiden. [PDF-S. 53 und 333][p333]

<a id="cmd-logicexp"></a>
### LOGICEXP

```text
SET { OT#(<nr>) | FL<nr> } LOGICEXP(<bedingung1> [{ AND | OR } <bedingung2> ...])
```

Speichert den Wahrheitswert eines logischen Ausdrucks in einem Ausgang oder Flag. Beispiel in der Handbuchdarstellung: `SET FL0000 LOGICEXP(IN#(1)=ON AND IN#(2)=ON)`. [PDF-S. 142 und 334][p334]

<a id="cmd-relexpr"></a>
### RELEXPR

```text
<linker-operand><vergleich><rechter-operand>
```

Bezeichnet den Vergleichsbaustein innerhalb eines logischen Ausdrucks. Der Name steht im Diagramm; in Beispielen wird beispielsweise `B000=1` geschrieben, nicht eine eigenständige `RELEXPR`-Zeile. Die Operandentabelle steht in Abschnitt 1.4. [PDF-S. 335-346][p335]

<a id="cmd-trap"></a>
### TRAP

```text
<bewegungsbefehl> ... TRAP *<label>
```

Fängt die im Handbuch beschriebene Grenzüberschreitung während der Bewegung ab und verzweigt zum Label. Die Einzelheiten zur erfassten Grenzüberschreitung stehen auf PDF-Seite 348. Kein allgemeiner Ausnahmehandler für beliebige Alarme. [PDF-S. 347-348][p347]

<a id="cmd-plus-movj"></a>
<a id="cmd-plus-movl"></a>
<a id="cmd-plus-movc"></a>
<a id="cmd-plus-movs"></a>
### +MOVJ, +MOVL, +MOVC, +MOVS

Einfügeposition im übergeordneten Bewegungsdiagramm:

```text
<bewegungsbefehl> ... { +MOVJ | +MOVL | +MOVC | +MOVS } <master-bewegungsoperanden>
```

Angehängte Bewegung des Masterroboters bei koordinierter Steuerung. Das Handbuch nennt diese Anhänge und ihre Interpolationsarten, verweist für die **vollständige Operandensyntax** aber auf *Instructions for Independent/Coordinated Control Function*, **HW1484482**. Der Platzhalter ist daher ausdrücklich keine vervollständigte Grammatik. [PDF-S. 255][p255]

<a id="cmd-plus-imov"></a>
### +IMOV

Einfügeposition:

```text
IMOV ... +IMOV <master-inkrementoperanden>
```

Inkrementeller Master-Bewegungsanhang; vollständige Operandensyntax ebenfalls im Optionshandbuch HW1484482. [PDF-S. 293][p293]

<a id="anwendung"></a>
## 12. Allgemeine Anwendungsbefehle

<a id="cmd-wvon"></a>
### WVON

```text
WVON [RB<roboternr>] WEV#(<datei-nr>) [DIR=<richtung>]
WVON [RB<roboternr>] AMP=<amplitude> FREQ=<frequenz> [ANGL=<winkel>] [DIR=<richtung>]
```

Startet eine Pendelbewegung nach Bedingungsdatei oder direkten Parametern. `AMP=`: einseitige Amplitude in mm; `FREQ=`: Hz; `ANGL=`: Grad; `DIR=0/1`: vorwärts/rückwärts. Bei Ganzzahlvariablen sind Amplitude, Frequenz und Winkel jeweils in 0.1 der Einheit skaliert. `RBn` gehört zur koordinierten Ausführung. [PDF-S. 349-353][p349]

<a id="cmd-wvof"></a>
### WVOF

```text
WVOF [RB<roboternr>]
```

Beendet die Pendelbewegung. [PDF-S. 354-355][p354]

<a id="cmd-toolon"></a>
### TOOLON

```text
TOOLON [UNIT<nr>]
```

Startet den anwendungsspezifischen Arbeitsablauf über die vorgesehenen Signale und Quittierungen. `UNIT1`/`UNIT2` werden bei passenden Mehrfachanwendungen verwendet. Der Befehl wählt keine Werkzeugdatei aus. [PDF-S. 356][p356]

<a id="cmd-toolof"></a>
### TOOLOF

```text
TOOLOF [UNIT<nr>]
```

Beendet den anwendungsspezifischen Arbeitsablauf über die vorgesehenen Signale und Quittierungen. [PDF-S. 357][p357]

<a id="optionen"></a>
## 13. Nur erwähnte Optionsbefehle

Diese Einträge sind zur Vollständigkeit aufgenommen. Ihre Erwähnung liefert keine vollständige Syntaxdefinition.

| Name | Beleg und verfügbare Syntaxinformation |
| --- | --- |
| `AOUT` | Auf PDF-Seite 229 wird `AOUT AO#(1) LI000` als Beispiel für eine Analogausgabe verwendet. Weitere Operandentypen, Skalierungen und Optionen werden dort nicht vollständig beschrieben. |
| `HSEN` | Auf PDF-Seite 193 über die Ergebnisvariable `$B014` erwähnt; keine eigenständige Syntaxbeschreibung. |
| `SYSTART` | Auf PDF-Seite 193 über `$B008` erwähnt; keine eigenständige Syntaxbeschreibung. |
| `STCH` | Auf PDF-Seite 193 bei `$PX003` erwähnt; keine eigenständige Syntaxbeschreibung. Die Schreibweise wird hier als Quellenbefund wiedergegeben. |
| `SRCH` | Suchanhang bei `MOVL` und `IMOV`; die Details sind an das Optionshandbuch zur Suchfunktion ausgelagert. |
| `ASRCH` | Optionaler Suchanhang bei `MOVL`; keine vollständige Parametergrammatik in dieser Quelle. |
| `HPSRCH` | Optionaler Suchanhang bei `MOVL`; keine vollständige Parametergrammatik in dieser Quelle. |
| `NSRCH` | Anhang zur Positionserkennung während der Bewegung bei `MOVJ`, `MOVL`, `IMOV`; Details im Optionshandbuch zur Suche während der Bewegung. |

Belege: [PDF-S. 193][p193], [229][p229], [253][p253], [258 und folgende][p258], [292][p292]. Die Master-Anhänge `+MOVJ` bis `+IMOV` sind mit derselben Einschränkung bereits in Abschnitt 11 enthalten.

Die im Projekt zusätzlich bekannten Namen `COMM`, `DELAY`, `SETLOAD` und `SMOOTH` sind **keine eigenständigen Syntaxeinträge dieser Handbuchrevision**. Ihre Syntax lässt sich nicht allein aus der hier beauftragten Quelle ableiten und wird deshalb nicht als Inhalt von 181276-1CD ausgegeben.

<a id="quellenhinweise"></a>
## 14. Widersprüche und Grenzen der Quelle

| Stelle | Behandlung in dieser Referenz |
| --- | --- |
| FOR, PDF-S. 118 | Der Syntaxkasten endet fälschlich mit `ENDSWITCH`. Die Zuordnungstabelle auf PDF-S. 33 und die Blockbeispiele auf PDF-S. 41-42 belegen `NEXT <Zaehler>`. |
| Anzahl der Teilbedingungen | PDF-S. 117/119/120 nennen sechs; PDF-S. 38 nennt 15. Diese Referenz legt daraus keine allgemeingültige Grenze fest. |
| ELSE, PDF-S. 122 | Der Beschreibungstext spricht teilweise von SWITCH. Syntaxkasten und Abschnitt 1.7 belegen die Zugehörigkeit zu IF/ENDIF. |
| SETUALM, PDF-S. 106 | Das Diagramm enthält `SETULAM`; Überschrift und Beispiele belegen `SETUALM`. |
| GETS, PDF-S. 191 | Im Diagramm steht `$EERNO`; die Erläuterung auf PDF-S. 196 und CLEAR verwenden `$ERRNO`. |
| STRSTR, PDF-S. 226 | Der Funktionssatz vertauscht den durchsuchten Text und das Suchmuster. Tabelle und Beispiel auf PDF-S. 227 bestimmen die verwendete Reihenfolge. |
| SETREG / GETREG, PDF-S. 237 / 239 | Unterschiedliche Registergrenzen bleiben als Quellenangaben getrennt. Keine Übertragung auf andere Controllerprofile. |
| MOVC / FPT, PDF-S. 269 / 276 | Das Diagramm und das Beispiel platzieren FPT unterschiedlich. Die Übersicht folgt dem Diagramm und kennzeichnet die Abweichung. |
| Geschwindigkeiten | Einzelne Beispiele verwenden cm/min, Tabellen mm/s. Die Einheit hängt von der Controllerkonfiguration ab; Zahlen nicht ohne Einheitenprüfung übernehmen. |
| Optionale Such- und Masterbefehle | Die Quelle verweist auf separate Optionshandbücher. Fehlende Parameter werden nicht ergänzt oder geraten. |
| Externe Ausdrucksformate | Die belegten `...EXP`-Umwandlungen aus Abschnitt 1.7.4 gelten hier für IF-/ELSEIF-/WHILE-Blöcke. Andere Beispiele bleiben als Handbuchdarstellung gekennzeichnet. |

Für konkrete Jobs sind Controllerprofil, Sprachstufe, Jobgruppen und installierte Optionen maßgeblich. Diese Dokumentation enthält keine Prüfung eines realen Roboters oder einer konkreten Roboterbahn.

<a id="index"></a>
## 15. Alphabetischer Index

| Eintrag | Art | Quelle |
| --- | --- | --- |
| ['COMMENT](#cmd-comment) | Label / Kommentar | [PDF-S. 88][p88] |
| [*LABEL](#cmd-label) | Label / Kommentar | [PDF-S. 87][p87] |
| [+IMOV](#cmd-plus-imov) | Anhang / Ausdruck | [PDF-S. 293][p293] |
| [+MOVC](#cmd-plus-movc) | Anhang / Ausdruck | [PDF-S. 255][p255] |
| [+MOVJ](#cmd-plus-movj) | Anhang / Ausdruck | [PDF-S. 255][p255] |
| [+MOVL](#cmd-plus-movl) | Anhang / Ausdruck | [PDF-S. 255][p255] |
| [+MOVS](#cmd-plus-movs) | Anhang / Ausdruck | [PDF-S. 255][p255] |
| [ABORT](#cmd-abort) | Befehl / Block | [PDF-S. 105][p105] |
| [ADD](#cmd-add) | Befehl / Block | [PDF-S. 143][p143] |
| [ADVINIT](#cmd-advinit) | Befehl / Block | [PDF-S. 98][p98] |
| [ADVSTOP](#cmd-advstop) | Befehl / Block | [PDF-S. 99][p99] |
| [AND](#cmd-and) | Befehl / Block | [PDF-S. 174][p174] |
| [ANTOUT](#cmd-antout) | Befehl / Block | [PDF-S. 62][p62] |
| [AOUT](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 229][p229] |
| [ASC](#cmd-asc) | Befehl / Block | [PDF-S. 215][p215] |
| [ASRCH](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 265][p265] |
| [ATAN](#cmd-atan) | Befehl / Block | [PDF-S. 204][p204] |
| [CALL](#cmd-call) | Befehl / Block | [PDF-S. 71][p71] |
| [CASE](#cmd-case) | Befehl / Block | [PDF-S. 113][p113] |
| [CAT$](#cmd-cat-dollar) | Befehl / Block | [PDF-S. 224][p224] |
| [CHR$](#cmd-chr-dollar) | Befehl / Block | [PDF-S. 217][p217] |
| [CLEAR](#cmd-clear) | Befehl / Block | [PDF-S. 126][p126] |
| [CLS](#cmd-cls) | Befehl / Block | [PDF-S. 104][p104] |
| [CNVRT](#cmd-cnvrt) | Befehl / Block | [PDF-S. 171][p171] |
| [COS](#cmd-cos) | Befehl / Block | [PDF-S. 202][p202] |
| [CWAIT](#cmd-cwait) | Befehl / Block | [PDF-S. 94][p94] |
| [DEC](#cmd-dec) | Befehl / Block | [PDF-S. 132][p132] |
| [DEFAULT](#cmd-default) | Befehl / Block | [PDF-S. 115][p115] |
| [DIALOG](#cmd-dialog) | Befehl / Block | [PDF-S. 108][p108] |
| [DIALSB](#cmd-dialsb) | Anhang / Ausdruck | [PDF-S. 329][p329] |
| [DIN](#cmd-din) | Befehl / Block | [PDF-S. 49][p49] |
| [DIV](#cmd-div) | Befehl / Block | [PDF-S. 164][p164] |
| [DOUT](#cmd-dout) | Befehl / Block | [PDF-S. 45][p45] |
| [ELSE](#cmd-else) | Befehl / Block | [PDF-S. 122][p122] |
| [ELSEIF](#cmd-elseif) | Befehl / Block | [PDF-S. 120][p120] |
| [ELSEIFEXP](#cmd-elseifexp) | Befehl / Block | [PDF-S. 120][p120] |
| [END](#cmd-end) | Befehl / Block | [PDF-S. 83][p83] |
| [ENDIF](#cmd-endif) | Befehl / Block | [PDF-S. 33][p33] |
| [ENDSWITCH](#cmd-endswitch) | Befehl / Block | [PDF-S. 112][p112] |
| [ENDWHILE](#cmd-endwhile) | Befehl / Block | [PDF-S. 44][p44] |
| [ENWAIT](#cmd-enwait) | Anhang / Ausdruck | [PDF-S. 327][p327] |
| [FOR](#cmd-for) | Befehl / Block | [PDF-S. 118][p118] |
| [FOREXPRESS](#cmd-forexpress) | Anhang / Ausdruck | [PDF-S. 333][p333] |
| [GETARG](#cmd-getarg) | Befehl / Block | [PDF-S. 228][p228] |
| [GETE](#cmd-gete) | Befehl / Block | [PDF-S. 189][p189] |
| [GETFILE](#cmd-getfile) | Befehl / Block | [PDF-S. 235][p235] |
| [GETNAME](#cmd-getname) | Befehl / Block | [PDF-S. 230][p230] |
| [GETPOS](#cmd-getpos) | Befehl / Block | [PDF-S. 209][p209] |
| [GETPRM](#cmd-getprm) | Befehl / Block | [PDF-S. 240][p240] |
| [GETREG](#cmd-getreg) | Befehl / Block | [PDF-S. 239][p239] |
| [GETS](#cmd-gets) | Befehl / Block | [PDF-S. 191][p191] |
| [HPSRCH](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 265][p265] |
| [HSEN](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 193][p193] |
| [IF](#cmd-if) | Anhang / Ausdruck | [PDF-S. 313][p313] |
| [IFEXPRESS](#cmd-ifexpress) | Anhang / Ausdruck | [PDF-S. 332][p332] |
| [IFTHEN](#cmd-ifthen) | Befehl / Block | [PDF-S. 119][p119] |
| [IFTHENEXP](#cmd-ifthenexp) | Befehl / Block | [PDF-S. 119][p119] |
| [IMOV](#cmd-imov) | Befehl / Block | [PDF-S. 287][p287] |
| [INC](#cmd-inc) | Befehl / Block | [PDF-S. 130][p130] |
| [INPUT](#cmd-input) | Befehl / Block | [PDF-S. 96][p96] |
| [INVMAT](#cmd-invmat) | Befehl / Block | [PDF-S. 208][p208] |
| [JUMP](#cmd-jump) | Befehl / Block | [PDF-S. 67][p67] |
| [LEN](#cmd-len) | Befehl / Block | [PDF-S. 222][p222] |
| [LOGICEXP](#cmd-logicexp) | Anhang / Ausdruck | [PDF-S. 334][p334] |
| [MFRAME](#cmd-mframe) | Befehl / Block | [PDF-S. 182][p182] |
| [MID$](#cmd-mid-dollar) | Befehl / Block | [PDF-S. 219][p219] |
| [MOVC](#cmd-movc) | Befehl / Block | [PDF-S. 268][p268] |
| [MOVJ](#cmd-movj) | Befehl / Block | [PDF-S. 244][p244] |
| [MOVL](#cmd-movl) | Befehl / Block | [PDF-S. 257][p257] |
| [MOVS](#cmd-movs) | Befehl / Block | [PDF-S. 278][p278] |
| [MSG](#cmd-msg) | Befehl / Block | [PDF-S. 95][p95] |
| [MSHIFT](#cmd-mshift) | Befehl / Block | [PDF-S. 310][p310] |
| [MUL](#cmd-mul) | Befehl / Block | [PDF-S. 157][p157] |
| [MULMAT](#cmd-mulmat) | Befehl / Block | [PDF-S. 206][p206] |
| [NEXT](#cmd-next) | Befehl / Block | [PDF-S. 41][p41] |
| [NOP](#cmd-nop) | Befehl / Block | [PDF-S. 92][p92] |
| [NOT](#cmd-not) | Befehl / Block | [PDF-S. 178][p178] |
| [NSRCH](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 253][p253] |
| [OR](#cmd-or) | Befehl / Block | [PDF-S. 176][p176] |
| [PAUSE](#cmd-pause) | Befehl / Block | [PDF-S. 93][p93] |
| [PRINT](#cmd-print) | Befehl / Block | [PDF-S. 100][p100] |
| [PULSE](#cmd-pulse) | Befehl / Block | [PDF-S. 58][p58] |
| [REFP](#cmd-refp) | Befehl / Block | [PDF-S. 297][p297] |
| [RELEXPR](#cmd-relexpr) | Anhang / Ausdruck | [PDF-S. 335][p335] |
| [RET](#cmd-ret) | Befehl / Block | [PDF-S. 89][p89] |
| [SET](#cmd-set) | Befehl / Block | [PDF-S. 134][p134] |
| [SETE](#cmd-sete) | Befehl / Block | [PDF-S. 186][p186] |
| [SETFILE](#cmd-setfile) | Befehl / Block | [PDF-S. 232][p232] |
| [SETPRM](#cmd-setprm) | Befehl / Block | [PDF-S. 242][p242] |
| [SETREG](#cmd-setreg) | Befehl / Block | [PDF-S. 237][p237] |
| [SETTM](#cmd-settm) | Befehl / Block | [PDF-S. 124][p124] |
| [SETUALM](#cmd-setualm) | Befehl / Block | [PDF-S. 106][p106] |
| [SFTOF](#cmd-sftof) | Befehl / Block | [PDF-S. 308][p308] |
| [SFTON](#cmd-sfton) | Befehl / Block | [PDF-S. 304][p304] |
| [SIN](#cmd-sin) | Befehl / Block | [PDF-S. 200][p200] |
| [SPEED](#cmd-speed) | Befehl / Block | [PDF-S. 294][p294] |
| [SQRT](#cmd-sqrt) | Befehl / Block | [PDF-S. 198][p198] |
| [SRCH](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 265][p265] |
| [STCH](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 193][p193] |
| [STRSTR](#cmd-strstr) | Befehl / Block | [PDF-S. 226][p226] |
| [SUB](#cmd-sub) | Befehl / Block | [PDF-S. 150][p150] |
| [SWITCH](#cmd-switch) | Befehl / Block | [PDF-S. 112][p112] |
| [SYSTART](#optionen) | Nur erwähnt / Optionsverweis | [PDF-S. 193][p193] |
| [TIMER](#cmd-timer) | Befehl / Block | [PDF-S. 86][p86] |
| [TOOLOF](#cmd-toolof) | Befehl / Block | [PDF-S. 357][p357] |
| [TOOLON](#cmd-toolon) | Befehl / Block | [PDF-S. 356][p356] |
| [TRAP](#cmd-trap) | Anhang / Ausdruck | [PDF-S. 347][p347] |
| [UNTIL](#cmd-until) | Anhang / Ausdruck | [PDF-S. 325][p325] |
| [VAL](#cmd-val) | Befehl / Block | [PDF-S. 210][p210] |
| [VAL2STR](#cmd-val2str) | Befehl / Block | [PDF-S. 213][p213] |
| [WAIT](#cmd-wait) | Befehl / Block | [PDF-S. 53][p53] |
| [WHILE](#cmd-while) | Befehl / Block | [PDF-S. 117][p117] |
| [WHILEEXP](#cmd-whileexp) | Befehl / Block | [PDF-S. 117][p117] |
| [WVOF](#cmd-wvof) | Befehl / Block | [PDF-S. 354][p354] |
| [WVON](#cmd-wvon) | Befehl / Block | [PDF-S. 349][p349] |
| [XOR](#cmd-xor) | Befehl / Block | [PDF-S. 180][p180] |

[p15]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=15
[p28]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=28
[p33]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=33
[p41]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=41
[p43]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=43
[p44]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=44
[p45]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=45
[p49]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=49
[p53]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=53
[p58]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=58
[p62]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=62
[p67]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=67
[p71]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=71
[p83]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=83
[p86]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=86
[p87]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=87
[p88]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=88
[p89]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=89
[p92]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=92
[p93]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=93
[p94]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=94
[p95]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=95
[p96]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=96
[p98]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=98
[p99]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=99
[p100]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=100
[p104]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=104
[p105]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=105
[p106]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=106
[p108]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=108
[p112]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=112
[p113]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=113
[p115]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=115
[p117]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=117
[p118]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=118
[p119]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=119
[p120]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=120
[p122]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=122
[p124]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=124
[p126]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=126
[p130]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=130
[p132]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=132
[p134]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=134
[p143]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=143
[p150]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=150
[p157]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=157
[p164]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=164
[p171]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=171
[p174]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=174
[p176]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=176
[p178]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=178
[p180]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=180
[p182]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=182
[p186]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=186
[p189]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=189
[p191]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=191
[p193]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=193
[p198]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=198
[p200]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=200
[p202]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=202
[p204]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=204
[p206]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=206
[p208]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=208
[p209]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=209
[p210]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=210
[p213]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=213
[p215]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=215
[p217]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=217
[p219]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=219
[p222]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=222
[p224]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=224
[p226]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=226
[p228]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=228
[p229]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=229
[p230]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=230
[p232]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=232
[p235]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=235
[p237]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=237
[p239]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=239
[p240]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=240
[p242]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=242
[p244]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=244
[p253]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=253
[p255]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=255
[p257]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=257
[p258]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=258
[p265]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=265
[p268]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=268
[p278]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=278
[p287]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=287
[p292]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=292
[p293]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=293
[p294]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=294
[p297]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=297
[p304]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=304
[p308]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=308
[p310]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=310
[p313]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=313
[p325]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=325
[p327]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=327
[p329]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=329
[p332]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=332
[p333]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=333
[p334]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=334
[p335]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=335
[p347]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=347
[p349]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=349
[p354]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=354
[p356]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=356
[p357]: https://www.motoman.com/getmedia/786c64c3-7824-4153-8f51-343e07f8a549/181276-1CD#page=357

## Ergänzung: Interrupt und Stoßerkennung

Diese Befehle stammen aus ergänzenden Yaskawa-Handbüchern, nicht aus dem Grundkatalog 181276-1CD.

| Befehl | Geprüfte Syntax |
| --- | --- |
| EI / DI | `EI [LEVEL=0..255\|Bnnn\|LBnnn]`, entsprechend `DI`; auch `LEVEL= 1` |
| SHCKSET | `SHCKSET [Rn\|STn] SSL#(1..7) [AXIS1=1..500 ... AXIS8=1..500]` |
| SHCKRST | `SHCKRST [Rn\|STn]` |

LEVEL ist eine Bitmaske für die Interrupt-Ebenen 0 bis 7. Ohne LEVEL werden alle Ebenen angesprochen; 0 ändert nichts. Quelle: [178676-1CD, Abschnitt 7, PDF-Seite 26](https://www.motoman.com/getmedia/7776BFA3-CE1D-485D-A83E-125660006438/178676-1CD#page=26).

SHCKSET wählt eine Stoßerkennungsdatei und optional einzelne Achswerte; SHCKRST stellt den Standard wieder her. Gruppen und vorhandene Achsen hängen von der Konfiguration ab. Quelle: [Yaskawa Instructions, Abschnitt 8.7.2.5](https://knowledge.motoman.com/hc/en-us/articles/38146134421010-YRC1000-INSTRUCTIONS-R39). R1 bezeichnet hier eine Gruppe und wird nicht als R-Variable formatiert oder umverdrahtet. Die vom Nutzer gelieferten Beispiele werden unverändert als Regressionen geprüft.
