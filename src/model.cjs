'use strict';

const { uid, isMN, fkHost, participationOf, primaryKeys, referencedKey,
  desiredFkName, uniqueAttrName } = require('./schema.cjs');

/**
 * Производные объекты логической модели:
 * m:n → сущность-связка, 1:n → внешний ключ на стороне «многие».
 * Имена, ключи и кардинальность живут в общей модели и видны в обоих режимах.
 */
function syncModel(state, { viewMode, junctionPoint, slotOf }) {
  const findEntity = id => state.entities.find(e => e.id === id);
  if (!state.entities) state.entities = [];
  if (!state.relationships) state.relationships = [];
  const mnRels = state.relationships.filter(isMN);
  const need = new Set(mnRels.map(r => r.id));
  state.entities = state.entities.filter(e => !e.shadow || need.has(e.relId));

  mnRels.forEach(r => {
    const left = state.entities.find(e => e.id === r.leftEntityId && !e.shadow);
    const right = state.entities.find(e => e.id === r.rightEntityId && !e.shadow);
    if (!left || !right) return;
    let j = state.entities.find(e => e.shadow && e.relId === r.id);
    if (!j) {
      const hereMode = viewMode === 'chen' ? 'logical' : viewMode;
      const here = junctionPoint(left, right, hereMode) || { x: left.x + 40, y: left.y + 160 };
      j = {
        id: 'jun_' + r.id,
        shadow: true,
        relId: r.id,
        name: r.name || 'Связь',
        x: here.x,
        y: here.y,
        attributes: [{ id: uid(), name: 'id', isPK: true, isFK: false, notNull: true, generated: true, dataType: 'INTEGER' }]
      };
      ['chen', 'logical', 'physical'].forEach(m => {
        const p = m === hereMode ? here : junctionPoint(left, right, m);
        if (!p) return;
        const [kx, ky] = slotOf(m);
        j[kx] = p.x;
        j[ky] = p.y;
      });
      state.entities.push(j);
    }
  });

  const expected = new Map();
  const addExp = (entityId, spec) => {
    if (!expected.has(entityId)) expected.set(entityId, []);
    expected.get(entityId).push(spec);
  };

  state.relationships.forEach(r => {
    if (isMN(r)) {
      const j = state.entities.find(e => e.shadow && e.relId === r.id);
      const left = state.entities.find(e => e.id === r.leftEntityId && !e.shadow);
      const right = state.entities.find(e => e.id === r.rightEntityId && !e.shadow);
      if (!j) return;
      const notNull = true; // Строка связки всегда ссылается на обоих участников.
      if (left) addExp(j.id, { relId: r.id + '#L', parent: left, notNull });
      if (right) addExp(j.id, { relId: r.id + '#R', parent: right, notNull });
      return;
    }
    const h = fkHost(r);
    if (!h) return;
    const parent = state.entities.find(e => e.id === h.parentId && !e.shadow);
    const host = state.entities.find(e => e.id === h.hostId && !e.shadow);
    if (!parent || !host) return;
    addExp(host.id, { relId: r.id, parent, notNull: participationOf(r) === 'mandatory' });
  });

  state.entities.forEach(e => {
    if (!e.attributes) e.attributes = [];
    // Сохраняем идентификаторы, порядок и свойства уцелевших компонентов FK.
    const old = e.attributes.filter(a => a.generated && a.isFK);
    const retained = new Set();
    const additions = [];
    for (const { relId, parent, notNull } of expected.get(e.id) || []) {
      const keys = primaryKeys(parent);
      // При обмене концами M:N сохраняем поля по родителю.
      const sameParent = old.filter(a => a.refEntityId === parent.id && !retained.has(a));
      let group = sameParent.filter(a => a.fkRelId === relId);
      if (e.shadow && !group.length) {
        const opposite = e.relId + (relId.endsWith('#L') ? '#R' : '#L');
        const other = expected.get(e.id).find(w => w.relId === opposite);
        if (other && other.parent.id !== parent.id) group = sameParent.filter(a => a.fkRelId === opposite);
      }
      const groupPK = group.length > 0 && group.every(a => a.isPK);
      keys.forEach((key, index) => {
        let attr = group.find(a => a.refAttrId === key.id);
        if (!attr && index === 0) attr = group.find(a => a.refAttrId == null);
        if (!attr) {
          attr = { id: uid(), generated: true, isFK: true, isPK: groupPK,
            fkRelId: relId, refEntityId: parent.id };
          additions.push(attr);
        }
        attr.fkRelId = relId;
        attr.refAttrId = key.id;
        attr.notNull = !!attr.isPK || notNull;
        retained.add(attr);
      });
    }
    e.attributes = e.attributes.filter(a => !old.includes(a) || retained.has(a)).concat(additions);
    // Имена назначаются после удаления устаревших полей, включая параллельные связи.
    for (const a of retained) a.name = '';
    for (const a of retained) {
      const parent = findEntity(a.refEntityId);
      a.name = uniqueAttrName(e, desiredFkName(parent, referencedKey(parent, a)), a.id);
    }
    if (e.shadow && !e.attributes.some(a => a.isPK)) {
      const id = e.attributes.find(a => a.generated && !a.isFK && a.name?.toLowerCase() === 'id');
      if (id) { id.isPK = true; id.notNull = true; }
      else e.attributes.unshift({ id: uid(), name: uniqueAttrName(e, 'id', null), isPK: true,
        isFK: false, notNull: true, generated: true, dataType: 'INTEGER' });
    }
  });
}

module.exports = { syncModel };
