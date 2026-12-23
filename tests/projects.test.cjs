'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHistory } = require('../src/history.cjs');
const { createProjectStore, parseProject, projectBlob } = require('../src/storage.cjs');
const { createSession } = require('../src/session.cjs');

test('Сеансы и снимки не разделяют изменяемые данные', () => {
  const a = createSession(), b = createSession();
  const h = createHistory();
  h.push(a.state);
  a.state.entities.push({name:'Заказ'});
  h.push(a.state);
  assert.deepEqual(b.state.entities,[]);
  h.undo().entities.push({name:'Лишнее'});
  assert.deepEqual(h.redo().entities,[{name:'Заказ'}]);
  assert.deepEqual(h.undo().entities,[]);
});

test('Отмена, повтор, новая ветка истории, лимит и сброс', () => {
  const h = createHistory(3);
  for (let i=0; i<5; i++) h.push({i});
  assert.equal(h.undo().i,3);
  assert.equal(h.undo().i,2);
  assert.equal(h.undo(),null);
  assert.equal(h.redo().i,3);
  h.push({i:9});
  assert.equal(h.canRedo,false);
  assert.equal(h.redo(),null);
  h.reset();
  assert.ok(!h.canUndo && !h.canRedo);
  assert.equal(h.undo(),null);
});

test('Служебные изменения не занимают шаг и не удаляют повтор', () => {
  const h = createHistory();
  let edits = 0;
  const push = x => h.push(x,()=>edits++);
  push({name:'A',author:{sig:'1'}});
  push({name:'B',author:{}});
  h.undo();
  assert.equal(push({name:'A',author:{sig:'2',log:[1],edits:1}}),false);
  assert.equal(h.redo().name,'B');
  assert.equal(edits,1);
});

test('Сохранение в JSON и проверка структуры до замены проекта', async () => {
  const state = createSession().state;
  assert.deepEqual(parseProject(await projectBlob(state).text()),state);
  for (const raw of ['null','{','{}','[]','{"entities":[null]}','{"entities":[],"relationships":42}'])
    assert.throws(()=>parseProject(raw));
});

test('Автосохранение объединяет изменения, восстанавливает и отменяет запись', async () => {
  const data = new Map();
  let count = 0;
  const store = createProjectStore({delay:1, storage:()=>({
    setItem(k,v) { count++; data.set(k,v); }, getItem:k=>data.get(k)??null
  })});
  assert.equal(store.load(),null);
  const state = createSession().state;
  await new Promise((resolve,reject)=>{
    store.schedule(()=>({entities:[]}),reject,reject);
    store.cancel();
    store.schedule(()=>({entities:[]}),reject,reject);
    store.schedule(()=>state,resolve,reject);
    state.entities.push({name:'Группа'});
  });
  assert.equal(count,1);
  assert.ok(data.has('er-designer-project'));
  assert.deepEqual(store.load(),state);
});

test('Ошибка LocalStorage не выдаётся за успешную запись', async () => {
  const store = createProjectStore({delay:0,storage:()=>{throw Error('quota')}});
  assert.throws(()=>store.load(),/quota/);
  const err = await new Promise((resolve,reject)=>store.schedule(()=>({}),reject,resolve));
  assert.equal(err.message,'quota');
});
