'use strict';
// Electron's universal packager still imports a default object. Expose both
// that CommonJS shape and the named methods using the same patched parser.
const plist = require('plist-modern');
exports.parse = plist.parse;
exports.build = plist.build;
