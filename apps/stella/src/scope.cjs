'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

function workspaceScope(directory) {
  const root = fs.realpathSync.native(directory);
  if (!fs.statSync(root).isDirectory()) throw new Error('Select a local workspace folder');
  function contains(uri, directories = false) {
    try {
      const url = new URL(uri.toString());
      if (url.protocol !== 'file:' || url.host || url.search || url.hash) return false;
      const file = fileURLToPath(url);
      const real = fs.realpathSync.native(file);
      const relative = path.relative(root, real);
      if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false;
      if (relative.split(path.sep).some(part => part.startsWith('.') || part === 'node_modules')) return false;
      const stat = fs.statSync(real);
      return directories && stat.isDirectory() || stat.isFile() && path.extname(real) === '.stella' && path.extname(file) === '.stella';
    } catch { return false; }
  }
  return {root, contains};
}
module.exports = {workspaceScope};
