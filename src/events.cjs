'use strict';

const { uid } = require('./schema.cjs');

function createEvents(env) {
  // ─── Горячие клавиши ─────────────────────────────────────
  function onKeyDown(evt) {
    if (env.dialogs.isModalOpen()) return;
    if (evt.target.tagName === 'INPUT' || evt.target.tagName === 'TEXTAREA' || evt.target.tagName === 'SELECT') return;
    const code = evt.code;
    if (evt.ctrlKey || evt.metaKey) {
      // evt.code — работает и при русской раскладке
      if (code === 'KeyZ' && evt.shiftKey) { evt.preventDefault(); env.projects.redo(); }
      else if (code === 'KeyZ') { evt.preventDefault(); env.projects.undo(); }
      else if (code === 'KeyY') { evt.preventDefault(); env.projects.redo(); }
      else if (code === 'KeyS') { evt.preventDefault(); env.projects.saveProject(); }
      else if (code === 'KeyO') { evt.preventDefault(); env.projects.openProject(); }
      else if (code === 'KeyE') { evt.preventDefault(); env.tables.showExport(); }
      else if (code === 'KeyN') { evt.preventDefault(); env.projects.newProject(); }
      else if (code === 'KeyF') { evt.preventDefault(); env.navigation.openSearch(); }
      else if (code === 'KeyC') { evt.preventDefault(); env.clipboard.copySelection(); }
      else if (code === 'KeyV') { evt.preventDefault(); env.clipboard.pasteClipboard(null); }
      else if (code === 'KeyD') { evt.preventDefault(); env.clipboard.duplicateSelection(); }
      else if (code === 'KeyA') { evt.preventDefault(); env.navigation.selectAll(); }
      return;
    }
    if (evt.altKey) return;
    if (code === 'KeyL' && evt.shiftKey) { evt.preventDefault(); env.layout.autoLayout(); return; }
    if (code === 'KeyG' && !evt.shiftKey) { env.navigation.toggleSnap(); return; }
    if (code === 'KeyM' && !evt.shiftKey) { env.navigation.toggleMinimap(); return; }
    if (evt.key === 'Delete' || evt.key === 'Backspace') {
      if (env.session.selectedId || env.session.selectedIds.length) { evt.preventDefault(); env.commands.deleteSelected(); }
      return;
    }
    if (evt.key === 'F1' || evt.key === '?') { evt.preventDefault(); env.help.showHelp(); return; }
    if (evt.key === 'Enter' && evt.target.tagName !== 'BUTTON') { evt.preventDefault(); env.properties.openProperties(); return; }
    if (code === 'KeyV') { env.viewport.setTool('select'); return; }
    if (code === 'KeyE') { env.viewport.setTool('entity'); return; }
    if (code === 'KeyR') { env.viewport.setTool('relationship'); return; }
    if (code === 'KeyD') { env.viewport.setTool('delete'); return; }
    if (code === 'KeyF') { env.viewport.zoomFit(); return; }
    if (evt.key === 'Escape') {
      env.navigation.closeContextMenu();
      env.navigation.closeSearch();
      env.session.selectedId = null;
      env.session.selectedType = null;
      env.session.selectedIds = [];
      env.session.selectedRelIds = [];
      env.session.connectFrom = null;
      env.viewport.setTool('select');
    }
  }

  function onKeyUp(evt) {
    // no-op (Space-панорама отключена)
  }

  // ─── Инициализация: события, автозагрузка, демо-данные ──
  function init() {
    env.navigation.initTheme();
    env.navigation.initMinimap();
    env.navigation.initSearch();
    env.navigation.initContextMenu();
    const svg = env.dialogs.$('#canvas-svg');
    svg.addEventListener('click', env.pointer.onCanvasClick);
    svg.addEventListener('mousedown', env.pointer.onMouseDown);
    window.addEventListener('mousemove', env.pointer.onMouseMove);
    window.addEventListener('mouseup', env.pointer.onMouseUp);
    svg.addEventListener('wheel', env.pointer.onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    // запрет выделения текста на диаграмме
    svg.addEventListener('selectstart', e => e.preventDefault());
    svg.addEventListener('dragstart', e => e.preventDefault());

    // Перетаскивание файла проекта прямо на холст
    const wrap = env.dialogs.$('#canvas-wrap');
    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    wrap.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; wrap.classList.add('drop-over'); });
    wrap.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
    wrap.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) wrap.classList.remove('drop-over'); });
    wrap.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      wrap.classList.remove('drop-over');
      const file = e.dataTransfer.files[0];
      if (file) env.projects.readProjectFile(file);
    });

    // Demo data if empty
    if (!env.projects.loadAutoSave()) {
      // seed example
      const e1 = {
        id: uid(), name: 'СТУДЕНТ', x: 40, y: 70,
        attributes: [
          { id: uid(), name: 'ID', isPK: true, isFK: false, notNull: true },
        ]
      };
      const e2 = {
        id: uid(), name: 'ПРЕДМЕТ', x: 640, y: 70,
        attributes: [
          { id: uid(), name: 'ID', isPK: true, isFK: false, notNull: true },
        ]
      };
      const e3 = {
        id: uid(), name: 'ПРЕПОДАВАТЕЛЬ', x: 640, y: 360,
        attributes: [
          { id: uid(), name: 'ID', isPK: true, isFK: false, notNull: true },
        ]
      };
      env.session.state.entities = [e1, e2, e3];
      env.session.state.relationships = [
        {
          id: uid(), name: 'ИЗУЧАЕТ', type: 'm:n',
          leftEntityId: e1.id, rightEntityId: e2.id,
          leftCardinality: 'm', rightCardinality: 'n',
          leftParticipation: 'optional', rightParticipation: 'optional',
          x: 280, y: 90
        },
        {
          id: uid(), name: 'ВЕДЁТ', type: '1:n',
          leftEntityId: e3.id, rightEntityId: e2.id,
          leftCardinality: '1', rightCardinality: 'n',
          leftParticipation: 'mandatory', rightParticipation: 'mandatory',
          x: 700, y: 200
        }
      ];
      env.projects.pushHistory();
      env.svg.render();
      env.help.generateSchema();
      env.dialogs.setStatus('Пример загружен — можете редактировать');
    } else {
      env.layout.spreadAllMultiRelationships();
      env.projects.pushHistory();
      env.svg.render();
      env.help.generateSchema();
    }
    env.navigation.updateSnapButton();
    env.author.updateAuthorBadge();
    env.navigation.updateMinimap();
  }

  return { init };
}

module.exports = { createEvents };
