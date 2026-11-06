'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {RobotSession}=require('../src/studio-session');
const {createRobotTools}=require('../src/studio-robot');
const {importPreset}=require('../src/robot-presets');
const {startSimulator}=require('../tools/studio-simulator');
const {LivePoller,pollInterval}=require('../src/studio-polling');
test('background heartbeat keeps an online connection stable instead of flashing checking',async()=>{
 const session=new RobotSession({host:'127.0.0.1'},()=>({list:async()=>[]}),async()=>async()=>{});await session.connect();const states=[];session.on('change',s=>states.push(s));await session.poll();assert.ok(states.every(s=>s.state==='online'),JSON.stringify(states));assert.ok(states.filter(s=>s.busy).every(s=>s.background===true));session.dispose();
});

test('polling uses start deadlines, shares bandwidth fairly and never overlaps or queues during foreground work',async()=>{
 let clock=0,blocked=false,release;const starts=[];
 const poller=new LivePoller({autoStart:false,now:()=>clock,busy:()=>blocked});
 const axes={next:0},diagnosis={next:0};
 poller.add({ready:()=>true,due:()=>axes.next,run:async()=>{starts.push(['axes',clock]);axes.next=clock+500;clock+=80;}});
 poller.add({ready:()=>true,due:()=>diagnosis.next,run:async()=>{starts.push(['diagnosis',clock]);diagnosis.next=clock+1000;clock+=100;}});
 await poller.tick();await poller.tick();clock=500;await poller.tick();clock=1000;await poller.tick();clock=1080;await poller.tick();
 assert.deepEqual(starts,[['axes',0],['diagnosis',80],['axes',500],['axes',1000],['diagnosis',1080]]);
 blocked=true;clock=5000;await poller.tick();assert.equal(starts.length,5);blocked=false;
 const slow={next:-1};poller.add({ready:()=>true,due:()=>slow.next,run:async()=>{slow.next=Infinity;await new Promise(resolve=>{release=resolve;});}});
 const pending=poller.tick();await poller.tick();assert.equal(starts.length,5);release();await pending;await poller.tick();assert.equal(starts.length,6);await poller.tick();assert.equal(starts.length,7);await poller.tick();assert.equal(starts.length,7);poller.dispose();
 assert.equal(pollInterval(250,500),250);assert.equal(pollInterval(0,500),500);assert.equal(pollInterval(10000,1000),1000);
});

test('successful reads recover connection state; disconnect during a read stays offline and releases idle waiters',async()=>{
 const session=new RobotSession({host:'127.0.0.1'},()=>({list:async()=>[]}),async()=>async()=>{});await session.connect();
 await assert.rejects(session.run('fail',async()=>{throw Error('timeout');},{background:true}));assert.equal(session.state,'unknown');
 await session.run('read',async()=>({axes:[1]}),{background:true});assert.equal(session.state,'online');assert.equal(session.error,'');
 let release;const running=session.run('slow',()=>new Promise(resolve=>{release=resolve;}),{background:true});await new Promise(resolve=>setImmediate(resolve));
 let idle=false;const wait=session.waitForIdle().then(()=>{idle=true;});assert.equal(idle,false);session.dispose();release();await running;await wait;assert.equal(session.state,'offline');assert.equal(idle,true);
});

test('live pulses do not require any model and transient failures recover without restarting',async t=>{
 const sim=await startSimulator({filePort:0,monitorPort:0});t.after(()=>sim.close());const d={id:'r',host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,profile:'yrc1000micro',readOnly:true};
 const session=new RobotSession(d,undefined,async()=>async()=>{});t.after(()=>session.dispose());await session.connect();const poller=new LivePoller({autoStart:false,now:()=>Number.MAX_SAFE_INTEGER});t.after(()=>poller.dispose());
 const studio=createRobotTools({project:{activeId:'r',device:()=>d},vscode:{window:{}},session:()=>session,publish:()=>{},busy:()=>false,requireOnline:()=>{},poller});t.after(()=>studio.dispose());
 const run=session.run.bind(session);session.run=async()=>{throw Error('Test timeout');};await studio.handle({action:'robotLive'},d);assert.equal(studio.view(d).enabled,true);assert.equal(studio.view(d).live.quality,'unknown');
 session.run=run;await poller.tick();assert.equal(studio.view(d).live.quality,'good');assert.equal(studio.view(d).live.joints,undefined);assert.match(studio.view(d).live.reason,/Kein URDF/);
 await studio.handle({action:'robotStop'},d);const count=sim.requests.length;await poller.tick();assert.equal(sim.requests.length,count);assert.equal(studio.view(d).live.quality,'paused');assert.ok(studio.view(d).live.pulses.length);
});
test('live pulse reading works before URDF calibration and never guesses joint angles',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-live-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const sim=await startSimulator({filePort:0,monitorPort:0});t.after(()=>sim.close());const d={id:'r',name:'Test',host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,profile:'yrc1000micro',readOnly:true};
 await importPreset('hc20dtp',path.resolve(__dirname,'..'),root);const session=new RobotSession(d,undefined,async()=>async()=>{});t.after(()=>session.dispose());await session.connect();
 const studio=createRobotTools({project:{root,data:{devices:[d]},activeId:'r',device:()=>d,folder:()=>root},vscode:{window:{}},context:{},session:()=>session,service:()=>({storage:root}),publish:()=>{},post:()=>{},busy:()=>true,requireOnline:()=>{}});t.after(()=>studio.dispose());
 await studio.handle({action:'robotLoad'},d);await studio.handle({action:'robotLive'},d);const state=studio.view(d);assert.equal(state.enabled,true);assert.equal(state.live.quality,'good');assert.ok(state.live.pulses.length>=6);assert.equal(state.live.modelQuality,'unmapped');assert.equal(state.live.joints,undefined);assert.match(state.live.reason,/Zuordnung|zuordnung/);assert.ok(sim.requests.some(p=>p.readUInt16LE(24)===0x75));assert.ok(sim.requests.every(p=>[0x74,0x75].includes(p.readUInt16LE(24))));
});

test('Studio waits for a background read before a foreground action and cancels waiting actions on disconnect',async t=>{
 const vm=require('node:vm'),{createRequire}=require('node:module'),{EventEmitter}=require('node:events');
 const source=path.resolve(__dirname,'../src/studio.js'),realRequire=createRequire(source),project=new EventEmitter();
 const d={id:'r',name:'Test',host:'127.0.0.1',readOnly:true};Object.assign(project,{root:os.tmpdir(),activeId:'r',data:{devices:[d]},device:()=>d,folder:()=>os.tmpdir()});
 const commands=new Map(),states=[],subscriptions=[];let session,handle,actions=0;
 const disposable={dispose(){}};
 const feature=()=>({view(){},pause(){},reset(){},dispose(){},async handle(){actions++;return 'robot';}});
 const vscode={EventEmitter:class{fire(){}dispose(){}},StatusBarAlignment:{Left:1},ViewColumn:{One:1},Uri:{joinPath:(_,name)=>name},
  window:{createOutputChannel:()=>({...disposable,appendLine(){}}),createStatusBarItem:()=>({...disposable,show(){}}),registerTreeDataProvider:()=>disposable,showErrorMessage:()=>{},
   createWebviewPanel:()=>({dispose(){},webview:{asWebviewUri:u=>u,postMessage:m=>states.push(m.state),onDidReceiveMessage:fn=>{handle=fn;}},onDidDispose(){}})},
  workspace:{isTrusted:true,textDocuments:[],registerTextDocumentContentProvider:()=>disposable,getConfiguration:()=>({get:(_,fallback)=>fallback})},
  commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return disposable;}},env:{}};
 const loaded={exports:{}};
 vm.runInNewContext(await fs.readFile(source,'utf8'),{module:loaded,require:name=>{
  if(name==='./studio-project')return {currentProject:project,localFiles:async()=>new Map()};
  if(name==='./studio-session')return {RobotSession:class extends RobotSession{constructor(device){super(device,()=>({list:async()=>[]}),async()=>async()=>{});session=this;}}};
  if(name==='./studio-service')return {StudioService:class{async history(){return [];}}};
  if(name==='./studio-robot')return {createRobotTools:feature};
  if(name==='./studio-engineering')return {createEngineering:feature};
  if(name==='./studio-mcp')return {createStudioMcp:()=>({...feature(),stop:async()=>{},cancel(){},handle:async()=>undefined})};
  return realRequire(name);
 }},{filename:source});
 loaded.exports.registerStudio({subscriptions,workspaceState:{get(){}},extensionUri:'test',globalStorageUri:{fsPath:os.tmpdir()}},vscode);
 t.after(()=>{for(const s of subscriptions)s.dispose?.();});await commands.get('inform.studio.open')();await handle({action:'connect',deviceId:'r'});
 // A foreground click interrupts an abortable read but waits for its cleanup.
 let aborted=false,releaseCleanup;
 const pendingRead=session.run('background',(_,signal)=>new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>{aborted=true;releaseCleanup=()=>reject(new Error('cancelled background'));},{once:true});
 }),{background:true}).catch(()=>{});
 await new Promise(resolve=>setImmediate(resolve));
 const actionCount=actions;
 const click=handle({action:'robotRead',deviceId:'r'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(aborted,true);assert.equal(actions,actionCount);
 releaseCleanup();await pendingRead;await click;
 assert.equal(actions,actionCount+1);assert.equal(session.busy,false);
 for(const cancel of [false,true]){
  let release;const pending=session.run('background',()=>new Promise(resolve=>{release=resolve;}),{background:true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(states.at(-1).busy,false);const before=actions;const foreground=handle({action:'robotRead',deviceId:'r'});await new Promise(resolve=>setImmediate(resolve));assert.equal(actions,before);
  if(cancel){await handle({action:'disconnect',deviceId:'r'});assert.equal(states.at(-1).connection.connected,false);}
  release();await pending;await foreground;assert.equal(actions,before+(cancel?0:1));assert.equal(states.at(-1).busy,false);
 }
});


test('diagnostic tab starts recurring reads only when connected and discards a late response after leaving',async t=>{
 const {createEngineering}=require('../src/studio-engineering');
 const d={id:'diag',watches:['B1']},project={activeId:d.id,device:()=>d,folder:()=>os.tmpdir()};
 const poller=new LivePoller({autoStart:false,now:()=>Date.now()+10000});t.after(()=>poller.dispose());
 let connected=false,reads=0,release;const session={get connected(){return connected;},run:async(_,fn)=>fn({},undefined)};
 const sample={quality:'good',values:[],finished:new Date().toISOString()};
 const engine=createEngineering({project,vscode:{window:{}},session:()=>session,poller,publish(){},monitorFactory:()=>({sample:async()=>{reads++;if(reads===3)return new Promise(r=>{release=r;});return {...sample};}})});t.after(()=>engine.dispose());
 engine.setVisible(d,true);await poller.tick();assert.equal(reads,0);
 connected=true;engine.setVisible(d,true);await poller.tick();await poller.tick();assert.equal(reads,2);assert.equal(engine.view(d).enabled,true);
 const pending=poller.tick();while(!release)await new Promise(r=>setImmediate(r));engine.setVisible(d,false);release({...sample});await pending;await poller.tick();assert.equal(reads,3);assert.equal(engine.view(d).enabled,false);assert.equal(engine.view(d).sample.quality,'unknown');
 engine.setVisible(d,true);await poller.tick();assert.equal(reads,4);connected=false;await poller.tick();assert.equal(engine.view(d).enabled,false);
});

test('visible viewer loads each robot mapping and reads connected robots while the selection is offline, stopping on hide/disconnect',async t=>{
 const {importModel,saveMapping}=require('../src/robot-model');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-live-multi-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const first=await startSimulator({filePort:0,monitorPort:0}),second=await startSimulator({filePort:0,monitorPort:0});t.after(()=>first.close());t.after(()=>second.close());
 const devices=[first,second,{}].map((sim,i)=>({id:'r'+i,host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,profile:'yrc1000micro',readOnly:true}));
 const sessions=new Map(devices.map(d=>[d.id,new RobotSession(d,undefined,async()=>async()=>{})]));t.after(()=>{for(const s of sessions.values())s.dispose();});
 await sessions.get('r0').connect();await sessions.get('r1').connect();
 for(const [i,d] of devices.slice(0,2).entries()){
  const folder=path.join(root,d.id);await fs.mkdir(folder);
  const urdf=path.join(folder,'source.urdf');await fs.writeFile(urdf,`<robot name="${d.id}"><link name="base"/><link name="tip"/><joint name="axis${i}" type="continuous"><parent link="base"/><child link="tip"/><axis xyz="0 0 1"/></joint></robot>`);
  await importModel(urdf,folder,folder);await saveMapping(folder,{confirmed:true,group:1,joints:[{name:'axis'+i,scales:[(i+1)*0.000001,0,0,0,0,0,0,0],offset:i*0.1}]});
 }
 const poller=new LivePoller({autoStart:false,now:()=>Number.MAX_SAFE_INTEGER});t.after(()=>poller.dispose());
 const project={root,activeId:'r2',data:{devices},device:()=>devices[2],folder:d=>path.join(root,d.id)};
 const studio=createRobotTools({project,vscode:{window:{}},session:d=>sessions.get(d.id),publish(){},post(){},poller,poseSource:()=> 'hses'});t.after(()=>studio.dispose());
 studio.setVisible(devices,true);await poller.tick();await poller.tick();
 for(const [i,d] of devices.slice(0,2).entries()){
  const state=studio.view(d);assert.equal(state.enabled,true);assert.equal(state.live.quality,'good');assert.equal(state.live.modelQuality,'good');assert.equal(state.model.name,d.id);
  assert.deepEqual(state.live.joints,{['axis'+i]:i*0.1+state.live.pulses[0]*(i+1)*0.000001});
 }
 assert.equal(studio.view(devices[2]).enabled,false);
 const last=studio.view(devices[0]).lastPose;assert.deepEqual(last.joints,studio.view(devices[0]).live.joints);
 const snapshot=structuredClone(studio.view(devices[0]).live);studio.setManual(devices[0],true);const stoppedCount=first.requests.length;
 assert.deepEqual(studio.view(devices[0]).live,{...snapshot,quality:'paused',reason:'Messwerte angehalten · Modellpose lokal bearbeitbar'});studio.setManual(devices[0],true);assert.equal(studio.view(devices[0]).live.tool,snapshot.tool);
 project.activeId='r0';await studio.handle({action:'robotLoad'},devices[0]);assert.equal(studio.view(devices[0]).live.quality,'paused');assert.equal(studio.view(devices[0]).live.tool,snapshot.tool);project.activeId='r2';
 studio.setVisible(devices,false);studio.setVisible(devices,true);await poller.tick();await poller.tick();
 assert.equal(studio.view(devices[0]).live.quality,'paused');assert.deepEqual(studio.view(devices[0]).live.pulses,snapshot.pulses);assert.equal(first.requests.length,stoppedCount);assert.equal(studio.view(devices[0]).manual,true);assert.equal(studio.view(devices[1]).enabled,true);assert.deepEqual(studio.view(devices[0]).lastPose,last);
 studio.setManual(devices[0],false);studio.setVisible(devices,true);await poller.tick();await poller.tick();assert.ok(first.requests.length>stoppedCount);
 studio.pause(devices[0]);sessions.get('r0').disconnect();const firstCount=first.requests.length,secondCount=second.requests.length;
 await poller.tick();assert.equal(first.requests.length,firstCount);assert.ok(second.requests.length>secondCount);assert.equal(studio.view(devices[1]).enabled,true);
 studio.setVisible(devices,false);const count=second.requests.length;await poller.tick();assert.equal(second.requests.length,count);assert.equal(studio.view(devices[1]).enabled,false);
 studio.setVisible(devices,true);await poller.tick();assert.equal(studio.view(devices[0]).enabled,false);assert.equal(studio.view(devices[1]).live.quality,'good');
 assert.ok([...first.requests,...second.requests].every(p=>[0x74,0x75].includes(p.readUInt16LE(24))));
});

test('automatic pose reads discard late replies after hiding the viewer',async t=>{
 const d={id:'r'},project={root:'old',activeId:'r',device:()=>d};let release;
 const poller=new LivePoller({autoStart:false});t.after(()=>poller.dispose());
 const studio=createRobotTools({project,vscode:{window:{}},session:()=>({connected:true,run:async()=>new Promise(resolve=>{release=resolve;})}),publish(){},poller,poseSource:()=> 'hses'});t.after(()=>studio.dispose());
 studio.setVisible([d],true);const pending=poller.tick();studio.setVisible([d],false);
 release({pulses:{axes:[1,2,3,4,5,6],axisCount:6},pulsesAt:new Date().toISOString()});await pending;
 assert.equal(studio.view(d).enabled,false);assert.equal(studio.view(d).live.quality,'unknown');
});

test('parallel diagnostics retain each robot sample and stopping one robot discards only its late reply',async t=>{
 const {createEngineering}=require('../src/studio-engineering');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-parallel-diagnosis-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const devices=[{id:'first'},{id:'second'}],project={root,activeId:'first',device:()=>devices[0],folder:()=>root};
 const poller=new LivePoller({autoStart:false,now:()=>Number.MAX_SAFE_INTEGER});t.after(()=>poller.dispose());let release,slow=false;
 const engine=createEngineering({project,vscode:{window:{}},session:()=>({connected:true,run:async(_,fn)=>fn()}),poller,publish(){},monitorFactory:d=>({sample:async()=>{const result={quality:'good',values:[],finished:new Date().toISOString(),job:{name:d.id}};if(slow)return new Promise(resolve=>{release=()=>resolve(result);});return result;}})});t.after(()=>engine.dispose());
 engine.setVisible(devices,true);await poller.tick();await poller.tick();
 for(const d of devices)assert.equal(engine.view(d).sample.job.name,d.id);
 slow=true;const pending=poller.tick();while(!release)await new Promise(resolve=>setImmediate(resolve));engine.pause(devices[0]);release();await pending;
 assert.equal(engine.view(devices[0]).enabled,false);assert.equal(engine.view(devices[0]).sample.quality,'unknown');assert.equal(engine.view(devices[1]).enabled,true);
 engine.setVisible(devices,false);assert.equal(engine.view(devices[1]).enabled,false);
});

async function visibleSymbolFixture(t) {
 const {createEngineering}=require('../src/studio-engineering');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-visible-symbols-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await fs.writeFile(path.join(root,'.inform-symbols.json'),JSON.stringify({signals:Object.fromEntries(Array.from({length:9},(_,i)=>['IN#('+(i+1)+')','Signal '+(i+1)]))}));
 const device={id:'visible',profile:'yrc1000micro',readOnly:true},project={root,activeId:device.id,device:()=>device,folder:()=>root};
 let clock=Date.now(),connected=false,foreground=false,read=async(_,args)=>args.index+10;const calls=[],runs=[];
 const poller=new LivePoller({autoStart:false,now:()=>clock});t.after(()=>poller.dispose());
 const session={get connected(){return connected;},run:async(label,fn,options)=>{runs.push({label,options});return fn({},new AbortController().signal);}};
 const engine=createEngineering({project,vscode:{window:{}},service:()=>({storage:root}),session:()=>session,requireOnline:s=>assert.equal(s.connected,true),poller,publish(){},monitorFactory:()=>({}),foregroundBusy:()=>foreground,now:()=>clock,robotFactory:()=>({execute:async(operation,args,options)=>{calls.push({operation,...args,options});return read(operation,args);}})});t.after(()=>engine.dispose());
 await engine.handle({action:'readSymbols',tab:'variables'},device);engine.setCatalogVisible(device,true,'variables');
 return {engine,device,project,poller,calls,runs,advance:ms=>{clock+=ms;},connect:value=>{connected=value;},foreground:value=>{foreground=value;},read:fn=>{read=fn;},keys:(keys,tab='variables')=>engine.setVisibleSymbols(device,{keys,tab})};
}

test('visible catalog polling reads only validated viewport addresses, refreshes them, prunes old values and expires stale samples',async t=>{
 const f=await visibleSymbolFixture(t);
 assert.equal(f.keys(['B0','B1','B1','B999','IN#(1)','invalid']),true);
 assert.equal(f.keys('B0'),false);assert.equal(f.keys(Array(257).fill('B0')),false);assert.equal(f.keys(['B2'],'ios'),false);
 await f.poller.tick();assert.equal(f.calls.length,0,'offline registrations never open a connection');
 f.connect(true);await f.poller.tick();assert.deepEqual(f.calls.map(c=>c.operation+':'+c.index),['readB:0','readB:1']);
 assert.ok(f.runs.every(r=>r.options.background===true));assert.ok(f.calls.every(c=>c.options.allowWrite===undefined));
 assert.equal(f.engine.view(f.device).symbolValues.B1.value,11);assert.equal(f.engine.view(f.device).symbolPolling.count,2);
 await f.poller.tick();assert.equal(f.calls.length,2,'reads use the shared interval, never accumulate');
 f.advance(1000);await f.poller.tick();assert.equal(f.calls.length,4);
 f.keys(['B3']);await f.poller.tick();assert.equal(f.calls.at(-1).index,3);assert.deepEqual(Object.keys(f.engine.view(f.device).symbolValues),['B3']);
 f.advance(6000);assert.equal(f.engine.view(f.device).symbolValues.B3.quality,'unknown');
 await f.poller.tick();assert.equal(f.engine.view(f.device).symbolValues.B3.quality,'good');
 f.keys([]);const count=f.calls.length;await f.poller.tick();assert.equal(f.calls.length,count);
});

test('position header snapshot uses only fresh values of the active connected device without robot traffic',async t=>{
 const f=await visibleSymbolFixture(t);
 f.connect(true);f.read(async()=>({type:18,figure:0,tool:1,user:1,extended:0,axes:[400000,296000,140000,1800000,0,-900000,0,0]}));
 f.keys(['P40']);await f.poller.tick();const count=f.calls.length;
 const values=f.engine.cachedPositionValues(f.device);assert.equal(values.P40.value.axes[0],400000);assert.equal(f.calls.length,count);
 values.P40.value.axes[0]=0;assert.equal(f.engine.cachedPositionValues(f.device).P40.value.axes[0],400000);
 assert.deepEqual(f.engine.cachedPositionValues({id:'other'}),{});
 f.advance(6000);assert.deepEqual(f.engine.cachedPositionValues(f.device),{});
 f.advance(1000);await f.poller.tick();assert.ok(f.engine.cachedPositionValues(f.device).P40);
 f.connect(false);assert.deepEqual(f.engine.cachedPositionValues(f.device),{});
 f.connect(true);f.project.root+='-other';assert.deepEqual(f.engine.cachedPositionValues(f.device),{});
});

test('position header reads missing offscreen P points only from the existing connection and discards changed targets',async t=>{
 const f=await visibleSymbolFixture(t),value={type:18,figure:0,tool:1,user:1,extended:0,axes:[400000,296000,140000,1800000,0,-900000,0,0]};
 f.read(async()=>value);
 assert.deepEqual(await f.engine.positionHeaderValues(f.device,['P31']),{});assert.equal(f.calls.length,0);
 f.connect(true);f.keys(['P40']);await f.poller.tick();let count=f.calls.length;
 const result=await f.engine.positionHeaderValues(f.device,['P40','P31','P31','B0','JOB:OTHER']);
 assert.equal(f.calls.length,count+1);assert.equal(f.calls.at(-1).operation,'readP');assert.equal(f.calls.at(-1).index,31);
 assert.deepEqual(result.P31.value,value);assert.deepEqual(result.P40.value,value);
 assert.ok(f.calls.every(call=>call.options.allowWrite===undefined));
 let release;f.read(()=>new Promise(resolve=>{release=resolve;}));
 const pending=f.engine.positionHeaderValues(f.device,['P32']);while(!release)await new Promise(resolve=>setImmediate(resolve));
 f.project.root+='-changed';release(value);assert.deepEqual(await pending,{});
});

test('visible I/O bits share byte reads and tab changes cannot keep variable subscriptions running',async t=>{
 const f=await visibleSymbolFixture(t);f.connect(true);f.keys(['B0']);
 f.engine.setCatalogVisible(f.device,true,'ios');await f.poller.tick();assert.equal(f.calls.length,0);
 assert.equal(f.keys(['B0'],'ios'),false);assert.equal(f.keys(['B0'],'variables'),false);
 f.keys(Array.from({length:9},(_,i)=>'IN#('+(i+1)+')'),'ios');f.read(async(_,args)=>args.index===1?129:1);await f.poller.tick();
 assert.deepEqual(f.calls.map(c=>[c.operation,c.index]),[['readIO',1],['readIO',2]]);
 const values=f.engine.view(f.device).symbolValues;assert.equal(values['IN#(1)'].value,true);assert.equal(values['IN#(2)'].value,false);assert.equal(values['IN#(8)'].value,true);assert.equal(values['IN#(9)'].value,true);
});

test('user input groups poll visible ranges, share bytes and invalidate values on definition refresh',async t=>{
 const f=await visibleSymbolFixture(t),file=path.join(f.project.root,'USRGRPIN.DAT');
 await fs.writeFile(file,'//USRGRPIN 1\n///NAME Offset\n7,10,0\n//USRGRPIN 2\n///NAME Empty\n0,0,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);f.engine.setCatalogVisible(f.device,true,'ios');
 f.connect(true);f.keys(['IGU#(1)','IGU#(2)','IN#(8)'],'ios');f.read(async(_,args)=>args.index===1?64:85);
 await f.poller.tick();
 assert.deepEqual(f.calls.map(c=>[c.operation,c.index]),[['readIO',1],['readIO',2]]);
 assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'].value,341);
 assert.equal(f.engine.view(f.device).symbolValues['IN#(8)'].value,false);
 assert.equal(f.engine.view(f.device).symbolValues['IGU#(2)'],undefined);
 let release;f.advance(1000);f.read(()=>new Promise(resolve=>{release=resolve;}));const pending=f.poller.tick();assert.ok(release);
 await fs.writeFile(file,'//USRGRPIN 1\n///NAME New range\n17,8,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);release(255);await pending;
 assert.deepEqual(f.engine.view(f.device).symbolValues,{});
 f.read(async()=>42);f.keys(['IGU#(1)'],'ios');await f.poller.tick();
 assert.equal(f.calls.at(-1).index,3);assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'].value,42);
 f.advance(1000);f.read(async()=>{throw Error('group timeout');});await f.poller.tick();
 assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'].quality,'unknown');
 assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'].value,undefined);
});

test('output group live and manual reads share output bytes and discard changed definitions',async t=>{
 const f=await visibleSymbolFixture(t),file=path.join(f.project.root,'USRGRPOT.DAT');
 await fs.writeFile(file,'//USRGRPOT 1\n///NAME Offset\n7,10,0\n//USRGRPOT 2\n///NAME Empty\n0,0,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);f.engine.setCatalogVisible(f.device,true,'ios');
 f.connect(true);f.keys(['OGU#(1)','OGU#(2)','OT#(8)'],'ios');f.read(async(_,args)=>args.index===1001?64:85);
 await f.poller.tick();assert.deepEqual(f.calls.map(c=>[c.operation,c.index]),[['readIO',1001],['readIO',1002]]);
 assert.equal(f.engine.view(f.device).symbolValues['OGU#(1)'].value,341);assert.equal(f.engine.view(f.device).symbolValues['OGU#(2)'],undefined);
 let release;f.advance(1000);f.read(()=>new Promise(resolve=>{release=resolve;}));const pending=f.poller.tick();assert.ok(release);
 await fs.writeFile(file,'//USRGRPOT 1\n///NAME Wide\n2,32,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);release(255);await pending;
 assert.deepEqual(f.engine.view(f.device).symbolValues,{});
 f.read(async()=>255);await f.engine.handle({action:'readSymbolValue',key:'OGU#(1)',tab:'ios'},f.device);
 assert.equal(f.engine.view(f.device).symbolValues['OGU#(1)'].value,4294967295);
 assert.equal(f.calls.at(-1).index,1005);
 await fs.writeFile(file,'//USRGRPOT 1\n0,0,0');
 await assert.rejects(f.engine.handle({action:'readSymbolValue',key:'OGU#(1)',tab:'ios'},f.device));
 assert.equal(f.engine.view(f.device).symbolValues['OGU#(1)'],undefined);
});

test('hiding an input group during a multi-byte read prevents further requests or partial values',async t=>{
 const f=await visibleSymbolFixture(t);
 await fs.writeFile(path.join(f.project.root,'USRGRPIN.DAT'),'//USRGRPIN 1\n///NAME Wide\n2,32,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);f.engine.setCatalogVisible(f.device,true,'ios');
 f.connect(true);f.keys(['IGU#(1)'],'ios');let release;
 f.read(()=>new Promise(resolve=>{release=resolve;}));const pending=f.poller.tick();assert.ok(release);
 f.engine.setCatalogVisible(f.device,false,'ios');release(255);await pending;
 assert.equal(f.calls.length,1);assert.deepEqual(f.engine.view(f.device).symbolValues,{});
});

test('foreground actions interrupt multi-byte groups between requests without a failure backoff',async t=>{
 const f=await visibleSymbolFixture(t);
 await fs.writeFile(path.join(f.project.root,'USRGRPIN.DAT'),'//USRGRPIN 1\n///NAME Wide\n2,32,0');
 await f.engine.handle({action:'readSymbols',tab:'ios'},f.device);f.engine.setCatalogVisible(f.device,true,'ios');
 f.connect(true);f.keys(['IGU#(1)'],'ios');
 f.read(async()=>{f.foreground(true);return 255;});await f.poller.tick();
 assert.equal(f.calls.length,1);assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'],undefined);
 f.foreground(false);f.advance(1000);f.read(async()=>255);await f.poller.tick();
 assert.equal(f.calls.length,6);assert.equal(f.engine.view(f.device).symbolValues['IGU#(1)'].value,4294967295);
});

test('visible reads yield between requests for foreground work and rotate slow batches within a bounded time slice',async t=>{
 const f=await visibleSymbolFixture(t);f.connect(true);f.keys(['B0','B1','B2']);
 f.read(async(_,args)=>{f.advance(600);return args.index;});await f.poller.tick();assert.deepEqual(f.calls.map(c=>c.index),[0]);
 f.advance(400);await f.poller.tick();assert.deepEqual(f.calls.map(c=>c.index),[0,1]);
 f.advance(400);await f.poller.tick();assert.deepEqual(f.calls.map(c=>c.index),[0,1,2]);
 f.advance(400);f.read(async(_,args)=>{f.foreground(true);return args.index;});await f.poller.tick();assert.deepEqual(f.calls.map(c=>c.index),[0,1,2,0]);
});

test('viewport, tab, project, device and connection changes discard late catalog replies and stop obsolete reads',async t=>{
 for(const mode of ['viewport','hidden','device','project','disconnect','pause']){
  const f=await visibleSymbolFixture(t);f.connect(true);f.keys(['B0']);let release;
  f.read(()=>new Promise(resolve=>{release=resolve;}));const pending=f.poller.tick();assert.ok(release);
  if(mode==='viewport')f.keys(['B1']);
  if(mode==='hidden')f.engine.setCatalogVisible(f.device,false,'variables');
  if(mode==='device'){f.project.device=()=>({...f.device,id:'other'});f.project.activeId='other';}
  if(mode==='project')f.project.root+='-other';
  if(mode==='disconnect')f.connect(false);
  if(mode==='pause')f.engine.pause();
  release(77);await pending;assert.equal(f.engine.view(f.device).symbolValues.B0,undefined,mode);
  f.read(async()=>99);f.advance(1000);await f.poller.tick();
  assert.equal(f.calls.length,mode==='viewport'?2:1,mode);
  if(mode==='viewport')assert.equal(f.engine.view(f.device).symbolValues.B1.value,99);
 }
});

test('visible polling erases failed values, backs off and recovers without restarting the view',async t=>{
 const f=await visibleSymbolFixture(t);f.connect(true);f.keys(['B0']);await f.poller.tick();
 f.read(async()=>{throw Error('Read timeout');});f.advance(1000);await f.poller.tick();
 assert.equal(f.engine.view(f.device).symbolValues.B0.quality,'unknown');assert.equal(f.engine.view(f.device).symbolValues.B0.value,undefined);
 assert.match(f.engine.view(f.device).symbolValues.B0.reason,/timeout/);const count=f.calls.length;
 f.advance(1000);await f.poller.tick();assert.equal(f.calls.length,count);
 f.read(async()=>42);f.advance(4000);await f.poller.tick();assert.equal(f.engine.view(f.device).symbolValues.B0.value,42);
 f.engine.setCatalogVisible(f.device,false);await f.poller.tick();assert.deepEqual(f.engine.view(f.device).symbolValues,{});
 f.engine.setCatalogVisible(f.device,true,'variables');f.keys(['B1']);await f.poller.tick();assert.equal(f.engine.view(f.device).symbolValues.B1.value,42);
});

test('viewer job status follows the selected robot and expires controller data without confusing step and line',async()=>{
 const {viewerJobStatus}=await import('../frontend/viewer-job-status.mjs');
 const now=Date.now(),state={activeId:'r1',devices:[{id:'r1',name:'Roboter 1'},{id:'r2',name:'Roboter 2'}],connection:{state:'online'},engineering:{sample:{quality:'good',at:new Date(now).toISOString(),job:{name:'MAIN',step:0,line:12}}}};
 assert.deepEqual(viewerJobStatus(state,now),{robot:'Roboter 1',name:'MAIN',step:0,line:12,quality:'Live'});
 assert.equal(viewerJobStatus(state,now+5001).name,'Unbekannt');
 state.connection.state='offline';assert.equal(viewerJobStatus(state,now).step,'—');
 state.connection.state='online';state.activeId='r2';state.engineering={sample:{quality:'partial',at:new Date(now).toISOString(),job:{name:'HANDLING',step:7,line:23}}};
 assert.equal(viewerJobStatus(state,now).robot,'Roboter 2');assert.equal(viewerJobStatus(state,now).step,7);
 delete state.engineering.sample.job;assert.equal(viewerJobStatus(state,now).name,'Unbekannt');
 state.engineering.sample.quality='unknown';assert.equal(viewerJobStatus(state,now).quality,'Keine aktuellen Werte');
});

test('job text marks mapped source lines only for fresh matching controller jobs',async()=>{
 const {viewerJobText}=await import('../frontend/viewer-job-status.mjs'),now=Date.now();
 const state={activeId:'r',devices:[{id:'r',name:'R'}],connection:{state:'online'},engineering:{sample:{quality:'good',at:new Date(now).toISOString(),job:{name:'MAIN',line:1,step:99}},activeJob:{name:'MAIN',text:'/JOB',instructions:[{controllerLine:1,line:7}]}}};
 assert.equal(viewerJobText(state,now).activeLine,7);
 assert.equal(viewerJobText(state,now+5001).activeLine,undefined);
 state.engineering.sample.job.line=9;assert.equal(viewerJobText(state,now).activeLine,undefined);
 state.engineering.sample.job.line=1;state.engineering.sample.job.name='OTHER';assert.equal(viewerJobText(state,now).activeLine,undefined);
 state.engineering.sample.job.name='MAIN';state.connection.state='offline';assert.equal(viewerJobText(state,now).activeLine,undefined);assert.equal(viewerJobText(state,now).source.text,'/JOB');
});

test('job window hides headers and retains controller numbers and source-line highlight mapping',async()=>{
 const {viewerProgramLines,viewerJobText}=await import('../frontend/viewer-job-status.mjs');
 const source={name:'MAIN',text:'/JOB\n//NAME MAIN\n//POS\n///NPOS 0,0,0,0,0,0\n//INST\n///ATTR SC,RW\nNOP\nWAIT IN#(1)=ON\nEND\n',instructions:[{line:7,controllerLine:0},{line:8,controllerLine:1},{line:9,controllerLine:2}]};
 const lines=viewerProgramLines(source);assert.deepEqual(lines,[{text:'NOP',line:7,controllerLine:0},{text:'WAIT IN#(1)=ON',line:8,controllerLine:1},{text:'END',line:9,controllerLine:2}]);
 const state={connection:{state:'online'},engineering:{activeJob:source,sample:{quality:'good',at:new Date().toISOString(),job:{name:'MAIN',line:0}}}};
 assert.equal(viewerJobText(state).activeLine,7);
 assert.equal(lines.find(item=>item.line===viewerJobText(state).activeLine).text,'NOP');
 state.engineering.sample.job.line=1;assert.equal(viewerJobText(state).activeLine,8);
 state.engineering.sample.job.line=-1;assert.equal(viewerJobText(state).activeLine,undefined);
 assert.deepEqual(viewerProgramLines({text:'/JOB\n//NAME EMPTY'}),[]);
});


test('webview coalesces state bursts into one frame and renders the latest state',async()=>{
 const vm=require('node:vm');
 const source=await fs.readFile(path.resolve(__dirname,'../resources/studio.js'),'utf8');
 const frames=[],rendered=[];
 const sandbox={acquireVsCodeApi:()=>({}),requestAnimationFrame:callback=>frames.push(callback),capture:value=>rendered.push(value)};
 vm.createContext(sandbox);
 vm.runInContext(source.slice(0,source.indexOf('const labels ='))+'\nfunction render(){ capture(state); }',sandbox);
 vm.runInContext('for(let i=0;i<100;i++){state={sequence:i};scheduleRender();}',sandbox);
 assert.equal(frames.length,1);assert.equal(rendered.length,0);
 frames.shift()();assert.equal(rendered[0].sequence,99);
 vm.runInContext('state={sequence:100};scheduleRender();',sandbox);
 assert.equal(frames.length,1);frames.shift()();assert.equal(rendered[1].sequence,100);
});
