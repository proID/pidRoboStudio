'use strict';

const path = require('node:path');
const { currentProject: project, localFiles } = require('./studio-project');

// Diff documents live outside the robot's Data folder (or use a virtual URI).
// Keep their explicit origin independent of the currently selected robot.
const documentFolders = new Map();
function bindDocument(uri, folder) {
  const key = uri.toString();
  documentFolders.set(key, folder);
  return { dispose() { if (documentFolders.get(key) === folder) documentFolders.delete(key); } };
}
function deviceFor(uri) {
  const source = documentFolders.get(uri?.toString())?.uri || uri;
  return source?.scheme === 'file' ? project.deviceFor(source.fsPath) : source ? undefined : project.device();
}
function sourceFolder(vscode, uri) {
  const bound = documentFolders.get(uri?.toString());
  if (bound) return bound;
  const device = deviceFor(uri);
  if (device) return { name: device.name, uri: vscode.Uri.file(project.folder(device)), index: 0 };
  return undefined;
}
async function findJobFiles(vscode, uri) {
  if (project.data) {
    const folder = sourceFolder(vscode, uri);
    if (!folder) return [];
    return [...(await localFiles(folder.uri.fsPath, ['JBI'])).values()].map(file => vscode.Uri.file(file));
  }
  return vscode.workspace.findFiles('**/*.{jbi,JBI}', '**/{node_modules,.git,.inform-studio,.inform-reports,backup,backups,snapshots,[Dd][Oo][Kk][Uu],[Dd][Oo][Kk][Ss]}/**');
}
function keyFor(vscode, uri) { return sourceFolder(vscode, uri)?.uri.toString() || (project.data ? `unassigned:${uri?.toString()}` : 'workspace'); }
module.exports = { bindDocument, deviceFor, sourceFolder, findJobFiles, keyFor };
