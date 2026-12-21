const constants = require('./constants');
const physics = require('./physics');
const signals = require('./signals');
const corridor = require('./corridor');

module.exports = {
  ...constants,
  ...physics,
  ...signals,
  ...corridor,
};
