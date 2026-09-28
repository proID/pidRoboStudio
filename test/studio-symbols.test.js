'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readSymbolCatalog } = require('../src/studio-symbols');
const { parseNameFile } = require('../src/name-file-import');
test('catalog combines unnamed slots, usages and aliases without mixing devices', async t => {
 const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pid-symbols-'));
 t.after(() => fs.rm(root, { recursive: true, force: true }));
 await fs.writeFile(path.join(root,'MAIN.JBI'), '//JOB\n//NAME MAIN\n//INST\nSET B002 1\nDOUT OT#(2) ON\nMOVJ P000 VJ=10\nEND');
 await fs.writeFile(path.join(root,'VARNAME.DAT'), '///B\n000 0,0,Controller\n001 0,0,\n///P\n000 0,0,Home');
 await fs.writeFile(path.join(root,'IONAME.DAT'), '//IN\nReady,,,\n//OUT\n,,,');
 await fs.writeFile(path.join(root,'.inform-symbols.json'), JSON.stringify({globals:{B000:{name:'Alias',description:'Beschreibung'},I010:'Counter'},signals:{'IN#(001)':'Bereit'}}));
 const catalog = await readSymbolCatalog(root), rows = new Map(catalog.rows.map(r=>[r.key,r]));
 assert.equal(rows.get('B0').name,'Alias'); assert.equal(rows.get('B0').description,'Beschreibung');
 assert.equal(rows.get('B1').name,''); assert.equal(rows.get('B2').usages[0].line,4);
 assert.equal(rows.get('B2').address,'B002'); assert.equal(rows.get('I10').name,'Counter');
 assert.equal(rows.get('IN#(1)').name,'Bereit'); assert.equal(rows.get('IN#(4)').name,'');
 assert.equal(rows.get('OT#(2)').usages[0].access,'write'); assert.equal(rows.get('P0').name,'Home');
 const second = await fs.mkdtemp(path.join(os.tmpdir(),'pid-symbols-other-'));t.after(()=>fs.rm(second,{recursive:true,force:true}));
 assert.deepEqual((await readSymbolCatalog(second)).rows,[]);
 await fs.writeFile(path.join(root,'.inform-symbols.json'),'{broken');
 assert.match((await readSymbolCatalog(root)).warnings.join(' '),/Namenszuordnung/);
});
test('catalog-only empty slot parsing keeps name import defaults unchanged', () => {
 for (const [name,text] of [['VARNAME.DAT','///B\n000 0,0,'],['IONAME.DAT','//IN\n,,,'],['IOMNAME.DAT','//NAME\nReserve']]) {
  assert.equal(parseNameFile(name,text).entries.length,0);
  const entries=parseNameFile(name,text,{includeEmpty:true}).entries;
  assert.ok(entries.length); assert.ok(entries.every(e=>e.name===''));
 }
});
