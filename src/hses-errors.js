'use strict';
// Protocol layout (size 1 = one WORD, size 2 = two WORDs):
// https://knowledge.motoman.com/hc/en-us/articles/21740538183959-High-Speed-Ethernet-Server-Packet-Header
// Code meanings:
// https://knowledge.motoman.com/hc/en-us/articles/21743314260631-High-Speed-Ethernet-Server-Error-and-Status-Code-Tables
const STATUS = new Map([
  [0x08, 'Befehl nicht unterstützt.'], [0x09, 'Ungültiger Anfragekopf.'],
  [0x28, 'Ungültige Instanzadresse.']
]);
const ADDED = new Map([
  [0x1010, 'Ungültiger Befehl.'], [0x1011, 'Falsche Operandenanzahl.'],
  [0x1012, 'Operand außerhalb des Wertebereichs.'], [0x1020, 'Dateispeicher voll.'],
  [0x2010, 'Roboter in Betrieb.'], [0x2060, 'Fehler oder Alarm aktiv.'],
  [0x2080, 'Unpassende Betriebsart.'], [0x2090, 'Datei durch andere Funktion belegt.'],
  [0x2100, 'Remote-Befehle nicht freigegeben.'], [0x2110, 'Datenzugriff gesperrt.'],
  [0x2120, 'Diese Daten können nicht geladen werden.'], [0x2130, 'Bearbeitung aktiv.'],
  [0x4010, 'Jobspeicher voll.'], [0x4020, 'Jobbearbeitung gesperrt.'],
  [0x4030, 'Jobname bereits vorhanden.'], [0x4040, 'Job nicht vorhanden.'],
  [0x4190, 'Ungültiges Zeichen im Jobnamen.'], [0x4230, 'Anweisung vom Controller nicht unterstützt.'],
  [0x5110, 'Syntaxfehler in einer Anweisung.'], [0x5120, 'Fehlerhafte Positionsdaten.'],
  [0x5130, 'NOP oder END fehlt.'], [0x5170, 'Ungültiges Dateiformat.'],
  [0x5180, 'Falsche Datenanzahl.'], [0x5200, 'Wertebereich überschritten.'],
  [0x5310, 'Syntaxfehler außerhalb der Anweisungen.'],
  [0xe28b, 'Controller hat wegen Empfangszeitüberschreitung abgebrochen.'],
  [0xe28c, 'Zieldatei darf nicht überschrieben werden.'],
  [0xe29c, 'Datei fehlt oder ist leer.'], [0xe2a0, 'Ungültiger Dateipfad.'],
  [0xe2af, 'Datei kann nicht gelöscht werden.'], [0xe2b2, 'Dateitransfer ohne Remote-Freigabe abgewiesen.'],
  [0xe2b3, 'Datei nicht gefunden.'], [0xe2b4, 'Dateipfad zu lang.'],
  [0xe4a1, 'Falsche Transferblocknummer.'], [0xe4a2, 'Ungültige Empfangsbestätigung.'],
  [0xe4a4, 'Ungültige Zugriffsebene.'],
  [0xd8fa, 'Übertragungskanal belegt.'], [0xd8f1, 'Controller bearbeitet bereits einen anderen Auftrag.'],
  [0xe444, 'Controller bearbeitet bereits einen anderen Auftrag.'],
  [0xfff6, 'Controller beschäftigt: zu viele Anfragen.']
]);
const BUSY = new Set([0xd8fa,0xd8f1,0xe444,0xfff6,0x2090]);
function controllerError(bytes) {
  const status = bytes[25], size = bytes[26];
  if (size > 2) throw new Error('Ungültige HSES-Zusatzstatuslänge.');
  const addedStatus = size === 1 ? bytes.readUInt16LE(28) : size === 2 ? bytes.readUInt32LE(28) : undefined;
  // Decode only the complete reported code. Unknown low bytes must not be
  // guessed as a known full code (for example 0x00f6 is not 0xfff6).
  const reason = status === 0x1f
    ? (addedStatus === undefined ? 'Controller hat den Auftrag ohne Zusatzstatus abgewiesen.' : ADDED.get(addedStatus) || 'Controller hat den Auftrag abgewiesen; dieser Zusatzstatus ist noch nicht zugeordnet.')
    : STATUS.get(status) || 'Controller hat den Auftrag mit unbekanntem Status abgewiesen.';
  const hint = status === 0x1f && BUSY.has(addedStatus)
    ? ' Andere Übertragungen und Live-Abfragen beenden, kurz warten und den Auftrag anschließend manuell erneut ausführen.'
    : status === 0x1f && addedStatus !== undefined && !ADDED.has(addedStatus)
      ? ' Fehlermeldung am Bediengerät und vollständigen Code prüfen.' : '';
  const code = 'Status 0x' + status.toString(16).padStart(2,'0') + (addedStatus === undefined ? '' : ', Zusatzstatus 0x' + addedStatus.toString(16).padStart(4,'0'));
  return Object.assign(new Error('HSES-Controllerfehler: ' + reason + hint + ' (' + code + ')'), { controller: true, status, addedStatus, addedStatusSize: size });
}
module.exports = { controllerError };
