import assert from 'node:assert/strict';
import test from 'node:test';
import { priceStandard, priceVip } from './pricing.ts';

test('pricing functions apply clamped discounts', () => {
  assert.equal(priceStandard(100, 15), 85);
  assert.equal(priceVip(100, 15), 75);
  assert.equal(priceVip(100, 95), 0);
});
