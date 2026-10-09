'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {parseGeometry,settings,readGeometry,saveSettings,saveSnapshot,downloadGeometry}=require('../src/controller-geometry');
const {createRobotTools}=require('../src/studio-robot');
const {HsesClient}=require('../src/hses-client');
const {startSimulator}=require('../tools/studio-simulator');
const cube='//CUBEINTF 1\r\n///NAME Fixture\r\n3,1,1\r\n600000,400000,-400000,0,0,0,0,0\r\n0,0,0,0,0,0,0,0\r\n0\r\n0,0,0,0,0,0,0,0\r\n0,0,0,0,0,0,0,0\r\n';
const tool='//TOOL 0\r\n///NAME Gripper\r\n0.000,0.000,250.000,0.0000,0.0000,90.0000\r\n0,0,0\r\n0\r\n';
const hull='//TOOLINTF 0\r\n///CRC 42\r\n0,0,0\r\n0,0,250\r\n70,40\r\n'+('0,0,0\r\n0,0,0\r\n0,0\r\n').repeat(4);
const frame='//UFRAME 1\r\n///NAME Workpiece\r\n///BASICFRM 1,16,0\r\n////BUSER 1000,0,500,0,0,90\r\n';
const fixtureFiles=()=>new Map([['CUBEINTF.CND',cube],['TOOL.CND',tool],['TOOLINTF.DAT',hull],['UFRAME.CND',frame]].map(([name,text])=>[name,Buffer.from(text)]));
async function directory(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-controller-geometry-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}

test('controller exports decode cubes from micrometers, TCP in mm/degrees, hull radii and user frames',()=>{
 const data=parseGeometry(fixtureFiles());assert.deepEqual(data.warnings,[]);assert.deepEqual(data.cubes[0].min,[0,0,-400]);assert.deepEqual(data.cubes[0].max,[600,400,0]);assert.equal(data.cubes[0].frame,'user:1');assert.deepEqual(data.tools[0].pose,[0,0,250,0,0,90]);assert.deepEqual(data.toolInterference[0].segments,[{from:[0,0,0],to:[0,0,250],radii:[70,40]}]);assert.deepEqual(data.frames[0].pose,[1000,0,500,0,0,90]);
 const alternative=fixtureFiles();alternative.set('TOOLINTF.CND',alternative.get('TOOLINTF.DAT'));alternative.delete('TOOLINTF.DAT');assert.deepEqual(parseGeometry(alternative).toolInterference,data.toolInterference);
});
test('empty, unsupported, truncated, duplicate and malformed definitions cannot silently become geometry',()=>{
 for(const [name,bad]of [['CUBEINTF.CND',cube.replace('3,1,1','0,1,1')],['TOOL.CND',tool.replace('250.000','NaN')],['TOOLINTF.DAT',hull.replace('70,40','-1,40')],['UFRAME.CND',frame.replace('1,16,0','2,16,0')]]){
  const files=fixtureFiles();files.set(name,Buffer.from(bad));const data=parseGeometry(files);assert.equal(data.warnings.length,1);if(name==='UFRAME.CND'){assert.equal(data.frames.length,1);assert.match(data.frames[0].reason,/Basisbezug/);}else assert.equal(data[{ 'CUBEINTF.CND':'cubes','TOOL.CND':'tools','TOOLINTF.DAT':'toolInterference'}[name]].length,0);
 }
 assert.ok(parseGeometry(new Map([['TOOL.CND',Buffer.from(tool+tool)]])).warnings.length);assert.ok(parseGeometry(new Map([['TOOLINTF.DAT',Buffer.from(hull.slice(0,80))]])).warnings.length);
 const empty=cube.replace('600000,400000,-400000','0,0,0');assert.equal(parseGeometry(new Map([['CUBEINTF.CND',Buffer.from(empty)]])).cubes.length,0);
 const unknown=cube.replace('3,1,1','99,1,1');assert.equal(parseGeometry(new Map([['CUBEINTF.CND',Buffer.from(unknown)]])).cubes[0].frame,'');
});
test('geometry preferences validate transforms and selections, persist per robot and survive online snapshots',async t=>{
 const root=await directory(t),device={host:'127.0.0.1'};for(const [name,bytes]of fixtureFiles())await fs.writeFile(path.join(root,name),bytes);
 const original=await fs.readFile(path.join(root,'TOOL.CND'));let data=await readGeometry(root,device);assert.equal(data.source,'Projektdateien');
 const config=settings({tcp:false,tool:0,baseLink:'base',flangeLink:'tool0',hiddenCubes:[1],cubeFrames:{1:'user:1'},basePose:[0,0,380,0,0,0]});await saveSettings(root,config);await saveSnapshot(root,fixtureFiles(),device,'2026-09-30T00:00:00.000Z');data=await readGeometry(root,device);assert.equal(data.source,'HSES-Snapshot');assert.deepEqual(data.settings,config);assert.equal(data.files.length,4);assert.ok(data.files.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)));assert.deepEqual(await fs.readFile(path.join(root,'TOOL.CND')),original);assert.equal((await readGeometry(root,{host:'127.0.0.2'})).source,'Projektdateien');assert.equal((await readGeometry(root,device,true)).source,'Projektdateien');
 for(const bad of [{tool:64},{tool:'0'},{cubes:1},{basePose:[0,0,Infinity,0,0,0]},{hiddenCubes:['1']},{cubeFrames:{1:'../../x'}},{flangeLink:7}])assert.throws(()=>settings(bad));
});
test('HSES geometry reads use loopback file listing/download only and never overwrite local sources',async t=>{
 const root=await directory(t),sim=await startSimulator({filePort:0,monitorPort:0,fileFixtures:fixtureFiles()});t.after(()=>sim.close());
 const d={id:'r',host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,readOnly:true},client=new HsesClient({...d,timeoutMs:100,retries:0}),posts=[];
 const studio=createRobotTools({project:{root,activeId:'r',data:{devices:[d]},device:()=>d,folder:()=>root},vscode:{window:{}},context:{},session:()=>({connected:true,run:async(_,fn)=>fn(client,new AbortController().signal)}),service:()=>({storage:root}),post:m=>posts.push(m),publish(){},requireOnline(){},busy:()=>true});t.after(()=>studio.dispose());
 await fs.writeFile(path.join(root,'TOOL.CND'),'local unsaved-source stand-in');await studio.handle({action:'robotGeometryLocal'},d);posts.length=0;await studio.handle({action:'robotGeometryRead'},d);assert.equal(posts.find(p=>p.type==='robotGeometry').geometry.source,'HSES-Snapshot');assert.equal(posts.at(-1).type,'robotProjectScene');assert.equal(posts.at(-1).scene.robots[0].geometry.tools[0].pose[2],250);assert.equal(posts.find(p=>p.type==='robotGeometry').geometry.tools[0].pose[2],250);assert.equal(await fs.readFile(path.join(root,'TOOL.CND'),'utf8'),'local unsaved-source stand-in');assert.equal(sim.requests.length,0);
 const controller=new AbortController();controller.abort();await assert.rejects(downloadGeometry(client,controller.signal));
 await assert.rejects(downloadGeometry({list:async()=>[]},new AbortController().signal),/Keine/);
});
test('late or cancelled geometry reads cannot install a snapshot for a changed device',async t=>{
 const root=await directory(t),d={id:'r',host:'127.0.0.1'},project={root,activeId:'r',device:()=>d,folder:()=>root};let release;
 const studio=createRobotTools({project,vscode:{window:{}},context:{},session:()=>({connected:true,run:()=>new Promise(r=>release=r)}),post(){throw Error('Late post');},publish(){},requireOnline(){},busy:()=>true});t.after(()=>studio.dispose());
 const pending=studio.handle({action:'robotGeometryRead'},d);studio.pause();project.activeId='other';release(fixtureFiles());await pending;await assert.rejects(fs.stat(path.join(root,'.inform-studio/controller-geometry.json')),{code:'ENOENT'});
});

test('project scene loads each robot geometry independently even when its mesh is hidden',async t=>{
 const root=await directory(t),{StudioProject}=require('../src/studio-project'),{readProjectScene,updateProjectRobot}=require('../src/studio-scene');
 const project=new StudioProject();await project.create(root,'Cubes');
 for(const n of [1,2]){await project.saveDevice({id:'r'+n,name:'Robot '+n,host:'192.0.2.'+n,profile:'yrc1000',folder:'robots/r'+n});for(const [name,bytes]of fixtureFiles())await fs.writeFile(path.join(project.folder(),name),bytes);}
 project.select('r1');await updateProjectRobot(project,'r2',{included:false});const scene=await readProjectScene(project);
 assert.equal(scene.robots.length,2);assert.ok(scene.robots.every(r=>r.geometry.cubes.length>0&&r.geometry.tools[0].pose[2]===250));assert.equal(scene.robots[1].included,false);
});

async function overlays(t,empty=false){
 const THREE=await import('three'),vm=require('node:vm');
 class Element{constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.dataset={};this.value='';}set value(v){this._value=String(v);}get value(){return this._value;}setAttribute(k,v){this.attributes[k]=v;}append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}}
 const source=await fs.readFile(path.join(__dirname,'../frontend/controller-overlays.js'),'utf8'),compiled=require('esbuild').transformSync(source,{format:'cjs'}).code,module={exports:{}};
 vm.runInNewContext(compiled,{module,require:()=>THREE,document:{createElement:tag=>new Element(tag)}});
 const scene=new THREE.Scene(),robot=new THREE.Group(),base=new THREE.Group(),tool=new THREE.Group(),messages=[];robot.links={base,tool0:tool};robot.add(base,tool);scene.add(robot);base.position.z=0.38;tool.position.set(1,0,1);
 const editor=module.exports.createControllerOverlays(scene,robot,{links:['base','tool0']},(action,args)=>messages.push({action,...args}));t.after(()=>editor.dispose());
 const data={...parseGeometry(fixtureFiles()),source:'Test',settings:settings({tool:0,baseLink:'base',flangeLink:'tool0'})};editor.update(empty?undefined:data,{quality:'unknown'});
 const descendants=n=>[n,...n.children.flatMap(descendants)];
 return {THREE,scene,robot,base,tool,editor,data,messages,input:name=>descendants(editor.root).find(n=>n.attributes['aria-label']===name),group:name=>scene.children.find(n=>n.name===name)};
}
test('3D overlays compose controller base, user frame and TCP offsets, and tool hull follows the flange',async t=>{
 const ui=await overlays(t),zone=ui.group('controller-cubes').children[0];assert.equal(zone.matrix.elements[12],1);assert.equal(zone.matrix.elements[14],0.88);assert.equal(zone.children[0].geometry.parameters.width,0.6);
 const tcp=ui.group('controller-tcp'),hull=ui.group('controller-tool-interference');assert.equal(tcp.visible,true);assert.equal(tcp.matrix.elements[12],1);assert.equal(tcp.matrix.elements[14],1.25);assert.ok(Math.abs(tcp.matrix.elements[1]-1)<1e-12);assert.equal(hull.children[0].children.length,3);
 ui.tool.position.x=2;ui.editor.pose();assert.equal(tcp.matrix.elements[12],2);assert.equal(hull.matrix.elements[12],2);
 let disposed=0;hull.children[0].children[0].geometry.addEventListener('dispose',()=>disposed++);ui.editor.dispose();assert.equal(disposed,1);assert.equal(ui.group('controller-cubes'),undefined);
});
test('visibility switches and individual zones persist without resetting geometry on live updates',async t=>{
 const ui=await overlays(t);for(const [label,name]of [['TCP anzeigen','controller-tcp'],['Tool-Interferenz anzeigen','controller-tool-interference'],['Cube-Zonen anzeigen','controller-cubes']]){const box=ui.input(label);box.checked=false;box.onchange();assert.equal(ui.group(name).visible,false);}
 const cube=ui.input('Cube 1 anzeigen');cube.checked=false;cube.onchange();assert.equal(ui.group('controller-cubes').children.length,0);assert.deepEqual(Array.from(ui.messages.at(-1).settings.hiddenCubes),[1]);
 ui.editor.update(ui.data,{quality:'good',at:new Date().toISOString(),tool:0,joints:{}});assert.equal(ui.input('TCP anzeigen').checked,false);assert.equal(ui.group('controller-tcp').visible,false);assert.equal(ui.messages.length,4);
 assert.equal(ui.data.settings.tcp,false);assert.deepEqual(Array.from(ui.data.settings.hiddenCubes),[1]);
 ui.editor.dispose();const recreated=await overlays(t);recreated.editor.update(ui.data,{quality:'unknown'});assert.equal(recreated.input('TCP anzeigen').checked,false);assert.equal(recreated.group('controller-tcp').visible,false);assert.equal(recreated.group('controller-cubes').children.length,0);
 const cubes=recreated.input('Cube-Zonen anzeigen');cubes.checked=true;cubes.onchange();assert.equal(recreated.messages.at(-1).settings.tcp,false);
});
test('automatic TCP/tool display rejects missing mappings, stale samples and unknown tools; offline tool is explicit',async t=>{
 const ui=await overlays(t);ui.data.settings.tool='auto';const sample={quality:'good',at:new Date().toISOString(),tool:0,joints:{}};ui.editor.update(ui.data,sample);assert.equal(ui.group('controller-tcp').visible,true);
 for(const bad of [{...sample,joints:undefined},{...sample,at:'2000-01-01T00:00:00Z'},{...sample,tool:63},{quality:'unknown'}]){ui.editor.update(ui.data,bad);assert.equal(ui.group('controller-tcp').visible,false);assert.equal(ui.group('controller-tool-interference').visible,false);}
 const select=ui.input('Angezeigtes Werkzeug');select.value='0';select.onchange();assert.equal(ui.group('controller-tcp').visible,true);
});
test('missing base/user/tool references do not place geometry in a guessed root frame',async t=>{
 const ui=await overlays(t);ui.data.frames=[];ui.data.settings.flangeLink='missing';ui.editor.update(ui.data,{quality:'unknown'});assert.equal(ui.group('controller-cubes').children.length,0);assert.equal(ui.group('controller-tcp').visible,false);
});

test('project archives retain controller snapshots and visibility settings through a round trip',async t=>{
 const root=await directory(t),device={id:'r',name:'R',host:'127.0.0.1',profile:'yrc1000micro',folder:'robots/r'},folder=path.join(root,device.folder);await fs.mkdir(folder,{recursive:true});const projectData={version:1,name:'Geometry',devices:[device]};await fs.writeFile(path.join(root,'proinform.project.json'),JSON.stringify(projectData));
 await saveSnapshot(folder,fixtureFiles(),device,'2026-09-30T00:00:00Z');await saveSettings(folder,{tool:0,tcp:false,baseLink:'base'});
 const {exportArchive,importArchive}=require('../src/studio-store'),{StudioProject}=require('../src/studio-project'),archive=path.join(root,'project.gz'),destination=path.join(root,'restored'),project=new StudioProject();await project.open(root);await fs.writeFile(path.join(project.documentationFolder(),'notes.txt'),'Project documentation');await fs.writeFile(path.join(project.documentationFolder(project.device()),'tool.txt'),'Robot documentation');await exportArchive(project,archive);const result=await importArchive(archive,destination);assert.ok(result.files.some(f=>f.path.endsWith('controller-geometry.json')));assert.ok(result.files.some(f=>f.path.endsWith('geometry-settings.json')));const data=await readGeometry(path.join(destination,device.folder),device);assert.equal(data.tools[0].pose[2],250);assert.equal(data.settings.tcp,false);assert.equal(await fs.readFile(path.join(destination,'Doku/notes.txt'),'utf8'),'Project documentation');assert.equal(await fs.readFile(path.join(destination,device.folder,'Doks/tool.txt'),'utf8'),'Robot documentation');
});

test('base-coordinate magazine zones render without mistaking the coordinate number for a user frame', async t => {
 const one=cube.replace('///NAME Fixture','///NAME Magazine1').replace('3,1,1','1,1,1');
 const two=cube.replace('//CUBEINTF 1','//CUBEINTF 2').replace('///NAME Fixture','///NAME Magazine2').replace('3,1,1','1,2,1');
 const axis=cube.replace('//CUBEINTF 1','//CUBEINTF 3').replace('3,1,1','0,1,1');
 const parsed=parseGeometry(new Map([['CUBEINTF.CND',Buffer.from(one+two+axis)]]));
 assert.deepEqual(parsed.cubes.map(c=>[c.id,c.name,c.frame]),[[1,'Magazine1','base'],[2,'Magazine2','base']]);
 assert.deepEqual(parsed.cubes[0].min,[0,0,-400]);assert.deepEqual(parsed.cubes[1].max,[600,400,0]);
 assert.equal(parsed.warnings.length,1);assert.match(parsed.warnings[0],/#3:.*Achseninterferenz/);
 const ui=await overlays(t);ui.editor.update({...ui.data,...parsed},{quality:'unknown'});
 const drawn=ui.group('controller-cubes').children;assert.equal(drawn.length,2);
 for(const zone of drawn){assert.equal(zone.matrix.elements[12],0);assert.equal(zone.matrix.elements[14],0.38);assert.equal(zone.children[0].geometry.parameters.width,0.6);}
});


test('changing an active device endpoint or folder reloads the viewer and discards its cached geometry',async()=>{
 const vm=require('node:vm'),listeners={},viewers=[],messages=[];
 const jobStatus=await import('../frontend/viewer-job-status.mjs');
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attributes={};}
  get parentNode(){return this.parent;}
  setAttribute(k,v){this.attributes[k]=v;}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}
  replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}
  querySelectorAll(selector){const key=selector.slice(6,-1).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),all=n=>n.children.flatMap(c=>[c,...all(c)]);return all(this).filter(n=>Object.hasOwn(n.dataset,key));}
  querySelector(selector){return this.querySelectorAll(selector)[0];}
 }
 const source=await fs.readFile(path.join(__dirname,'../frontend/robot-viewer.js'),'utf8'),compiled=require('esbuild').transformSync(source,{format:'cjs'}).code;
 const window={addEventListener:(name,fn)=>{const previous=listeners[name];listeners[name]=event=>{previous?.(event);fn(event);};}};
 vm.runInNewContext(compiled+'\nmakeViewer = createFakeViewer;',{
  require:name=>name==='./viewer-job-status.mjs'?jobStatus:{},window,setInterval(){},document:{createElement:tag=>new Element(tag)},
  createFakeViewer(){const v={jog:new Element('div'),cubeTools:new Element('div'),root:new Element('div'),actions:new Element('div'),projectTools:new Element('div'),overlayTools:new Element('div'),sceneTools:new Element('div'),dispose(){this.disposed=true;},scene(){},live(){},geometry(data){this.geometryData=data;}};viewers.push(v);return v;}
 });
 const device={id:'r',host:'127.0.0.1',port:10040,monitorPort:10041,profile:'yrc1000',folder:'robots/r'},state={root:'project',activeId:'r',devices:[device],robot:{},busy:false},context={tab:'robot',root:new Element('main'),state,send:action=>messages.push(action)};
 window.pidRobot.render(context);assert.equal(messages.length,1);assert.equal(messages[0],'robotLoad');
 for(const [key,value]of [['host','127.0.0.2'],['port',10050],['monitorPort',10051],['profile','yrc1000micro'],['folder','robots/new']]){
  const previous=viewers.at(-1),oldCount=messages.length;
  listeners.message({data:{type:'robotGeometry',deviceId:'r',root:'project',geometry:{source:'Old controller'}}});assert.equal(previous.geometryData.source,'Old controller');
  device[key]=value;window.pidRobot.render(context);assert.equal(messages.length,oldCount+1);assert.equal(messages.at(-1),'robotLoad');assert.equal(previous.disposed,true);assert.equal(viewers.at(-1).geometryData,undefined);
 }
 const count=messages.length;device.name='Renamed robot';window.pidRobot.render(context);assert.equal(messages.length,count);
});


test('overlay switches work before geometry arrives and retain their state through pending live updates',async t=>{
 const ui=await overlays(t,true),box=ui.input('TCP anzeigen');box.checked=false;box.onchange();assert.equal(ui.messages.at(-1).settings.tcp,false);
 ui.editor.update(undefined,{quality:'unknown'});assert.equal(ui.input('TCP anzeigen').checked,false);
 const cubes=ui.input('Cube-Zonen anzeigen');cubes.checked=false;cubes.onchange();assert.equal(ui.messages.at(-1).settings.tcp,false);assert.equal(ui.messages.at(-1).settings.cubes,false);
});

test('controller overlays follow a placed robot basis exactly once, including rotation and live tool changes',async t=>{
 const ui=await overlays(t),world=new ui.THREE.Group();world.add(ui.scene);ui.scene.position.set(2,-1,0.3);ui.scene.rotation.set(0,0,Math.PI/3,'ZYX');
 ui.editor.update({...ui.data,source:'Placed robot'},{quality:'unknown'});
 const zone=ui.group('controller-cubes').children[0],tcp=ui.group('controller-tcp');
 assert.ok(Math.abs(zone.matrix.elements[12]-1)<1e-12);assert.ok(Math.abs(zone.matrix.elements[14]-0.88)<1e-12);
 assert.ok(Math.abs(tcp.matrix.elements[12]-1)<1e-12);assert.ok(Math.abs(tcp.matrix.elements[14]-1.25)<1e-12);
 world.updateMatrixWorld(true);const expected=new ui.THREE.Vector3(1,0,1.25).applyMatrix4(ui.scene.matrixWorld),actual=new ui.THREE.Vector3().setFromMatrixPosition(tcp.matrixWorld);assert.ok(actual.distanceTo(expected)<1e-12);
 ui.tool.position.x=2;ui.editor.pose();assert.ok(Math.abs(tcp.matrix.elements[12]-2)<1e-12);
});

test('all User Frame names stay discoverable even when a frame reference or BUSER is unsupported',()=>{
 const exports=frame+frame.replace('//UFRAME 1','//UFRAME 5').replace('Workpiece','Dustbin').replace('1,16,0','0,0,0')+frame.replace('//UFRAME 1','//UFRAME 7').replace('Workpiece','Missing').replace('////BUSER 1000,0,500,0,0,90','');
 const result=parseGeometry(new Map([['UFRAME.CND',Buffer.from(exports)]]));assert.deepEqual(result.frames.map(f=>f.id),[1,5,7]);assert.equal(result.frames[1].name,'Dustbin');assert.match(result.frames[1].reason,/0,0,0/);assert.match(result.frames[2].reason,/BUSER/);assert.equal(result.frames[0].reason,undefined);
});


test('local geometry load renders every local cube instead of the older controller snapshot',async t=>{
 const root=await directory(t),{StudioProject}=require('../src/studio-project'),{readProjectScene}=require('../src/studio-scene');
 const project=new StudioProject();await project.create(root,'Local cubes');
 await project.saveDevice({id:'r',name:'Robot',host:'192.0.2.1',profile:'yrc1000',folder:'robots/r'});
 const device=project.device(),folder=project.folder(),local=fixtureFiles();
 local.set('CUBEINTF.CND',Buffer.from(cube+cube.replace('//CUBEINTF 1','//CUBEINTF 2')));
 for(const [name,bytes]of local)await fs.writeFile(path.join(folder,name),bytes);
 await saveSnapshot(folder,fixtureFiles(),device,'2026-10-06T00:00:00Z');
 const posts=[],studio=createRobotTools({project,vscode:{window:{}},context:{},session:()=>({connected:false}),post:m=>posts.push(m),publish(){},busy:()=>false});t.after(()=>studio.dispose());
 await studio.handle({action:'robotGeometryLocal'},device);
 const scene=posts.find(p=>p.type==='robotProjectScene').scene,geometry=posts.find(p=>p.type==='robotGeometry').geometry;
 assert.equal(scene.robots[0].geometry.source,'Projektdateien');assert.deepEqual(scene.robots[0].geometry.cubes.map(c=>c.id),[1,2]);
 assert.deepEqual(geometry.cubes.map(c=>c.id),[1,2]);
 posts.length=0;await studio.handle({action:'robotCubesLoad'},device);
 assert.deepEqual(posts.find(p=>p.type==='robotProjectScene').scene.robots[0].geometry.cubes.map(c=>c.id),[1,2]);
 assert.equal(posts.find(p=>p.type==='robotGeometry').geometry.source,'Projektdateien');
 const normal=await readProjectScene(project);assert.equal(normal.robots[0].geometry.source,'HSES-Snapshot');assert.deepEqual(normal.robots[0].geometry.cubes.map(c=>c.id),[1]);
});
