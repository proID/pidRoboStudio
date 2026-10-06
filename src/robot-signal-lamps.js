'use strict';
// Received PLC commands from the supplied CIO table, not the gated system signals.
const SIGNAL_LAMPS = [
 [20070,'External Start'],[20071,'External Servo on'],[20072,'Call Master Job'],[20073,'Alarm Reset'],[20074,'Reduced Speed'],[20075,'Buzzer'],[20076,'Watchdog'],
 [20080,'Machine Lock'],[20082,'External Hold'],[20083,'Invalid Collision Detect'],[20084,'Continuous Cycle select'],[20085,'1 Cycle select'],[20086,'Edit Lock'],[20087,'Auto Backup']
].map(([address,label])=>({address:'#'+address,label,index:Math.floor(address/10),bit:address%10}));
async function readSignalLamps(monitor,signal){
 const bytes=new Map();for(const index of new Set(SIGNAL_LAMPS.map(s=>s.index))){
  signal?.throwIfAborted();try{const value=await monitor.watch({kind:'IO',index},signal);if(!Number.isInteger(value)||value<0||value>255)throw Error('Ungültiges I/O-Byte');bytes.set(index,{value,at:new Date().toISOString()});}
  catch(error){if(signal?.aborted)throw error;bytes.set(index,{error:error.message,at:new Date().toISOString()});}
 }
 return SIGNAL_LAMPS.map(s=>{const byte=bytes.get(s.index);return {address:s.address,quality:byte.error?'unknown':'good',value:byte.error?undefined:!!(byte.value&(1<<s.bit)),at:byte.at,error:byte.error};});
}
module.exports={SIGNAL_LAMPS,readSignalLamps};
