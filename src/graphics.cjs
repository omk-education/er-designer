'use strict';

function createGraphics(env) {
  // ─── Экспорт: полная схема и пара сущностей (PNG/SVG) ───
  function getContentBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    env.session.state.entities.forEach(e => {
      if (!env.geometry.isRelational() && e.shadow) return;
      minX = Math.min(minX, e.x); minY = Math.min(minY, e.y - (env.geometry.isRelational() ? 20 : 0));
      maxX = Math.max(maxX, e.x + env.geometry.entityWidth(e)); maxY = Math.max(maxY, e.y + env.geometry.entityHeight(e));
    });
    env.session.state.relationships.forEach(r => {
      if (env.geometry.isRelational()) return;
      if (r.x != null) {
        minX = Math.min(minX, r.x - 10); minY = Math.min(minY, r.y - 10);
        maxX = Math.max(maxX, r.x + env.session.DIAMOND_RX * 2 + 10); maxY = Math.max(maxY, r.y + env.session.DIAMOND_RY * 2 + 10);
      }
    });
    if (!isFinite(minX)) return null;
    return { minX, minY, maxX, maxY };
  }

  /** Build a self-contained light-theme SVG string for export */
  function buildLogicalExportSVG() {
    const bounds = getContentBounds();
    if (!bounds) return null;
    const pad = 48;
    const w = bounds.maxX - bounds.minX + pad * 2;
    const h = bounds.maxY - bounds.minY + pad * 2;
    const ox = bounds.minX - pad;
    const oy = bounds.minY - pad;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('xmlns', NS);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `translate(${-ox},${-oy})`);
    svg.appendChild(g);
    env.svg.withLightPalette(() => env.svg.renderLogical(g, true));
    return { svg, w, h };
  }

  function buildExportSVG() {
    if (env.session.P !== env.svg.PAL_LIGHT) return env.svg.withLightPalette(buildExportSVG);
    if (env.geometry.isRelational()) return buildLogicalExportSVG();
    const bounds = getContentBounds();
    if (!bounds) return null;
    const pad = 48;
    const w = bounds.maxX - bounds.minX + pad * 2;
    const h = bounds.maxY - bounds.minY + pad * 2;
    const ox = bounds.minX - pad;
    const oy = bounds.minY - pad;

    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('xmlns', NS);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    // White background
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    const g = document.createElementNS(NS, 'g');
    g.setAttribute('transform', `translate(${-ox},${-oy})`);
    svg.appendChild(g);

    const LINE = '#1e293b';
    const ENTITY_FILL = '#f8fafc';
    const ENTITY_STROKE = '#1e293b';
    const TITLE_FILL = '#e2e8f0';
    const DIAMOND_FILL = '#fff7ed';
    const DIAMOND_STROKE = '#c2410c';
    const TEXT = '#0f172a';
    const PK = '#b45309';

    const exportAttachMap = env.geometry.computeAttachmentMap();

    // Relationships
    env.session.state.relationships.forEach(rel => {
      const left = env.geometry.findEntity(rel.leftEntityId);
      const right = env.geometry.findEntity(rel.rightEntityId);
      if (!left || !right) return;
      const { index, total } = env.geometry.relSiblingInfo(rel);
      const diamPos = env.geometry.diamondCenter(left, right, index, total);
      if (total > 1 || rel.x == null || rel.y == null) {
        rel.x = diamPos.cx - env.session.DIAMOND_RX;
        rel.y = diamPos.cy - env.session.DIAMOND_RY;
      }
      const cx = rel.x + env.session.DIAMOND_RX;
      const cy = rel.y + env.session.DIAMOND_RY;
      const att = exportAttachMap[rel.id] || {};
      const la = att.leftAttach || env.svg.entityAttachPoint(left, right);
      const ra = att.rightAttach || env.svg.entityAttachPoint(right, left);

      // lines
      [[la.x, la.y, cx, cy], [cx, cy, ra.x, ra.y]].forEach(([x1, y1, x2, y2]) => {
        const line = document.createElementNS(NS, 'line');
        line.setAttribute('x1', x1); line.setAttribute('y1', y1);
        line.setAttribute('x2', x2); line.setAttribute('y2', y2);
        line.setAttribute('stroke', LINE); line.setAttribute('stroke-width', '2');
        line.setAttribute('fill', 'none');
        g.appendChild(line);
      });

      // endpoint markers (light theme)
      drawExportMarkers(g, NS, la.x, la.y, cx, cy, rel.leftCardinality, rel.leftParticipation, LINE);
      drawExportMarkers(g, NS, ra.x, ra.y, cx, cy, rel.rightCardinality, rel.rightParticipation, LINE);

      // diamond (увеличенный) + подпись с переносом
      const diamEl = document.createElementNS(NS, 'polygon');
      diamEl.setAttribute('points', `${cx},${cy - env.session.DIAMOND_RY} ${cx + env.session.DIAMOND_RX},${cy} ${cx},${cy + env.session.DIAMOND_RY} ${cx - env.session.DIAMOND_RX},${cy}`);
      diamEl.setAttribute('fill', DIAMOND_FILL);
      diamEl.setAttribute('stroke', DIAMOND_STROKE);
      diamEl.setAttribute('stroke-width', '2');
      g.appendChild(diamEl);

      env.svg.appendDiamondLabel(g, NS, cx, cy, rel.name || 'Связь', {
        fill: DIAMOND_STROKE, fontSize: 11, fontWeight: '700',
        fontFamily: 'Segoe UI, Arial, sans-serif'
      });
    });

    // Entities
    env.session.state.entities.forEach(ent => {
      if (ent.shadow) return;
      const eh = env.geometry.entityHeight(ent);
      const ew = env.geometry.entityWidth(ent);
      const rect = document.createElementNS(NS, 'rect');
      rect.setAttribute('x', ent.x); rect.setAttribute('y', ent.y);
      rect.setAttribute('width', ew); rect.setAttribute('height', eh);
      rect.setAttribute('fill', '#ffffff');
      rect.setAttribute('stroke', 'none');
      g.appendChild(rect);

      const titleBg = document.createElementNS(NS, 'rect');
      titleBg.setAttribute('x', ent.x); titleBg.setAttribute('y', ent.y);
      titleBg.setAttribute('width', ew); titleBg.setAttribute('height', env.session.TITLE_H);
      titleBg.setAttribute('fill', TITLE_FILL);
      g.appendChild(titleBg);

      const sep = document.createElementNS(NS, 'line');
      sep.setAttribute('x1', ent.x); sep.setAttribute('y1', ent.y + env.session.TITLE_H);
      sep.setAttribute('x2', ent.x + ew); sep.setAttribute('y2', ent.y + env.session.TITLE_H);
      sep.setAttribute('stroke', ENTITY_STROKE); sep.setAttribute('stroke-width', '1');
      g.appendChild(sep);

      const border = document.createElementNS(NS, 'rect');
      border.setAttribute('x', ent.x); border.setAttribute('y', ent.y);
      border.setAttribute('width', ew); border.setAttribute('height', eh);
      border.setAttribute('fill', 'none');
      border.setAttribute('stroke', ENTITY_STROKE);
      border.setAttribute('stroke-width', '2');
      g.appendChild(border);

      const title = document.createElementNS(NS, 'text');
      title.setAttribute('x', ent.x + ew / 2); title.setAttribute('y', ent.y + 19);
      title.setAttribute('text-anchor', 'middle');
      title.setAttribute('fill', TEXT);
      title.setAttribute('font-size', '13'); title.setAttribute('font-weight', '700');
      title.setAttribute('font-family', 'Segoe UI, Arial, sans-serif');
      title.textContent = ent.name || 'Сущность';
      g.appendChild(title);

      env.geometry.shownAttributes(ent).forEach((attr, i) => {
        const ay = ent.y + env.session.TITLE_H + 4 + i * env.session.ATTR_H + 14;
        const t = document.createElementNS(NS, 'text');
        if (attr.isPK) env.svg.appendKeyIcon(g, ent.x + 12, ay - 4, PK, false);
        t.setAttribute('x', ent.x + 12 + env.svg.KEY_INDENT); t.setAttribute('y', ay);
        t.setAttribute('fill', attr.isPK ? PK : TEXT);
        t.setAttribute('font-size', '13');
        t.setAttribute('font-weight', attr.isPK ? '700' : '400');
        t.setAttribute('font-family', 'Segoe UI, Arial, sans-serif');
        t.textContent = attr.name || 'атрибут';
        g.appendChild(t);
      });
    });

    return { svg, w, h };
  }

  function drawExportMarkers(parent, NS, ex, ey, cx, cy, card, part, col) {
    const dx = cx - ex, dy = cy - ey;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len, uy = dy / len;
    const px = -uy, py = ux;
    const isMany = (card === 'n' || card === 'm');
    // стартовый отступ от границы сущности (лапки ближе к сущности)
    let d = isMany ? 1 : 10;

    // 1. Воронья лапа (многие) — ближе к сущности
    if (isMany) {
      const toeDist = d + 1, tipDist = d + 12;
      const toeX = ex + ux * toeDist, toeY = ey + uy * toeDist;
      const tipX = ex + ux * tipDist, tipY = ey + uy * tipDist;
      const spread = 8;
      [[toeX, toeY], [toeX + px * spread, toeY + py * spread], [toeX - px * spread, toeY - py * spread]].forEach(([tx, ty]) => {
        const l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', tipX); l.setAttribute('y1', tipY);
        l.setAttribute('x2', tx); l.setAttribute('y2', ty);
        l.setAttribute('stroke', col); l.setAttribute('stroke-width', '2.5');
        l.setAttribute('stroke-linecap', 'round'); l.setAttribute('fill', 'none');
        parent.appendChild(l);
      });
      d = tipDist + 3;
    }

    // 2. O / | — для многих дальше от сущности
    if (part === 'mandatory') {
      const mx = ex + ux * (d + 3), my = ey + uy * (d + 3);
      const half = 9;
      const bar = document.createElementNS(NS, 'line');
      bar.setAttribute('x1', mx - px * half); bar.setAttribute('y1', my - py * half);
      bar.setAttribute('x2', mx + px * half); bar.setAttribute('y2', my + py * half);
      bar.setAttribute('stroke', col); bar.setAttribute('stroke-width', '2.5');
      bar.setAttribute('stroke-linecap', 'round'); bar.setAttribute('fill', 'none');
      parent.appendChild(bar);
      d += 8;
    } else {
      const mx = ex + ux * (d + 6), my = ey + uy * (d + 6);
      const circ = document.createElementNS(NS, 'circle');
      circ.setAttribute('cx', mx); circ.setAttribute('cy', my);
      circ.setAttribute('r', '5.5');
      circ.setAttribute('stroke', col); circ.setAttribute('stroke-width', '2.5');
      circ.setAttribute('fill', '#ffffff');
      parent.appendChild(circ);
      d += 15;
    }
  }

  function downloadSvgResult(result, filename, okMsg) {
    const data = new XMLSerializer().serializeToString(result.svg);
    const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    env.dialogs.toast(okMsg, 'success');
  }

  function downloadPngResult(result, filename, okMsg) {
    const data = new XMLSerializer().serializeToString(result.svg);
    const img = new Image();
    const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = result.w * scale;
      canvas.height = result.h * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(b => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = filename;
        a.click();
        URL.revokeObjectURL(a.href);
        env.dialogs.toast(okMsg, 'success');
      }, 'image/png');
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      env.dialogs.toast('Ошибка экспорта PNG', 'error');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function exportSVG() {
    const result = env.author.stampAuthor(buildExportSVG());
    env.author.authorLog('экспорт схемы SVG (' + env.geometry.modeLabel(env.session.viewMode) + ')');
    if (!result) { env.dialogs.toast('Нет объектов для экспорта', 'error'); return; }
    downloadSvgResult(result, 'er-diagram.svg', 'SVG экспортирован');
  }

  function exportPNG() {
    const result = env.author.stampAuthor(buildExportSVG());
    env.author.authorLog('экспорт схемы PNG (' + env.geometry.modeLabel(env.session.viewMode) + ')');
    if (!result) { env.dialogs.toast('Нет объектов для экспорта', 'error'); return; }
    downloadPngResult(result, 'er-diagram.png', 'PNG экспортирован');
  }

  /** Две выбранные сущности + связи между ними, горизонтальная раскладка */
  function getSelectedPair() {
    if (!env.session.selectedIds || env.session.selectedIds.length !== 2) return null;
    const e1 = env.geometry.findEntity(env.session.selectedIds[0]);
    const e2 = env.geometry.findEntity(env.session.selectedIds[1]);
    if (!e1 || !e2) return null;
    const rels = env.session.state.relationships.filter(r =>
      env.geometry.pairKey(r.leftEntityId, r.rightEntityId) === env.geometry.pairKey(e1.id, e2.id)
    );
    return { e1, e2, rels };
  }

  function orderPairForExport(e1, e2, rel) {
    if (!rel || rel.type === 'm:n') {
      return [e1, e2].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''), 'ru') || a.id.localeCompare(b.id)
      );
    }
    // 1:n / n:1 — сначала сторона с кардинальностью 1
    const leftIsOne = rel.leftCardinality === '1';
    const rightIsOne = rel.rightCardinality === '1';
    const leftEnt = env.geometry.findEntity(rel.leftEntityId);
    const rightEnt = env.geometry.findEntity(rel.rightEntityId);
    if (leftIsOne && !rightIsOne) return [leftEnt, rightEnt];
    if (rightIsOne && !leftIsOne) return [rightEnt, leftEnt];
    if (rel.type === '1:n') return [leftEnt, rightEnt];
    if (rel.type === 'n:1') return [rightEnt, leftEnt];
    return [e1, e2];
  }

  /** Выбор связи между парой: если одна — она, если несколько — модальный список */
  async function pickPairRelationship(rels) {
    if (!rels.length) {
      env.dialogs.toast('Между выбранными сущностями нет связи', 'error');
      return null;
    }
    if (rels.length === 1) return rels[0];
    const options = rels.map((r, i) => {
      const label = `${r.name || 'Связь'} — ${r.type} (${r.leftCardinality}/${r.rightCardinality})`;
      return `<option value="${i}">${env.dialogs.esc(label)}</option>`;
    }).join('');
    const idx = await env.dialogs.showModal({
      title: 'Выбор связи для экспорта',
      bodyHtml: `
    <div class="form-group">
      <label for="modal-rel-select">Связь</label>
      <select id="modal-rel-select">${options}</select>
      <div class="modal-hint">Между выбранными сущностями несколько связей. Выберите нужную из списка.</div>
    </div>`,
      focusSelector: '#modal-rel-select',
      onOk: () => {
        const v = parseInt(env.dialogs.$('#modal-rel-select').value, 10);
        if (isNaN(v) || v < 0 || v >= rels.length) {
          env.dialogs.toast('Выберите связь из списка', 'error');
          return false;
        }
        return v;
      }
    });
    if (idx === null || idx === undefined) return null;
    return rels[idx];
  }

  /** Экспорт: только 2 сущности + одна выбранная связь, горизонтально */
  function buildPairExportSVG(rel) {
    const pair = getSelectedPair();
    if (!pair || !rel) return null;
    const { e1, e2 } = pair;
    const [leftEnt, rightEnt] = orderPairForExport(e1, e2, rel);

    const NS = 'http://www.w3.org/2000/svg';
    const LINE = '#1e293b';
    const TITLE_FILL = '#e2e8f0';
    const DIAMOND_FILL = '#fff7ed';
    const DIAMOND_STROKE = '#c2410c';
    const TEXT = '#0f172a';
    const PK = '#b45309';
    const pad = 48;
    const gap = 300; // больше места: ромб + маркеры не сливаются с сущностями
    const lh = env.geometry.entityHeight(leftEnt);
    const rh = env.geometry.entityHeight(rightEnt);
    const lw = env.geometry.entityWidth(leftEnt);
    const rw = env.geometry.entityWidth(rightEnt);
    const contentH = Math.max(lh, rh, 80);
    const w = pad * 2 + lw + rw + gap;
    const h = pad * 2 + contentH;

    const leftX = pad;
    const rightX = pad + lw + gap;
    const leftY = pad + (contentH - lh) / 2;
    const rightY = pad + (contentH - rh) / 2;
    const midX = pad + lw + gap / 2;
    const midY = pad + contentH / 2;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('xmlns', NS);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    const g = document.createElementNS(NS, 'g');
    svg.appendChild(g);

    function drawEnt(ent, x, y) {
      const eh = env.geometry.entityHeight(ent);
      const ew = env.geometry.entityWidth(ent);
      const body = document.createElementNS(NS, 'rect');
      body.setAttribute('x', x); body.setAttribute('y', y);
      body.setAttribute('width', ew); body.setAttribute('height', eh);
      body.setAttribute('fill', '#ffffff'); body.setAttribute('stroke', 'none');
      g.appendChild(body);
      const titleBg = document.createElementNS(NS, 'rect');
      titleBg.setAttribute('x', x); titleBg.setAttribute('y', y);
      titleBg.setAttribute('width', ew); titleBg.setAttribute('height', env.session.TITLE_H);
      titleBg.setAttribute('fill', TITLE_FILL);
      g.appendChild(titleBg);
      const sep = document.createElementNS(NS, 'line');
      sep.setAttribute('x1', x); sep.setAttribute('y1', y + env.session.TITLE_H);
      sep.setAttribute('x2', x + ew); sep.setAttribute('y2', y + env.session.TITLE_H);
      sep.setAttribute('stroke', LINE); sep.setAttribute('stroke-width', '1');
      g.appendChild(sep);
      const border = document.createElementNS(NS, 'rect');
      border.setAttribute('x', x); border.setAttribute('y', y);
      border.setAttribute('width', ew); border.setAttribute('height', eh);
      border.setAttribute('fill', 'none'); border.setAttribute('stroke', LINE);
      border.setAttribute('stroke-width', '2');
      g.appendChild(border);
      const title = document.createElementNS(NS, 'text');
      title.setAttribute('x', x + ew / 2); title.setAttribute('y', y + 19);
      title.setAttribute('text-anchor', 'middle');
      title.setAttribute('fill', TEXT);
      title.setAttribute('font-size', '13'); title.setAttribute('font-weight', '700');
      title.setAttribute('font-family', 'Segoe UI, Arial, sans-serif');
      title.textContent = ent.name || 'Сущность';
      g.appendChild(title);
      env.geometry.shownAttributes(ent).forEach((attr, i) => {
        const ay = y + env.session.TITLE_H + 4 + i * env.session.ATTR_H + 14;
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', x + 12); t.setAttribute('y', ay);
        t.setAttribute('fill', attr.isPK ? PK : TEXT);
        t.setAttribute('font-size', '13');
        t.setAttribute('font-weight', attr.isPK ? '700' : '400');
        t.setAttribute('font-family', 'Segoe UI, Arial, sans-serif');
        // без префикса «PK», ключ подчёркнут
        t.textContent = attr.name || 'атрибут';
        g.appendChild(t);
        if (attr.isPK) {
          const ul = document.createElementNS(NS, 'line');
          const label = attr.name || 'атрибут';
          ul.setAttribute('x1', x + 12);
          ul.setAttribute('y1', ay + 2);
          ul.setAttribute('x2', x + 12 + Math.min(140, Math.max(24, label.length * 7)));
          ul.setAttribute('y2', ay + 2);
          ul.setAttribute('stroke', PK);
          ul.setAttribute('stroke-width', '1.2');
          g.appendChild(ul);
        }
      });
      if (!env.geometry.shownAttributes(ent).length) {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', x + 12); t.setAttribute('y', y + env.session.TITLE_H + 18);
        t.setAttribute('fill', '#64748b'); t.setAttribute('font-size', '12');
        t.setAttribute('font-family', 'Segoe UI, Arial, sans-serif');
        t.textContent = '(нет атрибутов)';
        g.appendChild(t);
      }
    }

    // Одна выбранная связь — горизонтально по центру
    const cy = midY;
    const la = { x: leftX + lw, y: leftY + lh / 2 };
    const ra = { x: rightX, y: rightY + rh / 2 };
    const cx = midX;

    let leftCard, leftPart, rightCard, rightPart;
    if (rel.leftEntityId === leftEnt.id) {
      leftCard = rel.leftCardinality; leftPart = rel.leftParticipation;
      rightCard = rel.rightCardinality; rightPart = rel.rightParticipation;
    } else {
      leftCard = rel.rightCardinality; leftPart = rel.rightParticipation;
      rightCard = rel.leftCardinality; rightPart = rel.leftParticipation;
    }

    [[la.x, la.y, cx, cy], [cx, cy, ra.x, ra.y]].forEach(([x1, y1, x2, y2]) => {
      const line = document.createElementNS(NS, 'line');
      line.setAttribute('x1', x1); line.setAttribute('y1', y1);
      line.setAttribute('x2', x2); line.setAttribute('y2', y2);
      line.setAttribute('stroke', LINE); line.setAttribute('stroke-width', '2');
      line.setAttribute('fill', 'none');
      g.appendChild(line);
    });

    drawExportMarkers(g, NS, la.x, la.y, cx, cy, leftCard, leftPart, LINE);
    drawExportMarkers(g, NS, ra.x, ra.y, cx, cy, rightCard, rightPart, LINE);

    const diamEl = document.createElementNS(NS, 'polygon');
    diamEl.setAttribute('points', `${cx},${cy - env.session.DIAMOND_RY} ${cx + env.session.DIAMOND_RX},${cy} ${cx},${cy + env.session.DIAMOND_RY} ${cx - env.session.DIAMOND_RX},${cy}`);
    diamEl.setAttribute('fill', DIAMOND_FILL);
    diamEl.setAttribute('stroke', DIAMOND_STROKE);
    diamEl.setAttribute('stroke-width', '2');
    g.appendChild(diamEl);

    env.svg.appendDiamondLabel(g, NS, cx, cy, rel.name || 'Связь', {
      fill: DIAMOND_STROKE, fontSize: 11, fontWeight: '700',
      fontFamily: 'Segoe UI, Arial, sans-serif'
    });

    drawEnt(leftEnt, leftX, leftY);
    drawEnt(rightEnt, rightX, rightY);

    return { svg, w, h, relName: rel.name || 'Связь' };
  }

  async function runPairExport(format) {
    if (env.geometry.isRelational()) {
      env.dialogs.toast('Экспорт пары сущностей доступен в инфологической модели. Схему целиком экспортируйте кнопками PNG/SVG.', 'error');
      return;
    }
    // Вариант A: выбрана одна связь → берём её и две сущности по концам
    let e1, e2, rel;

    const pickedRels = (env.session.selectedRelIds || [])
      .map(id => env.geometry.findRel(id))
      .filter(Boolean);

    if (pickedRels.length === 1 && env.session.selectedIds.length === 0) {
      rel = pickedRels[0];
      e1 = env.geometry.findEntity(rel.leftEntityId);
      e2 = env.geometry.findEntity(rel.rightEntityId);
      if (!e1 || !e2) {
        env.dialogs.toast('Связь ссылается на отсутствующие сущности', 'error');
        return;
      }
    } else {
      // Вариант B: ровно 2 сущности (+ опционально выделенная связь)
      if (!env.session.selectedIds || env.session.selectedIds.length !== 2) {
        env.dialogs.toast('Выберите 2 сущности и связь (Shift+клик) или одну связь', 'error');
        return;
      }
      e1 = env.geometry.findEntity(env.session.selectedIds[0]);
      e2 = env.geometry.findEntity(env.session.selectedIds[1]);
      if (!e1 || !e2) {
        env.dialogs.toast('Не удалось определить выбранные сущности', 'error');
        return;
      }
      const pairKeyVal = env.geometry.pairKey(e1.id, e2.id);
      const between = env.session.state.relationships.filter(r =>
        env.geometry.pairKey(r.leftEntityId, r.rightEntityId) === pairKeyVal
      );
      if (!between.length) {
        env.dialogs.toast('Между выбранными сущностями нет связи', 'error');
        return;
      }
      const selectedBetween = pickedRels.filter(r =>
        env.geometry.pairKey(r.leftEntityId, r.rightEntityId) === pairKeyVal
      );
      if (selectedBetween.length === 1) {
        rel = selectedBetween[0];
      } else if (selectedBetween.length > 1) {
        rel = await pickPairRelationship(selectedBetween);
      } else {
        rel = await pickPairRelationship(between);
      }
      if (!rel) return;
    }

    // временно подставить selectedIds для buildPairExportSVG / getSelectedPair
    const prevIds = env.session.selectedIds.slice();
    env.session.selectedIds = [e1.id, e2.id];
    const result = buildPairExportSVG(rel);
    env.session.selectedIds = prevIds;
    if (!result) return;

    const n1 = e1.name || 'ent1';
    const n2 = e2.name || 'ent2';
    const rn = (rel.name || 'rel').replace(/[\\/:*?"<>|]/g, '_');
    const base = `er-pair-${n1}-${rn}-${n2}`;
    if (format === 'svg') {
      downloadSvgResult(result, base + '.svg', 'SVG: «' + n1 + '» — «' + (rel.name || '') + '» — «' + n2 + '»');
    } else {
      downloadPngResult(result, base + '.png', 'PNG: «' + n1 + '» — «' + (rel.name || '') + '» — «' + n2 + '»');
    }
  }

  function exportPairSVG() { runPairExport('svg'); }
  function exportPairPNG() { runPairExport('png'); }

  return { getContentBounds, drawExportMarkers, runPairExport, exportSVG, exportPNG, exportPairPNG, exportPairSVG };
}

module.exports = { createGraphics };
