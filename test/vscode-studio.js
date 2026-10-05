'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');

async function run() {
  const output = process.env.STUDIO_TEST_RESULT;
  const checks = [];
  try {
    const extension = vscode.extensions.getExtension('local.yaskawa-inform');
    assert.ok(extension); await extension.activate(); checks.push('extension activated');
    const commands = await vscode.commands.getCommands(); assert.ok(commands.includes('inform.studio.open'));
    await vscode.commands.executeCommand('inform.studio.open'); checks.push('studio webview opened');
    const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
    assert.ok(commands.includes('inform.ladder.open'));
    const ladderFile = vscode.Uri.file(path.join(root, 'CIOPRG.LST'));
    await fs.writeFile(ladderFile.fsPath, '/CIOPRG YBS\r\nPART 1\r\nSTR #80011\r\nOUT #70025\r\nPART 2\r\nSTR #20010\r\nOUT #70000\r\nEND\r\n');
    await vscode.commands.executeCommand('vscode.openWith', ladderFile, 'inform.ladderEditor');
    assert.equal(vscode.window.tabGroups.activeTabGroup.activeTab.input.viewType, 'inform.ladderEditor');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    checks.push('CIOPRG custom KOP editor opens in native extension host');
    const { currentProject } = require(path.join(extension.extensionPath, 'src', 'studio-project')); await currentProject.open(root);
    const robotOne = currentProject.folder(currentProject.device('r1')), robotTwo = currentProject.folder(currentProject.device('r2'));
    await fs.writeFile(path.join(robotOne, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(17)': 'Robot One Start', 'OT#(5)': 'Robot One Output' } }));
    await fs.writeFile(path.join(robotTwo, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(17)': 'Robot Two Start' } }));
    const robotLadder = vscode.Uri.file(path.join(robotOne, 'CIOPRG.LST'));
    await fs.writeFile(robotLadder.fsPath, '/CIOPRG YBS\r\nPART 1\r\nSTR #80011\r\nOUT #70025\r\nPART 2\r\nSTR #00030\r\nOUT #10014\r\nEND\r\n');
    const scope = require(path.join(extension.extensionPath, 'src', 'studio-scope'));
    const symbolFolder = scope.sourceFolder(vscode, robotLadder).uri.fsPath;
    assert.equal(path.relative(robotOne, symbolFolder), '');
    const { LadderDocument } = require(path.join(extension.extensionPath, 'src', 'ladder-document'));
    const namedLadder = await LadderDocument.open(robotLadder, undefined, symbolFolder);
    assert.equal(namedLadder.view().displaySignals['#00030'].title, 'Robot One Start');
    assert.equal(namedLadder.view().displaySignals['#10014'].title, 'Robot One Output');
    assert.ok(!namedLadder.dirty); namedLadder.dispose();
    checks.push('packaged Ladder resolves IN#(17) / #00030 and OT#(5) names from the correct robot .inform-symbols.json');
    assert.ok(commands.includes('inform.openCalledJob'));
    assert.ok(commands.includes('inform.jobNavigation.back'));
    const navigationFolder = currentProject.folder();
    const navigationDocs = [];
    for (let i = 0; i <= 8; i++) {
      const file = path.join(navigationFolder, `NAV${i}.JBI`);
      await fs.writeFile(file, `/JOB\n//NAME NAV${i}\n//INST\nNOP\nCALL JOB:NAV${i + 1}\nEND\n`);
      navigationDocs.push(await vscode.workspace.openTextDocument(file));
    }
    let navigationEditor = await vscode.window.showTextDocument(navigationDocs[0], { preview: false });
    await navigationEditor.edit(builder => builder.insert(new vscode.Position(6, 0), "' unsaved navigation test\n"));
    for (let i = 0; i < 8; i++) {
      navigationEditor = vscode.window.activeTextEditor;
      navigationEditor.selection = new vscode.Selection(4, 5, 4, 13);
      await vscode.commands.executeCommand('inform.openCalledJob');
      assert.equal(vscode.window.activeTextEditor.document.uri.toString(), navigationDocs[i + 1].uri.toString());
    }
    for (let i = 7; i >= 0; i--) {
      await vscode.commands.executeCommand('inform.jobNavigation.back');
      navigationEditor = vscode.window.activeTextEditor;
      assert.equal(navigationEditor.document.uri.toString(), navigationDocs[i].uri.toString());
      assert.equal(navigationEditor.selection.start.line, 4);
      assert.equal(navigationEditor.selection.start.character, 5);
      assert.equal(navigationEditor.selection.end.character, 13);
    }
    assert.equal(navigationDocs[0].isDirty, true);
    assert.match(navigationDocs[0].getText(), /unsaved navigation test/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    checks.push('CALL navigation: eight levels and back, original selection restored, unsaved edits retained');
    const models = require(path.join(extension.extensionPath, 'src', 'robot-model'));
    const modelRoot = path.join(extension.extensionPath, 'resources', 'demo');
    const model = await models.importModel(path.join(modelRoot, 'robot.urdf'), modelRoot, currentProject.folder());
    assert.equal(model.joints.filter(j => j.type !== 'fixed').length, 6);
    assert.equal((await models.readModel(currentProject.folder())).id, model.id);
    assert.ok((await fs.stat(path.join(extension.extensionPath, 'resources', 'robot-viewer.js'))).size > 10000);
    checks.push('bundled URDF parser, demo import, model persistence and WebGL assets available');
    const hc20 = await require(path.join(extension.extensionPath, 'src', 'robot-presets')).importPreset('hc20', extension.extensionPath, currentProject.folder());
    assert.equal(hc20.name, 'motoman_hc20'); assert.equal(Object.keys(hc20.assets).length, 14); assert.equal(hc20.mapping.confirmed, false);
    checks.push('bundled HC20 with all DAE/STL assets imported in native extension host');
    const scene = require(path.join(extension.extensionPath, 'src', 'studio-scene'));
    const stepFile = path.join(__dirname, '../node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp');
    const stepId = await scene.importStep(stepFile, currentProject.folder());
    await scene.updateModel(currentProject.folder(), stepId, { anchor: 'link:tool0', position: [0,0,100] });
    const persistedScene = await scene.readScene(currentProject.folder());
    assert.equal(persistedScene.models[0].anchor, 'link:tool0'); assert.ok(persistedScene.models[0].meshes[0].indices.length >= 36);
    checks.push('bundled STEP WebAssembly worker imports real STEP and persists placement in native extension host');
    const nativeRoot = path.join(extension.extensionPath, 'resources/native/win32-x64');
    const manifest = JSON.parse((await fs.readFile(path.join(nativeRoot, 'manifest.json'), 'utf8')).replace(/^\uFEFF/, ''));
    for (const [name, hash] of Object.entries(manifest.files)) assert.equal(require('node:crypto').createHash('sha256').update(await fs.readFile(path.join(nativeRoot, name))).digest('hex'), hash, name);
    const nativeCheck = require('node:child_process').spawnSync(path.join(nativeRoot, 'pidrobostudio-ymconnect.exe'), ['--self-test'], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
    assert.equal(nativeCheck.status, 0, nativeCheck.stderr || nativeCheck.error?.message); assert.equal(JSON.parse(nativeCheck.stdout).zeroStatusAccepted, true);
    assert.equal(vscode.workspace.getConfiguration('inform').get('hses.poseSource'), 'auto');
    checks.push('packaged YMConnect helper, self-contained runtime, hashes and default angle source verified offline');
    const config = await vscode.commands.executeCommand('inform.studio.mcp.config');
    const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
    const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
    const client = new Client({ name: 'native-test', version: '1.0.0' });
    try {
      await client.connect(new StdioClientTransport({ ...config.mcpServers.pidRoboStudio, stderr: 'pipe' }));
      assert.equal((await client.listTools()).tools.length, 17);
      const info = await client.callTool({ name: 'project_info' }); assert.ok(!info.isError, JSON.stringify(info)); assert.equal(JSON.parse(info.content[0].text).devices.length, 2);
      const model = await client.callTool({ name: 'robot_model', arguments: { deviceId: currentProject.activeId } }); assert.ok(!model.isError, JSON.stringify(model)); assert.equal(JSON.parse(model.content[0].text).name, 'motoman_hc20');
      checks.push('official MCP client via bundled Electron runtime/stdio into live IDE: tools, project, HC20 model');
    } finally { await client.close(); await vscode.commands.executeCommand('inform.studio.mcp.stop'); }
    for (const robot of ['r1', 'r2']) {
      const inRobot = file => {
        const relative = path.relative(path.join(root, 'robots', robot), file);
        return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
      };
      const source = vscode.Uri.file(path.join(root, 'robots', robot, 'MAIN.JBI'));
      const document = await vscode.workspace.openTextDocument(source); await vscode.window.showTextDocument(document);
      const definitions = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', source, new vscode.Position(4, 11));
      assert.equal(definitions.length, 1); assert.ok(inRobot(definitions[0].uri.fsPath)); assert.equal(path.basename(definitions[0].uri.fsPath).toUpperCase(), 'TEST.JBI');
      const references = await vscode.commands.executeCommand('vscode.executeReferenceProvider', source, new vscode.Position(5, 6));
      assert.ok(references.length > 0); assert.ok(references.every(item => inRobot(item.uri.fsPath)), JSON.stringify(references.map(item => item.uri.fsPath)));
      checks.push(`${robot}: scoped definitions and references`);
    }
    const html = await vscode.commands.executeCommand('inform.studio.open');
    checks.push('studio can be revealed repeatedly');
    const nameSync = require(path.join(extension.extensionPath, 'src', 'name-sync'));
    const names = Buffer.from('//VARNAME\r\n///I\r\n0000 1,0,Original\r\n');
    const one = currentProject.folder(currentProject.device('r1')), two = currentProject.folder(currentProject.device('r2'));
    await nameSync.installNameFile(one, 'VARNAME.DAT', names); await nameSync.installNameFile(two, 'VARNAME.DAT', names);
    await nameSync.setAlias(one, 'I0', 'RobotOne');
    assert.match(await fs.readFile(path.join(one, 'VARNAME.DAT'), 'utf8'), /RobotOne/); assert.deepEqual(await fs.readFile(path.join(two, 'VARNAME.DAT')), names);
    const encoding = require(path.join(extension.extensionPath, 'src', 'name-file-export'));
    assert.ok(encoding.encodeNameFile('日本', 'shift_jis').length > 0);
    checks.push('name-file import, direct DAT rename, robot isolation and bundled Shift-JIS encoding verified in packaged host');
    assert.ok(commands.includes('inform.rewire'));
    const rewire = require(path.join(extension.extensionPath, 'src', 'rewire'));
    const template = Buffer.from('//VARNAME\r\n///I\r\n0000 1,0,Original\r\n0002 1,0,\r\n');
    await nameSync.installNameFile(one, 'VARNAME.DAT', template);
    const rewirePlan = await rewire.prepareRewire(one, 'I0', 'I2', { projectRoot: root, deviceId: 'r1', profile: 'yrc1000micro' });
    assert.equal(rewirePlan.references, 2);
    const rewireResult = await rewire.applyRewire(rewirePlan);
    assert.ok(rewireResult.backup);
    assert.match(await fs.readFile(path.join(one, 'MAIN.JBI'), 'utf8'), /SET I002 1/);
    assert.match(await fs.readFile(path.join(two, 'MAIN.JBI'), 'utf8'), /SET I000 1/);
    assert.ok(!require(path.join(extension.extensionPath, 'src', 'name-file-import')).parseNameFile('VARNAME.DAT', await fs.readFile(path.join(one, 'VARNAME.DAT'), 'utf8')).entries.some(e => e.canonical === 'I0'));
    checks.push('rewire command registered; packaged refactor moves all robot jobs and names with backup and robot isolation');
    await fs.writeFile(output, JSON.stringify({ success: true, checks }, null, 2));
  } catch (error) { await fs.writeFile(output, JSON.stringify({ success: false, checks, error: error.stack }, null, 2)); throw error; }
}
module.exports = { run };
