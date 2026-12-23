'use strict';

const { createHistory } = require('./history.cjs');
const { parseProject, projectBlob, createProjectStore } = require('./storage.cjs');

function createProjects(env) {
  const timeline = createHistory();
  const projectStore = createProjectStore();

  function resetHistory() {
    projectStore.cancel();
    timeline.reset();
  }

  function pushHistory() {
    env.core.syncModel();
    env.geometry.captureLayout();
    env.session.state.viewMode = env.session.viewMode;
    if (timeline.push(env.session.state, env.author.noteEdit)) updateUndoRedo();
  }

  function undo() { restore(timeline.undo(), 'Отменено'); }
  function redo() { restore(timeline.redo(), 'Повторено'); }
  function restore(snapshot, message) {
    if (!snapshot) return;
    env.session.state = snapshot;

    env.geometry.applyViewFromState();
    env.session.selectedId = null;
    env.session.selectedType = null;
    env.session.selectedIds = [];
    env.session.selectedRelIds = [];
    env.svg.render();
    updateUndoRedo();
    env.help.generateSchema();
    env.dialogs.setStatus(message);
  }

  function updateUndoRedo() {
    if (typeof document === 'undefined') return;
    env.dialogs.$('#btn-undo').disabled = !timeline.canUndo;
    env.dialogs.$('#btn-redo').disabled = !timeline.canRedo;
  }

  // ─── Сохранение / загрузка (localStorage + JSON-файл) ────
  function autoSave() {
    projectStore.schedule(() => {
      env.author.sealState();
      return env.session.state;
    }, () => {
      const d = new Date();
      env.dialogs.setStatus('Автосохранено в ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
    }, () => env.dialogs.setStatus('Автосохранение недоступно. Сохраните проект в JSON.'));
  }

  function loadAutoSave() {
    try {
      const saved = projectStore.load();
      if (saved) {
        env.session.state = saved;

        if (env.author.verifySig(env.session.state) === false && !env.session.state.author.tampered) {
          env.session.state.author.tampered = true;
          env.author.authorLog('подпись автосохранения не сошлась');
        }

        env.geometry.applyViewFromState();
        pushHistory();
        env.svg.render();
        env.help.generateSchema();
        if (env.session.state.entities.length) env.dialogs.toast('Проект восстановлен из автосохранения', 'success');
        return true;
      }
    } catch (error) { env.dialogs.setStatus('Не удалось восстановить автосохранение'); }
    return false;
  }

  /** Новый проект — подтверждение в модальном окне */
  async function newProject() {
    const a = env.session.state.author || {};
    const graded0 = !!a.protected;
    const res = await env.dialogs.showModal({
      title: 'Новый проект',
      subtitle: 'Текущая схема будет очищена. Если она нужна, сначала сохраните её в файл.',
      icon: 'file',
      size: 'md',
      okText: 'Создать',
      bodyHtml: `
    <div class="field">
      <div class="choice-grid">
        <label class="choice"><input type="radio" name="np-kind" value="free" ${graded0 ? '' : 'checked'}>
          <div class="c-title">${env.dialogs.ICONS.schema}Обычный проект</div><div class="c-desc">Свободная работа, без привязки к автору.</div></label>
        <label class="choice"><input type="radio" name="np-kind" value="graded" ${graded0 ? 'checked' : ''}>
          <div class="c-title">${env.dialogs.ICONS.shield}Работа на оценку</div><div class="c-desc">ФИО, группа и вариант — сразу. Правки считаются, файл подписывается.</div></label>
      </div>
    </div>
    <div id="np-author" style="display:${graded0 ? 'block' : 'none'}">${env.author.authorFieldsHtml(a)}</div>`,
      onOpen: (body) => {
        const sync = () => {
          const g = body.querySelector('input[name="np-kind"]:checked').value === 'graded';
          body.querySelector('#np-author').style.display = g ? 'block' : 'none';
          if (g) setTimeout(() => { const el = body.querySelector('#au-fio'); if (el && !el.value) el.focus(); }, 20);
        };
        body.querySelectorAll('input[name="np-kind"]').forEach(r => r.addEventListener('change', sync));
      },
      onOk: () => {
        const graded = env.dialogs.$('input[name="np-kind"]:checked').value === 'graded';
        if (!graded) return { graded: false };
        const f = env.author.readAuthorFields();
        if (!f) return false;
        return Object.assign(f, { graded: true });
      }
    });
    if (!res) return;
    env.author.resetWork(res.graded ? env.author.makeAuthor(res, false) : undefined);
    env.author.updateAuthorBadge();
    env.dialogs.setStatus('Новый проект');
    env.dialogs.toast(res.graded ? 'Работа на оценку начата: ' + res.fio : 'Новый проект создан', 'success');
  }

  async function saveProject() {
    const nEnt = env.session.state.entities.filter(e => !e.shadow).length;
    const name = await env.dialogs.showModal({
      title: 'Сохранение проекта',
      subtitle: `Файл JSON: ${nEnt} сущн., ${env.session.state.relationships.length} связ. Все три модели сохраняются вместе.`,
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
        let n = (env.dialogs.$('#modal-filename').value || '').trim();
        if (!n) {
          env.dialogs.toast('Имя файла не задано', 'error');
          return false;
        }
        if (!/\.json$/i.test(n)) n += '.json';
        n = n.replace(/[\\/:*?"<>|]/g, '_');
        return n;
      }
    });
    if (!name) return;
    env.author.authorLog('сохранён файл ' + name);
    env.author.sealState();
    const blob = projectBlob(env.session.state);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
    env.dialogs.toast('Сохранено: ' + name, 'success');
  }

  /** Открытие проекта: модальное окно с зоной перетаскивания */
  function openProject() {
    env.dialogs.showModal({
      title: 'Открыть проект',
      subtitle: 'Текущая схема будет заменена содержимым файла.',
      icon: 'open',
      hideOk: true,
      cancelText: 'Закрыть',
      bodyHtml: `
    <div class="dropzone" id="modal-drop" tabindex="0">
      <div class="dz-icon">${env.dialogs.ICONS.upload}</div>
      <b>Перетащите файл проекта сюда</b>
      <span>или нажмите, чтобы выбрать .json на компьютере</span>
    </div>`,
      onOpen: (body) => {
        const dz = body.querySelector('#modal-drop');
        dz.onclick = () => env.dialogs.$('#file-input').click();
        dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); env.dialogs.$('#file-input').click(); } };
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
      next = parseProject(text);
    } catch (err) {
      env.dialogs.toast('Неверный формат проекта ER-Designer', 'error');
      return false;
    }

    const sigOk = env.author.verifySig(next);
    env.session.state = next;

    if (sigOk === false && !env.session.state.author.tampered) {
      env.session.state.author.tampered = true;
      env.author.authorLog('подпись не сошлась при открытии файла');
      setTimeout(() => env.dialogs.toast('Подпись файла нарушена: его меняли вне приложения. Отметка видна преподавателю.', 'error'), 400);
    }
    env.author.authorLog('открыт файл');
    env.session.clipboard = null;
    env.geometry.applyViewFromState();
    env.session.selectedId = null;
    env.session.selectedType = null;
    env.session.selectedIds = [];
    env.session.selectedRelIds = [];
    resetHistory();

    pushHistory();
    env.svg.render();
    env.help.generateSchema();
    if (env.session.modalFinish) env.session.modalFinish(null);
    setTimeout(env.viewport.zoomFit, 30);
    env.dialogs.toast('Проект загружен', 'success');
    return true;
  }

  function readProjectFile(file) {
    const reader = new FileReader();
    reader.onload = (ev) => loadProjectText(ev.target.result);
    reader.onerror = () => env.dialogs.toast('Ошибка чтения файла', 'error');
    reader.readAsText(file);
  }

  function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    readProjectFile(file);
    e.target.value = '';
  }

  return {
    autoSave,
    pushHistory,
    redo,
    undo,
    saveProject,
    openProject,
    newProject,
    readProjectFile,
    loadAutoSave,
    resetHistory,
    handleFile
  };
}

module.exports = { createProjects };
