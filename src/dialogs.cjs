'use strict';

function createDialogs(env) {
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
    if (env.session.modalFinish) env.session.modalFinish(null);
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
        env.session.modalFinish = null;
        resolve(val);
      };
      env.session.modalFinish = finish;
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

  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  return { $, setStatus, toast, showModal, ICONS, $$, esc, isModalOpen };
}

module.exports = { createDialogs };
