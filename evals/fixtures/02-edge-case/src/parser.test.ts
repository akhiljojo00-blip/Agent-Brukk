import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePositiveInt } from './parser.ts';

test('parsePositiveInt handles valid and invalid inputs', () => {
  assert.equal(parsePositiveInt('42'), 42);
  assert.equal(parsePositiveInt(''), null);
  assert.equal(parsePositiveInt('   '), null);
  assert.equal(parsePositiveInt('0'), null);
  assert.equal(parsePositiveInt('-5'), null);
  assert.equal(parsePositiveInt('3.14'), null);
  assert.equal(parsePositiveInt('abc'), null);
});
