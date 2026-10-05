'use strict';
const fs=require('node:fs/promises');
const {localFiles}=require('./studio-project');
const {decodeVarname}=require('./varname-import');
const {parseJob}=require('./studio-analysis');
const {readSymbolCatalog}=require('./studio-symbols');
const {pulseJoints}=require('./robot-model');

// VAR.DAT stores P addresses by record order, including invalid records.
// Preserve controller coordinates in mm/degrees; never treat tool-relative
// records as absolute targets or infer a pulse calibration.
// Storage-file frame codes differ from HSES: 16 = base, 19 = user.
// https://knowledge.motoman.com/hc/en-us/articles/4408441927319-Information-in-UFRAME-CND
function parseVariables(text){
  const result=[];let section='',index=0;
  for(const raw of text.split(/\r\n|\n|\r/)){
    const line=raw.trim();if(line.startsWith('///')){section=line;continue;}
    if(section!=='///P'||!line)continue;
    const id='P'+index++,match=/^"(RECTAN|PULSE)"(.*)$/.exec(line);
    const fields=match?.[2].split(',').map(v=>v.trim()),numbers=fields?.map(v=>v===''?NaN:Number(v));
    const item={id,key:'var:'+id,label:id,type:match?.[1],values:numbers?.slice(6,14),tool:numbers?.[1],frame:numbers?.[5]===16?'base':numbers?.[5]===19?'user:'+numbers[2]:undefined,group:1};
    if(!match||fields.length!==14||numbers.some((n,i)=>i!==3&&!Number.isFinite(n))||!/^[01]+$/.test(fields[3]))item.reason='Ungültiger VAR.DAT-Positionsdatensatz.';
    else if(numbers[0]!==0)item.reason='Robotergruppe dieses VAR.DAT-Datensatzes nicht unterstützt.';
    result.push(item);
  }
  return result;
}
function prepare(item,model){
  if(item.reason)return item;
  if(item.group!==(model?.mapping?.group||1))item.reason='Position gehört zu einer anderen Robotergruppe.';
  else if(item.type==='PULSE'){
    try{if(!model)throw new Error('Robotermodell nicht geladen.');const axes=item.values.slice();while(axes.length<8)axes.push(0);item.joints=pulseJoints(model,{type:0,axes,axisCount:item.values.length});item.modelId=model.id;}
    catch(error){item.reason=error.message;if(model&&!model.mapping.confirmed)item.conversionRequired=true;}
  }else if(item.type!=='RECTAN'||!item.frame)item.reason='Koordinatenbezug nicht unterstützt (Basis oder User Frame erforderlich).';
  else if(item.values.slice(6).some(n=>n!==0))item.reason='Position mit externen Achsen nicht unterstützt.';
  else if(!Number.isInteger(item.tool)||item.tool<0)item.reason='Werkzeugnummer fehlt.';
  return item;
}
async function readRobotPositions(folder,model){
  const files=await localFiles(folder),catalog=await readSymbolCatalog(folder),names=new Map(catalog.rows.filter(r=>r.type==='P'&&r.name).map(r=>[r.key,r.name])),items=[];
  if(files.has('VAR.DAT'))for(const item of parseVariables(decodeVarname(await fs.readFile(files.get('VAR.DAT'))).text)){
    item.label=(names.has(item.id)?names.get(item.id)+' · ':'')+item.id+' · VAR.DAT';items.push(prepare(item,model));
  }
  for(const [file,filename]of files)if(file.endsWith('.JBI')){
    const job=parseJob(decodeVarname(await fs.readFile(filename)).text,file),groups=job.frames.filter(f=>/^\/\/\/GROUP\d\b/.test(f.text));
    const group=groups.length===1?/^\/\/\/GROUP1 RB([1-8])$/.exec(groups[0].text)?.[1]:undefined;
    for(const position of job.positions){
      const item={...position,key:'job:'+file+':'+position.id,label:job.name+' · '+position.spelling,group:Number(group),frame:position.frame==='BASE'?'base':/^UF#\(\d+\)$/.test(position.frame)?'user:'+position.user:undefined};
      if(!group||!/^[CP]\d+$/.test(position.id))item.reason='Job mit ungeklärter Robotergruppe oder externen Achsen.';
      items.push(prepare(item,model));
    }
  }
  return items;
}
module.exports={parseVariables,readRobotPositions};
