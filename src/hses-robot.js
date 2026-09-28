'use strict';
// Typed command surface for HW1484452, chapter 3.3.3. No arbitrary packet API.
const dgram = require('node:dgram');
const net = require('node:net');
const { controllerError } = require('./hses-errors');
const { TextDecoder } = require('node:util');
const string = (b, trim = true) => { const text = new TextDecoder('shift_jis').decode(b).replace(/\0.*$/s, ''); return trim ? text.trimEnd() : text; };
function int(v, min, max, name) { if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${name}: Ganzzahl ${min} … ${max} erforderlich.`); return v; }
function choice(v, values, name) { if (!values.includes(v)) throw new Error(`${name}: ${values.join(', ')} erforderlich.`); return v; }
function vector(v, n, name) { if (!Array.isArray(v) || v.length !== n) throw new Error(`${name}: ${n} Werte erforderlich.`); return v.map(x => int(x, -2147483648, 2147483647, name)); }
function words(values) { const b = Buffer.alloc(values.length * 4); values.forEach((v, i) => b.writeInt32LE(v, i * 4)); return b; }
function ascii(value, size, max = size) { if (typeof value !== 'string' || !/^[\x20-\x7e]*$/.test(value) || value.length > max) throw new Error(`Text: maximal ${max} ASCII-Zeichen; keine stille Zeichenkonvertierung.`); const b = Buffer.alloc(size); b.write(value, 'ascii'); return b; }
const IO = [[1,512],[1001,1512],[2001,2128],[2701,2956],[3001,3128],[3701,3956],[4001,4256],[5001,5512],[6001,6064],[7001,7999],[8001,8512],[8701,8720]];
const VARIABLES = {
  IO: [0x78,0x300,1,474], MREG: [0x79,0x301,2,237], B: [0x7a,0x302,1,474], I: [0x7b,0x303,2,237], D: [0x7c,0x304,4,118], R: [0x7d,0x305,4,118], S: [0x7e,0x306,16,29], P: [0x7f,0x307,52,9], BP: [0x80,0x308,36,13], EX: [0x81,0x309,36,13], S32: [0x8c,0x30c,32,14]
};
const posExample = { type: 0, figure: 0, tool: 0, user: 0, extended: 0, axes: [0,0,0,0,0,0,0,0] };
const CATALOG = [
  ['status','Status',0x72,{instance:1}], ['job','Aktiver Job / Task',0x73,{instance:1}],
  ['alarm','Aktueller Alarm',0x70,{instance:1}], ['alarmHistory','Alarmhistorie',0x71,{instance:1}],
  ['alarmExtended','Alarm mit Subcode-Text',0x30a,{instance:1}], ['alarmHistoryExtended','Alarmhistorie mit Subcode-Text',0x30b,{instance:1}],
  ['axes','Achsnamen',0x74,{instance:1}], ['position','Istposition (1 = Pulse, 101 = Basis)',0x75,{instance:1}],
  ['positionError','Positionsfehler',0x76,{instance:1}], ['torque','Drehmomente',0x77,{instance:1}],
  ['managementTime','Betriebszeiten',0x88,{instance:1}], ['system','System / Robotermodell',0x89,{instance:11}],
  ['encoderTemperature','Encoder-Temperatur (ab YBS3.10)',0x411,{instance:1}], ['converterTemperature','Konverter-Temperatur (ab YBS4.10)',0x413,{instance:1}],
  ...Object.entries(VARIABLES).flatMap(([kind,[single,plural]]) => [
    [`read${kind}`,`${kind} lesen`,single,{index:kind === 'IO' ? 2701 : 0}],
    [`write${kind}`,`${kind} schreiben`,single,{index:kind === 'IO' ? 2701 : 0,value:kind === 'P' ? posExample : ['BP','EX'].includes(kind) ? {type:0,axes:posExample.axes} : kind.startsWith('S') ? '' : 0},true],
    [`readMany${kind}`,`${kind} Block lesen`,plural,{index:kind === 'IO' ? 2701 : 0,count:2}],
    [`writeMany${kind}`,`${kind} Block schreiben`,plural,{index:kind === 'IO' ? 2701 : 0,values:Array(2).fill(kind === 'P' ? posExample : ['BP','EX'].includes(kind) ? {type:0,axes:posExample.axes} : kind.startsWith('S') ? '' : 0)},true]
  ]),
  ['resetAlarm','Alarm zurücksetzen',0x82,{},true], ['cancelError','Fehler quittieren',0x82,{},true],
  ['hold','HOLD',0x83,{on:true},true], ['servo','Servo',0x83,{on:false},true], ['hlock','Pendant / I/O-Bedienung verriegeln (HLOCK)',0x83,{on:false},true],
  ['cycle','Schritt / Einzelzyklus / Dauerbetrieb',0x84,{mode:1},true], ['message','Meldung am Pendant',0x85,{text:'pidRoboStudio'},true],
  ['start','Ausgewählten Job starten',0x86,{},true], ['selectJob','Job / Masterjob auswählen',0x87,{instance:1,name:'MAIN',line:0},true],
  ['moveCartesian','Bewegen: kartesisch',0x8a,{motion:1,robot:1,station:0,speedType:0,speed:100,coordinate:16,pose:[0,0,0,0,0,0],figure:0,extended:0,tool:0,user:1,base:[0,0,0],stationAxes:[0,0,0,0,0,0]},true],
  ['movePulse','Bewegen: Pulse',0x8b,{motion:1,robot:1,station:0,speedType:0,speed:100,axes:[0,0,0,0,0,0,0,0],tool:0,base:[0,0,0],stationAxes:[0,0,0,0,0,0]},true]
].map(([id,label,command,example,write=false]) => ({id,label,command,example,write}));
function scalar(kind, v) {
  if (kind.startsWith('S')) return ascii(v, VARIABLES[kind][2]);
  if (['P','BP','EX'].includes(kind)) {
    if (!v || typeof v !== 'object') throw new Error('Positionsobjekt erforderlich.');
    const type = choice(v.type, kind === 'P' ? [0,16,17,18,19] : kind === 'BP' ? [0,16] : [0], 'Datentyp');
    return words([type,...(kind === 'P' ? [int(v.figure,0,255,'Figure'),int(v.tool,0,63,'Tool'),int(v.user,0,63,'User'),int(v.extended,0,255,'Extended')] : []),...vector(v.axes,8,'Achsen')]);
  }
  const b = Buffer.alloc(VARIABLES[kind][2]);
  if (kind === 'R') { if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 3.402823466e38) throw new Error('Endlicher Float32 erforderlich.'); b.writeFloatLE(v); }
  else if (kind === 'D') b.writeInt32LE(int(v,-2147483648,2147483647,kind));
  else if (kind === 'I') b.writeInt16LE(int(v,-32768,32767,kind));
  else if (kind === 'MREG') b.writeUInt16LE(int(v,0,65535,kind));
  else b[0] = int(v,0,255,kind);
  return b;
}
function decodeScalar(kind, b) {
  if (kind.startsWith('S')) return string(b, false);
  if (['P','BP','EX'].includes(kind)) { const a=Array.from({length:b.length/4},(_,i)=>b.readInt32LE(i*4)); return kind === 'P' ? {type:a[0],figure:a[1],tool:a[2],user:a[3],extended:a[4],axes:a.slice(5)} : {type:a[0],axes:a.slice(1)}; }
  const v = kind === 'R' ? b.readFloatLE() : kind === 'D' ? b.readInt32LE() : kind === 'I' ? b.readInt16LE() : kind === 'MREG' ? b.readUInt16LE() : b[0];
  if (!Number.isFinite(v)) throw new Error('Controller liefert nicht endlichen Wert.'); return v;
}
function encode(operation, args = {}, profile = 'yrc1000micro') {
  const item = CATALOG.find(x => x.id === operation); if (!item) throw new Error('Unbekannter HSES-Befehl.');
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Parameterobjekt erforderlich.');
  for (const k of Object.keys(args)) if (!(k in item.example)) throw new Error(`Unbekannter Parameter: ${k}`);
  let instance = args.instance ?? 1, attribute = 0, service = 1, data = Buffer.alloc(0), size, decode;
  const variable = /^(read|write)(Many)?(IO|MREG|B|I|D|R|S32|S|P|BP|EX)$/.exec(operation);
  if (variable) {
    const [,action,many,kind] = variable, spec = VARIABLES[kind]; const write = action === 'write';
    instance = int(args.index,0,65535,'Index');
    if (many && write && !Array.isArray(args.values)) throw new Error('Werteliste erforderlich.');
    const count = many ? int(write ? args.values.length : args.count,1,spec[3],'Anzahl') : 1;
    if (many && spec[2] === 1 && count % 2) throw new Error('Byte-/I/O-Blöcke benötigen eine gerade Anzahl.');
    if (instance + count > 65536) throw new Error('Adressbereich überschritten.');
    if (kind === 'IO' && !(write ? [[2701,2956]] : IO).some(([a,b])=>instance>=a && instance+count-1<=b)) throw new Error('I/O-Bereich ungültig; nur Netzwerk-Eingänge 2701 … 2956 sind schreibbar.');
    if (kind === 'MREG' && instance+count-1 > (write ? 559 : 999)) throw new Error('Registerbereich: Lesen 0 … 999, Schreiben 0 … 559.');
    attribute = many || ['P','BP','EX'].includes(kind) ? 0 : 1;
    service = many ? (write ? 0x34 : 0x33) : attribute ? (write ? 0x10 : 0x0e) : (write ? 2 : 1);
    data = Buffer.concat([...(many ? [words([count])] : []),...(write ? (many ? args.values : [args.value]).map(v=>scalar(kind,v)) : [])]);
    size = write ? 0 : spec[2]*count+(many ? 4 : 0);
    decode = b => { if (write) return {acknowledged:true}; if (many && b.readUInt32LE() !== count) throw new Error('Abweichende Blockanzahl.'); const values=Array.from({length:count},(_,i)=>decodeScalar(kind,b.subarray((many?4:0)+i*spec[2],(many?4:0)+(i+1)*spec[2]))); return many ? values : values[0]; };
  } else if (item.write) {
    attribute=1; service=0x10; size=0; decode=()=>({acknowledged:true,completion:'Annahme bestätigt; Ausführung separat prüfen.'});
    if (['resetAlarm','cancelError','start'].includes(operation)) { instance=operation==='cancelError'?2:1; data=words([1]); }
    else if (['hold','servo','hlock'].includes(operation)) { if (typeof args.on !== 'boolean') throw new Error('on muss true/false sein.'); instance={hold:1,servo:2,hlock:3}[operation]; data=words([args.on?1:2]); }
    else if (operation==='cycle') { instance=2; data=words([choice(args.mode,[1,2,3],'Betriebsart')]); }
    else if (operation==='message') data=ascii(args.text,32,30);
    else if (operation==='selectJob') { instance=choice(instance,[1,...Array.from({length:profile==='yrc1000micro'?6:16},(_,i)=>10+i)],'Task'); service=2; attribute=0; if (!/^[A-Za-z0-9_$-][A-Za-z0-9_$ -]{0,31}$/.test(args.name)) throw new Error('Gültiger ASCII-Jobname ohne .JBI erforderlich.'); data=Buffer.concat([ascii(args.name,32),words([int(args.line,0,9999,'Zeile')])]); }
    else if (operation.startsWith('move')) {
      const cart=operation==='moveCartesian'; service=2; instance=choice(args.motion,cart?[1,2,3]:[1,2],'Bewegungsart');
      const robot=int(args.robot,0,profile==='yrc1000micro'?2:8,'Robotergruppe'), station=int(args.station,0,profile==='yrc1000micro'?3:24,'Stationsgruppe');
      if (!!robot === !!station) throw new Error('Genau eine Roboter- oder Stationsgruppe wählen.');
      const speedType=choice(args.speedType,instance===1?[0]:[1,2],'Geschwindigkeitstyp');
      const head=[robot,station,speedType,int(args.speed,1,speedType===0?10000:2147483647,'Geschwindigkeit (0,01 % / 0,1 mm/s / 0,1 °/s)')];
      const tail=[int(args.tool,0,63,'Tool')];
      if(cart) { head.push(choice(args.coordinate,[16,17,18,19],'Koordinatensystem'),...vector(args.pose,6,'Pose (µm / 0,0001°)'),0,0,int(args.figure,0,255,'Figure'),int(args.extended,0,255,'Extended')); tail.push(int(args.user,1,63,'User')); }
      else head.push(...vector(args.axes,8,'Pulse'));
      data=words([...head,...tail,...vector(args.base,3,cart?'Basis (µm)':'Basis (Pulse)'),...vector(args.stationAxes,6,'Stationspulse')]);
    }
  } else {
    int(instance,1,65535,'Instanz');
    const group = (cart=false,baseCartesian=false) => { const r=profile==='yrc1000micro'?2:8,s=profile==='yrc1000micro'?3:24; if (![[1,r],[11,10+r],[21,20+s],...(cart?[[101,100+r]]:[]),...(baseCartesian?[[111,110+r]]:[])].some(([a,b])=>instance>=a&&instance<=b)) throw new Error('Ungültige Kontrollgruppe.'); };
    if (operation==='status') { choice(instance,[1],'Instanz'); size=8; decode=b=>({word1:b.readUInt32LE(),word2:b.readUInt32LE(4)}); }
    else if (operation==='job') { int(instance,1,16,'Task'); size=44; decode=b=>({name:string(b.subarray(0,32)),line:b.readUInt32LE(32),step:b.readUInt32LE(36),overrideRaw:b.readUInt32LE(40)}); }
    else if (operation.startsWith('alarm')) { if(operation.includes('History')) { if(![0,1000,2000,3000,4000].some(n=>instance>n&&instance<=n+100)) throw new Error('Ungültiger Alarmhistorienindex.'); } else int(instance,1,4,'Alarm'); size=operation.endsWith('Extended')?268:60; decode=b=>({code:b.readUInt32LE(),data:b.readUInt32LE(4),type:b.readUInt32LE(8),time:string(b.subarray(12,28)),message:string(b.subarray(28,60)),...(size>60?{additional:string(b.subarray(60,76)),subcode:string(b.subarray(76,172)),reverseDisplay:string(b.subarray(172,268))}:{})}); }
    else if(operation==='axes') { group(true,true); size=32; decode=b=>Array.from({length:8},(_,i)=>string(b.subarray(i*4,i*4+4))); }
    else if(operation==='position') { group(true); size=52; decode=b=>{const p=decodeScalar('P',b);if(![0,16].includes(p.type)||(p.type===16&&p.axes.length<6))throw new Error('Unvollständige oder unbekannte Istposition.');const axisCount=p.axes.length;while(p.axes.length<8)p.axes.push(0);return {...p,axisCount};}; }
    else if(['positionError','torque','encoderTemperature','converterTemperature'].includes(operation)) { if(operation==='converterTemperature') int(instance,1,2,'Servoboard'); else group(); size=operation==='converterTemperature'?24:32; if(operation.endsWith('Temperature')) { attribute=1;service=0x0e; } decode=b=>({raw:Array.from({length:b.length/4},(_,i)=>b.readInt32LE(i*4)),unit:operation==='torque'?'controller torque raw value':operation==='positionError'?'pulse':'controller temperature units'}); }
    else if(operation==='managementTime') { const r=profile==='yrc1000micro'?2:8,s=profile==='yrc1000micro'?3:24; const valid=[1,10,110,210,...[10,110,210].flatMap(n=>Array.from({length:r},(_,i)=>n+i+1)),...[20,120,220].flatMap(n=>Array.from({length:s},(_,i)=>n+i+1)),301,302];choice(instance,valid,'Zeittyp');size=28;decode=b=>({since:string(b.subarray(0,16)),elapsed:string(b.subarray(16))}); }
    else if(operation==='system') { const r=profile==='yrc1000micro'?2:8,s=profile==='yrc1000micro'?3:24;choice(instance,[...Array.from({length:r},(_,i)=>11+i),...Array.from({length:s},(_,i)=>21+i),101,102],'Systemgruppe');size=48;decode=b=>({software:string(b.subarray(0,24)),model:string(b.subarray(24,40)),parameters:string(b.subarray(40))}); }
  }
  if (!decode || !Number.isInteger(size) || data.length>479) throw new Error('Nicht unterstütztes Befehlsformat.');
  // Some controllers omit nonexistent axes in group readings (verified YRC1000micro).
  const sizes=operation==='position'?Array.from({length:8},(_,i)=>24+i*4):['torque','positionError'].includes(operation)?Array.from({length:8},(_,i)=>4+i*4):[size];
  return {operation,command:item.command,instance,attribute,service,data,size,sizes,decode,write:item.write};
}
function packet(request,id) { const b=Buffer.alloc(32+request.data.length); b.write('YERC');b.writeUInt16LE(32,4);b.writeUInt16LE(request.data.length,6);b[8]=3;b[9]=1;b[11]=id;b.write('99999999',16);b.writeUInt16LE(request.command,24);b.writeUInt16LE(request.instance,26);b[28]=request.attribute;b[29]=request.service;request.data.copy(b,32);return b; }
class HsesRobot {
  constructor({host,monitorPort=10040,profile='yrc1000micro',readOnly=true,timeoutMs=2000}) { if(!net.isIPv4(host)) throw new Error('IPv4-Adresse erforderlich.');int(monitorPort,1,65535,'Port');int(timeoutMs,20,60000,'Timeout');choice(profile,['yrc1000','yrc1000micro'],'Profil');Object.assign(this,{host,port:monitorPort,profile,readOnly,timeoutMs});this.id=0;this.busy=false; }
  async execute(operation,args={}, {signal,allowWrite=false}={}) {
    const request=encode(operation,args,this.profile);
    if(request.write && (this.readOnly!==false || allowWrite!==true)) throw new Error('Schreibzugriff gesperrt.');
    if(this.busy || signal?.aborted) throw new Error('HSES beschäftigt oder abgebrochen.');this.busy=true;
    const outgoing=packet(request,this.id++ &255), socket=dgram.createSocket('udp4');let timer,abort,sent=false;
    try { return await new Promise((resolve,reject)=>{
      const fail=e=>{ if(request.write && sent && !e.controller) e.uncertain=true;reject(e); };
      abort=()=>fail(new Error('HSES abgebrochen.'));signal?.addEventListener('abort',abort,{once:true});socket.on('error',fail);
      socket.on('message',(b,r)=>{
        if(r.address!==this.host||r.port!==this.port||b.length<32||b.toString('ascii',0,4)!=='YERC'||b[11]!==outgoing[11]||b[9]!==1||b[10]!==1||b[24] !== (request.service|0x80))return;
        try { if(b.readUInt16LE(4)!==32||b[8]!==3||b.readUInt16LE(6)!==b.length-32||![0,0x80000000].includes(b.readUInt32LE(12))||b[26]>2)throw new Error('Ungültiger HSES-Antwortheader.');
          if(b[25])throw controllerError(b);
          if(!request.sizes.includes(b.length-32))throw new Error(`HSES-Antwortlänge ${b.length-32}, erwartet ${request.sizes.join('/')}.`);
          resolve(request.decode(b.subarray(32)));
        } catch(e){fail(e);}
      });
      // Exactly one datagram: lost write acknowledgements must never cause a replay.
      sent=true;socket.send(outgoing,this.port,this.host,e=>{if(e)fail(e);});timer=setTimeout(()=>fail(new Error('HSES-Timeout; keine automatische Wiederholung.')),this.timeoutMs);
    }); } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);socket.close();this.busy=false;}
  }
}
module.exports={HsesRobot,CATALOG,encode,packet,VARIABLES};
