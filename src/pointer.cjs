'use strict';

function createPointer(env) {
  // ─── Взаимодействие с холстом (клик, drag, панорама) ────
  function svgPoint(evt) {
    const svg = env.dialogs.$('#canvas-svg');
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM().inverse();
    const p = pt.matrixTransform(ctm);
    return { x: (p.x - env.session.panX) / env.session.scale, y: (p.y - env.session.panY) / env.session.scale };
  }

  function onCanvasClick(evt) {
    if (env.session.isDragging) return;
    const target = evt.target;
    const id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    const type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;

    if (env.session.tool === 'delete' && id && (type === 'entity' || type === 'relationship')) {
      env.session.selectedId = id;
      env.session.selectedType = type;
      env.session.selectedIds = type === 'entity' ? [id] : [];
      env.session.selectedRelIds = type === 'relationship' ? [id] : [];
      env.svg.render();
      env.commands.deleteSelected();
      return;
    }

    if (env.session.tool === 'entity') {
      if (env.session.didDrag) return;
      env.relationships.createEntityAt(svgPoint(evt));
      return;
    }

    if (env.session.tool === 'relationship') {
      if (type === 'entity' && id) {
        const picked = env.geometry.findEntity(id);
        if (picked && picked.shadow) {
          env.dialogs.toast('Сущность-связка появляется из связи m:n', 'error');
          return;
        }
        if (!env.session.connectFrom) {
          env.session.connectFrom = id;
          env.dialogs.setStatus('Теперь выберите вторую сущность');
          env.viewport.setHint('Первая: «' + (picked.name || '') + '». Теперь выберите вторую сущность');
          env.svg.render();
        } else if (env.session.connectFrom !== id) {
          const first = env.session.connectFrom;
          env.viewport.setHint('');
          env.relationships.createRelationshipBetween(first, id);
        }
      }
      return;
    }

    // select tool: empty canvas click clears selection (object select is on mousedown)
    if (env.session.tool === 'select' && !id && !env.session.didDrag) {
      env.session.selectedId = null;
      env.session.selectedType = null;
      env.session.selectedIds = [];
      env.session.selectedRelIds = [];
      env.svg.render();
    }
  }

  function applySelection(id, type, shiftKey) {
    if (type === 'entity') {
      if (shiftKey) {
        let ids = env.session.selectedIds.slice();
        if (!ids.length && env.session.selectedType === 'entity' && env.session.selectedId) ids = [env.session.selectedId];
        if (ids.includes(id)) ids = ids.filter(x => x !== id);
        else ids.push(id);
        env.session.selectedIds = [...new Set(ids)];
        env.session.selectedId = env.session.selectedIds.length ? env.session.selectedIds[env.session.selectedIds.length - 1] : null;
        env.session.selectedType = env.session.selectedId ? 'entity' : null;
      } else {
        env.session.selectedId = id;
        env.session.selectedType = 'entity';
        env.session.selectedIds = [id];
        env.session.selectedRelIds = [];
      }
    } else if (type === 'relationship') {
      if (shiftKey) {
        // Shift+связь — добавить/убрать связь, сущности не сбрасывать
        let rids = env.session.selectedRelIds.slice();
        if (!rids.length && env.session.selectedType === 'relationship' && env.session.selectedId) rids = [env.session.selectedId];
        if (rids.includes(id)) rids = rids.filter(x => x !== id);
        else rids.push(id);
        env.session.selectedRelIds = [...new Set(rids)];
        env.session.selectedId = env.session.selectedRelIds.length ? env.session.selectedRelIds[env.session.selectedRelIds.length - 1] : env.session.selectedId;
        env.session.selectedType = env.session.selectedRelIds.length ? 'relationship' : (env.session.selectedIds.length ? 'entity' : null);
      } else {
        env.session.selectedId = id;
        env.session.selectedType = 'relationship';
        env.session.selectedRelIds = [id];
        env.session.selectedIds = [];
      }
    }
    const parts = [];
    if (env.session.selectedIds.length) parts.push('сущн.: ' + env.session.selectedIds.length);
    if (env.session.selectedRelIds.length) parts.push('связей: ' + env.session.selectedRelIds.length);
    env.dialogs.setStatus(parts.length ? 'Выбрано — ' + parts.join(', ') : (env.session.selectedId ? 'Выбрано' : 'Готово'));
  }

  function startPan(evt) {
    env.session.isPanning = true;
    env.session.dragStart = { x: evt.clientX - env.session.panX, y: evt.clientY - env.session.panY };
    env.dialogs.$('#canvas-svg').classList.add('panning');
    evt.preventDefault();
  }

  let lastDown = null;
  let dragGroup = null;        // [{ e, ox, oy }] — перемещение нескольких сущностей
  let collapseOnClick = null;  // щелчок без сдвига по члену мультивыбора → оставить одну
  let marquee = null;          // выделение рамкой (Shift + перетаскивание по пустому месту)
  const GRID = 20;

  const snapOn = () => !!(env.session.state.settings && env.session.state.settings.snap);
  const snapV = (v) => Math.round(v / GRID) * GRID;

  function onMouseDown(evt) {
    env.session.didDrag = false;
    env.navigation.closeContextMenu();
    if (evt.button !== 0) return;

    const target = evt.target;
    const id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    const type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;

    // Двойной щелчок определяем сами: холст перерисовывается между щелчками,
    // поэтому штатное событие dblclick теряет исходный элемент
    const now = Date.now();
    if (env.session.tool === 'select' && id && (type === 'entity' || type === 'relationship') && !evt.shiftKey
      && lastDown && lastDown.id === id && now - lastDown.t < 380
      && Math.hypot(evt.clientX - lastDown.x, evt.clientY - lastDown.y) < 6) {
      lastDown = null;
      evt.preventDefault();
      if (type === 'entity') {
        const ent = env.geometry.findEntity(id);
        env.attributes.openEntityModal(id, ent ? env.properties.attrIdAt(ent, svgPoint(evt).y) : null);
      } else env.relationships.editRelationship(id);
      return;
    }
    lastDown = { id, t: now, x: evt.clientX, y: evt.clientY };

    // Пустое место: Shift — рамка выделения, иначе сдвиг холста
    if (!id && env.session.tool === 'select') {
      if (evt.shiftKey) { startMarquee(evt); return; }
      startPan(evt);
      return;
    }
    if (!id) return;

    // Перетаскивание атрибута за ручку на холсте
    if (env.session.tool === 'select' && type === 'attr-grip') {
      const aid = target.dataset.aid || target.closest('[data-aid]')?.dataset?.aid;
      startAttrDrag(evt, id, aid);
      return;
    }

    if (env.session.tool === 'select' && type === 'resize') {
      const e = env.geometry.findEntity(id);
      if (!e) return;
      applySelection(id, 'entity', false);
      env.session.isResizing = true;
      env.session.isDragging = false;
      env.session.didDrag = false;
      env.session.dragTarget = { id, type: 'entity' };
      env.session.dragOriginClient = { x: evt.clientX, y: evt.clientY };
      const p = svgPoint(evt);
      env.session.dragStart = { x: p.x, w: env.geometry.entityWidth(e) };
      env.svg.render();
      return;
    }
    if (env.session.tool === 'select' && type === 'relationship' && env.geometry.isRelational()) {
      applySelection(id, type, evt.shiftKey);
      env.svg.render();
      return;
    }
    if (env.session.tool === 'select' && (type === 'entity' || type === 'relationship')) {
      const keepGroup = type === 'entity' && !evt.shiftKey && env.session.selectedIds.length > 1 && env.session.selectedIds.includes(id);
      collapseOnClick = keepGroup ? id : null;
      if (!keepGroup) applySelection(id, type, evt.shiftKey);
      env.session.isDragging = true;
      env.session.didDrag = false;
      env.session.dragTarget = { id, type };
      env.session.dragOriginClient = { x: evt.clientX, y: evt.clientY };
      const p = svgPoint(evt);
      dragGroup = null;
      if (type === 'entity') {
        const e = env.geometry.findEntity(id);
        env.session.dragStart = { x: p.x - e.x, y: p.y - e.y };
        if (env.session.selectedIds.length > 1 && env.session.selectedIds.includes(id)) {
          dragGroup = env.session.selectedIds.map(env.geometry.findEntity).filter(Boolean).map(g => ({ e: g, ox: g.x - e.x, oy: g.y - e.y }));
        }
      } else {
        const r = env.geometry.findRel(id);
        env.session.dragStart = { x: p.x - (r.x || 0), y: p.y - (r.y || 0) };
      }
      env.svg.render();
    }
  }

  function onMouseMove(evt) {
    if (marquee) { updateMarquee(evt); return; }
    if (env.session.attrDrag) { updateAttrDrag(evt); return; }
    if (env.session.isPanning && env.session.dragStart) {
      const nx = evt.clientX - env.session.dragStart.x;
      const ny = evt.clientY - env.session.dragStart.y;
      if (Math.abs(nx - env.session.panX) > 2 || Math.abs(ny - env.session.panY) > 2) env.session.didDrag = true;
      env.session.panX = nx;
      env.session.panY = ny;
      env.viewport.applyTransform();
      return;
    }
    if (env.session.isResizing && env.session.dragTarget && env.session.dragStart) {
      const e = env.geometry.findEntity(env.session.dragTarget.id);
      if (e) {
        env.session.didDrag = true;
        const p = svgPoint(evt);
        let w = env.session.dragStart.w + (p.x - env.session.dragStart.x);
        if (snapOn()) w = snapV(e.x + w) - e.x;
        env.geometry.setEntityWidth(e, w);
        env.svg.render();
      }
      return;
    }
    if (env.session.isDragging && env.session.dragTarget && env.session.dragStart) {
      if (env.session.dragOriginClient) {
        const dx = evt.clientX - env.session.dragOriginClient.x;
        const dy = evt.clientY - env.session.dragOriginClient.y;
        if (Math.hypot(dx, dy) < 4) return; // порог — не считать микродвижение перетаскиванием
        env.session.didDrag = true;
      }
      const p = svgPoint(evt);
      if (env.session.dragTarget.type === 'entity') {
        const e = env.geometry.findEntity(env.session.dragTarget.id);
        if (e) {
          let nx = p.x - env.session.dragStart.x;
          let ny = p.y - env.session.dragStart.y;
          if (snapOn()) { nx = snapV(nx); ny = snapV(ny); }
          const moved = new Set();
          if (dragGroup) {
            dragGroup.forEach(g => { g.e.x = nx + g.ox; g.e.y = ny + g.oy; moved.add(g.e.id); });
          } else {
            e.x = nx;
            e.y = ny;
            moved.add(e.id);
          }
          env.session.state.relationships.forEach(r => {
            if (moved.has(r.leftEntityId) || moved.has(r.rightEntityId)) env.layout.placeRelationship(r);
          });
          env.svg.render();
        }
      } else {
        const r = env.geometry.findRel(env.session.dragTarget.id);
        if (r) {
          r.x = p.x - env.session.dragStart.x;
          r.y = p.y - env.session.dragStart.y;
          if (snapOn()) {
            r.x = snapV(r.x + env.session.DIAMOND_RX) - env.session.DIAMOND_RX;
            r.y = snapV(r.y + env.session.DIAMOND_RY) - env.session.DIAMOND_RY;
          }
          env.svg.render();
        }
      }
    }
  }

  function onMouseUp(evt) {
    if (marquee) { finishMarquee(evt); return; }
    if (env.session.attrDrag) { finishAttrDrag(); return; }
    if (env.session.isDragging || env.session.isResizing) {
      env.session.isDragging = false;
      env.session.isResizing = false;
      env.session.dragTarget = null;
      env.session.dragOriginClient = null;
      dragGroup = null;
      if (env.session.didDrag) {
        env.projects.pushHistory();
        env.projects.autoSave();
      } else if (collapseOnClick) {
        env.session.selectedId = collapseOnClick;
        env.session.selectedType = 'entity';
        env.session.selectedIds = [collapseOnClick];
        env.session.selectedRelIds = [];
        env.svg.render();
      }
      collapseOnClick = null;
    }
    if (env.session.isPanning) {
      env.session.isPanning = false;
      env.dialogs.$('#canvas-svg').classList.remove('panning');
    }
    env.session.dragStart = null;
  }

  // ─── Выделение рамкой ────────────────────────────────────
  function startMarquee(evt) {
    const wrap = env.dialogs.$('#canvas-wrap').getBoundingClientRect();
    marquee = { x0: evt.clientX, y0: evt.clientY, x1: evt.clientX, y1: evt.clientY, wrap };
    const m = env.dialogs.$('#marquee');
    m.style.display = 'block';
    updateMarqueeBox();
    evt.preventDefault();
  }
  function updateMarqueeBox() {
    const m = env.dialogs.$('#marquee');
    const { x0, y0, x1, y1, wrap } = marquee;
    m.style.left = (Math.min(x0, x1) - wrap.left) + 'px';
    m.style.top = (Math.min(y0, y1) - wrap.top) + 'px';
    m.style.width = Math.abs(x1 - x0) + 'px';
    m.style.height = Math.abs(y1 - y0) + 'px';
  }
  function updateMarquee(evt) {
    marquee.x1 = evt.clientX;
    marquee.y1 = evt.clientY;
    env.session.didDrag = true;
    updateMarqueeBox();
  }
  function finishMarquee() {
    const { x0, y0, x1, y1 } = marquee;
    marquee = null;
    env.dialogs.$('#marquee').style.display = 'none';
    if (Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) return;
    const a = svgPoint({ clientX: Math.min(x0, x1), clientY: Math.min(y0, y1) });
    const b = svgPoint({ clientX: Math.max(x0, x1), clientY: Math.max(y0, y1) });
    const hitE = env.session.state.entities.filter(e => {
      if (!env.geometry.isRelational() && e.shadow) return false;
      const top = e.y - (env.geometry.isRelational() ? 18 : 0);
      return e.x < b.x && e.x + env.geometry.entityWidth(e) > a.x && top < b.y && e.y + env.geometry.entityHeight(e) > a.y;
    }).map(e => e.id);
    const hitR = env.geometry.isRelational() ? [] : env.session.state.relationships.filter(r => {
      if (r.x == null) return false;
      const cx = r.x + env.session.DIAMOND_RX, cy = r.y + env.session.DIAMOND_RY;
      return cx > a.x && cx < b.x && cy > a.y && cy < b.y;
    }).map(r => r.id);
    env.session.selectedIds = [...new Set(env.session.selectedIds.concat(hitE))];
    env.session.selectedRelIds = [...new Set(env.session.selectedRelIds.concat(hitR))];
    if (env.session.selectedIds.length) { env.session.selectedId = env.session.selectedIds[env.session.selectedIds.length - 1]; env.session.selectedType = 'entity'; }
    else if (env.session.selectedRelIds.length) { env.session.selectedId = env.session.selectedRelIds[env.session.selectedRelIds.length - 1]; env.session.selectedType = 'relationship'; }
    env.svg.render();
    const n = hitE.length + hitR.length;
    env.dialogs.setStatus(n ? 'Рамкой выбрано объектов: ' + n : 'В рамку ничего не попало');
  }

  // ─── Атрибуты на холсте: строки, ручки, перетаскивание ──
  /** Списки атрибутов, внутри которых допустима перестановка */
  function attrListOf(a) {
    if (a.isFK) return a.isPK ? 'fkKey' : 'fk';
    return a.isPK ? 'ownKey' : 'mid';
  }
  /** Геометрия видимых строк атрибутов сущности в текущем режиме */
  function attrRows(ent) {
    const attrs = env.geometry.shownAttributes(ent);
    const rows = [];
    if (!env.geometry.isRelational()) {
      attrs.forEach((a, i) => rows.push({ a, top: ent.y + env.session.TITLE_H + 4 + i * env.session.ATTR_H, h: env.session.ATTR_H, list: attrListOf(a) }));
      return rows;
    }
    const pkCount = attrs.filter(x => env.geometry.inKeyBlock(x)).length;
    let cursor = ent.y + 6;
    attrs.forEach((a, i) => {
      if (i === pkCount && pkCount > 0) cursor += 8;
      rows.push({ a, top: cursor, h: env.session.ATTR_H, list: attrListOf(a) });
      cursor += env.session.ATTR_H;
    });
    return rows;
  }

  /** Ручки ⋮⋮ слева от строк у выделенной сущности */
  function appendAttrGrips(parent, ent) {
    if (env.session.tool !== 'select' || env.session.selectedId !== ent.id || env.session.selectedIds.length > 1) return;
    const NS = 'http://www.w3.org/2000/svg';
    attrRows(ent).forEach(row => {
      const g = document.createElementNS(NS, 'g');
      g.dataset.id = ent.id;
      g.dataset.type = 'attr-grip';
      g.dataset.aid = row.a.id;
      g.setAttribute('class', 'attr-grip');
      const hit = document.createElementNS(NS, 'rect');
      hit.setAttribute('x', ent.x - 18);
      hit.setAttribute('y', row.top + 1);
      hit.setAttribute('width', 15);
      hit.setAttribute('height', row.h - 2);
      hit.setAttribute('rx', 4);
      hit.setAttribute('class', 'attr-grip-bg');
      hit.dataset.id = ent.id;
      hit.dataset.type = 'attr-grip';
      hit.dataset.aid = row.a.id;
      g.appendChild(hit);
      const cy = row.top + row.h / 2;
      [-4, 0, 4].forEach(dy => [-2.5, 2.5].forEach(dx => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', ent.x - 10.5 + dx);
        c.setAttribute('cy', cy + dy);
        c.setAttribute('r', 1.15);
        c.setAttribute('fill', env.session.P.grip);
        c.style.pointerEvents = 'none';
        g.appendChild(c);
      }));
      parent.appendChild(g);
    });
  }

  function startAttrDrag(evt, entId, aid) {
    const ent = env.geometry.findEntity(entId);
    const a = ent && (ent.attributes || []).find(x => x.id === aid);
    if (!a) return;
    evt.preventDefault();
    env.session.attrDrag = { entId, aid, list: attrListOf(a), index: null, y: null, moved: false, x0: evt.clientX, y0: evt.clientY };
    const gh = env.dialogs.$('#attr-ghost');
    gh.innerHTML = (env.geometry.inKeyBlock(a) ? env.svg.KEY_ICON_HTML : '') + env.dialogs.esc(a.name);
    env.dialogs.$('#canvas-svg').classList.add('attr-dragging');
  }

  function updateAttrDrag(evt) {
    const d = env.session.attrDrag;
    if (!d.moved && Math.hypot(evt.clientX - d.x0, evt.clientY - d.y0) < 3) return;
    d.moved = true;
    const gh = env.dialogs.$('#attr-ghost');
    const wrap = env.dialogs.$('#canvas-wrap').getBoundingClientRect();
    gh.style.display = 'block';
    gh.style.left = (evt.clientX - wrap.left + 14) + 'px';
    gh.style.top = (evt.clientY - wrap.top - 12) + 'px';
    const ent = env.geometry.findEntity(d.entId);
    const a = ent && ent.attributes.find(x => x.id === d.aid);
    if (!a) return;
    const y = svgPoint(evt).y;
    const rows = attrRows(ent);
    const own = !a.isFK;
    const allowed = own ? ['ownKey', 'mid'] : [attrListOf(a)];
    // целевой список — ближайший по вертикали из допустимых, у которого есть строки
    let best = null, bestDist = Infinity;
    allowed.forEach(list => {
      const rs = rows.filter(r => r.list === list);
      if (!rs.length) return;
      const top = rs[0].top, bottom = rs[rs.length - 1].top + rs[rs.length - 1].h;
      const dist = y < top ? top - y : y > bottom ? y - bottom : 0;
      if (dist < bestDist) { bestDist = dist; best = list; }
    });
    if (!best) return;
    const rs = rows.filter(r => r.list === best && r.a.id !== d.aid);
    let index = rs.filter(r => r.top + r.h / 2 < y).length;
    let lineY;
    if (!rs.length) {
      const self = rows.find(r => r.a.id === d.aid);
      lineY = self ? self.top + self.h / 2 : y;
      index = 0;
    } else if (index === 0) lineY = rs[0].top;
    else lineY = rs[index - 1].top + rs[index - 1].h;
    d.list = best;
    d.index = index;
    d.y = lineY;
    gh.classList.toggle('to-key', own && best === 'ownKey' && !a.isPK);
    gh.classList.toggle('to-mid', own && best === 'mid' && a.isPK);
    env.svg.render();
  }

  function finishAttrDrag() {
    const d = env.session.attrDrag;
    env.session.attrDrag = null;
    env.dialogs.$('#attr-ghost').style.display = 'none';
    env.dialogs.$('#attr-ghost').className = 'attr-ghost';
    env.dialogs.$('#canvas-svg').classList.remove('attr-dragging');
    if (!d.moved || d.index == null) { env.svg.render(); return; }
    const ent = env.geometry.findEntity(d.entId);
    const a = ent && ent.attributes.find(x => x.id === d.aid);
    if (!a) { env.svg.render(); return; }
    const lists = { ownKey: [], mid: [], fkKey: [], fk: [] };
    ent.attributes.forEach(x => { if (x !== a) lists[attrListOf(x)].push(x); });
    if (!a.isFK) {
      const toKey = d.list === 'ownKey';
      if (a.isPK !== toKey) {
        a.isPK = toKey;
        if (toKey) a.notNull = true;
        env.dialogs.toast(toKey ? `«${a.name}» теперь входит в первичный ключ` : `«${a.name}» больше не ключ`);
      }
    }
    lists[d.list].splice(d.index, 0, a);
    // атрибуты, скрытые в текущем режиме, сохраняют порядок внутри своих групп
    ent.attributes = lists.ownKey.concat(lists.mid, lists.fkKey, lists.fk);
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  /** Индикатор места вставки при перетаскивании атрибута */
  function appendAttrDropLine(world) {
    if (!env.session.attrDrag || env.session.attrDrag.y == null) return;
    const ent = env.geometry.findEntity(env.session.attrDrag.entId);
    if (!ent) return;
    const NS = 'http://www.w3.org/2000/svg';
    const l = document.createElementNS(NS, 'line');
    l.setAttribute('x1', ent.x + 4);
    l.setAttribute('x2', ent.x + env.geometry.entityWidth(ent) - 4);
    l.setAttribute('y1', env.session.attrDrag.y);
    l.setAttribute('y2', env.session.attrDrag.y);
    l.setAttribute('stroke', env.session.P.drop);
    l.setAttribute('stroke-width', '3');
    l.setAttribute('stroke-linecap', 'round');
    l.style.pointerEvents = 'none';
    world.appendChild(l);
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', ent.x + 4);
    c.setAttribute('cy', env.session.attrDrag.y);
    c.setAttribute('r', 4);
    c.setAttribute('fill', env.session.P.drop);
    world.appendChild(c);
  }

  function onWheel(evt) {
    evt.preventDefault();
    const delta = evt.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.min(3, Math.max(0.2, env.session.scale * delta));
    // zoom toward cursor
    const rect = env.dialogs.$('#canvas-svg').getBoundingClientRect();
    const mx = evt.clientX - rect.left;
    const my = evt.clientY - rect.top;
    env.session.panX = mx - (mx - env.session.panX) * (newScale / env.session.scale);
    env.session.panY = my - (my - env.session.panY) * (newScale / env.session.scale);
    env.session.scale = newScale;
    env.viewport.applyTransform();
  }

  return {
    appendAttrDropLine,
    appendAttrGrips,
    snapOn,
    snapV,
    onCanvasClick,
    onMouseDown,
    onMouseMove,
    onMouseUp,
    onWheel,
    svgPoint,
    applySelection
  };
}

module.exports = { createPointer };
