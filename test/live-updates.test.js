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
 await studio.handle({action:'robotStop'},d);const count=sim.requests.length;await poller.tick();assert.equal(sim.requests.length,count);assert.equal(studio.view(d).live.quality,'unknown');
});
test('live pulse reading works before URDF calibration and never guesses joint angles',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-live-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const sim=await startSimulator({filePort:0,monitorPort:0});t.after(()=>sim.close());const d={id:'r',name:'Test',host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,profile:'yrc1000micro',readOnly:true};
 await importPreset('hc20dtp',path.resolve(__dirname,'..'),root);const session=new RobotSession(d,undefined,async()=>async()=>{});t.after(()=>session.dispose());await session.connect();
 const studio=createRobotTools({project:{root,activeId:'r',device:()=>d,folder:()=>root},vscode:{window:{}},context:{},session:()=>session,service:()=>({storage:root}),publish:()=>{},post:()=>{},busy:()=>true,requireOnline:()=>{}});t.after(()=>studio.dispose());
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
 for(const cancel of [false,true]){
  let release;const pending=session.run('background',()=>new Promise(resolve=>{release=resolve;}),{background:true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(states.at(-1).busy,false);const before=actions;const foreground=handle({action:'robotRead',deviceId:'r'});await new Promise(resolve=>setImmediate(resolve));assert.equal(actions,before);
  if(cancel)await handle({action:'disconnect',deviceId:'r'});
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
