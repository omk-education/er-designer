'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { createEditor } = require('../src/editor.cjs');
const { createHistory } = require('../src/history.cjs');
const { compareModels } = require('../src/assessment.cjs');

function project(count) {
  const entities = Array.from({length:count}, (_,i)=>({
    id:'e'+i, name:'Таблица '+i, x:(i%20)*300, y:Math.floor(i/20)*340,
    attributes:Array.from({length:10},(_,k)=>({
      id:i+'a'+k, name:'Поле '+k, isPK:k<2, dataType:'INTEGER', notNull:true
    }))
  }));
  const relationships = entities.slice(1).map((e,i)=>({
    id:'r'+i, name:'Связь '+i, leftEntityId:entities[i].id, rightEntityId:e.id,
    type:i%5?'1:n':'m:n', leftCardinality:i%5?'1':'m', rightCardinality:'n',
    leftParticipation:'mandatory', rightParticipation:'mandatory'
  }));
  return {entities, relationships};
}

// Use the median after a warm-up to reduce sensitivity to CI scheduling.
function benchmark(t, budget, setup, run, check) {
  const samples = [];
  for (let i=0; i<6; i++) {
    const input = setup();
    const start = performance.now();
    const output = run(input);
    const elapsed = performance.now()-start;
    check(output);
    if (i) samples.push(elapsed);
  }
  const median = samples.sort((a,b)=>a-b)[2];
  t.diagnostic('median '+median.toFixed(1)+' ms, budget '+budget+' ms');
  assert.ok(median < budget, 'Превышено время выполнения: '+median+' мс');
}

test('Синхронизация 250 сущностей, 249 связей и 2500 полей', t=>{
  const editor = createEditor();
  benchmark(t, 150, ()=>project(250), editor.sync, m=>{
    assert.equal(m.entities.length,300);
    assert.equal(m.entities.flatMap(e=>e.attributes).filter(a=>a.isFK).length,598);
  });
});

test('Оценивание независимых моделей из 300 таблиц', t=>{
  const editor = createEditor();
  const ref = editor.sync(project(250));
  benchmark(t, 250, ()=>editor.sync(project(250)), m=>compareModels(ref,m), result=>{
    assert.equal(result.score,100);
    assert.equal(result.sections.rel.length,249);
  });
});

test('История большой схемы, 10 правок и 10 отмен', t=>{
  benchmark(t, 800, ()=>project(250), m=>{
    const history = createHistory();
    history.push(m);
    for(let i=1;i<=10;i++) { m.entities[0].x=i; history.push(m); }
    let restored;
    for(let i=0;i<10;i++) restored = history.undo();
    return restored;
  }, m=>assert.equal(m.entities[0].x,0));
});
