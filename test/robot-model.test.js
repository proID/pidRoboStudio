'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {parseUrdf,importModel,readModel,saveMapping,pulseJoints}=require('../src/robot-model');
const {exportArchive,importArchive}=require('../src/studio-store');
const {StudioProject}=require('../src/studio-project');
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-model-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const source=path.join(root,'source'),device=path.join(root,'device');await fs.mkdir(source);await fs.mkdir(device);return {root,source,device};}
const simple='<robot name="test"><link name="base"/><link name="tool"/><joint name="j" type="revolute"><parent link="base"/><child link="tool"/><axis xyz="0 0 1"/><origin xyz="1 0 0"/><limit lower="-2" upper="2"/></joint></robot>';
test('project positions keep global names separate from job points, preserve addresses and require confirmed pulse mapping',async t=>{
  const {device}=await fixture(t),{readRobotPositions,parseVariables}=require('../src/robot-positions');
  const text='///P\n"PULSE"0,0,0,000000000000000000000000,0,0,100,0,0,0,0,0,0,0\ninvalid\n"RECTAN"0,4,7,000000000000000000000000,0,19,100,200,300,0,0,90,0,0\n///B\n0';
  const parsed=parseVariables(text);assert.deepEqual(parsed.map(p=>p.id),['P0','P1','P2']);assert.match(parsed[1].reason,/Ungültiger/);assert.equal(parsed[2].frame,'user:7');assert.equal(parsed[2].tool,4);assert.equal(parseVariables(text.replace(',0,19,',',0,16,'))[2].frame,'base');assert.equal(parseVariables(text.replace(',0,19,',',0,18,'))[2].frame,undefined);
  await fs.writeFile(path.join(device,'VAR.DAT'),text);await fs.writeFile(path.join(device,'.inform-symbols.json'),JSON.stringify({globals:{P0:{name:'Home'}}}));
  await fs.writeFile(path.join(device,'PICK.JBI'),'//JOB\n///NAME PICK\n//POS\n///TOOL 4\n///POSTYPE BASE\n///RECTAN\nP000=100,200,300,0,0,90\n//INST\n///GROUP1 RB1\nEND');
  const model={...parseUrdf(simple),id:'test',mapping:{group:1,confirmed:true,joints:[{name:'j',offset:0,scales:[.001,0,0,0,0,0,0,0]}]}};
  const items=await readRobotPositions(device,model);assert.match(items[0].label,/Home.*P0/);assert.equal(items[0].joints.j,.1);assert.equal(items[0].modelId,'test');assert.equal(items.at(-1).label,'PICK · P000');assert.equal(items.at(-1).frame,'base');assert.ok(!items.at(-1).reason);
  model.mapping.confirmed=false;assert.match((await readRobotPositions(device,model))[0].reason,/Bestätigte Pulszuordnung/);
});
test('local Cartesian jog respects rotated base, TCP and User Frames, preserves TCP while rotating and rejects unreachable targets atomically',async()=>{
  const {jointStep,linearStep,linearValue,jogFrames,jogReference,projectPosition,geometryPose}=await import('../frontend/model-jog.mjs'),{Vector3,Quaternion}=await import('three');
  const axes=['1 0 0','0 1 0','0 0 1','1 0 0','0 1 0','0 0 1'];
  const model=parseUrdf('<robot name="cartesian"><link name="base"/>'+axes.map((axis,i)=>`<link name="l${i}"/><joint name="j${i}" type="${i<3?'prismatic':'revolute'}"><parent link="${i?'l'+(i-1):'base'}"/><child link="l${i}"/><axis xyz="${axis}"/><limit lower="-2" upper="2"/></joint>`).join('')+'</robot>');
  const geometry={settings:{baseLink:'base',flangeLink:'l5',basePose:[0,0,0,0,0,90]},tools:[{id:4,pose:[0,0,250,0,0,0]}],frames:[{id:7,pose:[100,200,300,0,0,90]}]},seed={j0:0,j1:0,j2:0,j3:0,j4:0,j5:0.3};
  const initial=structuredClone(seed),tcp=v=>jogFrames(model,v,geometry,4).tcp,pos=m=>new Vector3().setFromMatrixPosition(m),start=tcp(seed);
  const item={type:'RECTAN',tool:4,frame:'user:7',values:[200,100,0,0,0,-90]},saved=structuredClone(item),expected=jogReference(model,seed,geometry,4,'user:7').reference.clone().multiply(geometryPose(item.values));
  assert.ok(pos(tcp(projectPosition(model,seed,geometry,item))).distanceTo(pos(expected))<.000002);assert.deepEqual(item,saved);
  assert.throws(()=>projectPosition(model,seed,geometry,{...item,values:[10000,0,0,0,0,0]}),/nicht erreichbar/);
  assert.throws(()=>projectPosition(model,seed,geometry,{...item,frame:'user:99'}),/nicht geladen/);
  assert.throws(()=>projectPosition(model,seed,geometry,{...item,reason:'Ungeklärte Gruppe'}),/Ungeklärte/);
  assert.throws(()=>projectPosition(model,seed,geometry,{joints:{},modelId:'other'}),/anderes Modell/);
  for(const [frame,expected]of [['base',new Vector3(0,.01,0)],['tcp',new Vector3(.01*Math.cos(.3),.01*Math.sin(.3),0)],['user:7',new Vector3(-.01,0,0)]]){
    const next=linearStep(model,seed,geometry,{toolId:4,frame,axis:0,delta:.01});assert.ok(pos(tcp(next)).sub(pos(start)).distanceTo(expected)<.000002,frame);
    const {reference}=jogReference(model,seed,geometry,4,frame),relative=reference.clone().invert().multiply(start),target=relative.elements[12]+.01;
    const entered=linearValue(model,seed,geometry,{toolId:4,frame,axis:0,value:target});assert.ok(pos(tcp(entered)).sub(pos(start)).distanceTo(expected)<.000002,'input '+frame);
  }
  const rotated=tcp(linearStep(model,seed,geometry,{toolId:4,frame:'base',axis:3,delta:.05}));
  assert.ok(pos(rotated).distanceTo(pos(start))<.000002);assert.ok(new Quaternion().setFromRotationMatrix(rotated).angleTo(new Quaternion().setFromRotationMatrix(start))>.049);
  assert.throws(()=>linearStep(model,seed,geometry,{toolId:4,frame:'user:99',axis:0,delta:.01}),/nicht geladen/);
  assert.throws(()=>linearStep(model,seed,geometry,{toolId:99,axis:0,delta:.01}),/Werkzeug/);
  assert.throws(()=>linearStep(model,{...seed,j0:-1.99},geometry,{toolId:4,frame:'user:7',axis:0,delta:.1}),/nicht erreichbar/);
  assert.throws(()=>linearValue(model,seed,geometry,{toolId:4,frame:'base',axis:0,value:10}),/nicht erreichbar/);assert.throws(()=>linearValue(model,seed,geometry,{toolId:4,axis:0,value:NaN}),/Ungültiger/);
  assert.throws(()=>jointStep(model,seed,'j0',3),/Gelenkgrenze/);assert.equal(jointStep(model,seed,'j0',.1).j0,.1);assert.deepEqual(seed,initial);
});
test('bundled HC20 variants resolve all visual/collision meshes and preserve upstream kinematics without guessed pulse calibration',async t=>{
  const {device}=await fixture(t),{importPreset}=require('../src/robot-presets'),{forward}=await import('../frontend/kinematics.mjs');
  for(const id of ['hc20','hc20dtp']){
    const model=await importPreset(id,path.resolve(__dirname,'..'),device);assert.equal(model.name,`motoman_${id}`);assert.equal(model.joints.filter(j=>j.type==='revolute').length,6);assert.equal(Object.keys(model.assets).length,14);assert.equal(model.mapping.confirmed,false);
    const matrices=forward(model,{}),tip=matrices.get('tool0');assert.ok(Math.abs(tip.elements[12]-1.08)<1e-9);assert.ok(Math.abs(tip.elements[14]-1.2)<1e-9);assert.equal(matrices.get('base').elements[14],0.38);
    assert.equal(model.joints.find(j=>j.name==='joint_1_s').upper,(id==='hc20'?180:210)*Math.PI/180);assert.deepEqual(await readModel(device),model);
  }
});
test('URDF validates graph, joint semantics, limits, numbers, macros and entities',()=>{
  assert.equal(parseUrdf(simple).root,'base');
  for(const text of [simple.replace('type="revolute"','type="floating"'),simple.replace('lower="-2"','lower="NaN"'),simple.replace('0 0 1','0 0 0'),simple.replace('<link name="base"/>','<link name="base"/><link name="base"/>'),simple.replace('parent link="base"','parent link="tool"'),simple.replace('</robot>','<link name="orphan"/></robot>'),'<!DOCTYPE robot [<!ENTITY e SYSTEM "file:///secret">]>'+simple,simple.replace('xyz="1 0 0"','xyz="${value} 0 0"')])assert.throws(()=>parseUrdf(text));
});
test('import resolves ROS packages and DAE textures, persists hashes and refuses external paths',async t=>{
  const {source,device,root}=await fixture(t);await fs.mkdir(path.join(source,'pkg'));await fs.writeFile(path.join(source,'pkg','mesh.stl'),'solid triangle\nendsolid triangle');
  const urdf=simple.replace('<link name="base"/>','<link name="base"><visual><geometry><mesh filename="package://pkg/mesh.stl"/></geometry></visual></link>');const file=path.join(source,'robot.urdf');await fs.writeFile(file,urdf);
  const imported=await importModel(file,source,device);assert.equal(Object.keys(imported.assets).length,1);assert.ok(!imported.urdf.includes('package://'));assert.deepEqual(await readModel(device),imported);
  const mapping={confirmed:true,group:1,joints:[{name:'j',scales:[0.001,-0.002,0,0,0,0,0,0],offset:0.1}]};await saveMapping(device,mapping);const saved=await readModel(device);assert.deepEqual(pulseJoints(saved,{type:0,axes:[200,100,0,0,0,0,0,0]}),{j:0.1});assert.throws(()=>pulseJoints(saved,{type:0,axes:[5000,0,0,0,0,0,0,0]}),/Grenzen/);await assert.rejects(saveMapping(device,{...mapping,joints:[]}),/alle/);
  const name=Object.keys(imported.assets)[0];await fs.writeFile(path.join(device,'.inform-studio',`model-${imported.id}`,name),'changed');await assert.rejects(readModel(device),/verändert/);
  await fs.writeFile(path.join(root,'outside.stl'),'x');await fs.writeFile(file,urdf.replace('package://pkg/mesh.stl','../outside.stl'));await assert.rejects(importModel(file,source,device),/außerhalb/);
  await fs.writeFile(file,urdf.replace('package://pkg/mesh.stl','https://example.com/a.stl'));await assert.rejects(importModel(file,source,device),/lokale/);
  await fs.writeFile(path.join(source,'pkg','mesh.dae'),'<COLLADA><library_images><image id="a"><init_from>texture.png</init_from></image></library_images></COLLADA>');await fs.writeFile(path.join(source,'pkg','texture.png'),Buffer.from([137,80,78,71]));await fs.writeFile(file,urdf.replace('mesh.stl','mesh.dae'));const dae=await importModel(file,source,device);assert.equal(Object.keys(dae.assets).length,2);assert.ok(Buffer.from(Object.entries(dae.assets).find(([n])=>n.endsWith('.dae'))[1],'base64').toString().includes('.png'));
});
test('project archive includes model, assets and coupling configuration',async t=>{
  const {root,source,device}=await fixture(t);await fs.writeFile(path.join(source,'robot.urdf'),simple);const imported=await importModel(path.join(source,'robot.urdf'),source,device);await fs.writeFile(path.join(root,'proinform.project.json'),JSON.stringify({version:1,name:'Model',devices:[{id:'r',name:'R',host:'127.0.0.1',profile:'yrc1000micro',folder:'device'}]}));const project=new StudioProject();await project.open(root);await exportArchive(project,path.join(root,'a.pidarchive'));await importArchive(path.join(root,'a.pidarchive'),path.join(root,'restored'));assert.deepEqual(await readModel(path.join(root,'restored','device')),imported);
});
test('forward kinematics uses URDF ZYX and mimic; inverse returns converged and unreachable results honestly',async()=>{
  const {forward,inverse}=await import('../frontend/kinematics.mjs');const model=parseUrdf(simple),m=forward(model,{j:Math.PI/2}).get('tool');assert.ok(Math.abs(m.elements[12]-1)<1e-9);assert.ok(Math.abs(m.elements[1]-1)<1e-9);
  const reachable=inverse(model,'tool',[1,0,0,0,0,0.5],{j:0});assert.equal(reachable.converged,true);assert.ok(Math.abs(reachable.values.j-0.5)<0.001);
  assert.equal(inverse(model,'tool',[5,0,0,0,0,0]).converged,false);
  const coupled=parseUrdf('<robot name="coupled"><link name="a"/><link name="b"/><link name="c"/><joint name="driver" type="prismatic"><parent link="a"/><child link="b"/><axis xyz="1 0 0"/><limit lower="0" upper="2"/></joint><joint name="follower" type="prismatic"><parent link="b"/><child link="c"/><axis xyz="0 1 0"/><limit lower="0" upper="3"/><mimic joint="driver" multiplier="2" offset="0.1"/></joint></robot>');
  const pose=forward(coupled,{driver:0.5}).get('c');assert.equal(pose.elements[12],0.5);assert.equal(pose.elements[13],1.1);
});

 test('compact live coordinates use controller basis, active TCP and rotated User Frame and reject expired samples',async()=>{
 const {livePosition}=await import('../frontend/live-position.mjs');
 const model=parseUrdf('<robot name="pose"><link name="base"/><link name="tool0"/><joint name="j" type="prismatic"><parent link="base"/><child link="tool0"/><axis xyz="1 0 0"/><limit lower="-2" upper="2"/></joint></robot>');
 const geometry={settings:{baseLink:'base',flangeLink:'tool0'},tools:[{id:2,pose:[0,0,100,0,0,0]}],frames:[{id:7,pose:[100,0,0,0,0,90]}]},sample={quality:'good',at:new Date().toISOString(),tool:2,joints:{j:.4},degrees:[1,2,3,4,5,6],axisNames:['S','L','U','R','B','T']};
 assert.deepEqual(livePosition(sample,model,geometry).values,[1,2,3,4,5,6]);
 assert.deepEqual(livePosition(sample,model,geometry,'world').values.slice(0,3),[400,0,100]);
 const user=livePosition(sample,model,geometry,'user',7);assert.ok(Math.abs(user.values[0])<1e-9);assert.ok(Math.abs(user.values[1]+300)<1e-9);assert.ok(Math.abs(user.values[5]+90)<1e-9);
 assert.throws(()=>livePosition(sample,model,geometry,'user',8),/User Frame/);
 assert.throws(()=>livePosition(sample,model,{...geometry,frames:[{id:5,pose:[0,0,0,0,0,0],reason:'Basisbezug ungeklärt'}]},'user',5),/Basisbezug/);
 assert.throws(()=>livePosition({...sample,tool:undefined},model,geometry,'world'),/Werkzeug/);
 assert.throws(()=>livePosition({...sample,at:'2000-01-01'},model,geometry),/aktuellen/);
 assert.throws(()=>livePosition({...sample,quality:'unknown'},model,geometry),/aktuellen/);
 assert.match(livePosition({...sample,quality:'paused',at:'2000-01-01'},model,geometry,'world').note,/Angehalten/);
 });
