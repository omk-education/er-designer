'use strict';

const { normName, guessTypeName, enumList, isManyCard, primaryKeys,
  desiredFkName, referencedKey } = require('./schema.cjs');

const keyName = (s) => normName(s).replace(/[\s_\-]+/g, '');

/** Тип и длина атрибута вне контекста текущего проекта */
function attrTypeIn(a) {
  if (a.dataType) return a.dataType === 'VARCHAR' ? 'VARCHAR(' + (a.length || 255) + ')' : a.dataType;
  if (a.isPK) return 'INTEGER';
  const t = guessTypeName(a.name);
  return t === 'VARCHAR' ? 'VARCHAR(' + (a.length || 255) + ')' : t;
}
function cardAt(r, entId) {
  return r.leftEntityId === entId
    ? { card: isManyCard(r.leftCardinality) ? 'n' : '1', part: r.leftParticipation === 'mandatory' ? 'mandatory' : 'optional' }
    : { card: isManyCard(r.rightCardinality) ? 'n' : '1', part: r.rightParticipation === 'mandatory' ? 'mandatory' : 'optional' };
}

// Проверка старых файлов без изменения проекта, его подписи и текущего холста.
// В 2.8 у связи мог быть только один сгенерированный FK без refAttrId.
function gradingEntities(model) {
  const entities = model.entities || [];
  return entities.map(e => {
    const attributes = (e.attributes || []).flatMap(a => {
      if (!a.generated || !a.isFK || a.refAttrId != null) return [a];
      const parent = entities.find(x => x.id === a.refEntityId);
      const keys = primaryKeys(parent);
      return keys.map((k, index) => ({
        ...(index ? { isFK: true, isPK: !!a.isPK, fkRelId: a.fkRelId,
          refEntityId: a.refEntityId, name: desiredFkName(parent, k) } : a),
        refAttrId: k.id, notNull: !!(e.shadow || a.isPK || a.notNull)
      }));
    });
    return { ...e, attributes };
  });
}

function compareModels(ref, stu) {
  const sections = { ent: [], attr: [], rel: [] };
  const entities = gradingEntities(ref), candidates = new Set(gradingEntities(stu));
  const relations = ref.relationships || [], available = new Set(stu.relationships || []);
  const matches = new Map(), fkGroups = new Map();
  const fields = e => e.attributes || [];
  const total = 4 * relations.length + entities.reduce((n, e) =>
    n + 2 + (e.tableName ? 1 : 0) + 2 * fields(e).length, 0);
  let earned = 0, penalty = 0;
  function extra(section, text, cost = 1) {
    sections[section].push({ st: 'extra', text });
    penalty += cost;
  }
  function pair(e, s) {
    if (!s) return;
    matches.set(e.id, s);
    candidates.delete(s);
  }
  // Точные совпадения имеют приоритет перед запасными во всей модели.
  for (const prop of ['name', 'tableName']) {
    for (const e of entities) {
      if (e.shadow || matches.has(e.id) || !keyName(e[prop])) continue;
      pair(e, [...candidates].find(s => !s.shadow && keyName(s[prop]) === keyName(e[prop])));
    }
  }
  const relMatches = new Map();
  for (const exact of [true, false]) {
    for (const r of relations) {
      const a = matches.get(r.leftEntityId), b = matches.get(r.rightEntityId);
      if (!a || !b || relMatches.has(r.id)) continue;
      const s = [...available].find(x => (!exact || keyName(x.name) === keyName(r.name)) &&
        ((x.leftEntityId === a.id && x.rightEntityId === b.id) ||
         (x.leftEntityId === b.id && x.rightEntityId === a.id)));
      if (!s) continue;
      available.delete(s);
      relMatches.set(r.id, s);
      fkGroups.set(r.id, s.id);
      const reversed = a.id !== s.leftEntityId;
      fkGroups.set(r.id + '#L', s.id + (reversed ? '#R' : '#L'));
      fkGroups.set(r.id + '#R', s.id + (reversed ? '#L' : '#R'));
    }
  }
  for (const r of relations) {
    const s = relMatches.get(r.id);
    const a = matches.get(r.leftEntityId), b = matches.get(r.rightEntityId);
    const endpoint = id => entities.find(x => x.id === id)?.name || '?';
    const label = 'Связь «' + (r.name || 'без имени') + '» (' +
      endpoint(r.leftEntityId) + ' — ' + endpoint(r.rightEntityId) + ')';
    if (!s) { sections.rel.push({ st: 'miss', text: label + ' отсутствует' }); continue; }
    const issues = [];
    earned += 1;
    if (keyName(r.name) === keyName(s.name)) earned++;
    else issues.push('имя «' + s.name + '»');
    const ra = cardAt(r, r.leftEntityId), rb = cardAt(r, r.rightEntityId);
    const sa = cardAt(s, a.id), sb = cardAt(s, b.id);
    if (ra.card === sa.card && rb.card === sb.card) earned++;
    else issues.push('кратность ' + sa.card + ':' + sb.card + ' вместо ' + ra.card + ':' + rb.card);
    if (ra.part === sa.part && rb.part === sb.part) earned++;
    else issues.push('неверное участие');
    sections.rel.push({ st: issues.length ? 'diff' : 'ok', text: [label, ...issues].join(', ') });
  }
  for (const s of available) extra('rel', 'Лишняя связь «' + s.name + '»');
  for (const e of entities.filter(x => x.shadow)) {
    const s = relMatches.get(e.relId);
    if (s) pair(e, [...candidates].find(x => x.shadow && x.relId === s.id));
  }
  function sameField(r, s) {
    if (!r.isFK) return !s.isFK && keyName(r.name) === keyName(s.name);
    const parent = matches.get(r.refEntityId);
    if (!s.isFK || !parent || parent.id !== s.refEntityId ||
        !fkGroups.has(r.fkRelId) || fkGroups.get(r.fkRelId) !== s.fkRelId) return false;
    const rk = referencedKey(entities.find(x => x.id === r.refEntityId), r);
    const sk = referencedKey(parent, s);
    return rk && sk && keyName(rk.name) === keyName(sk.name);
  }
  function fieldType(a) {
    return a.dataType === 'ENUM' ? 'ENUM(' + enumList(a).join(', ') + ')' : attrTypeIn(a);
  }
  for (const e of entities) {
    const s = matches.get(e.id);
    const label = (e.shadow ? 'Таблица-связка' : 'Сущность') + ' «' + e.name + '»';
    if (!s) { sections.ent.push({ st: 'miss', text: label + ' отсутствует' }); continue; }
    const issues = [];
    earned++;
    if (keyName(e.name) === keyName(s.name)) earned++;
    else issues.push('имя «' + s.name + '»');
    if (e.tableName) {
      if (keyName(e.tableName) === keyName(s.tableName)) earned++;
      else issues.push('нужно имя таблицы «' + e.tableName + '»');
    }
    sections.ent.push({ st: issues.length ? 'diff' : 'ok', text: [label, ...issues].join(', ') });
    const remaining = new Set(fields(s));
    for (const r of fields(e)) {
      const a = [...remaining].find(x => sameField(r, x));
      const name = '«' + e.name + '».«' + r.name + '»';
      if (!a) { sections.attr.push({ st: 'miss', text: 'Нет поля ' + name }); continue; }
      remaining.delete(a);
      const errors = [];
      earned++;
      if (!!r.isPK === !!a.isPK) earned += 0.5;
      else errors.push(r.isPK ? 'нужен PK' : 'лишний PK');
      // Тип FK проверяется у родителя. Имя FK генерируется редактором.
      if (r.isFK || fieldType(r) === fieldType(a)) earned += 0.25;
      else errors.push('тип ' + fieldType(a) + ' вместо ' + fieldType(r));
      const constraints = [];
      if (!!(r.isPK || r.notNull) !== !!(a.isPK || a.notNull)) constraints.push('NOT NULL');
      if (!!r.unique !== !!a.unique) constraints.push('UNIQUE');
      if (!!r.autoInc !== !!a.autoInc) constraints.push('AUTO_INCREMENT');
      if (String(r.defaultValue ?? '') !== String(a.defaultValue ?? '')) constraints.push('DEFAULT');
      if (!constraints.length) earned += 0.25;
      else errors.push('проверьте ' + constraints.join(', '));
      if (errors.length) sections.attr.push({ st: 'diff', text: name + ': ' + errors.join(', ') });
    }
    for (const a of remaining) extra('attr', '«' + s.name + '»: лишнее поле «' + a.name + '»', 0.5);
  }
  for (const e of candidates) extra('ent', 'Лишняя таблица «' + e.name + '»');
  const got = Math.max(0, earned - penalty);
  // Округление не должно скрывать даже одно небольшое расхождение.
  const score = !total ? 0 : got === total ? 100 : Math.min(99, Math.round(100 * got / total));
  return { sections, score, got, total, penalty };
}

module.exports = { compareModels };
