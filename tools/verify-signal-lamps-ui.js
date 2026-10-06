async page=>{
 await page.reload();await page.getByRole('button',{name:'Live & 3D',exact:true}).click();await page.locator('.robot-signal-lamps').first().waitFor();
 return page.evaluate(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m);},wait=()=>new Promise(r=>setTimeout(r,200)),emit=()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:structuredClone(demo)}}));
 document.getElementById('connectAll').click();await wait();const at=new Date().toISOString();
 for(const [i,item]of demo.liveDevices.entries()){item.engineering.signalLampDefinitions=demo.engineering.signalLampDefinitions;item.engineering.sample={quality:'good',at,finished:at,status:{teach:true,servo:true},signalLamps:item.engineering.signalLampDefinitions.map(d=>({address:d.address,quality:'good',value:i===0,at}))};}demo.engineering=demo.liveDevices[0].engineering;emit();await wait();
 const cards=[...document.querySelectorAll('.robot-diagnostic-card')];assert(cards.length===2,'Two robots missing');assert(cards.every(c=>c.querySelectorAll('.signal-lamp').length===14),'14 lamps per robot required');assert(cards[0].querySelectorAll('.signal-lamp.on').length===14&&cards[1].querySelectorAll('.signal-lamp.off').length===14,'Robot lamp states mixed');assert(cards[0].getBoundingClientRect().height<380,'Signal lamps must stay compact');
 const lamp=cards[0].querySelector('[data-signal="#20070"]');assert(lamp.title.includes('#20070')&&lamp.querySelector('[role="img"]').getAttribute('aria-label').includes('EIN'),'Address and accessible status missing');
 demo.liveDevices[0].engineering.sample.signalLamps[0]={address:'#20070',quality:'unknown',at};emit();await wait();assert(lamp.querySelector('.unknown')&&cards[0].querySelectorAll('.on').length===13,'Partial read must not turn into OFF');
 demo.liveDevices[0].engineering.sample.signalLamps.forEach(v=>v.at='2000-01-01');emit();await wait();assert(cards[0].querySelectorAll('.signal-lamp.unknown').length===14,'Expired lamps must become unknown');
 demo.liveDevices[1].connection={connected:false,state:'offline'};demo.activeId='r2';demo.connection=demo.liveDevices[1].connection;demo.engineering=demo.liveDevices[1].engineering;emit();await wait();assert(document.querySelector('[data-device-id="r2"]').querySelectorAll('.signal-lamp.unknown').length===14,'Offline robot must not show green');
 return {lampsPerRobot:14,isolated:true,unknownAndStale:true,offline:true};
 });
}