'use strict';
// Local UI harness: synthetic data only, never opens a robot socket.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { studioHtml } = require('../src/studio-view');
const { demoFiles } = require('../src/studio-demo');
const { parseJob, pathPreview, semanticDiff } = require('../src/studio-analysis');
async function main() {
const jobs = [...demoFiles()].filter(([name]) => name.endsWith('.JBI')).map(([name, bytes]) => ({ filename: name, ...parseJob(bytes.toString(), name) }));
const {parseUrdf}=require('../src/robot-model');
const urdf=fs.readFileSync(path.join(__dirname,'../resources/demo/robot.urdf'),'utf8'), parsed=parseUrdf(urdf);
let demoModel={id:'demo',name:parsed.name,root:parsed.root,joints:parsed.joints,links:parsed.links,urdf,assets:{},mapping:{confirmed:false,group:1,joints:[]}};
if (process.argv.includes('--hc20')) {
  const dir=path.join(__dirname,'../tmp/preview-hc20');fs.mkdirSync(dir,{recursive:true});
  demoModel=await require('../src/robot-presets').importPreset('hc20',path.resolve(__dirname,'..'),dir);
}
const state = {
  projectName: 'Engineering-Demo', root: 'C:\\Projekte\\Anlage 01', activeId: 'r1', busy: false,
  devices: [{ id: 'r1', name: 'Roboter 1', host: '192.0.2.10', port: 10041, profile: 'yrc1000micro', folder: 'Robots/Roboter 1/Data', readOnly: true }, { id: 'r2', name: 'Roboter 2', host: '192.0.2.11', port: 10041, profile: 'yrc1000', folder: 'Robots/Roboter 2/Data', readOnly: true }],
  files: [{ name: 'MAIN.JBI' }, { name: 'HANDLING.JBI' }, { name: 'VARNAME.DAT' }],
  engineering: { signalLampDefinitions:require('../src/robot-signal-lamps').SIGNAL_LAMPS, writableWatches: ['B9', 'I0'], watches: ['B9', 'I0', 'IN#(1)'], inspection: { jobs, positions: jobs.flatMap(j => j.positions.map(p => ({ ...p, job: j.name, file: j.filename }))), definitions: [] }, projection: pathPreview(jobs.find(j => j.name === 'PATH')), sample: { quality: 'unknown', values: [] }, help: [{ title: 'WAIT', text: 'Beobachtete Operanden mit Zeitstempel.', source: 'Demo' }] },
  connection: { state: 'offline', lastSeen: null }, history: [], message: 'UI-Test mit simulierten Daten · Kein Roboterzugriff'
};
state.engineering.symbols = { warnings: [], rows: [
  { key: 'B0', address: 'B000', type: 'B', name: 'Freigabe', description: '', usages: [] },
  { key: 'B1', address: 'B001', type: 'B', name: '', description: '', usages: [] },
  { key: 'P0', address: 'P000', type: 'P', name: 'Home', description: '', usages: [] },
  { key: 'IN#(1)', address: 'IN#(1)', type: 'IN', name: 'Bereit', description: '', usages: [] },
  { key: 'IN#(2)', address: 'IN#(2)', type: 'IN', name: '', description: '', usages: [] },
  { key: 'OT#(1)', address: 'OT#(1)', type: 'OT', name: 'Start', description: '', usages: [] }
] };
state.engineering.symbols.rows.push({key:'IO[2701]',address:'IO[2701]',type:'IO',name:'',description:'',usages:[]});
if (process.argv.includes('--user-input-groups')) {
  const { groups } = require('../src/user-input-groups').parseUserInputGroups('//USRGRPIN 1\n///NAME X Position\n369,32,0\n//USRGRPIN 2\n///NAME Handshake\n7,10,0\n//USRGRPIN 3\n///NAME Reserve\n0,0,0');
  for (const userGroup of groups) state.engineering.symbols.rows.push({key:userGroup.key,address:userGroup.key,type:'IGU',name:userGroup.name,description:'',usages:[],userGroup});
}
if (process.argv.includes('--user-output-groups')) {
  const { groups } = require('../src/user-input-groups').parseUserOutputGroups('//USRGRPOT 1\n///NAME Sollposition\n369,32,0\n//USRGRPOT 2\n///NAME Handshake\n7,10,0\n//USRGRPOT 3\n///NAME Reserve\n0,0,0');
  for (const userGroup of groups) state.engineering.symbols.rows.push({key:userGroup.key,address:userGroup.key,type:'OGU',name:userGroup.name,description:'',usages:[],userGroup});
}
const demoPositions = {
  P0: { type: 16, figure: 0, tool: 1, user: 1, extended: 0, axes: [12083, -167750, -80408, 8260, -125455, -114529, 0, 0] },
  P1: { type: 16, figure: 0, tool: 2, user: 0, extended: 0, axes: [400000, 712759, 500000, 1747307, -894871, 944607, 0, 0] },
  P2: { type: 18, figure: 4, tool: 1, user: 3, extended: 0, axes: [460000, 550000, 600000, 800000, 900000, 0, 0, 0] },
  P3: { type: 0, figure: 2, tool: 1, user: 0, extended: 1, axes: [12083, -167750, -80408, 8260, -125455, -114529, 100, -20] },
  BP0: { type: 16, axes: [150000, 0, -25000, 0, 0, 0, 0, 0] },
  EX0: { type: 0, axes: [20000, -3000, 0, 0, 0, 0, 0, 0] }
};
for (const key of Object.keys(demoPositions).filter(key => key !== 'P0')) state.engineering.symbols.rows.push({ key, address: key.replace(/\d+/, number => number.padStart(3, '0')), type: key.replace(/\d+/, ''), name: '', description: '', usages: [] });
if (process.argv.includes('--catalog-scroll')) {
  state.engineering.symbols.warnings = Array.from({length:80}, (_, index) => 'Anzeigename „DoppelterName' + index + '“ wird für B061 und B084 verwendet.');
  for (let index = 2; index < 128; index++) state.engineering.symbols.rows.push({key:'B'+index,address:'B'+String(index).padStart(3,'0'),type:'B',name:'',description:'',usages:[]});
  for (let index = 3; index <= 4096; index++) state.engineering.symbols.rows.push({key:'IN#('+index+')',address:'IN#('+index+')',type:'IN',name:'',description:'',usages:[]});
  state.engineering.symbols.rows[0].usages = [
    {job:'MAIN',file:'MAIN.JBI',line:15}, {job:'MAIN',file:'MAIN.JBI',line:48},
    {job:'HANDLING',file:'HANDLING.JBI',line:9}
  ];
}
for (const row of state.engineering.symbols.rows) Object.assign(row,require('../src/symbol-values').symbolCapabilities(row.key,row.userGroup),require('../src/studio-symbols').ioAddresses(row.key));
if (process.argv.includes('--writable')) state.devices[0].readOnly=false;
state.robot={manual:false,catalog:require('../src/hses-robot').CATALOG,live:{quality:'unknown'}};
const previewGeometry={source:'Synthetische Demo',cubes:[{id:1,name:'Arbeitsraum',header:[2,0,1],frame:'base',min:[-300,-500,0],max:[900,500,1300]},{id:2,name:'Übergabe',header:[3,1,1],frame:'user:1',min:[-200,-200,-200],max:[200,200,200]}],tools:[{id:0,name:'Demogreifer',pose:[0,0,250,0,0,0]},{id:1,name:'Testwerkzeug',pose:[0,0,150,0,0,0]}],toolInterference:[{id:0,segments:[{from:[0,0,0],to:[0,0,250],radii:[70,40]}]}],frames:[{id:1,name:'Übergabe',pose:[1000,0,700,0,0,30]}],warnings:[],settings:{tool:0,baseLink:demoModel.links.includes('base')?'base':demoModel.root,flangeLink:demoModel.links.includes('tool0')?'tool0':demoModel.links.at(-1),basePose:[0,0,0,0,0,0],flangePose:[0,0,0,0,0,0]}};
const {jogReference}=await import('../frontend/model-jog.mjs'),{Vector3,Euler,MathUtils}=await import('three');
const previewSeed=Object.fromEntries(demoModel.joints.filter(j=>!j.mimic&&j.type!=='fixed').map((j,i)=>[j.name,i===0?.1:0]));
const previewRectan=['user:1','base'].map((frame,index)=>{const {reference,tcp}=jogReference(demoModel,previewSeed,previewGeometry,1,frame),relative=reference.clone().invert().multiply(tcp),p=new Vector3().setFromMatrixPosition(relative),r=new Euler().setFromRotationMatrix(relative,'ZYX');return {key:'var:P'+(index+2),label:index?'Weltposition · P3':'Userposition · P2',type:'RECTAN',frame,tool:1,values:[...p.toArray().map(n=>n*1000),...[r.x,r.y,r.z].map(MathUtils.radToDeg)]};});
state.liveDevices=state.devices.map(d=>({id:d.id,connection:structuredClone(state.connection),engineering:structuredClone(state.engineering),robot:structuredClone(state.robot)}));
state.mcp={running:false,tools:require('../src/mcp-contract').TOOLS.map(t=>({name:t.name,readOnly:t.annotations.readOnlyHint}))};
const previewMeshes=await require('../src/studio-scene').convertStep(fs.readFileSync(path.join(__dirname,'../node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp')));
const mock = `const EXCLUDED = new Set(${JSON.stringify([...require('../src/studio-project').EXCLUDED])}); const defaultDeviceFolder = ${require('../src/studio-project').defaultDeviceFolder.toString()}; let demoScene={models:[]},demoProjectScene={models:[],robots:[{id:'r1',name:'Roboter 1',included:true,position:[0,0,0],rotation:[0,0,0],geometry:${JSON.stringify(previewGeometry)},model:${JSON.stringify(demoModel)}},{id:'r2',name:'Roboter 2',included:false,position:[2000,0,0],rotation:[0,0,0],geometry:${JSON.stringify(previewGeometry)},model:${JSON.stringify(demoModel)}}]}; const demo = ${JSON.stringify(state)}; let demoSymbolKeys=[],demoVisibleTab='files',demoReadCount=0;
function demoSymbolPolling() { demo.engineering.symbolPolling={enabled:['variables','ios'].includes(demoVisibleTab)&&demo.connection.state==='online',count:demoSymbolKeys.length,intervalMs:1000}; }
const demoPositions=${JSON.stringify(demoPositions)};
function demoSymbolValue(key) { return ['IGU#(1)','OGU#(1)'].includes(key) ? 2147483648+demoReadCount : ['IGU#(2)','OGU#(2)'].includes(key) ? 341 : demoPositions[key] || (key.includes('#')?!!((demoReadCount+Number(key.match(/\\d+/)?.[0]||0))%2):demoReadCount+Number(key.match(/\\d+/)?.[0]||0)); }
function readDemoSymbols() {
  demoSymbolPolling(); if(!demo.engineering.symbolPolling.enabled||!demoSymbolKeys.length||document.hidden)return;
  demo.engineering.symbolValues ||= {}; demoReadCount++;
  for(const key of demoSymbolKeys)demo.engineering.symbolValues[key]={value:demoSymbolValue(key),at:new Date().toISOString(),quality:'good'};
  document.body.dataset.previewReadKeys=JSON.stringify(demoSymbolKeys);document.body.dataset.previewReadCount=String(demoReadCount);
  window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:structuredClone(demo)}}));
}
setInterval(readDemoSymbols,1000);
if (${process.argv.includes('--job-text')}) setInterval(()=>{
  const sources=${JSON.stringify(Object.fromEntries(['MAIN','PATH'].map(name=>{const text=demoFiles().get(name+'.JBI').toString();return [name,{name,filename:name+'.JBI',key:name,text,instructions:parseJob(text,name+'.JBI').controllerLines}];})))};
  for(const item of demo.liveDevices){const name=item.id==='r1'?'MAIN':'PATH';item.engineering.activeJob=sources[name];item.engineering.sample={quality:'good',at:new Date().toISOString(),job:{name,line:2,step:2},values:[]};}
  demo.engineering=demo.liveDevices.find(item=>item.id===demo.activeId).engineering;
  window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:JSON.parse(JSON.stringify(demo))}}));
},1000);
window.previewMessages = []; function acquireVsCodeApi() { return { getState: () => JSON.parse(sessionStorage.getItem('studioUiState') || '{}'), setState: state => sessionStorage.setItem('studioUiState', JSON.stringify(state)), postMessage: message => {
  window.previewMessages.push(message);
  if(message.action==='robotCubeVisibility')demoProjectScene.robots.find(r=>r.id===message.id).geometry.settings.cubes=message.visible;
  if(message.action==='robotProjectRobotsAdd')demoProjectScene.robots.forEach(r=>r.included=true);
  if(message.action==='robotProjectRobotUpdate')Object.assign(demoProjectScene.robots.find(r=>r.id===message.id),message.change);
  if(message.action==='robotProjectSceneImport')demoProjectScene.models.push({id:'demo-plant',name:'Anlage.STEP',position:[0,0,-300],rotation:[0,0,0],scale:5,anchor:'base',visible:true,meshes:${JSON.stringify(previewMeshes)}});
  if(message.action==='robotProjectSceneUpdate'){if(message.change.remove)demoProjectScene.models=demoProjectScene.models.filter(m=>m.id!==message.id);else Object.assign(demoProjectScene.models.find(m=>m.id===message.id),message.change);}
  if(['robotLoad','robotDemo','robotImport','robotPreset','robotProjectRobotsAdd','robotProjectRobotUpdate','robotProjectSceneImport','robotProjectSceneUpdate','robotCubesLoad','robotCubeVisibility'].includes(message.action))setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotProjectScene',deviceId:demo.activeId,root:demo.root,scene:structuredClone(demoProjectScene)}})),35);
  if(message.action==='robotSceneImport'){demoScene.models.push({id:'demo-step',name:'Würfel.STEP',position:[600,0,150],rotation:[0,0,0],scale:1,anchor:'base',visible:true,meshes:${JSON.stringify(previewMeshes)}});}
  if(message.action==='robotSceneUpdate'){if(message.change.remove)demoScene.models=demoScene.models.filter(m=>m.id!==message.id);else Object.assign(demoScene.models.find(m=>m.id===message.id),message.change);}
  if(['robotLoad','robotSceneImport','robotSceneUpdate'].includes(message.action))setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotScene',deviceId:demo.activeId,root:demo.root,scene:structuredClone(demoScene)}})),30);
  if(message.action==='viewTab'){if(demoVisibleTab!==message.tab){demoSymbolKeys=[];demo.engineering.symbolValues={};}demoVisibleTab=message.tab;demo.engineering.enabled=['diagnostics','robot'].includes(message.tab)&&demo.connection.state==='online';}
  if(message.action==='visibleSymbols'&&message.deviceId===demo.activeId&&message.root===demo.root&&message.tab===demoVisibleTab){if(JSON.stringify(demoSymbolKeys)===JSON.stringify(message.keys))return;demoSymbolKeys=message.keys;demo.engineering.symbolValues=Object.fromEntries(Object.entries(demo.engineering.symbolValues||{}).filter(([key])=>demoSymbolKeys.includes(key)));readDemoSymbols();}
  if(['robotLoad','robotGeometryRead','robotGeometryLocal','robotCubesLoad'].includes(message.action))setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotGeometry',deviceId:demo.activeId,root:demo.root,geometry:structuredClone(demoProjectScene.robots.find(r=>r.id===demo.activeId).geometry)}})),40);
  if(['robotLive','robotRead'].includes(message.action)){demo.robot.manual=false;demo.robot.enabled=message.action==='robotLive';demo.robot.live={quality:'good',at:new Date().toISOString(),tool:0,pulses:[0,0,0,0,0,0],axisCount:6,joints:Object.fromEntries(${JSON.stringify(demoModel.joints.filter(j=>j.type!=='fixed'&&!j.mimic).map(j=>j.name))}.map(name=>[name,0]))};}
  if(message.action==='robotStop'){demo.robot.manual=true;demo.robot.enabled=false;demo.robot.live={quality:'unknown',reason:'Live-Modell angehalten'};}
  if(message.action==='robotPositionConvert'){const deviceId=demo.activeId,root=demo.root;setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotPositionConverted',deviceId,root,requestId:message.requestId,item:{key:message.key,label:'Joint-Test',joints:Object.fromEntries(demoProjectScene.robots.find(r=>r.id===deviceId).model.joints.filter(j=>!j.mimic&&j.type!=='fixed').map((j,i)=>[j.name,i===0?.2:0])),modelId:demoProjectScene.robots.find(r=>r.id===deviceId).model.id}}})),100);}
  if(message.action==='robotMode'){const target=demo.liveDevices.find(d=>d.id===message.id);target.robot.manual=message.manual;if(message.manual&&['good','paused'].includes(target.robot.live?.quality))target.robot.live={...target.robot.live,quality:'paused',reason:'Messwerte angehalten · Modellpose lokal bearbeitbar'};if(message.manual)demo.activeId=message.id;demo.robot=demo.liveDevices.find(d=>d.id===demo.activeId).robot;demo.connection=demo.liveDevices.find(d=>d.id===demo.activeId).connection;}
  if(message.action==='robotLoad'){const deviceId=demo.activeId,root=demo.root;setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotPositions',deviceId,root,positions:[{key:'var:P0',label:(deviceId==='r1'?'Home':'Parken')+' · P0 · VAR.DAT',joints:Object.fromEntries(demoProjectScene.robots.find(r=>r.id===deviceId).model.joints.filter(j=>!j.mimic&&j.type!=='fixed').map((j,i)=>[j.name,i===0?.1:0])),modelId:demoProjectScene.robots.find(r=>r.id===deviceId).model.id},{key:'var:P1',label:'Übergabe · P1 · VAR.DAT',reason:'User Frame nicht geladen.'},...${JSON.stringify(previewRectan)}]}})),45);}
  if (['robotLoad','robotDemo','robotImport','robotPreset'].includes(message.action)) { setTimeout(()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'robotModel',deviceId:demo.activeId,root:demo.root,geometry:${JSON.stringify(previewGeometry)},model:${JSON.stringify(demoModel)}}})),20); }
  if (['readSymbolValue','editSymbolValue'].includes(message.action)) {
    demo.engineering.symbolValues ||= {};
    demo.engineering.symbolValues[message.key] = {value: message.action === 'editSymbolValue' ? 42 : demoSymbolValue(message.key),at:new Date().toISOString()};
  }
  if (message.action === 'mcpStart') demo.mcp.running=true;
  if (message.action === 'mcpStop') demo.mcp.running=false;
  if (message.action === 'hsesExecute') { demo.robot.result={operation:message.operation,args:message.args,state:'synthetic-read'}; }
  if (['connect','connectAll','disconnect','disconnectAll'].includes(message.action)) {
    demo.liveDevices ||= demo.devices.map(d=>({id:d.id,connection:d.id===demo.activeId?demo.connection:{state:'offline',connected:false},engineering:{...demo.engineering},robot:{...demo.robot}}));
    for(const item of demo.liveDevices)if(['connectAll','disconnectAll'].includes(message.action)||item.id===demo.activeId)item.connection={state:message.action.startsWith('disconnect')?'offline':'online',connected:!message.action.startsWith('disconnect'),lastSeen:new Date().toISOString()};
    demo.connection=demo.liveDevices.find(d=>d.id===demo.activeId).connection;
    if(message.action==='disconnect')demo.robot.manual=true;if(message.action==='disconnectAll')demo.liveDevices.forEach(item=>{item.robot.manual=true;item.robot.enabled=false;});
  }
  if (message.action === 'monitorStart' || message.action === 'monitorRead') { demo.engineering.enabled = message.action === 'monitorStart'; demo.engineering.sample = { at: new Date().toISOString(), finished: new Date().toISOString(), quality: 'good', status: { teach: true, running: false, servo: false, alarm: false }, job: { name: 'MAIN', line: 2 }, system: { model: 'Demo', software: 'Synthetic', parameters: '1.0' }, values: [{ key: 'B9', name: 'Zähler', value: 7, quality: 'good', at: new Date().toISOString() }] }; }
  if (message.action === 'monitorStop') { demo.engineering.enabled = false; demo.engineering.sample = { quality: 'unknown', values: [] }; }
  if (message.action === 'saveWatches') demo.engineering.watches = message.watches.split(/[,;\\n]+/);
  demo.engineering.writableWatches = demo.engineering.watches.filter(key => /^[BIDRS]\\d+$/.test(key));
  if (message.action === 'writeWatches') {
    const samples = new Map((demo.engineering.sample.values || []).map(value => [value.key, value]));
    for (const entry of message.entries) samples.set(entry.key, { key: entry.key, value: entry.key.startsWith('S') ? entry.value : Number(entry.value.replace(',', '.')), quality: 'good', at: new Date().toISOString() });
    demo.engineering.sample.values = [...samples.values()];
    demo.engineering.writeResult = message.entries.length + ' synthetische Watchwerte übernommen.';
  }
  if (message.action === 'traceOpen') { demo.engineering.playback = { header: { at: new Date().toISOString(), intervalMs: 500, device: { name: 'Demo-Trace' } }, samples: Array.from({ length: 4 }, (_, i) => ({ at: new Date(Date.now() + i * 1000).toISOString(), gap: i === 3, values: [{ key: 'IN#(1)', value: !!(i % 2), quality: 'good' }] })) }; }
  if (message.action === 'semantic') demo.engineering.semantic = { name: 'HANDLING.JBI', ...${JSON.stringify(semanticDiff('PATH.JBI', demoFiles().get('PATH.JBI'), Buffer.from(demoFiles().get('PATH.JBI').toString().replace('V=100.0', 'V=200.0'))))} };
  if (message.action === 'select') {demo.liveDevices.find(d=>d.id===demo.activeId).robot=demo.robot;demo.activeId = message.id;demo.robot=demo.liveDevices.find(d=>d.id===message.id).robot;demoSymbolKeys=[];demo.engineering.symbolValues={};demo.connection=demo.liveDevices?.find(d=>d.id===message.id)?.connection||{state:'offline',connected:false};}
  if (message.action === 'setFileRule') { const device = demo.devices.find(d => d.id === demo.activeId); const names = new Set(device[message.rule] || []); if (message.enabled) names.add(message.name); else names.delete(message.name); device[message.rule] = [...names]; }
  if (message.action === 'saveDevice') { const id = message.mode === 'create' ? crypto.randomUUID().replaceAll('-','').slice(0,12) : message.device.id; const device = { ...demo.devices.find(item => item.id === id), ...message.device, folder: message.device.folder || defaultDeviceFolder(message.device.name), id }; demo.devices = demo.devices.filter(item => item.id !== id).concat(device); demo.activeId = id; demo.closeEditor = true; }
  if (message.action === 'compare') { demo.showTab = 'compare'; demo.comparison = { id: 'preview-comparison', kind: 'compare', state: 'complete', finished: new Date().toISOString(), types: message.types, files: [{ name: 'MAIN.JBI', status: 'equal', online: true, offline: true }, { name: 'HANDLING.JBI', status: 'changed', online: true, offline: true }, { name: 'VARNAME.DAT', status: 'online-only', online: true, offline: false }, { name: 'LOCAL.JBI', status: 'offline-only', online: false, offline: true }] }; }
  if (message.action === 'compare') { const device = demo.devices.find(d => d.id === demo.activeId); const files = demo.comparison.files.filter(f => !message.names?.length || message.names.includes(f.name)); const reason = name => device.archivedJobs?.includes(name) ? 'archived' : device.comparisonExcludedFiles?.includes(name) ? 'excluded' : undefined; demo.comparison.skipped = files.filter(f => reason(f.name)).map(f => ({name:f.name,reason:reason(f.name)})); demo.comparison.files = files.filter(f => !reason(f.name)); }
  if (message.action === 'compareFile') {
    delete demo.showTab; demo.busy = true; demo.comparingFile = message.name;
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: {...JSON.parse(JSON.stringify(demo)),liveDevices:demo.liveDevices?.map(item=>({id:item.id,connection:item.connection,robot:item.robot,engineering:{enabled:item.engineering.enabled,sample:item.engineering.sample,signalLampDefinitions:item.engineering.signalLampDefinitions}}))} } }));
    setTimeout(() => {
      const previous = demo.comparison || { id: 'preview-comparison', kind: 'compare', state: 'complete', types: [], files: [], skipped: [] };
      const entries = new Map(previous.files.map(item => [item.name, item]));
      entries.set(message.name, { name: message.name, status: message.name === 'HANDLING.JBI' ? 'changed' : 'equal', online: true, offline: true });
      demo.comparison = { ...previous, finished: new Date().toISOString(), types: [...new Set([...previous.types, message.name.split('.').pop()])], files: [...entries.values()] };
      demo.busy = false; delete demo.comparingFile;
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: JSON.parse(JSON.stringify(demo)) } }));
    }, 150);
    return;
  }
  const activeDemo=demo.liveDevices.find(d=>d.id===demo.activeId);if(activeDemo)activeDemo.robot=demo.robot;
  for(const d of demo.liveDevices)d.robot.enabled=['robot','positions'].includes(demoVisibleTab)&&d.connection.state==='online'&&!d.robot.manual;
  demoSymbolPolling(); setTimeout(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: JSON.parse(JSON.stringify(demo)) } })); delete demo.showTab; delete demo.closeEditor; }, 0);
} }; }`;
const server = http.createServer((req, res) => {
  if (req.url === '/') {
    const html = studioHtml({ nonce: 'preview', script: '/studio.js', style: '/studio.css', cspSource: "'self'" }).replace('<script nonce="preview" src=', `<script nonce="preview">${mock}</script><script nonce="preview" src=`);
    // Mirror host defaults so code backgrounds cannot hide in the browser preview.
    const hostStyles='<style nonce="preview">@layer vscode-default { code { color:var(--vscode-textPreformat-foreground,#d0d0d0); background-color:var(--vscode-textPreformat-background,#3c3c3c); padding:1px 3px; border-radius:4px; } }</style>';
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html.replace('</head>',hostStyles+'</head>')); return;
  }
  if (['/studio-theme.css', '/file-groups.js', '/studio.js', '/studio-engineering.js', '/position-values.js', '/robot-viewer.js', '/studio.css', '/pidvision-logo.png'].includes(req.url)) { res.setHeader('Content-Type', req.url.endsWith('.png') ? 'image/png' : req.url.endsWith('.js') ? 'text/javascript' : 'text/css'); res.end(fs.readFileSync(path.join(__dirname, '..', 'resources', req.url.slice(1)))); return; }
  res.writeHead(404); res.end();
});
const port=Number(process.argv.find(arg=>arg.startsWith('--port='))?.slice(7)||4179);
server.listen(port, '127.0.0.1', () => console.log(`Studio UI preview: http://127.0.0.1:${port} (synthetic data only)`));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
