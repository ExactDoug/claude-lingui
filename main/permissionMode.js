'use strict';
function cliPermissionMode(value) {
  if (value == null || value === 'ask' || value === 'default') return 'default';
  if (value === 'acceptEdits' || value === 'plan') return value;
  throw new Error('Unsupported or unsafe permission mode. Select Default, Accept edits, or Plan.');
}
module.exports = { cliPermissionMode };
