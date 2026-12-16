import assert from 'node:assert/strict';
import test from 'node:test';
import { sumRange } from './math.ts';

test('sumRange includes both start and end', () => {
  assert.equal(sumRange(1, 5), 15);
  assert.equal(sumRange(3, 3), 3);
  assert.equal(sumRange(5, 2), 0);
});
