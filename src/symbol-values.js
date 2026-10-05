'use strict';
const { parseWatch } = require('./hses-monitor');
const { encode } = require('./hses-robot');
const { userInputGroupAddress, userOutputGroupAddress } = require('./user-input-groups');
function symbolAddress(key, userGroup) {
 if (/^IGU#\(\d+\)$/.test(key)) return userInputGroupAddress(key, userGroup);
 if (/^OGU#\(\d+\)$/.test(key)) return userOutputGroupAddress(key, userGroup);
 const position = /^(P|BP|EX)(\d{1,5})$/.exec(key);
 if (position && Number(position[2]) <= 65535) return { key: position[1]+Number(position[2]), kind: position[1], index: Number(position[2]), position: true };
 const group = /^(IG|OG)#\((\d+)\)$/.exec(key);
 if (group && Number(group[2]) >= 1 && Number(group[2]) <= 512) return { key, kind:'IO', index: Number(group[2])+(group[1]==='OG'?1000:0), readOnly: true };
 return parseWatch(key);
}
function symbolWrite(key, raw, profile) {
 const address = symbolAddress(key);
 if (address.bit !== undefined || address.readOnly) throw new Error(key+': über HSES nur lesbar.');
 if (typeof raw !== 'string' || (address.kind !== 'S' && !raw.trim())) throw new Error('Wert fehlt.');
 const value = address.position ? JSON.parse(raw) : address.kind === 'S' ? raw : Number(raw.trim().replace(',', '.'));
 const operation = 'write'+address.kind, args={index:address.index,value};
 return {key:address.key,operation,args,payload:encode(operation,args,profile).data.toString('hex')};
}
function symbolCapabilities(key, userGroup) {
 try {
  const address=symbolAddress(key, userGroup); encode('read'+address.kind,{index:address.index});
  const writable=address.bit===undefined&&!address.readOnly&&(address.kind!=='IO'||(address.index>=2701&&address.index<=2956))&&(address.kind!=='MREG'||address.index<=559);
  return {readable:true,writable,reason:writable?'': 'Über HSES nur lesbar'};
 } catch (error) { return {readable:false,writable:false,reason:/^[IO]GU#\(/.test(key) ? error.message : 'Dieser Signaltyp wird über HSES hier nicht unterstützt'}; }
}
async function readSymbol(robot,key,signal,userGroup,cache=new Map(),check=()=>{}) {
 const address=symbolAddress(key,userGroup);
 async function read(index) {
  check(false);
  if (signal?.aborted) throw new Error('Lesen abgebrochen.');
  const id=address.kind+':'+index;
  if (!cache.has(id)) cache.set(id,await robot.execute('read'+address.kind,{index},{signal}));
  check(true);
  if (signal?.aborted) throw new Error('Lesen abgebrochen.');
  return cache.get(id);
 }
 if (address.userGroup) {
  let raw=0;
  for (let byte=0;byte<address.count;byte++) {
   const value=await read(address.index+byte);
   if (!Number.isInteger(value)||value<0||value>255) throw new Error(key+(key.startsWith('OGU') ? ': ungültiges Ausgangsbyte.' : ': ungültiges Eingangsbyte.'));
   // Arithmetic preserves unsigned 32-bit values and a possible fifth source byte.
   raw+=value*2**(byte*8);
  }
  return Math.floor(raw/2**address.offset)%2**address.length;
 }
 const value=await read(address.index);
 return address.bit===undefined?value:!!(value&(1<<address.bit));
}
module.exports={symbolAddress,symbolWrite,symbolCapabilities,readSymbol};
