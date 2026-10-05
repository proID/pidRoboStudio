// Run with playwright-cli run-code --filename tools/verify-live-3d-ui.js
// against tools/preview-studio.js --hc20, with Live & 3D open.
async page => {
  const result = await page.evaluate(async () => {
    const assert = (condition, message) => { if (!condition) throw new Error(message); };
    const emit = patch => window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: { ...state, ...patch } } }));
    const primary = document.getElementById('connect');
    emit({ connection: { state: 'online', connected: true } });
    assert(primary.textContent === 'Trennen' && primary.dataset.action === 'disconnect', 'Connected button must disconnect');
    primary.click(); await new Promise(resolve => setTimeout(resolve, 30));
    assert(window.previewMessages.at(-1).action === 'disconnect' && primary.textContent === 'Verbinden', 'Disconnect must restore Connect');
    primary.click(); await new Promise(resolve => setTimeout(resolve, 30));
    assert(window.previewMessages.at(-1).action === 'connect' && primary.textContent === 'Trennen', 'Connect must restore Disconnect');
    const all = document.getElementById('connectAll');
    assert(!all.disabled, 'Connect all must be available while another robot is offline');
    all.click(); await new Promise(resolve => setTimeout(resolve, 30));
    assert(window.previewMessages.at(-1).action === 'connectAll' && state.liveDevices.every(d=>d.connection.state==='online'), 'Connect all must connect every project robot');
    assert(all.disabled, 'Connect all must be disabled when every robot is online');
    emit({busy:true,liveDevices:state.liveDevices.map(d=>({...d,connection:{state:'offline',connected:false}}))});
    assert(all.disabled, 'Connect all must be disabled during another action');
    emit({busy:false});
    assert(!all.disabled, 'Connect all must become available again for disconnected robots');
    const sample = (name, running) => ({ quality: 'good', at: new Date().toISOString(), finished: new Date().toISOString(), status: { play: true, running, servo: running, alarm: false }, job: { name, line: running ? 42 : 12 }, values: [] });
    const devices = state.devices.map((d,i) => ({ id:d.id, connection: { state:'online', connected:true }, engineering: { enabled:true, sample:sample(i ? 'PALLETIZE' : 'M_DROP_BIN', !!i) }, robot:{ enabled:true, live:{quality:'unknown'} } }));
    emit({ connection:devices[0].connection, engineering:devices[0].engineering, liveDevices:devices });
    const cards = [...document.querySelectorAll('.robot-diagnostic-card')], canvas = document.querySelector('.robot-viewport canvas');
    const settings = [...document.querySelectorAll('details')].find(d => d.firstElementChild?.textContent === 'Roboter im Projekt & Anlagenmodell');
    assert(cards.length === 2 && cards[0].textContent.includes('M_DROP_BIN') && cards[1].textContent.includes('PALLETIZE'), 'Robot diagnostics must stay separate');
    assert(cards.every(card => card.getBoundingClientRect().bottom < canvas.getBoundingClientRect().top), 'Diagnostics must sit above the viewer');
    assert(!settings.open && settings.getBoundingClientRect().top > canvas.getBoundingClientRect().bottom, 'Project settings must collapse below the viewer');
    settings.firstElementChild.click();
    assert(settings.querySelector('[data-robot-action="robotProjectSceneImport"]') && settings.querySelector('.project-robots'), 'Import and project robots must share the settings panel');
    for (let i=0;i<8;i++) emit({ liveDevices:devices.map((d,j)=>({...d,engineering:{...d.engineering,sample:{...d.engineering.sample,job:{name:j?'PALLETIZE':'M_DROP_BIN',line:i}}}})) });
    assert(settings.open && canvas === document.querySelector('.robot-viewport canvas') && cards[0] === document.querySelector('.robot-diagnostic-card'), 'Live updates must preserve the canvas, cards and open settings');
    const stale = devices.map(d=>({...d,engineering:{...d.engineering,sample:{...d.engineering.sample,at:'2000-01-01',finished:'2000-01-01'}}}));
    emit({ liveDevices:stale, connection:{state:'unknown',connected:true},busy:true });
    assert(cards.every(card=>card.textContent.includes('Unbekannt')&&!card.textContent.includes('Kein Alarm')), 'Stale diagnosis must not show healthy values');
    assert(primary.textContent==='Trennen'&&!primary.disabled, 'Disconnect must remain available during a busy or uncertain connection');
    emit({ liveDevices:devices,busy:false,connection:devices[0].connection });
    settings.firstElementChild.click();
    return { connectionToggle:true, connectAll:true, separateRobotCards:true, diagnosisAboveViewer:true, collapsibleProjectSettings:true, stableLiveUpdates:true, staleValuesCleared:true };
  });
  await page.screenshot({path:'output/playwright/live-3d-desktop.png',fullPage:true});
  await page.setViewportSize({width:760,height:1100});
  const narrow = await page.evaluate(() => {
    const cards=[...document.querySelectorAll('.robot-diagnostic-card')].map(n=>n.getBoundingClientRect());
    return { noOverflow:document.documentElement.scrollWidth<=innerWidth, cardsAboveViewer:cards.every(card=>card.bottom<document.querySelector('.robot-viewport').getBoundingClientRect().top) };
  });
  if(!narrow.noOverflow||!narrow.cardsAboveViewer)throw new Error('Narrow layout overflow or misplaced cards');
  await page.screenshot({path:'output/playwright/live-3d-narrow.png',fullPage:true});
  await page.setViewportSize({width:1440,height:1100});
  return {...result,narrow};
}
