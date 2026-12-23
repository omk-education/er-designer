'use strict';

const { isMN, fkHost } = require('./schema.cjs');

function createLayout(env) {
  // ─── Выравнивание и равномерное распределение сущностей ─
  function entitiesForLayout() {
    // Явный мультивыбор (≥2) — только выбранные; иначе все сущности
    const pool = env.session.state.entities.filter(e => env.geometry.isRelational() ? true : !e.shadow);
    const ids = (env.session.selectedIds && env.session.selectedIds.length >= 2)
      ? env.session.selectedIds.slice()
      : pool.map(e => e.id);
    return ids.map(id => env.geometry.findEntity(id)).filter(e => e && (env.geometry.isRelational() || !e.shadow));
  }

  /** Ромб по центру между сущностями (с разведением при нескольких связях) */
  function placeRelationship(r) {
    const left = env.geometry.findEntity(r.leftEntityId);
    const right = env.geometry.findEntity(r.rightEntityId);
    if (!left || !right) return;
    if (env.session.viewMode !== 'chen') {
      if (r.x == null || r.y == null || (r.x === 0 && r.y === 0)) {
        const ax = left.chenX != null ? left.chenX : left.x;
        const ay = left.chenY != null ? left.chenY : left.y;
        const bx = right.chenX != null ? right.chenX : right.x;
        const by = right.chenY != null ? right.chenY : right.y;
        r.x = (ax + bx) / 2 - env.session.DIAMOND_RX;
        r.y = (ay + by) / 2 - env.session.DIAMOND_RY;
      }
      return;
    }
    const { index, total } = env.geometry.relSiblingInfo(r);
    const diam = env.geometry.diamondCenter(left, right, index, total);
    r.x = diam.cx - env.session.DIAMOND_RX;
    r.y = diam.cy - env.session.DIAMOND_RY;
  }

  function realignRelationships(ents) {
    const ids = new Set(ents.map(e => e.id));
    env.session.state.relationships.forEach(r => {
      if (ids.has(r.leftEntityId) || ids.has(r.rightEntityId)) {
        placeRelationship(r);
      }
    });
  }

  /** Развести все пары, где между сущностями больше одной связи */
  function spreadAllMultiRelationships() {
    const seen = new Set();
    env.session.state.relationships.forEach(r => {
      const key = env.geometry.pairKey(r.leftEntityId, r.rightEntityId);
      if (seen.has(key)) return;
      seen.add(key);
      const { siblings, total } = env.geometry.relSiblingInfo(r);
      if (total > 1) siblings.forEach(placeRelationship);
    });
  }

  function alignEntities(mode) {
    const ents = entitiesForLayout();
    if (ents.length < 2) {
      env.dialogs.toast('Нужно минимум 2 сущности', 'error');
      return;
    }
    if (mode === 'left') {
      const x = Math.min(...ents.map(e => e.x));
      ents.forEach(e => { e.x = x; });
    } else if (mode === 'right') {
      const x = Math.max(...ents.map(e => e.x + env.geometry.entityWidth(e)));
      ents.forEach(e => { e.x = x - env.geometry.entityWidth(e); });
    } else if (mode === 'hcenter') {
      const cx = ents.reduce((s, e) => s + e.x + env.geometry.entityWidth(e) / 2, 0) / ents.length;
      ents.forEach(e => { e.x = cx - env.geometry.entityWidth(e) / 2; });
    } else if (mode === 'top') {
      const y = Math.min(...ents.map(e => e.y));
      ents.forEach(e => { e.y = y; });
    } else if (mode === 'bottom') {
      const y = Math.max(...ents.map(e => e.y + env.geometry.entityHeight(e)));
      ents.forEach(e => { e.y = y - env.geometry.entityHeight(e); });
    } else if (mode === 'vcenter') {
      const cy = ents.reduce((s, e) => s + e.y + env.geometry.entityHeight(e) / 2, 0) / ents.length;
      ents.forEach(e => { e.y = cy - env.geometry.entityHeight(e) / 2; });
    }
    realignRelationships(ents);
    env.projects.pushHistory();
    env.svg.render();
    env.dialogs.toast(`Выровнено: ${ents.length} сущн.` + (env.session.selectedIds.length >= 2 ? ' (выбор)' : ' (все)'));
  }

  function distributeEntities(axis) {
    const ents = entitiesForLayout();
    if (ents.length < 3) {
      env.dialogs.toast('Для распределения нужно минимум 3 сущности', 'error');
      return;
    }
    if (axis === 'h') {
      ents.sort((a, b) => a.x - b.x);
      const first = ents[0].x;
      const last = ents[ents.length - 1].x;
      const step = (last - first) / (ents.length - 1);
      ents.forEach((e, i) => { e.x = first + step * i; });
    } else {
      ents.sort((a, b) => a.y - b.y);
      const first = ents[0].y;
      const last = ents[ents.length - 1].y;
      const step = (last - first) / (ents.length - 1);
      ents.forEach((e, i) => { e.y = first + step * i; });
    }
    realignRelationships(ents);
    env.projects.pushHistory();
    env.svg.render();
    env.dialogs.toast(`Распределено: ${ents.length} сущн.` + (env.session.selectedIds.length >= 2 ? ' (выбор)' : ' (все)'));
  }

  // ═══ Авторасклад­ка (слои: «один» левее «многих») ═════════
  function autoLayout() {
    const onlySel = env.session.selectedIds.length >= 2;
    const nodes = env.session.state.entities.filter(e => (env.geometry.isRelational() || !e.shadow) && (!onlySel || env.session.selectedIds.includes(e.id)));
    if (nodes.length < 2) { env.dialogs.toast('Нужно минимум 2 сущности', 'error'); return; }
    const idx = new Map(nodes.map((e, i) => [e.id, i]));
    const edges = []; // [parent, child]
    const add = (p, c) => { if (idx.has(p) && idx.has(c) && p !== c) edges.push([idx.get(p), idx.get(c)]); };
    env.session.state.relationships.forEach(r => {
      if (isMN(r)) {
        const j = env.session.state.entities.find(e => e.shadow && e.relId === r.id);
        if (env.geometry.isRelational() && j) { add(r.leftEntityId, j.id); add(r.rightEntityId, j.id); }
        else add(r.leftEntityId, r.rightEntityId);
        return;
      }
      const h = fkHost(r);
      if (h) add(h.parentId, h.hostId);
    });
    // слои: самый длинный путь от источников, циклы ограничены числом вершин
    const n = nodes.length;
    const layer = new Array(n).fill(0);
    for (let it = 0; it < n; it++) {
      let changed = false;
      edges.forEach(([p, c]) => {
        if (layer[c] < layer[p] + 1 && layer[p] + 1 < n) { layer[c] = layer[p] + 1; changed = true; }
      });
      if (!changed) break;
    }
    // одиночные «многие» без родителей подтянуть ближе к соседям
    const L = Math.max(...layer) + 1;
    const cols = Array.from({ length: L }, () => []);
    nodes.forEach((e, i) => cols[layer[i]].push(i));
    cols.forEach(c => c.sort((a, b) => nodes[a].y - nodes[b].y));
    const pos = new Array(n).fill(0);
    const reindex = () => cols.forEach(c => c.forEach((v, k) => { pos[v] = k; }));
    reindex();
    const nb = Array.from({ length: n }, () => []);
    edges.forEach(([p, c]) => { nb[p].push(c); nb[c].push(p); });
    for (let sweep = 0; sweep < 6; sweep++) {
      cols.forEach(c => {
        const bary = new Map(c.map(v => {
          const ns = nb[v];
          return [v, ns.length ? ns.reduce((s, u) => s + pos[u], 0) / ns.length : pos[v]];
        }));
        c.sort((a, b) => bary.get(a) - bary.get(b));
      });
      reindex();
    }
    const chen = !env.geometry.isRelational();
    const gapX = chen ? 190 : 120;
    const gapY = chen ? 70 : 64;
    const minX0 = Math.min(...nodes.map(e => e.x));
    const minY0 = Math.min(...nodes.map(e => e.y));
    const colW = cols.map(c => Math.max(...c.map(v => env.geometry.entityWidth(nodes[v]))));
    const colH = cols.map(c => c.reduce((s, v) => s + env.geometry.entityHeight(nodes[v]), 0) + (c.length - 1) * gapY);
    const maxH = Math.max(...colH);
    let x = onlySel ? minX0 : 60;
    const y0 = onlySel ? minY0 : 60 + (chen ? 0 : 20);
    cols.forEach((c, li) => {
      let y = y0 + (maxH - colH[li]) / 2;
      c.forEach(v => {
        const e = nodes[v];
        e.x = x + (colW[li] - env.geometry.entityWidth(e)) / 2;
        e.y = y;
        if (env.pointer.snapOn()) { e.x = env.pointer.snapV(e.x); e.y = env.pointer.snapV(e.y); }
        y += env.geometry.entityHeight(e) + gapY;
      });
      x += colW[li] + gapX;
    });
    env.session.state.relationships.forEach(r => { r.x = null; r.y = null; });
    env.session.state.relationships.forEach(placeRelationship);
    env.projects.pushHistory();
    env.svg.render();
    if (!onlySel) env.viewport.zoomFit();
    env.dialogs.toast(onlySel ? 'Выбранные сущности разложены' : 'Схема разложена: связи «1» слева, «многие» справа. Ctrl+Z — вернуть');
  }

  return { placeRelationship, autoLayout, spreadAllMultiRelationships, alignEntities, distributeEntities };
}

module.exports = { createLayout };
