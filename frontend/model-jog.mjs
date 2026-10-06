import {Matrix4,Vector3,Quaternion,Euler,MathUtils} from 'three';
import {forward,inverse} from './kinematics.mjs';

export function geometryPose(pose=[0,0,0,0,0,0]){
  if(!Array.isArray(pose)||pose.length!==6||pose.some(n=>!Number.isFinite(n)))throw new Error('Ungültiger Bezug.');
  return new Matrix4().compose(new Vector3(...pose.slice(0,3).map(n=>n/1000)),new Quaternion().setFromEuler(new Euler(...pose.slice(3).map(MathUtils.degToRad),'ZYX')),new Vector3(1,1,1));
}
export function jointStep(model,values,name,delta){
  const joint=model.joints.find(j=>j.name===name&&!j.mimic&&j.type!=='fixed');
  if(!joint||!Number.isFinite(delta))throw new Error('Ungültige Gelenkachse.');
  const value=(values[name]??0)+delta;
  if(joint.type!=='continuous'&&(value<joint.lower||value>joint.upper))throw new Error(name+': Gelenkgrenze erreicht.');
  return {...values,[name]:value};
}
export function projectPosition(model,values,geometry,item){
  if(!item)throw new Error('Projektposition auswählen.');
  if(item.reason)throw new Error(item.reason);
  if(item.joints){
    if(item.modelId!==model.id)throw new Error('Position für ein anderes Modell geladen.');
    let next={...values};for(const joint of model.joints.filter(j=>!j.mimic&&j.type!=='fixed')){
      const target=item.joints[joint.name];if(!Number.isFinite(target))throw new Error('Gelenkwert fehlt.');
      next=jointStep(model,next,joint.name,target-(next[joint.name]??0));
    }return next;
  }
  if(item.type!=='RECTAN'||!item.frame||item.frame==='tcp')throw new Error('Absoluter Koordinatenbezug erforderlich.');
  const {reference,flangeLink,toolOffset}=jogReference(model,values,geometry,item.tool,item.frame);
  const target=reference.clone().multiply(geometryPose(item.values.slice(0,6))).multiply(toolOffset.clone().invert());
  const p=new Vector3().setFromMatrixPosition(target),r=new Euler().setFromRotationMatrix(target,'ZYX');
  const solved=inverse(model,flangeLink,[...p.toArray(),r.x,r.y,r.z],values,{positionTolerance:0.000001,rotationTolerance:0.00001});
  if(!solved.converged)throw new Error('Projektposition nicht erreichbar · Modellpose unverändert.');
  return solved.values;
}
export function jogFrames(model,values,geometry,toolId){
  const frames=forward(model,values),settings=geometry?.settings||{};
  const baseLink=settings.baseLink||(model.links.includes('base')?'base':''),flangeLink=settings.flangeLink||(model.links.includes('tool0')?'tool0':'');
  if(!frames.has(baseLink))throw new Error('Controller-Basis im Modell einrichten.');
  if(!frames.has(flangeLink))throw new Error('Werkzeug-Nullframe im Modell einrichten.');
  const tool=geometry?.tools?.find(t=>t.id===toolId);
  if(!tool)throw new Error('Ein geladenes Werkzeug mit TCP wählen.');
  const base=frames.get(baseLink).clone().multiply(geometryPose(settings.basePose));
  const toolOffset=geometryPose(settings.flangePose).multiply(geometryPose(tool.pose));
  const tcp=frames.get(flangeLink).clone().multiply(toolOffset);
  return {base,tcp,flangeLink,toolOffset};
}
export function jogReference(model,values,geometry,toolId,frame='base'){
  const frames=jogFrames(model,values,geometry,toolId),{base,tcp}=frames;
  let reference=base;
  if(frame==='tcp')reference=tcp;
  else if(frame.startsWith('user:')){
    const user=geometry?.frames?.find(f=>'user:'+f.id===frame);
    if(!user)throw new Error('User Frame nicht geladen.');
    if(user.reason)throw new Error('User Frame '+user.id+': '+user.reason);
    reference=base.clone().multiply(geometryPose(user.pose));
  }else if(frame!=='base')throw new Error('Unbekannter Koordinatenbezug.');
  return {...frames,reference};
}
// Absolute coordinates in base/User Frame; TCP coordinates describe an offset
// from the current TCP. Solve before applying so a rejected input is atomic.
export function linearValue(model,values,geometry,{toolId,frame='base',axis,value}){
  if(!Number.isInteger(axis)||axis<0||axis>5||!Number.isFinite(value))throw new Error('Ungültiger kartesischer Wert.');
  const {tcp,reference,flangeLink,toolOffset}=jogReference(model,values,geometry,toolId,frame);
  const relative=reference.clone().invert().multiply(tcp),p=new Vector3().setFromMatrixPosition(relative),r=new Euler().setFromRotationMatrix(relative,'ZYX'),pose=[...p.toArray(),r.x,r.y,r.z];pose[axis]=value;
  const target=reference.clone().multiply(new Matrix4().compose(new Vector3(...pose.slice(0,3)),new Quaternion().setFromEuler(new Euler(...pose.slice(3),'ZYX')),new Vector3(1,1,1))).multiply(toolOffset.clone().invert());
  const position=new Vector3().setFromMatrixPosition(target),rotation=new Euler().setFromRotationMatrix(target,'ZYX');
  const solved=inverse(model,flangeLink,[...position.toArray(),rotation.x,rotation.y,rotation.z],values,{positionTolerance:0.000001,rotationTolerance:0.00001});
  if(!solved.converged)throw new Error('Ziel nicht erreichbar · Modellpose unverändert.');
  return solved.values;
}
// Every intermediate TCP target must solve before the caller applies the pose.
export function linearStep(model,values,geometry,{toolId,frame='base',axis,delta}){
  if(!Number.isInteger(axis)||axis<0||axis>5||!Number.isFinite(delta)||Math.abs(delta)>1)throw new Error('Ungültiger kartesischer Schritt.');
  const {tcp,reference,flangeLink,toolOffset}=jogReference(model,values,geometry,toolId,frame);
  const orientation=new Quaternion().setFromRotationMatrix(reference),direction=new Vector3().setComponent(axis%3,1).applyQuaternion(orientation);
  const startPosition=new Vector3().setFromMatrixPosition(tcp),startRotation=new Quaternion().setFromRotationMatrix(tcp),inverseTool=toolOffset.clone().invert();
  const steps=Math.max(1,Math.ceil(Math.abs(delta)/(axis<3?0.002:MathUtils.degToRad(1))));
  let result={...values};
  for(let step=1;step<=steps;step++){
    const amount=delta*step/steps,position=startPosition.clone(),rotation=startRotation.clone();
    if(axis<3)position.addScaledVector(direction,amount);
    else rotation.premultiply(new Quaternion().setFromAxisAngle(direction,amount));
    const flange=new Matrix4().compose(position,rotation,new Vector3(1,1,1)).multiply(inverseTool),p=new Vector3().setFromMatrixPosition(flange),r=new Euler().setFromRotationMatrix(flange,'ZYX');
    const solved=inverse(model,flangeLink,[...p.toArray(),r.x,r.y,r.z],result,{positionTolerance:0.000001,rotationTolerance:0.00001});
    if(!solved.converged)throw new Error('Ziel nicht erreichbar oder nahe einer Singularität · Modellpose unverändert.');
    result=solved.values;
  }
  return result;
}
