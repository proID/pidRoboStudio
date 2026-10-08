import * as THREE from 'three';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
function clear(group){for(const child of [...group.children]){child.traverse(n=>{n.geometry?.dispose();for(const m of Array.isArray(n.material)?n.material:n.material?[n.material]:[])m.dispose();});group.remove(child);}}
export function poseMatrix(pose){return new THREE.Matrix4().compose(new THREE.Vector3(...pose.slice(0,3).map(n=>n/1000)),new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.slice(3).map(THREE.MathUtils.degToRad),'ZYX')),new THREE.Vector3(1,1,1));}
export function toolHull(segments){
 const root=new THREE.Group(),material=new THREE.MeshBasicMaterial({color:0xef78cd,transparent:true,opacity:0.25,depthWrite:false,side:THREE.DoubleSide});
 for(const s of segments){const a=new THREE.Vector3(...s.from.map(n=>n/1000)),b=new THREE.Vector3(...s.to.map(n=>n/1000)),r=s.radii.map(n=>n/1000),length=a.distanceTo(b);
  if(length>1e-9){const cylinder=new THREE.Mesh(new THREE.CylinderGeometry(r[1],r[0],length,24),material.clone());cylinder.position.copy(a).add(b).multiplyScalar(0.5);cylinder.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),b.clone().sub(a).normalize());root.add(cylinder);}
  for(const [point,radius]of [[a,r[0]],[b,r[1]]])if(radius>0){const sphere=new THREE.Mesh(new THREE.SphereGeometry(radius,20,12),material.clone());sphere.position.copy(point);root.add(sphere);}
 }
 material.dispose();return root;
}
export function createControllerOverlays(scene,robot,model,send,options={}){
 const root=el('section');root.className='controller-overlays';
 const controls=el('div');controls.className='actions overlay-switches';
 const info=el('p'),status=el('p'),tool=el('select'),cubeList=el('details'),frames=el('details');info.className=status.className='hint';status.setAttribute('role','status');tool.setAttribute('aria-label','Angezeigtes Werkzeug');
 const cubes=new THREE.Group(),hull=new THREE.Group(),tcp=new THREE.Group();cubes.name='controller-cubes';hull.name='controller-tool-interference';tcp.name='controller-tcp';scene.add(cubes,hull,tcp);
 tcp.add(new THREE.AxesHelper(0.18),new THREE.Mesh(new THREE.SphereGeometry(0.012,16,12),new THREE.MeshBasicMaterial({color:0x66ffbe})));
 let data={cubes:[],tools:[],toolInterference:[],frames:[],warnings:[],source:'Noch keine Controllergeometrie geladen'},config={},live={},signature,toolId,disposed=false;const checks={};
 const base=el('select'),flange=el('select'),inputs={};base.setAttribute('aria-label','Controller-Basis im Modell');flange.setAttribute('aria-label','Werkzeug-Nullframe im Modell');
 for(const select of [base,flange]){const empty=el('option','Bezug wählen');empty.value='';select.append(empty);for(const name of model.links){const o=el('option',name);o.value=name;select.append(o);}}
 const saved=()=>{data.settings={...config};signature=JSON.stringify(data);send('robotGeometrySettings',{settings:data.settings});};
 for(const [key,label]of [['cubes','Cube-Zonen'],['tcp','TCP'],['toolInterference','Tool-Interferenz']]){const input=el('input'),row=el('label',label+' ');input.type='checkbox';input.checked=true;input.setAttribute('aria-label',label+' anzeigen');input.onchange=()=>{config[key]=input.checked;visibility();saved();};checks[key]=input;row.append(input);controls.append(row);}
 const toolLabel=el('label','Werkzeug ');toolLabel.append(tool);controls.append(toolLabel);tool.onchange=()=>{config.tool=tool.value==='auto'?'auto':Number(tool.value);toolId=undefined;drawTool();saved();};
 const makeButton=(label,action)=>{const b=el('button',label);b.onclick=()=>send(action);b.dataset.robotAction=action;return b;};
 controls.append(makeButton('Geometrie vom Roboter lesen','robotGeometryRead'),makeButton('Lokale Geometrie laden','robotGeometryLocal'));
 cubeList.append(el('summary','Einzelne Cube-Zonen'));
 frames.append(el('summary','Controller-Bezüge im Modell'),el('p','Controller-Basis und Werkzeug-Nullframe (T-Flansch mit Controller-Achsrichtung) wählen. Zusätzliche Versätze: XYZ in mm, Roll/Pitch/Yaw in Grad. User-Frames kommen aus UFRAME.CND.'));
 for(const [key,select,label]of [['base',base,'Controller-Basis im Modell'],['flange',flange,'Werkzeug-Nullframe im Modell']]){
  const row=el('label',label+' ');row.append(select);frames.append(row);const fields=el('div');fields.className='form-grid scene-pose-fields';inputs[key]=[];
  for(const name of ['X','Y','Z','Roll','Pitch','Yaw']){const label=el('label',key+' '+name+(inputs[key].length<3?' [mm]':' [°]')),input=el('input');input.type='number';input.step='any';input.value='0';input.setAttribute('aria-label',key+' '+name);label.append(input);fields.append(label);inputs[key].push(input);}frames.append(fields);
 }
 const apply=el('button','Bezüge speichern');apply.onclick=()=>{try{const pose=key=>inputs[key].map(n=>n.value.trim()===''?NaN:Number(n.value)),a=pose('base'),b=pose('flange');if([...a,...b].some(n=>!Number.isFinite(n)||Math.abs(n)>1e7))throw new Error('Alle sechs Bezugswerte gültig ausfüllen.');Object.assign(config,{baseLink:base.value,flangeLink:flange.value,basePose:a,flangePose:b});drawCubes();drawTool(true);saved();}catch(e){status.textContent=e.message;}};frames.append(apply);
 root.append(controls,info,status,cubeList,frames);
 function reference(link,pose){const node=robot.links[link];if(!node)return;scene.updateWorldMatrix(true,true);return scene.matrixWorld.clone().invert().multiply(node.matrixWorld).multiply(poseMatrix(pose||[0,0,0,0,0,0]));}
 function visibility(){cubes.visible=options.cubes!==false&&config.cubes!==false;tcp.visible=config.tcp!==false&&!!tcp.userData.valid;hull.visible=config.toolInterference!==false&&!!hull.userData.valid;}
 function drawCubes(){
  clear(cubes);const basis=reference(config.baseLink,config.basePose),warnings=[];
  for(const c of data?.cubes||[]){if(config.hiddenCubes?.includes(c.id))continue;const frame=config.cubeFrames?.[c.id]??c.frame;const user=(data.frames||[]).find(f=>!f.reason&&'user:'+f.id===frame);
   if(!basis||!frame||(frame!=='base'&&!user)){warnings.push('Cube '+c.id+': Bezug fehlt');continue;}
   const group=new THREE.Group(),size=c.max.map((n,i)=>(n-c.min[i])/1000),center=c.max.map((n,i)=>(n+c.min[i])/2000),geometry=new THREE.BoxGeometry(...size),mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:0xffb64f,transparent:true,opacity:0.12,depthWrite:false,side:THREE.DoubleSide}));mesh.position.set(...center);const edges=new THREE.LineSegments(new THREE.EdgesGeometry(geometry),new THREE.LineBasicMaterial({color:0xffb64f}));edges.position.copy(mesh.position);group.add(mesh,edges);group.name='cube-'+c.id;group.userData={id:c.id,name:c.name,frame};group.matrix.copy(basis);if(user)group.matrix.multiply(poseMatrix(user.pose));group.matrixAutoUpdate=false;cubes.add(group);
  }
  status.textContent=warnings.join(' · ');visibility();
 }
 function drawTool(force=false){
  const fresh=live.quality==='paused'||live.quality==='good'&&Date.now()-Date.parse(live.at)<Math.max(5000,(live.intervalMs||500)*3),selected=config.tool==='auto'?(fresh?live.tool:undefined):config.tool;
  const id=Number.isInteger(selected)?selected:undefined,poseAvailable=config.tool!=='auto'||(fresh&&!!live.joints);
  if(force||id!==toolId){clear(hull);toolId=id;const definition=data?.toolInterference?.find(t=>t.id===id);if(definition)hull.add(toolHull(definition.segments));}
  const matrix=reference(config.flangeLink,config.flangePose),definition=data?.tools?.find(t=>t.id===id);
  hull.userData.valid=poseAvailable&&!!matrix&&!!data?.toolInterference?.some(t=>t.id===id);
  tcp.userData.valid=poseAvailable&&!!matrix&&!!definition;
  if(matrix){hull.matrix.copy(matrix);hull.matrixAutoUpdate=false;if(definition){tcp.matrix.copy(matrix).multiply(poseMatrix(definition.pose));tcp.matrixAutoUpdate=false;}}
  visibility();
  const count=cubes.children.length,total=data?.cubes?.length||0;
  info.textContent=(data?data.source+(data.at?' · '+new Date(data.at).toLocaleString():''):'Noch keine Controllergeometrie geladen')+' · '+count+'/'+total+' Cube-Zonen · '+(id===undefined?'Werkzeug für Offline-Ansicht auswählen':'Tool '+id+(definition?' · TCP verfügbar':' · TCP fehlt')+(config.tool==='auto'?(poseAvailable?live.quality==='paused'?' · Modellpose · Messwerte angehalten':' · Live-Pose':' · Live-Pose nicht zugeordnet'):' · Modellpose'))+(!matrix?' · Werkzeugbezug fehlt':'')+(data?.warnings?.length?' · '+data.warnings.join(' · '):'');
 }
 function rebuild(){
  tool.replaceChildren();const auto=el('option','Automatisch: Live-Werkzeug');auto.value='auto';tool.append(auto);
  const ids=[...new Set([...(data.tools||[]).map(t=>t.id),...(data.toolInterference||[]).map(t=>t.id)])].sort((a,b)=>a-b);
  for(const id of ids){const definition=data.tools.find(t=>t.id===id),o=el('option','Tool '+id+(definition?.name?' · '+definition.name:''));o.value=String(id);tool.append(o);}tool.value=String(config.tool??'auto');
  for(const [key,input]of Object.entries(checks))input.checked=config[key]!==false;
  base.value=config.baseLink;flange.value=config.flangeLink;for(const key of ['base','flange'])inputs[key].forEach((n,i)=>n.value=(config[key+'Pose']||[0,0,0,0,0,0])[i]);
  for(const row of [...cubeList.children].slice(1))row.remove();
  for(const c of data.cubes||[]){const row=el('div'),label=el('label','Cube '+c.id+(c.name?' · '+c.name:'')+' '),box=el('input'),select=el('select');box.type='checkbox';box.checked=!config.hiddenCubes?.includes(c.id);box.setAttribute('aria-label','Cube '+c.id+' anzeigen');select.setAttribute('aria-label','Bezug Cube '+c.id);
   for(const [value,text]of [['','Bezug prüfen'],['base','Controller-Basis'],...(data.frames||[]).map(f=>['user:'+f.id,'UF#('+f.id+')'+(f.name?' · '+f.name:'')])]){const o=el('option',text);o.value=value;select.append(o);}select.value=config.cubeFrames?.[c.id]??c.frame;
   box.onchange=()=>{const hidden=new Set(config.hiddenCubes||[]);if(box.checked)hidden.delete(c.id);else hidden.add(c.id);config.hiddenCubes=[...hidden];drawCubes();drawTool();saved();};select.onchange=()=>{config.cubeFrames={...config.cubeFrames,[c.id]:select.value};drawCubes();drawTool();saved();};label.append(box);row.append(label,select);cubeList.append(row);
  }
  if(!data.cubes?.length)cubeList.append(el('p','Keine darstellbaren Cube-Zonen geladen.'));drawCubes();drawTool(true);
 }
 return {root,snapshot(){return {settings:{...config},tcp:{visible:tcp.visible,valid:tcp.userData.valid,tool:toolId},toolInterference:{visible:hull.visible,valid:hull.userData.valid},source:data.source,warnings:data.warnings,frames:data.frames,tools:data.tools};},setVisible(key,value){if(!['tcp','toolInterference'].includes(key))throw new Error('Unbekannte Geometrie.');config[key]=value;checks[key].checked=value;visibility();},update(next,sample){live=sample||{};const key=JSON.stringify(next||data);if(key!==signature){signature=key;data=next||data;config={...data.settings};config.tool??='auto';config.baseLink ||= model.links.includes('base')?'base':'';config.flangeLink ||= model.links.includes('tool0')?'tool0':'';rebuild();}else drawTool();},pose(){drawTool();},bounds(){const box=new THREE.Box3();for(const group of [cubes,hull,tcp])if(group.visible)box.union(new THREE.Box3().setFromObject(group));return box;},dispose(){if(disposed)return;disposed=true;for(const group of [cubes,hull,tcp]){clear(group);group.removeFromParent();}}};
}
