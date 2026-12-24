'use strict';

const { uid, MYSQL_TYPES, guessTypeName, enumList, tableNameOf } = require('./schema.cjs');

function createAttributes(env) {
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

  // Строки словаря из Word/PDF. Перенос внутри подписи или после тире
  // не завершает пару. Тип из печатного словаря не входит в имя поля.
  function dictionaryRows(text) {
    if (!/[-–—]/.test(text)) return null;
    const rows = [];
    let pending = '';
    for (const token of splitTopLevel(text.trim().replace(/\t+$/gm, '').replace(/\s*\n\s*(?=[–—-])|([–—-])\s*\n\s*/g, '$1 '))) {
      const part = cleanText(pending + ' ' + token);
      const pair = part.match(/^(.+?)\s*[-–—]\s*([a-z_][a-z0-9_]*)(?:\s+(?:VARCHAR\s*\(\d+\)|INTEGER|INT|DATE|TIME|TEXT|BOOLEAN|DOUBLE))?\.?$/i);
      if (pair && /[а-яё]/i.test(pair[1])) {
        rows.push({ name: pair[2], comment: cleanText(pair[1]) });
        pending = '';
      } else {
        if (pending || !/[а-яё]/i.test(part)) return null;
        pending = part;
      }
    }
    return !pending && rows.length ? rows : null;
  }

  /**
   * Список атрибутов из скопированного текста. Понимает:
   *  - таблицу из Excel/Word: «имя ⇥ комментарий» (строка заголовка пропускается);
   *  - «комментарий (имя), комментарий (имя)» — через запятую или с новой строки;
   *  - столбик или перечень имён через запятую.
   * Возвращает { kind: 'table' | 'paren' | 'dictionary' | 'list', items: [{ name, comment }] }.
   */
  function parseAttrPaste(raw) {
    const text = String(raw || '').replace(/\r/g, '');
    const lines = text.split('\n').filter(l => l.trim());
    if (!lines.length) return { kind: 'list', items: [] };
    let kind, items = [];
    const pairs = dictionaryRows(text);
    if (pairs) {
      kind = 'dictionary';
      items = pairs;
    } else if (lines.some(l => l.includes('\t'))) {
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
    const taken = new Set(env.session.state.entities.filter(e => e.id !== selfId).map(e => tableNameOf(e).toLowerCase()));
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
    const ent = env.geometry.findEntity(id);
    if (!ent) return;
    env.session.selectedId = id;
    env.session.selectedType = 'entity';
    env.session.selectedIds = [id];
    env.session.selectedRelIds = [];
    env.svg.render();

    const rel = env.geometry.isRelational();
    const shadow = !!ent.shadow;
    const draft = JSON.parse(JSON.stringify(ent.attributes || []));
    const byId = (aid) => draft.find(a => a.id === aid);
    const groupOf = (a) => a.isFK ? 'fk' : (a.isPK ? 'key' : 'mid');
    const draftType = (a) => {
      if (a.isFK) return env.geometry.resolvedType(a);
      if (a.dataType) return a.dataType;
      if (a.isPK) return 'INTEGER';
      return guessTypeName(a.name);
    };
    const draftLen = (a) => a.isFK ? env.geometry.resolvedLength(a) : (Number(a.length) || 255);
    const relCount = env.session.state.relationships.filter(r => r.leftEntityId === ent.id || r.rightEntityId === ent.id).length;

    const rowHtml = (a) => {
      const locked = !!a.generated && (a.isFK || !shadow);
      const pkLock = a.isFK ? !shadow : locked;
      const singlePK = a.isPK && draft.filter(x => x.isPK).length === 1;
      const g = groupOf(a);
      const handle = `<span class="ae-handle" title="Перетащите, чтобы изменить порядок">
        <svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg></span>`;
      const nameCell = `<input class="ae-name" type="text" data-k="name" value="${env.dialogs.esc(a.name)}" ${locked ? 'readonly title="Имя внешнего ключа задаётся связью"' : ''} spellcheck="false" placeholder="имя_атрибута">`;
      const commentCell = `<input class="ae-comment" type="text" data-k="comment" value="${env.dialogs.esc(a.comment || '')}" placeholder="комментарий" title="Комментарий к атрибуту: что в нём хранится">`;
      const pkCell = `<label class="ae-tog ae-pk ${a.isPK ? 'on' : ''} ${pkLock ? 'dis' : ''}" title="${a.isFK ? (shadow ? 'Включить все поля этого внешнего ключа в первичный ключ связки' : 'Внешний ключ') : 'Первичный ключ'}">
        <input type="checkbox" data-k="isPK" ${a.isPK ? 'checked' : ''} ${pkLock ? 'disabled' : ''}>${a.isFK ? (a.isPK ? 'PK·FK' : 'FK') : 'PK'}</label>`;
      const del = locked
        ? `<span class="ae-del ae-lock" title="Создан связью «${env.dialogs.esc((env.geometry.findRel(String(a.fkRelId || '').split('#')[0]) || {}).name || '')}» и удаляется вместе с ней">${env.dialogs.ICONS.lock}</span>`
        : `<button type="button" class="ae-del" data-act="del" title="Удалить атрибут">${env.dialogs.ICONS.x}</button>`;
      if (!rel) {
        return `<div class="ae-row ${locked ? 'locked' : ''}" data-aid="${a.id}" data-group="${g}">${handle}${nameCell}${commentCell}${pkCell}${del}</div>`;
      }
      const t = draftType(a);
      const typeOpts = MYSQL_TYPES.map(tp => `<option value="${tp}" ${t === tp ? 'selected' : ''}>${tp}</option>`).join('');
      let extra = '';
      if (t === 'VARCHAR') extra = `<input class="ae-len" type="number" min="1" max="65535" data-k="length" value="${draftLen(a)}" ${locked ? 'disabled' : ''} title="Длина VARCHAR">`;
      else if (t === 'ENUM') {
        const ev = enumList(env.geometry.parentPk(a) || a);
        extra = `<button type="button" class="ae-enum-btn ${ev.length ? '' : 'empty'}" data-act="enum" ${locked ? 'disabled' : ''} title="${ev.length ? env.dialogs.esc(ev.join(', ')) : 'Задать значения ENUM'}">${env.dialogs.ICONS.list}<span>${ev.length ? ev.length + ' знач.' : 'Значения…'}</span></button>`;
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
          <input class="ae-def" type="text" data-k="defaultValue" value="${env.dialogs.esc(a.defaultValue || '')}" ${locked || a.autoInc ? 'disabled' : ''} placeholder="DEFAULT" title="Значение по умолчанию">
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

    const res = await env.dialogs.showModal({
      title: shadow ? 'Сущность-связка' : 'Свойства сущности',
      subtitle: shadow
        ? 'Создана связью m:n. Имя общее со связью; можно добавить собственные атрибуты.'
        : env.geometry.modeLabel(env.session.viewMode, true) + ' модель · связей: ' + relCount + '. Имя, ключи и атрибуты общие для всех трёх моделей.',
      icon: shadow ? 'rel' : 'entity',
      size: rel ? 'xl' : 'md',
      okText: 'Применить',
      note: rel ? 'Строки можно перетаскивать за ⋮⋮' : '',
      leftAction: { text: shadow ? 'Удалить связь m:n' : 'Удалить сущность', value: '__delete' },
      bodyHtml: `
    <div class="field-row field ent-top ${rel ? 'with-table' : ''}">
      <div>
        <label class="field-label" for="ent-p-name">${shadow ? 'Имя связки (= имя связи)' : 'Имя сущности'}</label>
        <input id="ent-p-name" type="text" value="${env.dialogs.esc(ent.name)}" spellcheck="false">
      </div>
      ${rel ? `<div>
        <label class="field-label" for="ent-p-table">Название таблицы</label>
        <input id="ent-p-table" type="text" value="${env.dialogs.esc(ent.tableName || '')}" spellcheck="false" placeholder="${env.dialogs.esc(cleanIdent(ent.name) || 'table_name')}" title="Показывается на логической и физической моделях и в таблицах структуры. Пусто — используется имя сущности.">
      </div>` : ''}
      <div>
        <label class="field-label" for="ent-p-width">Ширина на схеме, px</label>
        <input id="ent-p-width" type="number" min="120" max="640" step="10" value="${env.geometry.entityWidth(ent)}">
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
      <span class="ae-paste-hint"><b>Ctrl+V</b> — вставка списка атрибутов: <i>ФИО — full_name, телефон — phone</i> (слева комментарий, справа имя) или <i>фамилия (last_name), имя (first_name)</i> — в скобках имя, перед ним комментарий; столбик имён или таблица «имя — комментарий» из Excel и Word. Пробелы в именах заменяются на «_». Столбик, вставленный в поле комментария, раскладывается по строкам вниз.</span>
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
          const vals = await env.properties.openEnumEditor(a.name || 'атрибут', enumList(a));
          if (vals) a.enumValues = vals.join(', ');
          renderAttrs(body);
          const row = host.querySelector(`.ae-row[data-aid="${a.id}"]`);
          if (row && vals) row.classList.add('flash');
        };
        const add = (asKey) => {
          const names = new Set(draft.map(a => String(a.name || '').toLowerCase()));
          let n = draft.filter(a => !a.isFK).length + 1;
          let nm = asKey ? 'id' : 'Атрибут' + n;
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
          if (!host.isConnected || !env.dialogs.isModalOpen()) { document.removeEventListener('paste', onPaste, true); return; }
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
          const parsed = parseAttrPaste(text);
          const inComment = k === 'comment';

          // 1) столбик комментариев → построчно вниз от текущей строки
          if (inComment && parsed.kind !== 'dictionary' && !hasTab && !hasParen) {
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
            env.dialogs.toast('Комментариев вставлено: ' + touched.length + (over ? '. Не хватило строк для ' + over : ''), over ? '' : 'success');
            return;
          }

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
          if (inComment && parsed.kind !== 'dictionary' && data.length === 1) return; // «текст (пояснение)» в комментарии — как есть
          e.preventDefault();
          e.stopPropagation();

          // 2) список атрибутов: «комментарий (имя), …», столбик имён, таблица «имя — комментарий»
          const key = (s) => String(s || '').trim().toLowerCase();
          const byName = new Map(draft.map(a => [key(a.name), a]));
          // строка, в поле имени которой вставили: пустую или с именем по умолчанию заменяем
          const a0 = (k === 'name' || (inComment && parsed.kind === 'dictionary')) ? byId(t.closest('.ae-row').dataset.aid) : null;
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
          env.dialogs.toast(msg.charAt(0).toUpperCase() + msg.slice(1), added.length || updated.length ? 'success' : '');
        };
        document.addEventListener('paste', onPaste, true);

        if (focusAttrId === '__new') add(false);
        else if (focusAttrId) setTimeout(() => focusRowName(body, focusAttrId, false), 60);
      },
      onOk: () => {
        const name = (env.dialogs.$('#ent-p-name').value || '').trim();
        if (!name) { env.dialogs.toast('Имя сущности не может быть пустым', 'error'); env.dialogs.$('#ent-p-name').focus(); return false; }
        if (env.session.state.entities.some(x => x.id !== ent.id && (x.name || '').toLowerCase() === name.toLowerCase())) {
          env.dialogs.toast('Сущность «' + name + '» уже есть', 'error');
          env.dialogs.$('#ent-p-name').focus();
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
          env.dialogs.toast(bad.msg, 'error');
          const row = env.dialogs.$('#ae-host').querySelector(`.ae-row[data-aid="${bad.a.id}"]`);
          if (row) { row.classList.add('invalid'); focusRowName(env.dialogs.$('#modal-body'), bad.a.id, true); }
          return false;
        }
        let tableName = ent.tableName || '';
        const tInp = env.dialogs.$('#ent-p-table');
        if (tInp) {
          tableName = cleanIdent(tInp.value);
          const tKey = (tableName || name).toLowerCase();
          const clash = env.session.state.entities.find(x => x.id !== ent.id && tableNameOf(x).toLowerCase() === tKey);
          if (clash) {
            env.dialogs.toast('Название таблицы «' + (tableName || name) + '» уже занято: «' + clash.name + '»', 'error');
            tInp.focus();
            return false;
          }
        }
        return { name, tableName, width: env.dialogs.$('#ent-p-width').value };
      }
    });
    if (res === '__delete') { env.commands.deleteSelected(); return; }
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
      const r = env.geometry.findRel(ent.relId);
      if (r) r.name = ent.name;
    }
    env.geometry.setEntityWidth(ent, res.width);
    env.projects.pushHistory();
    env.svg.render();
    env.help.generateSchema();
    env.dialogs.toast((env.geometry.isRelational() ? 'Таблица «' + tableNameOf(ent) : 'Сущность «' + ent.name) + '» обновлена', 'success');
  }

  function focusRowName(body, aid, select) {
    const row = body && body.querySelector(`.ae-row[data-aid="${aid}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.classList.add('flash');
    const inp = row.querySelector('.ae-name');
    if (inp && !inp.readOnly) { inp.focus(); if (select) inp.select(); }
  }

  return { openEntityModal, parseAttrPaste, uniqueTableName };
}

module.exports = { createAttributes };
