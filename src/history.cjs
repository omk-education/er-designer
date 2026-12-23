'use strict';

// Service fields change on save or when opening a project, without a model edit.
const metadata = new Set(['sig', 'edits', 'lastEdit', 'log']);
function fingerprint(state) {
  return JSON.stringify(state, (key, value) => metadata.has(key) ? undefined : value);
}

function createHistory(limit = 80) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Invalid history limit');
  const snapshots = [];
  let cursor = -1;
  let lastKey;
  function move(delta) {
    const index = cursor + delta;
    if (index < 0 || index >= snapshots.length) return null;
    cursor = index;
    const state = JSON.parse(snapshots[cursor]);
    lastKey = fingerprint(state);
    return state;
  }
  return {
    push(state, onEdit) {
      const key = fingerprint(state);
      if (key === lastKey) return false;
      if (cursor >= 0) onEdit?.();
      const snapshot = JSON.stringify(state);
      snapshots.length = cursor + 1;
      snapshots.push(snapshot);
      if (snapshots.length > limit) snapshots.shift();
      cursor = snapshots.length - 1;
      lastKey = key;
      return true;
    },
    reset() { snapshots.length = 0; cursor = -1; lastKey = undefined; },
    get canUndo() { return cursor > 0; },
    get canRedo() { return cursor + 1 < snapshots.length; },
    undo: () => move(-1),
    redo: () => move(1)
  };
}

module.exports = { createHistory };
