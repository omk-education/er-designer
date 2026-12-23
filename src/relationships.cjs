'use strict';

const { uid, participationOf } = require('./schema.cjs');

function createRelationships(env) {
  // ─── Мастера в модальных окнах: сущность, связь, переименование ─

  function cardsForType(type) {
    if (type === 'n:1') return ['n', '1'];
    if (type === 'm:n') return ['m', 'n'];
    return ['1', 'n'];
  }

  /** Мини-схема связи: две сущности, ромб, маркеры «вороньей лапы» */
  function buildRelPreviewSVG(lName, rName, relName, lc, lp, rc, rp) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 460 110');
    const g = document.createElementNS(NS, 'g');
    svg.appendChild(g);
    const col = '#1e293b';
    const font = 'Segoe UI, Arial, sans-serif';
    const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    const line = (x1, y1, x2, y2) => {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x1); l.setAttribute('y1', y1); l.setAttribute('x2', x2); l.setAttribute('y2', y2);
      l.setAttribute('stroke', col); l.setAttribute('stroke-width', '2');
      g.appendChild(l);
    };
    const box = (x, name) => {
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', x); r.setAttribute('y', 30); r.setAttribute('width', 120); r.setAttribute('height', 50);
      r.setAttribute('rx', 4); r.setAttribute('fill', '#ffffff'); r.setAttribute('stroke', col); r.setAttribute('stroke-width', '2');
      g.appendChild(r);
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', x + 60); t.setAttribute('y', 59); t.setAttribute('text-anchor', 'middle');
      t.setAttribute('font-size', '12'); t.setAttribute('font-weight', '700'); t.setAttribute('font-family', font);
      t.setAttribute('fill', '#0f172a');
      t.textContent = cut(name, 15);
      g.appendChild(t);
    };
    line(130, 55, 230, 55);
    line(230, 55, 330, 55);
    env.graphics.drawExportMarkers(g, NS, 130, 55, 230, 55, lc, lp, col);
    env.graphics.drawExportMarkers(g, NS, 330, 55, 230, 55, rc, rp, col);
    const d = document.createElementNS(NS, 'polygon');
    d.setAttribute('points', '230,27 276,55 230,83 184,55');
    d.setAttribute('fill', '#fff7ed'); d.setAttribute('stroke', '#c2410c'); d.setAttribute('stroke-width', '2');
    g.appendChild(d);
    env.svg.appendDiamondLabel(g, NS, 230, 55, cut(relName || 'Связь', 22), { fill: '#c2410c', fontSize: 10, fontWeight: '700', fontFamily: font, maxWidth: 66 });
    box(10, lName);
    box(330, rName);
    return svg;
  }

  function describeRel(lName, rName, type, part, relName) {
    const L = '«' + env.dialogs.esc(lName) + '»', R = '«' + env.dialogs.esc(rName) + '»';
    let s;
    if (type === 'm:n') s = `Каждый ${L} связан с несколькими ${R}, и наоборот. В логической модели появится сущность-связка «${env.dialogs.esc(relName || 'Связь')}».`;
    else if (type === 'n:1') s = `Несколько ${L} относятся к одному ${R}. Внешний ключ попадёт в ${L}.`;
    else s = `Один ${L} связан с несколькими ${R}. Внешний ключ попадёт в ${R}.`;
    return s + (part === 'mandatory' ? ' Участие обязательное с обеих сторон.' : ' Участие необязательное с обеих сторон.');
  }

  /** Мастер связи: создание (leftId, rightId) или правка (rel) */
  async function relationshipDialog({ leftId, rightId, rel }) {
    let L = rel ? rel.leftEntityId : leftId;
    let R = rel ? rel.rightEntityId : rightId;
    const initName = rel ? rel.name : 'Связь' + (env.session.state.relationships.length + 1);
    const initType = rel ? (['1:n', 'n:1', 'm:n'].includes(rel.type) ? rel.type : '1:n') : '1:n';
    const initPart = rel ? (participationOf(rel) || rel.leftParticipation || 'mandatory') : 'mandatory';
    const entOpts = (cur) => env.session.state.entities.filter(e => !e.shadow).map(e =>
      `<option value="${env.dialogs.esc(e.id)}" ${e.id === cur ? 'selected' : ''}>${env.dialogs.esc(e.name)}</option>`).join('');
    const seg = (name, val, items) => '<div class="seg">' + items.map(([v, label]) =>
      `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${label}</span></label>`).join('') + '</div>';
    const result = await env.dialogs.showModal({
      title: rel ? 'Свойства связи' : 'Новая связь',
      subtitle: rel ? 'Тип, участие и направление связи.' : 'Задайте имя, тип и участие. Всё можно поменять позже.',
      icon: 'rel',
      size: 'md',
      okText: rel ? 'Применить' : 'Создать связь',
      leftAction: rel ? { text: 'Удалить связь', value: '__delete' } : null,
      bodyHtml: `
    ${rel && participationOf(rel) == null ? '<div class="note-box">Участие на концах сейчас не совпадает — это ошибка модели. Выберите одно участие для всей связи.</div>' : ''}
    <div class="preview-box"><div id="rel-preview"></div><div class="preview-caption" id="rel-caption"></div></div>
    <div class="field">
      <label class="field-label" for="rel-name">Имя связи (обычно глагол)</label>
      <input id="rel-name" type="text" value="${env.dialogs.esc(initName)}" spellcheck="false" placeholder="ИЗУЧАЕТ">
    </div>
    <div class="field-row field">
      <div>
        <span class="field-label">Тип связи</span>
        ${seg('rel-type', initType, [['1:n', '1 : n'], ['n:1', 'n : 1'], ['m:n', 'm : n']])}
      </div>
      <div>
        <span class="field-label">Участие</span>
        ${seg('rel-part', initPart, [['mandatory', 'Обязательное'], ['optional', 'Необязательное']])}
      </div>
    </div>
    <div class="rel-ends field">
      <div>
        <label class="field-label" for="rel-left">Левая сущность</label>
        <select id="rel-left">${entOpts(L)}</select>
      </div>
      <button type="button" class="btn icon" id="rel-swap" title="Поменять местами"><svg viewBox="0 0 24 24"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg></button>
      <div>
        <label class="field-label" for="rel-right">Правая сущность</label>
        <select id="rel-right">${entOpts(R)}</select>
      </div>
    </div>`,
      focusSelector: '#rel-name',
      onOpen: (body) => {
        const refresh = () => {
          const name = body.querySelector('#rel-name').value.trim() || 'Связь';
          const type = body.querySelector('input[name="rel-type"]:checked').value;
          const part = body.querySelector('input[name="rel-part"]:checked').value;
          const [lc, rc] = cardsForType(type);
          const le = env.geometry.findEntity(L), re = env.geometry.findEntity(R);
          const pv = body.querySelector('#rel-preview');
          pv.innerHTML = '';
          pv.appendChild(buildRelPreviewSVG(le && le.name, re && re.name, name, lc, part, rc, part));
          body.querySelector('#rel-caption').innerHTML = describeRel(le && le.name, re && re.name, type, part, name);
        };
        body.querySelectorAll('input').forEach(i => { i.addEventListener('input', refresh); i.addEventListener('change', refresh); });
        const ls = body.querySelector('#rel-left'), rs = body.querySelector('#rel-right');
        ls.onchange = () => { L = ls.value; refresh(); };
        rs.onchange = () => { R = rs.value; refresh(); };
        body.querySelector('#rel-swap').onclick = () => { const t = L; L = R; R = t; ls.value = L; rs.value = R; refresh(); };
        refresh();
      },
      onOk: () => {
        const name = (env.dialogs.$('#rel-name').value || '').trim();
        if (!name) { env.dialogs.toast('Введите имя связи', 'error'); env.dialogs.$('#rel-name').focus(); return false; }
        if (L === R) { env.dialogs.toast('Левая и правая сущность должны различаться', 'error'); return false; }
        return {
          name,
          type: env.dialogs.$('input[name="rel-type"]:checked').value,
          part: env.dialogs.$('input[name="rel-part"]:checked').value
        };
      }
    });
    if (!result || result === '__delete') return result;
    return Object.assign(result, { leftId: L, rightId: R });
  }

  async function createRelationshipBetween(aId, bId) {
    const res = await relationshipDialog({ leftId: aId, rightId: bId });
    env.session.connectFrom = null;
    if (!res) { env.viewport.setTool('select'); env.dialogs.setStatus('Создание связи отменено'); return; }
    const [lc, rc] = cardsForType(res.type);
    const rel = {
      id: uid(),
      name: res.name,
      type: res.type,
      leftEntityId: res.leftId,
      rightEntityId: res.rightId,
      leftCardinality: lc,
      rightCardinality: rc,
      leftParticipation: res.part,
      rightParticipation: res.part,
      x: 0,
      y: 0
    };
    env.session.state.relationships.push(rel);
    env.geometry.relSiblingInfo(rel).siblings.forEach(env.layout.placeRelationship);
    env.session.selectedId = rel.id;
    env.session.selectedType = 'relationship';
    env.session.selectedRelIds = [rel.id];
    env.session.selectedIds = [];
    env.projects.pushHistory();
    env.viewport.setTool('select');
    env.help.generateSchema();
    env.dialogs.toast('Связь «' + rel.name + '» создана', 'success');
  }

  async function editRelationship(relId) {
    const rel = env.geometry.findRel(relId || env.session.selectedId);
    if (!rel) return;
    env.session.selectedId = rel.id;
    env.session.selectedType = 'relationship';
    env.session.selectedRelIds = [rel.id];
    env.session.selectedIds = [];
    env.svg.render();
    const res = await relationshipDialog({ rel });
    if (res === '__delete') { env.commands.deleteSelected(); return; }
    if (!res) return;
    const oldKey = env.geometry.pairKey(rel.leftEntityId, rel.rightEntityId);
    const [lc, rc] = cardsForType(res.type);
    rel.name = res.name;
    rel.type = res.type;
    rel.leftEntityId = res.leftId;
    rel.rightEntityId = res.rightId;
    rel.leftCardinality = lc;
    rel.rightCardinality = rc;
    rel.leftParticipation = res.part;
    rel.rightParticipation = res.part;
    const j = env.session.state.entities.find(e => e.shadow && e.relId === rel.id);
    if (j) j.name = rel.name;
    const newKey = env.geometry.pairKey(rel.leftEntityId, rel.rightEntityId);
    env.session.state.relationships
      .filter(x => { const k = env.geometry.pairKey(x.leftEntityId, x.rightEntityId); return k === oldKey || k === newKey; })
      .forEach(env.layout.placeRelationship);
    env.session.selectedId = rel.id;
    env.session.selectedType = 'relationship';
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast('Связь обновлена', 'success');
  }

  /** Мастер новой сущности: имя, ключ, атрибуты списком */
  async function createEntityAt(p) {
    let n = env.session.state.entities.filter(e => !e.shadow).length + 1;
    let defName = 'Сущность' + n;
    while (env.session.state.entities.some(e => (e.name || '').toLowerCase() === defName.toLowerCase())) defName = 'Сущность' + (++n);
    const res = await env.dialogs.showModal({
      title: 'Новая сущность',
      subtitle: 'Имя обычно записывают существительным в единственном числе.',
      icon: 'entity',
      okText: 'Добавить',
      bodyHtml: `
    <div class="field">
      <label class="field-label" for="ent-name">Имя сущности</label>
      <input id="ent-name" type="text" value="${env.dialogs.esc(defName)}" spellcheck="false" placeholder="СТУДЕНТ">
    </div>
    <div class="field">
      <label class="field-label" for="ent-pk">Первичный ключ</label>
      <input id="ent-pk" type="text" value="ID" spellcheck="false">
    </div>
    <div class="field">
      <label class="field-label" for="ent-attrs">Другие атрибуты <span style="font-weight:400;color:var(--text-3)">— можно пропустить</span></label>
      <textarea id="ent-attrs" spellcheck="false" placeholder="фамилия (last_name), имя (first_name), отчество (patronymic)"></textarea>
      <div class="modal-hint">По одному в строке или через запятую. Формат «комментарий (имя)» заполнит и комментарии; подходит и таблица «имя — комментарий» из Excel или Word. Пробелы в именах заменятся на «_». <span id="ent-attrs-count"></span></div>
    </div>`,
      focusSelector: '#ent-name',
      onOpen: (body) => {
        const ta = body.querySelector('#ent-attrs');
        const cnt = body.querySelector('#ent-attrs-count');
        const upd = () => {
          const n = env.attributes.parseAttrPaste(ta.value).items.length;
          cnt.textContent = n ? 'Будет добавлено атрибутов: ' + n + '.' : '';
        };
        ta.addEventListener('input', upd);
      },
      onOk: () => {
        const name = (env.dialogs.$('#ent-name').value || '').trim();
        if (!name) { env.dialogs.toast('Введите имя сущности', 'error'); return false; }
        if (env.session.state.entities.some(e => (e.name || '').toLowerCase() === name.toLowerCase())) {
          env.dialogs.toast('Сущность «' + name + '» уже есть', 'error');
          env.dialogs.$('#ent-name').focus();
          return false;
        }
        const pk = (env.dialogs.$('#ent-pk').value || '').trim() || 'ID';
        const seen = new Set([pk.toLowerCase()]);
        const lines = env.attributes.parseAttrPaste(env.dialogs.$('#ent-attrs').value || '').items;
        const attrs = lines.filter(d => {
          if (seen.has(d.name.toLowerCase())) return false;
          seen.add(d.name.toLowerCase());
          return true;
        });
        return { name, pk, attrs };
      }
    });
    env.viewport.setTool('select');
    if (!res) return;
    const ent = {
      id: uid(),
      name: res.name,
      x: env.pointer.snapOn() ? env.pointer.snapV(p.x - env.session.ENTITY_W / 2) : p.x - env.session.ENTITY_W / 2,
      y: env.pointer.snapOn() ? env.pointer.snapV(p.y - 30) : p.y - 30,
      attributes: [{ id: uid(), name: res.pk, isPK: true, isFK: false, notNull: true }]
        .concat(res.attrs.map(a => Object.assign({ id: uid(), name: a.name, isPK: false, isFK: false, notNull: false }, a.comment ? { comment: a.comment } : {})))
    };
    env.session.state.entities.push(ent);
    env.session.selectedId = ent.id;
    env.session.selectedType = 'entity';
    env.session.selectedIds = [ent.id];
    env.session.selectedRelIds = [];
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast('Сущность «' + ent.name + '» добавлена', 'success');
  }

  return { editRelationship, createEntityAt, createRelationshipBetween };
}

module.exports = { createRelationships };
