'use strict';

const assert = require('node:assert/strict');
const {signatureFromHovers, explainSignature} = require('../signature.cjs');
const note = name => name === 'console' ? 'Console effect' : '';
const capture = value => signatureFromHovers([{contents:[{value}]}]);
assert.equal(capture('text\n```koka\nfun say : (message : string) -> console/console ()\n```\nOther text'),
  'fun say : (message : string) -> console/console ()');
assert.equal(capture('unstructured documentation'), undefined);
assert.deepEqual(explainSignature('fun say : (message : string) -> console/console ()', note),
  {signature:'fun say : (message : string) -> console/console ()', result:'()', effect:'console/console', explanation:'Console effect'});
assert.equal(explainSignature('fun double : (n : int) -> int', note).result, 'int');
assert.equal(explainSignature('fun apply : (f : () -> int) -> int', note).result, 'int');
assert.equal(explainSignature('fun ask : () -> effects/ask int', note).effect, 'effects/ask');
assert.equal(explainSignature('fun run : (f : () -> <exn,console> int) -> <exn,console> int', note).resultAndEffects, '<exn,console> int');
assert.equal(explainSignature('val a : int', note).result, undefined);
assert.equal(explainSignature('fun f : () -> int -> int', note).effect, undefined);
console.log('Koka hover signature checks passed.');
