'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { groupFiles } = require('../resources/file-groups');

function registerFileExplorer(context, vscode, project) {
  const changed = new vscode.EventEmitter();
  let timer;
  const refresh = () => { clearTimeout(timer); timer = setTimeout(() => changed.fire(), 150); };
  const provider = {
    onDidChangeTreeData: changed.event,
    async getChildren(node) {
      if (!node) return project.data
        ? [{ kind: 'directory', name: 'Doku', file: project.documentationFolder() }, { kind: 'robots', name: 'Robots', file: path.join(project.root, 'Robots') }]
        : (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file').map(folder => ({ kind: 'directory', name: folder.name || path.basename(folder.uri.fsPath), file: folder.uri.fsPath }));
      if (node.kind === 'robots') return project.data.devices.map(device => ({ kind: 'directory', name: device.name, file: project.robotFolder(device) }));
      if (node.kind === 'group') return node.files;
      if (node.kind !== 'directory') return [];
      try {
        const entries = await fs.readdir(node.file, { withFileTypes: true });
        const nodes = entries.filter(entry => !entry.isSymbolicLink() && (entry.isFile() || entry.isDirectory())).map(entry => ({ kind: entry.isDirectory() ? 'directory' : 'file', name: entry.name, file: path.join(node.file, entry.name) }));
        const directories = nodes.filter(entry => entry.kind === 'directory').sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        return [...directories, ...groupFiles(nodes.filter(entry => entry.kind === 'file')).map(group => ({ ...group, kind: 'group', file: node.file }))];
      } catch (error) {
        return [{ kind: 'error', name: error.code === 'ENOENT' ? 'Ordner nicht mehr vorhanden' : 'Ordner konnte nicht gelesen werden', detail: error.message }];
      }
    },
    getTreeItem(node) {
      const expandable = ['directory', 'group', 'robots'].includes(node.kind);
      const item = new vscode.TreeItem(node.name || node.label, expandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
      item.id = JSON.stringify([node.kind, node.file, node.id]);
      if (node.kind === 'group') {
        item.description = String(node.files.length);
        item.tooltip = 'Virtuelle Gruppe · Dateien bleiben an ihrem Speicherort';
        item.iconPath = new vscode.ThemeIcon('list-tree');
      } else if (node.file) {
        item.resourceUri = vscode.Uri.file(node.file);
        item.tooltip = node.file;
        if (node.kind === 'file') item.command = { command: 'vscode.open', title: 'Öffnen', arguments: [item.resourceUri] };
      } else item.tooltip = node.detail;
      return item;
    }
  };
  const watcher = vscode.workspace.createFileSystemWatcher('**/*');
  project.on('change', refresh);
  context.subscriptions.push(changed, watcher, watcher.onDidCreate(refresh), watcher.onDidDelete(refresh),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.window.registerTreeDataProvider('inform.robotFiles', provider),
    vscode.commands.registerCommand('inform.robotFiles.refresh', () => changed.fire()),
    { dispose() { clearTimeout(timer); project.off('change', refresh); } });
  return provider;
}
module.exports = { registerFileExplorer };
