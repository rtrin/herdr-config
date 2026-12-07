import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shellResizeDelta } from './geometry.js';

test('moves a fresh 50:50 split to a 10% shell at different window sizes', () => {
  for (const height of [250, 400, 600]) {
    const column = 2 * (height + 30) + 8;
    const shell = column / 2 - shellResizeDelta(height);
    assert.ok(Math.abs(shell / column - 0.1) < 0.002);
  }
});

test('does not resize from an unavailable or zero-size measurement', () => {
  for (const height of [undefined, null, 0, -1, NaN, Infinity]) assert.equal(shellResizeDelta(height), null);
});
