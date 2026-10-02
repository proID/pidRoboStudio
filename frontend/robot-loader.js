import * as THREE from 'three';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {ColladaLoader} from 'three/examples/jsm/loaders/ColladaLoader.js';
import URDFLoader from 'urdf-loader';
// Each robot owns its asset URLs: identical package paths in different imports stay independent.
export function loadRobot(data,status,onError){
  const blobs=new Map(),assets=new Map(Object.entries(data.assets).map(([key,value])=>[key,Uint8Array.from(atob(value),c=>c.charCodeAt(0))]));
  let robot;
  const errors=[];
  function report(message){if(!errors.includes(message))errors.push(message);status.textContent=message;onError?.(message);}
  const release=()=>{robot?.traverse(n=>{n.geometry?.dispose();for(const m of Array.isArray(n.material)?n.material:n.material?[n.material]:[]){for(const value of Object.values(m))if(value?.isTexture)value.dispose();m.dispose();}});robot?.removeFromParent();blobs.forEach(url=>URL.revokeObjectURL(url));blobs.clear();};
  try{
    for(const [key,b]of assets)if(/\.(png|jpe?g)$/.test(key))blobs.set(key,URL.createObjectURL(new Blob([b],{type:key.endsWith('.png')?'image/png':'image/jpeg'})));
    const manager=new THREE.LoadingManager();manager.setURLModifier(url=>{if(blobs.has(url))return blobs.get(url);if([...blobs.values()].includes(url))return url;throw new Error(`Nicht importiertes Asset: ${url}`);});manager.onError=url=>report(`Assetfehler: ${url}`);
    const loader=new URDFLoader(manager);loader.parseCollision=true;
    loader.loadMeshCb=(key,_manager,material,done)=>{try{const bytes=assets.get(key);if(!bytes)throw new Error(`Mesh fehlt: ${key}`);if(key.endsWith('.stl'))done(new THREE.Mesh(new STLLoader().parse(bytes.buffer),material));else if(key.endsWith('.dae'))done(new ColladaLoader(manager).parse(new TextDecoder().decode(bytes),'').scene);else throw new Error('Nicht unterstütztes Mesh.');}catch(error){report(error.message);done(null,error);}};
    robot=loader.parse(data.urdf);robot.traverse(n=>{if(n.isURDFCollider)n.visible=false;});
    return {robot,errors,dispose:release};
  }catch(error){release();throw error;}
}
