'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CATALOG,encode,packet,HsesRobot}=require('../src/hses-robot');
const {HsesClient}=require('../src/hses-client');
const {startSimulator}=require('../tools/studio-simulator');
test('44 documented robot commands have typed operations; golden control and movement layouts',()=>{
  assert.equal(new Set(CATALOG.map(c=>c.command)).size,44);
  for(const c of CATALOG){const r=encode(c.id,c.example);assert.ok(r.data.length<=479);assert.ok(r.size<=479);}
  const servo=packet(encode('servo',{on:true}),23);assert.equal(servo.toString('hex'),'594552432000040003010017000000003939393939393939830002000110000001000000');
  const job=encode('selectJob',{instance:1,name:'MAIN',line:32});assert.equal(job.attribute,0);assert.equal(job.service,2);assert.equal(job.data.length,36);assert.equal(job.data.toString('ascii',0,4),'MAIN');assert.equal(job.data.readUInt32LE(32),32);
  const args=structuredClone(CATALOG.find(c=>c.id==='moveCartesian').example);args.pose=[123000,-2000,3000,10000,20000,-30000];args.tool=7;args.base=[10,20,30];args.stationAxes=[11,22,33,44,55,66];
  const move=encode('moveCartesian',args);assert.equal(move.data.length,104);assert.equal(move.data.readInt32LE(20),123000);assert.equal(move.data.readInt32LE(40),-30000);assert.equal(move.data.readInt32LE(44),0);assert.equal(move.data.readInt32LE(60),7);assert.equal(move.data.readInt32LE(68),10);assert.equal(move.data.readInt32LE(100),66);
  const pulse=encode('movePulse',CATALOG.find(c=>c.id==='movePulse').example);assert.equal(pulse.data.length,88);assert.equal(pulse.data.readUInt32LE(12),100);
  assert.equal(encode('readManyB',{index:9,count:2}).data.toString('hex'),'02000000');assert.equal(encode('writeManyI',{index:0,values:[-1,32767]}).data.toString('hex'),'02000000ffffff7f');
});
test('reject unsupported fields, nonfinite values, I/O writes, count overflow and invalid movement groups',()=>{
  for(const [id,args]of [['writeIO',{index:1001,value:1}],['writeManyIO',{index:2956,values:[1,2]}],['writeMREG',{index:560,value:1}],['readMREG',{index:1000}],['readManyB',{index:0,count:3}],['readManyP',{index:0,count:10}],['readManyD',{index:65535,count:2}],['writeR',{index:0,value:Infinity}],['writeR',{index:0,value:1e40}],['writeI',{index:0,value:32768}],['writeS',{index:0,value:'ä'}],['readB',{index:1,value:7}],['servo',{on:1}]])assert.throws(()=>encode(id,args),id);
  const args=structuredClone(CATALOG.find(c=>c.id==='moveCartesian').example);assert.throws(()=>encode('moveCartesian',{...args,station:1}));assert.throws(()=>encode('moveCartesian',{...args,speed:0}));assert.throws(()=>encode('moveCartesian',{...args,motion:2,speedType:0}));
});
test('all read and write families exchange through loopback, variable values persist',async t=>{
  const sim=await startSimulator({filePort:0,monitorPort:0,allowWrites:true});t.after(()=>sim.close());const client=new HsesRobot({host:'127.0.0.1',monitorPort:sim.monitorPort,readOnly:false});
  for(const c of CATALOG)await client.execute(c.id,c.example,{allowWrite:true});
  await client.execute('writeManyD',{index:7,values:[-2147483648,2147483647]},{allowWrite:true});assert.deepEqual(await client.execute('readManyD',{index:7,count:2}),[-2147483648,2147483647]);
  await client.execute('writeR',{index:2,value:1.25},{allowWrite:true});assert.equal(await client.execute('readR',{index:2}),1.25);
  const files=new HsesClient({host:'127.0.0.1',port:sim.filePort});assert.ok((await files.list()).includes('MAIN.JBI'));await files.deleteJob('MAIN.JBI');assert.ok(!(await files.list()).includes('MAIN.JBI'));
});
test('read-only and missing authorization send zero write datagrams; lost ACK is uncertain and never retried',async t=>{
  const sim=await startSimulator({filePort:0,monitorPort:0,allowWrites:true,dropWriteReplies:true});t.after(()=>sim.close());
  const config={host:'127.0.0.1',monitorPort:sim.monitorPort,timeoutMs:30};await assert.rejects(new HsesRobot(config).execute('start',{}, {allowWrite:true}),/gesperrt/);const client=new HsesRobot({...config,readOnly:false});await assert.rejects(client.execute('start'),/gesperrt/);assert.equal(sim.requests.length,0);
  await assert.rejects(client.execute('start',{}, {allowWrite:true}),e=>e.uncertain===true);assert.equal(sim.requests.length,1);
  const controller=new AbortController();controller.abort();await assert.rejects(client.execute('start',{}, {allowWrite:true,signal:controller.signal}));assert.equal(sim.requests.length,1);
  await assert.rejects(new HsesClient({host:'127.0.0.1',port:sim.filePort,timeoutMs:30}).deleteJob('MAIN.JBI'),e=>e.uncertain===true);assert.equal(sim.requests.length,2);
});
test('controller rejection differs from an uncertain write',async t=>{const sim=await startSimulator({filePort:0,monitorPort:0});t.after(()=>sim.close());const client=new HsesRobot({host:'127.0.0.1',monitorPort:sim.monitorPort,readOnly:false});await assert.rejects(client.execute('start',{}, {allowWrite:true}),e=>e.controller===true&&!e.uncertain);});
test('micro six-axis replies decode without fabricating additional measured axes',async t=>{
  const socket=require('node:dgram').createSocket('udp4');await new Promise(r=>socket.bind(0,'127.0.0.1',r));t.after(()=>new Promise(r=>socket.close(r)));let malformed=false;
  socket.on('message',(request,remote)=>{const command=request.readUInt16LE(24),size=malformed?43:command===0x75?44:24,b=Buffer.alloc(32+size);b.write('YERC');b.writeUInt16LE(32,4);b.writeUInt16LE(size,6);b[8]=3;b[9]=1;b[10]=1;b[11]=request[11];b[24]=0x81;b.writeUInt32LE(0x80000000,12);if(!malformed)for(let i=0;i<6;i++)b.writeInt32LE(i+1,32+(command===0x75?20:0)+i*4);socket.send(b,remote.port,remote.address);});
  const client=new HsesRobot({host:'127.0.0.1',monitorPort:socket.address().port});const position=await client.execute('position',{instance:1});assert.equal(position.axisCount,6);assert.deepEqual(position.axes,[1,2,3,4,5,6,0,0]);assert.deepEqual((await client.execute('torque',{instance:1})).raw,[1,2,3,4,5,6]);malformed=true;await assert.rejects(client.execute('position',{instance:1}),/Antwortlänge/);
});
test('Studio gates real wire writes by device policy, confirmation, cancellation and fresh controller state',async t=>{
  const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');const root=await fs.mkdtemp(path.join(os.tmpdir(),'pid-control-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const sim=await startSimulator({filePort:0,monitorPort:0,allowWrites:true});t.after(()=>sim.close());
  const d={id:'r',name:'Test',host:'127.0.0.1',port:sim.filePort,monitorPort:sim.monitorPort,profile:'yrc1000micro',readOnly:true},project={root,activeId:'r',device:()=>d,folder:()=>root};const current=new (require('../src/studio-session').RobotSession)(d,undefined,async()=>async()=>{});t.after(()=>current.dispose());await current.connect();let accept=()=>undefined;
  const studio=require('../src/studio-robot').createRobotTools({project,vscode:{window:{showWarningMessage:async()=>accept()}},context:{extensionUri:{fsPath:path.resolve(__dirname,'..')}},session:()=>current,service:()=>({storage:root}),publish:()=>{},busy:()=>true,requireOnline:s=>{if(!s.connected)throw new Error('Offline');},post:()=>{}});t.after(()=>studio.dispose());
  await assert.rejects(studio.handle({action:'hsesExecute',operation:'servo',args:{on:true}},d),/lesend/);assert.equal(sim.requests.length,0);
  d.readOnly=false;await studio.handle({action:'hsesExecute',operation:'servo',args:{on:true}},d);assert.equal(sim.requests.length,0);
  accept=()=>{studio.pause();return 'Ausführen';};await assert.rejects(studio.handle({action:'hsesExecute',operation:'servo',args:{on:true}},d),/abgebrochen/);assert.equal(sim.requests.length,0);
  accept=()=> 'Ausführen';await assert.rejects(studio.handle({action:'hsesExecute',operation:'start',args:{}},d),/Servo/);assert.ok(!sim.requests.some(b=>b.readUInt16LE(24)===0x86));
  await studio.handle({action:'hsesExecute',operation:'servo',args:{on:true}},d);assert.equal(sim.requests.filter(b=>b.readUInt16LE(24)===0x83).length,1);const audit=await fs.readdir(path.join(root,'control'));const records=await Promise.all(audit.map(n=>fs.readFile(path.join(root,'control',n),'utf8').then(JSON.parse)));assert.ok(records.some(r=>r.operation==='servo'&&r.state==='acknowledged'));
});


test('string variables preserve trailing spaces for byte-exact write verification',()=>{
 for(const kind of ['S','S32'])for(const value of ['', 'ABC ', '   ']){
  const payload=encode('write'+kind,{index:0,value}).data;
  assert.equal(encode('read'+kind,{index:0}).decode(payload),value);
 }
});
