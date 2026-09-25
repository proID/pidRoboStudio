// Playwright CLI: open the local preview, connect and compare before running.
async page => {
  const result = await page.evaluate(async () => {
    const row = name => [...document.querySelectorAll('#rows tr')].find(r => r.cells[1]?.textContent === name);
    const action = (name, type) => row(name)?.querySelector(`[data-transfer=${type}]`);
    const emit = patch => { Object.assign(demo, patch); window.dispatchEvent(new MessageEvent('message', {data:{type:'state',state:JSON.parse(JSON.stringify(demo))}})); };
    const check = (ok, message) => { if (!ok) throw Error(message); };
    check(row('HANDLING.JBI'), 'Run a comparison in the preview first.');
    check(!action('HANDLING.JBI','compareDownload').disabled && action('HANDLING.JBI','compareUpload').disabled, 'Read-only device must allow download and block upload.');
    check(!action('MAIN.JBI','compareDownload') && !action('MAIN.JBI','compareUpload'), 'Equal rows need no transfer buttons.');
    check(action('VARNAME.DAT','compareDownload') && !action('VARNAME.DAT','compareUpload'), 'Online-only source directions.');
    check(!action('LOCAL.JBI','compareDownload') && action('LOCAL.JBI','compareUpload'), 'Offline-only source directions.');
    demo.devices[0].readOnly=false; emit({}); check(!action('HANDLING.JBI','compareUpload').disabled, 'Permission change did not refresh cached buttons.');
    row('MAIN.JBI').querySelector('input[type=checkbox]').click();
    for (const type of ['compareDownload','compareUpload']) {
      action('HANDLING.JBI',type).click(); await new Promise(resolve=>setTimeout(resolve,30));
      const message=window.previewMessages.filter(m=>m.action===type).at(-1);
      check(message?.name==='HANDLING.JBI' && message.names.length===1 && message.names[0]==='HANDLING.JBI' && message.reportId==='preview-comparison', 'Row click used selected files or lost report identity.');
    }
    emit({connection:{state:'offline'}}); check(action('HANDLING.JBI','compareDownload').disabled && action('HANDLING.JBI','compareUpload').disabled, 'Offline buttons remained active.');
    emit({connection:{state:'online',lastSeen:new Date().toISOString()},busy:true}); check(action('HANDLING.JBI','compareDownload').disabled && action('HANDLING.JBI','compareUpload').disabled, 'Busy buttons remained active.');
    emit({busy:false}); check(!action('HANDLING.JBI','compareUpload').disabled, 'Buttons did not recover.');
    demo.comparison.files.push(...Array.from({length:80},(_,i)=>({name:`EXTRA-${i}.JBI`,status:'changed',online:true,offline:true})));
    emit({});
    const originalRow=row('EXTRA-45.JBI'), originalBox=originalRow.querySelector('input[type=checkbox]'); originalBox.click();
    window.scrollTo(0,originalRow.offsetTop-120); await new Promise(resolve=>requestAnimationFrame(resolve));
    const scroll=window.scrollY, types=[...document.querySelectorAll('#types input:checked')].map(input=>input.value).join(',');
    emit({busy:true,message:'Übertragen: HANDLING.JBI'});
    check(row('EXTRA-45.JBI')===originalRow && originalBox.checked, 'Busy update replaced rows or lost selection.');
    demo.comparison.files.find(file=>file.name==='HANDLING.JBI').status='equal'; emit({busy:false});
    check(row('EXTRA-45.JBI')===originalRow && originalBox.checked, 'Single-row update replaced unrelated rows or lost selection.');
    check(!action('HANDLING.JBI','compareUpload') && row('HANDLING.JBI').textContent.includes('Gleich'), 'Transferred row did not refresh.');
    check(document.querySelector('[data-tab=compare]').classList.contains('active'), 'Comparison tab disappeared.');
    check(Math.abs(window.scrollY-scroll)<=1, `Scroll position changed: ${scroll} -> ${window.scrollY}`);
    check([...document.querySelectorAll('#types input:checked')].map(input=>input.value).join(',')===types, 'File type selection changed.');
    return {directions:true,readOnly:true,exactlyOneFile:true,reportIdentity:true,connectionAndBusy:true,stableRows:true,selectionPreserved:true,scrollPreserved:true};
  });
  await page.screenshot({path:'output/playwright/compare-row-actions.png',fullPage:true});
  return result;
}
