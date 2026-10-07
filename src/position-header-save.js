'use strict';

const path = require('node:path');
const { completePositionHeader, positionData, referencedPositions } = require('./position-header');
const { decodeVarname } = require('./varname-import');
const scope = require('./studio-scope');
const { onlinePositionSource } = require('./position-header-online');

async function positionHeaderOnSave(vscode, document, text, jobScope = scope, onlineValues = {}) {
  if (document.languageId !== 'yaskawa-inform' || document.uri.scheme !== 'file' || document.isUntitled) return text;
  if (!vscode.workspace.getConfiguration('inform', document.uri).get('positions.updateHeaderOnSave', true)) return text;
  if (!/^\/JOB\s*$/m.test(text)) return text;
  const existing = new Set(positionData(text).records.map(record => record.id));
  const missing = referencedPositions(text).filter(id => !existing.has(id));
  if (!missing.length) return text;
  const groups = text.split(/\r\n|\n|\r/).map(line => line.trim()).filter(line => /^\/\/\/GROUP\d+\b/.test(line));
  if (missing.length && groups.length === 1 && groups[0] === '///GROUP1 RB1' && typeof onlineValues === 'function') onlineValues = await onlineValues(missing.filter(key => /^P\d+$/.test(key)));
  // HSES P-variable reads do not identify another robot group. Restrict this
  // source to an explicitly declared single RB1 job.
  const onlineSources = groups.length === 1 && groups[0] === '///GROUP1 RB1' ?
    missing.map(key => onlinePositionSource(key, onlineValues[key], groups[0])).filter(Boolean) : [];
  const sources = [];
  const onlineIds = new Set(onlineSources.flatMap(source => positionData(source).records.map(record => record.id)));
  if (missing.some(key => !onlineIds.has(key))) {
    const folder = jobScope.sourceFolder(vscode, document.uri);
    // A loose file uses its own directory, never an unrelated workspace/robot.
    const root = folder?.uri.fsPath || path.dirname(document.uri.fsPath);
    const inside = uri => {
      const relative = path.relative(root, uri.fsPath);
      return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    };
    const uris = folder ? await jobScope.findJobFiles(vscode, document.uri) :
      (await vscode.workspace.fs.readDirectory(vscode.Uri.file(root)))
        .filter(([name, type]) => type === vscode.FileType.File && /\.jbi$/i.test(name))
        .map(([name]) => vscode.Uri.file(path.join(root, name)));
    for (const uri of uris) {
      if (!inside(uri) || uri.toString() === document.uri.toString()) continue;
      const open = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString());
      sources.push(open ? open.getText() : decodeVarname(await vscode.workspace.fs.readFile(uri)).text);
    }
  }
  const result = completePositionHeader(text, sources, onlineSources);
  if (result.unresolved.length) vscode.window.showWarningMessage(`Positionsheader unverändert: Keine eindeutigen unterstützten Positionsdaten für ${result.unresolved.join(', ')}. Online-Punkte in der Variablentabelle aktuell lesen oder Punktdaten im Geräteprojekt ergänzen.`);
  return result.text;
}

module.exports = { positionHeaderOnSave };
