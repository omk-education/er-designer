'use strict';

const { normName } = require('./schema.cjs');
const { compareModels } = require('./assessment.cjs');
const { normalizationHints } = require('./validation.cjs');

function createTeacher(env) {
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
    const sig = env.author.verifySig(stu);
    const lines = [];
    lines.push('Проверка ER-модели — ' + env.author.fmtDate(new Date().toISOString()));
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
    env.author.sealState();
    const stu = teacherWork ? teacherWork.data : JSON.parse(JSON.stringify(env.session.state));
    const ref = teacherRef.data;
    const cmp = compareModels(ref, stu);
    const a = stu.author || {};
    const sig = env.author.verifySig(stu);
    const sigBadge = sig === null
      ? '<span class="tc-tag warn">режим на оценку не включён</span>'
      : (sig && !a.tampered ? '<span class="tc-tag ok">подпись в порядке</span>' : '<span class="tc-tag bad">подпись нарушена</span>');
    const refVar = ref.author && ref.author.variant;
    const varBadge = refVar && a.variant && normName(refVar) !== normName(a.variant)
      ? `<span class="tc-tag bad">вариант ${env.dialogs.esc(a.variant)}, эталон — ${env.dialogs.esc(refVar)}</span>` : '';
    const icon = { ok: '✓', miss: '−', extra: '+', diff: '±' };
    const sec = (k, title) => {
      const list = cmp.sections[k];
      const bad = list.filter(x => x.st !== 'ok').length;
      return `<details class="tc-sec" ${bad ? 'open' : ''}><summary><span>${title}</span><span class="tc-count ${bad ? 'bad' : 'ok'}">${bad ? 'замечаний: ' + bad : 'без замечаний'}</span></summary>
        ${list.map(x => `<div class="tc-row ${x.st}"><span class="tc-ic">${icon[x.st]}</span><span>${env.dialogs.esc(x.text)}</span></div>`).join('') || '<div class="tc-row ok"><span class="tc-ic">✓</span><span>Нет элементов</span></div>'}</details>`;
    };
    const hints = normalizationHints(stu);
    const grade = cmp.score >= 90 ? 'g5' : cmp.score >= 75 ? 'g4' : cmp.score >= 55 ? 'g3' : 'g2';
    out.innerHTML = `
      <div class="tc-head">
        <div class="tc-score ${grade}"><div class="n">${cmp.score}%</div><div class="l">совпадение</div></div>
        <div class="tc-who">
          <div class="tc-meta">Баллы: ${cmp.got} из ${cmp.total} · Штраф за лишнее: ${cmp.penalty}</div>
          <div class="tc-name">${env.dialogs.esc(a.fio || 'Автор не указан')}</div>
          <div class="tc-meta">${a.group ? 'Группа ' + env.dialogs.esc(a.group) : ''}${a.variant ? ' · вариант ' + env.dialogs.esc(a.variant) : ''}</div>
          <div class="tc-tags">${sigBadge}${varBadge}${a.adopted ? '<span class="tc-tag warn">режим включён на непустой схеме</span>' : ''}
            ${a.startedAt ? `<span class="tc-tag">начато ${env.author.fmtDate(a.startedAt)}</span>` : ''}
            ${a.protected ? `<span class="tc-tag">правок: ${a.edits || 0}</span>` : ''}
            ${hints.length ? `<span class="tc-tag info">нормализация: ${hints.length}</span>` : ''}</div>
        </div>
      </div>
      <div class="tc-bar"><span style="width:${cmp.score}%"></span></div>
      ${sec('ent', 'Сущности')}${sec('attr', 'Атрибуты')}${sec('rel', 'Связи')}
      ${hints.length ? `<details class="tc-sec"><summary><span>Нормализация</span><span class="tc-count info">подсказок: ${hints.length}</span></summary>${hints.map(h => `<div class="tc-row diff"><span class="tc-ic">${env.dialogs.esc(h.nf)}</span><span>${env.dialogs.esc(h.text)}</span></div>`).join('')}</details>` : ''}
      ${a.log && a.log.length ? `<details class="tc-sec"><summary><span>Журнал работы</span><span class="tc-count">${a.log.length}</span></summary>${a.log.map(l => `<div class="tc-row"><span class="tc-ic">•</span><span>${env.author.fmtDate(l.t)} — ${env.dialogs.esc(l.ev)}</span></div>`).join('')}</details>` : ''}`;
    out.dataset.report = teacherReportText(ref, stu, cmp);
  }

  function openTeacherModal() {
    env.dialogs.showModal({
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
          <button type="button" class="btn" data-act="load-ref">${env.dialogs.ICONS.upload}Загрузить JSON</button>
          <button type="button" class="btn ghost" data-act="ref-current" title="Взять текущий проект как эталон">${env.dialogs.ICONS.schema}Из текущего</button>
        </div>
      </div>
      <div class="tc-file" data-slot="stu">
        <div class="tc-file-label">Работа студента</div>
        <div class="tc-file-name"><span id="tc-stu-name"></span></div>
        <div class="tc-file-actions">
          <button type="button" class="btn" data-act="load-stu">${env.dialogs.ICONS.upload}Загрузить JSON</button>
          <button type="button" class="btn ghost" data-act="stu-current">${env.dialogs.ICONS.schema}Текущий проект</button>
        </div>
      </div>
    </div>
    <div class="modal-hint" style="margin:-4px 0 12px">Файл можно перетащить на нужную карточку. За сущность или связку — 2 балла, за заданное имя таблицы — 1, за поле — 2, за связь — 4. Лишнее поле снижает результат на 0,5 балла, лишняя таблица или связь — на 1. Максимум определяется эталоном.</div>
    <div id="tc-report"></div>
    <div class="tc-actions"><button type="button" class="btn" data-act="copy-report">${env.dialogs.ICONS.copy}Скопировать отчёт</button></div>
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
            env.dialogs.toast('Не удалось прочитать проект ER-Designer: ' + file.name, 'error');
          }
        };
        fileInp.onchange = () => { if (fileInp.files[0]) take(fileInp.files[0], slot); fileInp.value = ''; };
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-act]');
          if (!b) return;
          const act = b.dataset.act;
          if (act === 'load-ref' || act === 'load-stu') { slot = act === 'load-ref' ? 'ref' : 'stu'; fileInp.click(); }
          else if (act === 'ref-current') {
            env.author.sealState();
            teacherRef = { name: 'текущий проект (' + env.author.fmtDate(new Date().toISOString()) + ')', data: JSON.parse(JSON.stringify(env.session.state)) };
            try { localStorage.setItem('er-teacher-ref', JSON.stringify(teacherRef)); } catch (er) { }
            renderTeacherReport(body);
          } else if (act === 'stu-current') { teacherWork = null; renderTeacherReport(body); }
          else if (act === 'copy-report') {
            const txt = body.querySelector('#tc-report').dataset.report;
            if (!txt) { env.dialogs.toast('Сначала загрузите эталон', 'error'); return; }
            const done = () => env.dialogs.toast('Отчёт скопирован', 'success');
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
    try { document.execCommand('copy'); done(); } catch (e) { env.dialogs.toast('Не удалось скопировать', 'error'); }
    ta.remove();
  }

  return { teacherReportText, openTeacherModal };
}

module.exports = { createTeacher };
