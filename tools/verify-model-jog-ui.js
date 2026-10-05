// playwright-cli run-code --filename tools/verify-model-jog-ui.js
// Run against preview-studio.js --hc20. Synthetic data only.
async page => {
  await page.reload();
  await page.getByRole('button',{name:'Live & 3D',exact:true}).click();
  await page.locator('.model-jog:not([hidden]) [data-jog-axis]').first().waitFor();
  const result=await page.evaluate(async()=>{
    const assert=(value,message)=>{if(!value)throw Error(message);},wait=()=>new Promise(resolve=>setTimeout(resolve,200));
    const action=message=>acquireVsCodeApi().postMessage({...message,deviceId:state.activeId,root:state.root});
    const joint=()=>document.querySelector('.model-jog .jog-value input')?.value;
    const emit=()=>window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:structuredClone(demo)}}));
    const swatches=()=>[...document.querySelectorAll('.cube-legend .robot-color')].map(n=>n.style.background);
    assert(swatches().length===2&&swatches()[0]!==swatches()[1],'Both robot cube colors must be distinct');const colors=swatches();
    document.getElementById('connectAll').click();await wait();
    assert(document.querySelector('[data-jog-axis]').disabled,'Live following must disable manual axes');
    document.querySelector('[data-robot-manual="r1"]').click();await wait();
    assert(demo.liveDevices[0].robot.manual&&!demo.liveDevices[1].robot.manual,'Pause only the chosen robot');
    const panel=document.querySelector('.model-jog'),card=panel.closest('.robot-diagnostic-card');
    assert(card?.dataset.deviceId==='r1','Compact jog controls must belong to the selected robot card');
    assert(panel.getBoundingClientRect().height<220,'Jog controls must stay compact');
    assert([...document.querySelectorAll('.robot-diagnostic-card')].every(n=>n.getBoundingClientRect().bottom<document.querySelector('.project-scene').getBoundingClientRect().top),'Plant view must sit below every robot card');
    const previousMessages=previewMessages.length;
    document.querySelector('.model-jog [aria-label="joint_1_s plus"]').click();
    assert(joint()==='1.00','Joint step must change the local model');
    assert(previewMessages.length===previousMessages,'Joint step must not emit backend/robot commands');
    action({action:'select',id:'r2'});await wait();assert(tab==='robot','Robot selection must preserve Live view');for(let attempt=0;attempt<10&&!document.querySelector('[aria-label="Projektposition"]')?.textContent.includes('Parken');attempt++)await wait();assert([...document.querySelector('[aria-label="Projektposition"]').options].some(o=>o.textContent.includes('Parken')),'Robot 2 needs its own position names');assert(![...document.querySelector('[aria-label="Projektposition"]').options].some(o=>o.textContent.includes('Home')),'Robot 1 positions must not leak to Robot 2');
    assert(!document.querySelector('[data-device-id="r1"] .model-jog'),'Previous robot must not retain controls targeting another robot');
    action({action:'select',id:'r1'});await wait();assert(joint()==='1.00','Manual pose must survive selection');
    assert(JSON.stringify(swatches())===JSON.stringify(colors),'Colors must stay assigned to their robots');
    for(const target of ['files','positions','control']){
      document.querySelector('[data-tab="'+target+'"]').click();await wait();
      action({action:'select',id:'r2'});await wait();assert(tab===target,'Selection changed tab '+target);
      action({action:'select',id:'r1'});await wait();assert(tab===target,'Return changed tab '+target);
    }
    document.querySelector('[data-tab="robot"]').click();await wait();assert(joint()==='1.00','Manual pose must survive every tab');
    document.querySelector('[data-jog-mode="linear"]').click();
    const frame=document.querySelector('[aria-label="Modell-Koordinatenbezug"]');assert([...frame.options].some(o=>o.value==='user:1'),'Loaded User Frame must be offered');
    for(const value of ['base','tcp','user:1']){frame.value=value;frame.dispatchEvent(new Event('change'));assert(!document.querySelector('[data-jog-axis="X"]').disabled,'Loaded frame should be available: '+value);}
    const geometry=structuredClone(demoProjectScene.robots[0].geometry);geometry.tools=[];
    window.dispatchEvent(new MessageEvent('message',{data:{type:'robotGeometry',deviceId:'r1',root:state.root,geometry}}));
    assert(document.querySelector('[data-jog-axis="X"]').disabled,'Missing TCP must disable Linear');
    action({action:'robotCubesLoad'});await wait();document.querySelector('[data-jog-mode="joint"]').click();
    document.querySelector('[data-robot-follow="r1"]').click();await wait();
    assert(document.querySelector('.model-jog').parentNode.hidden,'Live following must collapse the jog section');
    demo.robot.live={quality:'good',at:new Date().toISOString(),joints:{joint_1_s:.2},tool:0,axisCount:6,pulses:[1,2,3,4,5,6],degrees:[10,20,30,40,50,60]};emit();const automatic=structuredClone(demoProjectScene.robots[0].geometry);automatic.settings.tool='auto';window.dispatchEvent(new MessageEvent('message',{data:{type:'robotGeometry',deviceId:'r1',root:state.root,geometry:automatic}}));
    assert(joint()==='11.46','Live following must resume from fresh data');
    document.querySelector('[data-robot-manual="r1"]').click();await wait();
    demo.robot.live={...demo.robot.live,at:new Date().toISOString(),joints:{joint_1_s:.4}};emit();
    assert(joint()==='11.46','Late live update must not move a manual model');
    document.getElementById('connect').click();await wait();assert(!document.querySelector('[data-jog-axis]').disabled,'Disconnected model must remain editable');
    return {tabsPreserved:4,cubeColors:colors,manualPoseRetained:true,localCommandsOnly:true,framesValidated:true,latePoseIgnored:true};
  });
  console.log(JSON.stringify(result));
  // Real pointer/keyboard events exercise capture, repetition and cancellation.
  const value=page.getByRole('textbox',{name:'joint_1_s Wert Grad',exact:true}),plus=page.getByRole('button',{name:'joint_1_s plus',exact:true});
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const number=async()=>Number(await value.inputValue());
  const point=await plus.boundingBox(),before=await number();
  await page.mouse.move(point.x+point.width/2,point.y+point.height/2);await page.mouse.down();await page.waitForTimeout(650);await page.mouse.up();
  const held=await number();assert(held>=before+3,'Holding plus must repeat beyond a single step');await page.waitForTimeout(250);assert(await number()===held,'Release must stop immediately without an extra click step');
  await plus.focus();await page.keyboard.down('Space');await page.waitForTimeout(550);await page.keyboard.up('Space');const keyboard=await number();assert(keyboard>=held+3,'Keyboard hold must repeat');await page.waitForTimeout(200);assert(await number()===keyboard,'Key release must stop');
  await value.fill('12,5');await value.press('Enter');assert(await number()===12.5,'Decimal comma input must set a joint target');
  await value.fill('999');await value.press('Enter');assert(await number()===12.5,'Rejected joint target must preserve pose');
  await value.fill('42');await value.press('Escape');assert(await number()===12.5,'Escape must discard a draft');
  await value.fill('15.25');await page.waitForTimeout(1100);assert(await value.inputValue()==='15.25','Live refresh must preserve an unfinished draft');await value.press('Tab');assert(await number()===15.25,'Leaving a field must apply the target');
  const current=await plus.boundingBox();await page.mouse.move(current.x+current.width/2,current.y+current.height/2);await page.mouse.down();await page.waitForTimeout(450);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));const blurred=await number();await page.waitForTimeout(250);assert(await number()===blurred,'Window focus loss must cancel repetition');await page.mouse.up();
  await page.evaluate(()=>{const assert=(ok,msg)=>{if(!ok)throw Error(msg);};const select=document.querySelector('[aria-label="Projektposition"]'),button=[...document.querySelectorAll('.model-jog button')].find(b=>b.textContent==='Position übernehmen'),count=previewMessages.length;assert([...select.options].some(o=>o.textContent.includes('Home')),'Named project position missing');select.value='var:P0';select.dispatchEvent(new Event('change'));const top=document.querySelector('.project-scene').getBoundingClientRect().top,height=document.querySelector('.model-jog').getBoundingClientRect().height;button.click();assert(document.querySelector('.project-scene').getBoundingClientRect().top===top&&document.querySelector('.model-jog').getBoundingClientRect().height===height,'Position feedback must not move the viewer or resize the robot tile');assert(document.querySelector('[aria-label="joint_1_s Wert Grad"]').value==='5.73','Project joint position must be applied');assert(previewMessages.length===count,'Project pose must not send robot commands');select.value='var:P1';select.dispatchEvent(new Event('change'));assert(button.disabled,'Unsupported project position must be disabled');});
  await page.evaluate(()=>{const assert=(ok,msg)=>{if(!ok)throw Error(msg);},select=document.querySelector('[aria-label="Projektposition"]'),tool=document.querySelector('[aria-label="Modell-Werkzeug"]'),frame=document.querySelector('[aria-label="Modell-Koordinatenbezug"]'),apply=[...document.querySelectorAll('.model-jog button')].find(b=>b.textContent==='Position übernehmen'),count=previewMessages.length;document.querySelector('[data-jog-mode="linear"]').click();tool.value='0';tool.dispatchEvent(new Event('change'));frame.value='tcp';frame.dispatchEvent(new Event('change'));
  for(const [key,expected]of [['var:P2','user:1'],['var:P3','base']]){select.value=key;select.dispatchEvent(new Event('change'));assert(!apply.disabled,'Saved coordinate target should be available');apply.click();assert(frame.value===expected&&tool.value==='1','Successful apply must select saved frame and tool');assert(document.querySelector('.model-jog [role="status"]').textContent.startsWith('Position übernommen'),'Position must solve successfully');}
  assert(previewMessages.length===count,'Frame adoption must stay local');frame.value='tcp';frame.dispatchEvent(new Event('change'));select.value='var:P1';select.dispatchEvent(new Event('change'));apply.click();assert(frame.value==='tcp'&&tool.value==='1','Rejected target must preserve controls');});
  await page.evaluate(async()=>{const assert=(ok,msg)=>{if(!ok)throw Error(msg);},wait=()=>new Promise(r=>setTimeout(r,200)),all=document.getElementById('connectAll');assert(all.textContent==='Alle trennen'&&all.dataset.action==='disconnectAll'&&!all.disabled,'Partial connections must offer disconnect all');demo.busy=true;window.dispatchEvent(new MessageEvent('message',{data:{type:'state',state:structuredClone(demo)}}));assert(!all.disabled,'Disconnect all must remain available during an operation');demo.busy=false;all.click();await wait();assert(demo.liveDevices.every(d=>!d.connection.connected),'Disconnect all must close every robot');assert(all.textContent==='Alle verbinden'&&all.dataset.action==='connectAll','Disconnected state must offer connect all');all.click();await wait();assert(demo.liveDevices.every(d=>d.connection.connected)&&all.textContent==='Alle trennen','Reconnect all must restore the toggle');});
  await page.screenshot({path:'output/playwright/model-jog-ui.png',fullPage:true});
}
