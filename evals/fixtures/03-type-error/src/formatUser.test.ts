import assert from 'node:assert/strict';
import test from 'node:test';
import { formatUser } from './formatUser.ts';

test('formatUser formats name and email', () => {
  assert.equal(formatUser({ name: 'Ada', email: 'ada@example.com' }), 'Ada <ada@example.com>');
});
