async page=>{
 await page.reload();await page.getByRole('button',{name:'Live & 3D',exact:true}).click();await page.locator('.live-position').first().waitFor();
 const result=await page.evaluate(async()=>{
 const assert=(v,m)=>{if(!v)throw Error(m);},wait=()=>new Promise(r=>setTimeout(r,200)),emit=()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:structuredClone(demo)}}));
 document.getElementById('connectAll').click();await wait();
 for(const [i,item]of demo.liveDevices.entries()){item.robot.model={id:demoProjectScene.robots[i].model.id};item.robot.live={quality:'good',at:new Date().toISOString(),degrees:[i+1,2,3,4,5,6],axisNames:['S','L','U','R','B','T'],tool:0,joints:Object.fromEntries(demoProjectScene.robots[i].model.joints.filter(j=>!j.mimic&&j.type!=='fixed').map(j=>[j.name,0]))};}demo.robot=demo.liveDevices[0].robot;emit();await wait();
 const cards=[...document.querySelectorAll('.robot-diagnostic-card')],readouts=cards.map(c=>c.querySelector('.live-position'));
 assert(readouts.length===2&&readouts.every(Boolean),'Each robot needs a position display');assert(readouts[0].querySelector('dd').textContent==='1.00 °'&&readouts[1].querySelector('dd').textContent==='2.00 °','Robot positions must stay isolated');
 const viewer=document.querySelector('.robot-viewport'),fit=[...document.querySelectorAll('.project-scene button')].find(n=>n.textContent==='Einpassen'),load=[...document.querySelectorAll('.project-scene button')].find(n=>n.textContent==='Cubes aller Roboter laden');assert(fit.getBoundingClientRect().top>=viewer.getBoundingClientRect().bottom&&load.getBoundingClientRect().top>=viewer.getBoundingClientRect().bottom,'Actions must be below the viewer');
 const top=viewer.getBoundingClientRect().top,mode=readouts[0].querySelector('[aria-label="Live-Position Bezug"]');for(const value of ['world','user','joint']){mode.value=value;mode.dispatchEvent(new Event('change'));assert(viewer.getBoundingClientRect().top===top,'Mode switch moved the viewer');if(value!=='joint')assert([...readouts[0].querySelectorAll('dd')].every(n=>n.textContent!=='—'),'Cartesian position missing');}
 assert(readouts[1].querySelector('[aria-label="Live-Position Bezug"]').value==='joint','Mode selection leaked between robots');
 demo.liveDevices[0].robot.live.quality='unknown';emit();await wait();assert([...readouts[0].querySelectorAll('dd')].every(n=>n.textContent==='—'),'Unknown values must not appear current');
 demo.liveDevices[0].robot.live.quality='paused';demo.liveDevices[0].robot.live.at='2000-01-01';emit();await wait();assert(readouts[0].querySelector('.live-position-note').textContent.includes('Angehalten'),'Paused label missing');
 return {twoRobots:true,coordinates:true,stableLayout:true,actionsBelowViewer:true,unknownAndPaused:true};
 });await page.screenshot({path:'output/playwright/live-position-ui.png',fullPage:true});return result;
}