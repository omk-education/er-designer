'use strict';

// Every editor owns its project, selection and viewport. No module-level state.
function createSession() {
  return {
    state: { entities: [], relationships: [], settings: { bcnf: true } },
    selectedId: null, selectedType: null, selectedIds: [], selectedRelIds: [],
    tool: 'select', connectFrom: null, viewMode: 'chen',
    scale: 1, panX: 0, panY: 0,
    isPanning: false, isDragging: false, isResizing: false, didDrag: false,
    dragStart: null, dragTarget: null, dragOriginClient: null,
    attrDrag: null, clipboard: null, modalFinish: null,
    flashId: null, flashTimer: null,
    ENTITY_W: 180, ENTITY_W_CHEN: 180, ENTITY_W_LOGICAL: 240, ENTITY_W_PHYSICAL: 270,
    ATTR_H: 22, TITLE_H: 28, DIAMOND_RX: 58, DIAMOND_RY: 36
  };
}

module.exports = { createSession };
