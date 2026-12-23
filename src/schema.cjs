'use strict';

const uid = () => 'id_' + Math.random().toString(36).slice(2, 10);

function isManyCard(c) { return c === 'n' || c === 'm'; }

const MYSQL_TYPES = ['BOOLEAN', 'INTEGER', 'DOUBLE', 'VARCHAR', 'TEXT', 'ENUM', 'TIME', 'DATE', 'YEAR', 'TIMESTAMP'];

function guessTypeName(name) {
  const n = String(name || '').toLowerCase();
  if (n === 'id' || n.endsWith('_id')) return 'INTEGER';
  if (/создан|обновл|timestamp|datetime/.test(n)) return 'TIMESTAMP';
  if (/дата|date/.test(n)) return 'DATE';
  if (/время|^time$/.test(n)) return 'TIME';
  if (/год|^year$/.test(n)) return 'YEAR';
  if (/цена|стоимость|сумма|price|amount|балл/.test(n)) return 'DOUBLE';
  if (/количеств|qty|quantity|число|возраст/.test(n)) return 'INTEGER';
  if (/описан|коммент|текст|примечан/.test(n)) return 'TEXT';
  if (/флаг|активн|bool|признак/.test(n)) return 'BOOLEAN';
  return 'VARCHAR';
}

/** Участие связи одно на оба конца. null — концы не совпадают, связь неверна. */
function participationOf(r) {
  if (!r) return null;
  const left = r.leftParticipation === 'mandatory' ? 'mandatory' : 'optional';
  const right = r.rightParticipation === 'mandatory' ? 'mandatory' : 'optional';
  return left === right ? left : null;
}

function isMN(r) {
  return !!(r && isManyCard(r.leftCardinality) && isManyCard(r.rightCardinality));
}

function isKeyAttr(a) {
  return !!(a && a.isPK && !a.isFK);
}

function primaryKeys(ent) {
  return ((ent && ent.attributes) || []).filter(isKeyAttr);
}

function referencedKey(parent, fk) {
  const keys = primaryKeys(parent);
  // В файлах 2.8 был один FK на связь, всегда к первому полю PK.
  return fk.refAttrId == null ? keys[0] : keys.find(k => k.id === fk.refAttrId);
}

function desiredFkName(parent, pk) {
  const pkName = (pk && pk.name) || 'ID';
  const base = String(tableNameOf(parent) || 'FK').trim().replace(/\s+/g, '_');
  return base + '_' + pkName;
}

function uniqueAttrName(ent, want, selfId) {
  const names = new Set((ent.attributes || [])
    .filter(a => a.id !== selfId)
    .map(a => String(a.name || '').toLowerCase()));
  if (!names.has(String(want).toLowerCase())) return want;
  let i = 2;
  while (names.has((want + '_' + i).toLowerCase())) i++;
  return want + '_' + i;
}

/** Куда ставится внешний ключ у связи 1:n / n:1 / 1:1 */
function fkHost(r) {
  if (!r || isMN(r)) return null;
  const leftMany = isManyCard(r.leftCardinality);
  const rightMany = isManyCard(r.rightCardinality);
  if (rightMany && !leftMany) {
    return { hostId: r.rightEntityId, parentId: r.leftEntityId, hostPart: r.rightParticipation, relId: r.id };
  }
  if (leftMany && !rightMany) {
    return { hostId: r.leftEntityId, parentId: r.rightEntityId, hostPart: r.leftParticipation, relId: r.id };
  }
  if (r.leftParticipation === 'optional' && r.rightParticipation !== 'optional') {
    return { hostId: r.leftEntityId, parentId: r.rightEntityId, hostPart: r.leftParticipation, relId: r.id };
  }
  return { hostId: r.rightEntityId, parentId: r.leftEntityId, hostPart: r.rightParticipation, relId: r.id };
}

/** Значения ENUM хранятся строкой через запятую — разбор и сборка */
function enumList(a) {
  return String((a && a.enumValues) || '').split(',').map(s => s.trim()).filter(Boolean);
}

// ─── Название таблицы (логическая и физическая модели) ───
/** На логической и физической моделях показывается название таблицы, если оно задано */
function tableNameOf(ent) {
  const t = String((ent && ent.tableName) || '').trim();
  return t || (ent && ent.name) || '';
}

const normName = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();

module.exports = { uid, MYSQL_TYPES, guessTypeName, enumList, normName, tableNameOf, isManyCard, isMN, isKeyAttr, participationOf, primaryKeys, referencedKey, desiredFkName, uniqueAttrName, fkHost };
