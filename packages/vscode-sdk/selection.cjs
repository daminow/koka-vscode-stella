'use strict';

const limit = 1024 * 1024;
function checkSize(size) {
  if (size > limit) throw new RangeError('Выделение или результат превышает 1 048 576 единиц UTF-16.');
}

// Preserve all separators, including the final newline. Never invent a last row.
function mapLines(run,text,args) {
  const parts=text.split(/(\r\n|\n|\r)/);
  let size=text.length;
  for (let i=0;i<parts.length;i+=2) {
    if (!parts[i]) continue;
    const result=run(parts[i],...args);
    if (typeof result!=='string' || /[\r\n]/.test(result))
      throw new Error('В режиме lines верни одну строку без перевода строки.');
    size+=result.length-parts[i].length;
    checkSize(size);
    parts[i]=result;
  }
  return parts.join('');
}

function transform(run, text, args, lines=false) {
  checkSize(text.length);
  if (!text.isWellFormed()) throw new TypeError('Выдели символ целиком.');
  const result = lines ? mapLines(run,text,args) : run(text, ...args);
  if (typeof result !== 'string' || !result.isWellFormed())
    throw new TypeError('Команда должна вернуть корректную строку.');
  checkSize(result.length);
  return result;
}

module.exports = {checkSize, transform, mapLines};
