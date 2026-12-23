'use strict';

const { guessTypeName, enumList, isKeyAttr, referencedKey } = require('./schema.cjs');

function createGeometry(env) {
  function isRelational() {
    return env.session.viewMode === 'logical' || env.session.viewMode === 'physical';
  }

  function widthFor(mode) {
    if (mode === 'physical') return env.session.ENTITY_W_PHYSICAL;
    if (mode === 'logical') return env.session.ENTITY_W_LOGICAL;
    return env.session.ENTITY_W_CHEN;
  }

  function widthSlot(mode) {
    if (mode === 'physical') return 'physW';
    if (mode === 'logical') return 'logW';
    return 'chenW';
  }

  function entityWidth(ent, mode) {
    const m = mode || env.session.viewMode;
    const raw = ent && Number(ent[widthSlot(m)]);
    if (raw >= 120 && raw <= 640) return raw;
    return widthFor(m);
  }

  function setEntityWidth(ent, value) {
    const n = Math.max(120, Math.min(640, Math.round(Number(value) || widthFor(env.session.viewMode))));
    ent[widthSlot(env.session.viewMode)] = n;
    return n;
  }

  function parentPk(attr) {
    if (!attr || !attr.isFK || !attr.refEntityId) return null;
    const parent = findEntity(attr.refEntityId);
    return referencedKey(parent, attr);
  }

  function resolvedType(attr) {
    if (attr.isFK) {
      const pk = parentPk(attr);
      if (pk) return pk.dataType || 'INTEGER';
      return attr.dataType || 'INTEGER';
    }
    if (attr.dataType) return attr.dataType;
    if (attr.isPK) return 'INTEGER';
    return guessTypeName(attr.name);
  }

  function resolvedLength(attr) {
    if (attr.isFK) {
      const pk = parentPk(attr);
      if (pk && pk.length) return Number(pk.length) || 255;
    }
    if (attr.length) return Number(attr.length) || 255;
    return 255;
  }

  function typeSpec(attr) {
    const t = resolvedType(attr);
    if (t === 'VARCHAR') return 'VARCHAR(' + resolvedLength(attr) + ')';
    if (t === 'ENUM') {
      const vals = enumList(parentPk(attr) || attr);
      return vals.length ? "ENUM('" + vals.join("','") + "')" : 'ENUM';
    }
    return t;
  }

  function physicalText(attr) {
    const nn = (attr.isPK || attr.notNull) ? 'NOT NULL' : 'NULL';
    const extra = [];
    if (attr.autoInc && resolvedType(attr) === 'INTEGER' && !attr.isFK) extra.push('AUTO_INCREMENT');
    if (attr.unique) extra.push('UNIQUE');
    const spec = resolvedType(attr) === 'ENUM' ? 'ENUM' : typeSpec(attr);
    return (attr.name || 'атрибут') + ': ' + spec + ' ' + nn + (extra.length ? ' ' + extra.join(' ') : '') + (attr.isFK ? ' (FK)' : '');
  }

  /** Над чертой: в инфологической — собственные ключи, в остальных — любой PK (в т. ч. FK составного ключа связки) */
  function inKeyBlock(a, mode) {
    return (mode || env.session.viewMode) === 'chen' ? isKeyAttr(a) : !!(a && a.isPK);
  }

  /** Атрибуты схемы: инфологическая — только ключи, остальные режимы — ключи, затем свои, затем FK */
  function attrsForMode(ent, mode) {
    const attrs = (ent && ent.attributes) || [];
    if (mode === 'chen') return attrs.filter(isKeyAttr);
    const pk = attrs.filter(isKeyAttr).concat(attrs.filter(a => a.isPK && a.isFK));
    const mid = attrs.filter(a => !a.isPK && !a.isFK);
    const fk = attrs.filter(a => a.isFK && !a.isPK);
    return pk.concat(mid, fk);
  }

  function shownAttributes(ent) {
    return attrsForMode(ent, env.session.viewMode);
  }

  function boxHeight(ent, mode) {
    const attrs = attrsForMode(ent, mode);
    if (mode === 'chen') return env.session.TITLE_H + Math.max(1, attrs.length) * env.session.ATTR_H + 8;
    const pkCount = attrs.filter(a => inKeyBlock(a, mode)).length;
    const rest = attrs.length - pkCount;
    if (!pkCount) return 8 + Math.max(rest, 1) * env.session.ATTR_H + 6;
    return 6 + pkCount * env.session.ATTR_H + 8 + Math.max(rest, 1) * env.session.ATTR_H + 4;
  }

  function entityHeight(ent) {
    return boxHeight(ent, env.session.viewMode);
  }

  function centerOf(ent) {
    const rel = isRelational();
    const x = rel ? ent.x : (ent.logX != null ? ent.logX : ent.x);
    const y = rel ? ent.y : (ent.logY != null ? ent.logY : ent.y);
    const w = rel ? env.session.ENTITY_W : env.session.ENTITY_W_LOGICAL;
    return { x: x + w / 2, y: y + Math.max(entityHeight(ent), 80) / 2 };
  }

  function slotOf(mode) {
    if (mode === 'physical') return ['physX', 'physY'];
    if (mode === 'logical') return ['logX', 'logY'];
    return ['chenX', 'chenY'];
  }

  /** Текущие координаты пишутся только в слот активного режима. */
  function captureLayout() {
    const [kx, ky] = slotOf(env.session.viewMode);
    env.session.state.entities.forEach(e => {
      if (env.session.viewMode === 'chen' && e.shadow) return;
      e[kx] = e.x;
      e[ky] = e.y;
    });
  }

  function applyLayout(mode) {
    const [kx, ky] = slotOf(mode);
    env.session.state.entities.forEach(e => {
      if (mode === 'chen' && e.shadow) return;
      if (e[kx] != null && e[ky] != null) {
        e.x = e[kx];
        e.y = e[ky];
      }
    });
  }

  function pointOf(ent, mode) {
    if (!ent) return null;
    if (mode === env.session.viewMode && !(mode === 'chen' && ent.shadow)) return { x: ent.x, y: ent.y };
    const [kx, ky] = slotOf(mode);
    if (ent[kx] != null && ent[ky] != null) return { x: ent[kx], y: ent[ky] };
    return null;
  }

  function heightForMode(ent, mode) {
    return boxHeight(ent, mode);
  }

  function sourcePoint(ent, targetMode) {
    const order = targetMode === 'physical' ? ['logical', 'chen']
      : targetMode === 'logical' ? ['chen', 'physical']
        : ['logical', 'physical'];
    for (let i = 0; i < order.length; i++) {
      const p = pointOf(ent, order[i]);
      if (p) return p;
    }
    return { x: ent.x, y: ent.y };
  }

  /** Раздвигает только новые фигуры, уже расставленные не трогает. */
  function relaxPositions(entries, width) {
    const gap = 28;
    for (let pass = 0; pass < 16; pass++) {
      let moved = false;
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const a = entries[i];
          const b = entries[j];
          const ox = Math.min(a.x + width + gap, b.x + width + gap) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h + gap, b.y + b.h + gap) - Math.max(a.y, b.y);
          if (ox <= 0 || oy <= 0 || (a.fixed && b.fixed)) continue;
          const alongX = ox <= oy;
          const sign = alongX
            ? (Math.sign((b.x + width / 2) - (a.x + width / 2)) || 1)
            : (Math.sign((b.y + b.h / 2) - (a.y + a.h / 2)) || 1);
          const dist = alongX ? ox : oy;
          const nudge = (ent, dir) => {
            if (ent.fixed) return;
            if (alongX) ent.x += dir;
            else ent.y += dir;
          };
          if (a.fixed) nudge(b, sign * dist);
          else if (b.fixed) nudge(a, -sign * dist);
          else { nudge(a, -sign * dist / 2); nudge(b, sign * dist / 2); }
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function ensureLayout(mode) {
    const [kx, ky] = slotOf(mode);
    const list = env.session.state.entities.filter(e => mode === 'chen' ? !e.shadow : true);
    if (!list.some(e => e[kx] == null || e[ky] == null)) return;
    const entries = list.map(e => {
      const known = e[kx] != null && e[ky] != null;
      const p = known ? { x: e[kx], y: e[ky] } : sourcePoint(e, mode);
      return { e, x: p.x, y: p.y, h: heightForMode(e, mode), fixed: known };
    });
    relaxPositions(entries, widthFor(mode));
    entries.forEach(p => {
      if (p.fixed) return;
      p.e[kx] = p.x;
      p.e[ky] = p.y;
    });
  }

  function junctionPoint(left, right, mode) {
    const lp = pointOf(left, mode);
    const rp = pointOf(right, mode);
    if (!lp || !rp) return null;
    const w = widthFor(mode);
    const lc = { x: lp.x + w / 2, y: lp.y + heightForMode(left, mode) / 2 };
    const rc = { x: rp.x + w / 2, y: rp.y + heightForMode(right, mode) / 2 };
    const dx = rc.x - lc.x;
    const dy = rc.y - lc.y;
    const len = Math.hypot(dx, dy) || 1;
    return {
      x: (lc.x + rc.x) / 2 + (-dy / len) * 110 - w / 2,
      y: (lc.y + rc.y) / 2 + (dx / len) * 110 - 40
    };
  }

  function applyViewFromState() {
    env.session.viewMode = env.session.state.viewMode === 'physical' ? 'physical'
      : env.session.state.viewMode === 'logical' ? 'logical' : 'chen';
    env.session.ENTITY_W = widthFor(env.session.viewMode);
    captureLayout();
  }

  function setViewMode(mode) {
    if (mode !== 'chen' && mode !== 'logical' && mode !== 'physical') return;
    if (mode === env.session.viewMode) return;
    env.core.syncModel();
    captureLayout();
    env.session.viewMode = mode;
    env.session.state.viewMode = mode;
    env.session.ENTITY_W = widthFor(mode);
    ensureLayout(mode);
    applyLayout(mode);
    env.session.selectedId = null;
    env.session.selectedType = null;
    env.session.selectedIds = [];
    env.session.selectedRelIds = [];
    env.session.connectFrom = null;
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast(mode === 'physical'
      ? 'Физическая модель. Расположение запоминается отдельно от логической.'
      : mode === 'logical'
        ? 'Логическая модель. Расположение своё, правки структуры видны в остальных режимах.'
        : 'Инфологическая модель. Расположение своё.');
  }

  function updateModeButtons() {
    const c = env.dialogs.$('#mode-chen');
    const l = env.dialogs.$('#mode-logical');
    const p = env.dialogs.$('#mode-physical');
    if (c) c.classList.toggle('active', env.session.viewMode === 'chen');
    if (l) l.classList.toggle('active', env.session.viewMode === 'logical');
    if (p) p.classList.toggle('active', env.session.viewMode === 'physical');
    const note = env.dialogs.$('#mode-note');
    if (note) {
      note.textContent = env.session.viewMode === 'physical'
        ? 'Те же таблицы и связи, что в логической. У атрибутов — тип MySQL и NOT NULL / NULL. Тип внешнего ключа совпадает с ключом родителя.'
        : env.session.viewMode === 'logical'
          ? 'У рамки сплошная ножка, дальше пунктир. m:n обязательная раскладывается на две 1:n обязательные, необязательная — на две 1:n необязательные.'
          : 'Нотация Чена: имя и ключи внутри сущности, без остальных атрибутов. Внешние ключи и связки видны в логической и физической моделях.';
    }
    const mt = env.dialogs.$('#mode-title');
    if (mt) mt.textContent = modeLabel(env.session.viewMode, true) + ' модель';
  }

  function modeLabel(mode, cap) {
    const s = mode === 'physical' ? 'физическая' : mode === 'logical' ? 'логическая' : 'инфологическая';
    return cap ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function findEntity(id) {
    return env.session.state.entities.find(e => e.id === id);
  }

  function findRel(id) {
    return env.session.state.relationships.find(r => r.id === id);
  }

  /** Нормализованный ключ пары сущностей (порядок не важен) */
  function pairKey(a, b) {
    return a < b ? a + '|' + b : b + '|' + a;
  }

  /** Индекс и число связей между той же парой сущностей (стабильный порядок по имени) */
  function relSiblingInfo(rel) {
    const key = pairKey(rel.leftEntityId, rel.rightEntityId);
    const siblings = env.session.state.relationships
      .filter(r => pairKey(r.leftEntityId, r.rightEntityId) === key)
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru') || a.id.localeCompare(b.id));
    return { index: siblings.findIndex(r => r.id === rel.id), total: siblings.length, siblings };
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /** Ребро, в которое упирается луч из центра сущности к центру другой */
  function preferredEdge(ent, other) {
    const cx = ent.x + entityWidth(ent) / 2;
    const cy = ent.y + entityHeight(ent) / 2;
    const ox = other.x + entityWidth(other) / 2;
    const oy = other.y + entityHeight(other) / 2;
    const dx = ox - cx, dy = oy - cy;
    const hw = entityWidth(ent) / 2;
    const hh = entityHeight(ent) / 2;
    const sx = Math.abs(dx) > 0.01 ? hw / Math.abs(dx) : Infinity;
    const sy = Math.abs(dy) > 0.01 ? hh / Math.abs(dy) : Infinity;
    if (sx <= sy) return dx < 0 ? 'left' : 'right';
    return dy < 0 ? 'top' : 'bottom';
  }

  function pointOnEdge(ent, edge, index, total) {
    const w = entityWidth(ent);
    const h = entityHeight(ent);
    const spacing = 70;
    const off = total > 1 ? (index - (total - 1) / 2) * spacing : 0;
    const cx = ent.x + w / 2;
    const cy = ent.y + h / 2;
    if (edge === 'left') return { x: ent.x, y: clamp(cy + off, ent.y + 16, ent.y + h - 16) };
    if (edge === 'right') return { x: ent.x + w, y: clamp(cy + off, ent.y + 16, ent.y + h - 16) };
    if (edge === 'top') return { x: clamp(cx + off, ent.x + 16, ent.x + w - 16), y: ent.y };
    return { x: clamp(cx + off, ent.x + 16, ent.x + w - 16), y: ent.y + h };
  }

  /**
   * Точки подключения на границах с учётом всех связей.
   * Слоты на ребре упорядочены по положению второй сущности:
   * связь к нижней сущности — ниже на грани, к верхней — выше.
   */
  function computeAttachmentMap() {
    const map = {};
    env.session.state.entities.forEach(ent => {
      const items = [];
      env.session.state.relationships.forEach(r => {
        if (r.leftEntityId !== ent.id && r.rightEntityId !== ent.id) return;
        const other = findEntity(r.leftEntityId === ent.id ? r.rightEntityId : r.leftEntityId);
        if (!other) return;
        items.push({
          rel: r,
          other,
          edge: preferredEdge(ent, other),
          isLeft: r.leftEntityId === ent.id,
          ocx: other.x + entityWidth(other) / 2,
          ocy: other.y + entityHeight(other) / 2
        });
      });
      const byEdge = { left: [], right: [], top: [], bottom: [] };
      items.forEach(it => byEdge[it.edge].push(it));
      Object.keys(byEdge).forEach(edge => {
        const list = byEdge[edge];
        list.sort((a, b) => {
          if (edge === 'left' || edge === 'right') {
            if (Math.abs(a.ocy - b.ocy) > 1) return a.ocy - b.ocy;
          } else if (Math.abs(a.ocx - b.ocx) > 1) {
            return a.ocx - b.ocx;
          }
          return String(a.rel.name || '').localeCompare(String(b.rel.name || ''), 'ru')
            || a.rel.id.localeCompare(b.rel.id);
        });
        list.forEach((it, i) => {
          const pt = pointOnEdge(ent, edge, i, list.length);
          if (!map[it.rel.id]) map[it.rel.id] = {};
          if (it.isLeft) map[it.rel.id].leftAttach = pt;
          else map[it.rel.id].rightAttach = pt;
        });
      });
    });
    return map;
  }

  /** Позиция центра ромба (с разведением при нескольких связях одной пары) */
  function diamondCenter(left, right, index, total) {
    const lcx = left.x + entityWidth(left) / 2;
    const lcy = left.y + entityHeight(left) / 2;
    const rcx = right.x + entityWidth(right) / 2;
    const rcy = right.y + entityHeight(right) / 2;
    const midX = (lcx + rcx) / 2;
    const midY = (lcy + rcy) / 2;
    if (total <= 1) return { cx: midX, cy: midY };
    const dx = rcx - lcx, dy = rcy - lcy;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    // шаг разведения ≥ ширина/высота ромба + зазор, чтобы ромбы не перекрывались
    const step = horizontal
      ? (env.session.DIAMOND_RY * 2 + 48)   // разведение по вертикали
      : (env.session.DIAMOND_RX * 2 + 40);  // разведение по горизонтали
    const off = (index - (total - 1) / 2) * step;
    if (horizontal) return { cx: midX, cy: midY + off };
    return { cx: midX + off, cy: midY };
  }

  return {
    junctionPoint,
    slotOf,
    resolvedType,
    parentPk,
    widthFor,
    isRelational,
    updateModeButtons,
    computeAttachmentMap,
    findEntity,
    relSiblingInfo,
    diamondCenter,
    entityHeight,
    entityWidth,
    shownAttributes,
    inKeyBlock,
    physicalText,
    preferredEdge,
    pointOnEdge,
    captureLayout,
    applyViewFromState,
    findRel,
    resolvedLength,
    modeLabel,
    setEntityWidth,
    pairKey,
    attrsForMode,
    typeSpec,
    setViewMode
  };
}

module.exports = { createGeometry };
