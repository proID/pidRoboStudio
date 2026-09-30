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
 vm.runInNewContext(compiled,{module,require:name=>name==='three'?THREE:require(name),document:{createElement:tag=>new Element(tag)}});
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
