'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {HsesRobot,CATALOG,encode}=require('./hses-robot');
const {HsesMonitor}=require('./hses-monitor');
const {readModel,importModel,saveMapping,pulseJoints}=require('./robot-model');
const {atomicJson}=require('./studio-project');
const {hash}=require('./studio-service');
const {PRESETS,importPreset}=require('./robot-presets');
const {LivePoller,pollInterval}=require('./studio-polling');
const {YmConnectClient}=require('./ymconnect-client');
const {angleJoints}=require('./ymconnect-model');
const {readScene,importStep,updateModel,readProjectScene,updateProjectRobot,addProjectRobots}=require('./studio-scene');
const geometry=require('./controller-geometry');
const {readRobotPositions}=require('./robot-positions');
function createRobotTools({project,vscode,context,session,service,publish,busy,requireOnline,post,poller,poseInterval=()=>500,poseSource=()=> 'auto',angleReaderFactory=root=>new YmConnectClient(root)}) {
  const states=new Map(),imports=new Set();let epoch=0;
  const extensionRoot=context?.extensionUri?.fsPath||path.resolve(__dirname,'..');
  const ownPoller=!poller;poller ||= new LivePoller({busy});
  const get=d=>{if(!states.has(d.id))states.set(d.id,{device:d,generation:0,manual:false,enabled:false,live:{quality:'unknown'},reader:angleReaderFactory(extensionRoot)});return states.get(d.id);};
  function pause(device){if(!device){epoch++;for(const controller of imports)controller.abort();}for(const [id,s] of states){if(device&&id!==device.id)continue;s.generation++;s.enabled=false;if(!(s.manual&&s.live?.quality==='paused'))s.live={quality:'unknown',reason:'Live-Modell angehalten'};s.ymNext=0;s.axisGroup=undefined;void s.reader.dispose();}}
  function setVisible(devices,visible){
    if(!visible){pause();return;}
    const ids=new Set(devices.filter(d=>session(d).connected&&!get(d).manual).map(d=>d.id));
    for(const [id,s] of states)if(s.enabled&&!ids.has(id))pause(s.device);
    for(const d of devices)if(ids.has(d.id)){const s=get(d);if(!s.enabled){s.enabled=true;s.next=0;}}
  }
  function reset(){pause();states.clear();}
  function setManual(d,manual){const s=get(d),sample=s.live;s.manual=manual;if(manual){pause(d);if(['good','paused'].includes(sample?.quality))s.live={...sample,quality:'paused',reason:'Messwerte angehalten · Modellpose lokal bearbeitbar'};}}
  function view(d){if(!d)return {};const s=get(d);return {catalog:CATALOG,model:s.model?{id:s.model.id,name:s.model.name,joints:s.model.joints,mapping:s.model.mapping}:undefined,manual:s.manual,lastPose:s.lastPose,enabled:s.enabled,live:s.live?.quality==='good'&&s.live?.at&&Date.now()-Date.parse(s.live.at)>Math.max(5000,pollInterval(poseInterval(),500)*3)?{...s.live,quality:'unknown',reason:'Livewerte veraltet'}:s.live,result:s.result};}
  function geometryScope(d){return JSON.stringify([project.root,d.id,d.host,d.port,d.profile,d.folder]);}
  function usesLocalGeometry(d){return get(d).geometryLocal===geometryScope(d);}
  async function loadProjectScene(d){const root=project.root,generation=epoch,localGeometryIds=new Set(project.data.devices.filter(usesLocalGeometry).map(d=>d.id)),scene=await readProjectScene(project,localGeometryIds);if(project.root===root&&epoch===generation&&project.activeId===d.id)post({type:'robotProjectScene',deviceId:d.id,root,scene});}
  async function loadScene(d){post({type:'robotScene',deviceId:d.id,root:project.root,scene:await readScene(project.folder(d))});}
  async function loadGeometry(d,local=usesLocalGeometry(d)){post({type:'robotGeometry',deviceId:d.id,root:project.root,geometry:await geometry.readGeometry(project.folder(d),d,local)});}
  async function load(d){
    const s=get(d),root=project.root,generation=epoch;let model,error;
    try{model=await readModel(project.folder(d));}catch(e){error=e.message;}
    if(project.root!==root||epoch!==generation||project.activeId!==d.id)return;
    const keepPaused=s.manual&&s.live?.quality==='paused'&&s.model?.id===model?.id;
    s.model=model;s.modelLoaded=true;if(!keepPaused)s.live={quality:'unknown'};
    post({type:'robotModel',deviceId:d.id,root,model,error});await loadProjectScene(d);
    let positions=[],positionsError;try{positions=await readRobotPositions(project.folder(d),model);}catch(e){positionsError=e.message;}
    if(project.root===root&&epoch===generation&&project.activeId===d.id)post({type:'robotPositions',deviceId:d.id,root,positions,error:positionsError});
  }
  async function live(d,background=false){
    const s=get(d),generation=epoch,deviceGeneration=s.generation,root=project.root,start=Date.now(),intervalMs=pollInterval(poseInterval(),500);
    const current=()=>epoch===generation&&s.generation===deviceGeneration&&project.root===root&&session(d).connected;
    s.next=start+intervalMs;
    try{
      if(!s.modelLoaded&&project.folder){try{s.model=await readModel(project.folder(d));}catch{/* Live pulses also work without a model. */}s.modelLoaded=true;}
      if(!current()||(background&&busy?.()))return;
      const group=s.model?.mapping.group||1;
      const result=await session(d).run('Roboterpose lesen',async(_,signal)=>{
        const robot=new HsesRobot({...d,readOnly:true});
        if(s.axisGroup!==group){
          // Axis labels are optional. An unsupported label request must not block pulse reads.
          try{s.axisNames=await robot.execute('axes',{instance:group},{signal});}catch{ s.axisNames=[]; }
          s.axisGroup=group;
        }
        const pulses=await robot.execute('position',{instance:group},{signal});
        const pulsesAt=new Date().toISOString();let angles;
        if(poseSource()!=='hses'&&Date.now()>=(s.ymNext||0)){
          try{angles=await s.reader.read(d,group,signal);s.ymError=undefined;s.ymNext=0;}
          catch(e){if(signal.aborted)throw e;s.ymError=e.message;s.ymNext=Date.now()+10000;}
        }else if(poseSource()==='hses'){await s.reader.dispose();s.ymError=undefined;s.ymNext=0;}
        if(signal.aborted)throw new Error('Live-Abfrage abgebrochen.');
        return {pulses,pulsesAt,angles};
      },{background});
      if(!current())return;
      const sample={quality:'good',at:result.angles?.at||result.pulsesAt,pulsesAt:result.pulsesAt,pulses:result.pulses.axes,axisCount:result.pulses.axisCount,axisNames:s.axisNames,tool:result.pulses.tool,group,intervalMs,durationMs:Date.now()-start,actualIntervalMs:s.lastStart===undefined?undefined:start-s.lastStart,modelQuality:'unmapped',source:'hses',sourceError:s.ymError};
      if(result.angles){
        sample.source='ymconnect';sample.degrees=result.angles.degrees;sample.controllerModel=result.angles.model;
        try{sample.joints=await angleJoints(s.model,result.angles,s.axisNames,result.pulses.axisCount,extensionRoot);sample.modelQuality='good';sample.mappingSource='controller-angles';}
        catch(e){sample.reason=e.message;}
      }
      if(!sample.joints){
        if(!s.model)sample.reason='Kein URDF-Modell geladen. Live-Achsen sind verfügbar.';
        else if(s.model.mapping.confirmed){try{sample.joints=pulseJoints(s.model,result.pulses);sample.at=result.pulsesAt;sample.modelQuality='good';sample.mappingSource='pulse-mapping';sample.reason=undefined;}catch(e){sample.modelQuality='invalid';sample.reason=e.message;}}
        else sample.reason ||= 'Pulszuordnung ist noch nicht bestätigt. Live-Pulse sind verfügbar; das 3D-Modell bleibt offline.';
      }
      if(!current())return;
      s.live=sample;if(sample.joints)s.lastPose={joints:sample.joints,tool:sample.tool,at:sample.at,modelId:s.model?.id};s.lastStart=start;
    }catch(e){if(!current())return;s.live={quality:'unknown',reason:e.message,intervalMs};s.next=Date.now()+Math.max(2000,intervalMs);}
    publish();
  }
  const nextState=()=>[...states.values()].filter(s=>s.enabled).sort((a,b)=>(a.next||0)-(b.next||0))[0];
  const removePoll=poller.add({ready:()=>!!nextState(),due:()=>nextState()?.next||0,run:async()=>{const d=nextState()?.device;if(!d)return;if(session(d).connected)await live(d,true);else{pause(d);publish();}}});
  async function audit(d,record){const dir=path.join(service(d).storage,'control');await fs.mkdir(dir,{recursive:true});const file=path.join(dir,record.id+'.json');await atomicJson(file,record);return file;}
  function target(d){return `${d.name} · ${d.host}:${d.monitorPort} · ${d.profile}`;}
  async function confirm(d,label,detail){if(d.readOnly!==false)throw new Error('Gerät ist nur lesend freigegeben.');return await vscode.window.showWarningMessage(`${label} auf ${target(d)}?`,{modal:true,detail},'Ausführen')==='Ausführen';}
  async function handle(input,d){if(!input.action.startsWith('robot')&&!input.action.startsWith('hses'))return;
    const s=get(d);
    switch(input.action){
      case 'robotPositionConvert':{
        const root=project.root,generation=epoch,deviceGeneration=s.generation,model=s.model;
        try{
          requireOnline(session(d));if(!session(d).connected)throw new Error('Für die Pulsumrechnung den Roboter verbinden.');if(!s.manual||!model)throw new Error('Modell bewegen wählen und Robotermodell laden.');
          const items=await readRobotPositions(project.folder(d),model),item=items.find(p=>p.key===input.key);
          if(!item?.conversionRequired)throw new Error(item?.reason||'Keine umrechenbare Pulsposition.');
          if(project.root!==root||project.activeId!==d.id||epoch!==generation||s.generation!==deviceGeneration||s.model!==model||!s.manual||!session(d).connected)throw new Error('Geräte- oder Modellwechsel während der Umrechnung.');
          const group=model.mapping.group||1;
          const joints=await session(d).run('Gespeicherte Pulse umrechnen',async(_,signal)=>{
            const axes=await new HsesRobot({...d,readOnly:true}).execute('axes',{instance:group},{signal});
            const pulses=[...item.values];while(pulses.length<8)pulses.push(0);
            if(pulses.slice(6).some(v=>v!==0))throw new Error('Position mit externen Achsen nicht unterstützt.');
            const angles=await s.reader.convert(d,group,pulses,signal);
            if(signal.aborted)throw new Error('Umrechnung abgebrochen.');
            return angleJoints(model,angles,axes,axes.filter(Boolean).length,extensionRoot);
          });
          if(project.root!==root||project.activeId!==d.id||epoch!==generation||s.generation!==deviceGeneration||s.model!==model||!s.manual||!session(d).connected)throw new Error('Umrechnung durch Geräte- oder Modellwechsel verworfen.');
          post({type:'robotPositionConverted',root,deviceId:d.id,requestId:input.requestId,item:{...item,reason:undefined,conversionRequired:false,joints,modelId:model.id}});
        }catch(error){post({type:'robotPositionConverted',root,deviceId:d.id,requestId:input.requestId,error:error.message});}
        break;
      }
      case 'robotLoad':await load(d);await loadScene(d);await loadGeometry(d);break;
      case 'robotGeometryLocal':get(d).geometryLocal=geometryScope(d);await loadProjectScene(d);await loadGeometry(d);break;
      case 'robotGeometryRead':{
        requireOnline(session(d));const generation=epoch;
        const files=await session(d).run('Cube- und Tool-Geometrie lesen',(client,signal)=>geometry.downloadGeometry(client,signal));
        if(generation!==epoch||project.activeId!==d.id)break;
        await geometry.saveSnapshot(project.folder(d),files,d,new Date().toISOString());get(d).geometryLocal=false;await loadGeometry(d);await loadProjectScene(d);break;
      }
      case 'robotGeometrySettings':await geometry.saveSettings(project.folder(d),input.settings);await loadProjectScene(d);await loadGeometry(d);break;
      case 'robotCubesLoad':await loadProjectScene(d);await loadGeometry(d);break;
      case 'robotCubeVisibility':{
        const target=project.device(input.id);if(!target||typeof input.visible!=='boolean')throw new Error('Ungültige Cube-Auswahl.');
        const data=await geometry.readGeometry(project.folder(target),target);await geometry.saveSettings(project.folder(target),{...data.settings,cubes:input.visible});
        await loadProjectScene(d);if(target.id===d.id)await loadGeometry(d);break;
      }
      case 'robotProjectRobotUpdate':await updateProjectRobot(project,input.id,input.change);await loadProjectScene(d);break;
      case 'robotProjectRobotsAdd':await addProjectRobots(project);await loadProjectScene(d);break;
      case 'robotProjectSceneUpdate':await updateModel(project.root,input.id,input.change||{});await loadProjectScene(d);break;
      case 'robotProjectSceneImport':
      case 'robotSceneImport':{const controller=new AbortController();imports.add(controller);try{const files=await vscode.window.showOpenDialog({title:'STEP-Modelle zur Szene hinzufügen',filters:{STEP:['step','stp']},canSelectMany:true});for(const file of files||[]){controller.signal.throwIfAborted();if(file.scheme!=='file')throw new Error('Lokale STEP-Datei wählen.');await importStep(file.fsPath,input.action==='robotProjectSceneImport'?project.root:project.folder(d),undefined,controller.signal);if(input.action==='robotProjectSceneImport')await loadProjectScene(d);else await loadScene(d);}}finally{imports.delete(controller);}break;}
      case 'robotSceneUpdate':await updateModel(project.folder(d),input.id,input.change||{});await loadScene(d);break;
      case 'robotPreset':{const preset=await vscode.window.showQuickPick(PRESETS,{title:'Mitgeliefertes Robotermodell wählen'});if(preset){pause();await importPreset(preset.id,context.extensionUri.fsPath,project.folder(d));await load(d);}break;}
      case 'robotImport':{
        const file=(await vscode.window.showOpenDialog({title:'URDF importieren (Xacro vorher exportieren)',filters:{URDF:['urdf']},canSelectMany:false}))?.[0];if(!file)break;if(file.scheme!=='file')throw new Error('Lokale URDF wählen.');
        const root=(await vscode.window.showOpenDialog({title:'Paketwurzel mit URDF und referenzierten Meshes wählen',defaultUri:vscode.Uri.file(path.dirname(file.fsPath)),canSelectFolders:true,canSelectFiles:false,canSelectMany:false}))?.[0];if(!root)break;if(root.scheme!=='file')throw new Error('Lokalen Paketordner wählen.');
        pause();await importModel(file.fsPath,root.fsPath,project.folder(d));await load(d);break;
      }
      case 'robotDemo':{pause();const root=path.join(context.extensionUri.fsPath,'resources','demo');await importModel(path.join(root,'robot.urdf'),root,project.folder(d));await load(d);break;}
      case 'robotMapping':pause();await saveMapping(project.folder(d),input.mapping);await load(d);break;
      case 'robotRead':requireOnline(session(d));await live(d);break;
      case 'robotLive':requireOnline(session(d));s.manual=false;s.enabled=true;await live(d);break;
      case 'robotStop':setManual(d,true);break;
      case 'hsesExecute':{
        s.result=undefined;
        requireOnline(session(d));const request=encode(input.operation,input.args,d.profile),record={id:`${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,target:{...d},operation:input.operation,args:input.args,started:new Date().toISOString(),state:'prepared',command:request.command,payload:request.data.toString('hex')};
        if(request.write){pause();const generation=epoch;if(!await confirm(d,(input.source==='mcp'?'KI-Auftrag · ':'')+CATALOG.find(c=>c.id===input.operation).label,JSON.stringify(input.args,null,2)+'\n\nEinzelauftrag. Keine automatische Wiederholung. Eine Bestätigung des Controllers bedeutet nicht, dass die Bewegung abgeschlossen ist.'))return 'control';if(generation!==epoch)throw new Error('Auftrag während der Vorschau abgebrochen.');}
        let file; if(request.write)file=await audit(d,record);
        try {const result=await session(d).run('HSES '+input.operation,async(_,signal)=>{
          // Revalidate after the modal, before sending any write. No automatic mode/servo changes.
          if(project.device()!==d || signal.aborted)throw new Error('Geräteauswahl geändert.');
          requireOnline(session(d));
          if(request.write&&d.readOnly!==false)throw new Error('Schreibzugriff gesperrt.');
          if(['start','moveCartesian','movePulse'].includes(input.operation)) {const status=await new HsesMonitor(d).status(signal);if(!status.remote||!status.play||!status.servo||status.running||status.alarm||status.error||status.holdPendant||status.holdExternal||status.holdCommand)throw new Error('Start/Bewegung benötigt Remote, Play, Servo EIN, Stillstand und einen störungsfreien, nicht gehaltenen Controller.');}
          return new HsesRobot(d).execute(input.operation,input.args,{signal,allowWrite:request.write});
        });record.state=request.write?'acknowledged':'read';record.result=result;s.result={...record,target:target(d)};}
        catch(e){record.state=e.uncertain?'uncertain':'failed';record.error=e.message;s.result={...record,target:target(d)};if(e.uncertain)throw new Error(`${e.message} Controllerzustand ungewiss; vor einem weiteren Auftrag prüfen.`);throw e;}
        finally {record.finished=new Date().toISOString();if(file)await atomicJson(file,record);}
        return 'control';
      }
      case 'hsesDelete':{
        s.result=undefined;
        requireOnline(session(d));if(d.readOnly!==false)throw new Error('Gerät ist nur lesend freigegeben.');
        const name=String(input.name||'').toUpperCase();require('./hses-client').fileName(name);if(!name.endsWith('.JBI'))throw new Error('Nur JBI-Jobs löschbar.');
        const before=await session(d).run('Job vor Löschung sichern',(client,signal)=>client.download(name,signal));
        const record={id:`${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,target:{...d},operation:'deleteJob',name,hash:hash(before),started:new Date().toISOString(),state:'prepared'};
        const file=await audit(d,record);await fs.writeFile(file+'.JBI',before,{flag:'wx'});
        const generation=epoch;
        if(!await confirm(d,`${input.source==='mcp'?'KI-Auftrag · ':''}${name} löschen`,`Sicherung: ${file}.JBI\nSHA-256: ${record.hash}`)){record.state='cancelled';await atomicJson(file,record);return 'control';}
        try{await session(d).run('Job löschen',async(client,signal)=>{requireOnline(session(d));if(generation!==epoch||project.device()!==d||d.readOnly!==false)throw new Error('Geräteauswahl geändert oder Auftrag abgebrochen.');if(hash(await client.download(name,signal))!==record.hash)throw new Error('Job seit Vorschau verändert.');await client.deleteJob(name,signal);record.state='acknowledged';if((await client.list('JBI',signal)).includes(name))throw new Error('Job nach Löschbestätigung weiterhin vorhanden.');record.state='verified';});}
        catch(e){record.state=record.state==='acknowledged'||e.uncertain?'uncertain':'failed';record.error=e.message;throw e;}
        finally{record.finished=new Date().toISOString();await atomicJson(file,record);s.result=record;}return 'control';
      }
      case 'hsesBackup':{requireOnline(session(d));const file=await vscode.window.showSaveDialog({title:'Vorhandenes RAMDISK-Backup CMOSBK.BIN laden',filters:{Backup:['BIN']}});if(file){if(file.scheme!=='file')throw new Error('Lokale Datei wählen.');const bytes=await session(d).run('CMOS-Backup lesen',(client,signal)=>client.downloadBackup(signal));await fs.writeFile(file.fsPath,bytes,{flag:'wx'});s.result={operation:'backup',bytes:bytes.length,sha256:hash(bytes),file:file.fsPath};}return 'control';}
      case 'hsesAudit':{const dir=path.join(service(d).storage,'control');await fs.mkdir(dir,{recursive:true});await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(dir));return 'control';}
      default:throw new Error('Unbekannte Roboteraktion.');
    }return input.action==='robotLoad'?undefined:input.tab === 'positions' ? 'positions' : 'robot';
  }
  return {handle,view,pause,reset,setVisible,setManual,dispose(){pause();removePoll();if(ownPoller)poller.dispose();}};
}
module.exports={createRobotTools};
