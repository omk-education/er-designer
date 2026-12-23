const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Запускаем код самого HTML без загрузки DOM и без отдельной копии алгоритмов.
const html = fs.readFileSync(path.join(__dirname, '..', 'ER-Designer v2.8.1.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new Function(script); // проверка синтаксиса всего приложения
const build = new Function(script.split('// Public API')[0] + `
  return {
    compareModels, teacherReportText, typeSpec, structureTables, validate,
    duplicate(data) {
      state = data; selectedIds = data.entities.filter(e=>!e.shadow).map(e=>e.id);
      render = toast = generateSchema = updateUndoRedo = () => {};
      duplicateSelection(); return state;
    },
    sync(data) { state = data; syncModel(); return state; }
  };
})(); return app;`);
const { compareModels: grade, sync, typeSpec, structureTables, validate, teacherReportText } = build();
const key = (id, name, dataType = 'INTEGER') => ({ id, name, dataType, isPK: true, notNull: true });
function model(type = '1:n', prefix = '') {
  const [leftCardinality, rightCardinality] = type.split(':');
  return {
    entities: [
      { id: prefix+'a', name: 'План', x: 10, y: 10, attributes: [
        key(prefix+'k1', 'Год'), { ...key(prefix+'k2', 'Код', 'VARCHAR'), length: 12 },
        { id: prefix+'f', name: 'Часы', dataType: 'INTEGER', notNull: true }] },
      { id: prefix+'b', name: 'Курс', x: 410, y: 10, attributes: [key(prefix+'k3', 'ID')] }
    ],
    relationships: [{ id: prefix+'r', name: 'Состав', type, leftCardinality, rightCardinality,
      leftEntityId: prefix+'a', rightEntityId: prefix+'b', leftParticipation: 'optional', rightParticipation: 'optional' }]
  };
}
const fks = e => e.attributes.filter(a => a.isFK);
const junction = m => m.entities.find(e => e.shadow);
test('Эталон, независимые идентификаторы и отсутствие мутаций', () => {
  const r = sync(model('m:n')), s = sync(model('m:n','x'));
  const before = structuredClone([r,s]);
  assert.equal(grade(r,s).score,100);
  assert.deepEqual([r,s],before);
});
test('Максимум фиксирован, частичное решение лучше отсутствующего', () => {
  const r = model(); r.relationships = [];
  const s = structuredClone(r);
  s.entities[0].attributes = s.entities[0].attributes.slice(0,1);
  const partial = grade(r,s);
  s.entities.shift();
  const missing = grade(r,s);
  assert.equal(partial.total,12);
  assert.equal(missing.total,12);
  assert.ok(missing.score < partial.score && partial.score < 100);
  assert.equal(grade(r,{entities:[]}).score,0);
  assert.equal(grade({},{}).score,0);
});
for (const [name, patch] of Object.entries({
  'тип': {dataType:'DATE'}, 'обязательность':{notNull:false}, 'уникальность':{unique:true},
  'счётчик':{autoInc:true}, 'значение по умолчанию':{defaultValue:'0'}, 'PK':{isPK:true}
})) test('Снижение баллов за ' + name, () => {
  const r = model(), s = structuredClone(r);
  Object.assign(s.entities[0].attributes[2],patch);
  const result = grade(r,s);
  assert.ok(result.score < 100);
  assert.equal(result.sections.attr[0].st,'diff');
});
test('Длина VARCHAR и значения ENUM', () => {
  const r = model(), s = structuredClone(r);
  s.entities[0].attributes[1].length++;
  assert.ok(grade(r,s).score < 100);
  for (const m of [r,s]) Object.assign(m.entities[0].attributes[1], {dataType:'ENUM',enumValues:'А, Б'});
  assert.equal(grade(r,s).score,100);
  s.entities[0].attributes[1].enumValues = 'А, В';
  assert.ok(grade(r,s).score < 100);
  assert.equal(typeSpec(fks(sync(s).entities[1])[1]), "ENUM('А','В')");
});
test('Штрафы за лишние элементы и текстовый отчёт', () => {
  const r = model(), s = structuredClone(r);
  s.entities.push({id:'c',name:'Лишняя'});
  s.entities[0].attributes.push({id:'d',name:'Поле'});
  s.relationships.push({...s.relationships[0],id:'r2',name:'Другая'});
  const g = grade(r,s);
  assert.equal(g.penalty,2.5);
  assert.equal(g.got,g.total-2.5);
  assert.match(teacherReportText(r,s,g),/штраф за лишнее: 2.5/);
});
test('Округление не скрывает расхождение', () => {
  const r = model();
  for(let i=0;i<120;i++) r.entities[0].attributes.push({name:'x'+i});
  const s = structuredClone(r);
  s.entities[0].attributes[2].notNull = false;
  assert.equal(grade(r,s).score,99);
});
test('Нельзя зачесть одну таблицу дважды', () => {
  const r = model(), s = structuredClone(r);
  r.entities[0].tableName = 'tbl';
  s.entities.shift(); s.entities[0].tableName = 'tbl';
  assert.equal(grade(r,s).sections.ent[0].st,'miss');
});
test('Составной FK, типы и структура экспорта', () => {
  const m = sync(model()), fields = fks(m.entities[1]);
  assert.deepEqual(fields.map(typeSpec),['INTEGER','VARCHAR(12)']);
  assert.deepEqual(fields.map(a=>a.notNull),[false,false]);
  assert.equal(structureTables()[1].rows.at(-1).max,'12');
  assert.deepEqual(validate().errors,[]);
  const snapshot = structuredClone(m);
  assert.deepEqual(sync(m),snapshot);
});
test('Миграция 2.8, переименование, перестановка и удаление компонентов', () => {
  const m = model(), p = m.entities[0], c = m.entities[1];
  c.attributes.push({id:'old',name:'План_Год',generated:true,isFK:true,fkRelId:'r',refEntityId:'a',comment:'текст'});
  sync(m);
  assert.equal(fks(c).length,2);
  p.attributes.reverse();
  p.attributes.at(-1).name = 'Период';
  sync(m);
  assert.equal(fks(c).find(x=>x.id==='old').comment,'текст');
  assert.equal(fks(c).find(x=>x.id==='old').name,'План_Период');
  p.attributes.pop(); sync(m);
  assert.deepEqual(fks(c).map(typeSpec),['VARCHAR(12)']);
  m.relationships = []; sync(m);
  assert.equal(fks(c).length,0);
});
test('Параллельные связи, уникальные имена и точное сопоставление', () => {
  const m = model();
  m.relationships.push({...m.relationships[0],id:'r2',name:'Другой состав'});
  sync(m);
  assert.equal(new Set(fks(m.entities[1]).map(a=>a.name)).size,4);
  const s = structuredClone(m);
  s.relationships.reverse();
  assert.equal(grade(m,s).score,100);
  s.relationships[1].name = 'Новая';
  assert.ok(grade(m,s).score < 100);
  assert.equal(grade(m,s).sections.rel[1].st,'ok');
});
test('M:N с составными ключами с обеих сторон и собственным полем', () => {
  const m = model('m:n');
  m.entities[1].attributes.push(key('k4','Версия'));
  const j = junction(sync(m));
  assert.equal(fks(j).length,4);
  assert.ok(fks(j).every(a=>a.notNull));
  j.attributes.push({id:'date',name:'Дата',dataType:'DATE'});
  const s = structuredClone(m);
  junction(s).attributes.pop();
  assert.ok(grade(m,s).score < 100);
  assert.match(grade(m,s).sections.attr[0].text,/Дата/);
  s.entities.pop();
  assert.equal(grade(m,s).sections.ent.at(-1).st,'miss');
  m.relationships = []; sync(m);
  assert.equal(junction(m),undefined);
});
test('M:N с PK из внешних ключей сохраняет состав при расширении', () => {
  const m = sync(model('m:n')), j = junction(m);
  j.attributes = fks(j);
  j.attributes.forEach(a=>a.isPK=true);
  m.entities[0].attributes.push(key('k5','Регион'));
  sync(m);
  assert.equal(j.attributes.length,4);
  assert.ok(j.attributes.every(a=>a.isPK && a.isFK && a.notNull));
  const s = structuredClone(m);
  junction(s).attributes[0].isPK = false;
  assert.ok(grade(m,s).score < 100);
});
test('Перестановка концов M:N в независимо построенной модели', () => {
  const m = sync(model('m:n')), s = model('m:n','x');
  Object.assign(s.relationships[0],{leftEntityId:'xb',rightEntityId:'xa'});
  assert.equal(grade(m,sync(s)).score,100);
});
test('Неверная ссылка на компонент, участие и кратность снижают балл', () => {
  const m = sync(model());
  const s = structuredClone(m);
  fks(s.entities[1])[0].refAttrId = 'k2';
  assert.ok(grade(m,s).score < 100);
  for (const patch of [{leftParticipation:'mandatory'}, {leftCardinality:'m'}]) {
    const other = structuredClone(m);
    Object.assign(other.relationships[0],patch);
    assert.ok(grade(m,other).score < 100);
  }
});
test('Старый эталон 2.8 и пересохранённая работа эквивалентны', () => {
  for (const type of ['1:n','m:n']) {
    const old = sync(model(type));
    const host = junction(old) || old.entities[1];
    host.attributes = host.attributes.filter(a=>a.refAttrId !== 'k2');
    fks(host).forEach(a=>{ delete a.refAttrId; a.notNull=false; });
    const copy = structuredClone(old), updated = sync(structuredClone(old));
    assert.equal(grade(old,updated).score,100);
    assert.equal(grade(updated,old).score,100);
    assert.deepEqual(old,copy);
  }
});
test('Обмен концами существующей M:N сохраняет свойства полей', () => {
  const m = sync(model('m:n'));
  const a = fks(junction(m))[0];
  a.comment = 'Примечание';
  Object.assign(m.relationships[0],{leftEntityId:'b',rightEntityId:'a'});
  sync(m);
  assert.equal(fks(junction(m)).find(x=>x.id===a.id).comment,'Примечание');
  assert.equal(a.fkRelId,'r#R');
});
test('Обратная связь N:1 и смена направления', () => {
  const m = sync(model('n:1'));
  assert.equal(fks(m.entities[0]).length,1);
  Object.assign(m.relationships[0],{type:'1:n',leftCardinality:'1',rightCardinality:'n',
    leftParticipation:'mandatory',rightParticipation:'mandatory'});
  sync(m);
  assert.equal(fks(m.entities[0]).length,0);
  assert.equal(fks(m.entities[1]).length,2);
  assert.ok(fks(m.entities[1]).every(a=>a.notNull));
});
test('Копирование пары сохраняет данные связки и обновляет ссылки', () => {
  const api = build(), m = api.sync(model('m:n'));
  const j = junction(m);
  j.attributes = fks(j);
  j.attributes.forEach(a=>a.isPK=true);
  j.attributes.push({id:'extra',name:'Дата',dataType:'DATE'});
  api.duplicate(m);
  const copy = m.entities.find(e=>e.shadow && e.id!==j.id);
  assert.equal(copy.attributes.find(a=>!a.isFK).name,'Дата');
  assert.equal(fks(copy).length,3);
  assert.ok(fks(copy).every(a=>a.isPK && !['a','b'].includes(a.refEntityId)));
  assert.deepEqual(fks(copy).map(api.typeSpec),['INTEGER','VARCHAR(12)','INTEGER']);
});
