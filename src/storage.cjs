'use strict';

const PROJECT_KEY = 'er-designer-project';

function parseProject(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.entities) ||
      !data.entities.every(e => e && typeof e.name === 'string' &&
        (e.attributes === undefined || (Array.isArray(e.attributes) &&
          e.attributes.every(a => a && typeof a.name === 'string')))) ||
      (data.relationships !== undefined && (!Array.isArray(data.relationships) ||
        !data.relationships.every(r => r && typeof r === 'object')))) {
    throw new TypeError('Неверная структура проекта ER-Designer');
  }
  data.relationships ??= [];
  data.settings ??= { bcnf: true };
  return data;
}

function projectBlob(state) {
  return new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
}

// Access localStorage lazily: even reading the property can throw for local files.
function createProjectStore({ storage = () => localStorage, delay = 800 } = {}) {
  let timer;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function load() {
    const raw = storage().getItem(PROJECT_KEY);
    return raw === null ? null : parseProject(raw);
  }
  function schedule(snapshot, onSaved, onError) {
    cancel();
    timer = setTimeout(() => {
      timer = undefined;
      try {
        storage().setItem(PROJECT_KEY, JSON.stringify(snapshot()));
      } catch (error) {
        onError(error);
        return;
      }
      onSaved();
    }, delay);
  }
  return { load, schedule, cancel };
}

module.exports = { createProjectStore, parseProject, projectBlob };
