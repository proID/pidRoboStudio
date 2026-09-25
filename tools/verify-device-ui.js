// Run against the local Studio preview using Playwright CLI.
async page => {
  const initial = await page.evaluate(() => JSON.parse(JSON.stringify(demo.devices)));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  // Editing a hidden input changes its default value too: reset() alone does not
  // clear that ID when the same form is then used to create another robot.
  await page.getByRole('button', { name: 'Eigenschaften', exact: true }).click();
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click();
  for (let n = 3; n <= 4; n++) {
    await page.getByRole('button', { name: '＋', exact: true }).click();
    check(await page.locator('#deviceForm input[name=id]').inputValue() === '', 'Add robot retained the previously edited robot ID.');
    await page.locator('#deviceForm input[name=name]').fill(`Roboter ${n}`);
    await page.locator('#deviceForm input[name=host]').fill(`192.0.2.${n}`);
    await page.locator('#deviceForm input[name=folder]').fill(`robots/r${n}`);
    check(await page.locator('#deviceForm input[name=readOnly]').isChecked(), 'New robots must default to read-only.');
    await page.getByRole('button', { name: 'Gerät speichern', exact: true }).click();
    await page.locator('#deviceEditor').waitFor({state:'hidden'});
    const created = await page.evaluate(() => ({ devices: demo.devices, request: window.previewMessages.filter(m=>m.action==='saveDevice').at(-1) }));
    check(created.devices.length === n && new Set(created.devices.map(d=>d.id)).size === n, 'Creating a robot replaced an existing device.');
    check(created.request.mode === 'create' && !created.request.device.id, 'Create must explicitly request a fresh host ID.');
    for (const original of initial) check(JSON.stringify(created.devices.find(d=>d.id===original.id)) === JSON.stringify(original), 'An existing robot was modified.');
    await page.getByRole('button', { name: 'Eigenschaften', exact: true }).click();
    await page.locator('#deviceForm input[name=name]').fill(`Roboter ${n} bearbeitet`);
    await page.getByRole('button', { name: 'Gerät speichern', exact: true }).click();
    await page.locator('#deviceEditor').waitFor({state:'hidden'});
    const edited = await page.evaluate(() => ({ devices: demo.devices, request: window.previewMessages.filter(m=>m.action==='saveDevice').at(-1) }));
    check(edited.devices.length === n && edited.request.mode === 'edit' && edited.request.device.id, 'Edit must update only the chosen ID.');
    check(edited.devices.find(d=>d.id===edited.request.device.id)?.name === `Roboter ${n} bearbeitet`, 'Edit was not saved.');
  }
  await page.screenshot({path:'output/playwright/multiple-robots.png'});
  return {multipleRobots:true,uniqueIds:true,existingDevicesPreserved:true,editThenCreate:true,cancelThenCreate:true,readOnlyDefault:true};
}
