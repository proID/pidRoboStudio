import * as THREE from 'three';
import {createSceneTools} from './scene-view.js';
import {transformState} from './viewer-mcp.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const button=(text,fn)=>{const n=el('button',text);n.onclick=fn;return n;};
function pose(item){const values=[...item.position,...item.rotation];if(values.length!==6||values.some(n=>!Number.isFinite(n)||Math.abs(n)>1e7))throw new Error('XYZ und Drehung benötigen gültige Zahlen.');return values;}
function place(group,item){const p=pose(item);group.position.set(...p.slice(0,3).map(n=>n/1000));group.rotation.set(...p.slice(3).map(THREE.MathUtils.degToRad),'ZYX');group.visible=item.included;group.updateMatrixWorld(true);}
export function createProjectRobots(scene,active,load,send,fit,manipulator,onPlacement=()=>{}){
  const root=el('section'),list=el('div'),editors=new Map(),objects=new Map();root.className='scene-tools project-robots';list.className='scene-models';
  const add=button('Alle Roboter hinzufügen',()=>send('robotProjectRobotsAdd'));add.setAttribute('data-robot-action','robotProjectRobotsAdd');root.append(el('h3','Roboter im Projekt'),add,list);
  const note=el('p','XYZ in mm, Drehung in Grad. Verschieben oder drehen mit den Achsgriffen; anschließend Platzierung speichern.');note.className='hint';root.append(note);
  let selected,lastData;const visibility=new Map();
  function detach(){manipulator?.detach();selected=undefined;}
  function remove(id){if(selected===id)detach();const object=objects.get(id);if(object&&!object.active){object.scenery?.dispose();object.loaded.dispose();object.group.removeFromParent();}objects.delete(id);}
  function select(id,mode){const object=objects.get(id);if(!object||!object.group.visible)return;selected=id;manipulator?.attach(object.group,mode);}
  manipulator?.onChange(()=>{const object=objects.get(selected),editor=editors.get(selected);if(!object||!editor)return;editor.drag(object.group);});
  function row(item){
    const details=el('details'),summary=el('summary'),label=el('label','In Szene '),included=el('input'),fields=el('div'),message=el('p'),actions=el('div');included.type='checkbox';included.setAttribute('data-robot-action','robotProjectRobotUpdate');included.setAttribute('aria-label',item.name+' in Szene');fields.className='form-grid scene-pose-fields';message.className='hint';message.setAttribute('role','status');actions.className='actions';label.append(included);details.append(summary,label,fields,actions,message);
    let saved=item,last=item;const dirty=new Set();
    const inputs=['X [mm]','Y [mm]','Z [mm]','Roll [°]','Pitch [°]','Yaw [°]'].map((name,i)=>{const label=el('label',name),input=el('input');input.type='number';input.step='any';input.value=pose(item)[i];input.setAttribute('aria-label',item.name+' '+name);label.append(input);fields.append(label);input.oninput=()=>{dirty.add(i);preview();};return input;});
    function change(){const p=inputs.map(n=>n.value.trim()===''?NaN:Number(n.value));const next={position:p.slice(0,3),rotation:p.slice(3),included:included.checked};pose(next);return next;}
    function warnings(){return [saved.error,...(objects.get(item.id)?.loaded?.errors||[])].filter(Boolean).join(' · ');}
    function preview(){try{last=change();const object=objects.get(item.id);if(object)place(object.group,last);onPlacement();message.textContent=warnings();}catch(error){const object=objects.get(item.id);if(object)place(object.group,last);message.textContent=error.message;}}
    included.onchange=()=>{visibility.delete(item.id);if(!included.checked&&selected===item.id)detach();send('robotProjectRobotUpdate',{id:item.id,change:{included:included.checked}});};
    const move=button('Verschieben',()=>select(item.id,'translate')),rotate=button('Drehen',()=>select(item.id,'rotate')),save=button('Platzierung speichern',()=>{try{send('robotProjectRobotUpdate',{id:item.id,change:change()});}catch(error){message.textContent=error.message;}});save.setAttribute('data-robot-action','robotProjectRobotUpdate');actions.append(move,rotate,save);
    return {details,warning(){message.textContent=warnings();},sync(next){const incoming=pose(next);inputs.forEach((n,i)=>{if(!dirty.has(i))n.value=incoming[i];if(n.value.trim()!==''&&Number(n.value)===incoming[i])dirty.delete(i);});saved=next;included.checked=next.included;summary.textContent=next.name+(next.included?'':' · nicht in Szene');fields.hidden=actions.hidden=!next.included;move.disabled=rotate.disabled=!objects.has(next.id);preview();},drag(group){const p=[...group.position.toArray().map(n=>n*1000),...[group.rotation.x,group.rotation.y,group.rotation.z].map(THREE.MathUtils.radToDeg)];inputs.forEach((n,i)=>{n.value=Number(p[i].toFixed(3));dirty.add(i);});preview();}};
  }
  const api={root,update(data){
    lastData=data;
    const ids=new Set((data?.robots||[]).map(r=>r.id));for(const id of editors.keys())if(!ids.has(id)){editors.get(id).details.remove();editors.delete(id);remove(id);}
    for(let item of data?.robots||[]){
      if(visibility.has(item.id))item={...item,included:visibility.get(item.id)};
      let object=objects.get(item.id);const key=item.model?.id;
      if(object&&(!item.included||(!object.active&&object.key!==key))){remove(item.id);object=undefined;}
      if(item.included&&!object){
        if(item.id===active.id){object={group:active.group,active:true};objects.set(item.id,object);}
        else if(item.model){try{const status=el('p'),loaded=load(item.model,status,()=>editors.get(item.id)?.warning()),group=new THREE.Group();group.add(loaded.robot);scene.add(group);object={group,loaded,key,emptyScene:{models:[]}};objects.set(item.id,object);}catch(error){remove(item.id);item={...item,error:[item.error,error.message].filter(Boolean).join(' · ')};}}
      }
      if(object&&!object.active){if(item.scene&&!object.scenery)object.scenery=createSceneTools(object.group,object.loaded.robot,item.model,send,()=>{});object.scenery?.update(item.scene||object.emptyScene);}
      if(item.id===active.id)active.group.visible=item.included;
      if(!editors.has(item.id)){const editor=row(item);editors.set(item.id,editor);list.append(editor.details);}
      editors.get(item.id).sync(item);
    }
    if(!data)active.group.visible=true;
  },live(devices=[],poses=new Map()){
    for(const [id,joints]of poses){const object=objects.get(id);if(object&&!object.active){object.loaded.robot.setJointValues(joints);object.group.updateMatrixWorld(true);}}
    for(const device of devices){const object=objects.get(device.id),sample=device.robot?.live;
      if(!object||object.active||device.robot?.manual||!sample?.joints||sample.quality!=='good'||Date.now()-Date.parse(sample.at)>=Math.max(5000,(sample.intervalMs||500)*3))continue;
      object.loaded.robot.setJointValues(sample.joints);object.group.updateMatrixWorld(true);
    }
  },snapshot(){return (lastData?.robots||[]).map(item=>{const object=objects.get(item.id);return {id:item.id,name:item.name,modelId:item.model?.id,modelName:item.model?.name,included:visibility.get(item.id)??item.included,error:item.error,position:item.position,rotation:item.rotation,visible:false,...(object?transformState(object.group):{}),joints:object?.loaded?Object.fromEntries((item.model?.joints||[]).filter(j=>!j.mimic&&j.type!=='fixed').map(j=>[j.name,object.loaded.robot.joints[j.name]?.jointValue?.[0]??0])):undefined,models:object?.scenery?.snapshot()||[],assetErrors:object?.loaded?.errors||[]};});},
  setVisible(id,value){const item=lastData?.robots.find(r=>r.id===id);if(!item)throw new Error('Roboter nicht in der Projektszene.');if(value&&!item.model)throw new Error('Robotermodell fehlt.');visibility.set(id,value);api.update(lastData);},
  placements(){return new Map([...objects].map(([id,o])=>[id,o.group.matrixWorld.clone()]));},bounds(){const box=new THREE.Box3();for(const object of objects.values())if(object.group.visible)box.union(new THREE.Box3().setFromObject(object.group));return box;},dispose(){detach();for(const id of [...objects.keys()])remove(id);editors.clear();}};
  return api;
}
