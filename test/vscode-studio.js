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
    // Use the activated extension's module path: Windows drive-letter casing can
    // otherwise load a second, disconnected currentProject singleton in this test.
    const extensionModule = Object.values(require.cache).find(item => item.filename.toLowerCase() === path.join(extension.extensionPath, 'src', 'extension.js').toLowerCase());
    assert.ok(extensionModule);
    const { currentProject } = extensionModule.require('./studio-project'); await currentProject.open(root);
    const robotOne = currentProject.folder(currentProject.device('r1')), robotTwo = currentProject.folder(currentProject.device('r2'));
    const localsUri = vscode.Uri.file(path.join(robotOne, 'M_DROP_MAG.JBI'));
    const localsText = '/JOB\n//NAME M_DROP_MAG\n//INST\n///LVARS 1,0,0,0,0,0,0,1\nNOP\nGETARG LP000 IARG#(1)\nSET P100 LP000\nEND\n';
    await fs.writeFile(localsUri.fsPath, localsText);
    const localsDocument = await vscode.workspace.openTextDocument(localsUri);
    const localsEditor = await vscode.window.showTextDocument(localsDocument);
    async function waitForLocalErrors(count) {
      const deadline = Date.now() + 5000;
      const get = () => vscode.languages.getDiagnostics(localsUri).filter(d => String(d.code).startsWith('local-variable-'));
      while (get().length !== count && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(get().length, count);
      return get();
    }
    const localErrors = await waitForLocalErrors(2);
    assert.ok(localErrors.every(d => d.severity === vscode.DiagnosticSeverity.Error && localsDocument.getText(d.range) === 'LP000'));
    await localsEditor.edit(builder => builder.replace(localsDocument.lineAt(3).range, '///LVARS 1,0,0,0,0,1,0,0'));
    await waitForLocalErrors(0);
    await localsEditor.edit(builder => builder.replace(localsDocument.lineAt(3).range, '///LVARS 1,0'));
    assert.equal((await waitForLocalErrors(1))[0].code, 'local-variable-header');
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
    await fs.unlink(localsUri.fsPath);
    checks.push('LVARS diagnostics mark both LP000 accesses and refresh from unsaved headers; malformed counts suppress misleading follow-up errors');
    // Real extension-host verification of external regions, decorations and save tracking.
    const regionsUri = vscode.Uri.file(path.join(robotOne, 'REGIONS.JBI'));
    const regionsText = '/JOB\n//NAME REGIONS\n//INST\nNOP\nSET I000 1\nSET I001 2\nEND\n';
    const regionsCore = extensionModule.require('./regions');
    await fs.writeFile(regionsUri.fsPath, regionsText);
    const initialRegion = { id: 'host', name: 'Berechnung', start: 4, end: 5, stale: false };
    await fs.writeFile(regionsCore.sidecar(regionsUri.fsPath), JSON.stringify(regionsCore.serialize([initialRegion], regionsText)));
    const regionsDoc = await vscode.workspace.openTextDocument(regionsUri);
    const regionsEditor = await vscode.window.showTextDocument(regionsDoc);
    let regionFolds = await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', regionsUri);
    assert.ok(regionFolds.some(r => r.start === 4 && r.end === 5));
    assert.equal(regionsDoc.isDirty, false);
    assert.equal(await fs.readFile(regionsUri.fsPath, 'utf8'), regionsText);
    await regionsEditor.edit(builder => builder.insert(new vscode.Position(4,0), "'Inserted\n"));
    regionFolds = await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', regionsUri);
    assert.ok(regionFolds.some(r => r.start === 5 && r.end === 6));
    assert.equal(JSON.parse(await fs.readFile(regionsCore.sidecar(regionsUri.fsPath),'utf8')).regions[0].start,4);
    await regionsDoc.save();
    const regionSaveDeadline = Date.now() + 5000;
    while (JSON.parse(await fs.readFile(regionsCore.sidecar(regionsUri.fsPath),'utf8')).regions[0].start !== 5 && Date.now() < regionSaveDeadline) await new Promise(resolve => setTimeout(resolve,50));
    assert.equal(JSON.parse(await fs.readFile(regionsCore.sidecar(regionsUri.fsPath),'utf8')).regions[0].start,5);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(regionsUri.fsPath);
    await fs.unlink(regionsCore.sidecar(regionsUri.fsPath));
    checks.push('External JBI regions fold in native editor, leave JBI unchanged and persist shifted boundaries only on save');
    const hoverUri = vscode.Uri.file(path.join(robotOne, 'HOVER.JBI'));
    const hoverLines = ['SET LI020  EXPRESS ( LI020 - 10000 ) *  1.000000E-01', 'DIV LI020 10', 'WAIT IN#(148)=ON', 'WHILEEXP IN#(137)=OFF', 'ENDWHILE', 'SHCKSET SSL#(1)', 'EI LEVEL= 1', 'SETLOAD TL#(1) TOOLW=8.000', 'OPTON FUNC=203 PRM1=1'];
    await fs.writeFile(hoverUri.fsPath, hoverLines.join('\n') + '\n');
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(hoverUri));
    for (let line = 0; line < hoverLines.length; line++) {
      const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', hoverUri, new vscode.Position(line, 1));
      const text = hovers.flatMap(item => item.contents.map(content => content.value)).join('\n');
      assert.match(text, line === 8 ? /Bestätigtes Beispiel/ : /Erwartete Syntax/, hoverLines[line]);
      assert.match(text, /```yaskawa-inform\s/, hoverLines[line]);
      assert.ok(text.includes(hoverLines[line].split(' ')[0]), hoverLines[line]);
      if (line === 0) assert.match(text, /SET Ziel EXPRESS/);
      if (line === 5) assert.match(text, /SSL#\(1\.\.7\)/);
    }
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(hoverUri.fsPath);
    checks.push('command hover shows expected syntax, expression forms and optional operands; incomplete option grammars remain labeled examples');
    const headerUri = vscode.Uri.file(path.join(robotOne, 'HEADER.JBI'));
    const sourceUri = vscode.Uri.file(path.join(robotOne, 'HEADER_SOURCE.JBI'));
    const headerText = '/JOB\n//NAME HEADER\n//INST\n///GROUP1 RB1\nNOP\nMOVL P030 V=50.0\nEND\n';
    await fs.writeFile(headerUri.fsPath, headerText);
    await fs.writeFile(sourceUri.fsPath, '/JOB\n//NAME HEADER_SOURCE\n//POS\n///NPOS 0,0,0,1,0,0\n///TOOL 0\n///POSTYPE PULSE\n///PULSE\nP00030=1,2,3,4,5,6\n//INST\n///GROUP1 RB1\nNOP\nEND\n');
    // A legacy opt-in must no longer trigger generation on manual or automatic saves.
    await vscode.workspace.getConfiguration('inform').update('positions.updateHeaderOnSave', true, vscode.ConfigurationTarget.Workspace);
    const headerDocument = await vscode.workspace.openTextDocument(headerUri);
    const headerEditor = await vscode.window.showTextDocument(headerDocument);
    assert.equal(headerDocument.getText(), headerText);
    await headerEditor.edit(builder => builder.insert(new vscode.Position(5, 0), "' keep header unchanged\n"));
    const editedHeader = headerDocument.getText();
    await headerDocument.save();
    assert.equal(headerDocument.getText(), editedHeader);
    assert.equal(await fs.readFile(headerUri.fsPath, 'utf8'), editedHeader);
    await vscode.commands.executeCommand('inform.generateJobHeader');
    assert.ok(headerDocument.getText().includes('P00030=1,2,3,4,5,6'));
    assert.ok(headerDocument.getText().includes('///NPOS 0,0,0,1,0,0'));
    assert.equal(headerDocument.isDirty, true);
    assert.equal(await fs.readFile(headerUri.fsPath, 'utf8'), editedHeader);
    await vscode.commands.executeCommand('undo');
    assert.equal(headerDocument.getText(), editedHeader);
    await headerDocument.save();
    assert.equal(headerDocument.getText(), editedHeader);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await vscode.workspace.getConfiguration('inform').update('positions.updateHeaderOnSave', undefined, vscode.ConfigurationTarget.Workspace);
    await fs.unlink(headerUri.fsPath); await fs.unlink(sourceUri.fsPath);
    checks.push('job headers are generated only by the context command; saving preserves missing headers even with legacy opt-in, generation is undoable and never auto-saves');
    const syntaxUri = vscode.Uri.file(path.join(robotOne, 'SYNTAX.JBI'));
    await fs.writeFile(syntaxUri.fsPath, '/JOB\n//NAME SYNTAX\n//INST\nNOP\nARCON\nMAKEPOS P000\nCHR$ S000 I000\nMOVJ P000 VJ=10\nEND\n');
    const syntaxDocument = await vscode.workspace.openTextDocument(syntaxUri);
    await vscode.window.showTextDocument(syntaxDocument);
    const completions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', syntaxUri, new vscode.Position(4, 0));
    const labels = completions.items.map(item => typeof item.label === 'string' ? item.label : item.label.label);
    for (const word of ['PRINT', 'CLS', 'CHR$', 'IFTHENEXP']) assert.ok(labels.includes(word), `Documented completion ${word}`);
    for (const word of ['ARCON', 'MAKEPOS', 'SETTOOL', 'ENWAIT', 'VJ']) assert.ok(!labels.includes(word), `Invalid command completion ${word}`);
    const operands = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', syntaxUri, new vscode.Position(7, 11));
    assert.ok(operands.items.some(item => item.label === 'VJ'));
    assert.ok(!operands.items.some(item => item.label === 'ARCON'));
    const diagnosticDeadline = Date.now() + 5000;
    let syntaxErrors;
    do {
      syntaxErrors = vscode.languages.getDiagnostics(syntaxUri).filter(item => item.code === 'unknown-instruction');
      if (syntaxErrors.length === 2) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < diagnosticDeadline);
    assert.deepEqual(syntaxErrors.map(item => item.range.start.line), [4, 5]);
    assert.ok(syntaxErrors.every(item => item.severity === vscode.DiagnosticSeverity.Error));
    const originalActiveId = currentProject.activeId;
    const otherSyntaxUri = vscode.Uri.file(path.join(robotTwo, 'SYNTAX.JBI'));
    await fs.writeFile(otherSyntaxUri.fsPath, syntaxDocument.getText());
    await vscode.workspace.openTextDocument(otherSyntaxUri);
    const unknownLines = uri => vscode.languages.getDiagnostics(uri).filter(item => item.code === 'unknown-instruction').map(item => item.range.start.line);
    const waitForLines = async (uri, lines) => {
      const deadline = Date.now() + 5000;
      while (JSON.stringify(unknownLines(uri)) !== JSON.stringify(lines) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.deepEqual(unknownLines(uri), lines);
    };
    await currentProject.saveDevice({ ...currentProject.device('r1'), customInstructions: ['arcon'] });
    assert.deepEqual(currentProject.device('r1').customInstructions, ['ARCON']);
    assert.deepEqual(extensionModule.require('./studio-scope').deviceFor(syntaxUri)?.customInstructions, ['ARCON']);
    assert.ok(currentProject.listenerCount('change') > 0);
    await waitForLines(syntaxUri, [5]);
    await waitForLines(otherSyntaxUri, [4, 5]);
    const customCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', syntaxUri, new vscode.Position(4, 0));
    assert.ok(customCompletions.items.some(item => item.label === 'ARCON' && /Eigener INFORM-Befehl/.test(item.detail)));
    const otherCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', otherSyntaxUri, new vscode.Position(4, 0));
    assert.ok(!otherCompletions.items.some(item => item.label === 'ARCON'));
    currentProject.select('r2');
    await waitForLines(syntaxUri, [5]);
    await waitForLines(otherSyntaxUri, [4, 5]);
    await currentProject.saveDevice({ ...currentProject.device('r1'), customInstructions: [] });
    await waitForLines(syntaxUri, [4, 5]);
    const removedCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', syntaxUri, new vscode.Position(4, 0));
    assert.ok(!removedCompletions.items.some(item => item.label === 'ARCON'));
    currentProject.select(originalActiveId);
    await fs.unlink(otherSyntaxUri.fsPath);
    checks.push('custom commands update open editors immediately and remain isolated to their robot, including removal');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(syntaxUri.fsPath);
    checks.push('manual command completions and unknown-instruction errors work in the editor');
    const kbUri = vscode.Uri.file(path.join(robotOne, 'KB.JBI'));
    await fs.writeFile(kbUri.fsPath, '/JOB\n//NAME KB\n//INST\nNOP\nCOMM CALL JOB:TEST\nSETLOAD TL#(1) TOOLW=8.000\nSMOOTH NEUTRAL\nEND\n');
    const kbDocument = await vscode.workspace.openTextDocument(kbUri);
    await vscode.window.showTextDocument(kbDocument);
    const kbCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', kbUri, new vscode.Position(5, 0));
    for (const word of ['COMM', 'SETLOAD', 'SMOOTH']) {
      const item = kbCompletions.items.find(entry => entry.label === word);
      assert.ok(item, word);
      assert.match(item.documentation.value, /knowledge\.motoman\.com/);
    }
    const loadHover = await vscode.commands.executeCommand('vscode.executeHoverProvider', kbUri, new vscode.Position(5, 3));
    assert.match(loadHover.map(item => item.contents.map(content => content.value).join(' ')).join(' '), /YAS 5\.26.*YBS 4\.13/);
    const commentCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', kbUri, new vscode.Position(4, 17));
    // The editor may still offer generic word completions in comments.
    assert.ok(!commentCompletions.items.some(item => ['SETLOAD', 'TEST'].includes(item.label) &&
      [vscode.CompletionItemKind.Function, vscode.CompletionItemKind.Keyword, vscode.CompletionItemKind.File].includes(item.kind)));
    assert.deepEqual(await vscode.commands.executeCommand('vscode.executeDefinitionProvider', kbUri, new vscode.Position(4, 15)), []);
    assert.deepEqual(await vscode.commands.executeCommand('vscode.executeReferenceProvider', kbUri, new vscode.Position(4, 15)), []);
    assert.deepEqual(vscode.languages.getDiagnostics(kbUri).filter(item => item.severity === vscode.DiagnosticSeverity.Error), []);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(kbUri.fsPath);
    checks.push('Knowledge Base commands, version-aware help and inert COMM comments work in the editor');
    const interruptUri = vscode.Uri.file(path.join(robotOne, 'INTERRUPT.JBI'));
    await fs.writeFile(interruptUri.fsPath, '/JOB\n//NAME INTERRUPT\n//INST\nNOP\nEI LEVEL= 1\nDI LEVEL= 1\nSHCKSET SSL#(1)\nSHCKRST\nEND\n');
    const interruptDocument = await vscode.workspace.openTextDocument(interruptUri);
    await vscode.window.showTextDocument(interruptDocument);
    const interruptCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', interruptUri, new vscode.Position(4, 0));
    for (const word of ['EI', 'DI', 'SHCKSET', 'SHCKRST']) {
      const item = interruptCompletions.items.find(entry => entry.label === word);
      assert.ok(item, word);
      assert.match(item.documentation.value, /knowledge\.motoman\.com/);
    }
    assert.deepEqual(vscode.languages.getDiagnostics(interruptUri), []);
    const invalidLevel = new vscode.WorkspaceEdit();
    invalidLevel.replace(interruptUri, new vscode.Range(4, 0, 4, interruptDocument.lineAt(4).text.length), 'EI LEVEL=256');
    assert.ok(await vscode.workspace.applyEdit(invalidLevel));
    const interruptDeadline = Date.now() + 5000;
    const interruptErrors = () => vscode.languages.getDiagnostics(interruptUri).filter(item => item.code === 'inform-operand-syntax');
    while (!interruptErrors().length && Date.now() < interruptDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(interruptErrors().length, 1);
    assert.match(interruptErrors()[0].message, /178676-1CD/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(interruptUri.fsPath);
    checks.push('EI, DI, SHCKSET and SHCKRST support documented operands, completions and source help');
    const systemUri = vscode.Uri.file(path.join(robotOne, 'BACKGROUND.JBI'));
    await fs.writeFile(systemUri.fsPath, '/JOB\n//NAME BACKGROUND\n//INST\n///ATTR SC,RW,SY\nNOP\nDELAY 50\nEND\n');
    const systemDocument = await vscode.workspace.openTextDocument(systemUri);
    await vscode.window.showTextDocument(systemDocument);
    const delaySuggestions = async () => (await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', systemUri, new vscode.Position(5, 0))).items.filter(item => item.label === 'DELAY' && item.kind === vscode.CompletionItemKind.Function);
    for (const system of [true, false, true]) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(systemUri, new vscode.Range(3, 0, 3, systemDocument.lineAt(3).text.length), system ? '///ATTR SC,RW,SY' : '///ATTR SC,RW');
      assert.ok(await vscode.workspace.applyEdit(edit));
      await waitForLines(systemUri, system ? [] : [5]);
      assert.equal((await delaySuggestions()).length, system ? 1 : 0);
    }
    await systemDocument.save();
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(systemUri.fsPath);
    checks.push('DELAY diagnostics and completion follow live SY system-job attributes');
    const waitUri = vscode.Uri.file(path.join(robotOne, 'WAITTEST.JBI'));
    await fs.writeFile(waitUri.fsPath, '/JOB\n//NAME WAITTEST\n//INST\nNOP\nWAIT IN#(148)OFF\nEND\n');
    const waitDocument = await vscode.workspace.openTextDocument(waitUri);
    await vscode.window.showTextDocument(waitDocument);
    const waitErrors = () => vscode.languages.getDiagnostics(waitUri).filter(item => item.code === 'inform-condition-syntax');
    const waitDeadline = Date.now() + 5000;
    while (!waitErrors().length && Date.now() < waitDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(waitErrors().length, 1);
    assert.equal(waitErrors()[0].severity, vscode.DiagnosticSeverity.Error);
    assert.equal(waitDocument.getText(waitErrors()[0].range), 'OFF');
    const fixWait = new vscode.WorkspaceEdit();
    fixWait.insert(waitUri, new vscode.Position(4, 13), '=');
    assert.ok(await vscode.workspace.applyEdit(fixWait));
    const waitFixedDeadline = Date.now() + 5000;
    while (waitErrors().length && Date.now() < waitFixedDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(waitErrors(), []);
    await waitDocument.save();
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(waitUri.fsPath);
    checks.push('WAIT missing equals sign is an error and clears after correction');
    const conditionUri = vscode.Uri.file(path.join(robotOne, 'CONDITION.JBI'));
    await fs.writeFile(conditionUri.fsPath, '/JOB\n//NAME CONDITION\n//INST\nNOP\nIFTHENEXP B020 1\nENDIF\nEND\n');
    const conditionDocument = await vscode.workspace.openTextDocument(conditionUri);
    await vscode.window.showTextDocument(conditionDocument);
    const conditionErrors = () => vscode.languages.getDiagnostics(conditionUri).filter(item => item.code === 'inform-condition-syntax');
    const conditionDeadline = Date.now() + 5000;
    while (!conditionErrors().length && Date.now() < conditionDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(conditionErrors().length, 1);
    assert.equal(conditionErrors()[0].severity, vscode.DiagnosticSeverity.Error);
    assert.equal(conditionErrors()[0].range.start.line, 4);
    assert.equal(conditionDocument.getText(conditionErrors()[0].range), '1');
    const conditionEdit = new vscode.WorkspaceEdit();
    conditionEdit.replace(conditionUri, new vscode.Range(4, 0, 4, conditionDocument.lineAt(4).text.length), 'IFTHENEXP B020=1');
    assert.ok(await vscode.workspace.applyEdit(conditionEdit));
    const correctedDeadline = Date.now() + 5000;
    while (conditionErrors().length && Date.now() < correctedDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(conditionErrors(), []);
    const whileEdit = new vscode.WorkspaceEdit();
    whileEdit.replace(conditionUri, new vscode.Range(4, 0, 6, 0), 'WHILE IN#(137)=OFF ANDEXP IN#(138)=OFF\n\t TIMER T=0.050\nENDWHILE\n');
    assert.ok(await vscode.workspace.applyEdit(whileEdit));
    const externalErrors = () => vscode.languages.getDiagnostics(conditionUri).filter(item => item.code === 'external-instruction-form');
    const whileDeadline = Date.now() + 5000;
    while (!externalErrors().length && Date.now() < whileDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(externalErrors().length, 1);
    assert.equal(externalErrors()[0].severity, vscode.DiagnosticSeverity.Error);
    assert.equal(conditionDocument.getText(externalErrors()[0].range), 'WHILE');
    assert.match(externalErrors()[0].message, /WHILEEXP/);
    const whileCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', conditionUri, new vscode.Position(4, 0));
    for (const word of ['WHILE', 'IFTHEN', 'ELSEIF']) assert.ok(!whileCompletions.items.some(item => item.label === word && item.kind === vscode.CompletionItemKind.Keyword));
    for (const word of ['WHILEEXP', 'IFTHENEXP', 'ELSEIFEXP']) assert.ok(whileCompletions.items.some(item => item.label === word));
    const whileCorrection = new vscode.WorkspaceEdit();
    whileCorrection.replace(conditionUri, new vscode.Range(4, 0, 4, 5), 'WHILEEXP');
    assert.ok(await vscode.workspace.applyEdit(whileCorrection));
    const whileCorrectedDeadline = Date.now() + 5000;
    while (externalErrors().length && Date.now() < whileCorrectedDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(externalErrors(), []);
    checks.push('WHILE requires WHILEEXP in JBI; pendant forms are excluded from command suggestions');
    await conditionDocument.save();
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(conditionUri.fsPath);
    checks.push('missing condition operator is an editor error and clears immediately after correction');
    {
    const syntaxUri = vscode.Uri.file(path.join(robotOne, 'OPERANDS.JBI'));
    const syntaxJob = body => '/JOB\n//NAME OPERANDS\n//INST\nNOP\n' + body + '\nEND\n';
    await fs.writeFile(syntaxUri.fsPath, syntaxJob('NOT B000'));
    const syntaxDocument = await vscode.workspace.openTextDocument(syntaxUri);
    await vscode.window.showTextDocument(syntaxDocument);
    const syntaxErrors = () => vscode.languages.getDiagnostics(syntaxUri).filter(item => item.severity === vscode.DiagnosticSeverity.Error);
    const replaceSyntax = async (body, localHeader) => {
      const edit = new vscode.WorkspaceEdit();
      const text = localHeader ? syntaxJob(body).replace('NOP\n', localHeader + '\nNOP\n') : syntaxJob(body);
      edit.replace(syntaxUri, new vscode.Range(syntaxDocument.positionAt(0), syntaxDocument.positionAt(syntaxDocument.getText().length)), text);
      assert.ok(await vscode.workspace.applyEdit(edit));
    };
    for (const [broken, corrected] of [
      ['NOT B000', 'NOT B000 255'],
      ['CALL JOB:TEST ARGFB032 ARGF', 'CALL JOB:TEST ARGFB032 ARGF2'],
      ['SETREG MREG#(1) LOW R000', 'SETREG MREG#(1) LOW I000'],
      ['PAUSE IF B000 1', 'PAUSE IF B000=1'],
      ['WAIT FOR(IN#(1)ON)', 'WAIT FOR(IN#(1)=ON)'],
      ['MOVJ P001 VJ=20 PL=1.5', 'MOVJ P001 VJ=20 PL=1'],
      ['FOR I000=1 TO 2\nNEXT', 'FOR I000=1 TO 2\nNEXT I000']
    ]) {
      await replaceSyntax(broken);
      let deadline = Date.now() + 5000;
      while (!syntaxErrors().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.ok(syntaxErrors().length, broken);
      await replaceSyntax(corrected + '\nMSG "JUMP *MISSING"');
      deadline = Date.now() + 5000;
      while (syntaxErrors().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.deepEqual(syntaxErrors(), [], corrected);
    }
    for (const sample of require('./fixtures/controller-export-regressions.json')) {
      // Reuse an existing target in the synthetic project for the CALL example.
      const body = sample.text.slice(sample.text.indexOf('NOP\n') + 4, sample.text.lastIndexOf('END\n')).replace('JOB:FC_MODULO', 'JOB:TEST');
      await replaceSyntax('NOT B000');
      let deadline = Date.now() + 5000;
      while (!syntaxErrors().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.ok(syntaxErrors().length);
      await replaceSyntax(body.trimEnd(), sample.text.match(/^\/\/\/LVARS[^\n]*/m)?.[0]);
      deadline = Date.now() + 5000;
      const issues = () => vscode.languages.getDiagnostics(syntaxUri).filter(item => item.severity <= vscode.DiagnosticSeverity.Warning);
      while (issues().length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      assert.deepEqual(issues(), [], sample.name);
    }
    const optionCompletions = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', syntaxUri, new vscode.Position(4, 0));
    for (const name of ['OPTON', 'OPTOF']) {
      const item = optionCompletions.items.find(item => item.label === name);
      assert.ok(item, name);
      assert.ok(item.documentation.value.includes('Yaskawa-Job'), name);
      assert.ok(!item.documentation.value.includes('undefined'), name);
    }
    await replaceSyntax('OPTON FUNC=203 PRM1=1');
    const optionHover = await vscode.commands.executeCommand('vscode.executeHoverProvider', syntaxUri, new vscode.Position(4, 2));
    assert.ok(optionHover.some(hover => hover.contents.some(content => content.value.includes('FUNC=203 PRM1=1'))));
    checks.push('controller CALL constants, SET spacing and OPTON/OPTOF exports have no editor errors or warnings; option completion and hover show job evidence');
    await syntaxDocument.save();
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(syntaxUri.fsPath);
    checks.push('typed operands, SETREG LOW, attached conditions, motion tags and NEXT counters refresh in the live editor; quoted JUMP remains text');
    }
    const formatUri = vscode.Uri.file(path.join(robotOne, 'FORMAT.JBI'));
    await fs.writeFile(formatUri.fsPath, '/JOB\n//NAME FORMAT\n//INST\nNOP\nIFTHENEXP B000=ON\n    SET\tS000  "two  spaces"\nENDIF\nEND\n');
    const formatDocument = await vscode.workspace.openTextDocument(formatUri);
    const formatEditor = await vscode.window.showTextDocument(formatDocument);
    formatEditor.options = { tabSize: 8, insertSpaces: true };
    const whitespaceWarnings = () => vscode.languages.getDiagnostics(formatUri).filter(item => ['inform-indentation', 'inform-spacing'].includes(item.code));
    const whitespaceDeadline = Date.now() + 5000;
    while (whitespaceWarnings().length !== 2 && Date.now() < whitespaceDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(whitespaceWarnings().length, 2);
    assert.ok(whitespaceWarnings().every(item => item.severity === vscode.DiagnosticSeverity.Warning));
    // Exercise the user-facing action, which applies both text and EOL edits.
    // The executeFormatDocumentProvider command cannot round-trip an EOL edit.
    await vscode.commands.executeCommand('editor.action.formatDocument');
    assert.ok(formatDocument.getText().includes('\r\n\t SET S000  "two  spaces"\r\n'));
    const formattedDeadline = Date.now() + 5000;
    while (whitespaceWarnings().length && Date.now() < formattedDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(whitespaceWarnings(), []);
    const formattedVersion = formatDocument.version;
    formatEditor.options = { tabSize: 2, insertSpaces: false };
    await vscode.commands.executeCommand('editor.action.formatDocument');
    assert.equal(formatDocument.version, formattedVersion);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await fs.unlink(formatUri.fsPath);
    checks.push('whitespace warnings and document formatting agree; tabs are exact and string spaces are preserved');
    await fs.writeFile(path.join(robotOne, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(17)': 'Robot One Start', 'OT#(5)': 'Robot One Output' } }));
    await fs.writeFile(path.join(robotTwo, '.inform-symbols.json'), JSON.stringify({ signals: { 'IN#(17)': 'Robot Two Start' } }));
    const robotLadder = vscode.Uri.file(path.join(robotOne, 'CIOPRG.LST'));
    await fs.writeFile(robotLadder.fsPath, '/CIOPRG YBS\r\nPART 1\r\nSTR #80011\r\nOUT #70025\r\nPART 2\r\nSTR #00030\r\nOUT #10014\r\nEND\r\n');
    const scope = extensionModule.require('./studio-scope');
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
      assert.equal((await client.listTools()).tools.length, extensionModule.require('./mcp-contract').TOOLS.length);
      const info = await client.callTool({ name: 'project_info' }); assert.ok(!info.isError, JSON.stringify(info)); assert.equal(JSON.parse(info.content[0].text).devices.length, 2);
      const model = await client.callTool({ name: 'robot_model', arguments: { deviceId: currentProject.activeId } }); assert.ok(!model.isError, JSON.stringify(model)); assert.equal(JSON.parse(model.content[0].text).name, 'motoman_hc20');
      const hiddenView = await client.callTool({ name: 'viewer_scene', arguments: { deviceId: currentProject.activeId } });
      assert.equal(hiddenView.isError, true); assert.match(hiddenView.content[0].text, /sichtbar öffnen/);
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
