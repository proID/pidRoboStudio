// playwright-cli run-code --filename tools/verify-model-jog-ui.js
// Run against preview-studio.js --hc20. Synthetic data only.
async page => {
  await page.reload();
  await page.getByRole('button',{name:'Live & 3D',exact:true}).click();
  await page.locator('.model-jog:not([hidden]) [data-jog-axis]').first().waitFor();
  const result=await page.evaluate(async()=>{
    const assert=(value,message)=>{if(!value)throw Error(message);},wait=()=>new Promise(resolve=>setTimeout(resolve,200));
    const action=message=>acquireVsCodeApi().postMessage({...message,deviceId:state.activeId,root:state.root});
    const joint=()=>document.querySelector('.model-jog output')?.value;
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
    assert(joint()==='1.00°','Joint step must change the local model');
    assert(previewMessages.length===previousMessages,'Joint step must not emit backend/robot commands');
    action({action:'select',id:'r2'});await wait();assert(tab==='robot','Robot selection must preserve Live view');
    assert(!document.querySelector('[data-device-id="r1"] .model-jog'),'Previous robot must not retain controls targeting another robot');
    action({action:'select',id:'r1'});await wait();assert(joint()==='1.00°','Manual pose must survive selection');
    assert(JSON.stringify(swatches())===JSON.stringify(colors),'Colors must stay assigned to their robots');
    for(const target of ['files','positions','control']){
      document.querySelector('[data-tab="'+target+'"]').click();await wait();
      action({action:'select',id:'r2'});await wait();assert(tab===target,'Selection changed tab '+target);
      action({action:'select',id:'r1'});await wait();assert(tab===target,'Return changed tab '+target);
    }
    document.querySelector('[data-tab="robot"]').click();await wait();assert(joint()==='1.00°','Manual pose must survive every tab');
    document.querySelector('[data-jog-mode="linear"]').click();
    const frame=document.querySelector('[aria-label="Modell-Koordinatenbezug"]');assert([...frame.options].some(o=>o.value==='user:1'),'Loaded User Frame must be offered');
    for(const value of ['base','tcp','user:1']){frame.value=value;frame.dispatchEvent(new Event('change'));assert(!document.querySelector('[data-jog-axis="X"]').disabled,'Loaded frame should be available: '+value);}
    const geometry=structuredClone(demoProjectScene.robots[0].geometry);geometry.tools=[];
    window.dispatchEvent(new MessageEvent('message',{data:{type:'robotGeometry',deviceId:'r1',root:state.root,geometry}}));
    assert(document.querySelector('[data-jog-axis="X"]').disabled,'Missing TCP must disable Linear');
    action({action:'robotCubesLoad'});await wait();document.querySelector('[data-jog-mode="joint"]').click();
    document.querySelector('[data-robot-follow="r1"]').click();await wait();
    assert(document.querySelector('.model-jog').parentNode.hidden,'Live following must collapse the jog section');
    demo.robot.live={quality:'good',at:new Date().toISOString(),joints:{joint_1_s:.2},tool:0};emit();
    assert(joint()==='11.46°','Live following must resume from fresh data');
    document.querySelector('[data-robot-manual="r1"]').click();await wait();
    demo.robot.live={...demo.robot.live,at:new Date().toISOString(),joints:{joint_1_s:.4}};emit();
    assert(joint()==='11.46°','Late live update must not move a manual model');
    document.getElementById('connect').click();await wait();assert(!document.querySelector('[data-jog-axis]').disabled,'Disconnected model must remain editable');
    return {tabsPreserved:4,cubeColors:colors,manualPoseRetained:true,localCommandsOnly:true,framesValidated:true,latePoseIgnored:true};
  });
  console.log(JSON.stringify(result));
  await page.screenshot({path:'output/playwright/model-jog-ui.png',fullPage:true});
}
