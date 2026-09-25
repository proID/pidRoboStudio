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
