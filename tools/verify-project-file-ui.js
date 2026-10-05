// Playwright CLI: open the local preview before running this synthetic UI check.
async page => {
  const result = await page.evaluate(async () => {
    const row = name => [...document.querySelectorAll('#rows tr')].find(r => r.cells[1]?.firstChild?.textContent === name);
    const compare = name => row(name)?.querySelector('[data-file-action=compareFile]');
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const emit = patch => { Object.assign(demo, patch); window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state: JSON.parse(JSON.stringify(demo)) } })); };
    const entries = () => [...document.querySelectorAll('#rows tr')].filter(r => r.cells.length === 4).map(r => r.cells[1].firstChild.textContent);
    emit({ showTab: 'files', busy: false, comparison: undefined, connection: { state: 'online' }, files: [
      { name: 'MAIN.JBI' }, { name: 'HANDLING.JBI' }, { name: 'VARNAME.DAT' },
      ...Array.from({ length: 80 }, (_, i) => ({ name: `EXTRA-${String(i).padStart(2, '0')}.JBI` }))
    ] });
    delete demo.showTab;
    check(row('HANDLING.JBI').cells[2].textContent === 'Noch nicht verglichen', 'Uncompared files must not claim to be offline-only.');
    const other = row('EXTRA-45.JBI'), selectedBox = other.querySelector('input[type=checkbox]');
    selectedBox.click(); other.querySelector('details').open = true;
    [...document.querySelectorAll('#rows th button')].find(button => button.textContent.includes('(DAT)')).click();
    const scroller = document.getElementById('fileTable');
    scroller.scrollTop = other.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 120; await frame();
    const names = entries(), scroll = scroller.scrollTop, types = [...document.querySelectorAll('#types input:checked')].map(input => input.value);
    check(scroll > 0, 'The file table must actually be scrolled for this check.');
    const verifyPreserved = () => {
      check(document.getElementById('viewTitle').textContent === 'Projektdateien', 'Row comparison left the project files view.');
      check(JSON.stringify(entries()) === JSON.stringify(names), 'Project entries disappeared or were reordered.');
      check(row('EXTRA-45.JBI') === other && selectedBox.checked, 'Unrelated row or selection was replaced.');
      check(other.querySelector('details').open, 'Unrelated details were collapsed.');
      check(row('VARNAME.DAT').hidden, 'Collapsed file group was expanded.');
      check(Math.abs(scroller.scrollTop - scroll) <= 1, `Scroll changed: ${scroll} -> ${scroller.scrollTop}`);
      check(JSON.stringify([...document.querySelectorAll('#types input:checked')].map(input => input.value)) === JSON.stringify(types), 'File type selection changed.');
      check(!window.previewMessages.some(message => message.action === 'diff'), 'Comparison opened a diff without an explicit request.');
    };
    const compareOne = async name => {
      compare(name).click();
      check(row(name).cells[2].textContent === 'Wird verglichen …', 'Progress is missing from the clicked row.');
      verifyPreserved();
      const deadline = Date.now() + 3000;
      while (demo.busy && Date.now() < deadline) await frame();
      check(!demo.busy, 'Preview comparison did not complete.');
      await frame(); verifyPreserved();
      const message = window.previewMessages.filter(message => message.action === 'compareFile').at(-1);
      check(message.name === name && message.names.length === 1 && message.names[0] === name, 'Row comparison included selected files.');
    };
    await compareOne('HANDLING.JBI');
    check(row('HANDLING.JBI').cells[2].textContent === 'Geändert', 'Changed status did not appear in the project row.');
    check([...row('HANDLING.JBI').querySelectorAll('button')].some(button => button.textContent === 'Unterschied'), 'Explicit diff action is missing.');
    await compareOne('EXTRA-44.JBI');
    check(row('EXTRA-44.JBI').cells[2].textContent === 'Gleich', 'Equal status did not appear in the project row.');
    check(row('HANDLING.JBI').cells[2].textContent === 'Geändert', 'Comparing another file erased the first result.');
    check(other.cells[2].textContent === 'Noch nicht verglichen', 'An unrelated file acquired a comparison result.');
    return { staysInProjectFiles: true, progressInRow: true, resultsInRow: true, allEntriesPreserved: names.length, priorResultsPreserved: true, selectionPreserved: true, detailsAndGroupsPreserved: true, scrollPreserved: true, exactlyOneFile: true };
  });
  await page.screenshot({ path: 'output/playwright/project-file-comparison.png' });
  return result;
}
