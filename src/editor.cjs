'use strict';

const { uid, MYSQL_TYPES, guessTypeName, enumList, normName, tableNameOf,
  isManyCard, isMN, isKeyAttr, participationOf, referencedKey, fkHost } = require('./schema.cjs');
const model = require('./model.cjs');
const { compareModels } = require('./assessment.cjs');
const { ST_HEAD, ST_COLS, buildStructureDocx } = require('./docx.cjs');
const validation = require('./validation.cjs');
const { normalizationHints } = validation;

function createEditor() {
  function syncModel() {
    model.syncModel(state, { viewMode, junctionPoint, slotOf });
  }

  function validate() {
    return validation.validate(state, { resolvedType, parentPk });
  }

  // ─── Состояние приложения ────────────────────────────────
  let state = {
    entities: [],       // { id, name, x, y, attributes[] }
    relationships: [],  // { id, name, type, left/right EntityId, cardinality, participation, x, y }
    settings: { bcnf: true }
  };
  // Выделение: одиночное + мультивыбор сущностей/связей (Shift+клик)
  let selectedId = null;
  let selectedType = null; // 'entity' | 'relationship'
  let selectedIds = [];
  let selectedRelIds = [];
  let tool = 'select';
  // Масштаб и сдвиг холста
  let scale = 1;
  let panX = 0, panY = 0;
  let isPanning = false;
  let isDragging = false;
  let isResizing = false;
  let didDrag = false; // был ли реальный drag (порог ~4px)
  let dragStart = null;
  let dragTarget = null;
  let dragOriginClient = null;
  let spaceHeld = false;
  let connectFrom = null; // первая сущность при создании связи
  // История для undo/redo
  let history = [];
  let historyIdx = -1;
  let autoSaveTimer = null;
  // Геометрия сущности на схеме
  let ENTITY_W = 180;
  const ENTITY_W_CHEN = 180;
  const ENTITY_W_LOGICAL = 240;
  const ENTITY_W_PHYSICAL = 270;
  let viewMode = 'chen'; // chen | logical | physical
  const ATTR_H = 22;
  const TITLE_H = 28;
  // Ромб связи: вытянутый по горизонтали (RX > RY)
  const DIAMOND_RX = 58; // половина горизонтальной диагонали
  const DIAMOND_RY = 36; // половина вертикальной диагонали
  const DIAMOND_R = DIAMOND_RX; // совместимость для смещений по X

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
  let P = PAL_LIGHT;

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
    if (P.keyOutline) {
      g.querySelectorAll('g, rect').forEach(el => {
        el.setAttribute('stroke', P.keyOutline);
        el.setAttribute('stroke-width', '5');
        el.setAttribute('stroke-linejoin', 'round');
        el.setAttribute('paint-order', 'stroke');
      });
    }
    parent.appendChild(g);
  }
  let flashId = null; // подсветка найденной сущности
  let flashTimer = null;

  function currentTheme() {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }
  /** Экспорт всегда рисуется светлой палитрой */
  function withLightPalette(fn) {
    const prev = P;
    P = PAL_LIGHT;
    try { return fn(); } finally { P = prev; }
  }

  // ─── Утилиты: DOM, уведомления, модальные окна ───────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  let toastTimer = null;
  function toast(msg, type = '') {
    if (typeof document === 'undefined') return;
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show ' + type;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), type === 'error' ? 3600 : 2600);
  }

  function setStatus(msg) {
    $('#status').textContent = msg;
  }

  // ─── Иконки для модальных окон ───────────────────────────
  const ICONS = {
    file: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
    save: '<svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/></svg>',
    download: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M8 7l1 12h6l1-12"/></svg>',
    warn: '<svg viewBox="0 0 24 24"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.1"/></svg>',
    check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>',
    entity: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16"/></svg>',
    rel: '<svg viewBox="0 0 24 24"><path d="M12 5l6 7-6 7-6-7z"/><path d="M2 12h4M18 12h4"/></svg>',
    help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.8M12 17.2v.1"/></svg>',
    image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
    vector: '<svg viewBox="0 0 24 24"><path d="M4 18 12 6l8 12"/><circle cx="12" cy="6" r="2"/><circle cx="4" cy="18" r="2"/><circle cx="20" cy="18" r="2"/></svg>',
    schema: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="7" height="6" rx="1"/><rect x="14" y="14" width="7" height="6" rx="1"/><rect x="14" y="4" width="7" height="6" rx="1"/><path d="M10 7h4M17.5 10v4"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
    paste: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/></svg>',
    duplicate: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10M14 11v6M11 14h6"/></svg>',
    layout: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="6" height="5" rx="1"/><rect x="15" y="4" width="6" height="5" rx="1"/><rect x="15" y="15" width="6" height="5" rx="1"/><path d="M9 6.5h6M18 9v6"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
    teacher: '<svg viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2 2 10 2 12 0v-5M22 9v6"/></svg>',
    table: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 14.5h18M9.5 9.5V20M15 9.5V20"/></svg>',
    pair: '<svg viewBox="0 0 24 24"><rect x="2" y="8" width="6" height="8" rx="1"/><rect x="16" y="8" width="6" height="8" rx="1"/><path d="M12 9l3 3-3 3-3-3z"/></svg>'
  };

  let modalFinish = null;
  function isModalOpen() {
    return $('#modal-backdrop').classList.contains('open');
  }

  /**
   * Универсальное модальное окно.
   * onOk() → значение (закрыть и вернуть) или false (оставить открытым).
   * Опции: subtitle, icon, iconTone (danger|warn|success), size (md|lg),
   * okText, cancelText, okVariant (primary|solid-danger), hideCancel, hideOk, note, onOpen(body).
   */
  function showModal(opts) {
    const {
      title, subtitle = '', bodyHtml = '', onOk, focusSelector,
      icon, iconTone = '', size = '', okText = 'ОК', cancelText = 'Отмена',
      okVariant = 'primary', hideCancel = false, hideOk = false, note = '', onOpen, leftAction = null
    } = opts;
    if (modalFinish) modalFinish(null);
    return new Promise((resolve) => {
      const backdrop = $('#modal-backdrop');
      const modal = $('#modal');
      modal.className = 'modal' + (size ? ' ' + size : '');
      $('#modal-title').textContent = title;
      $('#modal-subtitle').textContent = subtitle;
      const iconEl = $('#modal-icon');
      iconEl.className = 'modal-icon' + (icon ? ' show' : '') + (iconTone ? ' ' + iconTone : '');
      iconEl.innerHTML = icon ? (ICONS[icon] || '') : '';
      $('#modal-note').textContent = note;
      const leftBtn = $('#modal-left');
      leftBtn.style.display = leftAction ? '' : 'none';
      leftBtn.innerHTML = leftAction ? ICONS.trash + '<span>' + esc(leftAction.text) + '</span>' : '';
      $('#modal-body').innerHTML = bodyHtml;
      const okBtn = $('#modal-ok');
      const cancelBtn = $('#modal-cancel');
      const closeBtn = $('#modal-close');
      okBtn.textContent = okText;
      okBtn.className = 'btn ' + okVariant;
      okBtn.style.display = hideOk ? 'none' : '';
      cancelBtn.textContent = cancelText;
      cancelBtn.style.display = hideCancel ? 'none' : '';
      backdrop.classList.add('open');

      const finish = (val) => {
        backdrop.classList.remove('open');
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        closeBtn.onclick = null;
        leftBtn.onclick = null;
        backdrop.onmousedown = null;
        document.removeEventListener('keydown', onKey, true);
        modalFinish = null;
        resolve(val);
      };
      modalFinish = finish;
      const onKey = (e) => {
        if (e.target && e.target.closest && e.target.closest('.modal-backdrop.inner')) return;
        if (document.querySelector('.modal-backdrop.inner')) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
        else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
          e.preventDefault();
          e.stopPropagation();
          if (!hideOk) okBtn.click();
          else finish(null);
        }
      };
      document.addEventListener('keydown', onKey, true);
      okBtn.onclick = () => {
        const result = onOk ? onOk() : true;
        if (result === false) return;
        finish(result);
      };
      cancelBtn.onclick = () => finish(null);
      closeBtn.onclick = () => finish(null);
      if (leftAction) leftBtn.onclick = () => finish(leftAction.value);
      backdrop.onmousedown = (e) => {
        if (e.target === backdrop) finish(null);
      };
      if (onOpen) onOpen($('#modal-body'));
      setTimeout(() => {
        const el = focusSelector ? $(focusSelector) : (hideOk ? closeBtn : okBtn);
        if (el) { el.focus(); if (el.select) el.select(); }
      }, 40);
    });
  }

  // ─── История (undo / redo) ───────────────────────────────
  const histKey = (st) => JSON.stringify(st, (k, v) => (k === 'sig' || k === 'edits' || k === 'lastEdit' || k === 'log') ? undefined : v);
  function pushHistory() {
    syncModel();
    captureLayout();
    state.viewMode = viewMode;
    if (historyIdx >= 0 && histKey(JSON.parse(history[historyIdx])) === histKey(state)) return;
    if (historyIdx >= 0) noteEdit();
    const snap = JSON.stringify(state);
    history = history.slice(0, historyIdx + 1);
    history.push(snap);
    if (history.length > 80) history.shift();
    historyIdx = history.length - 1;
    updateUndoRedo();
  }

  function undo() {
    if (historyIdx <= 0) return;
    historyIdx--;
    state = JSON.parse(history[historyIdx]);
    applyViewFromState();
    selectedId = null;
    selectedType = null;
    selectedIds = [];
    selectedRelIds = [];
    render();
    updateUndoRedo();
    generateSchema();
    setStatus('Отменено');
  }

  function redo() {
    if (historyIdx >= history.length - 1) return;
    historyIdx++;
    state = JSON.parse(history[historyIdx]);
    applyViewFromState();
    selectedId = null;
    selectedType = null;
    selectedIds = [];
    selectedRelIds = [];
    render();
    updateUndoRedo();
    generateSchema();
    setStatus('Повторено');
  }

  function updateUndoRedo() {
    if (typeof document === 'undefined') return;
    $('#btn-undo').disabled = historyIdx <= 0;
    $('#btn-redo').disabled = historyIdx >= history.length - 1;
  }

  // ─── Сохранение / загрузка (localStorage + JSON-файл) ────
  function autoSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      try {
        sealState();
        localStorage.setItem('er-designer-project', JSON.stringify(state));
        const d = new Date();
        setStatus('Автосохранено в ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
      } catch (e) { }
    }, 800);
  }

  function loadAutoSave() {
    try {
      const raw = localStorage.getItem('er-designer-project');
      if (raw) {
        state = JSON.parse(raw);
        if (verifySig(state) === false && !state.author.tampered) {
          state.author.tampered = true;
          authorLog('подпись автосохранения не сошлась');
        }
        if (!state.entities) state.entities = [];
        if (!state.relationships) state.relationships = [];
        if (!state.settings) state.settings = { bcnf: true };
        applyViewFromState();
        pushHistory();
        render();
        generateSchema();
        if (state.entities.length) toast('Проект восстановлен из автосохранения', 'success');
      }
    } catch (e) { }
  }

  /** Новый проект — подтверждение в модальном окне */
  async function newProject() {
    const a = state.author || {};
    const graded0 = !!a.protected;
    const res = await showModal({
      title: 'Новый проект',
      subtitle: 'Текущая схема будет очищена. Если она нужна, сначала сохраните её в файл.',
      icon: 'file',
      size: 'md',
      okText: 'Создать',
      bodyHtml: `
    <div class="field">
      <div class="choice-grid">
        <label class="choice"><input type="radio" name="np-kind" value="free" ${graded0 ? '' : 'checked'}>
          <div class="c-title">${ICONS.schema}Обычный проект</div><div class="c-desc">Свободная работа, без привязки к автору.</div></label>
        <label class="choice"><input type="radio" name="np-kind" value="graded" ${graded0 ? 'checked' : ''}>
          <div class="c-title">${ICONS.shield}Работа на оценку</div><div class="c-desc">ФИО, группа и вариант — сразу. Правки считаются, файл подписывается.</div></label>
      </div>
    </div>
    <div id="np-author" style="display:${graded0 ? 'block' : 'none'}">${authorFieldsHtml(a)}</div>`,
      onOpen: (body) => {
        const sync = () => {
          const g = body.querySelector('input[name="np-kind"]:checked').value === 'graded';
          body.querySelector('#np-author').style.display = g ? 'block' : 'none';
          if (g) setTimeout(() => { const el = body.querySelector('#au-fio'); if (el && !el.value) el.focus(); }, 20);
        };
        body.querySelectorAll('input[name="np-kind"]').forEach(r => r.addEventListener('change', sync));
      },
      onOk: () => {
        const graded = $('input[name="np-kind"]:checked').value === 'graded';
        if (!graded) return { graded: false };
        const f = readAuthorFields();
        if (!f) return false;
        return Object.assign(f, { graded: true });
      }
    });
    if (!res) return;
    resetWork(res.graded ? makeAuthor(res, false) : undefined);
    updateAuthorBadge();
    setStatus('Новый проект');
    toast(res.graded ? 'Работа на оценку начата: ' + res.fio : 'Новый проект создан', 'success');
  }

  async function saveProject() {
    const nEnt = state.entities.filter(e => !e.shadow).length;
    const name = await showModal({
      title: 'Сохранение проекта',
      subtitle: `Файл JSON: ${nEnt} сущн., ${state.relationships.length} связ. Все три модели сохраняются вместе.`,
      icon: 'save',
      bodyHtml: `
    <div class="field">
      <label class="field-label" for="modal-filename">Имя файла</label>
      <input id="modal-filename" type="text" value="er-project.json" spellcheck="false">
      <div class="modal-hint">Расширение .json добавится автоматически.</div>
    </div>`,
      focusSelector: '#modal-filename',
      okText: 'Скачать',
      onOk: () => {
        let n = ($('#modal-filename').value || '').trim();
        if (!n) {
          toast('Имя файла не задано', 'error');
          return false;
        }
        if (!/\.json$/i.test(n)) n += '.json';
        n = n.replace(/[\\/:*?"<>|]/g, '_');
        return n;
      }
    });
    if (!name) return;
    authorLog('сохранён файл ' + name);
    sealState();
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Сохранено: ' + name, 'success');
  }

  /** Открытие проекта: модальное окно с зоной перетаскивания */
  function openProject() {
    showModal({
      title: 'Открыть проект',
      subtitle: 'Текущая схема будет заменена содержимым файла.',
      icon: 'open',
      hideOk: true,
      cancelText: 'Закрыть',
      bodyHtml: `
    <div class="dropzone" id="modal-drop" tabindex="0">
      <div class="dz-icon">${ICONS.upload}</div>
      <b>Перетащите файл проекта сюда</b>
      <span>или нажмите, чтобы выбрать .json на компьютере</span>
    </div>`,
      onOpen: (body) => {
        const dz = body.querySelector('#modal-drop');
        dz.onclick = () => $('#file-input').click();
        dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file-input').click(); } };
        dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
        dz.ondragleave = () => dz.classList.remove('over');
        dz.ondrop = (e) => {
          e.preventDefault();
          dz.classList.remove('over');
          const f = e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) readProjectFile(f);
        };
      }
    });
  }

  function loadProjectText(text) {
    let next;
    try {
      next = JSON.parse(text);
    } catch (err) {
      toast('Файл не похож на проект ER-Designer (ошибка JSON)', 'error');
      return false;
    }
    if (!next || typeof next !== 'object') {
      toast('Файл не похож на проект ER-Designer', 'error');
      return false;
    }
    const sigOk = verifySig(next);
    state = next;
    if (!state.entities) state.entities = [];
    if (!state.relationships) state.relationships = [];
    if (!state.settings) state.settings = { bcnf: true };
    if (sigOk === false && !state.author.tampered) {
      state.author.tampered = true;
      authorLog('подпись не сошлась при открытии файла');
      setTimeout(() => toast('Подпись файла нарушена: его меняли вне приложения. Отметка видна преподавателю.', 'error'), 400);
    }
    authorLog('открыт файл');
    clipboard = null;
    applyViewFromState();
    selectedId = null;
    selectedType = null;
    selectedIds = [];
    selectedRelIds = [];
    history = [];
    historyIdx = -1;
    pushHistory();
    render();
    generateSchema();
    if (modalFinish) modalFinish(null);
    setTimeout(zoomFit, 30);
    toast('Проект загружен', 'success');
    return true;
  }

  function readProjectFile(file) {
    const reader = new FileReader();
    reader.onload = (ev) => loadProjectText(ev.target.result);
    reader.onerror = () => toast('Ошибка чтения файла', 'error');
    reader.readAsText(file);
  }

  function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    readProjectFile(file);
    e.target.value = '';
  }

  // ─── Инструменты холста (select / entity / relationship / delete) ─
  function setTool(t) {
    tool = t;
    $$('.tool-btn').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    const svg = $('#canvas-svg');
    svg.classList.toggle('connecting', t === 'relationship');
    svg.classList.toggle('placing', t === 'entity');
    svg.classList.toggle('deleting', t === 'delete');
    svg.classList.remove('panning');
    connectFrom = null;
    const msg = t === 'entity' ? 'Кликните по холсту, чтобы поставить сущность' :
      t === 'relationship' ? 'Выберите первую сущность связи' :
        t === 'delete' ? 'Кликните по объекту, чтобы удалить его' : '';
    setHint(msg);
    setStatus(msg || 'Режим выделения');
    render();
  }

  /** Подсказка над холстом для активного инструмента */
  function setHint(text) {
    const h = $('#canvas-hint');
    if (!h) return;
    $('#canvas-hint-text').textContent = text || '';
    h.classList.toggle('show', !!text);
  }

  // ─── Масштаб и сдвиг вида ────────────────────────────────
  function applyTransform() {
    $('#world').setAttribute('transform', `translate(${panX},${panY}) scale(${scale})`);
    $('#grid-layer').setAttribute('transform', `translate(${panX},${panY}) scale(${scale})`);
    if (typeof updateMinimap === 'function') updateMinimap();
    $('#zoom-label').textContent = Math.round(scale * 100) + '%';
  }

  function zoomIn() { scale = Math.min(3, scale * 1.15); applyTransform(); }
  function zoomOut() { scale = Math.max(0.2, scale / 1.15); applyTransform(); }
  function zoomReset() { scale = 1; panX = 0; panY = 0; applyTransform(); }

  /** Вписать всю диаграмму в видимую область холста */
  function zoomFit() {
    const bounds = getContentBounds();
    if (!bounds) { toast('Нет объектов на схеме', 'error'); return; }
    const wrap = $('#canvas-wrap');
    if (!wrap) return;
    const vw = wrap.clientWidth || 800;
    const vh = wrap.clientHeight || 600;
    const pad = 40;
    const bw = Math.max(1, bounds.maxX - bounds.minX);
    const bh = Math.max(1, bounds.maxY - bounds.minY);
    const sx = (vw - pad * 2) / bw;
    const sy = (vh - pad * 2) / bh;
    scale = Math.max(0.2, Math.min(2.5, Math.min(sx, sy)));
    // центр содержимого → центр viewport
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    panX = vw / 2 - cx * scale;
    panY = vh / 2 - cy * scale;
    applyTransform();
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
    const maxWidth = (opts && opts.maxWidth) || (DIAMOND_RX * 1.5);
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


  function isRelational() {
    return viewMode === 'logical' || viewMode === 'physical';
  }

  function widthFor(mode) {
    if (mode === 'physical') return ENTITY_W_PHYSICAL;
    if (mode === 'logical') return ENTITY_W_LOGICAL;
    return ENTITY_W_CHEN;
  }

  function widthSlot(mode) {
    if (mode === 'physical') return 'physW';
    if (mode === 'logical') return 'logW';
    return 'chenW';
  }

  function entityWidth(ent, mode) {
    const m = mode || viewMode;
    const raw = ent && Number(ent[widthSlot(m)]);
    if (raw >= 120 && raw <= 640) return raw;
    return widthFor(m);
  }

  function setEntityWidth(ent, value) {
    const n = Math.max(120, Math.min(640, Math.round(Number(value) || widthFor(viewMode))));
    ent[widthSlot(viewMode)] = n;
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
    return (mode || viewMode) === 'chen' ? isKeyAttr(a) : !!(a && a.isPK);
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
    return attrsForMode(ent, viewMode);
  }

  function boxHeight(ent, mode) {
    const attrs = attrsForMode(ent, mode);
    if (mode === 'chen') return TITLE_H + Math.max(1, attrs.length) * ATTR_H + 8;
    const pkCount = attrs.filter(a => inKeyBlock(a, mode)).length;
    const rest = attrs.length - pkCount;
    if (!pkCount) return 8 + Math.max(rest, 1) * ATTR_H + 6;
    return 6 + pkCount * ATTR_H + 8 + Math.max(rest, 1) * ATTR_H + 4;
  }

  function entityHeight(ent) {
    return boxHeight(ent, viewMode);
  }

  function centerOf(ent) {
    const rel = isRelational();
    const x = rel ? ent.x : (ent.logX != null ? ent.logX : ent.x);
    const y = rel ? ent.y : (ent.logY != null ? ent.logY : ent.y);
    const w = rel ? ENTITY_W : ENTITY_W_LOGICAL;
    return { x: x + w / 2, y: y + Math.max(entityHeight(ent), 80) / 2 };
  }

  function slotOf(mode) {
    if (mode === 'physical') return ['physX', 'physY'];
    if (mode === 'logical') return ['logX', 'logY'];
    return ['chenX', 'chenY'];
  }

  /** Текущие координаты пишутся только в слот активного режима. */
  function captureLayout() {
    const [kx, ky] = slotOf(viewMode);
    state.entities.forEach(e => {
      if (viewMode === 'chen' && e.shadow) return;
      e[kx] = e.x;
      e[ky] = e.y;
    });
  }

  function applyLayout(mode) {
    const [kx, ky] = slotOf(mode);
    state.entities.forEach(e => {
      if (mode === 'chen' && e.shadow) return;
      if (e[kx] != null && e[ky] != null) {
        e.x = e[kx];
        e.y = e[ky];
      }
    });
  }

  function pointOf(ent, mode) {
    if (!ent) return null;
    if (mode === viewMode && !(mode === 'chen' && ent.shadow)) return { x: ent.x, y: ent.y };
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
    const list = state.entities.filter(e => mode === 'chen' ? !e.shadow : true);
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
    viewMode = state.viewMode === 'physical' ? 'physical'
      : state.viewMode === 'logical' ? 'logical' : 'chen';
    ENTITY_W = widthFor(viewMode);
    captureLayout();
  }

  function setViewMode(mode) {
    if (mode !== 'chen' && mode !== 'logical' && mode !== 'physical') return;
    if (mode === viewMode) return;
    syncModel();
    captureLayout();
    viewMode = mode;
    state.viewMode = mode;
    ENTITY_W = widthFor(mode);
    ensureLayout(mode);
    applyLayout(mode);
    selectedId = null;
    selectedType = null;
    selectedIds = [];
    selectedRelIds = [];
    connectFrom = null;
    pushHistory();
    render();
    generateSchema();
    toast(mode === 'physical'
      ? 'Физическая модель. Расположение запоминается отдельно от логической.'
      : mode === 'logical'
        ? 'Логическая модель. Расположение своё, правки структуры видны в остальных режимах.'
        : 'Инфологическая модель. Расположение своё.');
  }

  function updateModeButtons() {
    const c = $('#mode-chen');
    const l = $('#mode-logical');
    const p = $('#mode-physical');
    if (c) c.classList.toggle('active', viewMode === 'chen');
    if (l) l.classList.toggle('active', viewMode === 'logical');
    if (p) p.classList.toggle('active', viewMode === 'physical');
    const note = $('#mode-note');
    if (note) {
      note.textContent = viewMode === 'physical'
        ? 'Те же таблицы и связи, что в логической. У атрибутов — тип MySQL и NOT NULL / NULL. Тип внешнего ключа совпадает с ключом родителя.'
        : viewMode === 'logical'
          ? 'У рамки сплошная ножка, дальше пунктир. m:n обязательная раскладывается на две 1:n обязательные, необязательная — на две 1:n необязательные.'
          : 'Нотация Чена: имя и ключи внутри сущности, без остальных атрибутов. Внешние ключи и связки видны в логической и физической моделях.';
    }
    const mt = $('#mode-title');
    if (mt) mt.textContent = modeLabel(viewMode, true) + ' модель';
  }

  function modeLabel(mode, cap) {
    const s = mode === 'physical' ? 'физическая' : mode === 'logical' ? 'логическая' : 'инфологическая';
    return cap ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function findEntity(id) {
    return state.entities.find(e => e.id === id);
  }

  function findRel(id) {
    return state.relationships.find(r => r.id === id);
  }

  /** Нормализованный ключ пары сущностей (порядок не важен) */
  function pairKey(a, b) {
    return a < b ? a + '|' + b : b + '|' + a;
  }

  /** Индекс и число связей между той же парой сущностей (стабильный порядок по имени) */
  function relSiblingInfo(rel) {
    const key = pairKey(rel.leftEntityId, rel.rightEntityId);
    const siblings = state.relationships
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
    state.entities.forEach(ent => {
      const items = [];
      state.relationships.forEach(r => {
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
      ? (DIAMOND_RY * 2 + 48)   // разведение по вертикали
      : (DIAMOND_RX * 2 + 40);  // разведение по горизонтали
    const off = (index - (total - 1) / 2) * step;
    if (horizontal) return { cx: midX, cy: midY + off };
    return { cx: midX + off, cy: midY };
  }

  // ─── Отрисовка SVG-холста ────────────────────────────────
  function render() {
    if (typeof document === 'undefined') return;
    P = currentTheme() === 'dark' ? PAL_DARK : PAL_LIGHT;
    syncModel();
    ENTITY_W = widthFor(viewMode);
    const world = $('#world');
    world.innerHTML = '';
    if (isRelational()) renderLogical(world, false);
    else renderChen(world);
    appendAttrDropLine(world);
    renderProps();
    updateModeButtons();
    updateCanvasMeta();
    updateAuthorBadge();
    updateMinimap();
    autoSave();
  }

  /** Пустое состояние холста и счётчики в строке состояния */
  function updateCanvasMeta() {
    const real = state.entities.filter(e => !e.shadow).length;
    const junc = state.entities.length - real;
    const empty = $('#empty-state');
    if (empty) empty.classList.toggle('show', real === 0 && tool === 'select');
    const c = $('#sb-counts');
    if (c) {
      c.textContent = 'Сущностей: ' + real + ' · Связей: ' + state.relationships.length
        + (isRelational() && junc ? ' · Связок m:n: ' + junc : '');
    }
  }

  function renderChen(world) {

    const attachMap = computeAttachmentMap();

    // Connections first (under entities)
    state.relationships.forEach(rel => {
      const left = findEntity(rel.leftEntityId);
      const right = findEntity(rel.rightEntityId);
      if (!left || !right) return;

      const { index, total } = relSiblingInfo(rel);
      const diamPos = diamondCenter(left, right, index, total);

      // при нескольких связях одной пары — всегда авто; иначе сохранённая позиция
      if (total > 1 || rel.x == null || rel.y == null) {
        rel.x = diamPos.cx - DIAMOND_RX;
        rel.y = diamPos.cy - DIAMOND_RY;
      }
      const cx = rel.x + DIAMOND_RX;
      const cy = rel.y + DIAMOND_RY;

      const att = attachMap[rel.id] || {};
      const leftAttach = att.leftAttach || entityAttachPoint(left, right);
      const rightAttach = att.rightAttach || entityAttachPoint(right, left);

      const isSel = selectedId === rel.id || selectedRelIds.includes(rel.id);
      const strokeCol = isSel ? P.sel : P.line;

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
      diamEl.setAttribute('points', `${cx},${cy - DIAMOND_RY} ${cx + DIAMOND_RX},${cy} ${cx},${cy + DIAMOND_RY} ${cx - DIAMOND_RX},${cy}`);
      diamEl.setAttribute('fill', P.diaFill);
      diamEl.setAttribute('stroke', isSel ? P.diaStrokeSel : P.diaStroke);
      diamEl.setAttribute('stroke-width', isSel ? '3' : '2');
      diamEl.style.cursor = 'move';
      diamEl.dataset.id = rel.id;
      diamEl.dataset.type = 'relationship';
      world.appendChild(diamEl);

      appendDiamondLabel(world, 'http://www.w3.org/2000/svg', cx, cy, rel.name || 'Связь', {
        fill: P.diaText, fontSize: 11, fontWeight: '700', pointerEventsNone: true
      });
    });

    // Entities
    state.entities.forEach(ent => {
      if (ent.shadow) return;
      const h = entityHeight(ent);
      const w = entityWidth(ent);
      const inMulti = selectedIds.includes(ent.id);
      const isConnectFrom = connectFrom === ent.id;
      const isSel = selectedId === ent.id || inMulti || isConnectFrom;
      const multiMode = (selectedIds.length > 1 && inMulti) || isConnectFrom;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.dataset.id = ent.id;
      g.dataset.type = 'entity';

      const bodyFill = multiMode ? P.multiFill : P.entFill;
      const titleFill = multiMode ? P.multiTitle : P.entTitle;
      const borderCol = multiMode ? P.multiBorder : (isSel ? P.sel : (flashId === ent.id ? P.flash : P.entBorder));
      const sw = isSel || multiMode ? 2.5 : (flashId === ent.id ? 3.5 : 2);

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
      titleBg.setAttribute('height', TITLE_H);
      titleBg.setAttribute('fill', titleFill);
      titleBg.style.pointerEvents = 'none';
      g.appendChild(titleBg);

      // Разделитель под заголовком
      const sep = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      sep.setAttribute('x1', ent.x);
      sep.setAttribute('y1', ent.y + TITLE_H);
      sep.setAttribute('x2', ent.x + w);
      sep.setAttribute('y2', ent.y + TITLE_H);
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
      title.setAttribute('fill', multiMode ? P.diaText : P.text);
      title.setAttribute('font-size', '13');
      title.setAttribute('font-weight', '700');
      title.setAttribute('pointer-events', 'none');
      title.textContent = ent.name || 'Сущность';
      g.appendChild(title);

      // На инфологической схеме только ключи
      const keys = shownAttributes(ent);
      keys.forEach((attr, i) => {
        const ay = ent.y + TITLE_H + 4 + i * ATTR_H + 14;
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        const dim = attrDrag && attrDrag.moved && attrDrag.aid === attr.id;
        appendKeyIcon(g, ent.x + 10, ay - 4, P.pk, dim);
        t.setAttribute('x', ent.x + 10 + KEY_INDENT);
        t.setAttribute('y', ay);
        t.setAttribute('fill', P.pk);
        t.setAttribute('font-size', '13');
        t.setAttribute('font-weight', '700');
        t.setAttribute('pointer-events', 'none');
        t.textContent = attr.name || 'ключ';
        if (dim) t.setAttribute('opacity', '0.3');
        g.appendChild(t);
      });
      appendAttrGrips(g, ent);

      if (!keys.length) {
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', ent.x + 10);
        t.setAttribute('y', ent.y + TITLE_H + 18);
        t.setAttribute('fill', P.muted);
        t.setAttribute('font-size', '12');
        t.setAttribute('pointer-events', 'none');
        t.textContent = '(нет ключа)';
        g.appendChild(t);
      }

      world.appendChild(g);
    });
  }

  function appendResizeHandle(parent, ent, h, exportMode) {
    if (exportMode || (selectedId !== ent.id && !selectedIds.includes(ent.id))) return;
    const handle = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    handle.setAttribute('x', ent.x + entityWidth(ent) - 7);
    handle.setAttribute('y', ent.y);
    handle.setAttribute('width', 8);
    handle.setAttribute('height', Math.max(12, h));
    handle.setAttribute('fill', P.selHandle);
    handle.style.cursor = 'ew-resize';
    handle.dataset.id = ent.id;
    handle.dataset.type = 'resize';
    parent.appendChild(handle);
  }

  function drawLogicalEntity(parent, ent, exportMode) {
    const NS = 'http://www.w3.org/2000/svg';
    const h = entityHeight(ent);
    const w = entityWidth(ent);
    const attrs = shownAttributes(ent);
    const shadow = !!ent.shadow;
    const inMulti = !exportMode && selectedIds.includes(ent.id);
    const isSel = !exportMode && (selectedId === ent.id || inMulti);
    const borderCol = isSel ? P.sel : (flashId === ent.id && !exportMode ? P.flash : (shadow ? P.junBorder : P.entBorder));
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
    rect.setAttribute('fill', P.entFill);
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
    border.setAttribute('stroke-width', isSel ? '2.5' : (flashId === ent.id && !exportMode ? '3.5' : '2'));
    border.style.pointerEvents = 'none';
    g.appendChild(border);
    appendResizeHandle(g, ent, h, exportMode);

    const title = document.createElementNS(NS, 'text');
    title.setAttribute('x', ent.x + 4);
    title.setAttribute('y', ent.y - 6);
    title.setAttribute('text-anchor', 'start');
    title.setAttribute('fill', shadow ? P.junText : P.text);
    title.setAttribute('font-size', '13');
    title.setAttribute('font-weight', '700');
    title.setAttribute('font-family', font);
    title.setAttribute('pointer-events', 'none');
    title.textContent = tableNameOf(ent) || (shadow ? 'Связь' : 'Сущность');
    g.appendChild(title);

    const pkCount = attrs.filter(a => inKeyBlock(a)).length;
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
      const dim = !exportMode && attrDrag && attrDrag.moved && attrDrag.aid === attr.id;
      if (inKeyBlock(attr)) appendKeyIcon(g, ent.x + 8, ay - 4, P.pk, dim);
      t.setAttribute('x', ent.x + 8 + KEY_INDENT);
      t.setAttribute('y', ay);
      t.setAttribute('fill', attr.isFK ? P.fk : P.text);
      t.setAttribute('font-size', viewMode === 'physical' ? '12' : '13');
      t.setAttribute('font-weight', '400');
      t.setAttribute('font-family', font);
      t.setAttribute('pointer-events', 'none');
      const body = viewMode === 'physical'
        ? physicalText(attr)
        : ((attr.name || 'атрибут') + (attr.isFK ? ' (FK)' : ''));
      t.textContent = body;
      if (dim) t.setAttribute('opacity', '0.3');
      if (viewMode === 'physical') {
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
      cursor += ATTR_H;
    });
    if (pkCount > 0 && restCount === 0) {
      cursor += 2;
      drawBar();
    }

    if (!exportMode) appendAttrGrips(g, ent);
    if (!attrs.length) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', ent.x + 10);
      t.setAttribute('y', ent.y + 20);
      t.setAttribute('fill', P.muted);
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
    state.relationships.forEach(r => {
      const left = findEntity(r.leftEntityId);
      const right = findEntity(r.rightEntityId);
      if (!left || !right || left.shadow || right.shadow) return;
      if (isMN(r)) {
        const j = state.entities.find(e => e.shadow && e.relId === r.id);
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
      ln.ea = preferredEdge(ln.a, ln.b);
      ln.eb = preferredEdge(ln.b, ln.a);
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
        const pt = pointOnEdge(item.ent, edge, idx, list.length);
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

    state.entities.forEach(ent => drawLogicalEntity(world, ent, exportMode));

    links.forEach(ln => {
      const pa = ln.pa;
      const pb = ln.pb;
      const isSel = !exportMode && (selectedId === ln.rel.id || selectedRelIds.includes(ln.rel.id));
      const col = exportMode ? P.exportLine : (isSel ? P.sel : P.line);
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
    const cx = ent.x + entityWidth(ent) / 2;
    const cy = ent.y + entityHeight(ent) / 2;
    const ox = other.x + entityWidth(other) / 2;
    const oy = other.y + entityHeight(other) / 2;
    const dx = ox - cx;
    const dy = oy - cy;
    // Intersect with entity rectangle
    const hw = entityWidth(ent) / 2;
    const hh = entityHeight(ent) / 2;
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
      circ.setAttribute('fill', P.markerFill);
      circ.style.pointerEvents = 'none';
      world.appendChild(circ);
      d += 15;
    }
    return d;
  }

  // ─── Плавающая панель выделения (вместо боковой панели свойств) ─
  function renderProps() {
    const bar = $('#sel-bar');
    if (!bar) return;
    const ents = selectedIds.map(findEntity).filter(Boolean);
    const rels = selectedRelIds.map(findRel).filter(Boolean);
    const multi = ents.length + rels.length > 1;
    if (!selectedId || (!multi && !findEntity(selectedId) && !findRel(selectedId))) {
      bar.classList.remove('show');
      return;
    }
    let icon, kind, name, actions = '';
    if (multi) {
      icon = ICONS.schema;
      kind = 'Мультивыбор';
      const parts = [];
      if (ents.length) parts.push('сущностей: ' + ents.length);
      if (rels.length) parts.push('связей: ' + rels.length);
      name = parts.join(', ');
      if (ents.length === 2 && !rels.length && !isRelational()) {
        actions += `<button type="button" class="sb-btn" onclick="app.showExport('pair')">${ICONS.pair}<span>Экспорт пары</span></button>`;
      }
    } else if (selectedType === 'entity') {
      const ent = findEntity(selectedId);
      icon = ent.shadow ? ICONS.rel : ICONS.entity;
      kind = ent.shadow ? 'Связка m:n' : 'Сущность';
      name = isRelational() ? tableNameOf(ent) : ent.name;
      if (isRelational() && ent.tableName && ent.tableName !== ent.name) kind += ' «' + ent.name + '»';
      const n = (ent.attributes || []).filter(x => isRelational() || !(x.generated && x.isFK)).length;
      kind += ' · ' + n + ' ' + (n === 1 ? 'атрибут' : (n >= 2 && n <= 4 ? 'атрибута' : 'атрибутов'));
      actions += `<button type="button" class="sb-btn primary" onclick="app.openProperties()">${ICONS.edit}<span>Свойства</span><kbd>Enter</kbd></button>`;
    } else {
      const rel = findRel(selectedId);
      icon = ICONS.rel;
      kind = 'Связь ' + (rel.type || '') + (participationOf(rel) == null ? ' · участие не совпадает' : '');
      name = rel.name;
      actions += `<button type="button" class="sb-btn primary" onclick="app.openProperties()">${ICONS.edit}<span>Свойства</span><kbd>Enter</kbd></button>`;
    }
    actions += `<button type="button" class="sb-btn danger" onclick="app.deleteSelected()" title="Удалить (Delete)">${ICONS.trash}</button>`;
    bar.innerHTML = `<div class="sb-icon ${selectedType === 'relationship' && !multi ? 'rel' : ''}">${icon}</div>
      <div class="sb-text"><div class="sb-kind">${esc(kind)}</div><div class="sb-name">${esc(name)}</div></div>
      <div class="sb-sep"></div>${actions}`;
    bar.classList.add('show');
  }

  /** Открыть свойства выделенного объекта */
  function openProperties() {
    if (!selectedId) return;
    if (selectedIds.length > 1 || (selectedIds.length && selectedRelIds.length)) return;
    if (selectedType === 'entity') openEntityModal(selectedId);
    else if (selectedType === 'relationship') editRelationship(selectedId);
  }

  /** Атрибут под точкой холста (для двойного щелчка по строке) */
  function attrIdAt(ent, y) {
    const attrs = shownAttributes(ent);
    if (!isRelational()) {
      const i = Math.floor((y - ent.y - TITLE_H - 4) / ATTR_H);
      return attrs[i] ? attrs[i].id : null;
    }
    const pkCount = attrs.filter(a => inKeyBlock(a)).length;
    let cursor = ent.y + 6;
    for (let i = 0; i < attrs.length; i++) {
      if (i === pkCount && pkCount > 0) cursor += 8;
      if (y >= cursor && y < cursor + ATTR_H) return attrs[i].id;
      cursor += ATTR_H;
    }
    return null;
  }

  // ─── Вложенное окно (поверх открытого модального) ───────
  /** Отдельный слой: не закрывает основное окно, Esc/Enter перехватывает первым */
  function showInnerModal({ title, subtitle = '', bodyHtml, onOpen, onOk, okText = 'Готово' }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-backdrop inner open';
      back.innerHTML = `
      <div class="modal md" role="dialog" aria-modal="true">
        <div class="modal-header">
          <div class="modal-icon show">${ICONS.list}</div>
          <div class="modal-titles"><div class="modal-title">${esc(title)}</div><div class="modal-subtitle">${esc(subtitle)}</div></div>
          <button type="button" class="modal-close" data-x>${ICONS.x}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">
          <span class="footer-note"></span>
          <button type="button" class="btn" data-cancel>Отмена</button>
          <button type="button" class="btn primary" data-ok>${esc(okText)}</button>
        </div>
      </div>`;
      document.body.appendChild(back);
      const body = back.querySelector('.modal-body');
      const finish = (val) => {
        window.removeEventListener('keydown', onKey, true);
        back.remove();
        resolve(val);
      };
      const ok = () => {
        const r = onOk ? onOk(body) : true;
        if (r === false) return;
        finish(r);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(null); }
        else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && !e.target.dataset.enterAdds) {
          e.preventDefault(); e.stopImmediatePropagation(); ok();
        }
      };
      window.addEventListener('keydown', onKey, true);
      back.querySelector('[data-ok]').onclick = ok;
      back.querySelector('[data-cancel]').onclick = () => finish(null);
      back.querySelector('[data-x]').onclick = () => finish(null);
      back.addEventListener('mousedown', (e) => { if (e.target === back) finish(null); });
      if (onOpen) onOpen(body);
    });
  }

  /** Окно ввода значений ENUM: список строк, добавление, удаление, порядок, вставка списком */
  async function openEnumEditor(attrName, values) {
    let list = values.length ? values.slice() : [''];
    const rowsHtml = () => list.map((v, i) => `
      <div class="en-row" data-i="${i}">
        <span class="en-num">${i + 1}</span>
        <input type="text" class="en-val" data-i="${i}" data-enter-adds="1" value="${esc(v)}" placeholder="значение" spellcheck="false">
        <button type="button" class="en-btn" data-act="up" title="Выше" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="en-btn" data-act="down" title="Ниже" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="en-btn del" data-act="del" title="Удалить">${ICONS.x}</button>
      </div>`).join('');
    return showInnerModal({
      title: 'Значения ENUM',
      subtitle: `Атрибут «${attrName}». Порядок значений сохраняется в типе.`,
      okText: 'Сохранить значения',
      bodyHtml: `
      <div class="en-list" id="en-list"></div>
      <div class="en-actions">
        <button type="button" class="btn" data-act="add">${ICONS.plus}Добавить значение</button>
        <span class="modal-hint" style="margin:0">Enter — следующее значение. Можно вставить список через запятую или с новой строки.</span>
      </div>
      <div class="en-preview" id="en-preview"></div>`,
      onOpen: (body) => {
        const host = body.querySelector('#en-list');
        const preview = () => {
          const vals = list.map(s => s.trim()).filter(Boolean);
          body.querySelector('#en-preview').textContent = vals.length
            ? "ENUM('" + vals.map(v => v.replace(/'/g, "''")).join("', '") + "')"
            : 'ENUM()';
        };
        const draw = (focusIdx) => {
          host.innerHTML = rowsHtml();
          preview();
          if (focusIdx != null) {
            const inp = host.querySelector(`.en-val[data-i="${focusIdx}"]`);
            if (inp) { inp.focus(); inp.select(); }
          }
        };
        host.addEventListener('input', (e) => {
          if (!e.target.classList.contains('en-val')) return;
          list[+e.target.dataset.i] = e.target.value.replace(/,/g, '');
          if (e.target.value.includes(',')) e.target.value = list[+e.target.dataset.i];
          e.target.closest('.en-row').classList.remove('invalid');
          preview();
        });
        host.addEventListener('paste', (e) => {
          if (!e.target.classList.contains('en-val')) return;
          const txt = (e.clipboardData || window.clipboardData).getData('text');
          const parts = txt.split(/[,\n;\t]+/).map(s => s.trim()).filter(Boolean);
          if (parts.length < 2) return;
          e.preventDefault();
          const i = +e.target.dataset.i;
          const cur = list[i].trim();
          list.splice(i, 1, ...(cur ? [cur] : []), ...parts);
          draw(Math.min(list.length - 1, i + parts.length - (cur ? 0 : 1)));
        });
        host.addEventListener('keydown', (e) => {
          if (!e.target.classList.contains('en-val')) return;
          const i = +e.target.dataset.i;
          if (e.key === 'Enter') {
            e.preventDefault();
            if (i === list.length - 1) { list.push(''); draw(i + 1); }
            else draw(i + 1);
          } else if (e.key === 'Backspace' && !e.target.value && list.length > 1) {
            e.preventDefault();
            list.splice(i, 1);
            draw(Math.max(0, i - 1));
          }
        });
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          const act = b.dataset.act;
          if (act === 'add') { list.push(''); draw(list.length - 1); return; }
          const i = +b.closest('.en-row').dataset.i;
          if (act === 'del') { list.splice(i, 1); if (!list.length) list.push(''); draw(Math.min(i, list.length - 1)); }
          else if (act === 'up' && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(i - 1); }
          else if (act === 'down' && i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(i + 1); }
        });
        draw(0);
      },
      onOk: (body) => {
        const vals = list.map(s => s.trim()).filter(Boolean);
        if (!vals.length) { toast('Добавьте хотя бы одно значение', 'error'); return false; }
        const seen = new Set();
        const dup = vals.find(v => { const k = v.toLowerCase(); if (seen.has(k)) return true; seen.add(k); return false; });
        if (dup) {
          toast('Значение «' + dup + '» повторяется', 'error');
          body.querySelectorAll('.en-val').forEach(inp => {
            if (inp.value.trim().toLowerCase() === dup.toLowerCase()) inp.closest('.en-row').classList.add('invalid');
          });
          return false;
        }
        return vals;
      }
    });
  }

  // ─── Разбор вставленного списка атрибутов ────────────────
  const PASTE_HEAD_COMM = /^(комментари[йи]|описание|примечание|comments?|description)(\s|:|$)/i;
  const PASTE_HEAD_NAME = /^(название|наименование|имя)\s+(атрибута|поля|столбца|колонки)|^(attribute|column|field)(\s+name)?$|^атрибут$/i;

  /** Имя атрибута/таблицы из вставки: пробелы → «_», лишняя пунктуация по краям убирается */
  function cleanIdent(s) {
    return String(s || '').replace(/[ \s]+/g, ' ').trim()
      .replace(/^[«"'`]+|[»"'`.;:]+$/g, '').trim().replace(/ /g, '_');
  }
  const cleanText = (s) => String(s || '').replace(/[ \s]+/g, ' ').trim().replace(/[;,]+$/, '').trim();

  /** Деление по запятым и переводам строк — кроме запятых внутри скобок */
  function splitTopLevel(text) {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of text) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if ((ch === ',' || ch === ';' || ch === '\n') && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim()).filter(Boolean);
  }

  /**
   * Список атрибутов из скопированного текста. Понимает:
   *  - таблицу из Excel/Word: «имя ⇥ комментарий» (строка заголовка пропускается);
   *  - «комментарий (имя), комментарий (имя)» — через запятую или с новой строки;
   *  - столбик или перечень имён через запятую.
   * Возвращает { kind: 'table' | 'paren' | 'list', items: [{ name, comment }] }.
   */
  function parseAttrPaste(raw) {
    const text = String(raw || '').replace(/\r/g, '');
    const lines = text.split('\n').filter(l => l.trim());
    if (!lines.length) return { kind: 'list', items: [] };
    let kind, items = [];
    if (lines.some(l => l.includes('\t'))) {
      kind = 'table';
      items = lines.map(l => {
        const c = l.split('\t');
        return { name: cleanIdent(c[0]), comment: cleanText(c[1]) };
      });
      if (items.length > 1 && (PASTE_HEAD_NAME.test(items[0].name.replace(/_/g, ' ')) || PASTE_HEAD_COMM.test(items[0].comment))) items.shift();
    } else if (/\([^()]*\S[^()]*\)/.test(text)) {
      // «номер студенческого билета (student_id_number), фамилия (last_name)»
      kind = 'paren';
      let carry = '';
      splitTopLevel(text).forEach(tok => {
        const m = tok.match(/^(.*?)\s*\(([^()]+)\)\s*[.;]?$/);
        if (m && cleanIdent(m[2])) {
          const comment = cleanText((carry ? carry + ', ' : '') + m[1]);
          items.push({ name: cleanIdent(m[2]), comment });
          carry = '';
        } else {
          // кусок без скобок — продолжение комментария, разорванного запятой
          carry = carry ? carry + ', ' + tok : tok;
        }
      });
      if (carry) splitTopLevel(carry).forEach(t => items.push({ name: cleanIdent(t), comment: '' }));
    } else {
      kind = 'list';
      items = splitTopLevel(text).map(t => ({ name: cleanIdent(t), comment: '' }));
      if (items.length > 1 && PASTE_HEAD_NAME.test(items[0].name.replace(/_/g, ' '))) items.shift();
    }
    // без пустых имён и повторов внутри вставки
    const seen = new Set();
    items = items.filter(d => {
      const k = d.name.toLowerCase();
      if (!d.name || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { kind, items };
  }

  function uniqueTableName(base, selfId) {
    const taken = new Set(state.entities.filter(e => e.id !== selfId).map(e => tableNameOf(e).toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    let i = 2;
    while (taken.has((base + '_' + i).toLowerCase())) i++;
    return base + '_' + i;
  }

  // ─── Модальное окно свойств сущности ─────────────────────
  /**
   * Все правки идут в черновик и применяются кнопкой «Применить» одним шагом истории.
   * Инфологическая: имя, ключ. Логическая и физическая: имя, ключ, тип, ограничения.
   * Порядок — перетаскиванием за ручку; перенос между «Ключ» и «Атрибуты» меняет признак PK.
   */
  async function openEntityModal(id, focusAttrId) {
    const ent = findEntity(id);
    if (!ent) return;
    selectedId = id;
    selectedType = 'entity';
    selectedIds = [id];
    selectedRelIds = [];
    render();

    const rel = isRelational();
    const shadow = !!ent.shadow;
    const draft = JSON.parse(JSON.stringify(ent.attributes || []));
    const byId = (aid) => draft.find(a => a.id === aid);
    const groupOf = (a) => a.isFK ? 'fk' : (a.isPK ? 'key' : 'mid');
    const draftType = (a) => {
      if (a.isFK) return resolvedType(a);
      if (a.dataType) return a.dataType;
      if (a.isPK) return 'INTEGER';
      return guessTypeName(a.name);
    };
    const draftLen = (a) => a.isFK ? resolvedLength(a) : (Number(a.length) || 255);
    const relCount = state.relationships.filter(r => r.leftEntityId === ent.id || r.rightEntityId === ent.id).length;

    const rowHtml = (a) => {
      const locked = !!a.generated && (a.isFK || !shadow);
      const pkLock = a.isFK ? !shadow : locked;
      const singlePK = a.isPK && draft.filter(x => x.isPK).length === 1;
      const g = groupOf(a);
      const handle = `<span class="ae-handle" title="Перетащите, чтобы изменить порядок">
        <svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg></span>`;
      const nameCell = `<input class="ae-name" type="text" data-k="name" value="${esc(a.name)}" ${locked ? 'readonly title="Имя внешнего ключа задаётся связью"' : ''} spellcheck="false" placeholder="имя_атрибута">`;
      const commentCell = `<input class="ae-comment" type="text" data-k="comment" value="${esc(a.comment || '')}" placeholder="комментарий" title="Комментарий к атрибуту: что в нём хранится">`;
      const pkCell = `<label class="ae-tog ae-pk ${a.isPK ? 'on' : ''} ${pkLock ? 'dis' : ''}" title="${a.isFK ? (shadow ? 'Включить все поля этого внешнего ключа в первичный ключ связки' : 'Внешний ключ') : 'Первичный ключ'}">
        <input type="checkbox" data-k="isPK" ${a.isPK ? 'checked' : ''} ${pkLock ? 'disabled' : ''}>${a.isFK ? (a.isPK ? 'PK·FK' : 'FK') : 'PK'}</label>`;
      const del = locked
        ? `<span class="ae-del ae-lock" title="Создан связью «${esc((findRel(String(a.fkRelId || '').split('#')[0]) || {}).name || '')}» и удаляется вместе с ней">${ICONS.lock}</span>`
        : `<button type="button" class="ae-del" data-act="del" title="Удалить атрибут">${ICONS.x}</button>`;
      if (!rel) {
        return `<div class="ae-row ${locked ? 'locked' : ''}" data-aid="${a.id}" data-group="${g}">${handle}${nameCell}${commentCell}${pkCell}${del}</div>`;
      }
      const t = draftType(a);
      const typeOpts = MYSQL_TYPES.map(tp => `<option value="${tp}" ${t === tp ? 'selected' : ''}>${tp}</option>`).join('');
      let extra = '';
      if (t === 'VARCHAR') extra = `<input class="ae-len" type="number" min="1" max="65535" data-k="length" value="${draftLen(a)}" ${locked ? 'disabled' : ''} title="Длина VARCHAR">`;
      else if (t === 'ENUM') {
        const ev = enumList(parentPk(a) || a);
        extra = `<button type="button" class="ae-enum-btn ${ev.length ? '' : 'empty'}" data-act="enum" ${locked ? 'disabled' : ''} title="${ev.length ? esc(ev.join(', ')) : 'Задать значения ENUM'}">${ICONS.list}<span>${ev.length ? ev.length + ' знач.' : 'Значения…'}</span></button>`;
      }
      const nn = a.isPK || a.notNull;
      const aiOk = t === 'INTEGER' && !a.isFK;
      const chip = (k, label, on, disabled, title) =>
        `<label class="ae-chip ${on ? 'on' : ''} ${disabled ? 'dis' : ''}" title="${title}"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}>${label}</label>`;
      return `<div class="ae-row ${locked ? 'locked' : ''}" data-aid="${a.id}" data-group="${g}">
        ${handle}${nameCell}${commentCell}${pkCell}
        <div class="ae-type">
          <select data-k="dataType" ${locked ? 'disabled title="Тип внешнего ключа совпадает с ключом родителя"' : 'title="Тип MySQL"'}>${typeOpts}</select>${extra}
        </div>
        <div class="ae-cons">
          ${chip('notNull', 'NOT NULL', nn, a.isPK || locked, a.isPK ? 'Первичный ключ всегда NOT NULL' : locked ? (shadow ? 'Для строки связки обязательны оба участника' : 'Задаётся участием связи') : 'Значение обязательно')}
          ${chip('unique', 'UNIQUE', !!a.unique || singlePK, singlePK, singlePK ? 'Первичный ключ уникален' : 'Значения не повторяются')}
          ${chip('autoInc', 'AI', aiOk && !!a.autoInc, !aiOk, aiOk ? 'AUTO_INCREMENT — счётчик' : 'AUTO_INCREMENT только для INTEGER')}
          <input class="ae-def" type="text" data-k="defaultValue" value="${esc(a.defaultValue || '')}" ${locked || a.autoInc ? 'disabled' : ''} placeholder="DEFAULT" title="Значение по умолчанию">
        </div>
        ${del}
      </div>`;
    };

    const groupBlock = (g, title, hint, list) => `
      <div class="ae-group" data-group="${g}">
        <div class="ae-gtitle"><span>${title}</span><span class="ae-ghint">${hint}</span></div>
        <div class="ae-list" data-group="${g}">${list.map(rowHtml).join('') || '<div class="ae-empty">Перетащите сюда атрибут</div>'}</div>
      </div>`;

    const renderAttrs = (body) => {
      const host = body.querySelector('#ae-host');
      const keys = draft.filter(a => groupOf(a) === 'key');
      const mids = draft.filter(a => groupOf(a) === 'mid');
      const fks = draft.filter(a => groupOf(a) === 'fk');
      let html = '';
      if (rel) {
        html += `<div class="ae-head"><span></span><span>Имя</span><span>Комментарий</span><span>Ключ</span><span>Тип</span><span>Ограничения</span><span></span></div>`;
      } else {
        html += `<div class="ae-head chen"><span></span><span>Имя</span><span>Комментарий</span><span>Ключ</span><span></span></div>`;
      }
      html += groupBlock('key', 'Первичный ключ', 'над чертой', keys);
      html += groupBlock('mid', 'Атрибуты', rel ? 'под чертой' : 'видны в логической и физической', mids);
      if (rel && fks.length) html += groupBlock('fk', 'Внешние ключи', 'создаются связями', fks);
      host.innerHTML = html;
      host.classList.toggle('chen', !rel);
    };

    /** Порядок черновика = порядок строк в DOM; группа строки задаёт признак PK */
    const syncOrderFromDom = (body) => {
      const order = [];
      body.querySelectorAll('.ae-list').forEach(list => {
        const g = list.dataset.group;
        list.querySelectorAll('.ae-row').forEach(row => {
          const a = byId(row.dataset.aid);
          if (!a) return;
          if (!a.isFK) {
            const wantPK = g === 'key';
            if (a.isPK !== wantPK) {
              a.isPK = wantPK;
              if (wantPK) a.notNull = true;
            }
          }
          order.push(a);
        });
      });
      draft.filter(a => !order.includes(a)).forEach(a => order.push(a));
      draft.splice(0, draft.length, ...order);
    };

    /** Перетаскивание строк за ручку (pointer events — работает и с тачпадом/сенсором) */
    const enableDrag = (body) => {
      const host = body.querySelector('#ae-host');
      host.addEventListener('pointerdown', (e) => {
        const handle = e.target.closest('.ae-handle');
        if (!handle) return;
        const row = handle.closest('.ae-row');
        const a = byId(row.dataset.aid);
        if (!a) return;
        e.preventDefault();
        const allowed = a.isFK ? ['fk'] : ['key', 'mid'];
        const lists = [...host.querySelectorAll('.ae-list')].filter(l => allowed.includes(l.dataset.group));
        const rect = row.getBoundingClientRect();
        const ghost = row.cloneNode(true);
        ghost.classList.add('ae-ghost');
        ghost.style.width = rect.width + 'px';
        ghost.style.left = rect.left + 'px';
        ghost.style.top = rect.top + 'px';
        ghost.style.setProperty('--ae-cols', getComputedStyle(host).getPropertyValue('--ae-cols'));
        document.body.appendChild(ghost);
        const offY = e.clientY - rect.top;
        row.classList.add('ae-placeholder');
        host.classList.add('dragging');
        lists.forEach(l => l.classList.add('drop-ok'));
        const move = (ev) => {
          ghost.style.top = (ev.clientY - offY) + 'px';
          let target = null, best = Infinity;
          lists.forEach(l => {
            const r = l.getBoundingClientRect();
            const d = ev.clientY < r.top ? r.top - ev.clientY : ev.clientY > r.bottom ? ev.clientY - r.bottom : 0;
            if (d < best) { best = d; target = l; }
          });
          if (!target) return;
          lists.forEach(l => l.classList.toggle('drop-here', l === target));
          const empty = target.querySelector('.ae-empty');
          if (empty) empty.remove();
          const rows = [...target.querySelectorAll('.ae-row')].filter(r => r !== row);
          const before = rows.find(r => {
            const rr = r.getBoundingClientRect();
            return ev.clientY < rr.top + rr.height / 2;
          });
          if (before) { if (row.nextSibling !== before) target.insertBefore(row, before); }
          else if (target.lastElementChild !== row) target.appendChild(row);
          const scroller = body;
          const sr = scroller.getBoundingClientRect();
          if (ev.clientY < sr.top + 30) scroller.scrollTop -= 8;
          else if (ev.clientY > sr.bottom - 30) scroller.scrollTop += 8;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          ghost.remove();
          host.classList.remove('dragging');
          syncOrderFromDom(body);
          renderAttrs(body);
          const moved = host.querySelector(`.ae-row[data-aid="${a.id}"]`);
          if (moved) { moved.classList.add('flash'); }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      });
    };

    const res = await showModal({
      title: shadow ? 'Сущность-связка' : 'Свойства сущности',
      subtitle: shadow
        ? 'Создана связью m:n. Имя общее со связью; можно добавить собственные атрибуты.'
        : modeLabel(viewMode, true) + ' модель · связей: ' + relCount + '. Имя, ключи и атрибуты общие для всех трёх моделей.',
      icon: shadow ? 'rel' : 'entity',
      size: rel ? 'xl' : 'md',
      okText: 'Применить',
      note: rel ? 'Строки можно перетаскивать за ⋮⋮' : '',
      leftAction: { text: shadow ? 'Удалить связь m:n' : 'Удалить сущность', value: '__delete' },
      bodyHtml: `
    <div class="field-row field ent-top ${rel ? 'with-table' : ''}">
      <div>
        <label class="field-label" for="ent-p-name">${shadow ? 'Имя связки (= имя связи)' : 'Имя сущности'}</label>
        <input id="ent-p-name" type="text" value="${esc(ent.name)}" spellcheck="false">
      </div>
      ${rel ? `<div>
        <label class="field-label" for="ent-p-table">Название таблицы</label>
        <input id="ent-p-table" type="text" value="${esc(ent.tableName || '')}" spellcheck="false" placeholder="${esc(cleanIdent(ent.name) || 'table_name')}" title="Показывается на логической и физической моделях и в таблицах структуры. Пусто — используется имя сущности.">
      </div>` : ''}
      <div>
        <label class="field-label" for="ent-p-width">Ширина на схеме, px</label>
        <input id="ent-p-width" type="number" min="120" max="640" step="10" value="${entityWidth(ent)}">
      </div>
    </div>
    <div class="ae-bar">
      <span class="field-label" style="margin:0">Атрибуты</span>
      <span class="ae-bar-hint">${rel
        ? 'Тип внешнего ключа берётся у ключа родителя, NOT NULL — из участия связи.'
        : 'На инфологической схеме видны только ключи. Типы и ограничения — в логической и физической модели.'}</span>
    </div>
    <div id="ae-host" class="ae-host"></div>
    <div class="ae-add">
      <button type="button" class="btn" data-act="add-mid"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Атрибут</button>
      <button type="button" class="btn ghost" data-act="add-key"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Ключевой атрибут</button>
      <span class="ae-paste-hint"><b>Ctrl+V</b> — вставка списка атрибутов: <i>фамилия (last_name), имя (first_name)</i> — в скобках имя, перед ним комментарий; столбик имён или таблица «имя — комментарий» из Excel и Word. Пробелы в именах заменяются на «_». Столбик, вставленный в поле комментария, раскладывается по строкам вниз.</span>
    </div>`,
      focusSelector: focusAttrId ? '#__none' : '#ent-p-name',
      onOpen: (body) => {
        renderAttrs(body);
        enableDrag(body);
        const host = body.querySelector('#ae-host');
        host.addEventListener('input', (e) => {
          const k = e.target.dataset.k;
          const row = e.target.closest('.ae-row');
          if (!k || !row) return;
          const a = byId(row.dataset.aid);
          if (!a) return;
          if (k === 'name' || k === 'enumValues' || k === 'defaultValue' || k === 'comment') {
            a[k] = e.target.value;
            row.classList.remove('invalid');
          } else if (k === 'length') {
            a.length = Math.max(1, Math.min(65535, parseInt(e.target.value, 10) || 255));
          }
          if (k === 'name' && !a.dataType && rel) {
            // тип угадывается по имени — показать актуальный
            const sel = row.querySelector('select[data-k="dataType"]');
            if (sel && sel.value !== draftType(a)) {
              const pos = e.target.selectionStart;
              const tmp = document.createElement('div');
              tmp.innerHTML = rowHtml(a).trim();
              const fresh = tmp.firstElementChild;
              row.replaceWith(fresh);
              const inp = fresh.querySelector('.ae-name');
              inp.focus();
              inp.setSelectionRange(pos, pos);
            }
          }
        });
        host.addEventListener('change', (e) => {
          const k = e.target.dataset.k;
          const row = e.target.closest('.ae-row');
          if (!k || !row) return;
          const a = byId(row.dataset.aid);
          if (!a) return;
          if (k === 'isPK') {
            a.isPK = e.target.checked;
            if (a.isPK) a.notNull = true;
            if (shadow && a.isFK) {
              draft.filter(x => x.isFK && x.fkRelId === a.fkRelId).forEach(x => {
                x.isPK = a.isPK;
                x.notNull = true;
              });
            }
            // ключ уходит наверх, обычный атрибут — вниз
            const idx = draft.indexOf(a);
            draft.splice(idx, 1);
            if (a.isPK) {
              const lastKey = draft.map(groupOf).lastIndexOf('key');
              draft.splice(lastKey + 1, 0, a);
            } else {
              draft.push(a);
            }
          } else if (k === 'dataType') {
            a.dataType = e.target.value;
            if (a.dataType === 'VARCHAR' && !a.length) a.length = 255;
            if (a.dataType !== 'INTEGER') a.autoInc = false;
            if (a.dataType === 'ENUM' && !enumList(a).length) setTimeout(() => editEnum(a), 0);
          } else if (k === 'notNull' || k === 'unique') {
            a[k] = e.target.checked;
          } else if (k === 'autoInc') {
            a.autoInc = e.target.checked;
            if (a.autoInc) { a.notNull = true; a.defaultValue = ''; }
          } else return;
          renderAttrs(body);
          const moved = host.querySelector(`.ae-row[data-aid="${a.id}"]`);
          if (moved && k === 'isPK') moved.classList.add('flash');
        });
        const editEnum = async (a) => {
          const vals = await openEnumEditor(a.name || 'атрибут', enumList(a));
          if (vals) a.enumValues = vals.join(', ');
          renderAttrs(body);
          const row = host.querySelector(`.ae-row[data-aid="${a.id}"]`);
          if (row && vals) row.classList.add('flash');
        };
        const add = (asKey) => {
          const names = new Set(draft.map(a => String(a.name || '').toLowerCase()));
          let n = draft.filter(a => !a.isFK).length + 1;
          let nm = asKey ? 'ID' : 'Атрибут' + n;
          while (names.has(nm.toLowerCase())) nm = (asKey ? 'Ключ' : 'Атрибут') + (++n);
          const a = { id: uid(), name: nm, isPK: !!asKey, isFK: false, notNull: !!asKey };
          if (asKey) {
            const lastKey = draft.map(groupOf).lastIndexOf('key');
            draft.splice(lastKey + 1, 0, a);
          } else {
            const firstFk = draft.findIndex(x => x.isFK);
            if (firstFk < 0) draft.push(a); else draft.splice(firstFk, 0, a);
          }
          renderAttrs(body);
          focusRowName(body, a.id, true);
        };
        body.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-act]');
          if (!btn) return;
          const act = btn.dataset.act;
          if (act === 'enum') {
            const row = btn.closest('.ae-row');
            const a = byId(row && row.dataset.aid);
            if (a) editEnum(a);
          } else if (act === 'add-mid') add(false);
          else if (act === 'add-key') add(true);
          else if (act === 'del') {
            const row = btn.closest('.ae-row');
            const a = byId(row && row.dataset.aid);
            if (!a || (a.generated && (a.isFK || !shadow))) return;
            draft.splice(draft.indexOf(a), 1);
            renderAttrs(body);
          }
        });
        // ─── Вставка списком из буфера (Excel, Word, текст) ───
        // Столбик имён → новые атрибуты. Таблица «имя ⇥ комментарий» → атрибуты с комментариями
        // (у уже существующих имён обновляется комментарий). Столбик в поле комментария →
        // комментарии построчно, начиная с этой строки.
        const flashRows = (ids) => ids.forEach(id => {
          const r = host.querySelector(`.ae-row[data-aid="${id}"]`);
          if (r) r.classList.add('flash');
        });
        const onPaste = (e) => {
          if (!host.isConnected || !isModalOpen()) { document.removeEventListener('paste', onPaste, true); return; }
          if (document.querySelector('.modal-backdrop.inner')) return;
          const t = e.target && e.target.dataset ? e.target : null;
          const k = t && t.dataset.k;
          if (k === 'defaultValue' || k === 'length') return;
          if (t && (t.id === 'ent-p-name' || t.id === 'ent-p-width')) {
            // одно имя в поле сущности — обычная вставка; список — в атрибуты
            const peek = (e.clipboardData || window.clipboardData).getData('text');
            if (!/[\n\t,(]/.test(String(peek || '').trim())) return;
          }
          if (t && t.id === 'ent-p-table') {
            // название таблицы: пробелы → «_»
            const v = cleanIdent((e.clipboardData || window.clipboardData).getData('text'));
            if (!v) return;
            e.preventDefault();
            t.setRangeText(v, t.selectionStart, t.selectionEnd, 'end');
            return;
          }
          const text = (e.clipboardData || window.clipboardData).getData('text');
          if (!text || !text.trim()) return;
          const lines = text.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
          const hasTab = /\t/.test(text);
          const hasParen = /\([^()]*\S[^()]*\)/.test(text);
          const inComment = k === 'comment';

          // 1) столбик комментариев → построчно вниз от текущей строки
          if (inComment && !hasTab && !hasParen) {
            if (lines.length < 2) return; // обычная вставка в поле
            e.preventDefault();
            e.stopPropagation();
            const order = [...host.querySelectorAll('.ae-row')].map(r => byId(r.dataset.aid)).filter(Boolean);
            const start = order.indexOf(byId(t.closest('.ae-row').dataset.aid));
            const vals = lines.map(cleanText);
            if (vals.length > 1 && PASTE_HEAD_COMM.test(vals[0])) vals.shift();
            const touched = [];
            let over = 0;
            vals.forEach((v, i) => {
              const a = order[start + i];
              if (!a) { if (v) over++; return; }
              if (v) { a.comment = v; touched.push(a.id); }
            });
            renderAttrs(body);
            flashRows(touched);
            toast('Комментариев вставлено: ' + touched.length + (over ? '. Не хватило строк для ' + over : ''), over ? '' : 'success');
            return;
          }

          const parsed = parseAttrPaste(text);
          const data = parsed.items;
          if (!data.length) return;
          // одно имя без скобок и таблицы — обычная вставка; в поле имени пробелы → «_»
          if (data.length === 1 && parsed.kind === 'list') {
            if (k === 'name' && !t.readOnly && /\s/.test(text.trim())) {
              e.preventDefault();
              t.setRangeText(data[0].name, t.selectionStart, t.selectionEnd, 'end');
              t.dispatchEvent(new Event('input', { bubbles: true }));
            }
            return;
          }
          if (inComment && data.length === 1) return; // «текст (пояснение)» в комментарии — как есть
          e.preventDefault();
          e.stopPropagation();

          // 2) список атрибутов: «комментарий (имя), …», столбик имён, таблица «имя — комментарий»
          const key = (s) => String(s || '').trim().toLowerCase();
          const byName = new Map(draft.map(a => [key(a.name), a]));
          // строка, в поле имени которой вставили: пустую или с именем по умолчанию заменяем
          const a0 = k === 'name' ? byId(t.closest('.ae-row').dataset.aid) : null;
          let reuse = a0 && !a0.generated && !a0.isFK && (!key(a0.name) || /^(атрибут|ключ)\d+$/.test(key(a0.name))) ? a0 : null;
          if (reuse) byName.delete(key(reuse.name));
          let insertAt = a0 && !a0.isPK && !a0.isFK ? draft.indexOf(a0) + 1 : -1;
          if (insertAt < 0) {
            const firstFk = draft.findIndex(x => x.isFK);
            insertAt = firstFk < 0 ? draft.length : firstFk;
          }
          const added = [], updated = [];
          let same = 0;
          data.forEach(d => {
            const ex = byName.get(key(d.name));
            if (ex) {
              if (d.comment && ex.comment !== d.comment) { ex.comment = d.comment; updated.push(ex.id); }
              else same++;
              return;
            }
            let a;
            if (reuse) { a = reuse; a.name = d.name; reuse = null; }
            else {
              a = { id: uid(), name: d.name, isPK: false, isFK: false, notNull: false };
              draft.splice(insertAt++, 0, a);
            }
            if (d.comment) a.comment = d.comment;
            byName.set(key(d.name), a);
            added.push(a.id);
          });
          renderAttrs(body);
          flashRows(added.concat(updated));
          const first = host.querySelector(`.ae-row[data-aid="${added[0] || updated[0]}"]`);
          if (first) first.scrollIntoView({ block: 'nearest' });
          const parts = [];
          if (added.length) parts.push('добавлено атрибутов: ' + added.length);
          if (updated.length) parts.push('комментариев обновлено: ' + updated.length);
          if (same) parts.push('уже были: ' + same);
          const msg = parts.join(', ');
          toast(msg.charAt(0).toUpperCase() + msg.slice(1), added.length || updated.length ? 'success' : '');
        };
        document.addEventListener('paste', onPaste, true);

        if (focusAttrId === '__new') add(false);
        else if (focusAttrId) setTimeout(() => focusRowName(body, focusAttrId, false), 60);
      },
      onOk: () => {
        const name = ($('#ent-p-name').value || '').trim();
        if (!name) { toast('Имя сущности не может быть пустым', 'error'); $('#ent-p-name').focus(); return false; }
        if (state.entities.some(x => x.id !== ent.id && (x.name || '').toLowerCase() === name.toLowerCase())) {
          toast('Сущность «' + name + '» уже есть', 'error');
          $('#ent-p-name').focus();
          return false;
        }
        const seen = new Map();
        let bad = null;
        draft.forEach(a => {
          const nm = String(a.name || '').trim();
          if (!nm) { bad = bad || { a, msg: 'У атрибута нет имени' }; return; }
          const key = nm.toLowerCase();
          if (seen.has(key)) bad = bad || { a, msg: 'Атрибут «' + nm + '» повторяется' };
          seen.set(key, a);
        });
        if (bad) {
          toast(bad.msg, 'error');
          const row = $('#ae-host').querySelector(`.ae-row[data-aid="${bad.a.id}"]`);
          if (row) { row.classList.add('invalid'); focusRowName($('#modal-body'), bad.a.id, true); }
          return false;
        }
        let tableName = ent.tableName || '';
        const tInp = $('#ent-p-table');
        if (tInp) {
          tableName = cleanIdent(tInp.value);
          const tKey = (tableName || name).toLowerCase();
          const clash = state.entities.find(x => x.id !== ent.id && tableNameOf(x).toLowerCase() === tKey);
          if (clash) {
            toast('Название таблицы «' + (tableName || name) + '» уже занято: «' + clash.name + '»', 'error');
            tInp.focus();
            return false;
          }
        }
        return { name, tableName, width: $('#ent-p-width').value };
      }
    });
    if (res === '__delete') { deleteSelected(); return; }
    if (!res) return;

    draft.forEach(a => {
      a.name = String(a.name || '').trim();
      if (a.isPK) { a.notNull = true; if (draft.filter(x => x.isPK).length === 1) a.unique = false; }
      if (a.autoInc && (draftType(a) !== 'INTEGER' || a.isFK)) a.autoInc = false;
      if (!a.defaultValue) delete a.defaultValue;
      a.comment = String(a.comment || '').trim();
      if (!a.comment) delete a.comment;
      if (!a.unique) delete a.unique;
      if (!a.autoInc) delete a.autoInc;
    });
    ent.attributes = draft;
    ent.name = res.name;
    if (res.tableName && res.tableName !== res.name) ent.tableName = res.tableName;
    else delete ent.tableName;
    if (shadow && ent.relId) {
      const r = findRel(ent.relId);
      if (r) r.name = ent.name;
    }
    setEntityWidth(ent, res.width);
    pushHistory();
    render();
    generateSchema();
    toast((isRelational() ? 'Таблица «' + tableNameOf(ent) : 'Сущность «' + ent.name) + '» обновлена', 'success');
  }

  function focusRowName(body, aid, select) {
    const row = body && body.querySelector(`.ae-row[data-aid="${aid}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.classList.add('flash');
    const inp = row.querySelector('.ae-name');
    if (inp && !inp.readOnly) { inp.focus(); if (select) inp.select(); }
  }

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ─── Изменение сущностей, атрибутов и связей ─────────────
  function updateEntityName(name) {
    const e = findEntity(selectedId);
    if (!e) return;
    if (state.entities.some(x => x.id !== e.id && x.name.toLowerCase() === name.toLowerCase())) {
      toast('Имя сущности должно быть уникальным', 'error');
      return;
    }
    e.name = name.trim() || (e.shadow ? 'Связь' : 'Сущность');
    if (e.shadow && e.relId) {
      const r = findRel(e.relId);
      if (r) r.name = e.name;
    }
    pushHistory();
    render();
    generateSchema();
  }

  function updateEntityWidth(value) {
    const e = findEntity(selectedId);
    if (!e) return;
    setEntityWidth(e, value);
    pushHistory();
    render();
  }

  function addAttr() {
    const e = findEntity(selectedId);
    if (!e) return;
    if (!e.attributes) e.attributes = [];
    e.attributes.push({ id: uid(), name: 'Атрибут' + (e.attributes.length + 1), isPK: false, isFK: false, notNull: false });
    pushHistory();
    render();
    generateSchema();
  }

  function updateAttrName(idx, name) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      toast('Этот атрибут задаётся связью', 'error');
      render();
      return;
    }
    const names = e.attributes.map((a, i) => i === idx ? name : a.name);
    if (names.filter(n => n.toLowerCase() === name.toLowerCase()).length > 1) {
      toast('Имя атрибута должно быть уникальным внутри сущности', 'error');
      return;
    }
    e.attributes[idx].name = name.trim() || 'атрибут';
    pushHistory();
    render();
    generateSchema();
  }

  function updateAttrType(idx, type) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      toast('Тип внешнего ключа берётся у первичного ключа родителя', 'error');
      render();
      return;
    }
    if (!MYSQL_TYPES.includes(type)) return;
    e.attributes[idx].dataType = type;
    if (type === 'VARCHAR' && !e.attributes[idx].length) e.attributes[idx].length = 255;
    pushHistory();
    render();
  }

  function updateAttrLength(idx, value) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx] || e.attributes[idx].generated) return;
    const n = Math.max(1, Math.min(65535, parseInt(value, 10) || 255));
    e.attributes[idx].length = n;
    if (!e.attributes[idx].dataType) e.attributes[idx].dataType = 'VARCHAR';
    pushHistory();
    render();
  }

  function updateAttrEnum(idx, value) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx] || e.attributes[idx].generated) return;
    e.attributes[idx].enumValues = String(value || '').trim();
    e.attributes[idx].dataType = 'ENUM';
    pushHistory();
    render();
  }

  function updateAttrNull(idx, checked) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].isPK || e.attributes[idx].generated) return;
    e.attributes[idx].notNull = !!checked;
    pushHistory();
    render();
  }

  function moveAttr(idx, dir) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes || !e.attributes[idx]) return;
    const key = isKeyAttr(e.attributes[idx]);
    const group = e.attributes
      .map((a, i) => ({ a, i }))
      .filter(it => isKeyAttr(it.a) === key && (isRelational() || !(it.a.generated && it.a.isFK)));
    const pos = group.findIndex(it => it.i === idx);
    const next = pos + dir;
    if (pos < 0 || next < 0 || next >= group.length) return;
    const j = group[next].i;
    const tmp = e.attributes[idx];
    e.attributes[idx] = e.attributes[j];
    e.attributes[j] = tmp;
    pushHistory();
    render();
    generateSchema();
  }

  function togglePK(idx) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated || e.attributes[idx].isFK) {
      toast('Внешний ключ нельзя сделать первичным здесь', 'error');
      return;
    }
    e.attributes[idx].isPK = !e.attributes[idx].isPK;
    if (e.attributes[idx].isPK) e.attributes[idx].notNull = true;
    pushHistory();
    render();
    generateSchema();
  }

  function deleteAttr(idx) {
    const e = findEntity(selectedId);
    if (!e || !e.attributes[idx]) return;
    if (e.attributes[idx].generated) {
      toast('Атрибут создан связью и удаляется вместе с ней', 'error');
      return;
    }
    e.attributes.splice(idx, 1);
    pushHistory();
    render();
    generateSchema();
  }

  function updateRelName(name) {
    const r = findRel(selectedId);
    if (!r) return;
    r.name = name.trim() || 'Связь';
    const j = state.entities.find(e => e.shadow && e.relId === r.id);
    if (j) j.name = r.name;
    pushHistory();
    render();
    generateSchema();
  }

  function updateRelType(type) {
    const r = findRel(selectedId);
    if (!r) return;
    r.type = type;
    // sync cardinalities
    if (type === '1:n') { r.leftCardinality = '1'; r.rightCardinality = 'n'; }
    else if (type === 'n:1') { r.leftCardinality = 'n'; r.rightCardinality = '1'; }
    else { r.leftCardinality = 'm'; r.rightCardinality = 'n'; }
    pushHistory();
    render();
    generateSchema();
  }

  function updateRelCard(side, val) {
    const r = findRel(selectedId);
    if (!r) return;
    if (side === 'left') r.leftCardinality = val;
    else r.rightCardinality = val;
    // infer type
    const lc = r.leftCardinality, rc = r.rightCardinality;
    if ((lc === '1' && (rc === 'n' || rc === 'm')) || ((lc === 'n' || lc === 'm') && rc === '1')) {
      r.type = lc === '1' ? '1:n' : 'n:1';
    } else {
      r.type = 'm:n';
    }
    pushHistory();
    render();
    generateSchema();
  }

  function updateRelPart(side, val) {
    const r = findRel(selectedId);
    if (!r) return;
    if (side === 'left') r.leftParticipation = val;
    else r.rightParticipation = val;
    pushHistory();
    render();
    generateSchema();
  }

  function updateRelEntity(side, entityId) {
    const r = findRel(selectedId);
    if (!r) return;
    if (!findEntity(entityId)) {
      toast('Сущность не найдена', 'error');
      return;
    }
    const oldKey = pairKey(r.leftEntityId, r.rightEntityId);
    if (side === 'left') {
      if (entityId === r.rightEntityId) {
        toast('Левая и правая сущность должны различаться', 'error');
        return;
      }
      r.leftEntityId = entityId;
    } else {
      if (entityId === r.leftEntityId) {
        toast('Левая и правая сущность должны различаться', 'error');
        return;
      }
      r.rightEntityId = entityId;
    }
    // переразвести старую и новую пары
    state.relationships
      .filter(x => pairKey(x.leftEntityId, x.rightEntityId) === oldKey
        || pairKey(x.leftEntityId, x.rightEntityId) === pairKey(r.leftEntityId, r.rightEntityId))
      .forEach(placeRelationship);
    pushHistory();
    render();
    generateSchema();
  }

  /** Удаление выделенного — с подтверждением в модальном окне */
  async function deleteSelected() {
    if (!selectedId && !selectedIds.length) return;
    const entityMode = selectedType === 'entity' || selectedIds.length > 0;
    let title, details, apply;
    if (entityMode) {
      const ids = selectedIds.length ? selectedIds.slice() : (selectedId ? [selectedId] : []);
      const idSet = new Set(ids);
      const relKill = new Set();
      state.entities.forEach(e => {
        if (e.shadow && idSet.has(e.id)) relKill.add(e.relId);
      });
      state.relationships.forEach(r => {
        if (idSet.has(r.leftEntityId) || idSet.has(r.rightEntityId)) relKill.add(r.id);
      });
      const ents = ids.map(findEntity).filter(Boolean);
      const onlyShadow = ents.length === 1 && ents[0].shadow;
      title = onlyShadow ? 'Удалить связь m:n?' : (ents.length > 1 ? `Удалить сущности (${ents.length})?` : 'Удалить сущность?');
      const relNames = [...relKill].map(findRel).filter(Boolean).map(r => '«' + esc(r.name) + '»');
      details = `<div class="modal-hint tight">${onlyShadow
        ? 'Сущность-связка существует, пока есть связь m:n. Будет удалена связь ' + relNames.join(', ') + '.'
        : 'Будут удалены: ' + ents.map(e => '<b>' + esc(e.name) + '</b>').join(', ') + '.'}</div>`
        + (!onlyShadow && relNames.length
          ? `<div class="note-box" style="margin:12px 0 0">Вместе с ${ents.length > 1 ? 'ними' : 'ней'} исчезнут связи: ${relNames.join(', ')}. Внешние ключи у других сущностей тоже пропадут.</div>`
          : '');
      apply = () => {
        state.relationships = state.relationships.filter(r => !relKill.has(r.id));
        state.entities = state.entities.filter(e => !idSet.has(e.id) && !(e.shadow && relKill.has(e.relId)));
      };
    } else {
      const rid = selectedId;
      const r = findRel(rid);
      if (!r) return;
      title = 'Удалить связь?';
      details = `<div class="modal-hint tight">Связь <b>«${esc(r.name)}»</b> между «${esc((findEntity(r.leftEntityId) || {}).name)}» и «${esc((findEntity(r.rightEntityId) || {}).name)}» будет удалена${isMN(r) ? ' вместе с сущностью-связкой' : ', а внешний ключ уберётся'}.</div>`;
      apply = () => {
        state.relationships = state.relationships.filter(x => x.id !== rid);
        state.entities = state.entities.filter(e => !(e.shadow && e.relId === rid));
      };
    }
    const ok = await showModal({
      title, icon: 'trash', iconTone: 'danger',
      subtitle: 'Действие можно отменить через Ctrl+Z.',
      bodyHtml: details,
      okText: 'Удалить', okVariant: 'solid-danger'
    });
    if (!ok) return;
    apply();
    selectedId = null;
    selectedType = null;
    selectedIds = [];
    selectedRelIds = [];
    pushHistory();
    render();
    generateSchema();
    toast('Удалено. Ctrl+Z — вернуть');
  }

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
    drawExportMarkers(g, NS, 130, 55, 230, 55, lc, lp, col);
    drawExportMarkers(g, NS, 330, 55, 230, 55, rc, rp, col);
    const d = document.createElementNS(NS, 'polygon');
    d.setAttribute('points', '230,27 276,55 230,83 184,55');
    d.setAttribute('fill', '#fff7ed'); d.setAttribute('stroke', '#c2410c'); d.setAttribute('stroke-width', '2');
    g.appendChild(d);
    appendDiamondLabel(g, NS, 230, 55, cut(relName || 'Связь', 22), { fill: '#c2410c', fontSize: 10, fontWeight: '700', fontFamily: font, maxWidth: 66 });
    box(10, lName);
    box(330, rName);
    return svg;
  }

  function describeRel(lName, rName, type, part, relName) {
    const L = '«' + esc(lName) + '»', R = '«' + esc(rName) + '»';
    let s;
    if (type === 'm:n') s = `Каждый ${L} связан с несколькими ${R}, и наоборот. В логической модели появится сущность-связка «${esc(relName || 'Связь')}».`;
    else if (type === 'n:1') s = `Несколько ${L} относятся к одному ${R}. Внешний ключ попадёт в ${L}.`;
    else s = `Один ${L} связан с несколькими ${R}. Внешний ключ попадёт в ${R}.`;
    return s + (part === 'mandatory' ? ' Участие обязательное с обеих сторон.' : ' Участие необязательное с обеих сторон.');
  }

  /** Мастер связи: создание (leftId, rightId) или правка (rel) */
  async function relationshipDialog({ leftId, rightId, rel }) {
    let L = rel ? rel.leftEntityId : leftId;
    let R = rel ? rel.rightEntityId : rightId;
    const initName = rel ? rel.name : 'Связь' + (state.relationships.length + 1);
    const initType = rel ? (['1:n', 'n:1', 'm:n'].includes(rel.type) ? rel.type : '1:n') : '1:n';
    const initPart = rel ? (participationOf(rel) || rel.leftParticipation || 'mandatory') : 'mandatory';
    const entOpts = (cur) => state.entities.filter(e => !e.shadow).map(e =>
      `<option value="${esc(e.id)}" ${e.id === cur ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
    const seg = (name, val, items) => '<div class="seg">' + items.map(([v, label]) =>
      `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${label}</span></label>`).join('') + '</div>';
    const result = await showModal({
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
      <input id="rel-name" type="text" value="${esc(initName)}" spellcheck="false" placeholder="ИЗУЧАЕТ">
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
          const le = findEntity(L), re = findEntity(R);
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
        const name = ($('#rel-name').value || '').trim();
        if (!name) { toast('Введите имя связи', 'error'); $('#rel-name').focus(); return false; }
        if (L === R) { toast('Левая и правая сущность должны различаться', 'error'); return false; }
        return {
          name,
          type: $('input[name="rel-type"]:checked').value,
          part: $('input[name="rel-part"]:checked').value
        };
      }
    });
    if (!result || result === '__delete') return result;
    return Object.assign(result, { leftId: L, rightId: R });
  }

  async function createRelationshipBetween(aId, bId) {
    const res = await relationshipDialog({ leftId: aId, rightId: bId });
    connectFrom = null;
    if (!res) { setTool('select'); setStatus('Создание связи отменено'); return; }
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
    state.relationships.push(rel);
    relSiblingInfo(rel).siblings.forEach(placeRelationship);
    selectedId = rel.id;
    selectedType = 'relationship';
    selectedRelIds = [rel.id];
    selectedIds = [];
    pushHistory();
    setTool('select');
    generateSchema();
    toast('Связь «' + rel.name + '» создана', 'success');
  }

  async function editRelationship(relId) {
    const rel = findRel(relId || selectedId);
    if (!rel) return;
    selectedId = rel.id;
    selectedType = 'relationship';
    selectedRelIds = [rel.id];
    selectedIds = [];
    render();
    const res = await relationshipDialog({ rel });
    if (res === '__delete') { deleteSelected(); return; }
    if (!res) return;
    const oldKey = pairKey(rel.leftEntityId, rel.rightEntityId);
    const [lc, rc] = cardsForType(res.type);
    rel.name = res.name;
    rel.type = res.type;
    rel.leftEntityId = res.leftId;
    rel.rightEntityId = res.rightId;
    rel.leftCardinality = lc;
    rel.rightCardinality = rc;
    rel.leftParticipation = res.part;
    rel.rightParticipation = res.part;
    const j = state.entities.find(e => e.shadow && e.relId === rel.id);
    if (j) j.name = rel.name;
    const newKey = pairKey(rel.leftEntityId, rel.rightEntityId);
    state.relationships
      .filter(x => { const k = pairKey(x.leftEntityId, x.rightEntityId); return k === oldKey || k === newKey; })
      .forEach(placeRelationship);
    selectedId = rel.id;
    selectedType = 'relationship';
    pushHistory();
    render();
    generateSchema();
    toast('Связь обновлена', 'success');
  }

  /** Мастер новой сущности: имя, ключ, атрибуты списком */
  async function createEntityAt(p) {
    let n = state.entities.filter(e => !e.shadow).length + 1;
    let defName = 'Сущность' + n;
    while (state.entities.some(e => (e.name || '').toLowerCase() === defName.toLowerCase())) defName = 'Сущность' + (++n);
    const res = await showModal({
      title: 'Новая сущность',
      subtitle: 'Имя обычно записывают существительным в единственном числе.',
      icon: 'entity',
      okText: 'Добавить',
      bodyHtml: `
    <div class="field">
      <label class="field-label" for="ent-name">Имя сущности</label>
      <input id="ent-name" type="text" value="${esc(defName)}" spellcheck="false" placeholder="СТУДЕНТ">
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
          const n = parseAttrPaste(ta.value).items.length;
          cnt.textContent = n ? 'Будет добавлено атрибутов: ' + n + '.' : '';
        };
        ta.addEventListener('input', upd);
      },
      onOk: () => {
        const name = ($('#ent-name').value || '').trim();
        if (!name) { toast('Введите имя сущности', 'error'); return false; }
        if (state.entities.some(e => (e.name || '').toLowerCase() === name.toLowerCase())) {
          toast('Сущность «' + name + '» уже есть', 'error');
          $('#ent-name').focus();
          return false;
        }
        const pk = ($('#ent-pk').value || '').trim() || 'ID';
        const seen = new Set([pk.toLowerCase()]);
        const lines = parseAttrPaste($('#ent-attrs').value || '').items;
        const attrs = lines.filter(d => {
          if (seen.has(d.name.toLowerCase())) return false;
          seen.add(d.name.toLowerCase());
          return true;
        });
        return { name, pk, attrs };
      }
    });
    setTool('select');
    if (!res) return;
    const ent = {
      id: uid(),
      name: res.name,
      x: snapOn() ? snapV(p.x - ENTITY_W / 2) : p.x - ENTITY_W / 2,
      y: snapOn() ? snapV(p.y - 30) : p.y - 30,
      attributes: [{ id: uid(), name: res.pk, isPK: true, isFK: false, notNull: true }]
        .concat(res.attrs.map(a => Object.assign({ id: uid(), name: a.name, isPK: false, isFK: false, notNull: false }, a.comment ? { comment: a.comment } : {})))
    };
    state.entities.push(ent);
    selectedId = ent.id;
    selectedType = 'entity';
    selectedIds = [ent.id];
    selectedRelIds = [];
    pushHistory();
    render();
    generateSchema();
    toast('Сущность «' + ent.name + '» добавлена', 'success');
  }

  // ─── Справка, проверка, экспорт ─────────────────────────

  function showHelp() {
    const k = (...keys) => '<span class="keys">' + keys.map(x => '<kbd>' + x + '</kbd>').join('') + '</span>';
    const legend = [
      ['1', 'mandatory', 'Ровно один (обязательно)'],
      ['1', 'optional', 'Ноль или один'],
      ['n', 'mandatory', 'Один или много'],
      ['n', 'optional', 'Ноль или много']
    ];
    showModal({
      title: 'Справка',
      subtitle: 'Горячие клавиши, обозначения и порядок работы над лабораторной.',
      icon: 'help',
      size: 'lg',
      hideOk: true,
      cancelText: 'Понятно',
      bodyHtml: `
    <div class="help-grid">
      <div>
        <h4>Горячие клавиши</h4>
        <ul class="kbd-list">
          <li>Выделение / Сущность ${k('V', 'E')}</li>
          <li>Связь / Удаление ${k('R', 'D')}</li>
          <li>Свойства выделенного ${k('Enter')}</li>
          <li>Свойства / атрибут под курсором <span class="keys"><kbd>2× клик</kbd></span></li>
          <li>Меню объекта <span class="keys"><kbd>Правый клик</kbd></span></li>
          <li>Выделение рамкой ${k('Shift', 'тянуть')}</li>
          <li>Выделить всё ${k('Ctrl', 'A')}</li>
          <li>Копировать / Вставить ${k('Ctrl', 'C')}${k('Ctrl', 'V')}</li>
          <li>Дублировать ${k('Ctrl', 'D')}</li>
          <li>Найти сущность ${k('Ctrl', 'F')}</li>
          <li>Отменить / Повторить ${k('Ctrl', 'Z')}${k('Ctrl', 'Y')}</li>
          <li>Удалить выделенное ${k('Del')}</li>
          <li>Авторасклад­ка ${k('Shift', 'L')}</li>
          <li>Сетка / Миникарта ${k('G')}${k('M')}</li>
          <li>Вписать схему в экран ${k('F')}</li>
          <li>Сохранить / Открыть ${k('Ctrl', 'S')}${k('Ctrl', 'O')}</li>
          <li>Экспорт схемы и таблиц ${k('Ctrl', 'E')}</li>
        </ul>
        <div class="modal-hint">Порядок атрибутов меняется перетаскиванием за ⋮⋮ — слева от выделенной сущности на холсте или в окне свойств. Перенос в блок ключа делает атрибут ключом.</div>
      </div>
      <div>
        <h4>Нотация «воронья лапа»</h4>
        <div id="help-legend"></div>
        <h4 style="margin-top:18px">Порядок работы</h4>
        <ol class="steps-list">
          <li><b>Инфологическая:</b> сущности, ключи и связи с типом и участием.</li>
          <li><b>Логическая:</b> проверьте внешние ключи и сущности-связки m:n, добавьте атрибуты.</li>
          <li><b>Физическая:</b> задайте типы MySQL и NOT NULL, затем экспортируйте схему.</li>
        </ol>
      </div>
    </div>`,
      onOpen: (body) => {
        const host = body.querySelector('#help-legend');
        const NS = 'http://www.w3.org/2000/svg';
        legend.forEach(([card, part, label]) => {
          const row = document.createElement('div');
          row.className = 'legend-row';
          const svg = document.createElementNS(NS, 'svg');
          svg.setAttribute('width', '120'); svg.setAttribute('height', '30'); svg.setAttribute('viewBox', '0 0 120 30');
          const edge = document.createElementNS(NS, 'rect');
          edge.setAttribute('x', 0); edge.setAttribute('y', 2); edge.setAttribute('width', 8); edge.setAttribute('height', 26);
          edge.setAttribute('fill', '#eef0ff'); edge.setAttribute('stroke', '#1e293b'); edge.setAttribute('stroke-width', '2');
          svg.appendChild(edge);
          const l = document.createElementNS(NS, 'line');
          l.setAttribute('x1', 8); l.setAttribute('y1', 15); l.setAttribute('x2', 116); l.setAttribute('y2', 15);
          l.setAttribute('stroke', '#1e293b'); l.setAttribute('stroke-width', '2');
          svg.appendChild(l);
          drawExportMarkers(svg, NS, 8, 15, 116, 15, card, part, '#1e293b');
          row.appendChild(svg);
          const span = document.createElement('span');
          span.textContent = label;
          row.appendChild(span);
          host.appendChild(row);
        });
      }
    });
  }

  function showValidation() {
    const { errors, warns, hints } = validate();
    const item = (cls, ico, text) => `<div class="validation-msg ${cls}"><span class="vm-ico">${ico}</span><div>${esc(text)}</div></div>`;
    let list = errors.map(e => item('error', '!', e)).join('') + warns.map(w => item('warn', '?', w)).join('');
    if (!list) list = item('ok', '✓', 'Структурных ошибок нет.');
    const nfInfo = {
      '1НФ': 'Атомарность: в ячейке одно значение, нет повторяющихся групп.',
      '2НФ': 'Каждый неключевой атрибут зависит от всего составного ключа.',
      '3НФ': 'Неключевые атрибуты не зависят друг от друга (нет транзитивных зависимостей).',
      'Связка': 'Сущность-связка m:n обычно идентифицируется парой внешних ключей.'
    };
    const hintHtml = hints.length
      ? hints.map(h => `<div class="validation-msg info"><span class="vm-ico nf">${esc(h.nf)}</span><div>${esc(h.text)}<div class="vm-advice">${esc(h.advice)}</div></div></div>`).join('')
      : item('ok', '✓', 'Явных нарушений нормальных форм не найдено.');
    const used = [...new Set(hints.map(h => h.nf))];
    const real = state.entities.filter(e => !e.shadow).length;
    showModal({
      title: 'Проверка модели',
      subtitle: 'Структура проверяется после каждого изменения. Подсказки по нормализации — эвристики по именам атрибутов.',
      icon: errors.length ? 'warn' : 'check',
      iconTone: errors.length ? 'danger' : (warns.length ? 'warn' : 'success'),
      size: 'md',
      hideOk: true,
      cancelText: 'Закрыть',
      bodyHtml: `
    <div class="summary-row">
      <div class="summary-pill err"><div class="n">${errors.length}</div><div class="l">ошибок</div></div>
      <div class="summary-pill wrn"><div class="n">${warns.length}</div><div class="l">предупреждений</div></div>
      <div class="summary-pill inf"><div class="n">${hints.length}</div><div class="l">по нормализации</div></div>
      <div class="summary-pill"><div class="n">${real} / ${state.relationships.length}</div><div class="l">сущн. / связей</div></div>
    </div>
    <div class="vm-section">Структура модели</div>
    ${list}
    <div class="vm-section">Нормализация</div>
    ${used.length ? '<div class="nf-legend">' + used.map(n => `<span><b>${esc(n)}</b> — ${esc(nfInfo[n] || '')}</span>`).join('') + '</div>' : ''}
    ${hintHtml}`
    });
  }

  // ═══ Экспорт структуры таблиц (Word .docx / буфер обмена) ═
  /** Данные таблиц: по одной на сущность, сначала обычные, затем связки m:n */
  function structureTables() {
    syncModel();
    const ents = state.entities.filter(e => !e.shadow).concat(state.entities.filter(e => e.shadow));
    return ents.map(e => ({
      name: tableNameOf(e) || 'Сущность',
      rows: attrsForMode(e, 'physical').map(a => {
        const t = resolvedType(a);
        return {
          name: a.name || '',
          type: t,
          max: t === 'VARCHAR' ? String(resolvedLength(a)) : '',
          notNull: (a.isPK || a.notNull) ? 'да' : '',
          comment: a.comment || ''
        };
      })
    }));
  }
  function structureAuthorLine() {
    if (!isProtected()) return '';
    sealState();
    const a = state.author;
    return `${a.fio} · группа ${a.group} · вариант ${a.variant} · ${a.tampered ? 'ПОДПИСЬ НАРУШЕНА ' : 'подпись '}${shortSig()}`;
  }

  /** HTML с инлайновыми стилями: для предпросмотра и вставки в Word через буфер */
  function structureHtml(tables, start) {
    const font = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:12pt;color:#000";
    const cell = 'border:1px solid #000;padding:3pt 5.4pt;vertical-align:middle';
    let html = '';
    tables.forEach((t, i) => {
      html += `<p style="${font};text-align:right;margin:12pt 0 10pt">Таблица ${start + i} – Структура таблицы <b>${esc(t.name)}</b></p>`;
      html += `<table border="1" cellspacing="0" cellpadding="0" width="100%" style="border-collapse:collapse;table-layout:fixed;width:100%;${font}"><tr>`
        + ST_HEAD.map((h, c) => `<th width="${Math.round(ST_COLS[c] / 107.62)}%" style="${cell};text-align:center;font-weight:bold">${h.map(esc).join('<br>')}</th>`).join('') + '</tr>';
      t.rows.forEach(r => {
        html += '<tr>' + [r.name, r.type, r.max, r.notNull, r.comment]
          .map(v => `<td style="${cell};text-align:left;word-wrap:break-word">${esc(v) || '&nbsp;'}</td>`).join('') + '</tr>';
      });
      html += '</table>';
    });
    const au = structureAuthorLine();
    if (au) html += `<p style="${font};font-size:9pt;color:#555;text-align:right;margin:10pt 0 0">${esc(au)}</p>`;
    return html;
  }
  function structureText(tables, start) {
    return tables.map((t, i) => [`Таблица ${start + i} – Структура таблицы ${t.name}`,
      ST_HEAD.map(h => h.join(' ')).join('\t')]
      .concat(t.rows.map(r => [r.name, r.type, r.max, r.notNull, r.comment].join('\t'))).join('\n')).join('\n\n');
  }

  async function copyRich(html, text) {
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' })
        })]);
        return true;
      }
    } catch (e) { /* запасной путь ниже */ }
    const box = document.createElement('div');
    box.contentEditable = 'true';
    box.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px;background:#fff;color:#000';
    box.innerHTML = html;
    document.body.appendChild(box);
    const range = document.createRange();
    range.selectNodeContents(box);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { }
    sel.removeAllRanges();
    box.remove();
    return ok;
  }

  async function exportStructure(fmt, start) {
    const tables = structureTables();
    if (!tables.length) { toast('Нет сущностей для экспорта', 'error'); return; }
    if (fmt === 'copy') {
      const ok = await copyRich(structureHtml(tables, start), structureText(tables, start));
      if (ok) authorLog('таблицы структуры скопированы в буфер');
      toast(ok ? `Таблиц скопировано: ${tables.length}. Вставьте в отчёт (Ctrl+V)` : 'Не удалось скопировать — скачайте файл Word', ok ? 'success' : 'error');
      return;
    }
    authorLog('экспорт таблиц структуры (Word)');
    const blob = buildStructureDocx(tables, start, structureAuthorLine());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'er-tables.docx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`Word-файл со структурой таблиц (${tables.length}) скачан`, 'success');
  }

  async function showExport(preset) {
    const rel = isRelational();
    const pickedRels = (selectedRelIds || []).filter(id => findRel(id));
    const pairReady = !rel && (selectedIds.length === 2 || (pickedRels.length === 1 && selectedIds.length === 0));
    const scope0 = preset === 'tables' ? 'tables' : (preset === 'pair' && !rel) ? 'pair' : 'all';
    const pairDesc = rel
      ? 'Только в инфологической модели.'
      : pairReady ? 'Выбранные сущности и связь между ними.'
        : 'Сначала выделите 2 сущности или одну связь.';
    const nTables = state.entities.length;
    const res = await showModal({
      title: 'Экспорт',
      subtitle: 'Схема — картинкой, структура таблиц — документом Word для отчёта.',
      icon: 'download',
      size: 'lg',
      okText: 'Скачать',
      bodyHtml: `
    <div class="field">
      <span class="field-label">Что выгрузить</span>
      <div class="choice-grid three">
        <label class="choice"><input type="radio" name="ex-scope" value="all" ${scope0 === 'all' ? 'checked' : ''}>
          <div class="c-title">${ICONS.schema}Вся схема</div>
          <div class="c-desc">Текущая ${modeLabel(viewMode)} модель целиком.</div></label>
        <label class="choice ${rel ? 'disabled' : ''}"><input type="radio" name="ex-scope" value="pair" ${scope0 === 'pair' ? 'checked' : ''} ${rel ? 'disabled' : ''}>
          <div class="c-title">${ICONS.pair}Пара сущностей</div>
          <div class="c-desc">${pairDesc}</div></label>
        <label class="choice"><input type="radio" name="ex-scope" value="tables" ${scope0 === 'tables' ? 'checked' : ''}>
          <div class="c-title">${ICONS.table}Структура таблиц</div>
          <div class="c-desc">Столбцы, типы, обязательность и комментарии — по таблице на сущность.</div></label>
      </div>
    </div>
    <div class="field" id="ex-img">
      <span class="field-label">Формат</span>
      <div class="choice-grid">
        <label class="choice"><input type="radio" name="ex-fmt" value="png" checked>
          <div class="c-title">${ICONS.image}PNG</div>
          <div class="c-desc">Картинка в двойном разрешении — для отчёта в Word. Белый фон.</div></label>
        <label class="choice"><input type="radio" name="ex-fmt" value="svg">
          <div class="c-title">${ICONS.vector}SVG</div>
          <div class="c-desc">Вектор, масштабируется без потери качества.</div></label>
      </div>
    </div>
    <div id="ex-tbl" style="display:none">
      <div class="field">
        <span class="field-label">Формат</span>
        <div class="choice-grid">
          <label class="choice"><input type="radio" name="ex-tfmt" value="docx" checked>
            <div class="c-title">${ICONS.file}Word (.docx)</div>
            <div class="c-desc">Готовый документ: подписи «Таблица N – Структура таблицы …» и таблицы.</div></label>
          <label class="choice"><input type="radio" name="ex-tfmt" value="copy">
            <div class="c-title">${ICONS.copy}Скопировать</div>
            <div class="c-desc">В буфер обмена — чтобы вставить таблицы прямо в свой отчёт.</div></label>
        </div>
      </div>
      <div class="st-bar">
        <label for="ex-start">Нумерация таблиц с</label>
        <input id="ex-start" type="number" min="1" max="999" value="1">
        <span class="st-count">Таблиц: ${nTables}</span>
      </div>
      <div class="st-preview" id="ex-preview"></div>
    </div>`,
      onOpen: (body) => {
        const okBtn = $('#modal-ok');
        const startOf = () => Math.max(1, Math.min(999, parseInt(body.querySelector('#ex-start').value, 10) || 1));
        const sync = () => {
          const tables = body.querySelector('input[name="ex-scope"]:checked').value === 'tables';
          body.querySelector('#ex-img').style.display = tables ? 'none' : '';
          body.querySelector('#ex-tbl').style.display = tables ? '' : 'none';
          okBtn.textContent = tables && body.querySelector('input[name="ex-tfmt"]:checked').value === 'copy' ? 'Скопировать' : 'Скачать';
          if (tables) {
            const t = structureTables();
            body.querySelector('#ex-preview').innerHTML = t.length ? structureHtml(t, startOf()) : '<div class="st-empty">В схеме нет сущностей</div>';
          }
        };
        body.querySelectorAll('input[type="radio"]').forEach(r => r.addEventListener('change', sync));
        body.querySelector('#ex-start').addEventListener('input', sync);
        sync();
      },
      onOk: () => {
        const scope = $('input[name="ex-scope"]:checked').value;
        if (scope === 'tables') {
          if (!state.entities.length) { toast('Нет сущностей для экспорта', 'error'); return false; }
          return { scope, fmt: $('input[name="ex-tfmt"]:checked').value, start: Math.max(1, Math.min(999, parseInt($('#ex-start').value, 10) || 1)) };
        }
        const fmt = $('input[name="ex-fmt"]:checked').value;
        if (scope === 'pair' && !pairReady) {
          toast('Для экспорта пары выделите 2 сущности или одну связь', 'error');
          return false;
        }
        if (scope === 'all' && !getContentBounds()) {
          toast('Нет объектов для экспорта', 'error');
          return false;
        }
        return { scope, fmt };
      }
    });
    if (!res) return;
    if (res.scope === 'tables') exportStructure(res.fmt, res.start);
    else if (res.scope === 'pair') runPairExport(res.fmt);
    else if (res.fmt === 'svg') exportSVG();
    else exportPNG();
  }

  // ─── Взаимодействие с холстом (клик, drag, панорама) ────
  function svgPoint(evt) {
    const svg = $('#canvas-svg');
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX;
    pt.y = evt.clientY;
    const ctm = svg.getScreenCTM().inverse();
    const p = pt.matrixTransform(ctm);
    return { x: (p.x - panX) / scale, y: (p.y - panY) / scale };
  }

  function onCanvasClick(evt) {
    if (isDragging) return;
    const target = evt.target;
    const id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    const type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;

    if (tool === 'delete' && id && (type === 'entity' || type === 'relationship')) {
      selectedId = id;
      selectedType = type;
      selectedIds = type === 'entity' ? [id] : [];
      selectedRelIds = type === 'relationship' ? [id] : [];
      render();
      deleteSelected();
      return;
    }

    if (tool === 'entity') {
      if (didDrag) return;
      createEntityAt(svgPoint(evt));
      return;
    }

    if (tool === 'relationship') {
      if (type === 'entity' && id) {
        const picked = findEntity(id);
        if (picked && picked.shadow) {
          toast('Сущность-связка появляется из связи m:n', 'error');
          return;
        }
        if (!connectFrom) {
          connectFrom = id;
          setStatus('Теперь выберите вторую сущность');
          setHint('Первая: «' + (picked.name || '') + '». Теперь выберите вторую сущность');
          render();
        } else if (connectFrom !== id) {
          const first = connectFrom;
          setHint('');
          createRelationshipBetween(first, id);
        }
      }
      return;
    }

    // select tool: empty canvas click clears selection (object select is on mousedown)
    if (tool === 'select' && !id && !didDrag) {
      selectedId = null;
      selectedType = null;
      selectedIds = [];
      selectedRelIds = [];
      render();
    }
  }

  function applySelection(id, type, shiftKey) {
    if (type === 'entity') {
      if (shiftKey) {
        let ids = selectedIds.slice();
        if (!ids.length && selectedType === 'entity' && selectedId) ids = [selectedId];
        if (ids.includes(id)) ids = ids.filter(x => x !== id);
        else ids.push(id);
        selectedIds = [...new Set(ids)];
        selectedId = selectedIds.length ? selectedIds[selectedIds.length - 1] : null;
        selectedType = selectedId ? 'entity' : null;
      } else {
        selectedId = id;
        selectedType = 'entity';
        selectedIds = [id];
        selectedRelIds = [];
      }
    } else if (type === 'relationship') {
      if (shiftKey) {
        // Shift+связь — добавить/убрать связь, сущности не сбрасывать
        let rids = selectedRelIds.slice();
        if (!rids.length && selectedType === 'relationship' && selectedId) rids = [selectedId];
        if (rids.includes(id)) rids = rids.filter(x => x !== id);
        else rids.push(id);
        selectedRelIds = [...new Set(rids)];
        selectedId = selectedRelIds.length ? selectedRelIds[selectedRelIds.length - 1] : selectedId;
        selectedType = selectedRelIds.length ? 'relationship' : (selectedIds.length ? 'entity' : null);
      } else {
        selectedId = id;
        selectedType = 'relationship';
        selectedRelIds = [id];
        selectedIds = [];
      }
    }
    const parts = [];
    if (selectedIds.length) parts.push('сущн.: ' + selectedIds.length);
    if (selectedRelIds.length) parts.push('связей: ' + selectedRelIds.length);
    setStatus(parts.length ? 'Выбрано — ' + parts.join(', ') : (selectedId ? 'Выбрано' : 'Готово'));
  }

  function startPan(evt) {
    isPanning = true;
    dragStart = { x: evt.clientX - panX, y: evt.clientY - panY };
    $('#canvas-svg').classList.add('panning');
    evt.preventDefault();
  }

  let lastDown = null;
  let dragGroup = null;        // [{ e, ox, oy }] — перемещение нескольких сущностей
  let collapseOnClick = null;  // щелчок без сдвига по члену мультивыбора → оставить одну
  let marquee = null;          // выделение рамкой (Shift + перетаскивание по пустому месту)
  let attrDrag = null;         // перетаскивание атрибута прямо на холсте
  const GRID = 20;

  const snapOn = () => !!(state.settings && state.settings.snap);
  const snapV = (v) => Math.round(v / GRID) * GRID;

  function onMouseDown(evt) {
    didDrag = false;
    closeContextMenu();
    if (evt.button !== 0) return;

    const target = evt.target;
    const id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    const type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;

    // Двойной щелчок определяем сами: холст перерисовывается между щелчками,
    // поэтому штатное событие dblclick теряет исходный элемент
    const now = Date.now();
    if (tool === 'select' && id && (type === 'entity' || type === 'relationship') && !evt.shiftKey
      && lastDown && lastDown.id === id && now - lastDown.t < 380
      && Math.hypot(evt.clientX - lastDown.x, evt.clientY - lastDown.y) < 6) {
      lastDown = null;
      evt.preventDefault();
      if (type === 'entity') {
        const ent = findEntity(id);
        openEntityModal(id, ent ? attrIdAt(ent, svgPoint(evt).y) : null);
      } else editRelationship(id);
      return;
    }
    lastDown = { id, t: now, x: evt.clientX, y: evt.clientY };

    // Пустое место: Shift — рамка выделения, иначе сдвиг холста
    if (!id && tool === 'select') {
      if (evt.shiftKey) { startMarquee(evt); return; }
      startPan(evt);
      return;
    }
    if (!id) return;

    // Перетаскивание атрибута за ручку на холсте
    if (tool === 'select' && type === 'attr-grip') {
      const aid = target.dataset.aid || target.closest('[data-aid]')?.dataset?.aid;
      startAttrDrag(evt, id, aid);
      return;
    }

    if (tool === 'select' && type === 'resize') {
      const e = findEntity(id);
      if (!e) return;
      applySelection(id, 'entity', false);
      isResizing = true;
      isDragging = false;
      didDrag = false;
      dragTarget = { id, type: 'entity' };
      dragOriginClient = { x: evt.clientX, y: evt.clientY };
      const p = svgPoint(evt);
      dragStart = { x: p.x, w: entityWidth(e) };
      render();
      return;
    }
    if (tool === 'select' && type === 'relationship' && isRelational()) {
      applySelection(id, type, evt.shiftKey);
      render();
      return;
    }
    if (tool === 'select' && (type === 'entity' || type === 'relationship')) {
      const keepGroup = type === 'entity' && !evt.shiftKey && selectedIds.length > 1 && selectedIds.includes(id);
      collapseOnClick = keepGroup ? id : null;
      if (!keepGroup) applySelection(id, type, evt.shiftKey);
      isDragging = true;
      didDrag = false;
      dragTarget = { id, type };
      dragOriginClient = { x: evt.clientX, y: evt.clientY };
      const p = svgPoint(evt);
      dragGroup = null;
      if (type === 'entity') {
        const e = findEntity(id);
        dragStart = { x: p.x - e.x, y: p.y - e.y };
        if (selectedIds.length > 1 && selectedIds.includes(id)) {
          dragGroup = selectedIds.map(findEntity).filter(Boolean).map(g => ({ e: g, ox: g.x - e.x, oy: g.y - e.y }));
        }
      } else {
        const r = findRel(id);
        dragStart = { x: p.x - (r.x || 0), y: p.y - (r.y || 0) };
      }
      render();
    }
  }

  function onMouseMove(evt) {
    if (marquee) { updateMarquee(evt); return; }
    if (attrDrag) { updateAttrDrag(evt); return; }
    if (isPanning && dragStart) {
      const nx = evt.clientX - dragStart.x;
      const ny = evt.clientY - dragStart.y;
      if (Math.abs(nx - panX) > 2 || Math.abs(ny - panY) > 2) didDrag = true;
      panX = nx;
      panY = ny;
      applyTransform();
      return;
    }
    if (isResizing && dragTarget && dragStart) {
      const e = findEntity(dragTarget.id);
      if (e) {
        didDrag = true;
        const p = svgPoint(evt);
        let w = dragStart.w + (p.x - dragStart.x);
        if (snapOn()) w = snapV(e.x + w) - e.x;
        setEntityWidth(e, w);
        render();
      }
      return;
    }
    if (isDragging && dragTarget && dragStart) {
      if (dragOriginClient) {
        const dx = evt.clientX - dragOriginClient.x;
        const dy = evt.clientY - dragOriginClient.y;
        if (Math.hypot(dx, dy) < 4) return; // порог — не считать микродвижение перетаскиванием
        didDrag = true;
      }
      const p = svgPoint(evt);
      if (dragTarget.type === 'entity') {
        const e = findEntity(dragTarget.id);
        if (e) {
          let nx = p.x - dragStart.x;
          let ny = p.y - dragStart.y;
          if (snapOn()) { nx = snapV(nx); ny = snapV(ny); }
          const moved = new Set();
          if (dragGroup) {
            dragGroup.forEach(g => { g.e.x = nx + g.ox; g.e.y = ny + g.oy; moved.add(g.e.id); });
          } else {
            e.x = nx;
            e.y = ny;
            moved.add(e.id);
          }
          state.relationships.forEach(r => {
            if (moved.has(r.leftEntityId) || moved.has(r.rightEntityId)) placeRelationship(r);
          });
          render();
        }
      } else {
        const r = findRel(dragTarget.id);
        if (r) {
          r.x = p.x - dragStart.x;
          r.y = p.y - dragStart.y;
          if (snapOn()) {
            r.x = snapV(r.x + DIAMOND_RX) - DIAMOND_RX;
            r.y = snapV(r.y + DIAMOND_RY) - DIAMOND_RY;
          }
          render();
        }
      }
    }
  }

  function onMouseUp(evt) {
    if (marquee) { finishMarquee(evt); return; }
    if (attrDrag) { finishAttrDrag(); return; }
    if (isDragging || isResizing) {
      isDragging = false;
      isResizing = false;
      dragTarget = null;
      dragOriginClient = null;
      dragGroup = null;
      if (didDrag) {
        pushHistory();
        autoSave();
      } else if (collapseOnClick) {
        selectedId = collapseOnClick;
        selectedType = 'entity';
        selectedIds = [collapseOnClick];
        selectedRelIds = [];
        render();
      }
      collapseOnClick = null;
    }
    if (isPanning) {
      isPanning = false;
      $('#canvas-svg').classList.remove('panning');
    }
    dragStart = null;
  }

  // ─── Выделение рамкой ────────────────────────────────────
  function startMarquee(evt) {
    const wrap = $('#canvas-wrap').getBoundingClientRect();
    marquee = { x0: evt.clientX, y0: evt.clientY, x1: evt.clientX, y1: evt.clientY, wrap };
    const m = $('#marquee');
    m.style.display = 'block';
    updateMarqueeBox();
    evt.preventDefault();
  }
  function updateMarqueeBox() {
    const m = $('#marquee');
    const { x0, y0, x1, y1, wrap } = marquee;
    m.style.left = (Math.min(x0, x1) - wrap.left) + 'px';
    m.style.top = (Math.min(y0, y1) - wrap.top) + 'px';
    m.style.width = Math.abs(x1 - x0) + 'px';
    m.style.height = Math.abs(y1 - y0) + 'px';
  }
  function updateMarquee(evt) {
    marquee.x1 = evt.clientX;
    marquee.y1 = evt.clientY;
    didDrag = true;
    updateMarqueeBox();
  }
  function finishMarquee() {
    const { x0, y0, x1, y1 } = marquee;
    marquee = null;
    $('#marquee').style.display = 'none';
    if (Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) return;
    const a = svgPoint({ clientX: Math.min(x0, x1), clientY: Math.min(y0, y1) });
    const b = svgPoint({ clientX: Math.max(x0, x1), clientY: Math.max(y0, y1) });
    const hitE = state.entities.filter(e => {
      if (!isRelational() && e.shadow) return false;
      const top = e.y - (isRelational() ? 18 : 0);
      return e.x < b.x && e.x + entityWidth(e) > a.x && top < b.y && e.y + entityHeight(e) > a.y;
    }).map(e => e.id);
    const hitR = isRelational() ? [] : state.relationships.filter(r => {
      if (r.x == null) return false;
      const cx = r.x + DIAMOND_RX, cy = r.y + DIAMOND_RY;
      return cx > a.x && cx < b.x && cy > a.y && cy < b.y;
    }).map(r => r.id);
    selectedIds = [...new Set(selectedIds.concat(hitE))];
    selectedRelIds = [...new Set(selectedRelIds.concat(hitR))];
    if (selectedIds.length) { selectedId = selectedIds[selectedIds.length - 1]; selectedType = 'entity'; }
    else if (selectedRelIds.length) { selectedId = selectedRelIds[selectedRelIds.length - 1]; selectedType = 'relationship'; }
    render();
    const n = hitE.length + hitR.length;
    setStatus(n ? 'Рамкой выбрано объектов: ' + n : 'В рамку ничего не попало');
  }

  // ─── Атрибуты на холсте: строки, ручки, перетаскивание ──
  /** Списки атрибутов, внутри которых допустима перестановка */
  function attrListOf(a) {
    if (a.isFK) return a.isPK ? 'fkKey' : 'fk';
    return a.isPK ? 'ownKey' : 'mid';
  }
  /** Геометрия видимых строк атрибутов сущности в текущем режиме */
  function attrRows(ent) {
    const attrs = shownAttributes(ent);
    const rows = [];
    if (!isRelational()) {
      attrs.forEach((a, i) => rows.push({ a, top: ent.y + TITLE_H + 4 + i * ATTR_H, h: ATTR_H, list: attrListOf(a) }));
      return rows;
    }
    const pkCount = attrs.filter(x => inKeyBlock(x)).length;
    let cursor = ent.y + 6;
    attrs.forEach((a, i) => {
      if (i === pkCount && pkCount > 0) cursor += 8;
      rows.push({ a, top: cursor, h: ATTR_H, list: attrListOf(a) });
      cursor += ATTR_H;
    });
    return rows;
  }

  /** Ручки ⋮⋮ слева от строк у выделенной сущности */
  function appendAttrGrips(parent, ent) {
    if (tool !== 'select' || selectedId !== ent.id || selectedIds.length > 1) return;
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
        c.setAttribute('fill', P.grip);
        c.style.pointerEvents = 'none';
        g.appendChild(c);
      }));
      parent.appendChild(g);
    });
  }

  function startAttrDrag(evt, entId, aid) {
    const ent = findEntity(entId);
    const a = ent && (ent.attributes || []).find(x => x.id === aid);
    if (!a) return;
    evt.preventDefault();
    attrDrag = { entId, aid, list: attrListOf(a), index: null, y: null, moved: false, x0: evt.clientX, y0: evt.clientY };
    const gh = $('#attr-ghost');
    gh.innerHTML = (inKeyBlock(a) ? KEY_ICON_HTML : '') + esc(a.name);
    $('#canvas-svg').classList.add('attr-dragging');
  }

  function updateAttrDrag(evt) {
    const d = attrDrag;
    if (!d.moved && Math.hypot(evt.clientX - d.x0, evt.clientY - d.y0) < 3) return;
    d.moved = true;
    const gh = $('#attr-ghost');
    const wrap = $('#canvas-wrap').getBoundingClientRect();
    gh.style.display = 'block';
    gh.style.left = (evt.clientX - wrap.left + 14) + 'px';
    gh.style.top = (evt.clientY - wrap.top - 12) + 'px';
    const ent = findEntity(d.entId);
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
    render();
  }

  function finishAttrDrag() {
    const d = attrDrag;
    attrDrag = null;
    $('#attr-ghost').style.display = 'none';
    $('#attr-ghost').className = 'attr-ghost';
    $('#canvas-svg').classList.remove('attr-dragging');
    if (!d.moved || d.index == null) { render(); return; }
    const ent = findEntity(d.entId);
    const a = ent && ent.attributes.find(x => x.id === d.aid);
    if (!a) { render(); return; }
    const lists = { ownKey: [], mid: [], fkKey: [], fk: [] };
    ent.attributes.forEach(x => { if (x !== a) lists[attrListOf(x)].push(x); });
    if (!a.isFK) {
      const toKey = d.list === 'ownKey';
      if (a.isPK !== toKey) {
        a.isPK = toKey;
        if (toKey) a.notNull = true;
        toast(toKey ? `«${a.name}» теперь входит в первичный ключ` : `«${a.name}» больше не ключ`);
      }
    }
    lists[d.list].splice(d.index, 0, a);
    // атрибуты, скрытые в текущем режиме, сохраняют порядок внутри своих групп
    ent.attributes = lists.ownKey.concat(lists.mid, lists.fkKey, lists.fk);
    pushHistory();
    render();
    generateSchema();
  }

  /** Индикатор места вставки при перетаскивании атрибута */
  function appendAttrDropLine(world) {
    if (!attrDrag || attrDrag.y == null) return;
    const ent = findEntity(attrDrag.entId);
    if (!ent) return;
    const NS = 'http://www.w3.org/2000/svg';
    const l = document.createElementNS(NS, 'line');
    l.setAttribute('x1', ent.x + 4);
    l.setAttribute('x2', ent.x + entityWidth(ent) - 4);
    l.setAttribute('y1', attrDrag.y);
    l.setAttribute('y2', attrDrag.y);
    l.setAttribute('stroke', P.drop);
    l.setAttribute('stroke-width', '3');
    l.setAttribute('stroke-linecap', 'round');
    l.style.pointerEvents = 'none';
    world.appendChild(l);
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', ent.x + 4);
    c.setAttribute('cy', attrDrag.y);
    c.setAttribute('r', 4);
    c.setAttribute('fill', P.drop);
    world.appendChild(c);
  }

  function onWheel(evt) {
    evt.preventDefault();
    const delta = evt.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.min(3, Math.max(0.2, scale * delta));
    // zoom toward cursor
    const rect = $('#canvas-svg').getBoundingClientRect();
    const mx = evt.clientX - rect.left;
    const my = evt.clientY - rect.top;
    panX = mx - (mx - panX) * (newScale / scale);
    panY = my - (my - panY) * (newScale / scale);
    scale = newScale;
    applyTransform();
  }

  // ─── Индикатор проверки (строка состояния) ──────────────
  function generateSchema() {
    if (typeof document === 'undefined') return;
    const { errors, warns, hints } = validate();
    const chip = $('#val-chip');
    const txt = $('#val-chip-text');
    if (!chip || !txt) return;
    const plural = (n, a, b, c) => {
      const m10 = n % 10, m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return a;
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return b;
      return c;
    };
    if (errors.length) {
      chip.className = 'val-chip error';
      txt.textContent = errors.length + ' ' + plural(errors.length, 'ошибка', 'ошибки', 'ошибок');
    } else if (warns.length) {
      chip.className = 'val-chip warn';
      txt.textContent = warns.length + ' ' + plural(warns.length, 'предупреждение', 'предупреждения', 'предупреждений');
    } else if (hints.length) {
      chip.className = 'val-chip info';
      txt.textContent = 'Нормализация: ' + hints.length + ' ' + plural(hints.length, 'подсказка', 'подсказки', 'подсказок');
    } else {
      chip.className = 'val-chip ok';
      txt.textContent = 'Ошибок нет';
    }
    chip.title = errors.concat(warns, hints.map(h => h.nf + ': ' + h.text)).slice(0, 3).join('\n') || 'Модель корректна';
  }

  // ─── Экспорт: полная схема и пара сущностей (PNG/SVG) ───
  function getContentBounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    state.entities.forEach(e => {
      if (!isRelational() && e.shadow) return;
      minX = Math.min(minX, e.x); minY = Math.min(minY, e.y - (isRelational() ? 20 : 0));
      maxX = Math.max(maxX, e.x + entityWidth(e)); maxY = Math.max(maxY, e.y + entityHeight(e));
    });
    state.relationships.forEach(r => {
      if (isRelational()) return;
      if (r.x != null) {
        minX = Math.min(minX, r.x - 10); minY = Math.min(minY, r.y - 10);
        maxX = Math.max(maxX, r.x + DIAMOND_RX * 2 + 10); maxY = Math.max(maxY, r.y + DIAMOND_RY * 2 + 10);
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
    withLightPalette(() => renderLogical(g, true));
    return { svg, w, h };
  }

  function buildExportSVG() {
    if (P !== PAL_LIGHT) return withLightPalette(buildExportSVG);
    if (isRelational()) return buildLogicalExportSVG();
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

    const exportAttachMap = computeAttachmentMap();

    // Relationships
    state.relationships.forEach(rel => {
      const left = findEntity(rel.leftEntityId);
      const right = findEntity(rel.rightEntityId);
      if (!left || !right) return;
      const { index, total } = relSiblingInfo(rel);
      const diamPos = diamondCenter(left, right, index, total);
      if (total > 1 || rel.x == null || rel.y == null) {
        rel.x = diamPos.cx - DIAMOND_RX;
        rel.y = diamPos.cy - DIAMOND_RY;
      }
      const cx = rel.x + DIAMOND_RX;
      const cy = rel.y + DIAMOND_RY;
      const att = exportAttachMap[rel.id] || {};
      const la = att.leftAttach || entityAttachPoint(left, right);
      const ra = att.rightAttach || entityAttachPoint(right, left);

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
      diamEl.setAttribute('points', `${cx},${cy - DIAMOND_RY} ${cx + DIAMOND_RX},${cy} ${cx},${cy + DIAMOND_RY} ${cx - DIAMOND_RX},${cy}`);
      diamEl.setAttribute('fill', DIAMOND_FILL);
      diamEl.setAttribute('stroke', DIAMOND_STROKE);
      diamEl.setAttribute('stroke-width', '2');
      g.appendChild(diamEl);

      appendDiamondLabel(g, NS, cx, cy, rel.name || 'Связь', {
        fill: DIAMOND_STROKE, fontSize: 11, fontWeight: '700',
        fontFamily: 'Segoe UI, Arial, sans-serif'
      });
    });

    // Entities
    state.entities.forEach(ent => {
      if (ent.shadow) return;
      const eh = entityHeight(ent);
      const ew = entityWidth(ent);
      const rect = document.createElementNS(NS, 'rect');
      rect.setAttribute('x', ent.x); rect.setAttribute('y', ent.y);
      rect.setAttribute('width', ew); rect.setAttribute('height', eh);
      rect.setAttribute('fill', '#ffffff');
      rect.setAttribute('stroke', 'none');
      g.appendChild(rect);

      const titleBg = document.createElementNS(NS, 'rect');
      titleBg.setAttribute('x', ent.x); titleBg.setAttribute('y', ent.y);
      titleBg.setAttribute('width', ew); titleBg.setAttribute('height', TITLE_H);
      titleBg.setAttribute('fill', TITLE_FILL);
      g.appendChild(titleBg);

      const sep = document.createElementNS(NS, 'line');
      sep.setAttribute('x1', ent.x); sep.setAttribute('y1', ent.y + TITLE_H);
      sep.setAttribute('x2', ent.x + ew); sep.setAttribute('y2', ent.y + TITLE_H);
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

      shownAttributes(ent).forEach((attr, i) => {
        const ay = ent.y + TITLE_H + 4 + i * ATTR_H + 14;
        const t = document.createElementNS(NS, 'text');
        if (attr.isPK) appendKeyIcon(g, ent.x + 12, ay - 4, PK, false);
        t.setAttribute('x', ent.x + 12 + KEY_INDENT); t.setAttribute('y', ay);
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
    toast(okMsg, 'success');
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
        toast(okMsg, 'success');
      }, 'image/png');
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      toast('Ошибка экспорта PNG', 'error');
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function exportSVG() {
    const result = stampAuthor(buildExportSVG());
    authorLog('экспорт схемы SVG (' + modeLabel(viewMode) + ')');
    if (!result) { toast('Нет объектов для экспорта', 'error'); return; }
    downloadSvgResult(result, 'er-diagram.svg', 'SVG экспортирован');
  }

  function exportPNG() {
    const result = stampAuthor(buildExportSVG());
    authorLog('экспорт схемы PNG (' + modeLabel(viewMode) + ')');
    if (!result) { toast('Нет объектов для экспорта', 'error'); return; }
    downloadPngResult(result, 'er-diagram.png', 'PNG экспортирован');
  }

  /** Две выбранные сущности + связи между ними, горизонтальная раскладка */
  function getSelectedPair() {
    if (!selectedIds || selectedIds.length !== 2) return null;
    const e1 = findEntity(selectedIds[0]);
    const e2 = findEntity(selectedIds[1]);
    if (!e1 || !e2) return null;
    const rels = state.relationships.filter(r =>
      pairKey(r.leftEntityId, r.rightEntityId) === pairKey(e1.id, e2.id)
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
    const leftEnt = findEntity(rel.leftEntityId);
    const rightEnt = findEntity(rel.rightEntityId);
    if (leftIsOne && !rightIsOne) return [leftEnt, rightEnt];
    if (rightIsOne && !leftIsOne) return [rightEnt, leftEnt];
    if (rel.type === '1:n') return [leftEnt, rightEnt];
    if (rel.type === 'n:1') return [rightEnt, leftEnt];
    return [e1, e2];
  }

  /** Выбор связи между парой: если одна — она, если несколько — модальный список */
  async function pickPairRelationship(rels) {
    if (!rels.length) {
      toast('Между выбранными сущностями нет связи', 'error');
      return null;
    }
    if (rels.length === 1) return rels[0];
    const options = rels.map((r, i) => {
      const label = `${r.name || 'Связь'} — ${r.type} (${r.leftCardinality}/${r.rightCardinality})`;
      return `<option value="${i}">${esc(label)}</option>`;
    }).join('');
    const idx = await showModal({
      title: 'Выбор связи для экспорта',
      bodyHtml: `
    <div class="form-group">
      <label for="modal-rel-select">Связь</label>
      <select id="modal-rel-select">${options}</select>
      <div class="modal-hint">Между выбранными сущностями несколько связей. Выберите нужную из списка.</div>
    </div>`,
      focusSelector: '#modal-rel-select',
      onOk: () => {
        const v = parseInt($('#modal-rel-select').value, 10);
        if (isNaN(v) || v < 0 || v >= rels.length) {
          toast('Выберите связь из списка', 'error');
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
    const lh = entityHeight(leftEnt);
    const rh = entityHeight(rightEnt);
    const lw = entityWidth(leftEnt);
    const rw = entityWidth(rightEnt);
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
      const eh = entityHeight(ent);
      const ew = entityWidth(ent);
      const body = document.createElementNS(NS, 'rect');
      body.setAttribute('x', x); body.setAttribute('y', y);
      body.setAttribute('width', ew); body.setAttribute('height', eh);
      body.setAttribute('fill', '#ffffff'); body.setAttribute('stroke', 'none');
      g.appendChild(body);
      const titleBg = document.createElementNS(NS, 'rect');
      titleBg.setAttribute('x', x); titleBg.setAttribute('y', y);
      titleBg.setAttribute('width', ew); titleBg.setAttribute('height', TITLE_H);
      titleBg.setAttribute('fill', TITLE_FILL);
      g.appendChild(titleBg);
      const sep = document.createElementNS(NS, 'line');
      sep.setAttribute('x1', x); sep.setAttribute('y1', y + TITLE_H);
      sep.setAttribute('x2', x + ew); sep.setAttribute('y2', y + TITLE_H);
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
      shownAttributes(ent).forEach((attr, i) => {
        const ay = y + TITLE_H + 4 + i * ATTR_H + 14;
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
      if (!shownAttributes(ent).length) {
        const t = document.createElementNS(NS, 'text');
        t.setAttribute('x', x + 12); t.setAttribute('y', y + TITLE_H + 18);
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
    diamEl.setAttribute('points', `${cx},${cy - DIAMOND_RY} ${cx + DIAMOND_RX},${cy} ${cx},${cy + DIAMOND_RY} ${cx - DIAMOND_RX},${cy}`);
    diamEl.setAttribute('fill', DIAMOND_FILL);
    diamEl.setAttribute('stroke', DIAMOND_STROKE);
    diamEl.setAttribute('stroke-width', '2');
    g.appendChild(diamEl);

    appendDiamondLabel(g, NS, cx, cy, rel.name || 'Связь', {
      fill: DIAMOND_STROKE, fontSize: 11, fontWeight: '700',
      fontFamily: 'Segoe UI, Arial, sans-serif'
    });

    drawEnt(leftEnt, leftX, leftY);
    drawEnt(rightEnt, rightX, rightY);

    return { svg, w, h, relName: rel.name || 'Связь' };
  }

  async function runPairExport(format) {
    if (isRelational()) {
      toast('Экспорт пары сущностей доступен в инфологической модели. Схему целиком экспортируйте кнопками PNG/SVG.', 'error');
      return;
    }
    // Вариант A: выбрана одна связь → берём её и две сущности по концам
    let e1, e2, rel;

    const pickedRels = (selectedRelIds || [])
      .map(id => findRel(id))
      .filter(Boolean);

    if (pickedRels.length === 1 && selectedIds.length === 0) {
      rel = pickedRels[0];
      e1 = findEntity(rel.leftEntityId);
      e2 = findEntity(rel.rightEntityId);
      if (!e1 || !e2) {
        toast('Связь ссылается на отсутствующие сущности', 'error');
        return;
      }
    } else {
      // Вариант B: ровно 2 сущности (+ опционально выделенная связь)
      if (!selectedIds || selectedIds.length !== 2) {
        toast('Выберите 2 сущности и связь (Shift+клик) или одну связь', 'error');
        return;
      }
      e1 = findEntity(selectedIds[0]);
      e2 = findEntity(selectedIds[1]);
      if (!e1 || !e2) {
        toast('Не удалось определить выбранные сущности', 'error');
        return;
      }
      const pairKeyVal = pairKey(e1.id, e2.id);
      const between = state.relationships.filter(r =>
        pairKey(r.leftEntityId, r.rightEntityId) === pairKeyVal
      );
      if (!between.length) {
        toast('Между выбранными сущностями нет связи', 'error');
        return;
      }
      const selectedBetween = pickedRels.filter(r =>
        pairKey(r.leftEntityId, r.rightEntityId) === pairKeyVal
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
    const prevIds = selectedIds.slice();
    selectedIds = [e1.id, e2.id];
    const result = buildPairExportSVG(rel);
    selectedIds = prevIds;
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

  // ─── Горячие клавиши ─────────────────────────────────────
  function onKeyDown(evt) {
    if (isModalOpen()) return;
    if (evt.target.tagName === 'INPUT' || evt.target.tagName === 'TEXTAREA' || evt.target.tagName === 'SELECT') return;
    const code = evt.code;
    if (evt.ctrlKey || evt.metaKey) {
      // evt.code — работает и при русской раскладке
      if (code === 'KeyZ' && evt.shiftKey) { evt.preventDefault(); redo(); }
      else if (code === 'KeyZ') { evt.preventDefault(); undo(); }
      else if (code === 'KeyY') { evt.preventDefault(); redo(); }
      else if (code === 'KeyS') { evt.preventDefault(); saveProject(); }
      else if (code === 'KeyO') { evt.preventDefault(); openProject(); }
      else if (code === 'KeyE') { evt.preventDefault(); showExport(); }
      else if (code === 'KeyN') { evt.preventDefault(); newProject(); }
      else if (code === 'KeyF') { evt.preventDefault(); openSearch(); }
      else if (code === 'KeyC') { evt.preventDefault(); copySelection(); }
      else if (code === 'KeyV') { evt.preventDefault(); pasteClipboard(null); }
      else if (code === 'KeyD') { evt.preventDefault(); duplicateSelection(); }
      else if (code === 'KeyA') { evt.preventDefault(); selectAll(); }
      return;
    }
    if (evt.altKey) return;
    if (code === 'KeyL' && evt.shiftKey) { evt.preventDefault(); autoLayout(); return; }
    if (code === 'KeyG' && !evt.shiftKey) { toggleSnap(); return; }
    if (code === 'KeyM' && !evt.shiftKey) { toggleMinimap(); return; }
    if (evt.key === 'Delete' || evt.key === 'Backspace') {
      if (selectedId || selectedIds.length) { evt.preventDefault(); deleteSelected(); }
      return;
    }
    if (evt.key === 'F1' || evt.key === '?') { evt.preventDefault(); showHelp(); return; }
    if (evt.key === 'Enter' && evt.target.tagName !== 'BUTTON') { evt.preventDefault(); openProperties(); return; }
    if (code === 'KeyV') { setTool('select'); return; }
    if (code === 'KeyE') { setTool('entity'); return; }
    if (code === 'KeyR') { setTool('relationship'); return; }
    if (code === 'KeyD') { setTool('delete'); return; }
    if (code === 'KeyF') { zoomFit(); return; }
    if (evt.key === 'Escape') {
      closeContextMenu();
      closeSearch();
      selectedId = null;
      selectedType = null;
      selectedIds = [];
      selectedRelIds = [];
      connectFrom = null;
      setTool('select');
    }
  }

  function onKeyUp(evt) {
    // no-op (Space-панорама отключена)
  }

  // ─── Инициализация: события, автозагрузка, демо-данные ──
  function init() {
    initTheme();
    initMinimap();
    initSearch();
    initContextMenu();
    const svg = $('#canvas-svg');
    svg.addEventListener('click', onCanvasClick);
    svg.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    svg.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    // запрет выделения текста на диаграмме
    svg.addEventListener('selectstart', e => e.preventDefault());
    svg.addEventListener('dragstart', e => e.preventDefault());

    // Перетаскивание файла проекта прямо на холст
    const wrap = $('#canvas-wrap');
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
      if (file) readProjectFile(file);
    });

    // Demo data if empty
    loadAutoSave();
    if (!state.entities.length) {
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
      state.entities = [e1, e2, e3];
      state.relationships = [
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
      pushHistory();
      render();
      generateSchema();
      setStatus('Пример загружен — можете редактировать');
    } else {
      spreadAllMultiRelationships();
      pushHistory();
      render();
      generateSchema();
    }
    updateSnapButton();
    updateAuthorBadge();
    updateMinimap();
  }

  // ─── Выравнивание и равномерное распределение сущностей ─
  function entitiesForLayout() {
    // Явный мультивыбор (≥2) — только выбранные; иначе все сущности
    const pool = state.entities.filter(e => isRelational() ? true : !e.shadow);
    const ids = (selectedIds && selectedIds.length >= 2)
      ? selectedIds.slice()
      : pool.map(e => e.id);
    return ids.map(id => findEntity(id)).filter(e => e && (isRelational() || !e.shadow));
  }

  /** Ромб по центру между сущностями (с разведением при нескольких связях) */
  function placeRelationship(r) {
    const left = findEntity(r.leftEntityId);
    const right = findEntity(r.rightEntityId);
    if (!left || !right) return;
    if (viewMode !== 'chen') {
      if (r.x == null || r.y == null || (r.x === 0 && r.y === 0)) {
        const ax = left.chenX != null ? left.chenX : left.x;
        const ay = left.chenY != null ? left.chenY : left.y;
        const bx = right.chenX != null ? right.chenX : right.x;
        const by = right.chenY != null ? right.chenY : right.y;
        r.x = (ax + bx) / 2 - DIAMOND_RX;
        r.y = (ay + by) / 2 - DIAMOND_RY;
      }
      return;
    }
    const { index, total } = relSiblingInfo(r);
    const diam = diamondCenter(left, right, index, total);
    r.x = diam.cx - DIAMOND_RX;
    r.y = diam.cy - DIAMOND_RY;
  }

  function realignRelationships(ents) {
    const ids = new Set(ents.map(e => e.id));
    state.relationships.forEach(r => {
      if (ids.has(r.leftEntityId) || ids.has(r.rightEntityId)) {
        placeRelationship(r);
      }
    });
  }

  /** Развести все пары, где между сущностями больше одной связи */
  function spreadAllMultiRelationships() {
    const seen = new Set();
    state.relationships.forEach(r => {
      const key = pairKey(r.leftEntityId, r.rightEntityId);
      if (seen.has(key)) return;
      seen.add(key);
      const { siblings, total } = relSiblingInfo(r);
      if (total > 1) siblings.forEach(placeRelationship);
    });
  }

  function alignEntities(mode) {
    const ents = entitiesForLayout();
    if (ents.length < 2) {
      toast('Нужно минимум 2 сущности', 'error');
      return;
    }
    if (mode === 'left') {
      const x = Math.min(...ents.map(e => e.x));
      ents.forEach(e => { e.x = x; });
    } else if (mode === 'right') {
      const x = Math.max(...ents.map(e => e.x + entityWidth(e)));
      ents.forEach(e => { e.x = x - entityWidth(e); });
    } else if (mode === 'hcenter') {
      const cx = ents.reduce((s, e) => s + e.x + entityWidth(e) / 2, 0) / ents.length;
      ents.forEach(e => { e.x = cx - entityWidth(e) / 2; });
    } else if (mode === 'top') {
      const y = Math.min(...ents.map(e => e.y));
      ents.forEach(e => { e.y = y; });
    } else if (mode === 'bottom') {
      const y = Math.max(...ents.map(e => e.y + entityHeight(e)));
      ents.forEach(e => { e.y = y - entityHeight(e); });
    } else if (mode === 'vcenter') {
      const cy = ents.reduce((s, e) => s + e.y + entityHeight(e) / 2, 0) / ents.length;
      ents.forEach(e => { e.y = cy - entityHeight(e) / 2; });
    }
    realignRelationships(ents);
    pushHistory();
    render();
    toast(`Выровнено: ${ents.length} сущн.` + (selectedIds.length >= 2 ? ' (выбор)' : ' (все)'));
  }

  function distributeEntities(axis) {
    const ents = entitiesForLayout();
    if (ents.length < 3) {
      toast('Для распределения нужно минимум 3 сущности', 'error');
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
    pushHistory();
    render();
    toast(`Распределено: ${ents.length} сущн.` + (selectedIds.length >= 2 ? ' (выбор)' : ' (все)'));
  }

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
    const t = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('er-theme', t); } catch (e) { }
    updateThemeButton();
    render();
    toast(t === 'dark' ? 'Тёмная тема. Экспорт по-прежнему в светлой.' : 'Светлая тема');
  }
  function updateThemeButton() {
    const b = $('#btn-theme');
    if (!b) return;
    const dark = currentTheme() === 'dark';
    b.innerHTML = dark ? ICONS.sun : ICONS.moon;
    b.title = dark ? 'Светлая тема' : 'Тёмная тема';
  }

  // ═══ Прилипание к сетке ═══════════════════════════════════
  function toggleSnap() {
    state.settings = state.settings || {};
    state.settings.snap = !state.settings.snap;
    updateSnapButton();
    autoSave();
    toast(state.settings.snap ? 'Прилипание к сетке включено (шаг 20 px)' : 'Прилипание к сетке выключено');
  }
  function updateSnapButton() {
    const b = $('#btn-snap');
    if (b) b.classList.toggle('on', snapOn());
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
    const box = $('#minimap');
    const btn = $('#btn-minimap');
    if (btn) btn.classList.toggle('on', minimapOn);
    if (!box) return;
    const bounds = getContentBounds();
    if (!minimapOn || !bounds) { box.classList.remove('show'); mmGeom = null; return; }
    box.classList.add('show');
    const wrap = $('#canvas-wrap');
    const vw = wrap.clientWidth, vh = wrap.clientHeight;
    const view = { minX: -panX / scale, minY: -panY / scale, maxX: (vw - panX) / scale, maxY: (vh - panY) / scale };
    const pad = 40;
    const minX = Math.min(bounds.minX, view.minX) - pad, minY = Math.min(bounds.minY, view.minY) - pad;
    const maxX = Math.max(bounds.maxX, view.maxX) + pad, maxY = Math.max(bounds.maxY, view.maxY) + pad;
    const W = 196, H = 128;
    const k = Math.min(W / (maxX - minX), H / (maxY - minY));
    const ox = (W - (maxX - minX) * k) / 2, oy = (H - (maxY - minY) * k) / 2;
    const tx = (x) => ox + (x - minX) * k, ty = (y) => oy + (y - minY) * k;
    mmGeom = { minX, minY, k, ox, oy };
    let html = '';
    if (!isRelational()) {
      state.relationships.forEach(r => {
        const a = findEntity(r.leftEntityId), b = findEntity(r.rightEntityId);
        if (!a || !b || r.x == null) return;
        const cx = r.x + DIAMOND_RX, cy = r.y + DIAMOND_RY;
        const ca = { x: a.x + entityWidth(a) / 2, y: a.y + entityHeight(a) / 2 };
        const cb = { x: b.x + entityWidth(b) / 2, y: b.y + entityHeight(b) / 2 };
        html += `<polyline points="${tx(ca.x)},${ty(ca.y)} ${tx(cx)},${ty(cy)} ${tx(cb.x)},${ty(cb.y)}" class="mm-line"/>`;
        html += `<rect x="${tx(cx) - 2.5}" y="${ty(cy) - 2.5}" width="5" height="5" transform="rotate(45 ${tx(cx)} ${ty(cy)})" class="mm-rel"/>`;
      });
    }
    state.entities.forEach(e => {
      if (!isRelational() && e.shadow) return;
      const sel = selectedIds.includes(e.id) || selectedId === e.id || flashId === e.id;
      html += `<rect x="${tx(e.x)}" y="${ty(e.y)}" width="${Math.max(2, entityWidth(e) * k)}" height="${Math.max(2, entityHeight(e) * k)}" class="mm-ent${sel ? ' sel' : ''}${e.shadow ? ' jun' : ''}"/>`;
    });
    html += `<rect x="${tx(view.minX)}" y="${ty(view.minY)}" width="${(view.maxX - view.minX) * k}" height="${(view.maxY - view.minY) * k}" class="mm-view"/>`;
    $('#minimap-svg').innerHTML = html;
  }
  function minimapJump(evt) {
    if (!mmGeom) return;
    const r = $('#minimap-svg').getBoundingClientRect();
    const wx = mmGeom.minX + (evt.clientX - r.left - mmGeom.ox) / mmGeom.k;
    const wy = mmGeom.minY + (evt.clientY - r.top - mmGeom.oy) / mmGeom.k;
    const wrap = $('#canvas-wrap');
    panX = wrap.clientWidth / 2 - wx * scale;
    panY = wrap.clientHeight / 2 - wy * scale;
    applyTransform();
  }
  function initMinimap() {
    const svg = $('#minimap-svg');
    let down = false;
    svg.addEventListener('pointerdown', (e) => { down = true; svg.setPointerCapture(e.pointerId); minimapJump(e); e.preventDefault(); });
    svg.addEventListener('pointermove', (e) => { if (down) minimapJump(e); });
    svg.addEventListener('pointerup', () => { down = false; });
    window.addEventListener('resize', updateMinimap);
  }

  // ═══ Центрирование и подсветка сущности ══════════════════
  function focusEntity(id) {
    const e = findEntity(id);
    if (!e) return;
    const wrap = $('#canvas-wrap');
    if (scale < 0.6) scale = 0.9;
    panX = wrap.clientWidth / 2 - (e.x + entityWidth(e) / 2) * scale;
    panY = wrap.clientHeight / 2 - (e.y + entityHeight(e) / 2) * scale;
    selectedId = id;
    selectedType = 'entity';
    selectedIds = [id];
    selectedRelIds = [];
    flashId = id;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashId = null; render(); }, 1600);
    applyTransform();
    render();
  }

  // ═══ Поиск сущности (Ctrl+F) ═════════════════════════════
  let searchIdx = 0;
  function openSearch() {
    const box = $('#search-box');
    const inp = $('#search-input');
    box.classList.add('show');
    inp.value = '';
    searchIdx = 0;
    renderSearch();
    inp.focus();
  }
  function closeSearch() {
    $('#search-box').classList.remove('show');
  }
  function searchMatches() {
    const q = normName($('#search-input').value);
    const pool = state.entities.filter(e => isRelational() || !e.shadow);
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
    const q = normName($('#search-input').value);
    if (searchIdx >= list.length) searchIdx = Math.max(0, list.length - 1);
    const hl = (name) => {
      const n = String(name || '');
      const i = normName(n).indexOf(q);
      if (!q || i < 0) return esc(n);
      return esc(n.slice(0, i)) + '<mark>' + esc(n.slice(i, i + q.length)) + '</mark>' + esc(n.slice(i + q.length));
    };
    $('#search-results').innerHTML = list.length
      ? list.map((e, i) => {
        const byAttr = q && !normName(e.name).includes(q);
        const attr = byAttr ? (e.attributes || []).find(a => normName(a.name).includes(q)) : null;
        return `<button type="button" class="sr-item${i === searchIdx ? ' active' : ''}" data-id="${esc(e.id)}">
          <span class="sr-ico ${e.shadow ? 'jun' : ''}">${e.shadow ? ICONS.rel : ICONS.entity}</span>
          <span class="sr-name">${hl(e.name)}${e.tableName && e.tableName !== e.name ? ' <span class="sr-tbl">' + hl(e.tableName) + '</span>' : ''}</span>
          <span class="sr-meta">${attr ? 'атрибут: ' + hl(attr.name) : (e.attributes || []).length + ' атр.'}</span></button>`;
      }).join('')
      : '<div class="sr-empty">Ничего не найдено</div>';
  }
  function initSearch() {
    const inp = $('#search-input');
    inp.addEventListener('input', () => { searchIdx = 0; renderSearch(); });
    inp.addEventListener('keydown', (e) => {
      const list = searchMatches();
      if (e.key === 'ArrowDown') { e.preventDefault(); searchIdx = Math.min(list.length - 1, searchIdx + 1); renderSearch(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); searchIdx = Math.max(0, searchIdx - 1); renderSearch(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (list[searchIdx]) { closeSearch(); focusEntity(list[searchIdx].id); } }
      else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
    });
    $('#search-results').addEventListener('mousedown', (e) => {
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
    const m = $('#ctx-menu');
    if (m) m.classList.remove('show');
  }
  function onContextMenu(evt) {
    evt.preventDefault();
    if (isModalOpen()) return;
    const target = evt.target;
    let id = target.dataset.id || target.closest('[data-id]')?.dataset?.id;
    let type = target.dataset.type || target.closest('[data-type]')?.dataset?.type;
    if (type === 'resize' || type === 'attr-grip') type = 'entity';
    ctxPoint = svgPoint(evt);
    if (tool !== 'select') setTool('select');
    if (id && type === 'entity' && !selectedIds.includes(id)) { applySelection(id, 'entity', false); render(); }
    if (id && type === 'relationship' && !selectedRelIds.includes(id)) { applySelection(id, 'relationship', false); render(); }
    const multi = selectedIds.length + selectedRelIds.length > 1;
    const k = (s) => `<kbd>${s}</kbd>`;
    const item = (act, icon, label, key, cls) =>
      `<button type="button" class="ctx-item ${cls || ''}" data-act="${act}">${ICONS[icon] || ''}<span>${label}</span>${key ? k(key) : ''}</button>`;
    const sep = '<div class="ctx-sep"></div>';
    let html = '';
    if (!id) {
      html += `<div class="ctx-title">Холст</div>`;
      html += item('add-entity', 'entity', 'Добавить сущность здесь');
      html += item('paste', 'paste', 'Вставить', 'Ctrl+V', clipboard ? '' : 'disabled');
      html += sep;
      html += item('select-all', 'schema', 'Выделить всё', 'Ctrl+A');
      html += item('autolayout', 'layout', 'Авторасклад­ка', 'Shift+L');
      html += item('fit', 'fit', 'Вписать в экран', 'F');
      html += item('search', 'search', 'Найти сущность…', 'Ctrl+F');
    } else if (multi) {
      html += `<div class="ctx-title">Выбрано: ${selectedIds.length + selectedRelIds.length}</div>`;
      if (selectedIds.length) {
        html += item('copy', 'copy', 'Копировать', 'Ctrl+C');
        html += item('duplicate', 'duplicate', 'Дублировать', 'Ctrl+D');
      }
      if (selectedIds.length === 2 && !isRelational()) html += item('export-pair', 'pair', 'Экспорт пары…');
      if (selectedIds.length >= 2) html += item('autolayout', 'layout', 'Разложить выбранные', 'Shift+L');
      html += sep + item('delete', 'trash', 'Удалить', 'Del', 'danger');
    } else if (type === 'entity') {
      const ent = findEntity(id);
      html += `<div class="ctx-title">${esc(ent ? ent.name : '')}</div>`;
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
      const rel = findRel(id);
      html += `<div class="ctx-title">${esc(rel ? rel.name : '')}</div>`;
      html += item('props', 'edit', 'Свойства связи…', 'Enter');
      html += sep + item('delete', 'trash', 'Удалить связь', 'Del', 'danger');
    }
    const m = $('#ctx-menu');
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
      case 'add-entity': createEntityAt(ctxPoint || { x: 100, y: 100 }); break;
      case 'paste': pasteClipboard(ctxPoint); break;
      case 'select-all': selectAll(); break;
      case 'autolayout': autoLayout(); break;
      case 'fit': zoomFit(); break;
      case 'search': openSearch(); break;
      case 'copy': copySelection(); break;
      case 'duplicate': duplicateSelection(); break;
      case 'export-pair': showExport('pair'); break;
      case 'delete': deleteSelected(); break;
      case 'props': openProperties(); break;
      case 'add-attr': openEntityModal(id, '__new'); break;
      case 'connect':
        setTool('relationship');
        connectFrom = id;
        setHint('Первая: «' + ((findEntity(id) || {}).name || '') + '». Теперь выберите вторую сущность');
        render();
        break;
      case 'center': focusEntity(id); break;
    }
  }
  function initContextMenu() {
    $('#canvas-svg').addEventListener('contextmenu', onContextMenu);
    $('#ctx-menu').addEventListener('click', (e) => {
      const b = e.target.closest('.ctx-item');
      if (!b || b.classList.contains('disabled')) return;
      onContextAction(b.dataset.act, $('#ctx-menu').dataset.id);
    });
    document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctx-menu')) closeContextMenu(); });
    window.addEventListener('blur', closeContextMenu);
    $('#canvas-svg').addEventListener('wheel', closeContextMenu, { passive: true });
  }

  function selectAll() {
    selectedIds = state.entities.filter(e => isRelational() || !e.shadow).map(e => e.id);
    selectedRelIds = isRelational() ? [] : state.relationships.map(r => r.id);
    selectedId = selectedIds[selectedIds.length - 1] || null;
    selectedType = selectedId ? 'entity' : null;
    render();
    setStatus('Выделено всё: ' + selectedIds.length + ' сущн.');
  }

  // ═══ Буфер обмена: копирование, вставка, дублирование ════
  let clipboard = null;   // { workId, entities, relationships, n }
  function workIdOf() {
    return (state.author && state.author.workId) || state.workId || null;
  }
  function copySelection(silent) {
    const ids = new Set((selectedIds.length ? selectedIds : (selectedType === 'entity' && selectedId ? [selectedId] : []))
      .filter(id => { const e = findEntity(id); return e && !e.shadow; }));
    if (!ids.size) { if (!silent) toast('Выделите сущности для копирования', 'error'); return false; }
    const ents = state.entities.filter(e => ids.has(e.id)).map(e => {
      const c = JSON.parse(JSON.stringify(e));
      c.attributes = (c.attributes || []).filter(a => !(a.generated && a.isFK));
      return c;
    });
    const rels = state.relationships.filter(r => ids.has(r.leftEntityId) && ids.has(r.rightEntityId)).map(r => JSON.parse(JSON.stringify(r)));
    const junctions = state.entities.filter(e => e.shadow && rels.some(r => r.id === e.relId))
      .map(e => JSON.parse(JSON.stringify(e)));
    clipboard = { junctions, workId: workIdOf(), protectedMode: !!(state.author && state.author.protected), entities: ents, relationships: rels, n: 0 };
    if (!silent) toast(`Скопировано: ${ents.length} сущн.` + (rels.length ? `, ${rels.length} связ.` : ''));
    return true;
  }
  function uniqueEntityName(base) {
    const names = new Set(state.entities.map(e => normName(e.name)));
    let nm = base;
    if (!names.has(normName(nm))) return nm;
    let i = 2;
    while (names.has(normName(base + '_' + i))) i++;
    return base + '_' + i;
  }
  function pasteClipboard(at) {
    if (!clipboard) { toast('Буфер пуст: сначала скопируйте сущности (Ctrl+C)', 'error'); return; }
    if (state.author && state.author.protected && clipboard.workId !== workIdOf()) {
      toast('В режиме работы на оценку вставка возможна только из этой же работы', 'error');
      return;
    }
    clipboard.n++;
    const minX = Math.min(...clipboard.entities.map(e => e.x));
    const minY = Math.min(...clipboard.entities.map(e => e.y));
    let dx, dy;
    if (at) { dx = at.x - minX; dy = at.y - minY; }
    else { dx = 40 * clipboard.n; dy = 40 * clipboard.n; }
    if (snapOn()) { dx = snapV(minX + dx) - minX; dy = snapV(minY + dy) - minY; }
    const idMap = {};
    const attrIds = new Map();
    const newIds = [];
    clipboard.entities.forEach(src => {
      const e = JSON.parse(JSON.stringify(src));
      idMap[src.id] = e.id = uid();
      e.name = uniqueEntityName(src.name);
      if (src.tableName) e.tableName = uniqueTableName(src.tableName);
      e.x = src.x + dx;
      e.y = src.y + dy;
      ['chenX', 'chenY', 'logX', 'logY', 'physX', 'physY'].forEach(k => delete e[k]);
      e.attributes = (e.attributes || []).map(a => {
        const id = uid();
        attrIds.set(a.id, id);
        return { ...a, id };
      });
      state.entities.push(e);
      newIds.push(e.id);
    });
    const newRels = [];
    clipboard.relationships.forEach(src => {
      const r = JSON.parse(JSON.stringify(src));
      r.id = uid();
      r.leftEntityId = idMap[src.leftEntityId];
      r.rightEntityId = idMap[src.rightEntityId];
      r.x = null; r.y = null;
      state.relationships.push(r);
      newRels.push(r);
      const source = clipboard.junctions.find(e => e.relId === src.id);
      if (source) {
        const j = JSON.parse(JSON.stringify(source));
        j.id = 'jun_' + r.id;
        j.relId = r.id;
        j.name = r.name = uniqueEntityName(j.name);
        if (j.tableName) j.tableName = uniqueTableName(j.tableName);
        j.x += dx; j.y += dy;
        ['chenX', 'chenY', 'logX', 'logY', 'physX', 'physY'].forEach(k => delete j[k]);
        j.attributes.forEach(a => {
          a.id = uid();
          if (!a.isFK) return;
          a.refEntityId = idMap[a.refEntityId];
          a.refAttrId = attrIds.get(a.refAttrId);
          a.fkRelId = r.id + a.fkRelId.slice(src.id.length);
        });
        state.entities.push(j);
      }
    });
    newRels.forEach(placeRelationship);
    selectedIds = newIds;
    selectedRelIds = [];
    selectedId = newIds[newIds.length - 1];
    selectedType = 'entity';
    pushHistory();
    render();
    generateSchema();
    toast(`Вставлено: ${newIds.length} сущн.` + (newRels.length ? `, ${newRels.length} связ.` : ''), 'success');
  }
  function duplicateSelection() {
    const prev = clipboard;
    if (!copySelection(true)) { toast('Выделите сущности для дублирования', 'error'); return; }
    pasteClipboard(null);
    clipboard = prev || clipboard;
  }

  // ═══ Авторасклад­ка (слои: «один» левее «многих») ═════════
  function autoLayout() {
    const onlySel = selectedIds.length >= 2;
    const nodes = state.entities.filter(e => (isRelational() || !e.shadow) && (!onlySel || selectedIds.includes(e.id)));
    if (nodes.length < 2) { toast('Нужно минимум 2 сущности', 'error'); return; }
    const idx = new Map(nodes.map((e, i) => [e.id, i]));
    const edges = []; // [parent, child]
    const add = (p, c) => { if (idx.has(p) && idx.has(c) && p !== c) edges.push([idx.get(p), idx.get(c)]); };
    state.relationships.forEach(r => {
      if (isMN(r)) {
        const j = state.entities.find(e => e.shadow && e.relId === r.id);
        if (isRelational() && j) { add(r.leftEntityId, j.id); add(r.rightEntityId, j.id); }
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
    const chen = !isRelational();
    const gapX = chen ? 190 : 120;
    const gapY = chen ? 70 : 64;
    const minX0 = Math.min(...nodes.map(e => e.x));
    const minY0 = Math.min(...nodes.map(e => e.y));
    const colW = cols.map(c => Math.max(...c.map(v => entityWidth(nodes[v]))));
    const colH = cols.map(c => c.reduce((s, v) => s + entityHeight(nodes[v]), 0) + (c.length - 1) * gapY);
    const maxH = Math.max(...colH);
    let x = onlySel ? minX0 : 60;
    const y0 = onlySel ? minY0 : 60 + (chen ? 0 : 20);
    cols.forEach((c, li) => {
      let y = y0 + (maxH - colH[li]) / 2;
      c.forEach(v => {
        const e = nodes[v];
        e.x = x + (colW[li] - entityWidth(e)) / 2;
        e.y = y;
        if (snapOn()) { e.x = snapV(e.x); e.y = snapV(e.y); }
        y += entityHeight(e) + gapY;
      });
      x += colW[li] + gapX;
    });
    state.relationships.forEach(r => { r.x = null; r.y = null; });
    state.relationships.forEach(placeRelationship);
    pushHistory();
    render();
    if (!onlySel) zoomFit();
    toast(onlySel ? 'Выбранные сущности разложены' : 'Схема разложена: связи «1» слева, «многие» справа. Ctrl+Z — вернуть');
  }

  // ═══ Режим работы на оценку: автор, подпись, журнал ══════
  /*
   * state.author = {
   *   protected, fio, group, variant, workId, startedAt, edits, lastEdit,
   *   adopted (режим включён на уже непустой схеме), tampered (подпись не сошлась), log[], sig
   * }
   * Подпись — хеш содержимого и данных автора. Внутри приложения она пересчитывается
   * при каждом сохранении; правка JSON вручную её ломает, и это видно преподавателю.
   * Это защита «от честных ошибок» и простого копирования, а не криптография.
   */
  const SIG_SALT = 'ER-Designer·lab·2026';
  function hash53(str, seed) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  /** Содержимое, которое подписывается: структура модели без координат и служебных полей */
  function sigPayload(st) {
    const a = st.author || {};
    const ents = (st.entities || []).map(e => ({
      n: e.name, s: !!e.shadow, r: e.relId || '', ...(e.tableName ? { t: e.tableName } : {}),
      a: (e.attributes || []).map(x => [x.name, !!x.isPK, !!x.isFK, x.dataType || '', x.length || '', !!x.notNull, !!x.unique, !!x.autoInc, x.defaultValue || '', x.enumValues || ''].concat(x.comment ? [x.comment] : []))
    }));
    const rels = (st.relationships || []).map(r => [r.name, r.type, r.leftEntityId, r.rightEntityId, r.leftCardinality, r.rightCardinality, r.leftParticipation, r.rightParticipation]);
    const ids = (st.entities || []).map(e => e.id);
    return JSON.stringify({
      au: [a.fio, a.group, a.variant, a.workId, a.startedAt, !!a.adopted, !!a.tampered, a.edits || 0, (a.log || []).length],
      ids, ents, rels
    });
  }
  function computeSig(st) {
    const p = SIG_SALT + sigPayload(st);
    return hash53(p, 7) + '-' + hash53(p, 1337);
  }
  function sealState() {
    if (state.author && state.author.protected) state.author.sig = computeSig(state);
  }
  function verifySig(st) {
    if (!st.author || !st.author.protected) return null;
    return st.author.sig === computeSig(st);
  }
  function authorLog(ev) {
    if (!state.author || !state.author.protected) return;
    state.author.log = state.author.log || [];
    state.author.log.push({ t: new Date().toISOString(), ev });
    if (state.author.log.length > 60) state.author.log.splice(1, state.author.log.length - 60);
  }
  function isProtected() {
    return !!(state.author && state.author.protected);
  }
  function shortSig() {
    return state.author && state.author.sig ? state.author.sig.slice(0, 6).toUpperCase() : '';
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  /** Счётчик правок в защищённом режиме (вызывается из истории) */
  function noteEdit() {
    if (!isProtected()) return;
    state.author.edits = (state.author.edits || 0) + 1;
    state.author.lastEdit = new Date().toISOString();
  }

  /** Бейдж на холсте */
  function updateAuthorBadge() {
    const b = $('#author-badge');
    const btn = $('#btn-author');
    if (!b) return;
    const a = state.author;
    if (a && a.protected) {
      b.classList.add('show');
      b.classList.toggle('bad', !!a.tampered);
      b.innerHTML = `<span class="ab-ico">${a.tampered ? ICONS.warn : ICONS.shield}</span>
        <span class="ab-text"><b>${a.tampered ? 'Подпись нарушена' : 'Работа на оценку'}</b>
        <span>${esc(a.fio)} · ${esc(a.group)} · вариант ${esc(a.variant)}</span></span>`;
      b.title = 'Начато: ' + fmtDate(a.startedAt) + ' · правок: ' + (a.edits || 0) + (a.adopted ? ' · включено на непустой схеме' : '');
    } else {
      b.classList.remove('show');
    }
    if (btn) btn.classList.toggle('on', !!(a && a.protected));
  }

  function authorFieldsHtml(a, disabledNote) {
    return `
    <div class="field">
      <label class="field-label" for="au-fio">ФИО студента</label>
      <input id="au-fio" type="text" value="${esc(a.fio || '')}" placeholder="Иванов Иван Иванович" autocomplete="name">
    </div>
    <div class="field-row field">
      <div>
        <label class="field-label" for="au-group">Группа</label>
        <input id="au-group" type="text" value="${esc(a.group || '')}" placeholder="ИВТ-21">
      </div>
      <div>
        <label class="field-label" for="au-variant">Номер варианта</label>
        <input id="au-variant" type="text" value="${esc(a.variant || '')}" placeholder="7" inputmode="numeric">
      </div>
    </div>${disabledNote || ''}`;
  }
  function readAuthorFields() {
    const fio = ($('#au-fio').value || '').trim().replace(/\s+/g, ' ');
    const group = ($('#au-group').value || '').trim();
    const variant = ($('#au-variant').value || '').trim();
    if (fio.split(' ').length < 2) { toast('Введите фамилию и имя (ФИО полностью)', 'error'); $('#au-fio').focus(); return null; }
    if (!group) { toast('Укажите группу', 'error'); $('#au-group').focus(); return null; }
    if (!variant) { toast('Укажите номер варианта', 'error'); $('#au-variant').focus(); return null; }
    return { fio, group, variant };
  }
  function makeAuthor(f, adopted) {
    return {
      protected: true, fio: f.fio, group: f.group, variant: f.variant,
      workId: uid() + uid().slice(3), startedAt: new Date().toISOString(),
      edits: 0, lastEdit: null, adopted: !!adopted, tampered: false,
      log: [{ t: new Date().toISOString(), ev: adopted ? 'режим включён на непустой схеме' : 'начало работы' }]
    };
  }
  /** Сбросить выполненную работу (при смене автора) */
  function resetWork(author) {
    viewMode = 'chen';
    ENTITY_W = ENTITY_W_CHEN;
    state = { entities: [], relationships: [], settings: { bcnf: true, snap: snapOn() }, viewMode: 'chen', author: author || undefined };
    selectedId = null; selectedType = null; selectedIds = []; selectedRelIds = [];
    clipboard = null;
    history = []; historyIdx = -1;
    pushHistory();
    render();
    generateSchema();
  }

  /** Окно «Автор работы»: включение режима, смена данных (со сбросом), выключение (со сбросом) */
  async function openAuthorModal() {
    const a = state.author || {};
    const on = !!a.protected;
    const nonEmpty = state.entities.some(e => !e.shadow);
    const res = await showModal({
      title: on ? 'Работа на оценку' : 'Включить режим работы на оценку',
      subtitle: on
        ? `Начато ${fmtDate(a.startedAt)} · правок: ${a.edits || 0}${a.adopted ? ' · режим включён на непустой схеме' : ''}`
        : 'Данные автора вводятся до начала работы и попадают в угол экспортированной схемы.',
      icon: 'shield',
      okText: on ? 'Сохранить' : 'Включить',
      leftAction: on ? { text: 'Выключить режим', value: '__off' } : null,
      bodyHtml: authorFieldsHtml(a,
        on
          ? `<div class="note-box" style="margin:14px 0 0">Если изменить ФИО, группу или вариант, выполненная работа будет <b>сброшена</b>. Так нельзя выдать чужую схему за свою.</div>
             ${a.tampered ? '<div class="note-box danger" style="margin:10px 0 0">Подпись файла нарушена: его меняли вне приложения. Отметка сохранится и будет видна преподавателю.</div>' : ''}`
          : (nonEmpty
            ? `<div class="field" style="margin-top:14px"><span class="field-label">Текущая схема</span>
                <div class="choice-grid">
                  <label class="choice"><input type="radio" name="au-start" value="fresh" checked>
                    <div class="c-title">${ICONS.file}С чистого листа</div><div class="c-desc">Рекомендуется. Текущая схема очистится.</div></label>
                  <label class="choice"><input type="radio" name="au-start" value="keep">
                    <div class="c-title">${ICONS.schema}Оставить схему</div><div class="c-desc">Преподаватель увидит отметку «начато до включения режима».</div></label>
                </div></div>`
            : '<div class="modal-hint" style="margin-top:12px">После включения правки считаются, а файл проекта подписывается.</div>')),
      focusSelector: '#au-fio',
      onOk: () => {
        const f = readAuthorFields();
        if (!f) return false;
        const keep = !on && nonEmpty && ($('input[name="au-start"]:checked') || {}).value === 'keep';
        return Object.assign(f, { keep });
      }
    });
    if (!res) return;
    if (res === '__off') {
      const ok = await showModal({
        title: 'Выключить режим работы на оценку?',
        subtitle: 'Выполненная работа будет сброшена.',
        icon: 'warn', iconTone: 'danger',
        bodyHtml: '<div class="modal-hint tight">Схема привязана к автору. При выключении режима она очищается, чтобы её нельзя было передать другому студенту.</div>',
        okText: 'Выключить и сбросить', okVariant: 'solid-danger'
      });
      if (!ok) return;
      resetWork(undefined);
      updateAuthorBadge();
      toast('Режим выключен, схема сброшена');
      return;
    }
    if (on) {
      const changed = normName(res.fio) !== normName(a.fio) || normName(res.group) !== normName(a.group) || normName(res.variant) !== normName(a.variant);
      if (!changed) return;
      const ok = await showModal({
        title: 'Сменить автора и сбросить работу?',
        subtitle: 'ФИО, группа или вариант изменены.',
        icon: 'warn', iconTone: 'danger',
        bodyHtml: `<div class="modal-hint tight">Схема (${state.entities.filter(e => !e.shadow).length} сущн., ${state.relationships.length} связ.) будет удалена, работа начнётся заново на имя <b>${esc(res.fio)}</b>, ${esc(res.group)}, вариант ${esc(res.variant)}.</div>`,
        okText: 'Сбросить и начать', okVariant: 'solid-danger'
      });
      if (!ok) return;
      resetWork(makeAuthor(res, false));
      updateAuthorBadge();
      toast('Работа начата заново: ' + res.fio, 'success');
      return;
    }
    if (res.keep) {
      state.author = makeAuthor(res, true);
      pushHistory();
      render();
    } else {
      resetWork(makeAuthor(res, false));
    }
    updateAuthorBadge();
    toast('Режим работы на оценку включён', 'success');
  }

  /** Штамп автора в правом нижнем углу экспортируемой схемы */
  function stampAuthor(result) {
    const a = state.author;
    if (!result || !a || !a.protected) return result;
    const NS = 'http://www.w3.org/2000/svg';
    const font = 'Segoe UI, Arial, sans-serif';
    const lines = [
      { t: a.fio, b: true },
      { t: 'Группа ' + a.group + ' · Вариант ' + a.variant },
      { t: modeLabel(viewMode, true) + ' модель · ' + fmtDate(new Date().toISOString()) },
      { t: (a.tampered ? 'ПОДПИСЬ НАРУШЕНА · ' : 'Подпись ') + shortSig(), small: true, warn: !!a.tampered }
    ];
    const bw = Math.max(260, Math.max(...lines.map(l => l.t.length)) * 7.1 + 28);
    const bh = 18 + lines.length * 17;
    const w = Math.max(result.w, bw + 32);
    const h = result.h + bh + 16;
    const svg = result.svg;
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const g = document.createElementNS(NS, 'g');
    const x = w - bw - 16, y = result.h;
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', bw); r.setAttribute('height', bh);
    r.setAttribute('fill', '#ffffff'); r.setAttribute('stroke', '#1e293b'); r.setAttribute('stroke-width', '1.5');
    g.appendChild(r);
    const bar = document.createElementNS(NS, 'rect');
    bar.setAttribute('x', x); bar.setAttribute('y', y); bar.setAttribute('width', 5); bar.setAttribute('height', bh);
    bar.setAttribute('fill', a.tampered ? '#dc2626' : '#4f46e5');
    g.appendChild(bar);
    lines.forEach((l, i) => {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', x + 16);
      t.setAttribute('y', y + 22 + i * 17);
      t.setAttribute('font-family', font);
      t.setAttribute('font-size', l.small ? '10.5' : '12.5');
      t.setAttribute('font-weight', l.b ? '700' : '400');
      t.setAttribute('fill', l.warn ? '#dc2626' : (l.small ? '#64748b' : '#0f172a'));
      t.textContent = l.t;
      g.appendChild(t);
    });
    svg.appendChild(g);
    result.w = w;
    result.h = h;
    return result;
  }

  // ═══ Режим преподавателя: сравнение с эталоном ═══════════
  let teacherRef = null;   // { name, data }
  let teacherWork = null;  // { name, data } или null = текущий проект
  try {
    const raw = localStorage.getItem('er-teacher-ref');
    if (raw) teacherRef = JSON.parse(raw);
  } catch (e) { }

  function readJsonFile(file) {
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onload = () => { try { resolve(JSON.parse(rd.result)); } catch (e) { reject(e); } };
      rd.onerror = reject;
      rd.readAsText(file);
    });
  }

  function teacherReportText(ref, stu, cmp) {
    const a = stu.author || {};
    const sig = verifySig(stu);
    const lines = [];
    lines.push('Проверка ER-модели — ' + fmtDate(new Date().toISOString()));
    lines.push('Студент: ' + (a.fio || '—') + ', группа ' + (a.group || '—') + ', вариант ' + (a.variant || '—'));
    lines.push('Подпись: ' + (sig === null ? 'нет (режим на оценку не включён)' : sig && !a.tampered ? 'в порядке' : 'НАРУШЕНА'));
    lines.push('Совпадение с эталоном: ' + cmp.score + '% (' + cmp.got + ' из ' + cmp.total + ', штраф за лишнее: ' + cmp.penalty + ')');
    const names = { ent: 'Сущности', attr: 'Атрибуты', rel: 'Связи' };
    const mark = { ok: '+', miss: '−', extra: '?', diff: '±' };
    Object.keys(names).forEach(k => {
      const list = cmp.sections[k].filter(x => x.st !== 'ok');
      lines.push('');
      lines.push(names[k] + ': ' + (list.length ? '' : 'без замечаний'));
      list.forEach(x => lines.push('  ' + mark[x.st] + ' ' + x.text));
    });
    return lines.join('\n');
  }

  function renderTeacherReport(body) {
    const out = body.querySelector('#tc-report');
    const refEl = body.querySelector('#tc-ref-name');
    const stuEl = body.querySelector('#tc-stu-name');
    refEl.textContent = teacherRef ? teacherRef.name : 'не загружен';
    refEl.parentElement.classList.toggle('filled', !!teacherRef);
    stuEl.textContent = teacherWork ? teacherWork.name : 'текущий проект';
    stuEl.parentElement.classList.add('filled');
    if (!teacherRef) {
      out.innerHTML = '<div class="tc-empty">Загрузите эталонное решение (JSON) — оно запомнится для следующих проверок.</div>';
      return;
    }
    sealState();
    const stu = teacherWork ? teacherWork.data : JSON.parse(JSON.stringify(state));
    const ref = teacherRef.data;
    const cmp = compareModels(ref, stu);
    const a = stu.author || {};
    const sig = verifySig(stu);
    const sigBadge = sig === null
      ? '<span class="tc-tag warn">режим на оценку не включён</span>'
      : (sig && !a.tampered ? '<span class="tc-tag ok">подпись в порядке</span>' : '<span class="tc-tag bad">подпись нарушена</span>');
    const refVar = ref.author && ref.author.variant;
    const varBadge = refVar && a.variant && normName(refVar) !== normName(a.variant)
      ? `<span class="tc-tag bad">вариант ${esc(a.variant)}, эталон — ${esc(refVar)}</span>` : '';
    const icon = { ok: '✓', miss: '−', extra: '+', diff: '±' };
    const sec = (k, title) => {
      const list = cmp.sections[k];
      const bad = list.filter(x => x.st !== 'ok').length;
      return `<details class="tc-sec" ${bad ? 'open' : ''}><summary><span>${title}</span><span class="tc-count ${bad ? 'bad' : 'ok'}">${bad ? 'замечаний: ' + bad : 'без замечаний'}</span></summary>
        ${list.map(x => `<div class="tc-row ${x.st}"><span class="tc-ic">${icon[x.st]}</span><span>${esc(x.text)}</span></div>`).join('') || '<div class="tc-row ok"><span class="tc-ic">✓</span><span>Нет элементов</span></div>'}</details>`;
    };
    const hints = normalizationHints(stu);
    const grade = cmp.score >= 90 ? 'g5' : cmp.score >= 75 ? 'g4' : cmp.score >= 55 ? 'g3' : 'g2';
    out.innerHTML = `
      <div class="tc-head">
        <div class="tc-score ${grade}"><div class="n">${cmp.score}%</div><div class="l">совпадение</div></div>
        <div class="tc-who">
          <div class="tc-meta">Баллы: ${cmp.got} из ${cmp.total} · Штраф за лишнее: ${cmp.penalty}</div>
          <div class="tc-name">${esc(a.fio || 'Автор не указан')}</div>
          <div class="tc-meta">${a.group ? 'Группа ' + esc(a.group) : ''}${a.variant ? ' · вариант ' + esc(a.variant) : ''}</div>
          <div class="tc-tags">${sigBadge}${varBadge}${a.adopted ? '<span class="tc-tag warn">режим включён на непустой схеме</span>' : ''}
            ${a.startedAt ? `<span class="tc-tag">начато ${fmtDate(a.startedAt)}</span>` : ''}
            ${a.protected ? `<span class="tc-tag">правок: ${a.edits || 0}</span>` : ''}
            ${hints.length ? `<span class="tc-tag info">нормализация: ${hints.length}</span>` : ''}</div>
        </div>
      </div>
      <div class="tc-bar"><span style="width:${cmp.score}%"></span></div>
      ${sec('ent', 'Сущности')}${sec('attr', 'Атрибуты')}${sec('rel', 'Связи')}
      ${hints.length ? `<details class="tc-sec"><summary><span>Нормализация</span><span class="tc-count info">подсказок: ${hints.length}</span></summary>${hints.map(h => `<div class="tc-row diff"><span class="tc-ic">${esc(h.nf)}</span><span>${esc(h.text)}</span></div>`).join('')}</details>` : ''}
      ${a.log && a.log.length ? `<details class="tc-sec"><summary><span>Журнал работы</span><span class="tc-count">${a.log.length}</span></summary>${a.log.map(l => `<div class="tc-row"><span class="tc-ic">•</span><span>${fmtDate(l.t)} — ${esc(l.ev)}</span></div>`).join('')}</details>` : ''}`;
    out.dataset.report = teacherReportText(ref, stu, cmp);
  }

  function openTeacherModal() {
    showModal({
      title: 'Режим преподавателя',
      subtitle: 'Сравнение работы студента с эталонным решением: чего не хватает, что лишнее, где ошибки в связях.',
      icon: 'teacher',
      size: 'lg',
      hideOk: true,
      cancelText: 'Закрыть',
      bodyHtml: `
    <div class="tc-files">
      <div class="tc-file" data-slot="ref">
        <div class="tc-file-label">Эталон</div>
        <div class="tc-file-name"><span id="tc-ref-name"></span></div>
        <div class="tc-file-actions">
          <button type="button" class="btn" data-act="load-ref">${ICONS.upload}Загрузить JSON</button>
          <button type="button" class="btn ghost" data-act="ref-current" title="Взять текущий проект как эталон">${ICONS.schema}Из текущего</button>
        </div>
      </div>
      <div class="tc-file" data-slot="stu">
        <div class="tc-file-label">Работа студента</div>
        <div class="tc-file-name"><span id="tc-stu-name"></span></div>
        <div class="tc-file-actions">
          <button type="button" class="btn" data-act="load-stu">${ICONS.upload}Загрузить JSON</button>
          <button type="button" class="btn ghost" data-act="stu-current">${ICONS.schema}Текущий проект</button>
        </div>
      </div>
    </div>
    <div class="modal-hint" style="margin:-4px 0 12px">Файл можно перетащить на нужную карточку. За сущность или связку — 2 балла, за заданное имя таблицы — 1, за поле — 2, за связь — 4. Лишнее поле снижает результат на 0,5 балла, лишняя таблица или связь — на 1. Максимум определяется эталоном.</div>
    <div id="tc-report"></div>
    <div class="tc-actions"><button type="button" class="btn" data-act="copy-report">${ICONS.copy}Скопировать отчёт</button></div>
    <input type="file" id="tc-file" accept=".json,application/json" hidden>`,
      onOpen: (body) => {
        const fileInp = body.querySelector('#tc-file');
        let slot = 'ref';
        const take = async (file, which) => {
          try {
            const data = await readJsonFile(file);
            if (!data || !Array.isArray(data.entities)) throw new Error('bad');
            if (which === 'ref') {
              teacherRef = { name: file.name, data };
              try { localStorage.setItem('er-teacher-ref', JSON.stringify(teacherRef)); } catch (e) { }
            } else teacherWork = { name: file.name, data };
            renderTeacherReport(body);
          } catch (e) {
            toast('Не удалось прочитать проект ER-Designer: ' + file.name, 'error');
          }
        };
        fileInp.onchange = () => { if (fileInp.files[0]) take(fileInp.files[0], slot); fileInp.value = ''; };
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          const act = b.dataset.act;
          if (act === 'load-ref' || act === 'load-stu') { slot = act === 'load-ref' ? 'ref' : 'stu'; fileInp.click(); }
          else if (act === 'ref-current') {
            sealState();
            teacherRef = { name: 'текущий проект (' + fmtDate(new Date().toISOString()) + ')', data: JSON.parse(JSON.stringify(state)) };
            try { localStorage.setItem('er-teacher-ref', JSON.stringify(teacherRef)); } catch (er) { }
            renderTeacherReport(body);
          } else if (act === 'stu-current') { teacherWork = null; renderTeacherReport(body); }
          else if (act === 'copy-report') {
            const txt = body.querySelector('#tc-report').dataset.report;
            if (!txt) { toast('Сначала загрузите эталон', 'error'); return; }
            const done = () => toast('Отчёт скопирован', 'success');
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => fallbackCopy(txt, done));
            else fallbackCopy(txt, done);
          }
        });
        body.querySelectorAll('.tc-file').forEach(card => {
          card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('over'); });
          card.addEventListener('dragleave', () => card.classList.remove('over'));
          card.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            card.classList.remove('over');
            const f = e.dataTransfer.files && e.dataTransfer.files[0];
            if (f) take(f, card.dataset.slot);
          });
        });
        renderTeacherReport(body);
      }
    });
  }
  function fallbackCopy(txt, done) {
    const ta = document.createElement('textarea');
    ta.value = txt;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('Не удалось скопировать', 'error'); }
    ta.remove();
  }

  // Вне браузера операции с проектами не требуют холста и хранилища.
  if (typeof document === 'undefined') {
    return {
      teacherReportText, typeSpec, structureTables, validate,
      sync(data) { state = data; syncModel(); return state; },
      duplicate(data) {
        state = data;
        selectedIds = data.entities.filter(e => !e.shadow).map(e => e.id);
        duplicateSelection();
        return state;
      }
    };
  }

  // Public API
  return {
    newProject, openProject, saveProject, handleFile,
    exportPNG, exportSVG, exportPairPNG, exportPairSVG, undo, redo, setTool, setViewMode,
    zoomIn, zoomOut, zoomReset, zoomFit, generateSchema,
    updateEntityName, updateEntityWidth, addAttr, updateAttrName, updateAttrType, updateAttrLength, updateAttrEnum, updateAttrNull, moveAttr, togglePK, deleteAttr,
    updateRelName, updateRelType, updateRelCard, updateRelPart, updateRelEntity,
    deleteSelected, alignEntities, distributeEntities,
    showExport, showHelp, showValidation, editRelationship, openProperties, openEntityModal,
    toggleTheme, toggleSnap, toggleMinimap, autoLayout, openSearch, openAuthorModal, openTeacherModal,
    copySelection, pasteClipboard, duplicateSelection,
    init
  };
}

module.exports = { createEditor };
