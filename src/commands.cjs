'use strict';

const { uid, MYSQL_TYPES, isMN, isKeyAttr } = require('./schema.cjs');

function createCommands(env) {
  // ─── Изменение сущностей, атрибутов и связей ─────────────
  function updateEntityName(name) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e) return;
    if (env.session.state.entities.some(x => x.id !== e.id && x.name.toLowerCase() === name.toLowerCase())) {
      env.dialogs.toast('Имя сущности должно быть уникальным', 'error');
      return;
    }
    e.name = name.trim() || (e.shadow ? 'Связь' : 'Сущность');
    if (e.shadow && e.relId) {
      const r = env.geometry.findRel(e.relId);
      if (r) r.name = e.name;
    }
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateEntityWidth(value) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e) return;
    env.geometry.setEntityWidth(e, value);
    env.projects.pushHistory();
    env.svg.render();
  }

  function addAttr() {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e) return;
    if (!e.attributes) e.attributes = [];
    e.attributes.push({ id: uid(), name: 'Атрибут' + (e.attributes.length + 1), isPK: false, isFK: false, notNull: false });
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateAttrName(idx, name) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      env.dialogs.toast('Этот атрибут задаётся связью', 'error');
      env.svg.render();
      return;
    }
    const names = e.attributes.map((a, i) => i === idx ? name : a.name);
    if (names.filter(n => n.toLowerCase() === name.toLowerCase()).length > 1) {
      env.dialogs.toast('Имя атрибута должно быть уникальным внутри сущности', 'error');
      return;
    }
    e.attributes[idx].name = name.trim() || 'атрибут';
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateAttrType(idx, type) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      env.dialogs.toast('Тип внешнего ключа берётся у первичного ключа родителя', 'error');
      env.svg.render();
      return;
    }
    if (!MYSQL_TYPES.includes(type)) return;
    e.attributes[idx].dataType = type;
    if (type === 'VARCHAR' && !e.attributes[idx].length) e.attributes[idx].length = 255;
    env.projects.pushHistory();
    env.svg.render();
  }

  function updateAttrLength(idx, value) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx] || e.attributes[idx].generated) return;
    const n = Math.max(1, Math.min(65535, parseInt(value, 10) || 255));
    e.attributes[idx].length = n;
    if (!e.attributes[idx].dataType) e.attributes[idx].dataType = 'VARCHAR';
    env.projects.pushHistory();
    env.svg.render();
  }

  function updateAttrEnum(idx, value) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx] || e.attributes[idx].generated) return;
    e.attributes[idx].enumValues = String(value || '').trim();
    e.attributes[idx].dataType = 'ENUM';
    env.projects.pushHistory();
    env.svg.render();
  }

  function updateAttrNull(idx, checked) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].isPK || e.attributes[idx].generated) return;
    e.attributes[idx].notNull = !!checked;
    env.projects.pushHistory();
    env.svg.render();
  }

  function moveAttr(idx, dir) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes || !e.attributes[idx]) return;
    const key = isKeyAttr(e.attributes[idx]);
    const group = e.attributes
      .map((a, i) => ({ a, i }))
      .filter(it => isKeyAttr(it.a) === key && (env.geometry.isRelational() || !(it.a.generated && it.a.isFK)));
    const pos = group.findIndex(it => it.i === idx);
    const next = pos + dir;
    if (pos < 0 || next < 0 || next >= group.length) return;
    const j = group[next].i;
    const tmp = e.attributes[idx];
    e.attributes[idx] = e.attributes[j];
    e.attributes[j] = tmp;
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function togglePK(idx) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated || e.attributes[idx].isFK) {
      env.dialogs.toast('Внешний ключ нельзя сделать первичным здесь', 'error');
      return;
    }
    e.attributes[idx].isPK = !e.attributes[idx].isPK;
    if (e.attributes[idx].isPK) e.attributes[idx].notNull = true;
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function deleteAttr(idx) {
    const e = env.geometry.findEntity(env.session.selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      env.dialogs.toast('Атрибут создан связью и удаляется вместе с ней', 'error');
      return;
    }
    e.attributes.splice(idx, 1);
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateRelName(name) {
    const r = env.geometry.findRel(env.session.selectedId);
    if (!r) return;
    r.name = name.trim() || 'Связь';
    const j = env.session.state.entities.find(e => e.shadow && e.relId === r.id);
    if (j) j.name = r.name;
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateRelType(type) {
    const r = env.geometry.findRel(env.session.selectedId);
    if (!r) return;
    r.type = type;
    // sync cardinalities
    if (type === '1:n') { r.leftCardinality = '1'; r.rightCardinality = 'n'; }
    else if (type === 'n:1') { r.leftCardinality = 'n'; r.rightCardinality = '1'; }
    else { r.leftCardinality = 'm'; r.rightCardinality = 'n'; }
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateRelCard(side, val) {
    const r = env.geometry.findRel(env.session.selectedId);
    if (!r) return;
    if (side === 'left') r.leftCardinality = val;
    else r.rightCardinality = val;
    // infer type
    const lc = r.leftCardinality, rc = r.rightCardinality;
    if ((lc === '1' && (rc === 'n' || rc === 'm')) || ((lc === 'n' || lc === 'm') && rc === '1')) {
      r.type = lc === '1' ? '1:n' : 'n:1';
    } else {
      r.type = 'm:n';
    }
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateRelPart(side, val) {
    const r = env.geometry.findRel(env.session.selectedId);
    if (!r) return;
    if (side === 'left') r.leftParticipation = val;
    else r.rightParticipation = val;
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  function updateRelEntity(side, entityId) {
    const r = env.geometry.findRel(env.session.selectedId);
    if (!r) return;
    if (!env.geometry.findEntity(entityId)) {
      env.dialogs.toast('Сущность не найдена', 'error');
      return;
    }
    const oldKey = env.geometry.pairKey(r.leftEntityId, r.rightEntityId);
    if (side === 'left') {
      if (entityId === r.rightEntityId) {
        env.dialogs.toast('Левая и правая сущность должны различаться', 'error');
        return;
      }
      r.leftEntityId = entityId;
    } else {
      if (entityId === r.leftEntityId) {
        env.dialogs.toast('Левая и правая сущность должны различаться', 'error');
        return;
      }
      r.rightEntityId = entityId;
    }
    // переразвести старую и новую пары
    env.session.state.relationships
      .filter(x => env.geometry.pairKey(x.leftEntityId, x.rightEntityId) === oldKey
        || env.geometry.pairKey(x.leftEntityId, x.rightEntityId) === env.geometry.pairKey(r.leftEntityId, r.rightEntityId))
      .forEach(env.layout.placeRelationship);
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  /** Удаление выделенного — с подтверждением в модальном окне */
  async function deleteSelected() {
    if (!env.session.selectedId && !env.session.selectedIds.length) return;
    const entityMode = env.session.selectedType === 'entity' || env.session.selectedIds.length > 0;
    let title, details, apply;
    if (entityMode) {
      const ids = env.session.selectedIds.length ? env.session.selectedIds.slice() : (env.session.selectedId ? [env.session.selectedId] : []);
      const idSet = new Set(ids);
      const relKill = new Set();
      env.session.state.entities.forEach(e => {
        if (e.shadow && idSet.has(e.id)) relKill.add(e.relId);
      });
      env.session.state.relationships.forEach(r => {
        if (idSet.has(r.leftEntityId) || idSet.has(r.rightEntityId)) relKill.add(r.id);
      });
      const ents = ids.map(env.geometry.findEntity).filter(Boolean);
      const onlyShadow = ents.length === 1 && ents[0].shadow;
      title = onlyShadow ? 'Удалить связь m:n?' : (ents.length > 1 ? `Удалить сущности (${ents.length})?` : 'Удалить сущность?');
      const relNames = [...relKill].map(env.geometry.findRel).filter(Boolean).map(r => '«' + env.dialogs.esc(r.name) + '»');
      details = `<div class="modal-hint tight">${onlyShadow
        ? 'Сущность-связка существует, пока есть связь m:n. Будет удалена связь ' + relNames.join(', ') + '.'
        : 'Будут удалены: ' + ents.map(e => '<b>' + env.dialogs.esc(e.name) + '</b>').join(', ') + '.'}</div>`
        + (!onlyShadow && relNames.length
          ? `<div class="note-box" style="margin:12px 0 0">Вместе с ${ents.length > 1 ? 'ними' : 'ней'} исчезнут связи: ${relNames.join(', ')}. Внешние ключи у других сущностей тоже пропадут.</div>`
          : '');
      apply = () => {
        env.session.state.relationships = env.session.state.relationships.filter(r => !relKill.has(r.id));
        env.session.state.entities = env.session.state.entities.filter(e => !idSet.has(e.id) && !(e.shadow && relKill.has(e.relId)));
      };
    } else {
      const rid = env.session.selectedId;
      const r = env.geometry.findRel(rid);
      if (!r) return;
      title = 'Удалить связь?';
      details = `<div class="modal-hint tight">Связь <b>«${env.dialogs.esc(r.name)}»</b> между «${env.dialogs.esc((env.geometry.findEntity(r.leftEntityId) || {}).name)}» и «${env.dialogs.esc((env.geometry.findEntity(r.rightEntityId) || {}).name)}» будет удалена${isMN(r) ? ' вместе с сущностью-связкой' : ', а внешний ключ уберётся'}.</div>`;
      apply = () => {
        env.session.state.relationships = env.session.state.relationships.filter(x => x.id !== rid);
        env.session.state.entities = env.session.state.entities.filter(e => !(e.shadow && e.relId === rid));
      };
    }
    const ok = await env.dialogs.showModal({
      title, icon: 'trash', iconTone: 'danger',
      subtitle: 'Действие можно отменить через Ctrl+Z.',
      bodyHtml: details,
      okText: 'Удалить', okVariant: 'solid-danger'
    });
    if (!ok) return;
    apply();
    env.session.selectedId = null;
    env.session.selectedType = null;
    env.session.selectedIds = [];
    env.session.selectedRelIds = [];
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast('Удалено. Ctrl+Z — вернуть');
  }

  return {
    deleteSelected,
    updateEntityName,
    updateEntityWidth,
    addAttr,
    updateAttrName,
    updateAttrType,
    updateAttrLength,
    updateAttrEnum,
    updateAttrNull,
    moveAttr,
    togglePK,
    deleteAttr,
    updateRelName,
    updateRelType,
    updateRelCard,
    updateRelPart,
    updateRelEntity
  };
}

module.exports = { createCommands };
