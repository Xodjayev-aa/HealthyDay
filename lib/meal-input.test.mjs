import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupportedMealImage } from './meal-input.ts';

const dataUrl = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;

test('meal image validation checks allowed MIME and matching signatures', () => {
  assert.equal(isSupportedMealImage(dataUrl('image/png', [137, 80, 78, 71, 13, 10, 26, 10])), true);
  assert.equal(isSupportedMealImage(dataUrl('image/jpeg', [255, 216, 255, 0])), true);
  assert.equal(isSupportedMealImage(dataUrl('image/webp', [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')])), true);
  assert.equal(isSupportedMealImage(dataUrl('image/png', [255, 216, 255, 0])), false);
  assert.equal(isSupportedMealImage(dataUrl('image/gif', [71, 73, 70, 56])), false);
  assert.equal(isSupportedMealImage('data:image/png;base64,not base64!'), false);
});
