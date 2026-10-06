'use strict';

const path = require('node:path');
const { completePositionHeader, positionData, referencedPositions } = require('./position-header');
const { decodeVarname } = require('./varname-import');
const scope = require('./studio-scope');

async function positionHeaderOnSave(vscode, document, text, jobScope = scope) {
  if (document.languageId !== 'yaskawa-inform' || document.uri.scheme !== 'file' || document.isUntitled) return text;
  if (!vscode.workspace.getConfiguration('inform', document.uri).get('positions.updateHeaderOnSave', true)) return text;
  const existing = new Set(positionData(text).records.map(record => record.id));
  const missing = referencedPositions(text).filter(id => !existing.has(id));
  const sources = [];
  if (missing.length) {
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
  const result = completePositionHeader(text, sources);
  if (result.unresolved.length) vscode.window.showWarningMessage(`Positionsheader unverändert: Keine eindeutigen Positionsdaten für ${result.unresolved.join(', ')}. Punktdaten im Job oder im Geräteprojekt ergänzen.`);
  return result.text;
}

module.exports = { positionHeaderOnSave };
