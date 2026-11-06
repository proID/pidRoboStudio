import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {TransformControls} from 'three/examples/jsm/controls/TransformControls.js';
import {loadRobot} from './robot-loader.js';
import {createProjectRobots} from './project-robots.js';
import {forward,inverse} from './kinematics.mjs';
import {createSceneTools} from './scene-view.js';
import {createControllerOverlays} from './controller-overlays.js';
import {createProjectCubes,robotColor} from './project-cubes.js';
import {createLivePosition} from './live-position.mjs';
import {viewerJobStatus,viewerJobText,viewerProgramLines} from './viewer-job-status.mjs';
import {createJogControls} from './jog-controls.js';
import {createViewerCommands,transformState} from './viewer-mcp.mjs';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
let sceneData={models:[]},projectSceneData,geometryData,positionsData;
let context,model,viewer,modelKey,requestKey,formKey,controlForm,liveAt,modelPanel,robotRoot,pulseView,values={},sliders=new Map();
let jobTextView;
let scopeRoot,cameraState;const livePositions=new Map();let livePositionScope;
function updateLivePositions(){if(context?.tab!=='robot')return;if(livePositionScope!==context.state.root){livePositions.clear();livePositionScope=context.state.root;}const items=context.state.liveDevices||[{id:context.state.activeId,robot:context.state.robot}];const ids=new Set();for(const item of items){const host=window.pidEngineering?.positionHost?.(item.id);if(!host)continue;ids.add(item.id);let display=livePositions.get(item.id);if(!display){display=createLivePosition();livePositions.set(item.id,display);}if(display.root.parentNode!==host)host.replaceChildren(display.root);const data=projectSceneData?.robots.find(r=>r.id===item.id);const robot=item.id===context.state.activeId?context.state.robot:item.robot;const matches=data?.model?.id===robot?.model?.id;display.update(robot?.live,matches?data?.model:undefined,item.id===context.state.activeId?geometryData||data?.geometry:data?.geometry);}for(const id of livePositions.keys())if(!ids.has(id))livePositions.delete(id);}

let conversionSequence=0;const conversions=new Map();
function convertPosition(item){const requestId=++conversionSequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{conversions.delete(requestId);reject(new Error('Positionsumrechnung: Zeitüberschreitung.'));},15000);conversions.set(requestId,{resolve,reject,timer});send('robotPositionConvert',{key:item.key,requestId});});}
const poseCache=new Map(),lastPoseCache=new Map();
const fresh=sample=>sample?.quality==='good'&&sample.joints&&Date.now()-Date.parse(sample.at)<Math.max(5000,(sample.intervalMs||500)*3);
const connected=()=>context.state.connection?.connected??context.state.connection?.state==='online';
const following=()=>!context.state.robot?.manual&&(connected()||context.state.robot?.enabled);
function savedPose(data,id=context.state.activeId){const saved=poseCache.get(id);if(data?.id&&saved?.modelId===data.id)return {...saved.joints};const last=context.state.robot?.lastPose;if(data?.id&&last?.modelId===data.id)return {...last.joints};return {};}
function projectPoses(){const result=new Map();for(const item of projectSceneData?.robots||[]){let saved=poseCache.get(item.id);const state=item.id===context.state.activeId?context.state.robot:context.state.liveDevices?.find(d=>d.id===item.id)?.robot;
  if(item.id===context.state.activeId&&model?.id&&model.id===item.model?.id)saved={modelId:model.id,joints:{...values}};
  else if(!state?.manual&&fresh(state?.live))saved={modelId:item.model?.id,joints:{...state.live.joints}};
  else if(saved?.modelId!==item.model?.id)saved=state?.lastPose?.modelId===item.model?.id?state.lastPose:undefined;
  if(saved){poseCache.set(item.id,saved);result.set(item.id,saved.joints);}
}return result;}
const button=(text,fn)=>{const b=el('button',text);b.onclick=fn;return b;};
const hint=text=>el('p',text,'hint');
function robotAction(label,action){const b=button(label,()=>send(action));b.dataset.robotAction=action;return b;}
function send(action,args={}){context.send(action,args);}
function dispose(){jobTextView=undefined;cameraState=viewer?.camera?.()||cameraState;viewer?.dispose();viewer=undefined;modelPanel=undefined;robotRoot=undefined;pulseView=undefined;sliders.clear();liveAt=undefined;}
function makeViewer(data){
  let scenery,overlays,projectModels,projectRobots,projectCubes,jog,commands;
  const deviceId=context.state.activeId;let projectFitted=!!cameraState;
  const root=el('div',undefined,'robot-viewport'),status=el('div','Modell wird aufgebaut …','robot-overlay');root.append(status);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0x111b25);renderer.outputColorSpace=THREE.SRGBColorSpace;root.append(renderer.domElement);
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(42,1,0.001,10000);camera.up.set(0,0,1);camera.position.set(2,-3,2);
  const orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(0,0,0.5);orbit.enableDamping=true;
  const grid=new THREE.GridHelper(4,40,0x406070,0x243744);grid.rotation.x=Math.PI/2;scene.add(grid,new THREE.AxesHelper(0.35),new THREE.HemisphereLight(0xe2f4ff,0x647080,2));const lamp=new THREE.DirectionalLight(0xffffff,3);lamp.position.set(3,-4,6);scene.add(lamp);
  let disposed=false,collision=false,needsRender=true,lastProjectData;
  const invalidate=()=>{needsRender=true;};
  orbit.addEventListener('change',invalidate);
  const loaded=loadRobot(data,status),robot=loaded.robot,robotWorld=new THREE.Group();robotWorld.add(robot);scene.add(robotWorld);
  const transform=new TransformControls(camera,renderer.domElement);transform.setSpace('world');const transformHelper=transform.getHelper();scene.add(transformHelper);
  transform.addEventListener('change',invalidate);
  transform.addEventListener('dragging-changed',event=>{orbit.enabled=!event.value;});
  const manipulator={attach(group,mode){transform.setMode(mode);transform.attach(group);},detach(){transform.detach();orbit.enabled=true;},onChange(fn){transform.addEventListener('objectChange',fn);}};
  function collisionView(){invalidate();robot.traverse(n=>{if(n.isURDFCollider)n.visible=collision;if(n.isURDFVisual)n.visible=!collision;});}collisionView();
  let toolLink=data.links.includes('tool0')?'tool0':data.links[data.links.length-1];
  const result=el('pre',''),jointList=el('div',undefined,'joint-list'),end=el('select');data.links.forEach(name=>{const o=el('option',name);o.value=name;end.append(o);});end.value=toolLink;end.onchange=()=>{toolLink=end.value;update();};
  function update(){invalidate();for(const j of data.joints.filter(j=>j.type!=='fixed'&&!j.mimic)){const v=values[j.name]??0;values[j.name]=j.type==='continuous'?v:Math.max(j.lower,Math.min(j.upper,v));}robot.setJointValues(values);robot.updateMatrixWorld(true);if(data.id)poseCache.set(deviceId,{modelId:data.id,joints:{...values}});const matrix=forward(data,values).get(toolLink);overlays?.pose();projectCubes?.update(projectSceneData,projectPoses(),projectRobots?.placements());jog?.update();const p=new THREE.Vector3().setFromMatrixPosition(matrix),r=new THREE.Euler().setFromRotationMatrix(matrix,'ZYX');result.textContent=`${toolLink} im URDF-Basisframe\nXYZ [mm]: ${p.toArray().map(x=>(x*1000).toFixed(2)).join(' / ')}\nRPY [°]: ${[r.x,r.y,r.z].map(x=>THREE.MathUtils.radToDeg(x).toFixed(2)).join(' / ')}`;for(const [name,{slider,output}]of sliders){slider.value=values[name]??0;output.value=Number(values[name]??0).toFixed(5);}}
  for(const j of data.joints.filter(j=>j.type!=='fixed'&&!j.mimic)){const row=el('label',j.name+' '+(j.type==='prismatic'?'[m]':'[rad]'));const slider=el('input'),output=el('input');slider.type='range';slider.min=j.type==='continuous'?-Math.PI:j.lower;slider.max=j.type==='continuous'?Math.PI:j.upper;slider.step=(Number(slider.max)-Number(slider.min))/1000||0.001;output.type='number';output.step='0.001';output.min=slider.min;output.max=slider.max;const change=v=>{if(following()||!Number.isFinite(v))return;values[j.name]=j.type==='continuous'?v:Math.max(j.lower,Math.min(j.upper,v));liveAt=undefined;status.textContent='Offline-Pose · keine Robotersteuerung';update();};slider.oninput=()=>change(Number(slider.value));output.onchange=()=>change(Number(output.value));row.append(slider,output);jointList.append(row);sliders.set(j.name,{slider,output});}
  function fit(){robot.updateMatrixWorld(true);const box=projectRobots?projectRobots.bounds():new THREE.Box3().setFromObject(robot);if(!projectSceneData&&scenery)box.union(scenery.bounds());if(projectModels)box.union(projectModels.bounds());if(projectCubes)box.union(projectCubes.bounds());if(commands)box.union(commands.bounds());if(robotWorld.visible){if(scenery)box.union(scenery.bounds());if(overlays)box.union(overlays.bounds());}const size=box.getSize(new THREE.Vector3()).length(),center=box.getCenter(new THREE.Vector3());if(!Number.isFinite(size)||size<=0)return;orbit.target.copy(center);camera.up.set(0,0,1);camera.zoom=1;camera.position.copy(center).add(new THREE.Vector3(1,-1.4,0.9).normalize().multiplyScalar(size*1.8));camera.near=Math.max(size/10000,0.0001);camera.far=Math.max(size*100,100);camera.updateProjectionMatrix();orbit.update();}
  const actions=el('div',undefined,'actions');actions.append(button('Einpassen',fit));const offlineActions=el('div',undefined,'actions');offlineActions.append(button('Nullpose',()=>{if(following()){status.textContent='Zuerst Live-Achsen anhalten.';return;}values={};liveAt=undefined;update();}),button('Kollisionsgeometrie',()=>{collision=!collision;collisionView();}),end);
  const ik=el('details'),title=el('summary','Offline-Zielpose / inverse Kinematik'),pose=el('input'),ikResult=el('p');pose.value='500, 0, 500, 0, 0, 0';pose.setAttribute('aria-label','IK-Ziel X Y Z mm Roll Pitch Yaw Grad');
  ik.append(title,hint('XYZ in mm, Roll/Pitch/Yaw in Grad, bezogen auf die URDF-Basis. Lokaler numerischer Lösungsversuch für den gewählten Link. Keine Kollisionsprüfung oder Yaskawa-Bahnplanung.'),pose,button('Offline-Pose berechnen',()=>{try{if(following())throw new Error('Zuerst Live-Achsen anhalten.');const p=pose.value.split(/[,;\s]+/).filter(Boolean).map(Number);if(p.length!==6||p.some(n=>!Number.isFinite(n)))throw new Error('Sechs endliche Zahlen erforderlich.');const solution=inverse(data,toolLink,p.map((n,i)=>i<3?n/1000:THREE.MathUtils.degToRad(n)),values);ikResult.textContent=`${solution.converged?'Lösung gefunden':'Keine ausreichend genaue Lösung; Pose unverändert'} · Positionsfehler ${((solution.residual?.position||0)*1000).toFixed(3)} mm`;if(solution.converged){values=solution.values;liveAt=undefined;status.textContent='Offline-IK · keine Robotersteuerung';update();}}catch(e){ikResult.textContent=e.message;}}),ikResult);
  const observer=new ResizeObserver(()=>{invalidate();const w=root.clientWidth,h=root.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();});observer.observe(root);
  renderer.setAnimationLoop(()=>{if(disposed||!root.isConnected||!['robot','positions'].includes(context.tab))return;orbit.update();if(!needsRender)return;needsRender=false;renderer.render(scene,camera);});update();fit();status.textContent='Offline-Pose · URDF in Metern / Radiant';
  if(cameraState){camera.position.fromArray(cameraState.position);orbit.target.fromArray(cameraState.target);camera.up.fromArray(cameraState.up||[0,0,1]);camera.zoom=cameraState.zoom;camera.near=cameraState.near;camera.far=cameraState.far;camera.updateProjectionMatrix();orbit.update();}
  scenery=createSceneTools(robotWorld,robot,data,send,fit);
  overlays=createControllerOverlays(robotWorld,robot,data,send,{cubes:false});
  projectCubes=createProjectCubes(scene,send);
  const lastPose=()=>{const last=context.state.robot?.lastPose||lastPoseCache.get(deviceId);return last?.modelId===data.id?last:undefined;};
  jog=createJogControls(data,{get:()=>values,set:next=>{values=next;liveAt=undefined;update();},positions:()=>positionsData,convert:convertPosition,geometry:()=>geometryData,editable:()=>!following()&&!context.state.busy,following,connected,mode:manual=>send('robotMode',{id:deviceId,manual}),lastPose,name:context.state.devices.find(d=>d.id===deviceId)?.name||'Roboter'});
  jog.root.hidden=!data.id;
  const empty=new THREE.Group();empty.links={};
  projectModels=createSceneTools(scene,empty,{links:[]},(action,args)=>send(action==='robotSceneUpdate'?'robotProjectSceneUpdate':action,args),fit,{world:true,title:'Anlagenmodell · STEP'});
  projectRobots=createProjectRobots(scene,{id:context.state.activeId,group:robotWorld},loadRobot,send,fit,manipulator,()=>projectCubes.update(projectSceneData,projectPoses(),projectRobots?.placements()));
  const projectTools=el('div',undefined,'project-scene-tools');projectTools.append(projectRobots.root,projectModels.root);
  commands=createViewerCommands({camera,orbit,scene,robotWorld,renderer,model:data,fit,values:()=>values,geometry:()=>geometryData,positions:()=>positionsData?.items,
    setPose(next){values=next;liveAt=undefined;status.textContent='MCP · Offline-Modellpose · keine Robotersteuerung';update();},
    visibility(args){invalidate();
      if(args.kind==='robot'){projectRobots.setVisible(args.id,args.visible);projectRobots.live(context.state.liveDevices,projectPoses());projectCubes.update(projectSceneData,projectPoses(),projectRobots.placements());}
      else if(args.kind==='model')(args.scope==='project'?projectModels:scenery).setVisible(args.id,args.visible);
      else if(args.kind==='cubes')projectCubes.setVisible(args.id,args.visible);
      else if(args.kind==='collision'){collision=args.visible;collisionView();}
      else overlays.setVisible(args.kind,args.visible);
    },
    snapshot(){
      scene.updateMatrixWorld(true);const poses=projectPoses(),samples=context.state.liveDevices||[];
      const robots=projectRobots.snapshot().map(item=>{const sample=samples.find(s=>s.id===item.id),state=item.id===deviceId?context.state.robot:sample?.robot,isFollowing=item.id===deviceId?following():!state?.manual&&(sample?.connection?.connected||sample?.connection?.state==='online'||state?.enabled);return {...item,joints:poses.get(item.id)||item.joints||{},poseSource:!isFollowing?'offline':fresh(state?.live)?'live':'frozen',live:{quality:state?.live?.quality,at:state?.live?.at,fresh:!!fresh(state?.live)}};});
      const active={id:deviceId,modelId:data.id,rootLink:data.root,joints:{...values},poseSource:following()?(fresh(context.state.robot?.live)?'live':'frozen'):'offline',...transformState(robotWorld),link:toolLink,linkMatrix:forward(data,values).get(toolLink)?.toArray(),collisionGeometry:collision,assetErrors:loaded.errors};
      return {deviceId,active,robots,models:{device:scenery.snapshot(),project:projectModels.snapshot()},geometry:overlays.snapshot(),cubes:projectCubes.snapshot(),positions:{items:(positionsData?.items||[]).slice(0,1000),total:positionsData?.items?.length||0,truncated:(positionsData?.items?.length||0)>1000,error:positionsData?.error}};
    }});
  document.addEventListener('input',invalidate);
  document.addEventListener('change',invalidate);
  document.addEventListener('click',invalidate);
  window.addEventListener('keydown',escape);
  function escape(event){if(event.key==='Escape')manipulator.detach();}

  return {root,actions,offlineActions,projectTools,jog:jog.root,cubeTools:projectCubes.root,command:(name,args)=>commands.execute(name,args),camera:()=>data.id?{position:camera.position.toArray(),target:orbit.target.toArray(),up:camera.up.toArray(),zoom:camera.zoom,near:camera.near,far:camera.far}:undefined,
    project(next){invalidate();if(next!==lastProjectData){lastProjectData=next;projectRobots.update(next);if(next)projectModels.update(next);}const poses=projectPoses();projectRobots.live(context.state.liveDevices,poses);projectCubes.update(next,poses,projectRobots.placements());if(next&&!projectFitted&&data.id){fit();projectFitted=true;}},jointList,result,ik,update,overlayTools:overlays.root,geometry(next,sample){invalidate();overlays.update(next,sample);jog.update();},sceneTools:scenery.root,scene:(next,projection)=>{invalidate();scenery.update(next,projection);},
    live(sample){if(following()&&fresh(sample)){if(sample.at!==liveAt){values={...sample.joints};liveAt=sample.at;lastPoseCache.set(deviceId,{modelId:data.id,joints:{...values},tool:sample.tool,at:sample.at});update();}status.textContent=`Live gelesen · ${new Date(sample.at).toLocaleTimeString()} · keine Steuerung`;}else status.textContent=following()?(sample.reason||'Letzte Pose eingefroren · Livewerte unbekannt / veraltet'):'Modellpose · Live-Nachführung pausiert · keine Robotersteuerung';jointList.querySelectorAll('input').forEach(n=>n.disabled=!!following());jog.update();},
    dispose(){disposed=true;document.removeEventListener('input',invalidate);document.removeEventListener('change',invalidate);document.removeEventListener('click',invalidate);commands.dispose();jog.dispose();window.removeEventListener('keydown',escape);projectRobots.dispose();projectModels.dispose();projectCubes.dispose();transform.dispose();transformHelper.removeFromParent();scenery.dispose();overlays.dispose();renderer.setAnimationLoop(null);observer.disconnect();orbit.dispose();loaded.dispose();scene.traverse(n=>{n.geometry?.dispose();for(const m of Array.isArray(n.material)?n.material:n.material?[n.material]:[]){for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose();}});renderer.dispose();renderer.forceContextLoss();}};
}
function livePulses(){
  const root=el('section',undefined,'engineering-card'),info=hint('Noch keine Live-Pulse gelesen.'),reason=hint(''),table=el('table'),head=el('tr'),body=el('tbody');
  for(const title of ['Achse','Pulse','Gelenkwinkel [°]'])head.append(el('th',title));const thead=el('thead');thead.append(head);table.append(thead,body);root.append(el('h3','Live-Achsen'),info,reason,table);
  let rows=[];
  return {root,update(sample,enabled){
    const paused=sample.quality==='paused',good=paused||sample.quality==='good'&&Date.now()-Date.parse(sample.at)<Math.max(5000,(sample.intervalMs||500)*3),count=sample.axisCount||sample.pulses?.length||0;
    while(rows.length<count){const row=el('tr'),axis=el('td'),value=el('td'),angle=el('td');row.append(axis,value,angle);body.append(row);rows.push({row,axis,value,angle});}
    while(rows.length>count)rows.pop().row.remove();
    rows.forEach(({axis,value,angle},i)=>{axis.textContent=sample.axisNames?.[i]||`Achse ${i+1}`;value.textContent=good&&(paused||!sample.pulsesAt||Date.now()-Date.parse(sample.pulsesAt)<Math.max(5000,(sample.intervalMs||500)*3))?String(sample.pulses[i]):'Unbekannt';angle.textContent=good&&Number.isFinite(sample.degrees?.[i])?sample.degrees[i].toFixed(4):'—';});
    info.textContent=`${enabled?'Live-Abfrage aktiv':'Live-Abfrage angehalten'} · ${sample.source==='ymconnect'?'YMConnect · Gelenkwinkel':'HSES · Pulse'} · ${good?(paused?'Angehaltene Messwerte · ':'Gültig · ')+new Date(sample.at).toLocaleTimeString():'Keine aktuellen Werte'} · Soll ${sample.intervalMs||500} ms${sample.actualIntervalMs===undefined?'':' · Ist '+sample.actualIntervalMs+' ms'}${sample.durationMs===undefined?'':' · Abfrage '+sample.durationMs+' ms'}`;
    const detail=sample.reason||(!good&&sample.at?'Livewerte veraltet':sample.mappingSource==='controller-angles'?'3D-Modell folgt den Controllerwinkeln. Pulse und Winkel werden nacheinander gelesen.':sample.mappingSource==='pulse-mapping'?'3D-Modell folgt der bestätigten Pulszuordnung.':'Pulse sind Rohwerte; für die 3D-Pose wird eine passende Winkel- oder Pulszuordnung benötigt.');
    reason.textContent=[sample.sourceError,detail].filter(Boolean).join(' · ');
  }};
}
function fold(title,...content){const details=el('details',undefined,'scene-section');details.append(el('summary',title),...content);return details;}
function updateJobStatus(){
  const host=robotRoot?.querySelector('[data-viewer-job]');if(!host)return;
  jobTextView?.update(context.state);
  const status=viewerJobStatus(context.state);
  for(const [key,value] of Object.entries(status)){const node=host.querySelector('[data-job-'+key+']');if(node&&node.textContent!==String(value))node.textContent=String(value);}
}
function createJobTextPanel(){
  const root=el('section',undefined,'viewer-job-panel'),heading=el('div',undefined,'viewer-job-heading'),title=el('h3','Jobtext'),followLabel=el('label','Aktiver Zeile folgen '),follow=el('input'),note=el('p',undefined,'hint'),code=el('div',undefined,'viewer-job-code');
  follow.type='checkbox';follow.checked=true;followLabel.append(follow);heading.append(title,followLabel);code.tabIndex=0;code.setAttribute('aria-label','Jobprogramm ohne Header');root.append(heading,note,code);
  let key,rows=[],active;
  function reveal(){if(active&&follow.checked){const top=active.offsetTop;if(top<code.scrollTop||top+active.offsetHeight>code.scrollTop+code.clientHeight)code.scrollTop=Math.max(0,top-code.clientHeight/2);}}
  follow.onchange=reveal;
  return {root,update(state){
    const {source,activeLine}=viewerJobText(state),next=JSON.stringify([state.root,state.activeId,source?.name,source?.key,source?.text,source?.error]);
    if(next!==key){key=next;active=undefined;rows=[];code.replaceChildren();code.scrollTop=0;
      title.textContent=source?.name?'Job · '+source.name:'Jobtext';
      for(const {text,line,controllerLine}of viewerProgramLines(source)){const row=el('div',undefined,'viewer-job-line'),number=el('span',controllerLine===undefined?'—':String(controllerLine),'viewer-job-number'),content=el('code',text||' ');number.title='Dateizeile '+line+(controllerLine===undefined?'':' · Controllerzeile '+controllerLine);number.setAttribute('aria-hidden','true');row.append(number,content);code.append(row);rows[line-1]=row;}
    }
    note.textContent=source?.error||(!source?'Noch kein aktiver Job gelesen.':activeLine===undefined?'Lokale Projektdatei · Nummerierung ohne Header · Keine aktuelle Zeile zugeordnet.':'Lokale Projektdatei · Nummerierung ohne Header · Aktive Controllerzeile markiert.');
    const nextActive=Number.isInteger(activeLine)?rows[activeLine-1]:undefined;
    if(nextActive!==active){if(active){active.classList.remove('active');active.removeAttribute('aria-current');}active=nextActive;if(active){active.classList.add('active');active.setAttribute('aria-current','step');reveal();}}
    code.hidden=!rows.length;
  }};
}
function scenePanel(){
  const panel=el('section',undefined,'engineering-card project-scene');panel.append(el('h3','Anlagenansicht'));
  const data=model||{root:'base',links:['base'],joints:[],assets:{},urdf:'<robot name="scene"><link name="base"/></robot>'};
  viewer=makeViewer(data);
  const setup=fold('Robotermodell einrichten',robotAction('HC20-Modell wählen','robotPreset'),robotAction('URDF importieren','robotImport'),fold('Weitere Modelloptionen',robotAction('Demo-Modell','robotDemo')));
  const projectSettings=fold('Roboter im Projekt & Anlagenmodell',robotAction('STEP-Anlagenmodell hinzufügen','robotProjectSceneImport'),viewer.projectTools,setup);
  const job=el('section',undefined,'viewer-job-status');job.dataset.viewerJob='true';job.setAttribute('aria-label','Aktueller Roboter · Job und Schritt');
  for(const [key,label] of [['robot','Roboter'],['name','Aktiver Job'],['step','Aktiver Schritt'],['line','Controllerzeile'],['quality','Status']]){const cell=el('div'),value=el('strong','—');value.setAttribute('data-job-'+key,'');cell.append(el('span',label),value);job.append(cell);}
  const settings=fold('Einstellungen · 3D-Viewer');settings.className+=' viewer-settings';settings.dataset.viewerSettings='true';
  const content=el('div',undefined,'viewer-settings-content');settings.append(content);
  jobTextView=createJobTextPanel();
  panel.append(viewer.root,job,jobTextView.root,settings);
  content.append(viewer.actions,fold('Überwachungsräume',viewer.cubeTools),projectSettings,
    fold('Controllergeometrie · '+(context.state.devices.find(d=>d.id===context.state.activeId)?.name||'Roboter'),viewer.overlayTools),
    fold('Geometrie und Zielpunkte des ausgewählten Roboters',viewer.sceneTools,button('STEP am Roboter hinzufügen',()=>send('robotSceneImport'))));
  if(model){
    const offline=fold('Offline-Achsen und Kinematik · '+model.name,viewer.offlineActions,viewer.result,viewer.jointList,viewer.ik);
  const mapping=el('details');mapping.append(el('summary','Controller-Pulse den URDF-Gelenken zuordnen'));
  const text=el('textarea');text.rows=12;text.setAttribute('aria-label','Pulszuordnung');const template=model.mapping.joints.length?model.mapping:{confirmed:false,group:1,joints:model.joints.filter(j=>j.type!=='fixed'&&!j.mimic).map(j=>({name:j.name,scales:[0,0,0,0,0,0,0,0],offset:0}))};text.value=JSON.stringify(template,null,2);
  const message=el('p');mapping.append(hint('q = Offset + Σ(Faktor × Achspuls). Acht Faktoren je Gelenk in rad/Puls bzw. m/Puls; Offset in rad bzw. m. Werte aus den Roboterdaten übernehmen und Achsreihenfolge/Nullstellung prüfen. confirmed erst danach auf true setzen. Die Matrix unterstützt gekoppelte Achsen.'),text,button('Zuordnung speichern',()=>{try{send('robotMapping',{mapping:JSON.parse(text.value)});}catch(e){message.textContent=e.message;}}),message);
    offline.append(mapping);content.append(offline);
  }
  return panel;
}
function controlPanel(){
  const root=el('section',undefined,'engineering-card'),catalog=context.state.robot?.catalog||[],select=el('select'),fields=el('div',undefined,'form-grid'),description=el('p'),error=el('p'),run=button('Abfragen',()=>{});select.setAttribute('aria-label','HSES-Befehl');
  for(const c of catalog){const o=el('option',`${c.write?'Schreiben':'Lesen'} · ${c.label} · 0x${c.command.toString(16)}`);o.value=c.id;select.append(o);}
  let inputs=[];
  function update(){const c=catalog.find(c=>c.id===select.value);if(!c)return;fields.replaceChildren();inputs=[];description.textContent=c.id==='hlock'?'HLOCK verriegelt Pendant- und I/O-Bedienwege gemäß Controllerhandbuch; es ist keine Sicherheitsfunktion.':c.id.startsWith('move')?'Bewegungswerte sind Controller-Rohwerte: Pose in µm / 0,0001°, Geschwindigkeit in 0,01 % bzw. 0,1 mm/s / 0,1 °/s. Kein Jogging und keine Kollisionsprüfung.':c.id.includes('IO')?'I/O-Byteadressen; Schreiben ausschließlich Netzwerk-Eingänge 2701 … 2956.':c.id.includes('MREG')?'Register lesen 0 … 999; schreiben 0 … 559.':c.id.includes('P')||c.id.includes('EX')?'Positionsvariablen: Achswerte in Pulsen oder µm / 0,0001° gemäß Datentyp.':'Verfügbarkeit und Adressumfang hängen von Controller, Softwarestand und Optionen ab.';
    for(const [key,value]of Object.entries(c.example)){const label=el('label',key),input=el(typeof value==='object'?'textarea':typeof value==='boolean'?'select':'input');if(typeof value==='object'){input.rows=4;input.value=JSON.stringify(value);}else if(typeof value==='boolean'){for(const v of [true,false]){const o=el('option',v?'EIN':'AUS');o.value=String(v);input.append(o);}input.value=String(value);}else{input.type=typeof value==='number'?'number':'text';input.value=value;}input.setAttribute('aria-label',key);label.append(input);fields.append(label);inputs.push({key,input,type:typeof value});}
    run.textContent=c.write?'Auftrag prüfen …':'Abfragen';run.disabled=context.state.busy||(c.write&&context.state.devices.find(d=>d.id===context.state.activeId)?.readOnly!==false);error.textContent='';
  }
  select.onchange=()=>{update();root.update?.();};run.onclick=()=>{try{const args=Object.fromEntries(inputs.map(({key,input,type})=>[key,type==='object'?JSON.parse(input.value):type==='number'?Number(input.value):type==='boolean'?input.value==='true':input.value]));send('hsesExecute',{operation:select.value,args});}catch(e){error.textContent=e.message;}};
  root.append(el('h3','HSES-Befehlszentrum'),hint('Jeder Schreibauftrag wird für das konkrete Gerät bestätigt und lokal protokolliert. Die Controllerantwort bestätigt die Annahme, nicht den Abschluss einer Bewegung. „Nur lesend“ sperrt sämtliche Schreib- und Steuerbefehle.'),hint('Abbrechen und Trennen beenden die PC-Abfrage, nicht eine bereits gestartete Roboterbewegung. HOLD ist ein eigener Controllerbefehl. Diese Oberfläche ist kein Not-Halt.'),select,description,fields,run,error);update();
  const files=el('details');files.append(el('summary','Dateibefehle und Protokolle'));const name=el('input');name.placeholder='JOBNAME.JBI';name.setAttribute('aria-label','Zu löschender Job');const del=button('Joblöschung vorbereiten …',()=>send('hsesDelete',{name:name.value}));del.dataset.write='true';files.append(hint('Download, Upload, Alles laden und Dateitypvergleich befinden sich im Dateibereich. CMOS-Download benötigt ein bereits eingerichtetes RAMDISK-Backup. Vor einer Joblöschung wird eine lokale Sicherung angelegt.'),name,del,button('CMOS-Backup laden',()=>send('hsesBackup')),button('Steuerprotokolle öffnen',()=>send('hsesAudit')));root.append(files);root.update=()=>{const c=catalog.find(c=>c.id===select.value),readOnly=context.state.devices.find(d=>d.id===context.state.activeId)?.readOnly!==false;run.disabled=!!context.state.busy||context.state.connection?.state!=='online'||(c?.write&&readOnly);del.disabled=!!context.state.busy||readOnly||context.state.connection?.state!=='online';};return root;
}
function render(c){context=c;if(!['robot','control','positions'].includes(c.tab))return;const target=c.tab==='positions'?c.root.querySelector('[data-robot-scene]'):c.root;if(!target)return;const device=c.state.devices.find(d=>d.id===c.state.activeId),key=JSON.stringify([c.state.root,c.state.activeId,device?.host,device?.port,device?.monitorPort,device?.profile,device?.folder]);
  if(modelKey!==key){dispose();if(scopeRoot!==c.state.root){scopeRoot=c.state.root;cameraState=undefined;poseCache.clear();lastPoseCache.clear();projectSceneData=undefined;}model=undefined;sceneData={models:[]};geometryData=undefined;positionsData=undefined;modelKey=key;requestKey=undefined;controlForm=undefined;formKey=undefined;values={};}
  if(c.tab==='control'){if(!controlForm||formKey!==key){controlForm=controlPanel();formKey=key;}controlForm.update();if(controlForm.parentNode!==c.root)c.root.replaceChildren(controlForm);let result=controlForm.querySelector('.hses-result');if(!result){result=el('pre',undefined,'hses-result');controlForm.append(result);}result.textContent=c.state.robot?.result?JSON.stringify(c.state.robot.result,null,2):'';return;}
  if(!robotRoot){
    robotRoot=el('div');pulseView=livePulses();
    const stage=el('div',undefined,'live-robot-layout'),liveHost=el('section',undefined,'live-diagnostics'),liveContent=el('div');liveContent.dataset.robotLive='true';liveHost.append(el('h3','Live-Diagnose'),liveContent);stage.append(liveHost);robotRoot.append(stage);
    const jogFallback=el('div');jogFallback.dataset.robotJogFallback='true';stage.append(jogFallback);
    try{modelPanel=scenePanel();stage.append(modelPanel);}catch(e){viewer?.dispose();viewer=undefined;robotRoot.append(hint('3D-Ansicht nicht verfügbar: '+e.message));}
  }
  robotRoot.className=c.tab==='robot'?'live-robot-view':'robot-scene-view';const host=robotRoot.querySelector('[data-robot-live]');if(host)host.parentNode.hidden=c.tab!=='robot';
  if(!pulseView.root.parentNode){const toggle=robotAction('Live-Achsen lesen','robotLive');toggle.dataset.liveToggle='true';(modelPanel?.querySelector('.viewer-settings-content')||robotRoot).append(fold('Live-Achsen · Messwerte',hint('Verbundene Roboter werden automatisch gelesen, solange der 3D-Viewer aktiv ist.'),pulseView.root,toggle,robotAction('Pose einmal lesen','robotRead')));}
  if(robotRoot.parentNode!==target)target.replaceChildren(robotRoot);
  updateJobStatus();
  viewer?.project?.(projectSceneData);
  viewer?.scene(sceneData,c.state.engineering?.projection);
  robotRoot.querySelectorAll('[data-robot-action]').forEach(b=>{if(b.dataset.liveToggle){b.dataset.robotAction=c.state.robot?.enabled?'robotStop':'robotLive';b.textContent=c.state.robot?.enabled?'Live anhalten':'Live-Achsen lesen';b.onclick=()=>send(b.dataset.robotAction);}const action=b.dataset.robotAction;b.disabled=action==='robotStop'?!c.state.robot?.enabled:!!c.state.busy||(['robotRead','robotLive','robotGeometryRead'].includes(action)&&c.state.connection?.state!=='online');});
  const sample=c.state.robot?.live||{quality:'unknown'};pulseView.update(sample,c.state.robot?.enabled);viewer?.live(sample);viewer?.geometry(geometryData,sample);
  if(c.tab==='robot'){window.pidEngineering?.render(c);updateLivePositions();}
  const fallback=robotRoot.querySelector('[data-robot-jog-fallback]');fallback.hidden=c.tab==='robot';
  const jogHost=c.tab==='robot'?window.pidEngineering?.jogHost?.(c.state.activeId):fallback;
  if(viewer?.jog&&jogHost&&viewer.jog.parentNode!==jogHost)jogHost.replaceChildren(viewer.jog);
  if(!requestKey&&!c.state.busy){requestKey=key;send('robotLoad');}
}
window.addEventListener('message',event=>{const m=event.data;if(m.type==='robotPositionConverted'){const pending=conversions.get(m.requestId);if(pending){clearTimeout(pending.timer);conversions.delete(m.requestId);if(m.deviceId!==context?.state.activeId||m.root!==context?.state.root)pending.reject(new Error('Geräteauswahl geändert.'));else if(m.error)pending.reject(new Error(m.error));else pending.resolve(m.item);}return;}if(m.type==='robotPositions'&&context&&m.deviceId===context.state.activeId&&m.root===context.state.root){positionsData={items:m.positions,error:m.error};render(context);return;}if(m.type==='robotProjectScene'&&context&&m.deviceId===context.state.activeId&&m.root===context.state.root){projectSceneData=m.scene;render(context);return;}if(m.type==='robotGeometry'&&context&&m.deviceId===context.state.activeId&&m.root===context.state.root){geometryData=m.geometry;const item=projectSceneData?.robots.find(r=>r.id===m.deviceId);if(item)item.geometry=m.geometry;render(context);return;}if(m.type==='robotScene'&&context&&m.deviceId===context.state.activeId&&m.root===context.state.root){sceneData=m.scene;render(context);return;}if(m.type==='robotModel'&&context&&m.deviceId===context.state.activeId&&m.root===context.state.root){dispose();model=m.model;values=savedPose(model);render(context);}});
setInterval(()=>{if(['robot','positions'].includes(context?.tab)){updateJobStatus();const sample=context.state.robot?.live||{quality:'unknown'};viewer?.live(sample);viewer?.geometry(geometryData,sample);pulseView?.update(sample,context.state.robot?.enabled);updateLivePositions();}},1000);
window.addEventListener('beforeunload',dispose);
window.addEventListener('message',event=>{
  const m=event.data;if(m?.type!=='viewerRequest')return;
  try{
    if(!context||m.root!==context.state.root||m.deviceId!==context.state.activeId||m.args?.deviceId!==context.state.activeId||Date.now()>m.expiresAt)throw new Error('3D-Anfrage ist nicht mehr aktuell.');
    if(!['robot','positions'].includes(context.tab)||!viewer?.root.isConnected||!projectSceneData)throw new Error('3D-Ansicht sichtbar öffnen und Laden abwarten.');
    if(m.name==='viewer_pose'&&!context.state.robot?.manual)throw new Error('Offline-Modus noch nicht bestätigt.');
    const result=viewer.command(m.name,m.args);
    send('viewerResponse',{requestId:m.requestId,root:m.root,deviceId:m.deviceId,result});
  }catch(error){context?.send('viewerResponse',{requestId:m.requestId,root:m.root,deviceId:m.deviceId,error:error.message});}
});
window.pidRobot={render,color:id=>robotColor(context?.state.devices.findIndex(d=>d.id===id)??0)};
