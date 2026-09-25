// Run with playwright-cli run-code --filename tools/verify-live-ui.js
// against tools/preview-studio.js --hc20, with the 3D tab already open.
async page => {
  return await page.evaluate(async () => {
    const emit = patch => window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: { ...state, busy: false, ...patch } } }));
    const canvas = document.querySelector('.robot-viewport canvas');
    if (!canvas) throw new Error('Open the preview 3D tab first.');
    const oldJoints = [...document.querySelectorAll('.joint-list input[type=number]')].map(n => n.value);
    let canvasRemovals = 0;
    const observer = new MutationObserver(records => { for (const r of records) for (const n of r.removedNodes) if (n === canvas || n.contains?.(canvas)) canvasRemovals++; });
    observer.observe(document.getElementById('advanced'), { childList: true, subtree: true });
    for (let i = 0; i < 12; i++) {
      emit({ connection: { state: 'online', lastSeen: new Date().toISOString() }, robot: { ...state.robot, enabled: true, live: { quality: 'good', at: new Date().toISOString(), pulses: [100+i,200,300,400,500,600], axisCount: 6, axisNames: ['S','L','U','R','B','T'], intervalMs: 500, actualIntervalMs: 505, durationMs: 8, modelQuality: 'unmapped', reason: 'Pulszuordnung ist noch nicht bestätigt. Das 3D-Modell bleibt offline.' } } });
      await new Promise(r => setTimeout(r, 30));
    }
    const unchangedJoints = JSON.stringify(oldJoints) === JSON.stringify([...document.querySelectorAll('.joint-list input[type=number]')].map(n=>n.value));
    if (canvasRemovals || canvas !== document.querySelector('.robot-viewport canvas') || !unchangedJoints) throw new Error('3D scene replaced or uncalibrated joints changed.');
    if (!document.getElementById('advanced').textContent.includes('111')) throw new Error('Pulse table did not update.');
    const names = ['joint_1_s','joint_2_l','joint_3_u','joint_4_r','joint_5_b','joint_6_t'];
    const degrees = [142.4379,19.7583,-42.3005,-56.7928,73.2482,23.1292];
    for (let i=0; i<12; i++) {
      const at=new Date().toISOString();
      emit({robot:{...state.robot,enabled:true,live:{quality:'good',at,pulsesAt:at,pulses:[545425,75659,-117730,-151711,171944,54294],axisCount:6,axisNames:['S','L','U','R','B','T'],source:'ymconnect',degrees,modelQuality:'good',mappingSource:'controller-angles',joints:Object.fromEntries(names.map((n,j)=>[n,degrees[j]*Math.PI/180])),intervalMs:500,actualIntervalMs:504,durationMs:20}}});
      await new Promise(r=>setTimeout(r,30));
    }
    const jointInputs=[...document.querySelectorAll('.joint-list input[type=number]')];
    const directAnglesFollow=jointInputs.length===6&&jointInputs.every((n,i)=>n.disabled&&Math.abs(Number(n.value)-degrees[i]*Math.PI/180)<0.00001);
    if (!directAnglesFollow || !document.getElementById('advanced').textContent.includes('142.4379')) throw new Error('Live joint angles did not reach the table/model.');
    const poseBeforeFailure=jointInputs.map(n=>n.value);
    emit({robot:{...state.robot,live:{...state.robot.live,source:'hses',sourceError:'Test SDK timeout',degrees:undefined,joints:undefined,modelQuality:'unmapped',mappingSource:undefined,reason:'Keine Winkelzuordnung verfügbar.'}}});
    const frozenAfterFailure=jointInputs.every((n,i)=>n.value===poseBeforeFailure[i]);
    if (!frozenAfterFailure || !document.getElementById('advanced').textContent.includes('Test SDK timeout')) throw new Error('SDK failure did not preserve pose/show cause.');
    observer.disconnect();
    if (canvasRemovals || canvas!==document.querySelector('.robot-viewport canvas')) throw new Error('Canvas replaced during angle updates.');
    document.querySelector('[data-tab=diagnostics]').click();
    const watches = document.getElementById('watchAddresses'), metric = document.querySelector('.metric-grid strong');
    watches.focus(); watches.value = 'I7\nB9'; watches.setSelectionRange(2,2); watches.dispatchEvent(new Event('input'));
    for (let i=0;i<12;i++) {
      emit({ engineering: { ...state.engineering, enabled: true, sample: { quality:'good',at:new Date().toISOString(),finished:new Date().toISOString(),intervalMs:1000,actualIntervalMs:1010,durationMs:40,status:{teach:true,servo:false,running:false},job:{name:'MAIN',line:i},values:[{key:'I7',quality:'good',value:i,at:new Date().toISOString()}] } } });
      await new Promise(r=>setTimeout(r,30));
    }
    const focusRetained = document.activeElement === watches && watches.selectionStart===2 && watches.value==='I7\nB9';
    const diagnosticsRetained = document.getElementById('watchAddresses')===watches && document.querySelector('.metric-grid strong')===metric;
    if (!focusRetained || !diagnosticsRetained) throw new Error('Diagnostics rebuild/focus loss during live updates.');
    emit({engineering:{...state.engineering,sample:{quality:'unknown',values:[],errors:{connection:'Test timeout'}}}});
    if (!document.querySelector('.metric-grid').textContent.includes('Unbekannt') || !document.getElementById('advanced').textContent.includes('Test timeout')) throw new Error('Unknown values are hidden.');
    document.querySelector('[data-tab=robot]').click();
    emit({robot:{...state.robot,enabled:true,live:{...state.robot.live,at:'2000-01-01T00:00:00.000Z'}}});
    if (!document.getElementById('advanced').textContent.includes('Keine aktuellen Werte')) throw new Error('Stale pulses displayed as fresh.');
    return {canvasRemovals,unchangedJoints,directAnglesFollow,frozenAfterFailure,diagnosticsRetained,focusRetained,unknownAndStaleVisible:true};
  });
}
