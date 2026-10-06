import {Vector3,Euler,MathUtils} from 'three';
import {jogReference} from './model-jog.mjs';
export function livePosition(sample,model,geometry,mode='joint',frameId,now=Date.now()){
 const paused=sample?.quality==='paused',valid=paused||sample?.quality==='good'&&now-Date.parse(sample.at)<Math.max(5000,(sample.intervalMs||500)*3);
 if(!valid)throw Error('Keine aktuellen Positionswerte');
 if(mode==='joint'){
  if(!Array.isArray(sample.degrees)||sample.degrees.length<6||sample.degrees.slice(0,6).some(n=>!Number.isFinite(n))){
   const joints=model?.joints.filter(j=>j.type!=='fixed'&&!j.mimic);
   if(joints?.length!==6||!sample.joints||joints.some(j=>!Number.isFinite(sample.joints[j.name])))throw Error('Gelenkwinkel nicht verfügbar');
   return {labels:joints.map(j=>j.name.match(/_([slurbt])$/i)?.[1].toUpperCase()||j.name),values:joints.map(j=>sample.joints[j.name]*(j.type==='prismatic'?1000:180/Math.PI)),units:joints.map(j=>j.type==='prismatic'?'mm':'°'),note:paused?'Angehaltene Messwerte':'Live · Geprüfte Gelenkpose'};
  }
  return {labels:sample.axisNames?.slice(0,6)||['S','L','U','R','B','T'],values:sample.degrees.slice(0,6),units:Array(6).fill('°'),note:paused?'Angehaltene Messwerte':'Live · Gelenkwinkel'};
 }
 if(!model||!sample.joints)throw Error('Geprüfte Modellpose nicht verfügbar');
 if(!Number.isInteger(sample.tool))throw Error('Aktuelles Werkzeug nicht verfügbar');
 if(mode==='user'&&!Number.isInteger(frameId))throw Error('User Frame laden und auswählen');
 const {tcp,reference}=jogReference(model,sample.joints,geometry,sample.tool,mode==='user'?'user:'+frameId:'base');
 const relative=reference.clone().invert().multiply(tcp),p=new Vector3().setFromMatrixPosition(relative),r=new Euler().setFromRotationMatrix(relative,'ZYX');
 return {labels:['X','Y','Z','Rx','Ry','Rz'],values:[...p.toArray().map(v=>v*1000),...[r.x,r.y,r.z].map(MathUtils.radToDeg)],units:['mm','mm','mm','°','°','°'],note:(paused?'Angehalten · ':'Live · ')+'TCP berechnet · '+(mode==='user'?'User Frame '+frameId:'World / Controller-Basis')+' · Tool '+sample.tool};
}
export function createLivePosition(){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const root=el('section'),toolbar=el('div'),mode=el('select'),frames=el('select'),metrics=el('dl'),note=el('p'),cells=[];root.className='live-position';toolbar.className='live-position-toolbar';metrics.className='live-position-values';note.className='live-position-note';
 mode.setAttribute('aria-label','Live-Position Bezug');frames.setAttribute('aria-label','Live-Position User Frame');
 for(const [value,label]of [['joint','Joint'],['world','World'],['user','User Frame']]){const o=el('option',label);o.value=value;mode.append(o);}
 toolbar.append(el('span','Position'),mode,frames);for(let i=0;i<6;i++){const cell=el('div'),label=el('dt'),value=el('dd');cell.append(label,value);metrics.append(cell);cells.push({label,value});}root.append(toolbar,metrics,note);
 let input,signature;function update(sample,model,geometry){input=[sample,model,geometry];const key=JSON.stringify(geometry?.frames||[]);if(key!==signature){signature=key;const previous=frames.value;frames.replaceChildren();for(const f of geometry?.frames||[]){const o=el('option','UF '+f.id+(f.name?' · '+f.name:'')+(f.reason?' · Bezug prüfen':''));o.value=f.id;o.title=f.reason||'';frames.append(o);}if(!frames.options.length){const o=el('option','Kein User Frame');o.value='';frames.append(o);}else if([...frames.options].some(o=>o.value===previous))frames.value=previous;}
 frames.style.visibility=mode.value==='user'?'visible':'hidden';frames.disabled=mode.value!=='user'||frames.value==='';let result,error;try{result=livePosition(sample,model,geometry,mode.value,frames.value===''?undefined:Number(frames.value));}catch(e){error=e.message;}
 const labels=result?.labels||(mode.value==='joint'?['S','L','U','R','B','T']:['X','Y','Z','Rx','Ry','Rz']);cells.forEach((c,i)=>{c.label.textContent=labels[i]||'Achse '+(i+1);c.value.textContent=result?result.values[i].toFixed(2)+' '+result.units[i]:'—';});note.textContent=result?.note||error;note.title=note.textContent;
 }mode.onchange=frames.onchange=()=>update(...input);return {root,update};
}
