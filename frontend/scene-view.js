import * as THREE from 'three';
import {transformState} from './viewer-mcp.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const button=(label,fn)=>{const b=el('button',label);b.onclick=fn;return b;};
const hint=text=>{const p=el('p',text);p.className='hint';return p;};
function clear(group){group.traverse(n=>{n.geometry?.dispose();for(const m of Array.isArray(n.material)?n.material:n.material?[n.material]:[])m.dispose();});group.removeFromParent();}
function vectorFields(parent,labels,values){return labels.map((name,i)=>{const label=el('label',name),input=el('input');input.type='number';input.step='any';input.value=values[i];input.setAttribute('aria-label',name);label.append(input);parent.append(label);return input;});}
function numbers(inputs){const result=inputs.map(n=>n.value.trim()===''?NaN:Number(n.value));if(result.some(n=>!Number.isFinite(n)))throw new Error('Bitte alle Werte als gültige Zahlen eingeben.');return result;}
export function createSceneTools(scene,robot,data,send,fit,options={}){
  let objects=new Map(),sceneData,projectionKey,projectionData;
  const editors=new Map();
  const pathRoot=new THREE.Group();scene.add(pathRoot);
  const root=el('section'),models=el('div'),paths=el('details'),pathSelect=el('select'),pathFields=el('div'),pathStatus=hint(''),error=hint('');
  root.className='scene-tools';models.className='scene-models';pathFields.className='form-grid scene-pose-fields';pathSelect.setAttribute('aria-label','Bezugssystem der Zielpunkte');
  const pose=vectorFields(pathFields,['Bezug X [mm]','Bezug Y [mm]','Bezug Z [mm]','Bezug Roll [°]','Bezug Pitch [°]','Bezug Yaw [°]'],[0,0,0,0,0,0]);
  function clearPath(){for(const child of [...pathRoot.children])clear(child);}
  function showPath(confirmed=false){
    clearPath();error.textContent='';
    const segments=(projectionData?.segments||[]).filter(s=>s.group===pathSelect.value);
    if(!segments.length){pathStatus.textContent='Mit „Job räumlich anzeigen“ einen Job auswählen.';return;}
    if(!confirmed){pathStatus.textContent='Dieser Bezug ist noch nicht zur URDF-Basis zugeordnet. Transformation eingeben und übernehmen.';return;}
    try{
      const p=numbers(pose);
      pathRoot.position.set(...p.slice(0,3).map(n=>n/1000));pathRoot.rotation.set(...p.slice(3).map(THREE.MathUtils.degToRad),'ZYX');
      for(const s of segments){const points=s.points.filter(p=>p.xyz?.length===3&&p.xyz.every(Number.isFinite)).map(p=>new THREE.Vector3(...p.xyz.map(n=>n/1000)));if(!points.length)continue;
        if(points.length>1)pathRoot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:0x63deff})));
        pathRoot.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(points),new THREE.PointsMaterial({color:0xffc14f,size:7,sizeAttenuation:false})));
      }
      pathStatus.textContent=pathSelect.value+' · statische Zielpunkte in der URDF-Basis. Linien verbinden Zielpunkte; keine interpolierte Roboterbahn.';fit();
    }catch(e){error.textContent=e.message;}
  }
  pathSelect.onchange=()=>{pose.forEach(n=>n.value=0);showPath();};
  paths.append(el('summary','Zielpunkte im 3D-Raum'),hint('Für ROBOT, BASE und User-Frames die Transformation zur URDF-Basis in mm und Grad angeben. Auch ROBOT kann einen Versatz zur URDF-Wurzel haben. Roll/Pitch/Yaw: ZYX. Werkzeuggruppen werden getrennt dargestellt.'),pathSelect,pathFields,button('Bezug zur Roboterbasis übernehmen',()=>showPath(true)),pathStatus,error);
  root.append(el('h3',options.title||'STEP-Modelle'),hint(options.world?'Anlagenmodell am gemeinsamen Anlagenursprung platzieren. XYZ in mm, Drehung in Grad, Skalierung als Faktor.':'XYZ in mm, Drehung in Grad. Modelle am Roboter-Link folgen dessen Pose.'),models);if(!options.world)root.append(paths);
  function saveButton(label,fn){const b=button(label,fn);b.setAttribute('data-robot-action','robotSceneUpdate');return b;}
  function place(group,item){
    group.position.set(...item.position.map(n=>n/1000));group.rotation.set(...item.rotation.map(THREE.MathUtils.degToRad),'ZYX');group.scale.setScalar(item.scale);
    const parent=item.anchor==='base'?scene:robot.links[item.anchor.replace(/^link:/,'')];
    if(parent){if(group.parent!==parent)parent.add(group);}else group.removeFromParent();
    group.visible=!!parent&&item.visible;
  }
  function renderModels(){
    for(const [id,editor]of editors)if(!objects.has(id)){editor.details.remove();editors.delete(id);}
    if(editors.size===0)models.replaceChildren();
    for(const item of sceneData?.models||[]){
      if(editors.has(item.id)){editors.get(item.id).sync(item);continue;}
      const details=el('details'),fields=el('div'),anchor=el('select'),visible=el('input'),message=hint(''),summary=el('summary');fields.className='form-grid scene-pose-fields';
      details.append(summary);
      const choices=[['base',options.world?'Anlagenursprung':'Fester Bezug: URDF-Basis'],...(!options.world?data.links.map(name=>['link:'+name,'Roboter-Link: '+name]):[])];
      if(!choices.some(([v])=>v===item.anchor))choices.push([item.anchor,'Fehlender Bezug: '+item.anchor]);
      for(const [value,label]of choices){const o=el('option',label);o.value=value;anchor.append(o);}anchor.value=item.anchor;anchor.setAttribute('aria-label','Modellbezug');
      const inputs=vectorFields(fields,['X [mm]','Y [mm]','Z [mm]','Roll [°]','Pitch [°]','Yaw [°]','Skalierung'],[...item.position,...item.rotation,item.scale]);
      visible.type='checkbox';visible.checked=item.visible;const label=el('label','Sichtbar ');label.append(visible);
      let saved=item,lastPreview=item;
      const dirty=new Set();
      const values=item=>[...item.position,...item.rotation,item.scale];
      function placement(){const p=numbers(inputs);if(p[6]<=0||p[6]>1000)throw new Error('Skalierung muss größer 0 und höchstens 1000 sein.');return {position:p.slice(0,3),rotation:p.slice(3,6),scale:p[6],anchor:anchor.value,visible:visible.checked};}
      function preview(){try{const change=placement();place(objects.get(item.id),change);lastPreview=change;summary.textContent=saved.name+(visible.checked?'':' · ausgeblendet');message.textContent='';}catch(e){place(objects.get(item.id),lastPreview);message.textContent=e.message;}}
      inputs.forEach((input,i)=>{input.oninput=()=>{dirty.add(i);preview();};});
      anchor.onchange=()=>{dirty.add('anchor');preview();};visible.onchange=()=>{dirty.add('visible');preview();};
      const editor={details,setVisible(value){visible.checked=value;dirty.add('visible');preview();},sync(next){
        // Keep local edits and focus when another model is saved or a scene refresh arrives.
        const incoming=values(next);
        inputs.forEach((input,i)=>{if(!dirty.has(i))input.value=incoming[i];if(input.value.trim()!==''&&Number(input.value)===incoming[i])dirty.delete(i);});
        if(!dirty.has('anchor'))anchor.value=next.anchor;
        if(anchor.value===next.anchor)dirty.delete('anchor');
        if(!dirty.has('visible'))visible.checked=next.visible;
        if(visible.checked===next.visible)dirty.delete('visible');
        saved=next;preview();
      }};
      details.append(anchor,fields,label,saveButton('Platzierung speichern',()=>{try{const change=placement();message.textContent='';send('robotSceneUpdate',{id:item.id,change});}catch(e){message.textContent=e.message;}}),saveButton('Aus Szene entfernen',()=>send('robotSceneUpdate',{id:item.id,change:{remove:true}})),message);models.append(details);editors.set(item.id,editor);preview();
    }
    if(!sceneData?.models?.length)models.append(hint(options.world?'Noch kein Anlagenmodell. Über „STEP-Anlagenmodell hinzufügen“ eine STEP-/STP-Datei auswählen.':'Noch keine STEP-Modelle. Über „STEP am Roboter hinzufügen“ eine STEP-/STP-Datei auswählen.'));
  }
  return {root,
    snapshot(){return (sceneData?.models||[]).map(item=>{const object=objects.get(item.id);return {id:item.id,name:item.name,anchor:object?.parent===scene?'base':Object.entries(robot.links).find(([,link])=>link===object?.parent)?.[0],attached:!!object?.parent,...(object?transformState(object):{})};});},
    setVisible(id,value){const editor=editors.get(id);if(!editor)throw new Error('STEP-Modell nicht geladen.');editor.setVisible(value);},
    update(next,projection){
      if(next!==sceneData){const initial=sceneData===undefined;sceneData=next;objects.forEach(clear);objects=new Map();
        for(const item of next?.models||[]){
          const group=new THREE.Group();
          for(const mesh of item.meshes){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));g.setIndex(mesh.indices);if(mesh.normals)g.setAttribute('normal',new THREE.Float32BufferAttribute(mesh.normals,3));else g.computeVertexNormals();group.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:mesh.color?new THREE.Color(...mesh.color):0x91a9b9,roughness:0.7,side:THREE.DoubleSide})));}
          place(group,item);objects.set(item.id,group);
        }
        renderModels();if(initial)fit();
      }
      const key=JSON.stringify(projection||null);if(!options.world&&key!==projectionKey){projectionKey=key;projectionData=projection;pathSelect.replaceChildren();for(const name of [...new Set((projection?.segments||[]).map(s=>s.group))]){const o=el('option',name);o.value=name;pathSelect.append(o);}pose.forEach(n=>n.value=0);paths.open=!!projection;showPath();}
    },
    bounds(){const box=new THREE.Box3().setFromObject(robot);for(const o of [...objects.values(),pathRoot])if(o.visible&&o.parent)box.union(new THREE.Box3().setFromObject(o));return box;},
    dispose(){objects.forEach(clear);objects.clear();editors.clear();clear(pathRoot);}
  };
}
