'use strict';

const path = require('node:path');
const { currentProject: project, localFiles } = require('./studio-project');

function deviceFor(uri) { return uri?.scheme === 'file' ? project.deviceFor(uri.fsPath) : uri ? undefined : project.device(); }
function sourceFolder(vscode, uri) {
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
module.exports = { deviceFor, sourceFolder, findJobFiles, keyFor };
