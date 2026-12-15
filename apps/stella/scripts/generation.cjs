const fs = require('node:fs');
const path = require('node:path');
module.exports = function currentGeneration() {
  const temp = path.resolve(__dirname, '../.tmp');
  if (process.platform !== 'win32') return fs.realpathSync(path.join(temp, 'current-generation'));
  const name = fs.readFileSync(path.join(temp, 'current-generation.txt'), 'utf8').trim();
  if (!/^generation-[A-Za-z0-9]+$/.test(name)) throw Error('Invalid build generation');
  return path.join(temp, name);
};
