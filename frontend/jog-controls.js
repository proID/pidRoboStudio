import {MathUtils,Vector3,Euler} from 'three';
import {jointStep,linearStep,linearValue,jogReference,projectPosition} from './model-jog.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
export function createJogControls(model,{get,set,geometry,positions=()=>undefined,convert,editable,following,connected,mode,lastPose,name}){
  const root=el('section');root.className='model-jog';root.setAttribute('aria-label','Modell bewegen · '+name);
  const toolbar=el('div'),header=el('div'),title=el('h3','Modell bewegen'),toggle=el('button'),joint=el('button','Joint'),linear=el('button','Linear'),controls=el('div'),axes=el('div'),message=el('p'),restore=el('button','Letzte Live-Pose');
  toolbar.className='jog-toolbar';restore.title='Auf letzte gültige Live-Pose setzen, Nachführung bleibt pausiert';
  header.className=controls.className='actions';axes.className='jog-axes';message.className='hint jog-status';message.setAttribute('role','status');toggle.dataset.modelMode='true';joint.dataset.jogMode='joint';linear.dataset.jogMode='linear';header.append(title,toggle,joint,linear,el('span','Nur 3D-Modell'));
  let selected='joint',rows=[],signature,feedback='',holding,timer,converting=false,disposed=false;
  function stop(){clearTimeout(timer);const prior=holding;holding=undefined;if(prior?.pointer!==undefined&&prior.button.hasPointerCapture?.(prior.pointer))prior.button.releasePointerCapture(prior.pointer);}
  const visibility=()=>{if(document.hidden)stop();};window.addEventListener('blur',stop);document.addEventListener('visibilitychange',visibility);
  function permitted(button){return editable()&&root.isConnected&&!document.hidden&&!root.closest('[hidden]')&&!button.disabled;}
  function start(button,step,pointer){stop();if(!permitted(button))return;const own={button,pointer};holding=own;
    if(pointer!==undefined)button.setPointerCapture(pointer);
    if(!step()){stop();return;}
    const repeat=()=>{if(holding!==own||!permitted(button)||!step()){stop();return;}timer=setTimeout(repeat,100);};
    timer=setTimeout(repeat,300);
  }
  function holdButton(button,step){
    let suppressClick=false;
    button.onpointerdown=event=>{if(event.button!==0||!event.isPrimary)return;event.preventDefault();button.focus();suppressClick=true;start(button,step,event.pointerId);};
    button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>{if(holding?.button===button)stop();};
    button.onkeydown=event=>{if(!['Space','Enter'].includes(event.code))return;event.preventDefault();if(!event.repeat){suppressClick=true;start(button,step);}};
    button.onkeyup=event=>{if(['Space','Enter'].includes(event.code)){event.preventDefault();stop();}};
    button.onclick=event=>{if(suppressClick&&event.detail){suppressClick=false;return;}suppressClick=false;if(permitted(button))step();};
    button.onblur=()=>{if(holding?.button===button)stop();};
    button.oncontextmenu=event=>event.preventDefault();
  }
  const field=(label,entries)=>{const row=el('label',label+' '),select=el('select');for(const [value,text]of entries){const o=el('option',text);o.value=value;select.append(o);}row.append(select);controls.append(row);return {row,select};};
  const tool=field('Werkzeug',[]),frame=field('Bezug',[['base','Welt / Controller-Basis'],['tcp','TCP']]);
  const distance=field('Weg',[['0.1','0,1 mm'],['1','1 mm'],['10','10 mm'],['100','100 mm']]);distance.select.value='10';
  const angle=field('Winkel',[['0.1','0,1°'],['1','1°'],['5','5°']]);angle.select.value='1';
  tool.select.setAttribute('aria-label','Modell-Werkzeug');frame.select.setAttribute('aria-label','Modell-Koordinatenbezug');distance.select.setAttribute('aria-label','Modell-Schrittweite mm');angle.select.setAttribute('aria-label','Modell-Schrittweite Grad');
  const footer=el('div');footer.className='jog-footer';footer.append(restore);toolbar.append(header,controls);root.append(toolbar,axes,footer,message);
  const positionRow=el('div'),positionLabel=el('label','Position '),positionSelect=el('select'),applyPosition=el('button','Position übernehmen');let positionSignature;
  positionRow.className='actions jog-positions';positionSelect.setAttribute('aria-label','Projektposition');positionSelect.style.maxWidth='100%';positionSelect.style.minWidth='0';positionLabel.style.minWidth='0';positionLabel.style.flex='1';positionLabel.append(positionSelect);positionRow.append(positionLabel,applyPosition);axes.before(positionRow);
  positionSelect.onchange=()=>{stop();feedback='';update();};
  applyPosition.onclick=async()=>{stop();if(!editable()||applyPosition.disabled)return;try{let item=positions()?.items?.find(p=>p.key===positionSelect.value);if(item?.conversionRequired){converting=true;feedback='Position wird umgerechnet …';update();item=await convert(item);if(disposed||following()||!connected())return;}const next=projectPosition(model,get(),geometry(),item);rows.forEach(r=>r.dirty=false);if(!item.joints){frame.select.value=item.frame;tool.select.value=String(item.tool);}set(next);feedback='Position übernommen · '+item.label;}catch(error){feedback=error.message;}update();};
  function makeRows(){stop();axes.replaceChildren();rows=[];const joints=model.joints.filter(j=>j.type!=='fixed'&&!j.mimic),labels=selected==='joint'?joints.map(j=>j.name):['X','Y','Z','Rx','Ry','Rz'];
    labels.forEach((label,index)=>{const cell=el('div'),heading=el('span',selected==='joint'?(label.match(/_([slurbt])$/i)?.[1].toUpperCase()||label):label),value=el('input'),field=el('label'),unit=el('span'),minus=el('button','−'),plus=el('button','+'),distanceAxis=selected==='linear'?index<3:joints[index].type==='prismatic';
      const row={value,minus,plus,joint:joints[index],dirty:false};rows.push(row);value.type='text';value.inputMode='decimal';value.setAttribute('aria-label',label+' Wert '+(distanceAxis?'mm':'Grad'));value.title='Wert eingeben · Enter oder Fokuswechsel übernimmt · Esc verwirft';unit.textContent=distanceAxis?'mm':'°';field.className='jog-value';field.append(value,unit);cell.className='jog-axis';heading.className='jog-axis-label';heading.title=label;cell.append(heading,minus,field,plus);axes.append(cell);
      value.onfocus=stop;value.oninput=()=>{row.dirty=true;};
      const commit=()=>{if(!row.dirty)return;row.dirty=false;stop();if(!editable()||value.disabled){update();return;}
        try{const text=value.value.trim();if(!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(text))throw new Error('Gültigen Zahlenwert eingeben.');const target=Number(text.replace(',','.'))*(distanceAxis?0.001:Math.PI/180);if(!Number.isFinite(target))throw new Error('Gültigen Zahlenwert eingeben.');
          const next=selected==='joint'?jointStep(model,get(),joints[index].name,target-(get()[joints[index].name]??0)):linearValue(model,get(),geometry(),{toolId:Number(tool.select.value),frame:frame.select.value,axis:index,value:target});
          set(next);feedback=selected==='linear'&&frame.select.value==='tcp'?'TCP-Versatz übernommen.':'';
        }catch(error){feedback=error.message;}update();
      };
      value.onchange=commit;value.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();commit();value.blur();}else if(event.key==='Escape'){event.preventDefault();row.dirty=false;update();value.blur();}};
      for(const [button,sign]of [[minus,-1],[plus,1]]){button.setAttribute('aria-label',label+(sign>0?' plus':' minus'));button.dataset.jogAxis=label;holdButton(button,()=>{
        if(!editable())return;
        try{const linearAxis=selected==='linear'?index<3:joints[index].type==='prismatic',delta=sign*Number(linearAxis?distance.select.value:angle.select.value)*(linearAxis?0.001:Math.PI/180);
          const next=selected==='joint'?jointStep(model,get(),joints[index].name,delta):linearStep(model,get(),geometry(),{toolId:tool.select.value===''?NaN:Number(tool.select.value),frame:frame.select.value,axis:index,delta});
          set(next);feedback='';update();return true;
        }catch(error){feedback=error.message;update();return false;}
      });}
    });
  }
  function choose(next){selected=next;feedback='';makeRows();update();}joint.onclick=()=>choose('joint');linear.onclick=()=>choose('linear');
  toggle.onclick=()=>{stop();mode(following());};
  restore.onclick=()=>{stop();const last=lastPose();if(!editable()||!last)return;set({...last.joints});feedback='Letzte Live-Pose übernommen.';update();};
  for(const select of [tool.select,frame.select,distance.select,angle.select])select.onchange=()=>{stop();feedback='';update();};
  function update(){
    const data=geometry(),key=JSON.stringify([data?.tools,data?.frames]);
    const catalog=positions(),positionKey=JSON.stringify(catalog);if(positionSignature!==positionKey){positionSignature=positionKey;const prior=positionSelect.value;positionSelect.replaceChildren(el('option',catalog?.error?'Positionen nicht lesbar':catalog?catalog.items?.length?'Position auswählen …':'Keine Projektpositionen':'Positionen werden geladen …'));positionSelect.options[0].value='';for(const item of catalog?.items||[]){const option=el('option',item.label);option.value=item.key;positionSelect.append(option);}if([...positionSelect.options].some(o=>o.value===prior))positionSelect.value=prior;}
    const chosen=catalog?.items?.find(p=>p.key===positionSelect.value);let positionReason=chosen?.reason||catalog?.error||'';
    if(chosen?.conversionRequired&&connected()&&convert)positionReason='';
    if(chosen&&!chosen.conversionRequired&&!positionReason&&!chosen.joints)try{jogReference(model,get(),data,chosen.tool,chosen.frame);}catch(error){positionReason=error.message;}
    applyPosition.disabled=converting||!editable()||!chosen||!!positionReason;positionSelect.disabled=converting||!catalog?.items?.length;applyPosition.title=positionReason||'Gewählte Projektposition im 3D-Modell übernehmen';
    if(signature!==key){stop();rows.forEach(row=>row.dirty=false);signature=key;const prior=tool.select.value;tool.select.replaceChildren();for(const item of data?.tools||[]){const o=el('option','Tool '+item.id+(item.name?' · '+item.name:''));o.value=String(item.id);tool.select.append(o);}if(!tool.select.options.length){const o=el('option','TCP nicht geladen');o.value='';tool.select.append(o);}else tool.select.value=[...tool.select.options].some(o=>o.value===prior)?prior:String(data.settings?.tool!=='auto'&&data.settings?.tool!==undefined?data.settings.tool:lastPose()?.tool??data.tools[0].id);
      const priorFrame=frame.select.value;for(const o of [...frame.select.options].slice(2))o.remove();for(const item of data?.frames||[]){const o=el('option','User Frame '+item.id+(item.name?' · '+item.name:''));o.value='user:'+item.id;o.title=item.reason||'';if(item.reason)o.textContent+=' · Bezug prüfen';frame.select.append(o);}if([...frame.select.options].some(o=>o.value===priorFrame))frame.select.value=priorFrame;
    }
    joint.setAttribute('aria-pressed',String(selected==='joint'));linear.setAttribute('aria-pressed',String(selected==='linear'));
    toggle.textContent=following()?'Modell bewegen':'Live folgen';toggle.disabled=!connected()&&!following();
    tool.row.hidden=frame.row.hidden=selected!=='linear';distance.row.hidden=selected!=='linear'&&!model.joints.some(j=>j.type==='prismatic');
    let coords,reason='';if(selected==='linear')try{const {tcp,reference}=jogReference(model,get(),data,tool.select.value===''?NaN:Number(tool.select.value),frame.select.value);const relative=reference.clone().invert().multiply(tcp),p=new Vector3().setFromMatrixPosition(relative),r=new Euler().setFromRotationMatrix(relative,'ZYX');coords=[...p.toArray().map(n=>n*1000),...[r.x,r.y,r.z].map(MathUtils.radToDeg)];}catch(error){reason=error.message;}
    const values=get();rows.forEach((row,i)=>{const distanceAxis=selected==='linear'?i<3:row.joint.type==='prismatic',v=selected==='linear'?coords?.[i]:(values[row.joint.name]??0)*(distanceAxis?1000:180/Math.PI);row.value.disabled=row.minus.disabled=row.plus.disabled=converting||!editable()||!!reason;if(!row.dirty||document.activeElement!==row.value||row.value.disabled){row.dirty=false;row.value.value=Number.isFinite(v)?v.toFixed(2):'';}});
    if(holding&&!permitted(holding.button))stop();
    restore.disabled=converting||!editable()||!lastPose();message.textContent=feedback||positionReason||reason||(selected==='linear'&&frame.select.value==='tcp'?'TCP-Werte sind Versätze zur aktuellen Werkzeugpose.':following()?'Für lokale Schritte „Modell bewegen“ wählen.':'');message.title=message.textContent;
  }
  makeRows();return {root,update,dispose(){disposed=true;stop();window.removeEventListener('blur',stop);document.removeEventListener('visibilitychange',visibility);}};
}
