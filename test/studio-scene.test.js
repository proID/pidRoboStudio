'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {placement,validateMeshes,convertStep,importStep,readScene,updateModel}=require('../src/studio-scene');
const triangle=[{positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]}];
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-scene-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const file=path.join(root,'tool.STEP');await fs.writeFile(file,'test original');return {root,file};}
test('STEP converter reads a real model and converts millimeters to meters',async()=>{
 const bytes=await fs.readFile(path.join(__dirname,'../node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp'));
 const meshes=await convertStep(bytes);assert.equal(meshes.length,1);assert.ok(meshes[0].indices.length>=36);
 const p=meshes[0].positions;const spans=[0,1,2].map(axis=>{const v=p.filter((_,i)=>i%3===axis);return Math.max(...v)-Math.min(...v);});
 for(const span of spans)assert.ok(Math.abs(span-0.3)<1e-5,'300mm cube in meters: '+span);
 await assert.rejects(convertStep(Buffer.from('not STEP')));
});
test('scene imports preserve original bytes and persist model placement, visibility and removal',async t=>{
 const {root,file}=await fixture(t);const id=await importStep(file,root,async()=>triangle);await updateModel(root,id,{position:[100,200,300],rotation:[10,20,30],scale:2,anchor:'link:tool0',visible:false});
 const data=await readScene(root);assert.equal(data.models.length,1);assert.deepEqual(data.models[0].position,[100,200,300]);assert.equal(data.models[0].anchor,'link:tool0');assert.equal(data.models[0].visible,false);assert.equal(data.models[0].scale,2);assert.deepEqual(data.models[0].meshes,triangle);
 assert.equal(await fs.readFile(path.join(root,'.robot-scene',id+'.step'),'utf8'),'test original');
 await assert.rejects(updateModel(root,id,{scale:0}));assert.equal((await readScene(root)).models[0].scale,2);
 await updateModel(root,id,{remove:true});assert.equal((await readScene(root)).models.length,0);assert.equal(await fs.readFile(file,'utf8'),'test original');
});
test('invalid geometry, transforms, extensions and manifest paths are rejected',async t=>{
 for(const bad of [{scale:0},{position:[1,NaN,0]},{rotation:[1,2]},{visible:1},{anchor:42}])assert.throws(()=>placement(bad));
 for(const meshes of [[],[null],[{positions:[0,0,0],indices:[0,1,2]}],[{...triangle[0],color:[NaN,0,0]}]])assert.throws(()=>validateMeshes(meshes));
 const {root,file}=await fixture(t);await assert.rejects(importStep(file+'.txt',root));await assert.rejects(importStep(file,root,async()=>[{positions:[NaN,0,0],indices:[0,0,0]}]));assert.equal((await readScene(root)).models.length,0);
 await fs.writeFile(path.join(root,'.robot-scene','scene.json'),JSON.stringify({version:1,models:[{id:'../../outside',name:'bad'}]}));await assert.rejects(readScene(root));
});

test('cancelling STEP conversion terminates its worker and never adds a partial model',async t=>{
 const {root,file}=await fixture(t),controller=new AbortController();
 const pending=convertStep(Buffer.alloc(1024),controller.signal);controller.abort();await assert.rejects(pending,/abgebrochen/);
 let release;const next=new AbortController();const importing=importStep(file,root,()=>new Promise(r=>{release=r;}),next.signal);while(!release)await new Promise(r=>setImmediate(r));next.abort();release(triangle);await assert.rejects(importing);assert.equal((await readScene(root)).models.length,0);
});

// Exercise the scene editor against real Three.js objects without requiring WebGL.
async function sceneEditor(t,items){
 const THREE=await import('three'),vm=require('node:vm');
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.value='';}
  set value(value){this._value=String(value);}get value(){return this._value;}
  setAttribute(name,value){this.attributes[name]=value;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}}
  replaceChildren(...nodes){for(const child of [...this.children])child.remove();this.append(...nodes);}
 }
 const source=await fs.readFile(path.join(__dirname,'../frontend/scene-view.js'),'utf8');
 const compiled=require('esbuild').transformSync(source,{format:'cjs'}).code,module={exports:{}};
 const viewerMcp=await import('../frontend/viewer-mcp.mjs');
 vm.runInNewContext(compiled,{module,require:name=>name==='three'?THREE:name==='./viewer-mcp.mjs'?viewerMcp:require(name),document:{createElement:tag=>new Element(tag)}});
 const scene=new THREE.Scene(),robot=new THREE.Group(),tool=new THREE.Group(),messages=[];let fits=0;
 robot.links={tool};robot.add(tool);scene.add(robot);
 const editor=module.exports.createSceneTools(scene,robot,{links:['tool']},(action,args)=>messages.push({action,...args}),()=>fits++);
 t.after(()=>editor.dispose());
 const model=(id,patch={})=>({id,name:id+'.STEP',position:[100,200,300],rotation:[0,0,0],scale:1,visible:true,anchor:'base',meshes:triangle,...patch});
 const initial={models:items||[model('part')]};editor.update(initial);
 const descendants=node=>[node,...node.children.flatMap(descendants)];
 const rows=()=>editor.root.children.find(n=>n.className==='scene-models').children;
 const input=(row,name)=>descendants(row).find(n=>n.attributes['aria-label']===name);
 const button=(row,name)=>row.children.find(n=>n.tag==='button'&&n.textContent===name);
 const group=()=>[...scene.children,...tool.children].find(n=>n.children.some(c=>c.isMesh));
 return {editor,initial,scene,tool,messages,model,rows,input,button,group,fits:()=>fits,change(row,name,value){const n=input(row,name);n.value=value;n.oninput();}};
}

test('MCP scene snapshots expose unsaved STEP placement and visibility without a save',async t=>{
 const ui=await sceneEditor(t),row=ui.rows()[0];
 ui.change(row,'X [mm]',450);ui.change(row,'Yaw [°]',30);ui.editor.setVisible('part',false);
 const item=ui.editor.snapshot()[0];assert.equal(item.position[0],450);assert.ok(Math.abs(item.rotation[2]-30)<1e-9);assert.equal(item.visible,false);assert.equal(item.anchor,'base');assert.equal(ui.messages.length,0);
 ui.editor.update({...ui.initial});assert.equal(ui.editor.snapshot()[0].visible,false);
 assert.throws(()=>ui.editor.setVisible('missing',true),/nicht geladen/);
});

test('STEP placement previews position, ZYX rotation, scale, anchor and visibility before saving',async t=>{
 const ui=await sceneEditor(t),row=ui.rows()[0],group=ui.group();
 ui.change(row,'X [mm]',450);ui.change(row,'Y [mm]',-250);ui.change(row,'Z [mm]',800);
 ui.change(row,'Roll [°]',90);ui.change(row,'Pitch [°]',30);ui.change(row,'Yaw [°]',-45);ui.change(row,'Skalierung',2);
 assert.deepEqual(group.position.toArray(),[0.45,-0.25,0.8]);
 assert.deepEqual(group.rotation.toArray(),[Math.PI/2,Math.PI/6,-Math.PI/4,'ZYX']);
 assert.deepEqual(group.scale.toArray(),[2,2,2]);
 const anchor=ui.input(row,'Modellbezug');anchor.value='link:tool';anchor.onchange();assert.equal(group.parent,ui.tool);
 const visible=row.children.find(n=>n.tag==='label').children[0];visible.checked=false;visible.onchange();assert.equal(group.visible,false);
 assert.equal(ui.messages.length,0);assert.equal(ui.fits(),1);assert.deepEqual(ui.initial.models[0].position,[100,200,300]);
 ui.button(row,'Platzierung speichern').onclick();assert.equal(ui.messages.length,1);assert.equal(ui.messages[0].change.position[0],450);assert.equal(ui.messages[0].change.anchor,'link:tool');
});

test('STEP save and scene refresh preserve camera, open editor and newer local edits',async t=>{
 const ui=await sceneEditor(t),row=ui.rows()[0];row.open=true;
 ui.change(row,'X [mm]',450);ui.button(row,'Platzierung speichern').onclick();
 const saved=JSON.parse(JSON.stringify(ui.messages[0].change));
 ui.change(row,'X [mm]',700);
 ui.editor.update({models:[ui.model('part',saved),ui.model('other')]});
 assert.equal(ui.rows()[0],row);assert.equal(row.open,true);assert.equal(ui.input(row,'X [mm]').value,'700');assert.equal(ui.group().position.x,0.7);assert.equal(ui.fits(),1);
 ui.editor.update({models:[ui.model('part',{...saved,position:[450,600,300]}),ui.model('other',{scale:2})]});
 assert.equal(ui.input(row,'X [mm]').value,'700');assert.equal(ui.input(row,'Y [mm]').value,'600');assert.equal(ui.group().position.x,0.7);assert.equal(ui.fits(),1);
});

test('incomplete or invalid STEP inputs keep the last valid preview and cannot be saved',async t=>{
 const ui=await sceneEditor(t),row=ui.rows()[0];ui.change(row,'X [mm]',500);
 for(const [name,value]of [['X [mm]',''],['Skalierung','0'],['Skalierung','1001']]){
  ui.change(row,name,value);ui.button(row,'Platzierung speichern').onclick();
  assert.equal(ui.group().position.x,0.5);assert.equal(ui.group().scale.x,1);assert.equal(ui.messages.length,0);
  assert.ok(row.children.at(-1).textContent);
  ui.editor.update({models:[ui.model('part')]});assert.equal(ui.group().position.x,0.5);
  ui.change(row,name,name==='X [mm]'?500:1);
 }
 assert.equal(row.children.at(-1).textContent,'');assert.equal(ui.fits(),1);
});

test('reverting an edit while STEP saving is pending preserves the newer local placement',async t=>{
 const ui=await sceneEditor(t),row=ui.rows()[0],anchor=ui.input(row,'Modellbezug'),visible=row.children.find(n=>n.tag==='label').children[0];
 ui.change(row,'X [mm]',450);anchor.value='link:tool';anchor.onchange();visible.checked=false;visible.onchange();
 ui.button(row,'Platzierung speichern').onclick();const saved=JSON.parse(JSON.stringify(ui.messages[0].change));
 ui.change(row,'X [mm]',100);anchor.value='base';anchor.onchange();visible.checked=true;visible.onchange();
 ui.editor.update({models:[ui.model('part',saved)]});
 assert.equal(ui.input(row,'X [mm]').value,'100');assert.equal(anchor.value,'base');assert.equal(visible.checked,true);
 assert.equal(ui.group().position.x,0.1);assert.equal(ui.group().parent,ui.scene);assert.equal(ui.group().visible,true);assert.equal(ui.fits(),1);
});

test('STEP removal disposes geometry and retains other model drafts without fitting the view',async t=>{
 const ui=await sceneEditor(t);ui.editor.update({models:[ui.model('part'),ui.model('other')]});
 const row=ui.rows()[1],group=ui.group();let disposed=0;group.children[0].geometry.addEventListener('dispose',()=>disposed++);
 ui.change(row,'X [mm]',900);ui.editor.update({models:[ui.model('other')]});
 assert.equal(disposed,1);assert.equal(ui.rows()[0],row);assert.equal(ui.group().position.x,0.9);assert.equal(ui.fits(),1);
 ui.editor.update({models:[]});assert.equal(ui.group(),undefined);assert.match(ui.rows()[0].textContent,/Noch keine STEP/);
});

async function projectFixture(t){
 const {root,file}=await fixture(t),{StudioProject}=require('../src/studio-project');
 const devices=[1,2,3].map(n=>({id:'r'+n,name:'Roboter '+n,host:'192.0.2.'+n,profile:'yrc1000micro',folder:'Robots/R'+n+'/Data'}));
 await fs.writeFile(path.join(root,'proinform.project.json'),JSON.stringify({version:1,name:'Anlage',devices}));
 for(const d of devices)await fs.mkdir(path.join(root,d.folder),{recursive:true});const project=new StudioProject();await project.open(root);
 const {importModel}=require('../src/robot-model'),demo=path.resolve(__dirname,'../resources/demo');
 for(const device of devices.slice(0,2))await importModel(path.join(demo,'robot.urdf'),demo,project.folder(device));
 return {root,file,project};
}
test('project scene adds independent robot models, persists basis poses across selection and preserves CAD',async t=>{
 const {project,file}=await projectFixture(t),{readProjectScene,updateProjectRobot,addProjectRobots}=require('../src/studio-scene');
 let scene=await readProjectScene(project);assert.deepEqual(scene.robots.map(r=>r.included),[true,false,false]);assert.ok(scene.robots[0].model);
 const id=await importStep(file,project.root,async()=>triangle);
 await updateProjectRobot(project,'r2',{included:true,position:[1800,-350,90],rotation:[0,20,90]});
 scene=await readProjectScene(project);assert.equal(scene.robots[0].included,true);assert.notEqual(scene.robots[0].model.id,scene.robots[1].model.id);assert.equal(scene.models[0].id,id);
 project.select('r2');scene=await readProjectScene(project);assert.deepEqual(scene.robots[1].position,[1800,-350,90]);assert.deepEqual(scene.robots[1].rotation,[0,20,90]);
 await addProjectRobots(project);scene=await readProjectScene(project);assert.ok(scene.robots.every(r=>r.included));assert.match(scene.robots[2].error,/Kein Robotermodell/);assert.deepEqual(scene.robots[1].position,[1800,-350,90]);
 await updateProjectRobot(project,'r1',{included:false});await project.open(project.root);scene=await readProjectScene(project);assert.equal(scene.robots[0].included,false);assert.equal(scene.models.length,1);
 for(const change of [{included:1},{position:[NaN,0,0]},{rotation:[0,0,Infinity]}])await assert.rejects(updateProjectRobot(project,'r2',change));
 await assert.rejects(updateProjectRobot(project,'outsider',{included:true}),/gehört nicht/);assert.deepEqual((await readProjectScene(project)).robots[1].position,[1800,-350,90]);
});
test('project and device STEP originals, meshes and robot placements survive an archive round trip',async t=>{
 const {project,file,root}=await projectFixture(t),{updateProjectRobot,readProjectScene}=require('../src/studio-scene'),{exportArchive,importArchive}=require('../src/studio-store');
 const plant=await importStep(file,root,async()=>triangle),tool=await importStep(file,project.folder(),async()=>triangle);
 await updateProjectRobot(project,'r1',{position:[850,200,0],rotation:[0,0,180]});
 const archive=path.join(root,'archive.gz'),destination=path.join(root,'restored');await exportArchive(project,archive);const result=await importArchive(archive,destination);
 assert.ok(result.files.some(f=>f.path==='.robot-scene/'+plant+'.step'));assert.ok(result.files.some(f=>f.path.endsWith(tool+'.json')));
 await project.open(destination);assert.deepEqual((await readProjectScene(project)).robots[0].position,[850,200,0]);assert.deepEqual((await readScene(project.folder())).models[0].meshes,triangle);
 assert.equal(await fs.readFile(path.join(destination,'.robot-scene',plant+'.step'),'utf8'),'test original');
});
test('malformed project robot records are rejected before loading models',async t=>{
 const {project,root}=await projectFixture(t),{readProjectScene}=require('../src/studio-scene');await readProjectScene(project);
 for(const robots of [[{id:'../bad',included:true}],[{id:'r1',included:1}],[{id:'r1',included:true},{id:'r1',included:false}],[{id:'r1',included:true,position:[1,2]}]]){
  await fs.writeFile(path.join(root,'.robot-scene/scene.json'),JSON.stringify({version:1,models:[],robots}));await assert.rejects(readProjectScene(project));
 }
});
async function projectEditor(t){
 const THREE=await import('three'),vm=require('node:vm');
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.value='';}
  set value(value){this._value=String(value);}get value(){return this._value;}
  setAttribute(name,value){this.attributes[name]=value;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}}
 }
 const compiled=require('esbuild').transformSync(await fs.readFile(path.join(__dirname,'../frontend/project-robots.js'),'utf8'),{format:'cjs'}).code,module={exports:{}};
 vm.runInNewContext(compiled,{module,require:()=>THREE,document:{createElement:tag=>new Element(tag)}});
 const scene=new THREE.Scene(),active=new THREE.Group(),mesh=()=>new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial());active.add(mesh());scene.add(active);
 let drag,attached,loads=0,disposals=0,fits=0;const messages=[];
 const editor=module.exports.createProjectRobots(scene,{id:'r1',group:active},()=>{loads++;const robot=new THREE.Group();robot.add(mesh());return {robot,dispose(){disposals++;robot.removeFromParent();}};},(action,args)=>messages.push({action,...args}),()=>fits++,{onChange(fn){drag=fn;},attach(group,mode){attached={group,mode};},detach(){attached=undefined;}});
 t.after(()=>editor.dispose());const item=(id,patch={})=>({id,name:id,included:true,position:[id==='r1'?0:2000,0,0],rotation:[0,0,0],model:{id:'model-'+id},...patch});
 const update=robots=>editor.update({models:[],robots});update([item('r1'),item('r2')]);
 const descendants=node=>[node,...node.children.flatMap(descendants)],row=id=>editor.root.children.find(n=>n.className==='scene-models').children.find(n=>n.children[0].textContent.startsWith(id));
 const input=(id,name)=>descendants(row(id)).find(n=>n.attributes['aria-label']===id+' '+name),button=(id,text)=>descendants(row(id)).find(n=>n.tag==='button'&&n.textContent===text);
 return {scene,active,editor,item,update,row,input,button,messages,drag:()=>drag(),attached:()=>attached,loads:()=>loads,disposals:()=>disposals,fits:()=>fits,change(id,name,value){const n=input(id,name);n.value=value;n.oninput();}};
}
test('robot placement previews and drag handles move one basis without moving the plant or other robots',async t=>{
 const ui=await projectEditor(t),plant=new (await import('three')).Group();ui.scene.add(plant);
 ui.change('r1','X [mm]',500);ui.change('r1','Yaw [°]',90);assert.equal(ui.active.position.x,0.5);assert.equal(ui.active.rotation.z,Math.PI/2);assert.equal(plant.position.x,0);assert.equal(ui.messages.length,0);
 ui.button('r2','Verschieben').onclick();const object=ui.attached().group;assert.equal(ui.attached().mode,'translate');object.position.set(3,0.2,0.8);ui.drag();
 assert.equal(ui.input('r2','X [mm]').value,'3000');assert.equal(ui.active.position.x,0.5);ui.button('r2','Drehen').onclick();assert.equal(ui.attached().mode,'rotate');object.rotation.set(0,0,Math.PI/4,'ZYX');ui.drag();
 ui.button('r2','Platzierung speichern').onclick();assert.equal(ui.messages[0].id,'r2');assert.deepEqual(Array.from(ui.messages[0].change.position),[3000,200,800]);assert.equal(ui.messages[0].change.rotation[2],45);assert.equal(ui.loads(),1);
});
test('robot saves retain camera, open rows, newer drafts and reject incomplete numbers',async t=>{
 const ui=await projectEditor(t),row=ui.row('r2');row.open=true;ui.change('r2','X [mm]',2700);ui.button('r2','Platzierung speichern').onclick();
 ui.change('r2','X [mm]',2900);ui.update([ui.item('r1'),ui.item('r2',{position:[2700,600,0]})]);assert.equal(ui.row('r2'),row);assert.equal(row.open,true);assert.equal(ui.input('r2','X [mm]').value,'2900');assert.equal(ui.input('r2','Y [mm]').value,'600');assert.equal(ui.fits(),0);assert.equal(ui.loads(),1);
 ui.button('r2','Verschieben').onclick();const group=ui.attached().group;ui.change('r2','X [mm]','');ui.button('r2','Platzierung speichern').onclick();assert.equal(ui.messages.length,1);assert.equal(group.position.x,2.9);
 ui.update([ui.item('r1'),ui.item('r2',{included:false})]);assert.equal(ui.attached(),undefined);assert.equal(ui.disposals(),1);assert.equal(ui.active.visible,true);
 ui.update([ui.item('r1',{included:false})]);assert.equal(ui.active.visible,false);assert.ok(ui.editor.bounds().isEmpty());
});

test('offline scene actions operate on project layouts without opening a robot connection',async t=>{
 const {project,root}=await projectFixture(t),messages=[],device=project.device(),{createRobotTools}=require('../src/studio-robot');
 const studio=createRobotTools({project,context:{extensionUri:{fsPath:path.resolve(__dirname,'..')}},vscode:{window:{}},session(){throw Error('Robot connection is forbidden');},busy:()=>true,publish(){},post:m=>messages.push(m)});t.after(()=>studio.dispose());
 assert.equal(await studio.handle({action:'robotProjectRobotsAdd'},device),'robot');assert.equal(messages.at(-1).type,'robotProjectScene');assert.ok(messages.at(-1).scene.robots.every(r=>r.included));
 assert.equal(await studio.handle({action:'robotProjectRobotUpdate',id:'r2',change:{position:[1200,0,0]},tab:'positions'},device),'positions');assert.equal(messages.at(-1).scene.robots[1].position[0],1200);
 const id=await importStep(path.join(root,'tool.STEP'),root,async()=>triangle);await studio.handle({action:'robotProjectSceneUpdate',id,change:{position:[500,100,0]}},device);assert.equal(messages.at(-1).scene.models[0].position[0],500);
 await assert.rejects(studio.handle({action:'robotProjectRobotUpdate',id:'outsider',change:{}},device),/gehört nicht/);
});

test('a damaged selected robot model does not block the plant and valid project robots',async t=>{
 const {project,root}=await projectFixture(t),messages=[],device=project.device();
 await fs.writeFile(path.join(project.folder(device),'.inform-studio/robot-model.json'),'{invalid model');
 const plant=await importStep(path.join(root,'tool.STEP'),root,async()=>triangle);
 await require('../src/studio-scene').addProjectRobots(project);
 const studio=require('../src/studio-robot').createRobotTools({project,context:{extensionUri:{fsPath:path.resolve(__dirname,'..')}},vscode:{window:{}},session(){throw Error('No robot connections');},busy:()=>true,publish(){},post:m=>messages.push(m)});t.after(()=>studio.dispose());
 await studio.handle({action:'robotLoad'},device);
 const model=messages.find(m=>m.type==='robotModel'),scene=messages.find(m=>m.type==='robotProjectScene').scene;
 assert.equal(model.model,undefined);assert.ok(model.error);assert.ok(scene.robots[0].error);assert.ok(scene.robots[1].model);assert.equal(scene.models[0].id,plant);
});
