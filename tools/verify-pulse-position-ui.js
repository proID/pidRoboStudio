async page => {
 await page.reload();await page.getByRole('button',{name:'Live & 3D',exact:true}).click();
 await page.locator('.model-jog:not([hidden]) [data-jog-axis]').first().waitFor();
 return page.evaluate(async()=>{
 const wait=()=>new Promise(r=>setTimeout(r,250)),assert=(v,m)=>{if(!v)throw Error(m);};
 document.getElementById('connectAll').click();await wait();document.querySelector('[data-robot-manual="r1"]').click();await wait();
 const item={key:'var:P99',label:'Pulse-Test',type:'PULSE',conversionRequired:true,reason:'Bestätigte Pulszuordnung und Pulsdaten erforderlich.'};
 window.dispatchEvent(new MessageEvent('message',{data:{type:'robotPositions',deviceId:state.activeId,root:state.root,positions:[item]}}));await wait();
 const select=document.querySelector('[aria-label="Projektposition"]');select.value=item.key;select.dispatchEvent(new Event('change'));
 const panel=document.querySelector('.model-jog'),apply=[...panel.querySelectorAll('button')].find(n=>n.textContent==='Position übernehmen'),value=()=>panel.querySelector('.jog-value input').value;
 assert(!apply.disabled,'Connected pulse position must be enabled');const prior=value(),top=document.querySelector('.project-scene').getBoundingClientRect().top;
 apply.click();assert(apply.disabled,'Conversion must disable duplicate apply');await wait();
 assert(value()==='11.46','Converted target must update the local joint');assert(document.querySelector('.project-scene').getBoundingClientRect().top===top,'Feedback must not move the viewer');
 assert(previewMessages.some(m=>m.action==='robotPositionConvert'&&m.key===item.key),'Conversion request missing');
 document.getElementById('connectAll').click();await wait();assert(apply.disabled,'Offline uncalibrated pulse position must remain disabled');
 return {converted:true,offlineBlocked:true,viewerStable:true};
 });
}