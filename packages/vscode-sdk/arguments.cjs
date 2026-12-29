'use strict';

// The CLI and the installed command share one decoder. Only terminal and
// prompt input is converted from text. JSON and executeCommand keep their types.
function invalid(message) {
  throw Object.assign(new TypeError(message), {code: 'INVALID_COMMAND_ARGUMENTS'});
}

function decode(spec, raw, text = false) {
  let value = raw;
  if (text && typeof raw === 'string') {
    if (spec.type === 'int' && /^-?(0|[1-9]\d*)$/.test(raw)) value = Number(raw);
    if (spec.type === 'bool' && (raw === 'true' || raw === 'false')) value = raw === 'true';
  }
  switch (spec.type) {
    case 'string':
      if (typeof value !== 'string') invalid(spec.name + ' — нужна строка.');
      if (spec.choices && !spec.choices.includes(value))
        invalid(spec.name + ' — выбери одно из значений: ' + spec.choices.join(', '));
      break;
    case 'int':
      if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647)
        invalid(spec.name + ' — нужно целое число от −2147483648 до 2147483647.');
      if (value < spec.min || value > spec.max)
        invalid(spec.name + ' — нужно число от ' + (spec.min ?? -2147483648) + ' до ' + (spec.max ?? 2147483647) + '.');
      break;
    case 'bool':
      if (typeof value !== 'boolean') invalid(spec.name + ' — укажи true или false.');
      break;
    default: invalid('Неизвестный тип аргумента ' + spec.type);
  }
  return value;
}

function argumentsFor(command, raw, text = false) {
  if (!Array.isArray(raw)) invalid('args должен быть массивом.');
  if (raw.length > command.args.length) invalid(command.id + ' — слишком много аргументов.');
  return command.args.map((spec, i) => {
    if (i < raw.length) return decode(spec, raw[i], text);
    if (!Object.hasOwn(spec, 'default')) invalid(command.id + ' — нужен аргумент ' + spec.name + ' (' + spec.type + ').');
    return spec.default;
  });
}
module.exports = {decode, argumentsFor};
