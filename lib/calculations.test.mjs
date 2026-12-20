import test from 'node:test';
import assert from 'node:assert/strict';
import { sleepSchedule, sumNutrition, escapeICSText } from './calculations.ts';

test('sleep schedule handles realistic mornings and midnight crossing', () => {
  assert.deepEqual(sleepSchedule('08:00', 45), { wake: 435, bedtime: 1425, caffeine: 945 });
  assert.deepEqual(sleepSchedule('06:30', 90), { wake: 300, bedtime: 1290, caffeine: 810 });
});

test('nutrition totals sum all meal entries', () => {
  assert.deepEqual(sumNutrition([{ calories: 420, protein: 24, carbs: 48, fats: 14 }, { calories: 610, protein: 26, carbs: 58, fats: 19 }]), { calories: 1030, protein: 50, carbs: 106, fats: 33 });
});

test('calendar text escapes RFC 5545 delimiters', () => {
  assert.equal(escapeICSText('Greek yogurt, berries; tea\\water\nnext'), 'Greek yogurt\\, berries\\; tea\\\\water\\nnext');
});
