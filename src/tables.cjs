'use strict';

const { tableNameOf } = require('./schema.cjs');
const { ST_HEAD, ST_COLS, buildStructureDocx } = require('./docx.cjs');

function createTables(env) {
  // ═══ Экспорт структуры таблиц (Word .docx / буфер обмена) ═
  /** Данные таблиц: по одной на сущность, сначала обычные, затем связки m:n */
  function structureTables() {
    env.core.syncModel();
    const ents = env.session.state.entities.filter(e => !e.shadow).concat(env.session.state.entities.filter(e => e.shadow));
    return ents.map(e => ({
      name: tableNameOf(e) || 'Сущность',
      rows: env.geometry.attrsForMode(e, 'physical').map(a => {
        const t = env.geometry.resolvedType(a);
        return {
          name: a.name || '',
          type: t,
          max: t === 'VARCHAR' ? String(env.geometry.resolvedLength(a)) : '',
          notNull: (a.isPK || a.notNull) ? 'да' : '',
          comment: a.comment || ''
        };
      })
    }));
  }
  function structureAuthorLine() {
    if (!env.author.isProtected()) return '';
    env.author.sealState();
    const a = env.session.state.author;
    return `${a.fio} · группа ${a.group} · вариант ${a.variant} · ${a.tampered ? 'ПОДПИСЬ НАРУШЕНА ' : 'подпись '}${env.author.shortSig()}`;
  }

  /** HTML с инлайновыми стилями: для предпросмотра и вставки в Word через буфер */
  function structureHtml(tables, start) {
    const font = "font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:12pt;color:#000";
    const cell = 'border:1px solid #000;padding:3pt 5.4pt;vertical-align:middle';
    let html = '';
    tables.forEach((t, i) => {
      html += `<p style="${font};text-align:right;margin:12pt 0 10pt">Таблица ${start + i} – Структура таблицы <b>${env.dialogs.esc(t.name)}</b></p>`;
      html += `<table border="1" cellspacing="0" cellpadding="0" width="100%" style="border-collapse:collapse;table-layout:fixed;width:100%;${font}"><tr>`
        + ST_HEAD.map((h, c) => `<th width="${Math.round(ST_COLS[c] / 107.62)}%" style="${cell};text-align:center;font-weight:bold">${h.map(env.dialogs.esc).join('<br>')}</th>`).join('') + '</tr>';
      t.rows.forEach(r => {
        html += '<tr>' + [r.name, r.type, r.max, r.notNull, r.comment]
          .map(v => `<td style="${cell};text-align:left;word-wrap:break-word">${env.dialogs.esc(v) || '&nbsp;'}</td>`).join('') + '</tr>';
      });
      html += '</table>';
    });
    const au = structureAuthorLine();
    if (au) html += `<p style="${font};font-size:9pt;color:#555;text-align:right;margin:10pt 0 0">${env.dialogs.esc(au)}</p>`;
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
    if (!tables.length) { env.dialogs.toast('Нет сущностей для экспорта', 'error'); return; }
    if (fmt === 'copy') {
      const ok = await copyRich(structureHtml(tables, start), structureText(tables, start));
      if (ok) env.author.authorLog('таблицы структуры скопированы в буфер');
      env.dialogs.toast(ok ? `Таблиц скопировано: ${tables.length}. Вставьте в отчёт (Ctrl+V)` : 'Не удалось скопировать — скачайте файл Word', ok ? 'success' : 'error');
      return;
    }
    env.author.authorLog('экспорт таблиц структуры (Word)');
    const blob = buildStructureDocx(tables, start, structureAuthorLine());
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'er-tables.docx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    env.dialogs.toast(`Word-файл со структурой таблиц (${tables.length}) скачан`, 'success');
  }

  async function showExport(preset) {
    const rel = env.geometry.isRelational();
    const pickedRels = (env.session.selectedRelIds || []).filter(id => env.geometry.findRel(id));
    const pairReady = !rel && (env.session.selectedIds.length === 2 || (pickedRels.length === 1 && env.session.selectedIds.length === 0));
    const scope0 = preset === 'tables' ? 'tables' : (preset === 'pair' && !rel) ? 'pair' : 'all';
    const pairDesc = rel
      ? 'Только в инфологической модели.'
      : pairReady ? 'Выбранные сущности и связь между ними.'
        : 'Сначала выделите 2 сущности или одну связь.';
    const nTables = env.session.state.entities.length;
    const res = await env.dialogs.showModal({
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
          <div class="c-title">${env.dialogs.ICONS.schema}Вся схема</div>
          <div class="c-desc">Текущая ${env.geometry.modeLabel(env.session.viewMode)} модель целиком.</div></label>
        <label class="choice ${rel ? 'disabled' : ''}"><input type="radio" name="ex-scope" value="pair" ${scope0 === 'pair' ? 'checked' : ''} ${rel ? 'disabled' : ''}>
          <div class="c-title">${env.dialogs.ICONS.pair}Пара сущностей</div>
          <div class="c-desc">${pairDesc}</div></label>
        <label class="choice"><input type="radio" name="ex-scope" value="tables" ${scope0 === 'tables' ? 'checked' : ''}>
          <div class="c-title">${env.dialogs.ICONS.table}Структура таблиц</div>
          <div class="c-desc">Столбцы, типы, обязательность и комментарии — по таблице на сущность.</div></label>
      </div>
    </div>
    <div class="field" id="ex-img">
      <span class="field-label">Формат</span>
      <div class="choice-grid">
        <label class="choice"><input type="radio" name="ex-fmt" value="png" checked>
          <div class="c-title">${env.dialogs.ICONS.image}PNG</div>
          <div class="c-desc">Картинка в двойном разрешении — для отчёта в Word. Белый фон.</div></label>
        <label class="choice"><input type="radio" name="ex-fmt" value="svg">
          <div class="c-title">${env.dialogs.ICONS.vector}SVG</div>
          <div class="c-desc">Вектор, масштабируется без потери качества.</div></label>
      </div>
    </div>
    <div id="ex-tbl" style="display:none">
      <div class="field">
        <span class="field-label">Формат</span>
        <div class="choice-grid">
          <label class="choice"><input type="radio" name="ex-tfmt" value="docx" checked>
            <div class="c-title">${env.dialogs.ICONS.file}Word (.docx)</div>
            <div class="c-desc">Готовый документ: подписи «Таблица N – Структура таблицы …» и таблицы.</div></label>
          <label class="choice"><input type="radio" name="ex-tfmt" value="copy">
            <div class="c-title">${env.dialogs.ICONS.copy}Скопировать</div>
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
        const okBtn = env.dialogs.$('#modal-ok');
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
        const scope = env.dialogs.$('input[name="ex-scope"]:checked').value;
        if (scope === 'tables') {
          if (!env.session.state.entities.length) { env.dialogs.toast('Нет сущностей для экспорта', 'error'); return false; }
          return { scope, fmt: env.dialogs.$('input[name="ex-tfmt"]:checked').value, start: Math.max(1, Math.min(999, parseInt(env.dialogs.$('#ex-start').value, 10) || 1)) };
        }
        const fmt = env.dialogs.$('input[name="ex-fmt"]:checked').value;
        if (scope === 'pair' && !pairReady) {
          env.dialogs.toast('Для экспорта пары выделите 2 сущности или одну связь', 'error');
          return false;
        }
        if (scope === 'all' && !env.graphics.getContentBounds()) {
          env.dialogs.toast('Нет объектов для экспорта', 'error');
          return false;
        }
        return { scope, fmt };
      }
    });
    if (!res) return;
    if (res.scope === 'tables') exportStructure(res.fmt, res.start);
    else if (res.scope === 'pair') env.graphics.runPairExport(res.fmt);
    else if (res.fmt === 'svg') env.graphics.exportSVG();
    else env.graphics.exportPNG();
  }

  return { showExport, structureTables };
}

module.exports = { createTables };
