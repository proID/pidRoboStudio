'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {StudioProject}=require('../src/studio-project');
const {readProjectScene,addProjectRobots,updateProjectRobot,importStep}=require('../src/studio-scene');
const triangle=[{positions:[0,0,0,1,0,0,0,1,0],indices:[0,1,2]}];
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-project-release-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const project=new StudioProject();await project.create(root,'Scene');
 for(const n of [1,2])await project.saveDevice({id:'r'+n,name:'Robot '+n,host:'192.0.2.'+n,profile:'yrc1000',folder:'robots/r'+n});
 const demo=path.resolve(__dirname,'../resources/demo');
 for(const device of project.data.devices)await require('../src/robot-model').importModel(path.join(demo,'robot.urdf'),demo,project.folder(device));
 project.select('r1');await addProjectRobots(project);
 const step=path.join(root,'tool.step');await fs.writeFile(step,'original');
 return {root,project,step};
}
test('secondary robots include their device STEP scene and keep valid URDF when a STEP manifest is corrupt',async t=>{
 const {project,step}=await fixture(t),folder=project.folder(project.device('r2'));
 const id=await importStep(step,folder,async()=>triangle);
 let scene=await readProjectScene(project);assert.equal(scene.robots[1].scene.models[0].id,id);assert.ok(scene.robots[1].model);assert.equal(scene.robots[0].scene,undefined);
 await fs.writeFile(path.join(folder,'.robot-scene','scene.json'),'broken JSON');
 scene=await readProjectScene(project);assert.ok(scene.robots[1].model);assert.equal(scene.robots[1].scene,undefined);assert.match(scene.robots[1].error,/STEP-Geometrie/);assert.ok(scene.robots[0].model);
});
test('including a robot added after scene materialization keeps its displayed 2 m spacing',async t=>{
 const {project}=await fixture(t);
 await project.saveDevice({id:'r3',name:'Robot 3',host:'192.0.2.3',profile:'yrc1000',folder:'robots/r3'});project.select('r1');
 const before=(await readProjectScene(project)).robots[2];assert.deepEqual(before.position,[4000,0,0]);assert.equal(before.included,false);
 await updateProjectRobot(project,'r3',{included:true});assert.deepEqual((await readProjectScene(project)).robots[2].position,before.position);
});
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.dataset={};this.style={};this.value='';}
 set value(v){this._value=String(v);}get value(){return this._value;}
 setAttribute(k,v){this.attributes[k]=v;}
 append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}}
 replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}
}
async function frontend(name,dependencies){
 dependencies['./viewer-mcp.mjs']=await import('../frontend/viewer-mcp.mjs');
 const source=await fs.readFile(path.join(__dirname,'../frontend',name),'utf8'),module={exports:{}};
 vm.runInNewContext(require('esbuild').transformSync(source,{format:'cjs'}).code,{module,require:n=>dependencies[n],document:{createElement:tag=>new Element(tag)},atob:s=>Buffer.from(s,'base64').toString('binary'),Blob,URL,TextDecoder});
 return module.exports;
}
async function editor(t){
 const THREE=await import('three'),sceneTools=await frontend('scene-view.js',{three:THREE}),projectTools=await frontend('project-robots.js',{three:THREE,'./scene-view.js':sceneTools});
 const scene=new THREE.Scene(),active=new THREE.Group();scene.add(active);
 let robot,onError,loaded,disposals=0;const item={id:'r2',name:'Second',included:true,position:[2000,1000,0],rotation:[0,0,90],model:{id:'second',links:['base','tool']},scene:{models:[
  {id:'base-part',name:'Base',position:[100,0,0],rotation:[0,0,0],scale:1,anchor:'base',visible:true,meshes:triangle},
  {id:'tool-part',name:'Tool',position:[0,0,200],rotation:[0,0,0],scale:1,anchor:'link:tool',visible:true,meshes:triangle}
 ]}};
 const ui=projectTools.createProjectRobots(scene,{id:'r1',group:active},(_model,_status,report)=>{
  robot=new THREE.Group();const tool=new THREE.Group();tool.position.set(1,0,0);robot.add(tool);robot.links={tool};onError=report;
  loaded={robot,errors:[],dispose(){disposals++;robot.removeFromParent();}};return loaded;
 },()=>{},()=>{});
 t.after(()=>ui.dispose());ui.update({robots:[item],models:[]});
 const descendants=n=>[n,...n.children.flatMap(descendants)],row=ui.root.children.find(n=>n.className==='scene-models').children[0];
 return {THREE,scene,ui,item,robot,row,loaded,report:message=>{loaded.errors.push(message);onError(message);},disposals:()=>disposals,geometry:()=>{const group=robot.parent;return group.children.find(n=>n!==robot&&n.children.some(child=>child.isMesh));},status:()=>row.children.at(-1).textContent,descendants};
}
test('project cubes include hidden robots, use distinct colors and place base/User Frame geometry once',async t=>{
 const THREE=await import('three'),kinematics=await import('../frontend/kinematics.mjs'),jog=await import('../frontend/model-jog.mjs');
 const {createProjectCubes}=await frontend('project-cubes.js',{three:THREE,'./kinematics.mjs':kinematics,'./model-jog.mjs':jog});
 const scene=new THREE.Scene(),messages=[],ui=createProjectCubes(scene,(...args)=>messages.push(args));t.after(()=>ui.dispose());
 const model=require('../src/robot-model').parseUrdf('<robot name="base"><link name="base"/></robot>');
 const geometry={cubes:[{id:1,frame:'base',min:[0,0,0],max:[100,100,100]},{id:2,frame:'user:1',min:[0,0,0],max:[100,100,100]},{id:3,frame:'user:99',min:[0,0,0],max:[100,100,100]}],frames:[{id:1,pose:[1000,0,0,0,0,0]}],settings:{basePose:[100,0,0,0,0,0]}};
 const data={robots:[{id:'r1',name:'One',model,geometry,included:true,position:[0,0,0],rotation:[0,0,0]},{id:'r2',name:'Two',model,geometry,included:false,position:[2000,1000,0],rotation:[0,0,90]}]};ui.update(data);
 const one=scene.getObjectByName('r1-cube-1'),two=scene.getObjectByName('r2-cube-2');
 assert.notEqual(one.children[0].material.color.getHex(),two.children[0].material.color.getHex());
 assert.ok(two.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(2,2.1,0))<1e-12);assert.equal(scene.getObjectByName('r2-cube-3').visible,false);
 const checkbox=ui.root.children[0].children[1].children[0];checkbox.checked=false;checkbox.onchange();assert.deepEqual(JSON.parse(JSON.stringify(messages.at(-1))),['robotCubeVisibility',{id:'r2',visible:false}]);assert.equal(scene.getObjectByName('project-cubes-r2').visible,false);
 const original=one.children[0].material.color.getHex();ui.update({...data,robots:[{...data.robots[0],included:false},{...data.robots[1],included:true}]});assert.equal(scene.getObjectByName('r1-cube-1').children[0].material.color.getHex(),original);
});
test('MCP robot visibility survives scene refresh and snapshots show placement and attachments',async t=>{
 const f=await editor(t);let robot=f.ui.snapshot()[0];assert.equal(robot.position[0],2000);assert.equal(robot.models.length,2);
 f.ui.setVisible('r2',false);f.ui.update({robots:[f.item],models:[]});assert.equal(f.ui.snapshot()[0].visible,false);
 f.ui.setVisible('r2',true);robot=f.ui.snapshot()[0];assert.equal(robot.visible,true);assert.equal(robot.models.length,2);
 assert.throws(()=>f.ui.setVisible('missing',true),/nicht in der Projektszene/);
});

test('secondary base and link STEP attachments follow robot placement exactly once, refresh and dispose',async t=>{
 const u=await editor(t),worldPosition=object=>{u.scene.updateMatrixWorld(true);return object.getWorldPosition(new u.THREE.Vector3());};
 const base=u.geometry(),tool=u.robot.links.tool.children[0];
 assert.ok(worldPosition(base).distanceTo(new u.THREE.Vector3(2,1.1,0))<1e-12);
 assert.ok(worldPosition(tool).distanceTo(new u.THREE.Vector3(2,2,0.2))<1e-12);
 let disposed=0;base.children[0].geometry.addEventListener('dispose',()=>disposed++);
 const changed={...u.item,scene:{models:[{...u.item.scene.models[0],position:[300,0,0]},u.item.scene.models[1]]}};
 u.ui.update({robots:[changed],models:[]});assert.equal(disposed,1);assert.ok(worldPosition(u.geometry()).distanceTo(new u.THREE.Vector3(2,1.3,0))<1e-12);
 u.robot.links.tool.position.x=1.5;assert.ok(worldPosition(u.robot.links.tool.children[0]).distanceTo(new u.THREE.Vector3(2,2.5,0.2))<1e-12);
 const current=u.geometry();current.children[0].geometry.addEventListener('dispose',()=>disposed++);
 u.ui.update({robots:[{...changed,included:false}],models:[]});assert.equal(disposed,2);assert.equal(u.disposals(),1);assert.equal(current.parent,null);assert.equal(u.robot.links.tool.children.length,0);
});
test('secondary geometry and asynchronous mesh errors are visible in their robot row and survive refreshes',async t=>{
 const u=await editor(t);u.ui.update({robots:[{...u.item,error:'STEP-Geometrie: Invalid triangles'}],models:[]});assert.match(u.status(),/Invalid triangles/);
 u.report('STL parsing failed');assert.match(u.status(),/STL parsing failed/);assert.match(u.status(),/Invalid triangles/);
 u.ui.update({robots:[u.item],models:[]});assert.match(u.status(),/STL parsing failed/);
});
test('secondary robot models follow only their own fresh, mapped live joints and freeze on stale samples',async t=>{
 const u=await editor(t),poses=[];u.robot.setJointValues=joints=>poses.push(joints);
 const sample={quality:'good',at:new Date().toISOString(),joints:{joint_s:0.5}};
 u.ui.live([{id:'r1',robot:{live:{...sample,joints:{joint_s:1}}}},{id:'r2',robot:{live:sample}}]);
 assert.equal(poses.length,1);assert.equal(poses[0].joint_s,0.5);
 for(const invalid of [{...sample,at:'2000-01-01'},{...sample,quality:'unknown'},{...sample,joints:undefined}])u.ui.live([{id:'r2',robot:{live:invalid}}]);
 assert.equal(poses.length,1);
});
test('robot loader exposes a real STL parser failure through its error list and callback',async()=>{
 const THREE=await import('three'),{STLLoader}=await import('three/examples/jsm/loaders/STLLoader.js');let callbackError,meshError;
 class Urdf{constructor(manager){this.manager=manager;}parse(){const robot=new THREE.Group();this.loadMeshCb('bad.stl',this.manager,new THREE.MeshBasicMaterial(),(_mesh,error)=>{meshError=error;});return robot;}}
 const {loadRobot}=await frontend('robot-loader.js',{three:THREE,'three/examples/jsm/loaders/STLLoader.js':{STLLoader},'three/examples/jsm/loaders/ColladaLoader.js':{},'urdf-loader':Urdf});
 const loaded=loadRobot({assets:{'bad.stl':Buffer.alloc(3).toString('base64')},urdf:'fake'},new Element('p'),message=>{callbackError=message;});
 assert.ok(meshError instanceof Error);assert.ok(callbackError);assert.equal(loaded.errors[0],callbackError);loaded.dispose();
});
