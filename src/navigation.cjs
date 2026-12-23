'use strict';

const { normName } = require('./schema.cjs');

function createNavigation(env) {
  // ═══ Тема оформления ═════════════════════════════════════
  function initTheme() {
    let t = null;
    try { t = localStorage.getItem('er-theme'); } catch (e) { }
    if (t !== 'dark' && t !== 'light') {
      t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.dataset.theme = t;
    updateThemeButton();
  }
  function toggleTheme() {
    const t = env.svg.currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('er-theme', t); } catch (e) { }
    updateThemeButton();
    env.svg.render();
    env.dialogs.toast(t === 'dark' ? 'Тёмная тема. Экспорт по-прежнему в светлой.' : 'Светлая тема');
  }
  function updateThemeButton() {
    const b = env.dialogs.$('#btn-theme');
    if (!b) return;
    const dark = env.svg.currentTheme() === 'dark';
    b.innerHTML = dark ? env.dialogs.ICONS.sun : env.dialogs.ICONS.moon;
    b.title = dark ? 'Светлая тема' : 'Тёмная тема';
  }

  // ═══ Прилипание к сетке ═══════════════════════════════════
  function toggleSnap() {
    env.session.state.settings = env.session.state.settings || {};
    env.session.state.settings.snap = !env.session.state.settings.snap;
    updateSnapButton();
    env.projects.autoSave();
    env.dialogs.toast(env.session.state.settings.snap ? 'Прилипание к сетке включено (шаг 20 px)' : 'Прилипание к сетке выключено');
  }
  function updateSnapButton() {
    const b = env.dialogs.$('#btn-snap');
    if (b) b.classList.toggle('on', env.pointer.snapOn());
  }

  // ═══ Миникарта ═══════════════════════════════════════════
  let minimapOn = true;
  try { minimapOn = localStorage.getItem('er-minimap') !== 'off'; } catch (e) { }
  function toggleMinimap() {
    minimapOn = !minimapOn;
    try { localStorage.setItem('er-minimap', minimapOn ? 'on' : 'off'); } catch (e) { }
    updateMinimap();
  }
  let mmGeom = null;
  function updateMinimap() {
    const box = env.dialogs.$('#minimap');
    const btn = env.dialogs.$('#btn-minimap');
    if (btn) btn.classList.toggle('on', minimapOn);
    if (!box) return;
    const bounds = env.graphics.getContentBounds();
    if (!minimapOn || !bounds) { box.classList.remove('show'); mmGeom = null; return; }
    box.classList.add('show');
    const wrap = env.dialogs.$('#canvas-wrap');
    const vw = wrap.clientWidth, vh = wrap.clientHeight;
    const view = { minX: -env.session.panX / env.session.scale, minY: -env.session.panY / env.session.scale, maxX: (vw - env.session.panX) / env.session.scale, maxY: (vh - env.session.panY) / env.session.scale };
    const pad = 40;
    const minX = Math.min(bounds.minX, view.minX) - pad, minY = Math.min(bounds.minY, view.minY) - pad;
    const maxX = Math.max(bounds.maxX, view.maxX) + pad, maxY = Math.max(bounds.maxY, view.maxY) + pad;
    const W = 196, H = 128;
    const k = Math.min(W / (maxX - minX), H / (maxY - minY));
    const ox = (W - (maxX - minX) * k) / 2, oy = (H - (maxY - minY) * k) / 2;
    const tx = (x) => ox + (x - minX) * k, ty = (y) => oy + (y - minY) * k;
    mmGeom = { minX, minY, k, ox, oy };
    let html = '';
    if (!env.geometry.isRelational()) {
      env.session.state.relationships.forEach(r => {
        const a = env.geometry.findEntity(r.leftEntityId), b = env.geometry.findEntity(r.rightEntityId);
        if (!a || !b || r.x == null) return;
        const cx = r.x + env.session.DIAMOND_RX, cy = r.y + env.session.DIAMOND_RY;
        const ca = { x: a.x + env.geometry.entityWidth(a) / 2, y: a.y + env.geometry.entityHeight(a) / 2 };
        const cb = { x: b.x + env.geometry.entityWidth(b) / 2, y: b.y + env.geometry.entityHeight(b) / 2 };
        html += `<polyline points="${tx(ca.x)},${ty(ca.y)} ${tx(cx)},${ty(cy)} ${tx(cb.x)},${ty(cb.y)}" class="mm-line"/>`;
        html += `<rect x="${tx(cx) - 2.5}" y="${ty(cy) - 2.5}" width="5" height="5" transform="rotate(45 ${tx(cx)} ${ty(cy)})" class="mm-rel"/>`;
      });
    }
    env.session.state.entities.forEach(e => {
      if (!env.geometry.isRelational() && e.shadow) return;
      const sel = env.session.selectedIds.includes(e.id) || env.session.selectedId === e.id || env.session.flashId === e.id;
      html += `<rect x="${tx(e.x)}" y="${ty(e.y)}" width="${Math.max(2, env.geometry.entityWidth(e) * k)}" height="${Math.max(2, env.geometry.entityHeight(e) * k)}" class="mm-ent${sel ? ' sel' : ''}${e.shadow ? ' jun' : ''}"/>`;
    });
    html += `<rect x="${tx(view.minX)}" y="${ty(view.minY)}" width="${(view.maxX - view.minX) * k}" height="${(view.maxY - view.minY) * k}" class="mm-view"/>`;
    env.dialogs.$('#minimap-svg').innerHTML = html;
  }
  function minimapJump(evt) {
    if (!mmGeom) return;
    const r = env.dialogs.$('#minimap-svg').getBoundingClientRect();
    const wx = mmGeom.minX + (evt.clientX - r.left - mmGeom.ox) / mmGeom.k;
    const wy = mmGeom.minY + (evt.clientY - r.top - mmGeom.oy) / mmGeom.k;
    const wrap = env.dialogs.$('#canvas-wrap');
    env.session.panX = wrap.clientWidth / 2 - wx * env.session.scale;
    env.session.panY = wrap.clientHeight / 2 - wy * env.session.scale;
    env.viewport.applyTransform();
  }
  function initMinimap() {
    const svg = env.dialogs.$('#minimap-svg');
    let down = false;
    svg.addEventListener('pointerdown', (e) => { down = true; svg.setPointerCapture(e.pointerId); minimapJump(e); e.preventDefault(); });
    svg.addEventListener('pointermove', (e) => { if (down) minimapJump(e); });
    svg.addEventListener('pointerup', () => { down = false; });
    window.addEventListener('resize', updateMinimap);
  }

  // ═══ Центрирование и подсветка сущности ══════════════════
  function focusEntity(id) {
    const e = env.geometry.findEntity(id);
    if (!e) return;
    const wrap = env.dialogs.$('#canvas-wrap');
    if (env.session.scale < 0.6) env.session.scale = 0.9;
    env.session.panX = wrap.clientWidth / 2 - (e.x + env.geometry.entityWidth(e) / 2) * env.session.scale;
    env.session.panY = wrap.clientHeight / 2 - (e.y + env.geometry.entityHeight(e) / 2) * env.session.scale;
    env.session.selectedId = id;
    env.session.selectedType = 'entity';
    env.session.selectedIds = [id];
    env.session.selectedRelIds = [];
    env.session.flashId = id;
    clearTimeout(env.session.flashTimer);
    env.session.flashTimer = setTimeout(() => { env.session.flashId = null; env.svg.render(); }, 1600);
    env.viewport.applyTransform();
    env.svg.render();
  }

  // ═══ Поиск сущности (Ctrl+F) ═════════════════════════════
  let searchIdx = 0;
  function openSearch() {
    const box = env.dialogs.$('#search-box');
    const inp = env.dialogs.$('#search-input');
    box.classList.add('show');
    inp.value = '';
    searchIdx = 0;
    renderSearch();
    inp.focus();
  }
  function closeSearch() {
    env.dialogs.$('#search-box').classList.remove('show');
  }
  function searchMatches() {
    const q = normName(env.dialogs.$('#search-input').value);
    const pool = env.session.state.entities.filter(e => env.geometry.isRelational() || !e.shadow);
    if (!q) return pool.slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru')).slice(0, 8);
    const scored = pool.map(e => {
      const n = normName(e.name) + (e.tableName ? ' ' + normName(e.tableName) : '');
      let sc = -1;
      if (n === q) sc = 0;
      else if (n.startsWith(q)) sc = 1;
      else if (n.includes(q)) sc = 2;
      else if ((e.attributes || []).some(a => normName(a.name).includes(q))) sc = 3;
      return { e, sc };
    }).filter(x => x.sc >= 0).sort((a, b) => a.sc - b.sc || String(a.e.name).localeCompare(String(b.e.name), 'ru'));
    return scored.slice(0, 8).map(x => x.e);
  }
  function renderSearch() {
    const list = searchMatches();
    const q = normName(env.dialogs.$('#search-input').value);
    if (searchIdx >= list.length) searchIdx = Math.max(0, list.length - 1);
    const hl = (name) => {
      const n = String(name || '');
      const i = normName(n).indexOf(q);
      if (!q || i < 0) return env.dialogs.esc(n);
      return env.dialogs.esc(n.slice(0, i)) + '<mark>' + env.dialogs.esc(n.slice(i, i + q.length)) + '</mark>' + env.dialogs.esc(n.slice(i + q.length));
    };
    env.dialogs.$('#search-results').innerHTML = list.length
      ? list.map((e, i) => {
        const byAttr = q && !normName(e.name).includes(q);
        const attr = byAttr ? (e.attributes || []).find(a => normName(a.name).includes(q)) : null;
        return `<button type="button" class="sr-item${i === searchIdx ? ' active' : ''}" data-id="${env.dialogs.esc(e.id)}">
          <span class="sr-ico ${e.shadow ? 'jun' : ''}">${e.shadow ? env.dialogs.ICONS.rel : env.dialogs.ICONS.entity}</span>
          <span class="sr-name">${hl(e.name)}${e.tableName && e.tableName !== e.name ? ' <span class="sr-tbl">' + hl(e.tableName) + '</span>' : ''}</span>
          <span class="sr-meta">${attr ? 'атрибут: ' + hl(attr.name) : (e.attributes || []).length + ' атр.'}</span></button>`;
      }).join('')
      : '<div class="sr-empty">Ничего не найдено</div>';
  }
  function initSearch() {
    const inp = env.dialogs.$('#search-input');
    inp.addEventListener('input', () => { searchIdx = 0; renderSearch(); });
    inp.addEventListener('keydown', (e) => {
      const list = searchMatches();
      if (e.key === 'ArrowDown') { e.preventDefault(); searchIdx = Math.min(list.length - 1, searchIdx + 1); renderSearch(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); searchIdx = Math.max(0, searchIdx - 1); renderSearch(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (list[searchIdx]) { closeSearch(); focusEntity(list[searchIdx].id); } }
      else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
    });
    env.dialogs.$('#search-results').addEventListener('mousedown', (e) => {
      const b = e.target.closest('.sr-item');
      if (!b) return;
      e.preventDefault();
      closeSearch();
      focusEntity(b.dataset.id);
    });
    inp.addEventListener('blur', () => setTimeout(closeSearch, 120));
  }

  // ═══ Контекстное меню ════════════════════════════════════
  let ctxPoint = null;
  function closeContextMenu() {
    const m = env.dialogs.$('#ctx-menu');
    if (m) m.classList.remove('show');
  }
  function onContextMenu(evt) {
    evt.preventDefault();
    if (env.dialogs.isModalOpen()) return;
    const target = evt.target;
    let id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    let type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;
    if (type === 'resize' || type === 'attr-grip') type = 'entity';
    ctxPoint = env.pointer.svgPoint(evt);
    if (env.session.tool !== 'select') env.viewport.setTool('select');
    if (id && type === 'entity' && !env.session.selectedIds.includes(id)) { env.pointer.applySelection(id, 'entity', false); env.svg.render(); }
    if (id && type === 'relationship' && !env.session.selectedRelIds.includes(id)) { env.pointer.applySelection(id, 'relationship', false); env.svg.render(); }
    const multi = env.session.selectedIds.length + env.session.selectedRelIds.length > 1;
    const k = (s) => `<kbd>${s}</kbd>`;
    const item = (act, icon, label, key, cls) =>
      `<button type="button" class="ctx-item ${cls || ''}" data-act="${act}">${env.dialogs.ICONS[icon] || ''}<span>${label}</span>${key ? k(key) : ''}</button>`;
    const sep = '<div class="ctx-sep"></div>';
    let html = '';
    if (!id) {
      html += `<div class="ctx-title">Холст</div>`;
      html += item('add-entity', 'entity', 'Добавить сущность здесь');
      html += item('paste', 'paste', 'Вставить', 'Ctrl+V', env.session.clipboard ? '' : 'disabled');
      html += sep;
      html += item('select-all', 'schema', 'Выделить всё', 'Ctrl+A');
      html += item('autolayout', 'layout', 'Авторасклад­ка', 'Shift+L');
      html += item('fit', 'fit', 'Вписать в экран', 'F');
      html += item('search', 'search', 'Найти сущность…', 'Ctrl+F');
    } else if (multi) {
      html += `<div class="ctx-title">Выбрано: ${env.session.selectedIds.length + env.session.selectedRelIds.length}</div>`;
      if (env.session.selectedIds.length) {
        html += item('copy', 'copy', 'Копировать', 'Ctrl+C');
        html += item('duplicate', 'duplicate', 'Дублировать', 'Ctrl+D');
      }
      if (env.session.selectedIds.length === 2 && !env.geometry.isRelational()) html += item('export-pair', 'pair', 'Экспорт пары…');
      if (env.session.selectedIds.length >= 2) html += item('autolayout', 'layout', 'Разложить выбранные', 'Shift+L');
      html += sep + item('delete', 'trash', 'Удалить', 'Del', 'danger');
    } else if (type === 'entity') {
      const ent = env.geometry.findEntity(id);
      html += `<div class="ctx-title">${env.dialogs.esc(ent ? ent.name : '')}</div>`;
      html += item('props', 'edit', 'Свойства…', 'Enter');
      html += item('add-attr', 'plus', 'Добавить атрибут…');
      if (ent && !ent.shadow) html += item('connect', 'rel', 'Создать связь отсюда', 'R');
      html += sep;
      if (ent && !ent.shadow) {
        html += item('copy', 'copy', 'Копировать', 'Ctrl+C');
        html += item('duplicate', 'duplicate', 'Дублировать', 'Ctrl+D');
      }
      html += item('center', 'fit', 'Показать по центру');
      html += sep + item('delete', 'trash', ent && ent.shadow ? 'Удалить связь m:n' : 'Удалить', 'Del', 'danger');
    } else {
      const rel = env.geometry.findRel(id);
      html += `<div class="ctx-title">${env.dialogs.esc(rel ? rel.name : '')}</div>`;
      html += item('props', 'edit', 'Свойства связи…', 'Enter');
      html += sep + item('delete', 'trash', 'Удалить связь', 'Del', 'danger');
    }
    const m = env.dialogs.$('#ctx-menu');
    m.innerHTML = html;
    m.dataset.id = id || '';
    m.classList.add('show');
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(evt.clientX, vw - r.width - 8) + 'px';
    m.style.top = Math.min(evt.clientY, vh - r.height - 8) + 'px';
  }
  function onContextAction(act, id) {
    closeContextMenu();
    switch (act) {
      case 'add-entity': env.relationships.createEntityAt(ctxPoint || { x: 100, y: 100 }); break;
      case 'paste': env.clipboard.pasteClipboard(ctxPoint); break;
      case 'select-all': selectAll(); break;
      case 'autolayout': env.layout.autoLayout(); break;
      case 'fit': env.viewport.zoomFit(); break;
      case 'search': openSearch(); break;
      case 'copy': env.clipboard.copySelection(); break;
      case 'duplicate': env.clipboard.duplicateSelection(); break;
      case 'export-pair': env.tables.showExport('pair'); break;
      case 'delete': env.commands.deleteSelected(); break;
      case 'props': env.properties.openProperties(); break;
      case 'add-attr': env.attributes.openEntityModal(id, '__new'); break;
      case 'connect':
        env.viewport.setTool('relationship');
        env.session.connectFrom = id;
        env.viewport.setHint('Первая: «' + ((env.geometry.findEntity(id) || {}).name || '') + '». Теперь выберите вторую сущность');
        env.svg.render();
        break;
      case 'center': focusEntity(id); break;
    }
  }
  function initContextMenu() {
    env.dialogs.$('#canvas-svg').addEventListener('contextmenu', onContextMenu);
    env.dialogs.$('#ctx-menu').addEventListener('click', (e) => {
      const b = e.target.closest('.ctx-item');
      if (!b || b.classList.contains('disabled')) return;
      onContextAction(b.dataset.act, env.dialogs.$('#ctx-menu').dataset.id);
    });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctx-menu')) closeContextMenu(); });
    window.addEventListener('blur', closeContextMenu);
    env.dialogs.$('#canvas-svg').addEventListener('wheel', closeContextMenu, { passive: true });
  }

  function selectAll() {
    env.session.selectedIds = env.session.state.entities.filter(e => env.geometry.isRelational() || !e.shadow).map(e => e.id);
    env.session.selectedRelIds = env.geometry.isRelational() ? [] : env.session.state.relationships.map(r => r.id);
    env.session.selectedId = env.session.selectedIds[env.session.selectedIds.length - 1] || null;
    env.session.selectedType = env.session.selectedId ? 'entity' : null;
    env.svg.render();
    env.dialogs.setStatus('Выделено всё: ' + env.session.selectedIds.length + ' сущн.');
  }

  return {
    updateMinimap,
    closeContextMenu,
    openSearch,
    selectAll,
    toggleSnap,
    toggleMinimap,
    closeSearch,
    initTheme,
    initMinimap,
    initSearch,
    initContextMenu,
    updateSnapButton,
    toggleTheme
  };
}

module.exports = { createNavigation };
