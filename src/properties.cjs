'use strict';

const { tableNameOf, participationOf } = require('./schema.cjs');

function createProperties(env) {
  // ─── Плавающая панель выделения (вместо боковой панели свойств) ─
  function renderProps() {
    const bar = env.dialogs.$('#sel-bar');
    if (!bar) return;
    const ents = env.session.selectedIds.map(env.geometry.findEntity).filter(Boolean);
    const rels = env.session.selectedRelIds.map(env.geometry.findRel).filter(Boolean);
    const multi = ents.length + rels.length > 1;
    if (!env.session.selectedId || (!multi && !env.geometry.findEntity(env.session.selectedId) && !env.geometry.findRel(env.session.selectedId))) {
      bar.classList.remove('show');
      return;
    }
    let icon, kind, name, actions = '';
    if (multi) {
      icon = env.dialogs.ICONS.schema;
      kind = 'Мультивыбор';
      const parts = [];
      if (ents.length) parts.push('сущностей: ' + ents.length);
      if (rels.length) parts.push('связей: ' + rels.length);
      name = parts.join(', ');
      if (ents.length === 2 && !rels.length && !env.geometry.isRelational()) {
        actions += `<button type="button" class="sb-btn" onclick="app.showExport('pair')">${env.dialogs.ICONS.pair}<span>Экспорт пары</span></button>`;
      }
    } else if (env.session.selectedType === 'entity') {
      const ent = env.geometry.findEntity(env.session.selectedId);
      icon = ent.shadow ? env.dialogs.ICONS.rel : env.dialogs.ICONS.entity;
      kind = ent.shadow ? 'Связка m:n' : 'Сущность';
      name = env.geometry.isRelational() ? tableNameOf(ent) : ent.name;
      if (env.geometry.isRelational() && ent.tableName && ent.tableName !== ent.name) kind += ' «' + ent.name + '»';
      const n = (ent.attributes || []).filter(x => env.geometry.isRelational() || !(x.generated && x.isFK)).length;
      kind += ' · ' + n + ' ' + (n === 1 ? 'атрибут' : (n >= 2 && n <= 4 ? 'атрибута' : 'атрибутов'));
      actions += `<button type="button" class="sb-btn primary" onclick="app.openProperties()">${env.dialogs.ICONS.edit}<span>Свойства</span><kbd>Enter</kbd></button>`;
    } else {
      const rel = env.geometry.findRel(env.session.selectedId);
      icon = env.dialogs.ICONS.rel;
      kind = 'Связь ' + (rel.type || '') + (participationOf(rel) == null ? ' · участие не совпадает' : '');
      name = rel.name;
      actions += `<button type="button" class="sb-btn primary" onclick="app.openProperties()">${env.dialogs.ICONS.edit}<span>Свойства</span><kbd>Enter</kbd></button>`;
    }
    actions += `<button type="button" class="sb-btn danger" onclick="app.deleteSelected()" title="Удалить (Delete)">${env.dialogs.ICONS.trash}</button>`;
    bar.innerHTML = `<div class="sb-icon ${env.session.selectedType === 'relationship' && !multi ? 'rel' : ''}">${icon}</div>
      <div class="sb-text"><div class="sb-kind">${env.dialogs.esc(kind)}</div><div class="sb-name">${env.dialogs.esc(name)}</div></div>
      <div class="sb-sep"></div>${actions}`;
    bar.classList.add('show');
  }

  /** Открыть свойства выделенного объекта */
  function openProperties() {
    if (!env.session.selectedId) return;
    if (env.session.selectedIds.length > 1 || (env.session.selectedIds.length && env.session.selectedRelIds.length)) return;
    if (env.session.selectedType === 'entity') env.attributes.openEntityModal(env.session.selectedId);
    else if (env.session.selectedType === 'relationship') env.relationships.editRelationship(env.session.selectedId);
  }

  /** Атрибут под точкой холста (для двойного щелчка по строке) */
  function attrIdAt(ent, y) {
    const attrs = env.geometry.shownAttributes(ent);
    if (!env.geometry.isRelational()) {
      const i = Math.floor((y - ent.y - env.session.TITLE_H - 4) / env.session.ATTR_H);
      return attrs[i] ? attrs[i].id : null;
    }
    const pkCount = attrs.filter(a => env.geometry.inKeyBlock(a)).length;
    let cursor = ent.y + 6;
    for (let i = 0; i < attrs.length; i++) {
      if (i === pkCount && pkCount > 0) cursor += 8;
      if (y >= cursor && y < cursor + env.session.ATTR_H) return attrs[i].id;
      cursor += env.session.ATTR_H;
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
          <div class="modal-icon show">${env.dialogs.ICONS.list}</div>
          <div class="modal-titles"><div class="modal-title">${env.dialogs.esc(title)}</div><div class="modal-subtitle">${env.dialogs.esc(subtitle)}</div></div>
          <button type="button" class="modal-close" data-x>${env.dialogs.ICONS.x}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">
          <span class="footer-note"></span>
          <button type="button" class="btn" data-cancel>Отмена</button>
          <button type="button" class="btn primary" data-ok>${env.dialogs.esc(okText)}</button>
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
        <input type="text" class="en-val" data-i="${i}" data-enter-adds="1" value="${env.dialogs.esc(v)}" placeholder="значение" spellcheck="false">
        <button type="button" class="en-btn" data-act="up" title="Выше" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="en-btn" data-act="down" title="Ниже" ${i === list.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="en-btn del" data-act="del" title="Удалить">${env.dialogs.ICONS.x}</button>
      </div>`).join('');
    return showInnerModal({
      title: 'Значения ENUM',
      subtitle: `Атрибут «${attrName}». Порядок значений сохраняется в типе.`,
      okText: 'Сохранить значения',
      bodyHtml: `
      <div class="en-list" id="en-list"></div>
      <div class="en-actions">
        <button type="button" class="btn" data-act="add">${env.dialogs.ICONS.plus}Добавить значение</button>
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
        if (!vals.length) { env.dialogs.toast('Добавьте хотя бы одно значение', 'error'); return false; }
        const seen = new Set();
        const dup = vals.find(v => { const k = v.toLowerCase(); if (seen.has(k)) return true; seen.add(k); return false; });
        if (dup) {
          env.dialogs.toast('Значение «' + dup + '» повторяется', 'error');
          body.querySelectorAll('.en-val').forEach(inp => {
            if (inp.value.trim().toLowerCase() === dup.toLowerCase()) inp.closest('.en-row').classList.add('invalid');
          });
          return false;
        }
        return vals;
      }
    });
  }

  return { renderProps, openEnumEditor, attrIdAt, openProperties };
}

module.exports = { createProperties };
