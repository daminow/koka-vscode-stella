'use strict';

function signatureFromHovers(hovers) {
  for (const hover of hovers ?? []) {
    for (const content of hover.contents ?? []) {
      const markdown = typeof content === 'string' ? content : content.value;
      if (typeof markdown !== 'string' || markdown.length > 32_768) continue;
      const match = /(?:^|\n)```koka\r?\n([\s\S]{1,2048}?)\r?\n```(?:\r?\n|$)/.exec(markdown);
      if (match) return match[1].trim();
    }
  }
  return undefined;
}

function outerReturn(signature) {
  const declaration = /^fun\s+\S+\s*:\s*/.exec(signature);
  if (!declaration) return undefined;
  const stack = [];
  const brackets = {'(' : ')', '[' : ']', '{' : '}', '<' : '>'};
  for (let index = declaration[0].length; index < signature.length; index++) {
    const next = signature[index];
    if (signature.startsWith('->', index)) {
      if (stack.length === 0) return signature.slice(index + 2).trim();
      index++;
    } else if (Object.hasOwn(brackets, next)) {
      stack.push(brackets[next]);
    } else if (')]}>'.includes(next)) {
      if (stack.pop() !== next) return undefined;
    }
  }
  return undefined;
}

function explainSignature(signature, note) {
  const returned = outerReturn(signature);
  const summary = {signature};
  if (!returned) return summary;
  if (returned.startsWith('<')) {
    // Preserve effect rows and polymorphic tails exactly as printed by Koka.
    summary.resultAndEffects = returned;
    return summary;
  }
  const single = /^([A-Za-z_][A-Za-z0-9_/-]*)[ \t]+(?!->)(\S[\s\S]*)$/.exec(returned);
  if (single) {
    const [, effect, result] = single;
    summary.result = result;
    summary.effect = effect;
    const label = effect.split('/').at(-1);
    const explanation = note(label);
    if (explanation) summary.explanation = explanation;
  } else {
    summary.result = returned;
  }
  return summary;
}

module.exports = {signatureFromHovers, explainSignature};
