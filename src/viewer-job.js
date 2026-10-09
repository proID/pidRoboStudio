'use strict';
const fs=require('node:fs/promises');
const {localFiles}=require('./studio-project');
const {decodeVarname}=require('./varname-import');
const {parseJob}=require('./studio-analysis');
async function readViewerJob(folder,name,previous){
  if(!name)return undefined;
  try{
    const filename=String(name).toUpperCase()+'.JBI';
    const files=await localFiles(folder,['JBI']),file=files.get(filename);
    if(!file)return {name,error:'Job ist im lokalen Roboterprojekt nicht vorhanden.'};
    const stat=await fs.stat(file),key=JSON.stringify([file,stat.mtimeMs,stat.ctimeMs,stat.size]);
    if(previous?.key===key&&previous.name===name)return previous;
    const text=decodeVarname(await fs.readFile(file)).text,job=parseJob(text,filename);
    if(job.name.toUpperCase()!==String(name).toUpperCase())return {name,error:'Jobname im Dateikopf stimmt nicht mit dem aktiven Job überein.'};
    return {name,filename,key,text,instructions:job.instructions.map(({line,controllerLine})=>({line,controllerLine}))};
  }catch(error){return {name,error:'Jobtext nicht verfügbar: '+error.message};}
}
module.exports={readViewerJob};
