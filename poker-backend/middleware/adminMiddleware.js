const { requireSession } = require('./session');

module.exports = requireSession({ adminOnly: true });
