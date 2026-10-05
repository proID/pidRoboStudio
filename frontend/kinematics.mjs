import {Matrix4,Vector3,Quaternion,Euler} from 'three';
export function forward(model,values={}) {
  const frames=new Map([[model.root,new Matrix4()]]),resolved=new Map();
  function value(j,seen=new Set()){if(resolved.has(j.name))return resolved.get(j.name);if(seen.has(j.name))throw new Error('Mimic cycle');seen.add(j.name);let v=j.mimic?value(model.joints.find(n=>n.name===j.mimic.joint),seen)*j.mimic.multiplier+j.mimic.offset:(values[j.name]??0);if(j.type==='revolute'||j.type==='prismatic')v=Math.max(j.lower,Math.min(j.upper,v));resolved.set(j.name,v);return v;}
  let pending=[...model.joints];while(pending.length){const ready=pending.filter(j=>frames.has(j.parent));if(!ready.length)throw new Error('Invalid joint tree');for(const j of ready){const t=new Matrix4().compose(new Vector3(...j.xyz),new Quaternion().setFromEuler(new Euler(...j.rpy,'ZYX')),new Vector3(1,1,1)),axis=new Vector3(...j.axis).normalize(),q=value(j);if(j.type==='prismatic')t.multiply(new Matrix4().makeTranslation(axis.multiplyScalar(q)));else if(j.type==='revolute'||j.type==='continuous')t.multiply(new Matrix4().makeRotationAxis(axis,q));frames.set(j.child,frames.get(j.parent).clone().multiply(t));}pending=pending.filter(j=>!frames.has(j.child));}return frames;
}
function error(matrix,target){const p=new Vector3().setFromMatrixPosition(matrix),q=new Quaternion().setFromRotationMatrix(matrix),rot=target.quaternion.clone().multiply(q.invert()).normalize();if(rot.w<0){rot.x*=-1;rot.y*=-1;rot.z*=-1;rot.w*=-1;}const a=2*Math.acos(Math.min(1,Math.max(-1,rot.w))),s=Math.sqrt(Math.max(0,1-rot.w*rot.w)),k=s<1e-9?2:a/s;return [target.position.x-p.x,target.position.y-p.y,target.position.z-p.z,rot.x*k,rot.y*k,rot.z*k];}
function solve(a,b){const n=b.length,m=a.map((row,i)=>[...row,b[i]]);for(let i=0;i<n;i++){let pivot=i;for(let k=i+1;k<n;k++)if(Math.abs(m[k][i])>Math.abs(m[pivot][i]))pivot=k;[m[i],m[pivot]]=[m[pivot],m[i]];if(Math.abs(m[i][i])<1e-12)return null;const d=m[i][i];for(let k=i;k<=n;k++)m[i][k]/=d;for(let j=0;j<n;j++)if(j!==i){const v=m[j][i];for(let k=i;k<=n;k++)m[j][k]-=v*m[i][k];}}return m.map(r=>r[n]);}
// Numerical, local offline pose solver. Does not implement Yaskawa configuration flags.
export function inverse(model,link,pose,seed={},options={}) {
  if(!model.links.includes(link)||pose.length!==6||pose.some(n=>!Number.isFinite(n)))throw new Error('Ungültiges IK-Ziel.');
  const chain=new Set();let node=link;while(node!==model.root){const j=model.joints.find(j=>j.child===node);if(!j)throw new Error('Link nicht verbunden');chain.add(j.name);node=j.parent;}
  // Drivers of mimic joints also affect this chain.
  for(const j of model.joints.filter(j=>chain.has(j.name))){let m=j;while(m.mimic){chain.add(m.mimic.joint);m=model.joints.find(x=>x.name===m.mimic.joint);}}
  const joints=model.joints.filter(j=>chain.has(j.name)&&j.type!=='fixed'&&!j.mimic),values={...seed};
  for(const j of joints)values[j.name]=j.type==='continuous'?(values[j.name]??0):Math.max(j.lower,Math.min(j.upper,values[j.name]??0));
  const target={position:new Vector3(...pose.slice(0,3)),quaternion:new Quaternion().setFromEuler(new Euler(...pose.slice(3),'ZYX'))};let residual;
  for(let iteration=0;iteration<180;iteration++){
    const current=forward(model,values).get(link),e=error(current,target);residual={position:Math.hypot(...e.slice(0,3)),rotation:Math.hypot(...e.slice(3))};
    if(residual.position<(options.positionTolerance??0.0001)&&residual.rotation<(options.rotationTolerance??0.001))return {converged:true,values,residual,iteration};
    const h=1e-5,jac=joints.map(j=>{const next={...values,[j.name]:values[j.name]+h},d=error(forward(model,next).get(link),target);return e.map((x,i)=>(x-d[i])/h);}),n=joints.length;
    const a=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>jac[i].reduce((sum,x,k)=>sum+x*jac[j][k],0)+(i===j?0.002:0))),b=jac.map(col=>col.reduce((sum,x,i)=>sum+x*e[i],0)),delta=solve(a,b);
    if(!delta)break;for(let i=0;i<n;i++){const j=joints[i],v=values[j.name]+Math.max(-0.15,Math.min(0.15,delta[i]));values[j.name]=j.type==='continuous'?v:Math.max(j.lower,Math.min(j.upper,v));}
  }return {converged:false,values,residual};
}
