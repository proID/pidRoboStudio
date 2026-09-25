'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { address, pair, prepareRewire, applyRewire } = require('./rewire');

function createRewireUi({ vscode, project, dirty, snapshots, checkCurrent, preserveEditor = false }) {
  return async function run(device, initialAddress = '') {
    const root = project.folder(device), projectRoot = project.root;
    const from = await vscode.window.showInputBox({ title: `Umverdrahten · ${device.name}`, prompt: 'Bisherige globale Variable oder I/O-Adresse, z. B. B010 oder OT#(12)', value: initialAddress, validateInput: value => { try { address(value, device.profile); return undefined; } catch (error) { return error.message; } } });
    if (!from) return;
    const to = await vscode.window.showInputBox({ title: `Umverdrahten · ${device.name} · ${from}`, prompt: 'Neue, freie Adresse desselben Typs', validateInput: value => { try { pair(from, value, device.profile); return undefined; } catch (error) { return error.message; } } });
    if (!to) return;
    checkCurrent();
    const plan = await prepareRewire(root, from, to, { dirty, profile: device.profile, projectRoot, deviceId: device.id });
    checkCurrent();
    const summary = [
      `Umverdrahten · ${device.name}`, `${plan.from} → ${plan.to}`, `Geräteordner: ${root}`, '',
      `${plan.references} Jobverwendungen · ${plan.names} Namenszuordnungen · ${plan.changes.length} Dateien`, '',
      'Nur lokale Jobs, Anzeigenamen, passende Controller-Namensdatei und Watchliste.',
      'Gespeicherte Variablenwerte (z. B. VAR.DAT), Parameter, CIO-Logik, Kommentare und Texte bleiben unverändert.',
      'Sicherung vor der Übernahme. Anschließend Online/Offline vergleichen und den normalen geprüften Upload verwenden.',
      'Die lokale Prüfung bestätigt weder die freie Adresse auf der Steuerung noch sichere Roboterbewegung.', '',
      ...plan.changes.map(c => `${c.kind}: ${c.name} (${c.count})`), '',
      ...(plan.warnings.length ? ['Manuell zu prüfen:', ...plan.warnings] : ['Keine indirekten oder gruppierten Zugriffe der betroffenen Familie gefunden.'])
    ].join('\n');
    const key = crypto.randomUUID();
    const summaryUri = vscode.Uri.parse(`inform-snapshot:/${key}/Umverdrahten.txt`);
    snapshots.set(summaryUri.toString(), summary);
    const showSummary = () => vscode.workspace.openTextDocument(summaryUri).then(document => vscode.window.showTextDocument(document, { preview: true, ...(preserveEditor ? { viewColumn: vscode.ViewColumn.Beside } : {}) }));
    if (!preserveEditor) await showSummary();
    while (true) {
      checkCurrent();
      const choices = [
        ...(preserveEditor ? [{ label: 'Übersicht anzeigen', description: `${plan.references} Jobverwendungen · ${plan.names} Namen · ${plan.changes.length} Dateien`, detail: plan.warnings.length ? `${plan.warnings.length} Hinweise zu indirekten oder gruppierten Zugriffen` : 'Jobs und Namen lokal ändern; Variablenwerte bleiben unverändert.', summary: true }] : []),
        ...plan.changes.map(change => ({ label: path.basename(change.path), description: `${change.kind} · ${change.count} Änderung(en)`, detail: change.path, change })),
        { label: 'Lokal umverdrahten', description: `${plan.from} → ${plan.to} · ${plan.changes.length} Dateien`, apply: true },
        { label: 'Abbrechen', cancel: true }
      ];
      const choice = await vscode.window.showQuickPick(choices, { title: `Vorschau · ${device.name} · ${plan.from} → ${plan.to}`, placeHolder: 'Datei für den Vorher/Nachher-Vergleich auswählen oder Änderungen übernehmen', ignoreFocusOut: true });
      if (!choice || choice.cancel) return;
      if (choice.summary) { await showSummary(); continue; }
      if (choice.change) {
        const file = encodeURIComponent(path.basename(choice.change.path));
        const left = vscode.Uri.parse(`inform-snapshot:/${key}/${encodeURIComponent(choice.change.name)}/vorher/${file}`);
        const right = vscode.Uri.parse(`inform-snapshot:/${key}/${encodeURIComponent(choice.change.name)}/nachher/${file}`);
        snapshots.set(left.toString(), choice.change.before); snapshots.set(right.toString(), choice.change.after);
        await vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(choice.change.path)} · ${plan.from} → ${plan.to}`, { preview: true, ...(preserveEditor ? { viewColumn: vscode.ViewColumn.Beside } : {}) });
        continue;
      }
      const confirm = await vscode.window.showWarningMessage(`${device.name}: ${plan.from} auf ${plan.to} umverdrahten?`, { modal: true, detail: `${plan.changes.length} lokale Dateien ändern und vorher sichern. Variablenwerte bleiben unverändert. Kein automatischer Upload.${plan.warnings.length ? '\n\nIndirekte/gruppierte Zugriffe bleiben unverändert und müssen manuell geprüft werden:\n' + plan.warnings.join('\n') : ''}` }, 'Lokal umverdrahten');
      if (confirm !== 'Lokal umverdrahten') return;
      checkCurrent();
      const result = await applyRewire(plan, { dirty, checkCurrent });
      return { ...result, from: plan.from, to: plan.to, warnings: plan.warnings };
    }
  };
}
module.exports = { createRewireUi };
