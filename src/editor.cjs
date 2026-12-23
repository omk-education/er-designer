'use strict';

function createEditor() {
  // Factories register their methods first. Event handlers run after composition.
  const env = { session: require('./session.cjs').createSession() };
  env.core = require('./core.cjs').createCore(env);
  env.svg = require('./svg.cjs').createSvg(env);
  env.dialogs = require('./dialogs.cjs').createDialogs(env);
  env.projects = require('./projects.cjs').createProjects(env);
  env.viewport = require('./viewport.cjs').createViewport(env);
  env.geometry = require('./geometry.cjs').createGeometry(env);
  env.properties = require('./properties.cjs').createProperties(env);
  env.attributes = require('./attributes.cjs').createAttributes(env);
  env.commands = require('./commands.cjs').createCommands(env);
  env.relationships = require('./relationships.cjs').createRelationships(env);
  env.help = require('./help.cjs').createHelp(env);
  env.tables = require('./tables.cjs').createTables(env);
  env.pointer = require('./pointer.cjs').createPointer(env);
  env.graphics = require('./graphics.cjs').createGraphics(env);
  env.events = require('./events.cjs').createEvents(env);
  env.layout = require('./layout.cjs').createLayout(env);
  env.navigation = require('./navigation.cjs').createNavigation(env);
  env.clipboard = require('./clipboard.cjs').createClipboard(env);
  env.author = require('./author.cjs').createAuthor(env);
  env.teacher = require('./teacher.cjs').createTeacher(env);

  // Вне браузера операции с проектами не требуют холста и хранилища.
  if (typeof document === 'undefined') {
    return {
      teacherReportText: env.teacher.teacherReportText, typeSpec: env.geometry.typeSpec, structureTables: env.tables.structureTables, validate: env.core.validate,
      sync(data) { env.session.state = data; env.core.syncModel(); return env.session.state; },
      duplicate(data) {
        env.session.state = data;
        env.session.selectedIds = data.entities.filter(e => !e.shadow).map(e => e.id);
        env.clipboard.duplicateSelection();
        return env.session.state;
      }
    };
  }

  // Public API
  return {
    newProject: env.projects.newProject,
    openProject: env.projects.openProject,
    saveProject: env.projects.saveProject,
    handleFile: env.projects.handleFile,
    exportPNG: env.graphics.exportPNG,
    exportSVG: env.graphics.exportSVG,
    exportPairPNG: env.graphics.exportPairPNG,
    exportPairSVG: env.graphics.exportPairSVG,
    undo: env.projects.undo,
    redo: env.projects.redo,
    setTool: env.viewport.setTool,
    setViewMode: env.geometry.setViewMode,
    zoomIn: env.viewport.zoomIn,
    zoomOut: env.viewport.zoomOut,
    zoomReset: env.viewport.zoomReset,
    zoomFit: env.viewport.zoomFit,
    generateSchema: env.help.generateSchema,
    updateEntityName: env.commands.updateEntityName,
    updateEntityWidth: env.commands.updateEntityWidth,
    addAttr: env.commands.addAttr,
    updateAttrName: env.commands.updateAttrName,
    updateAttrType: env.commands.updateAttrType,
    updateAttrLength: env.commands.updateAttrLength,
    updateAttrEnum: env.commands.updateAttrEnum,
    updateAttrNull: env.commands.updateAttrNull,
    moveAttr: env.commands.moveAttr,
    togglePK: env.commands.togglePK,
    deleteAttr: env.commands.deleteAttr,
    updateRelName: env.commands.updateRelName,
    updateRelType: env.commands.updateRelType,
    updateRelCard: env.commands.updateRelCard,
    updateRelPart: env.commands.updateRelPart,
    updateRelEntity: env.commands.updateRelEntity,
    deleteSelected: env.commands.deleteSelected,
    alignEntities: env.layout.alignEntities,
    distributeEntities: env.layout.distributeEntities,
    showExport: env.tables.showExport,
    showHelp: env.help.showHelp,
    showValidation: env.help.showValidation,
    editRelationship: env.relationships.editRelationship,
    openProperties: env.properties.openProperties,
    openEntityModal: env.attributes.openEntityModal,
    toggleTheme: env.navigation.toggleTheme,
    toggleSnap: env.navigation.toggleSnap,
    toggleMinimap: env.navigation.toggleMinimap,
    autoLayout: env.layout.autoLayout,
    openSearch: env.navigation.openSearch,
    openAuthorModal: env.author.openAuthorModal,
    openTeacherModal: env.teacher.openTeacherModal,
    copySelection: env.clipboard.copySelection,
    pasteClipboard: env.clipboard.pasteClipboard,
    duplicateSelection: env.clipboard.duplicateSelection,
    init: env.events.init
  };
}

module.exports = { createEditor };
