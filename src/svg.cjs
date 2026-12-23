'use strict';

const { tableNameOf, isMN, participationOf } = require('./schema.cjs');

function createSvg(env) {
  // ─── Палитры холста: экран (светлая/тёмная) и экспорт (всегда светлая) ─
  const PAL_LIGHT = {
    entFill: '#ffffff', entTitle: '#eef0ff', entBorder: '#0f172a', text: '#0f172a', muted: '#64748b',
    pk: '#b45309', fk: '#0f766e', sel: '#4f46e5', selHandle: 'rgba(79, 70, 229, 0.18)', line: '#334155',
    diaFill: '#ffedd5', diaStroke: '#ea580c', diaStrokeSel: '#c2410c', diaText: '#9a3412',
    multiFill: '#ffedd5', multiTitle: '#fed7aa', multiBorder: '#ea580c',
    junBorder: '#c2410c', junText: '#9a3412', markerFill: '#ffffff', exportLine: '#1e293b',
    flash: '#c2620a', grip: '#7c8799', gripHover: '#4f46e5', drop: '#4f46e5', keyOutline: '#8a5300'
  };
  const PAL_DARK = {
    entFill: '#182031', entTitle: '#232c45', entBorder: '#a9b6cc', text: '#e5e9f2', muted: '#8a96ab',
    pk: '#fbbf24', fk: '#5eead4', sel: '#8b93ff', selHandle: 'rgba(139, 147, 255, 0.28)', line: '#93a1b8',
    diaFill: '#3a2516', diaStroke: '#fb923c', diaStrokeSel: '#fdba74', diaText: '#fed7aa',
    multiFill: '#3a2516', multiTitle: '#4b2e19', multiBorder: '#fb923c',
    junBorder: '#fb923c', junText: '#fdba74', markerFill: '#111827', exportLine: '#1e293b',
    flash: '#fbbf24', grip: '#7d8aa1', gripHover: '#8b93ff', drop: '#8b93ff', keyOutline: null
  };
  env.session.P = PAL_LIGHT;

  // ─── Иконка ключа (вектор, одинаково выглядит в темах и экспорте) ─
  const KEY_INDENT = 16; // отступ текста атрибутов под иконку ключа
  // Иконка ключа из присланного SVG (viewBox 48×48), масштабируется до высоты строки
  const KEY_SVG_INNER = '<g fill="#FFA000"><polygon points="30,41 26,45 22,45 18,41 18,21 30,21 30,29 28,31 30,33 30,35 28,37 30,39"/><path d="M38,7.8C37.5,6,36,4.7,34.3,4.2C31.9,3.7,28.2,3,24,3s-7.9,0.7-10.3,1.2C12,4.7,10.5,6,10,7.8 c-0.5,1.7-1,4.1-1,6.7c0,2.6,0.5,5,1,6.7c0.5,1.8,1.9,3.1,3.7,3.5C16.1,25.3,19.8,26,24,26s7.9-0.7,10.3-1.2 c1.8-0.4,3.2-1.8,3.7-3.5c0.5-1.7,1-4.1,1-6.7C39,11.9,38.5,9.5,38,7.8z M29,13H19c-1.1,0-2-0.9-2-2V9c0-0.6,3.1-1,7-1s7,0.4,7,1v2 C31,12.1,30.1,13,29,13z"/></g><rect x="23" y="26" fill="#D68600" width="2" height="19"/>';
  const KEY_ICON_HTML = '<svg class="key-ico" viewBox="0 0 48 48" width="15" height="15">' + KEY_SVG_INNER + '</svg>';
  const KEY_ICON_SIZE = 15;
  function appendKeyIcon(parent, x, cy, color, dim) {
    const NS = 'http://www.w3.org/2000/svg';
    const k = KEY_ICON_SIZE / 48;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `translate(${x - 2},${cy - KEY_ICON_SIZE / 2}) scale(${k})`);
    g.setAttribute('pointer-events', 'none');
    if (dim) g.setAttribute('opacity', '0.3');
    g.innerHTML = KEY_SVG_INNER;
    // На светлом фоне оранжевый ключ сливается (2:1) — тонкий тёмный контур поднимает контраст до 6:1
    if (env.session.P.keyOutline) {
      g.querySelectorAll('g, rect').forEach(el => {
        el.setAttribute('stroke', env.session.P.keyOutline);
        el.setAttribute('stroke-width', '5');
        el.setAttribute('stroke-linejoin', 'round');
        el.setAttribute('paint-order', 'stroke');
      });
    }
    parent.appendChild(g);
  }

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }
  /** Экспорт всегда рисуется светлой палитрой */
  function withLightPalette(fn) {
    const prev = env.session.P;
    env.session.P = PAL_LIGHT;
    try { return fn(); } finally { env.session.P = prev; }
  }

  // ─── Геометрия сущностей и точек подключения связей ─────

  /** Перенос подписи связи по ширине ромба */
  function wrapRelLabel(text, maxChars) {
    const src = String(text || 'Связь').trim() || 'Связь';
    const words = src.split(/\s+/);
    const lines = [];
    let cur = '';
    words.forEach(w => {
      const trial = cur ? cur + ' ' + w : w;
      if (trial.length > maxChars && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = trial;
      }
    });
    if (cur) lines.push(cur);
    // длинные слова без пробелов — принудительный перенос
    const out = [];
    lines.forEach(line => {
      if (line.length <= maxChars) out.push(line);
      else {
        for (let i = 0; i < line.length; i += maxChars) out.push(line.slice(i, i + maxChars));
      }
    });
    return out.slice(0, 4); // не больше 4 строк
  }

  /** Текст внутри ромба (с переносом) */
  function appendDiamondLabel(parent, NS, cx, cy, label, opts) {
    const fill = (opts && opts.fill) || '#9a3412';
    const fontSize = (opts && opts.fontSize) || 11;
    const fontWeight = (opts && opts.fontWeight) || '700';
    const fontFamily = opts && opts.fontFamily;
    const peNone = !!(opts && opts.pointerEventsNone);
    // полезная ширина текста ≈ 1.25 * R (горизонтальная диагональ 2R)
    const maxWidth = (opts && opts.maxWidth) || (env.session.DIAMOND_RX * 1.5);
    const maxChars = Math.max(5, Math.floor(maxWidth / (fontSize * 0.55)));
    const lines = wrapRelLabel(label, maxChars);
    const lineH = fontSize + 3;
    const startY = cy - ((lines.length - 1) * lineH) / 2 + fontSize * 0.35;

    const name = document.createElementNS(NS, 'text');
    name.setAttribute('text-anchor', 'middle');
    name.setAttribute('fill', fill);
    name.setAttribute('font-size', String(fontSize));
    name.setAttribute('font-weight', fontWeight);
    if (fontFamily) name.setAttribute('font-family', fontFamily);
    if (peNone) name.setAttribute('pointer-events', 'none');
    lines.forEach((line, i) => {
      const tspan = document.createElementNS(NS, 'tspan');
      tspan.setAttribute('x', cx);
      tspan.setAttribute('y', startY + i * lineH);
      tspan.textContent = line;
      name.appendChild(tspan);
    });
    parent.appendChild(name);
    return name;
  }

  // ─── Отрисовка SVG-холста ────────────────────────────────
  function render() {
    if (typeof document === 'undefined') return;
    env.session.P = currentTheme() === 'dark' ? PAL_DARK : PAL_LIGHT;
    env.core.syncModel();
    env.session.ENTITY_W = env.geometry.widthFor(env.session.viewMode);
    const world = env.dialogs.$('#world');
    world.innerHTML = '';
    if (env.geometry.isRelational()) renderLogical(world, false);
    else renderChen(world);
    env.pointer.appendAttrDropLine(world);
    env.properties.renderProps();
    env.geometry.updateModeButtons();
    updateCanvasMeta();
    env.author.updateAuthorBadge();
    env.navigation.updateMinimap();
    env.projects.autoSave();
  }

  /** Пустое состояние холста и счётчики в строке состояния */
  function updateCanvasMeta() {
    const real = env.session.state.entities.filter(e => !e.shadow).length;
    const junc = env.session.state.entities.length - real;
    const empty = env.dialogs.$('#empty-state');
    if (empty) empty.classList.toggle('show', real === 0 && env.session.tool === 'select');
    const c = env.dialogs.$('#sb-counts');
    if (c) {
      c.textContent = 'Сущностей: ' + real + ' · Связей: ' + env.session.state.relationships.length
        + (env.geometry.isRelational() && junc ? ' · Связок m:n: ' + junc : '');
    }
  }

  function renderChen(world) {

    const attachMap = env.geometry.computeAttachmentMap();

    // Connections first (under entities)
    env.session.state.relationships.forEach(rel => {
      const left = env.geometry.findEntity(rel.leftEntityId);
      const right = env.geometry.findEntity(rel.rightEntityId);
      if (!left || !right) return;

      const { index, total } = env.geometry.relSiblingInfo(rel);
      const diamPos = env.geometry.diamondCenter(left, right, index, total);

      // при нескольких связях одной пары — всегда авто; иначе сохранённая позиция
      if (total > 1 || rel.x == null || rel.y == null) {
        rel.x = diamPos.cx - env.session.DIAMOND_RX;
        rel.y = diamPos.cy - env.session.DIAMOND_RY;
      }
      const cx = rel.x + env.session.DIAMOND_RX;
      const cy = rel.y + env.session.DIAMOND_RY;

      const att = attachMap[rel.id] || {};
      const leftAttach = att.leftAttach || entityAttachPoint(left, right);
      const rightAttach = att.rightAttach || entityAttachPoint(right, left);

      const isSel = env.session.selectedId === rel.id || env.session.selectedRelIds.includes(rel.id);
      const strokeCol = isSel ? env.session.P.sel : env.session.P.line;

      // Line left → diamond (stop short of diamond)
      const line1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line1.setAttribute('x1', leftAttach.x); line1.setAttribute('y1', leftAttach.y);
      line1.setAttribute('x2', cx); line1.setAttribute('y2', cy);
      line1.setAttribute('stroke', strokeCol);
      line1.setAttribute('stroke-width', isSel ? '2.5' : '2');
      line1.setAttribute('fill', 'none');
      line1.dataset.id = rel.id;
      line1.dataset.type = 'relationship';
      world.appendChild(line1);

      // Line diamond → right
      const line2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line2.setAttribute('x1', cx); line2.setAttribute('y1', cy);
      line2.setAttribute('x2', rightAttach.x); line2.setAttribute('y2', rightAttach.y);
      line2.setAttribute('stroke', strokeCol);
      line2.setAttribute('stroke-width', isSel ? '2.5' : '2');
      line2.setAttribute('fill', 'none');
      line2.dataset.id = rel.id;
      line2.dataset.type = 'relationship';
      world.appendChild(line2);

      // Cardinality & participation markers (crow's foot notation)
      drawEndpointMarkers(world, leftAttach.x, leftAttach.y, cx, cy,
        rel.leftCardinality, rel.leftParticipation, strokeCol);
      drawEndpointMarkers(world, rightAttach.x, rightAttach.y, cx, cy,
        rel.rightCardinality, rel.rightParticipation, strokeCol);

      // Ромб связи (увеличенный) + подпись с переносом
      const diamEl = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      diamEl.setAttribute('points', `${cx},${cy - env.session.DIAMOND_RY} ${cx + env.session.DIAMOND_RX},${cy} ${cx},${cy + env.session.DIAMOND_RY} ${cx - env.session.DIAMOND_RX},${cy}`);
      diamEl.setAttribute('fill', env.session.P.diaFill);
      diamEl.setAttribute('stroke', isSel ? env.session.P.diaStrokeSel : env.session.P.diaStroke);
      diamEl.setAttribute('stroke-width', isSel ? '3' : '2');
      diamEl.style.cursor = 'move';
      diamEl.dataset.id = rel.id;
      diamEl.dataset.type = 'relationship';
      world.appendChild(diamEl);

      appendDiamondLabel(world, 'http://www.w3.org/2000/svg', cx, cy, rel.name || 'Связь', {
        fill: env.session.P.diaText, fontSize: 11, fontWeight: '700', pointerEventsNone: true
      });
    });

    // Entities
    env.session.state.entities.forEach(ent => {
      if (ent.shadow) return;
      const h = env.geometry.entityHeight(ent);
      const w = env.geometry.entityWidth(ent);
      const inMulti = env.session.selectedIds.includes(ent.id);
      const isConnectFrom = env.session.connectFrom === ent.id;
      const isSel = env.session.selectedId === ent.id || inMulti || isConnectFrom;
      const multiMode = (env.session.selectedIds.length > 1 && inMulti) || isConnectFrom;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.dataset.id = ent.id;
      g.dataset.type = 'entity';

      const bodyFill = multiMode ? env.session.P.multiFill : env.session.P.entFill;
      const titleFill = multiMode ? env.session.P.multiTitle : env.session.P.entTitle;
      const borderCol = multiMode ? env.session.P.multiBorder : (isSel ? env.session.P.sel : (env.session.flashId === ent.id ? env.session.P.flash : env.session.P.entBorder));
      const sw = isSel || multiMode ? 2.5 : (env.session.flashId === ent.id ? 3.5 : 2);

      // Фон всей сущности (без обводки)
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', ent.x);
      rect.setAttribute('y', ent.y);
      rect.setAttribute('width', w);
      rect.setAttribute('height', h);
      rect.setAttribute('fill', bodyFill);
      rect.setAttribute('stroke', 'none');
      rect.style.cursor = 'move';
      rect.dataset.id = ent.id;
      rect.dataset.type = 'entity';
      g.appendChild(rect);

      // Заголовок
      const titleBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      titleBg.setAttribute('x', ent.x);
      titleBg.setAttribute('y', ent.y);
      titleBg.setAttribute('width', w);
      titleBg.setAttribute('height', env.session.TITLE_H);
      titleBg.setAttribute('fill', titleFill);
      titleBg.style.pointerEvents = 'none';
      g.appendChild(titleBg);

      // Разделитель под заголовком
      const sep = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      sep.setAttribute('x1', ent.x);
      sep.setAttribute('y1', ent.y + env.session.TITLE_H);
      sep.setAttribute('x2', ent.x + w);
      sep.setAttribute('y2', ent.y + env.session.TITLE_H);
      sep.setAttribute('stroke', borderCol);
      sep.setAttribute('stroke-width', '1');
      sep.style.pointerEvents = 'none';
      g.appendChild(sep);

      // Единая обводка поверх всего (без скругления)
      const border = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      border.setAttribute('x', ent.x);
      border.setAttribute('y', ent.y);
      border.setAttribute('width', w);
      border.setAttribute('height', h);
      border.setAttribute('fill', 'none');
      border.setAttribute('stroke', borderCol);
      border.setAttribute('stroke-width', String(sw));
      if (multiMode) border.setAttribute('stroke-dasharray', '6 3');
      border.style.pointerEvents = 'none';
      g.appendChild(border);
      appendResizeHandle(g, ent, h, false);

      const title = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      title.setAttribute('x', ent.x + w / 2);
      title.setAttribute('y', ent.y + 19);
      title.setAttribute('text-anchor', 'middle');
      title.setAttribute('fill', multiMode ? env.session.P.diaText : env.session.P.text);
      title.setAttribute('font-size', '13');
      title.setAttribute('font-weight', '700');
      title.setAttribute('pointer-events', 'none');
      title.textContent = ent.name || 'Сущность';
      g.appendChild(title);

      // На инфологической схеме только ключи
      const keys = env.geometry.shownAttributes(ent);
      keys.forEach((attr, i) => {
        const ay = ent.y + env.session.TITLE_H + 4 + i * env.session.ATTR_H + 14;
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        const dim = env.session.attrDrag && env.session.attrDrag.moved && env.session.attrDrag.aid === attr.id;
        appendKeyIcon(g, ent.x + 10, ay - 4, env.session.P.pk, dim);
        t.setAttribute('x', ent.x + 10 + KEY_INDENT);
        t.setAttribute('y', ay);
        t.setAttribute('fill', env.session.P.pk);
        t.setAttribute('font-size', '13');
        t.setAttribute('font-weight', '700');
        t.setAttribute('pointer-events', 'none');
        t.textContent = attr.name || 'ключ';
        if (dim) t.setAttribute('opacity', '0.3');
        g.appendChild(t);
      });
      env.pointer.appendAttrGrips(g, ent);

      if (!keys.length) {
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', ent.x + 10);
        t.setAttribute('y', ent.y + env.session.TITLE_H + 18);
        t.setAttribute('fill', env.session.P.muted);
        t.setAttribute('font-size', '12');
        t.setAttribute('pointer-events', 'none');
        t.textContent = '(нет ключа)';
        g.appendChild(t);
      }

      world.appendChild(g);
    });
  }

  function appendResizeHandle(parent, ent, h, exportMode) {
    if (exportMode || (env.session.selectedId !== ent.id && !env.session.selectedIds.includes(ent.id))) return;
    const handle = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    handle.setAttribute('x', ent.x + env.geometry.entityWidth(ent) - 7);
    handle.setAttribute('y', ent.y);
    handle.setAttribute('width', 8);
    handle.setAttribute('height', Math.max(12, h));
    handle.setAttribute('fill', env.session.P.selHandle);
    handle.style.cursor = 'ew-resize';
    handle.dataset.id = ent.id;
    handle.dataset.type = 'resize';
    parent.appendChild(handle);
  }

  function drawLogicalEntity(parent, ent, exportMode) {
    const NS = 'http://www.w3.org/2000/svg';
    const h = env.geometry.entityHeight(ent);
    const w = env.geometry.entityWidth(ent);
    const attrs = env.geometry.shownAttributes(ent);
    const shadow = !!ent.shadow;
    const inMulti = !exportMode && env.session.selectedIds.includes(ent.id);
    const isSel = !exportMode && (env.session.selectedId === ent.id || inMulti);
    const borderCol = isSel ? env.session.P.sel : (env.session.flashId === ent.id && !exportMode ? env.session.P.flash : (shadow ? env.session.P.junBorder : env.session.P.entBorder));
    const g = document.createElementNS(NS, 'g');
    if (!exportMode) {
      g.dataset.id = ent.id;
      g.dataset.type = 'entity';
    }
    const font = 'Segoe UI, Arial, sans-serif';

    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', ent.x);
    rect.setAttribute('y', ent.y);
    rect.setAttribute('width', w);
    rect.setAttribute('height', h);
    rect.setAttribute('fill', env.session.P.entFill);
    rect.setAttribute('stroke', 'none');
    if (!exportMode) {
      rect.style.cursor = 'move';
      rect.dataset.id = ent.id;
      rect.dataset.type = 'entity';
    }
    g.appendChild(rect);

    if (!exportMode) {
      const titleHit = document.createElementNS(NS, 'rect');
      titleHit.setAttribute('x', ent.x);
      titleHit.setAttribute('y', ent.y - 18);
      titleHit.setAttribute('width', w);
      titleHit.setAttribute('height', 18);
      titleHit.setAttribute('fill', 'transparent');
      titleHit.style.cursor = 'move';
      titleHit.dataset.id = ent.id;
      titleHit.dataset.type = 'entity';
      g.appendChild(titleHit);
    }

    const border = document.createElementNS(NS, 'rect');
    border.setAttribute('x', ent.x);
    border.setAttribute('y', ent.y);
    border.setAttribute('width', w);
    border.setAttribute('height', h);
    border.setAttribute('fill', 'none');
    border.setAttribute('stroke', borderCol);
    border.setAttribute('stroke-width', isSel ? '2.5' : (env.session.flashId === ent.id && !exportMode ? '3.5' : '2'));
    border.style.pointerEvents = 'none';
    g.appendChild(border);
    appendResizeHandle(g, ent, h, exportMode);

    const title = document.createElementNS(NS, 'text');
    title.setAttribute('x', ent.x + 4);
    title.setAttribute('y', ent.y - 6);
    title.setAttribute('text-anchor', 'start');
    title.setAttribute('fill', shadow ? env.session.P.junText : env.session.P.text);
    title.setAttribute('font-size', '13');
    title.setAttribute('font-weight', '700');
    title.setAttribute('font-family', font);
    title.setAttribute('pointer-events', 'none');
    title.textContent = tableNameOf(ent) || (shadow ? 'Связь' : 'Сущность');
    g.appendChild(title);

    const pkCount = attrs.filter(a => env.geometry.inKeyBlock(a)).length;
    const restCount = attrs.length - pkCount;
    const drawBar = () => {
      const bar = document.createElementNS(NS, 'line');
      bar.setAttribute('x1', ent.x);
      bar.setAttribute('y1', cursor);
      bar.setAttribute('x2', ent.x + w);
      bar.setAttribute('y2', cursor);
      bar.setAttribute('stroke', borderCol);
      bar.setAttribute('stroke-width', '1.4');
      bar.style.pointerEvents = 'none';
      g.appendChild(bar);
    };
    let cursor = ent.y + 6;
    attrs.forEach((attr, i) => {
      if (i === pkCount && pkCount > 0) {
        cursor += 2;
        drawBar();
        cursor += 6;
      }
      const ay = cursor + 14;
      const t = document.createElementNS(NS, 'text');
      const dim = !exportMode && env.session.attrDrag && env.session.attrDrag.moved && env.session.attrDrag.aid === attr.id;
      if (env.geometry.inKeyBlock(attr)) appendKeyIcon(g, ent.x + 8, ay - 4, env.session.P.pk, dim);
      t.setAttribute('x', ent.x + 8 + KEY_INDENT);
      t.setAttribute('y', ay);
      t.setAttribute('fill', attr.isFK ? env.session.P.fk : env.session.P.text);
      t.setAttribute('font-size', env.session.viewMode === 'physical' ? '12' : '13');
      t.setAttribute('font-weight', '400');
      t.setAttribute('font-family', font);
      t.setAttribute('pointer-events', 'none');
      const body = env.session.viewMode === 'physical'
        ? env.geometry.physicalText(attr)
        : ((attr.name || 'атрибут') + (attr.isFK ? ' (FK)' : ''));
      t.textContent = body;
      if (dim) t.setAttribute('opacity', '0.3');
      if (env.session.viewMode === 'physical') {
        const clipId = 'aclip_' + ent.id + '_' + i;
        const cp = document.createElementNS(NS, 'clipPath');
        cp.setAttribute('id', clipId);
        const cr = document.createElementNS(NS, 'rect');
        cr.setAttribute('x', ent.x + 4 + KEY_INDENT);
        cr.setAttribute('y', ay - 12);
        cr.setAttribute('width', Math.max(20, w - 12 - KEY_INDENT));
        cr.setAttribute('height', 16);
        cp.appendChild(cr);
        g.appendChild(cp);
        t.setAttribute('clip-path', 'url(#' + clipId + ')');
      }
      g.appendChild(t);
      cursor += env.session.ATTR_H;
    });
    if (pkCount > 0 && restCount === 0) {
      cursor += 2;
      drawBar();
    }

    if (!exportMode) env.pointer.appendAttrGrips(g, ent);
    if (!attrs.length) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', ent.x + 10);
      t.setAttribute('y', ent.y + 20);
      t.setAttribute('fill', env.session.P.muted);
      t.setAttribute('font-size', '12');
      t.setAttribute('font-family', font);
      t.setAttribute('pointer-events', 'none');
      t.textContent = '(нет атрибутов)';
      g.appendChild(t);
    }
    parent.appendChild(g);
  }

  /** Логическая модель: таблицы, пунктир, воронья лапа, без ромбов */
  function renderLogical(world, exportMode) {
    const NS = 'http://www.w3.org/2000/svg';
    const links = [];
    env.session.state.relationships.forEach(r => {
      const left = env.geometry.findEntity(r.leftEntityId);
      const right = env.geometry.findEntity(r.rightEntityId);
      if (!left || !right || left.shadow || right.shadow) return;
      if (isMN(r)) {
        const j = env.session.state.entities.find(e => e.shadow && e.relId === r.id);
        if (!j) return;
        // m:n целиком обязательная → две обязательные 1:n; целиком необязательная → две необязательные.
        // Смешанные концы недопустимы: половинки не рисуем разными.
        const part = participationOf(r) || 'optional';
        links.push({
          rel: r, a: left, b: j,
          aCard: '1', aPart: part,
          bCard: 'n', bPart: part
        });
        links.push({
          rel: r, a: j, b: right,
          aCard: 'n', aPart: part,
          bCard: '1', bPart: part
        });
      } else {
        links.push({
          rel: r, a: left, b: right,
          aCard: r.leftCardinality, aPart: r.leftParticipation,
          bCard: r.rightCardinality, bPart: r.rightParticipation
        });
      }
    });

    const buckets = {};
    links.forEach((ln, i) => {
      ln.ea = env.geometry.preferredEdge(ln.a, ln.b);
      ln.eb = env.geometry.preferredEdge(ln.b, ln.a);
      const ka = ln.a.id + '|' + ln.ea;
      const kb = ln.b.id + '|' + ln.eb;
      (buckets[ka] = buckets[ka] || []).push({ i, side: 'a', ent: ln.a, other: ln.b, edge: ln.ea });
      (buckets[kb] = buckets[kb] || []).push({ i, side: 'b', ent: ln.b, other: ln.a, edge: ln.eb });
    });
    Object.keys(buckets).forEach(k => {
      const list = buckets[k];
      const edge = list[0].edge;
      list.sort((p, q) => {
        if (edge === 'left' || edge === 'right') return p.other.y - q.other.y;
        return p.other.x - q.other.x;
      });
      list.forEach((item, idx) => {
        const pt = env.geometry.pointOnEdge(item.ent, edge, idx, list.length);
        if (item.side === 'a') links[item.i].pa = pt;
        else links[item.i].pb = pt;
      });
    });

    links.forEach(ln => {
      const pa = ln.pa || entityAttachPoint(ln.a, ln.b);
      const pb = ln.pb || entityAttachPoint(ln.b, ln.a);
      if (!exportMode) {
        const hit = document.createElementNS(NS, 'line');
        hit.setAttribute('x1', pa.x); hit.setAttribute('y1', pa.y);
        hit.setAttribute('x2', pb.x); hit.setAttribute('y2', pb.y);
        hit.setAttribute('stroke', 'transparent');
        hit.setAttribute('stroke-width', '16');
        hit.dataset.id = ln.rel.id;
        hit.dataset.type = 'relationship';
        world.appendChild(hit);
      }
      ln.pa = pa;
      ln.pb = pb;
    });

    env.session.state.entities.forEach(ent => drawLogicalEntity(world, ent, exportMode));

    links.forEach(ln => {
      const pa = ln.pa;
      const pb = ln.pb;
      const isSel = !exportMode && (env.session.selectedId === ln.rel.id || env.session.selectedRelIds.includes(ln.rel.id));
      const col = exportMode ? env.session.P.exportLine : (isSel ? env.session.P.sel : env.session.P.line);
      const dx = pb.x - pa.x, dy = pb.y - pa.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const reachA = (ln.aCard === 'n' || ln.aCard === 'm' ? 16 : 10) + (ln.aPart === 'mandatory' ? 8 : 15);
      const reachB = (ln.bCard === 'n' || ln.bCard === 'm' ? 16 : 10) + (ln.bPart === 'mandatory' ? 8 : 15);
      if (len > reachA + reachB + 2) {
        const line = document.createElementNS(NS, 'line');
        line.setAttribute('x1', pa.x + ux * reachA);
        line.setAttribute('y1', pa.y + uy * reachA);
        line.setAttribute('x2', pb.x - ux * reachB);
        line.setAttribute('y2', pb.y - uy * reachB);
        line.setAttribute('stroke', col);
        line.setAttribute('stroke-width', isSel ? '2.4' : '1.8');
        line.setAttribute('stroke-dasharray', '7 5');
        line.setAttribute('fill', 'none');
        if (!exportMode) {
          line.dataset.id = ln.rel.id;
          line.dataset.type = 'relationship';
        }
        world.appendChild(line);
      }
      drawEndpointMarkers(world, pa.x, pa.y, pb.x, pb.y, ln.aCard, ln.aPart, col, { leg: true });
      drawEndpointMarkers(world, pb.x, pb.y, pa.x, pa.y, ln.bCard, ln.bPart, col, { leg: true });
    });
  }

  /** Point on entity border facing toward the other entity */
  function entityAttachPoint(ent, other) {
    const cx = ent.x + env.geometry.entityWidth(ent) / 2;
    const cy = ent.y + env.geometry.entityHeight(ent) / 2;
    const ox = other.x + env.geometry.entityWidth(other) / 2;
    const oy = other.y + env.geometry.entityHeight(other) / 2;
    const dx = ox - cx;
    const dy = oy - cy;
    // Intersect with entity rectangle
    const hw = env.geometry.entityWidth(ent) / 2;
    const hh = env.geometry.entityHeight(ent) / 2;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return { x: cx, y: cy };
    const sx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
    const sy = dy !== 0 ? hh / Math.abs(dy) : Infinity;
    const t = Math.min(sx, sy);
    return { x: cx + dx * t, y: cy + dy * t };
  }

  /**
   * Нотация «воронья лапа».
   *
   * Сторона «1»:
   *   O——   или   |——          участие сразу у сущности
   *
   * Сторона «многие» (n/m):
   *   <——O——  или  <——|——
   *   воронья лапа БЛИЖЕ к сущности, O/| ДАЛЬШЕ (ближе к ромбу)
   *
   * opts.leg — сплошная ножка от границы сущности до конца знака,
   * чтобы пунктир не обрывался в воздухе.
   * Возвращает длину ножки от границы сущности.
   */
  function drawEndpointMarkers(world, ex, ey, cx, cy, card, part, strokeCol, opts) {
    const dx = cx - ex;
    const dy = cy - ey;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const col = strokeCol || '#1e293b';
    const isMany = (card === 'n' || card === 'm');
    const withLeg = !!(opts && opts.leg);

    let d = isMany ? 1 : 10;

    if (isMany) {
      const toeDist = d + 1;
      const tipDist = d + 12;
      d = tipDist + 3;
    }

    if (part === 'mandatory') d += 8;
    else d += 15;

    const NS = 'http://www.w3.org/2000/svg';
    if (withLeg) {
      const leg = document.createElementNS(NS, 'line');
      leg.setAttribute('x1', ex);
      leg.setAttribute('y1', ey);
      leg.setAttribute('x2', ex + ux * d);
      leg.setAttribute('y2', ey + uy * d);
      leg.setAttribute('stroke', col);
      leg.setAttribute('stroke-width', '1.8');
      leg.setAttribute('stroke-linecap', 'butt');
      leg.style.pointerEvents = 'none';
      world.appendChild(leg);
    }

    d = isMany ? 1 : 10;

    if (isMany) {
      const toeDist = d + 1;
      const tipDist = d + 12;
      const toeX = ex + ux * toeDist;
      const toeY = ey + uy * toeDist;
      const tipX = ex + ux * tipDist;
      const tipY = ey + uy * tipDist;
      const spread = 8;

      const toes = [
        [toeX, toeY],
        [toeX + px * spread, toeY + py * spread],
        [toeX - px * spread, toeY - py * spread]
      ];
      toes.forEach(([tx, ty]) => {
        const l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', tipX);
        l.setAttribute('y1', tipY);
        l.setAttribute('x2', tx);
        l.setAttribute('y2', ty);
        l.setAttribute('stroke', col);
        l.setAttribute('stroke-width', '2.5');
        l.setAttribute('stroke-linecap', 'round');
        l.setAttribute('fill', 'none');
        l.style.pointerEvents = 'none';
        world.appendChild(l);
      });
      d = tipDist + 3;
    }

    if (part === 'mandatory') {
      const mx = ex + ux * (d + 3);
      const my = ey + uy * (d + 3);
      const half = 9;
      const bar = document.createElementNS(NS, 'line');
      bar.setAttribute('x1', mx - px * half);
      bar.setAttribute('y1', my - py * half);
      bar.setAttribute('x2', mx + px * half);
      bar.setAttribute('y2', my + py * half);
      bar.setAttribute('stroke', col);
      bar.setAttribute('stroke-width', '2.5');
      bar.setAttribute('stroke-linecap', 'round');
      bar.setAttribute('fill', 'none');
      bar.style.pointerEvents = 'none';
      world.appendChild(bar);
      d += 8;
    } else {
      const mx = ex + ux * (d + 6);
      const my = ey + uy * (d + 6);
      const circ = document.createElementNS(NS, 'circle');
      circ.setAttribute('cx', mx);
      circ.setAttribute('cy', my);
      circ.setAttribute('r', '5.5');
      circ.setAttribute('stroke', col);
      circ.setAttribute('stroke-width', '2.5');
      circ.setAttribute('fill', env.session.P.markerFill);
      circ.style.pointerEvents = 'none';
      world.appendChild(circ);
      d += 15;
    }
    return d;
  }

  return {
    render,
    appendDiamondLabel,
    KEY_ICON_HTML,
    withLightPalette,
    renderLogical,
    PAL_LIGHT,
    entityAttachPoint,
    appendKeyIcon,
    KEY_INDENT,
    currentTheme
  };
}

module.exports = { createSvg };
