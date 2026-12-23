'use strict';

const model = require('./model.cjs');
const validation = require('./validation.cjs');

function createCore(env) {
  function syncModel() {
    model.syncModel(env.session.state, { viewMode: env.session.viewMode, junctionPoint: env.geometry.junctionPoint, slotOf: env.geometry.slotOf });
  }

  function validate() {
    return validation.validate(env.session.state, { resolvedType: env.geometry.resolvedType, parentPk: env.geometry.parentPk });
  }

  return { syncModel, validate };
}

module.exports = { createCore };
