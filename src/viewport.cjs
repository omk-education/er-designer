'use strict';

function createViewport(env) {
  // ─── Инструменты холста (select / entity / relationship / delete) ─
  function setTool(t) {
    env.session.tool = t;
    env.dialogs.$$('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    const svg = env.dialogs.$('#canvas-svg');
    svg.classList.toggle('connecting', t === 'relationship');
    svg.classList.toggle('placing', t === 'entity');
    svg.classList.toggle('deleting', t === 'delete');
    svg.classList.remove('panning');
    env.session.connectFrom = null;
    const msg = t === 'entity' ? 'Кликните по холсту, чтобы поставить сущность' :
      t === 'relationship' ? 'Выберите первую сущность связи' :
        t === 'delete' ? 'Кликните по объекту, чтобы удалить его' : '';
    setHint(msg);
    env.dialogs.setStatus(msg || 'Режим выделения');
    env.svg.render();
  }

  /** Подсказка над холстом для активного инструмента */
  function setHint(text) {
    const h = env.dialogs.$('#canvas-hint');
    if (!h) return;
    env.dialogs.$('#canvas-hint-text').textContent = text || '';
    h.classList.toggle('show', !!text);
  }

  // ─── Масштаб и сдвиг вида ────────────────────────────────
  function applyTransform() {
    env.dialogs.$('#world').setAttribute('transform', `translate(${env.session.panX},${env.session.panY}) scale(${env.session.scale})`);
    env.dialogs.$('#grid-layer').setAttribute('transform', `translate(${env.session.panX},${env.session.panY}) scale(${env.session.scale})`);
    if (typeof env.navigation.updateMinimap === 'function') env.navigation.updateMinimap();
    env.dialogs.$('#zoom-label').textContent = Math.round(env.session.scale * 100) + '%';
  }

  function zoomIn() { env.session.scale = Math.min(3, env.session.scale * 1.15); applyTransform(); }
  function zoomOut() { env.session.scale = Math.max(0.2, env.session.scale / 1.15); applyTransform(); }
  function zoomReset() { env.session.scale = 1; env.session.panX = 0; env.session.panY = 0; applyTransform(); }

  /** Вписать всю диаграмму в видимую область холста */
  function zoomFit() {
    const bounds = env.graphics.getContentBounds();
    if (!bounds) { env.dialogs.toast('Нет объектов на схеме', 'error'); return; }
    const wrap = env.dialogs.$('#canvas-wrap');
    if (!wrap) return;
    const vw = wrap.clientWidth || 800;
    const vh = wrap.clientHeight || 600;
    const pad = 40;
    const bw = Math.max(1, bounds.maxX - bounds.minX);
    const bh = Math.max(1, bounds.maxY - bounds.minY);
    const sx = (vw - pad * 2) / bw;
    const sy = (vh - pad * 2) / bh;
    env.session.scale = Math.max(0.2, Math.min(2.5, Math.min(sx, sy)));
    // центр содержимого → центр viewport
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    env.session.panX = vw / 2 - cx * env.session.scale;
    env.session.panY = vh / 2 - cy * env.session.scale;
    applyTransform();
  }

  return { zoomFit, setTool, setHint, applyTransform, zoomIn, zoomOut, zoomReset };
}

module.exports = { createViewport };
