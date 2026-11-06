'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/regions');
const { localFiles, StudioProject } = require('../src/studio-project');
const { exportArchive, importArchive } = require('../src/studio-store');
const text = 'HEADER\nNOP\nSET I000 1\nSET I001 2\nEND';
const region = core.anchor({ id:'one', name:'Berechnung', start:2, end:3, stale:false },text);
const change = (sl,sc,el,ec,value,offset=0,length=0) => ({range:{start:{line:sl,character:sc},end:{line:el,character:ec}},text:value,rangeOffset:offset,rangeLength:length});
test('anchors relocate, normalize CRLF and refuse ambiguous or changed blocks', () => {
 const data=core.serialize([region],text);
 assert.equal(core.resolve(data, 'INSERT\n'+text)[0].start,3);
 assert.equal(core.resolve(data,text.replaceAll('\n','\r\n'))[0].start,2);
 assert.equal(core.resolve(data,text+'\nEXTRA\n'+text+'\nEXTRA')[0].stale,true);
 assert.equal(core.resolve(data,text.replace('SET I000 1','SET I000 9'))[0].stale,true);
 assert.throws(()=>core.validate({...data,version:2}));
 assert.throws(()=>core.validate({...data,regions:[region,region]}));
});
test('live edits shift boundaries and expand interior; deleted boundaries become stale',()=>{
 const shifted=core.track([region],[change(2,0,2,0,'NEW\n')],text.replace('SET I000','NEW\nSET I000'))[0];
 assert.deepEqual([shifted.start,shifted.end,shifted.stale],[3,4,false]);
 const expanded=core.track([region],[change(2,10,2,10,'\nNEW')],text.replace('SET I000 1','SET I000 1\nNEW'))[0];
 assert.deepEqual([expanded.start,expanded.end],[2,4]);
 assert.equal(core.track([region],[change(1,0,3,4,'',0,20)],'HEADER\nI001 2\nEND')[0].stale,true);
});
test('nested ranges coexist and custom ranges suppress crossing automatic folds',()=>{
 const outer={start:1,end:8}, inner={start:3,end:5};
 assert.equal(core.conflicts(outer,inner),false);
 assert.equal(core.conflicts(outer,{start:7,end:10}),true);
 assert.equal(core.conflicts(outer,{start:1,end:3}),true);
 assert.deepEqual(core.mergedRanges([{start:0,end:4},{start:3,end:4}], [outer,inner]).map(r=>[r.start,r.end]),[[1,8],[3,5]]);
});
test('regions are excluded from robot files and survive project archive roundtrip without changing JBI bytes',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'inform-regions-')); t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.mkdir(path.join(root,'project'));
 const project=new StudioProject(); await project.create(path.join(root,'project'),'Regions');
 await project.saveDevice({id:'r1',name:'Robot',host:'127.0.0.1',profile:'yrc1000micro',readOnly:true});
 const file=path.join(project.folder(),'MAIN.JBI'), bytes=Buffer.from(text.replaceAll('\n','\r\n'),'ascii');
 await fs.writeFile(file,bytes); await fs.writeFile(core.sidecar(file),JSON.stringify(core.serialize([region],text)));
 assert.deepEqual([...(await localFiles(project.folder())).keys()],['MAIN.JBI']);
 const archive=path.join(root,'regions.pidarchive'); await exportArchive(project,archive);
 const target=path.join(root,'restored'); await importArchive(archive,target);
 const restored=path.join(target,path.relative(project.root,file));
 assert.deepEqual(await fs.readFile(restored),bytes);
 assert.deepEqual(JSON.parse(await fs.readFile(core.sidecar(restored),'utf8')).regions,[region]);
 assert.deepEqual(await fs.readFile(file),bytes);
});

test('whole-document save edits preserve regions below a changed header',()=>{
 const updated=text.replace('HEADER','HEADER UPDATED');
 const changes=core.effectiveChanges(text,updated,[change(0,0,4,3,updated,0,text.length)]);
 const result=core.track([region],changes,updated)[0];
 assert.deepEqual([result.start,result.end,result.stale],[2,3,false]);
});

async function editorFixture(t) {
 const sync=require('node:fs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'region-editor-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'MAIN.JBI');await fs.writeFile(file,text);
 const events={},commands={},errors=[],names=[],picks=[];let provider;
 const disposable={dispose(){}};
 const event=name=>fn=>{events[name]=fn;return disposable;};
 class Range {constructor(sl,sc,el,ec){this.start={line:sl,character:sc};this.end={line:el,character:ec};}}
 class Emitter {event=()=>disposable;fire(){}dispose(){}}
 const uri={scheme:'file',fsPath:file,toString:()=>file};
 const doc={uri,languageId:'yaskawa-inform',isDirty:false,isClosed:false,version:1,value:text,getText(){return this.value;},get lineCount(){return core.normalized(this.value).split('\n').length;}};
 const editor={document:doc,selection:new Range(2,0,4,0),setDecorations(){}};
 const vscode={Range,EventEmitter:Emitter,ThemeColor:class {},Diagnostic:class {constructor(range,message){this.message=message;}},DiagnosticSeverity:{Warning:1},FoldingRange:class {constructor(start,end){this.start=start;this.end=end;}},FoldingRangeKind:{Region:'region'},
 commands:{registerCommand:(id,fn)=>{commands[id]=fn;return disposable;}},
 languages:{createDiagnosticCollection:()=>({set(){},delete(){},dispose(){}}),registerFoldingRangeProvider:(selector,p)=>{provider=p;return disposable;}},
 window:{activeTextEditor:editor,visibleTextEditors:[editor],createTextEditorDecorationType:()=>disposable,onDidChangeVisibleTextEditors:event('visible'),showInputBox:async()=>names.shift(),showQuickPick:async options=>options[picks.shift()??0],showInformationMessage:async()=>{},showErrorMessage:async message=>errors.push(message)},
 workspace:{isTrusted:true,textDocuments:[doc],onDidOpenTextDocument:event('open'),onDidChangeTextDocument:event('change'),onDidSaveTextDocument:event('save'),onDidCloseTextDocument:event('close'),createFileSystemWatcher:()=>({dispose(){},onDidChange:event('metadata'),onDidCreate:event('created'),onDidDelete:event('deleted')})}};
 require('../src/region-editor').registerRegions({subscriptions:[]},vscode,{});
 return {file,doc,editor,errors,names,picks,events,vscode,run:action=>commands['inform.regions.'+action](),folds:()=>provider.provideFoldingRanges(doc),metadata:()=>JSON.parse(sync.readFileSync(core.sidecar(file),'utf8'))};
}
test('commands add, cancel, rename, reject crossing, reassign and remove without writing JBI',async t=>{
 const h=await editorFixture(t);const bytes=await fs.readFile(h.file);
 h.names.push(undefined);await h.run('add');await assert.rejects(fs.stat(core.sidecar(h.file)),{code:'ENOENT'});
 h.names.push('Berechnung');await h.run('add');assert.equal(h.metadata().regions[0].name,'Berechnung');assert.equal(h.folds()[0].start,2);
 h.names.push('Neu');await h.run('rename');assert.equal(h.metadata().regions[0].name,'Neu');
 h.editor.selection.start.line=1;h.editor.selection.end.line=3;h.names.push('Crossing');await h.run('add');assert.match(h.errors.pop(),/überschneiden/);assert.equal(h.metadata().regions.length,1);
 await h.run('reassign');assert.equal(h.metadata().regions[0].start,1);
 await h.run('remove');assert.equal(h.metadata().regions.length,0);
 assert.deepEqual(await fs.readFile(h.file),bytes);assert.deepEqual(h.errors,[]);
});
test('first local edit before dirty notification tracks; undo/redo and save persist only metadata',async t=>{
 const h=await editorFixture(t);h.names.push('Region');await h.run('add');
 h.doc.value=text.replace('SET I000','NEW\nSET I000');h.doc.version++;
 h.events.change({document:h.doc,contentChanges:[change(2,0,2,0,'NEW\n')]});h.doc.isDirty=true;
 assert.equal(h.folds()[0].start,3);assert.equal(h.metadata().regions[0].start,2);
 h.doc.value=text;h.events.change({document:h.doc,contentChanges:[change(2,0,3,0,'',0,4)]});assert.equal(h.folds()[0].start,2);
 h.doc.value=text.replace('SET I000','NEW\nSET I000');h.events.change({document:h.doc,contentChanges:[change(2,0,2,0,'NEW\n')]});assert.equal(h.folds()[0].start,3);
 await fs.writeFile(h.file,h.doc.value);h.doc.isDirty=false;h.events.save(h.doc);assert.equal(h.metadata().regions[0].start,3);assert.deepEqual(h.errors,[]);
});
test('external metadata conflicts and dirty jobs cannot be overwritten by commands',async t=>{
 const h=await editorFixture(t);h.names.push('Region');await h.run('add');
 const external=JSON.stringify({...h.metadata(),regions:[]});await fs.writeFile(core.sidecar(h.file),external);
 h.names.push('Changed');await h.run('rename');assert.match(h.errors.pop(),/extern geändert/);assert.equal(await fs.readFile(core.sidecar(h.file),'utf8'),external);
 h.doc.isDirty=true;await h.run('remove');assert.match(h.errors.pop(),/zuerst speichern/);
});
test('malformed metadata is retained; automatic folding remains available',async t=>{
 const h=await editorFixture(t);await fs.writeFile(core.sidecar(h.file),'{invalid');h.events.metadata({fsPath:core.sidecar(h.file)});
 h.names.push('No overwrite');await h.run('add');assert.equal(h.errors.length,1);assert.equal(await fs.readFile(core.sidecar(h.file),'utf8'),'{invalid');assert.deepEqual(h.folds(),[]);
});
