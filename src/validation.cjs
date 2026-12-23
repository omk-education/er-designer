'use strict';

const { normName, tableNameOf, enumList, isMN, participationOf } = require('./schema.cjs');

// ─── Валидация ER-модели ─────────────────────────────────
// ─── Проверка нормализации (эвристики, подсказки для студента) ─

/** Основа слова: грубое отсечение окончания для русских и английских имён */
function stemOf(word) {
  const w = normName(word).replace(/[^a-zа-я0-9]/g, '');
  if (w.length <= 3) return w;
  if (w.length <= 5) return w.slice(0, -1);
  return w.slice(0, -2);
}
const tokensOf = (name) => normName(name).split(/[_\s\-.]+/).filter(Boolean);
const CODE_WORDS = ['код', 'номер', 'ном', 'id', 'шифр', 'code', 'num', 'no'];
const GENERIC_WORDS = ['название', 'наименование', 'имя', 'описание', 'дата', 'тип', 'статус', 'адрес', 'телефон', 'name', 'date', 'type'];

/**
 * Возвращает список подсказок: { nf, entity, text, advice }.
 * Это эвристики по именам атрибутов — подсказывают, где посмотреть, а не выносят приговор.
 */
function normalizationHints(st) {
  const hints = [];
  const ents = (st.entities || []);
  const real = ents.filter(e => !e.shadow);
  const entStems = real.map(e => ({ e, stem: stemOf(e.name) })).filter(x => x.stem.length >= 4);
  const findById = (id) => ents.find(e => e.id === id);

  ents.forEach(e => {
    const attrs = e.attributes || [];
    const own = attrs.filter(a => !a.isFK);
    const nonKey = own.filter(a => !a.isPK);

    // 1НФ: повторяющиеся группы — Телефон1, Телефон_2 …
    const groups = new Map();
    own.forEach(a => {
      const m = normName(a.name).match(/^(.*?)[_\s]*(\d+)$/);
      if (!m || !m[1]) return;
      const base = m[1];
      if (!groups.has(base)) groups.set(base, []);
      groups.get(base).push(a.name);
    });
    groups.forEach((list, base) => {
      if (list.length >= 2) {
        hints.push({
          nf: '1НФ', entity: e.name,
          text: `В «${e.name}» повторяющаяся группа: ${list.map(n => '«' + n + '»').join(', ')}.`,
          advice: `Вынесите «${base}» в отдельную сущность со связью 1:n — столько значений, сколько нужно.`
        });
      }
    });
    // 1НФ: неатомарные значения
    own.forEach(a => {
      if (/список|перечень|через_?запят|массив|list$|все_/.test(normName(a.name))) {
        hints.push({
          nf: '1НФ', entity: e.name,
          text: `Атрибут «${e.name}».«${a.name}» похож на список значений в одной ячейке.`,
          advice: 'Значение атрибута должно быть атомарным: оформите элементы списка отдельной сущностью.'
        });
      }
    });

    // Связка m:n
    if (e.shadow) {
      const pks = attrs.filter(a => a.isPK);
      if (!pks.length) {
        hints.push({
          nf: 'Связка', entity: e.name,
          text: `У сущности-связки «${e.name}» нет первичного ключа.`,
          advice: 'Включите в ключ все поля обоих внешних ключей (составной PK) или добавьте суррогатный id.'
        });
      }
      // Суррогатный ID вместо составного ключа из пары FK — допустимый выбор,
      // зависит от контекста использования, поэтому не считается замечанием.
    }

    // 2НФ: при составном ключе атрибут зависит от части ключа
    const keys = attrs.filter(a => a.isPK);
    if (keys.length >= 2) {
      const keyStems = keys.map(k => {
        const parent = k.isFK && k.refEntityId ? findById(k.refEntityId) : null;
        const toks = tokensOf(k.name).filter(t => !CODE_WORDS.includes(t));
        const stems = toks.map(stemOf).filter(x => x.length >= 4);
        if (parent) stems.push(stemOf(parent.name));
        return { k, stems, parent };
      });
      nonKey.forEach(a => {
        const an = normName(a.name);
        const hit = keyStems.find(ks => ks.stems.some(st2 => st2 && an.includes(st2)));
        if (hit) {
          hints.push({
            nf: '2НФ', entity: e.name,
            text: `«${e.name}».«${a.name}» может зависеть только от части составного ключа («${hit.k.name}»).`,
            advice: hit.parent
              ? `Перенесите атрибут в «${hit.parent.name}».`
              : 'Вынесите атрибут в сущность, ключом которой является эта часть ключа.'
          });
        }
      });
    }

    // 3НФ: атрибут описывает другую сущность
    nonKey.forEach(a => {
      const an = normName(a.name);
      const other = entStems.find(x => x.e.id !== e.id && x.stem && an.includes(x.stem));
      if (other && !e.shadow) {
        hints.push({
          nf: '3НФ', entity: e.name,
          text: `«${e.name}».«${a.name}» похож на свойство сущности «${other.e.name}» — возможна транзитивная зависимость.`,
          advice: `Храните его в «${other.e.name}», а в «${e.name}» оставьте только связь (внешний ключ).`
        });
      }
    });
    // 3НФ: «Код_X» и «Название_X» в одной сущности — X зависит от кода, а не от ключа
    nonKey.forEach(a => {
      const toks = tokensOf(a.name);
      if (toks.length < 2 || !CODE_WORDS.includes(toks[0])) return;
      const subj = stemOf(toks.slice(1).join(''));
      if (subj.length < 3 || GENERIC_WORDS.some(g => subj.startsWith(stemOf(g)))) return;
      const deps = nonKey.filter(b => b !== a && normName(b.name).replace(/[_\s]/g, '').includes(subj));
      if (deps.length) {
        hints.push({
          nf: '3НФ', entity: e.name,
          text: `В «${e.name}» ${deps.map(d => '«' + d.name + '»').join(', ')} зависит от «${a.name}», а не от ключа.`,
          advice: `Создайте отдельную сущность с ключом «${a.name}» и перенесите туда зависимые атрибуты.`
        });
      }
    });
  });

  // Убрать дубли (один атрибут мог сработать на несколько правил одного уровня)
  const seen = new Set();
  return hints.filter(h => {
    const k = h.nf + '|' + h.text;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function validate(state, { resolvedType, parentPk }) {
  const findEntity = id => state.entities.find(e => e.id === id);
  const errors = [];
  const warns = [];
  const names = new Set();
  const tables = new Set();
  state.entities.forEach(e => {
    if (!e.name || !e.name.trim()) errors.push(`Сущность без имени (id=${e.id})`);
    const ln = (e.name || '').toLowerCase();
    if (names.has(ln)) errors.push(`Дублирующееся имя сущности: «${e.name}»`);
    names.add(ln);
    const tn = tableNameOf(e).toLowerCase();
    if (e.tableName && tables.has(tn)) errors.push(`Название таблицы «${e.tableName}» уже занято другой сущностью`);
    tables.add(tn);
    if (!(e.attributes || []).some(a => a.isPK)) {
      errors.push(`Сущность «${e.name}» не имеет первичного ключа (PK)`);
    }
    (e.attributes || []).forEach(a => {
      if (resolvedType(a) === 'ENUM' && !enumList(parentPk(a) || a).length) warns.push(`«${e.name}».«${a.name}»: у ENUM не заданы значения`);
    });
    const attrNames = new Set();
    (e.attributes || []).forEach(a => {
      const an = (a.name || '').toLowerCase();
      if (attrNames.has(an)) errors.push(`В «${e.name}» дублируется атрибут «${a.name}»`);
      attrNames.add(an);
    });
  });
  state.relationships.forEach(r => {
    if (!findEntity(r.leftEntityId) || !findEntity(r.rightEntityId)) {
      errors.push(`Связь «${r.name}» ссылается на несуществующую сущность`);
    }
    if (!['1:n', 'n:1', 'm:n'].includes(r.type)) {
      errors.push(`Связь «${r.name}» имеет некорректный тип`);
    }
    if (participationOf(r) == null) {
      const kind = isMN(r) ? 'm:n' : '1:n';
      const side = (p) => p === 'mandatory' ? 'обязательное' : 'необязательное';
      const tail = isMN(r)
        ? 'Обязательная m:n делится на две обязательные 1:n, необязательная — на две необязательные. Одна половинка не может быть обязательной, если вторая необязательная.'
        : 'Обязательная 1:n обязательна на обоих концах, необязательная — необязательна на обоих концах.';
      errors.push(`Связь «${r.name || 'без имени'}» (${kind}): участие должно совпадать на обоих концах (слева ${side(r.leftParticipation)}, справа ${side(r.rightParticipation)}). ${tail}`);
    }
  });
  if (!state.entities.length) warns.push('Нет сущностей');
  state.entities.forEach(e => (e.attributes || []).forEach(a => {
    if (a.autoInc && (a.isFK || resolvedType(a) !== 'INTEGER')) warns.push(`«${e.name}».«${a.name}»: AUTO_INCREMENT допустим только для целого собственного ключа`);
  }));
  return { errors, warns, hints: normalizationHints(state) };
}

module.exports = { normalizationHints, validate };
