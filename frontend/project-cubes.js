import * as THREE from 'three';
import {forward} from './kinematics.mjs';
import {geometryPose} from './model-jog.mjs';
export function robotColor(index){const palette=['#5bcee7','#ffb85c','#b9a0ff','#76d69a','#ed91ba','#a7c85e'];return palette[index]||`hsl(${Math.round(index*137.508)%360},65%,65%)`;}
export function createProjectCubes(scene,send){
  const root=document.createElement('section'),legend=document.createElement('div'),load=document.createElement('button'),note=document.createElement('p'),objects=new Map(),rows=new Map(),visibility=new Map();
  root.className='project-cubes';legend.className='cube-legend';note.className='hint';load.textContent='Cubes aller Roboter laden';load.dataset.robotAction='robotCubesLoad';load.onclick=()=>send('robotCubesLoad');root.append(legend,load,note);
  function clear(object){for(const child of [...object.group.children]){child.traverse(n=>{n.geometry?.dispose();n.material?.dispose();});child.removeFromParent();}}
  function remove(id){const object=objects.get(id);if(object){clear(object);object.group.removeFromParent();objects.delete(id);}rows.get(id)?.root.remove();rows.delete(id);}
  return {root,update(data,poses=new Map(),placements=new Map()){
    const ids=new Set((data?.robots||[]).map(r=>r.id));for(const id of objects.keys())if(!ids.has(id))remove(id);
    for(const [index,item] of (data?.robots||[]).entries()){
      const color=robotColor(index),geometry=item.geometry||{},settings=geometry.settings||{};
      let object=objects.get(item.id),row=rows.get(item.id);
      if(!object){const group=new THREE.Group();group.name='project-cubes-'+item.id;group.userData.deviceId=item.id;scene.add(group);object={group};objects.set(item.id,object);}
      if(!row){const label=document.createElement('label'),input=document.createElement('input'),swatch=document.createElement('span'),name=document.createElement('span');input.type='checkbox';swatch.className='robot-color';label.append(input,swatch,name);input.onchange=()=>{visibility.delete(item.id);object.group.visible=input.checked;send('robotCubeVisibility',{id:item.id,visible:input.checked});};legend.append(label);row={root:label,input,swatch,name};rows.set(item.id,row);}
      row.swatch.style.background=color;row.input.checked=visibility.get(item.id)??settings.cubes!==false;row.input.setAttribute('aria-label',item.name+' Cubes anzeigen');object.group.visible=row.input.checked;
      const key=JSON.stringify([color,geometry.cubes,geometry.frames,settings.hiddenCubes,settings.cubeFrames]);
      if(key!==object.key){object.key=key;clear(object);
        for(const cube of geometry.cubes||[]){if(settings.hiddenCubes?.includes(cube.id))continue;
          const group=new THREE.Group(),size=cube.max.map((v,i)=>(v-cube.min[i])/1000),center=cube.max.map((v,i)=>(v+cube.min[i])/2000),box=new THREE.BoxGeometry(...size);
          const mesh=new THREE.Mesh(box,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.10,depthWrite:false,side:THREE.DoubleSide})),edges=new THREE.LineSegments(new THREE.EdgesGeometry(box),new THREE.LineBasicMaterial({color}));mesh.position.set(...center);edges.position.copy(mesh.position);group.add(mesh,edges);group.userData.cube=cube;group.name=item.id+'-cube-'+cube.id;group.matrixAutoUpdate=false;object.group.add(group);
        }
      }
      let basis,warning=item.geometryError;
      try{if(item.model){const frames=forward(item.model,poses.get(item.id)||{}),link=settings.baseLink||(item.model.links.includes('base')?'base':'');if(frames.has(link))basis=(placements.get(item.id)?.clone()||geometryPose([...item.position,...item.rotation])).multiply(frames.get(link)).multiply(geometryPose(settings.basePose));}}
      catch(error){warning=error.message;}
      let visible=0;
      for(const group of object.group.children){const cube=group.userData.cube,frame=settings.cubeFrames?.[cube.id]??cube.frame,user=geometry.frames?.find(f=>!f.reason&&'user:'+f.id===frame);group.visible=!!basis&&(frame==='base'||!!user);if(group.visible){group.matrix.copy(basis);if(user)group.matrix.multiply(geometryPose(user.pose));visible++;}}
      object.group.updateMatrixWorld(true);row.name.textContent=`${item.name} · ${visible}/${geometry.cubes?.length||0} Cubes`;
      row.root.title=[geometry.source,geometry.at,warning,visible<object.group.children.length?'Cube-Bezug fehlt':undefined].filter(Boolean).join(' · ');
    }
    note.textContent='Farben und Basisversätze gehören zum jeweiligen Roboter. Projektdateien bzw. gespeicherte Controller-Snapshots; Online-Aktualisierung unter Controllergeometrie.';
  },snapshot(){return [...objects].map(([id,{group}])=>({id,visible:group.visible,zones:group.children.map(c=>({id:c.userData.cube.id,frame:c.userData.cube.frame,visible:group.visible&&c.visible,worldMatrix:c.matrixWorld.toArray()}))}));},setVisible(id,value){const object=objects.get(id);if(!object)throw new Error('Cube-Gruppe nicht geladen.');visibility.set(id,value);object.group.visible=value;rows.get(id).input.checked=value;},bounds(){const box=new THREE.Box3();for(const {group}of objects.values())if(group.visible)for(const cube of group.children)if(cube.visible)box.union(new THREE.Box3().setFromObject(cube));return box;},dispose(){for(const id of [...objects.keys()])remove(id);}};
}
