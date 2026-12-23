'use strict';

const { uid, normName } = require('./schema.cjs');

function createClipboard(env) {
  // ═══ Буфер обмена: копирование, вставка, дублирование ════
  function workIdOf() {
    return (env.session.state.author && env.session.state.author.workId) || env.session.state.workId || null;
  }
  function copySelection(silent) {
    const ids = new Set((env.session.selectedIds.length ? env.session.selectedIds : (env.session.selectedType === 'entity' && env.session.selectedId ? [env.session.selectedId] : []))
      .filter(id => { const e = env.geometry.findEntity(id); return e && !e.shadow; }));
    if (!ids.size) { if (!silent) env.dialogs.toast('Выделите сущности для копирования', 'error'); return false; }
    const ents = env.session.state.entities.filter(e => ids.has(e.id)).map(e => {
      const c = JSON.parse(JSON.stringify(e));
      c.attributes = (c.attributes || []).filter(a => !(a.generated && a.isFK));
      return c;
    });
    const rels = env.session.state.relationships.filter(r => ids.has(r.leftEntityId) && ids.has(r.rightEntityId)).map(r => JSON.parse(JSON.stringify(r)));
    const junctions = env.session.state.entities.filter(e => e.shadow && rels.some(r => r.id === e.relId))
      .map(e => JSON.parse(JSON.stringify(e)));
    env.session.clipboard = { junctions, workId: workIdOf(), protectedMode: !!(env.session.state.author && env.session.state.author.protected), entities: ents, relationships: rels, n: 0 };
    if (!silent) env.dialogs.toast(`Скопировано: ${ents.length} сущн.` + (rels.length ? `, ${rels.length} связ.` : ''));
    return true;
  }
  function uniqueEntityName(base) {
    const names = new Set(env.session.state.entities.map(e => normName(e.name)));
    let nm = base;
    if (!names.has(normName(nm))) return nm;
    let i = 2;
    while (names.has(normName(base + '_' + i))) i++;
    return base + '_' + i;
  }
  function pasteClipboard(at) {
    if (!env.session.clipboard) { env.dialogs.toast('Буфер пуст: сначала скопируйте сущности (Ctrl+C)', 'error'); return; }
    if (env.session.state.author && env.session.state.author.protected && env.session.clipboard.workId !== workIdOf()) {
      env.dialogs.toast('В режиме работы на оценку вставка возможна только из этой же работы', 'error');
      return;
    }
    env.session.clipboard.n++;
    const minX = Math.min(...env.session.clipboard.entities.map(e => e.x));
    const minY = Math.min(...env.session.clipboard.entities.map(e => e.y));
    let dx, dy;
    if (at) { dx = at.x - minX; dy = at.y - minY; }
    else { dx = 40 * env.session.clipboard.n; dy = 40 * env.session.clipboard.n; }
    if (env.pointer.snapOn()) { dx = env.pointer.snapV(minX + dx) - minX; dy = env.pointer.snapV(minY + dy) - minY; }
    const idMap = {};
    const attrIds = new Map();
    const newIds = [];
    env.session.clipboard.entities.forEach(src => {
      const e = JSON.parse(JSON.stringify(src));
      idMap[src.id] = e.id = uid();
      e.name = uniqueEntityName(src.name);
      if (src.tableName) e.tableName = env.attributes.uniqueTableName(src.tableName);
      e.x = src.x + dx;
      e.y = src.y + dy;
      ['chenX', 'chenY', 'logX', 'logY', 'physX', 'physY'].forEach(k => delete e[k]);
      e.attributes = (e.attributes || []).map(a => {
        const id = uid();
        attrIds.set(a.id, id);
        return { ...a, id };
      });
      env.session.state.entities.push(e);
      newIds.push(e.id);
    });
    const newRels = [];
    env.session.clipboard.relationships.forEach(src => {
      const r = JSON.parse(JSON.stringify(src));
      r.id = uid();
      r.leftEntityId = idMap[src.leftEntityId];
      r.rightEntityId = idMap[src.rightEntityId];
      r.x = null; r.y = null;
      env.session.state.relationships.push(r);
      newRels.push(r);
      const source = env.session.clipboard.junctions.find(e => e.relId === src.id);
      if (source) {
        const j = JSON.parse(JSON.stringify(source));
        j.id = 'jun_' + r.id;
        j.relId = r.id;
        j.name = r.name = uniqueEntityName(j.name);
        if (j.tableName) j.tableName = env.attributes.uniqueTableName(j.tableName);
        j.x += dx; j.y += dy;
        ['chenX', 'chenY', 'logX', 'logY', 'physX', 'physY'].forEach(k => delete j[k]);
        j.attributes.forEach(a => {
          a.id = uid();
          if (!a.isFK) return;
          a.refEntityId = idMap[a.refEntityId];
          a.refAttrId = attrIds.get(a.refAttrId);
          a.fkRelId = r.id + a.fkRelId.slice(src.id.length);
        });
        env.session.state.entities.push(j);
      }
    });
    newRels.forEach(env.layout.placeRelationship);
    env.session.selectedIds = newIds;
    env.session.selectedRelIds = [];
    env.session.selectedId = newIds[newIds.length - 1];
    env.session.selectedType = 'entity';
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast(`Вставлено: ${newIds.length} сущн.` + (newRels.length ? `, ${newRels.length} связ.` : ''), 'success');
  }
  function duplicateSelection() {
    const prev = env.session.clipboard;
    if (!copySelection(true)) { env.dialogs.toast('Выделите сущности для дублирования', 'error'); return; }
    pasteClipboard(null);
    env.session.clipboard = prev || env.session.clipboard;
  }

  return { copySelection, pasteClipboard, duplicateSelection };
}

module.exports = { createClipboard };
