import {MathUtils,Vector3,Euler} from 'three';
import {jointStep,linearStep,jogFrames,geometryPose as geometryMatrix} from './model-jog.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function createJogControls(model,{get,set,geometry,editable,following,connected,mode,lastPose,name}){
  const root=el('section');root.className='model-jog';root.setAttribute('aria-label','Modell bewegen · '+name);
  const toolbar=el('div'),header=el('div'),title=el('h3','Modell bewegen'),toggle=el('button'),joint=el('button','Joint'),linear=el('button','Linear'),controls=el('div'),axes=el('div'),message=el('p'),restore=el('button','Letzte Live-Pose');
  toolbar.className='jog-toolbar';restore.title='Auf letzte gültige Live-Pose setzen, Nachführung bleibt pausiert';
  header.className=controls.className='actions';axes.className='jog-axes';message.className='hint';message.setAttribute('role','status');toggle.dataset.modelMode='true';joint.dataset.jogMode='joint';linear.dataset.jogMode='linear';header.append(title,toggle,joint,linear,el('span','Nur 3D-Modell'));
  let selected='joint',rows=[],signature,feedback='';
  const field=(label,entries)=>{const row=el('label',label+' '),select=el('select');for(const [value,text]of entries){const o=el('option',text);o.value=value;select.append(o);}row.append(select);controls.append(row);return {row,select};};
  const tool=field('Werkzeug',[]),frame=field('Bezug',[['base','Roboterbasis'],['tcp','TCP']]);
  const distance=field('Weg',[['0.1','0,1 mm'],['1','1 mm'],['10','10 mm'],['100','100 mm']]);distance.select.value='10';
  const angle=field('Winkel',[['0.1','0,1°'],['1','1°'],['5','5°']]);angle.select.value='1';
  tool.select.setAttribute('aria-label','Modell-Werkzeug');frame.select.setAttribute('aria-label','Modell-Koordinatenbezug');distance.select.setAttribute('aria-label','Modell-Schrittweite mm');angle.select.setAttribute('aria-label','Modell-Schrittweite Grad');
  const footer=el('div');footer.className='jog-footer';footer.append(restore);toolbar.append(header,controls);root.append(toolbar,axes,footer,message);
  function makeRows(){axes.replaceChildren();rows=[];const joints=model.joints.filter(j=>j.type!=='fixed'&&!j.mimic),labels=selected==='joint'?joints.map(j=>j.name):['X','Y','Z','Rx','Ry','Rz'];
    labels.forEach((label,index)=>{const cell=el('div'),heading=el('span',selected==='joint'?(label.match(/_([slurbt])$/i)?.[1].toUpperCase()||label):label),value=el('output'),minus=el('button','−'),plus=el('button','+');cell.className='jog-axis';heading.className='jog-axis-label';heading.title=label;cell.append(heading,minus,value,plus);axes.append(cell);
      for(const [button,sign]of [[minus,-1],[plus,1]]){button.setAttribute('aria-label',label+(sign>0?' plus':' minus'));button.dataset.jogAxis=label;button.onclick=()=>{
        if(!editable())return;
        try{const linearAxis=selected==='linear'?index<3:joints[index].type==='prismatic',delta=sign*Number(linearAxis?distance.select.value:angle.select.value)*(linearAxis?0.001:Math.PI/180);
          const next=selected==='joint'?jointStep(model,get(),joints[index].name,delta):linearStep(model,get(),geometry(),{toolId:tool.select.value===''?NaN:Number(tool.select.value),frame:frame.select.value,axis:index,delta});
          set(next);feedback='';
        }catch(error){feedback=error.message;}update();
      };}rows.push({value,minus,plus,joint:joints[index]});
    });
  }
  function choose(next){selected=next;feedback='';makeRows();update();}joint.onclick=()=>choose('joint');linear.onclick=()=>choose('linear');
  toggle.onclick=()=>mode(following());
  restore.onclick=()=>{const last=lastPose();if(!editable()||!last)return;set({...last.joints});feedback='Letzte Live-Pose übernommen.';update();};
  tool.select.onchange=frame.select.onchange=()=>{feedback='';update();};
  function update(){
    const data=geometry(),key=JSON.stringify([data?.tools,data?.frames]);
    if(signature!==key){signature=key;const prior=tool.select.value;tool.select.replaceChildren();for(const item of data?.tools||[]){const o=el('option','Tool '+item.id+(item.name?' · '+item.name:''));o.value=String(item.id);tool.select.append(o);}if(!tool.select.options.length){const o=el('option','TCP nicht geladen');o.value='';tool.select.append(o);}else tool.select.value=[...tool.select.options].some(o=>o.value===prior)?prior:String(data.settings?.tool!=='auto'&&data.settings?.tool!==undefined?data.settings.tool:lastPose()?.tool??data.tools[0].id);
      const priorFrame=frame.select.value;for(const o of [...frame.select.options].slice(2))o.remove();for(const item of data?.frames||[]){const o=el('option','User Frame '+item.id+(item.name?' · '+item.name:''));o.value='user:'+item.id;frame.select.append(o);}if([...frame.select.options].some(o=>o.value===priorFrame))frame.select.value=priorFrame;
    }
    joint.setAttribute('aria-pressed',String(selected==='joint'));linear.setAttribute('aria-pressed',String(selected==='linear'));
    toggle.textContent=following()?'Modell bewegen':'Live folgen';toggle.disabled=!connected()&&!following();
    tool.row.hidden=frame.row.hidden=selected!=='linear';distance.row.hidden=selected!=='linear'&&!model.joints.some(j=>j.type==='prismatic');
    let coords,reason='';if(selected==='linear')try{const {tcp,base}=jogFrames(model,get(),data,tool.select.value===''?NaN:Number(tool.select.value));let reference=base;if(frame.select.value==='tcp')reference=tcp;else if(frame.select.value.startsWith('user:')){const f=data?.frames.find(f=>'user:'+f.id===frame.select.value);if(!f)throw new Error('User Frame nicht geladen.');reference=base.clone().multiply(geometryMatrix(f.pose));}const relative=reference.clone().invert().multiply(tcp),p=new Vector3().setFromMatrixPosition(relative),r=new Euler().setFromRotationMatrix(relative,'ZYX');coords=[...p.toArray().map(n=>n*1000),...[r.x,r.y,r.z].map(MathUtils.radToDeg)];}catch(error){reason=error.message;}
    const values=get();rows.forEach((row,i)=>{const distanceAxis=selected==='linear'?i<3:row.joint.type==='prismatic',v=selected==='linear'?coords?.[i]:(values[row.joint.name]??0)*(distanceAxis?1000:180/Math.PI);row.value.value=Number.isFinite(v)?v.toFixed(2)+(distanceAxis?' mm':'°'):'—';row.minus.disabled=row.plus.disabled=!editable()||!!reason;});
    restore.disabled=!editable()||!lastPose();message.textContent=feedback||reason||(following()?'Für lokale Schritte „Modell bewegen“ wählen.':'');message.hidden=!message.textContent;
  }
  makeRows();return {root,update};
}
