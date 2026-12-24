'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { output } = require('../scripts/build.cjs');

const project = {
  entities: ['Группа','Ученик'].map((name,i) => ({
    id: 'e'+i, name, x: 80 + 400*i, y: 120,
    attributes: [{id:'k'+i, name:'ID', isPK:true, notNull:true, dataType:'INTEGER'}]
  })),
  relationships: [{ id:'r', name:'Состав', type:'m:n', leftEntityId:'e0', rightEntityId:'e1',
    leftCardinality:'m', rightCardinality:'n', leftParticipation:'optional', rightParticipation:'optional' }]
};

async function run() {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport:{width:1600,height:950}, offline:true });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e); });
    page.on('request', request => {
      if (/^https?:/.test(request.url())) errors.push(request.url());
    });
    const load = async data => {
      await page.setInputFiles('#file-input', {
        name:'test.json', mimeType:'application/json', buffer: Buffer.from(JSON.stringify(data))
      });
      await page.locator('#world g[data-type="entity"][data-id="e0"]').waitFor();
    };
    const download = async name => {
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#modal-ok')]);
      assert.equal(file.suggestedFilename(), name);
      return fs.readFile(await file.path());
    };
    await page.goto(pathToFileURL(output).href);
    await page.click('[data-tool="entity"]');
    await page.click('#canvas-svg', {position:{x:450,y:330}});
    assert.equal(await page.inputValue('#ent-pk'),'id');
    await page.click('#modal-cancel');
    await load(project);
    await page.evaluate(() => { app.openEntityModal('e0'); });
    const paste = async selector => page.locator(selector).first().evaluate(input => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'ФИО — full_name, телефон — phone');
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await paste('.ae-name');
    await paste('.ae-comment');
    const pairs = await page.locator('.ae-row[data-aid]').evaluateAll(rows =>
      rows.map(row => [row.querySelector('.ae-name').value, row.querySelector('.ae-comment').value]));
    assert.deepEqual(pairs.slice(1), [['full_name','ФИО'], ['phone','телефон']]);
    await page.click('#modal-cancel');
    for (const mode of ['logical','chen','physical']) {
      await page.click('#mode-'+mode);
      await page.locator('#mode-'+mode+'.active').waitFor();
      assert.equal(await page.locator('#world g[data-type="entity"]').count(),mode==='chen'?2:3);
    }
    await page.click('#btn-undo');
    await page.locator('#mode-chen.active').waitFor();
    await page.click('#btn-redo');
    await page.locator('#mode-physical.active').waitFor();
    await page.waitForFunction(() => {
      const data = JSON.parse(localStorage.getItem('er-designer-project'));
      return data?.viewMode === 'physical' && data.entities[0].id === 'e0';
    });
    await page.reload();
    await page.locator('#mode-physical.active').waitFor();
    await page.locator('#world g[data-type="entity"][data-id="e0"]').waitFor();
    await page.click('[onclick="app.saveProject()"]');
    const saved = JSON.parse(await download('er-project.json'));
    assert.equal(saved.entities.find(e=>e.shadow).attributes.filter(a=>a.isFK).length,2);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await load(saved);
    await page.locator("#mode-physical.active").waitFor();
    await page.click('[onclick="app.openTeacherModal()"]');
    await page.click('[data-act="ref-current"]');
    assert.equal(await page.textContent('.tc-score .n'),'100%');
    await page.click('#modal-cancel');
    for (const format of ['svg','png','docx']) {
      await page.click('[onclick="app.showExport()"]');
      const value = format==='docx' ? 'tables' : format;
      await page.locator('label.choice:has(input[value="'+value+'"])').click();
      const bytes = await download(format==='docx' ? 'er-tables.docx' : 'er-diagram.'+format);
      if (format==='svg') assert.match(bytes.toString(),/<svg\b/);
      if (format==='png') assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      if (format==='docx') assert.ok(bytes.includes('word/document.xml'));
    }
    // Measure file import through first painted frame, including the SVG scene.
    const large = {
      entities: Array.from({length:100}, (_,i)=>({
        id:'large'+i, name:'Таблица '+i, x: (i%10)*300, y: Math.floor(i/10)*250,
        attributes: Array.from({length:6}, (_,k)=>({
          id:i+'k'+k, name:'Поле '+k, isPK:k===0, dataType:'INTEGER'
        }))
      })),
      relationships: Array.from({length:99}, (_,i)=>({
        id:'link'+i, name:'Связь '+i, type:'1:n', leftEntityId:'large'+i,
        rightEntityId:'large'+(i+1), leftCardinality:'1', rightCardinality:'n',
        leftParticipation:'mandatory', rightParticipation:'mandatory'
      })),
      viewMode:'physical'
    };
    const start = performance.now();
    await page.setInputFiles('#file-input', {
      name:'large.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(large))
    });
    await page.locator('#world g[data-type="entity"][data-id="large99"]').waitFor({state:'attached'});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const elapsed = performance.now()-start;
    assert.equal(await page.locator('#world g[data-type="entity"]').count(),100);
    console.log('100 tables, 99 links: '+elapsed.toFixed(1)+' ms');
    assert.ok(elapsed < 5000, 'SVG import exceeded 5 s');
    await page.evaluate(() => localStorage.setItem('er-designer-project',
      JSON.stringify({entities:[], relationships:[], settings:{bcnf:true}})));
    await page.reload();
    assert.equal(await page.locator('#world g[data-type="entity"]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Offline Chrome: JSON, three models, teacher report, SVG, PNG and DOCX passed');
  } finally { await browser.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
