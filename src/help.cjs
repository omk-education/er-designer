'use strict';

function createHelp(env) {
  // ─── Справка, проверка, экспорт ─────────────────────────

  function showHelp() {
    const k = (...keys) => '<span class="keys">' + keys.map(x => '<kbd>' + x + '</kbd>').join('') + '</span>';
    const legend = [
      ['1', 'mandatory', 'Ровно один (обязательно)'],
      ['1', 'optional', 'Ноль или один'],
      ['n', 'mandatory', 'Один или много'],
      ['n', 'optional', 'Ноль или много']
    ];
    env.dialogs.showModal({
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
          env.graphics.drawExportMarkers(svg, NS, 8, 15, 116, 15, card, part, '#1e293b');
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
    const { errors, warns, hints } = env.core.validate();
    const item = (cls, ico, text) => `<div class="validation-msg ${cls}"><span class="vm-ico">${ico}</span><div>${env.dialogs.esc(text)}</div></div>`;
    let list = errors.map(e => item('error', '!', e)).join('') + warns.map(w => item('warn', '?', w)).join('');
    if (!list) list = item('ok', '✓', 'Структурных ошибок нет.');
    const nfInfo = {
      '1НФ': 'Атомарность: в ячейке одно значение, нет повторяющихся групп.',
      '2НФ': 'Каждый неключевой атрибут зависит от всего составного ключа.',
      '3НФ': 'Неключевые атрибуты не зависят друг от друга (нет транзитивных зависимостей).',
      'Связка': 'Сущность-связка m:n обычно идентифицируется парой внешних ключей.'
    };
    const hintHtml = hints.length
      ? hints.map(h => `<div class="validation-msg info"><span class="vm-ico nf">${env.dialogs.esc(h.nf)}</span><div>${env.dialogs.esc(h.text)}<div class="vm-advice">${env.dialogs.esc(h.advice)}</div></div></div>`).join('')
      : item('ok', '✓', 'Явных нарушений нормальных форм не найдено.');
    const used = [...new Set(hints.map(h => h.nf))];
    const real = env.session.state.entities.filter(e => !e.shadow).length;
    env.dialogs.showModal({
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
      <div class="summary-pill"><div class="n">${real} / ${env.session.state.relationships.length}</div><div class="l">сущн. / связей</div></div>
    </div>
    <div class="vm-section">Структура модели</div>
    ${list}
    <div class="vm-section">Нормализация</div>
    ${used.length ? '<div class="nf-legend">' + used.map(n => `<span><b>${env.dialogs.esc(n)}</b> — ${env.dialogs.esc(nfInfo[n] || '')}</span>`).join('') + '</div>' : ''}
    ${hintHtml}`
    });
  }

  // ─── Индикатор проверки (строка состояния) ──────────────
  function generateSchema() {
    if (typeof document === 'undefined') return;
    const { errors, warns, hints } = env.core.validate();
    const chip = env.dialogs.$('#val-chip');
    const txt = env.dialogs.$('#val-chip-text');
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

  return { generateSchema, showHelp, showValidation };
}

module.exports = { createHelp };
