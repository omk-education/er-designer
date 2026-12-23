'use strict';

const { uid, normName } = require('./schema.cjs');

function createAuthor(env) {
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
    if (env.session.state.author && env.session.state.author.protected) env.session.state.author.sig = computeSig(env.session.state);
  }
  function verifySig(st) {
    if (!st.author || !st.author.protected) return null;
    return st.author.sig === computeSig(st);
  }
  function authorLog(ev) {
    if (!env.session.state.author || !env.session.state.author.protected) return;
    env.session.state.author.log = env.session.state.author.log || [];
    env.session.state.author.log.push({ t: new Date().toISOString(), ev });
    if (env.session.state.author.log.length > 60) env.session.state.author.log.splice(1, env.session.state.author.log.length - 60);
  }
  function isProtected() {
    return !!(env.session.state.author && env.session.state.author.protected);
  }
  function shortSig() {
    return env.session.state.author && env.session.state.author.sig ? env.session.state.author.sig.slice(0, 6).toUpperCase() : '';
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
    env.session.state.author.edits = (env.session.state.author.edits || 0) + 1;
    env.session.state.author.lastEdit = new Date().toISOString();
  }

  /** Бейдж на холсте */
  function updateAuthorBadge() {
    const b = env.dialogs.$('#author-badge');
    const btn = env.dialogs.$('#btn-author');
    if (!b) return;
    const a = env.session.state.author;
    if (a && a.protected) {
      b.classList.add('show');
      b.classList.toggle('bad', !!a.tampered);
      b.innerHTML = `<span class="ab-ico">${a.tampered ? env.dialogs.ICONS.warn : env.dialogs.ICONS.shield}</span>
        <span class="ab-text"><b>${a.tampered ? 'Подпись нарушена' : 'Работа на оценку'}</b>
        <span>${env.dialogs.esc(a.fio)} · ${env.dialogs.esc(a.group)} · вариант ${env.dialogs.esc(a.variant)}</span></span>`;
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
      <input id="au-fio" type="text" value="${env.dialogs.esc(a.fio || '')}" placeholder="Иванов Иван Иванович" autocomplete="name">
    </div>
    <div class="field-row field">
      <div>
        <label class="field-label" for="au-group">Группа</label>
        <input id="au-group" type="text" value="${env.dialogs.esc(a.group || '')}" placeholder="ИВТ-21">
      </div>
      <div>
        <label class="field-label" for="au-variant">Номер варианта</label>
        <input id="au-variant" type="text" value="${env.dialogs.esc(a.variant || '')}" placeholder="7" inputmode="numeric">
      </div>
    </div>${disabledNote || ''}`;
  }
  function readAuthorFields() {
    const fio = (env.dialogs.$('#au-fio').value || '').trim().replace(/\s+/g, ' ');
    const group = (env.dialogs.$('#au-group').value || '').trim();
    const variant = (env.dialogs.$('#au-variant').value || '').trim();
    if (fio.split(' ').length < 2) { env.dialogs.toast('Введите фамилию и имя (ФИО полностью)', 'error'); env.dialogs.$('#au-fio').focus(); return null; }
    if (!group) { env.dialogs.toast('Укажите группу', 'error'); env.dialogs.$('#au-group').focus(); return null; }
    if (!variant) { env.dialogs.toast('Укажите номер варианта', 'error'); env.dialogs.$('#au-variant').focus(); return null; }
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
    env.session.viewMode = 'chen';
    env.session.ENTITY_W = env.session.ENTITY_W_CHEN;
    env.session.state = { entities: [], relationships: [], settings: { bcnf: true, snap: env.pointer.snapOn() }, viewMode: 'chen', author: author || undefined };
    env.session.selectedId = null; env.session.selectedType = null; env.session.selectedIds = []; env.session.selectedRelIds = [];
    env.session.clipboard = null;
    env.projects.resetHistory();
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
  }

  /** Окно «Автор работы»: включение режима, смена данных (со сбросом), выключение (со сбросом) */
  async function openAuthorModal() {
    const a = env.session.state.author || {};
    const on = !!a.protected;
    const nonEmpty = env.session.state.entities.some(e => !e.shadow);
    const res = await env.dialogs.showModal({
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
                    <div class="c-title">${env.dialogs.ICONS.file}С чистого листа</div><div class="c-desc">Рекомендуется. Текущая схема очистится.</div></label>
                  <label class="choice"><input type="radio" name="au-start" value="keep">
                    <div class="c-title">${env.dialogs.ICONS.schema}Оставить схему</div><div class="c-desc">Преподаватель увидит отметку «начато до включения режима».</div></label>
                </div></div>`
            : '<div class="modal-hint" style="margin-top:12px">После включения правки считаются, а файл проекта подписывается.</div>')),
      focusSelector: '#au-fio',
      onOk: () => {
        const f = readAuthorFields();
        if (!f) return false;
        const keep = !on && nonEmpty && (env.dialogs.$('input[name="au-start"]:checked') || {}).value === 'keep';
        return Object.assign(f, { keep });
      }
    });
    if (!res) return;
    if (res === '__off') {
      const ok = await env.dialogs.showModal({
        title: 'Выключить режим работы на оценку?',
        subtitle: 'Выполненная работа будет сброшена.',
        icon: 'warn', iconTone: 'danger',
        bodyHtml: '<div class="modal-hint tight">Схема привязана к автору. При выключении режима она очищается, чтобы её нельзя было передать другому студенту.</div>',
        okText: 'Выключить и сбросить', okVariant: 'solid-danger'
      });
      if (!ok) return;
      resetWork(undefined);
      updateAuthorBadge();
      env.dialogs.toast('Режим выключен, схема сброшена');
      return;
    }
    if (on) {
      const changed = normName(res.fio) !== normName(a.fio) || normName(res.group) !== normName(a.group) || normName(res.variant) !== normName(a.variant);
      if (!changed) return;
      const ok = await env.dialogs.showModal({
        title: 'Сменить автора и сбросить работу?',
        subtitle: 'ФИО, группа или вариант изменены.',
        icon: 'warn', iconTone: 'danger',
        bodyHtml: `<div class="modal-hint tight">Схема (${env.session.state.entities.filter(e => !e.shadow).length} сущн., ${env.session.state.relationships.length} связ.) будет удалена, работа начнётся заново на имя <b>${env.dialogs.esc(res.fio)}</b>, ${env.dialogs.esc(res.group)}, вариант ${env.dialogs.esc(res.variant)}.</div>`,
        okText: 'Сбросить и начать', okVariant: 'solid-danger'
      });
      if (!ok) return;
      resetWork(makeAuthor(res, false));
      updateAuthorBadge();
      env.dialogs.toast('Работа начата заново: ' + res.fio, 'success');
      return;
    }
    if (res.keep) {
      env.session.state.author = makeAuthor(res, true);
      env.projects.pushHistory();
      env.svg.render();
    } else {
      resetWork(makeAuthor(res, false));
    }
    updateAuthorBadge();
    env.dialogs.toast('Режим работы на оценку включён', 'success');
  }

  /** Штамп автора в правом нижнем углу экспортируемой схемы */
  function stampAuthor(result) {
    const a = env.session.state.author;
    if (!result || !a || !a.protected) return result;
    const NS = 'http://www.w3.org/2000/svg';
    const font = 'Segoe UI, Arial, sans-serif';
    const lines = [
      { t: a.fio, b: true },
      { t: 'Группа ' + a.group + ' · Вариант ' + a.variant },
      { t: env.geometry.modeLabel(env.session.viewMode, true) + ' модель · ' + fmtDate(new Date().toISOString()) },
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

  return {
    updateAuthorBadge,
    noteEdit,
    sealState,
    verifySig,
    authorLog,
    authorFieldsHtml,
    readAuthorFields,
    resetWork,
    makeAuthor,
    isProtected,
    shortSig,
    stampAuthor,
    fmtDate,
    openAuthorModal
  };
}

module.exports = { createAuthor };
