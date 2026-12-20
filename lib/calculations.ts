export type NutritionTotals = { calories: number; protein: number; carbs: number; fats: number };

export function sleepSchedule(firstEvent: string, prepMinutes: number, sleepMinutes = 450) {
  const [hours, minutes] = firstEvent.split(':').map(Number);
  const wake = hours * 60 + minutes - prepMinutes;
  const bedtime = ((wake - sleepMinutes) % 1440 + 1440) % 1440;
  const caffeine = ((wake - 930) % 1440 + 1440) % 1440;
  return { wake, bedtime, caffeine };
}

export function sumNutrition<T extends NutritionTotals>(meals: T[]): NutritionTotals {
  return meals.reduce((totals, meal) => ({
    calories: totals.calories + meal.calories,
    protein: totals.protein + meal.protein,
    carbs: totals.carbs + meal.carbs,
    fats: totals.fats + meal.fats,
  }), { calories: 0, protein: 0, carbs: 0, fats: 0 });
}

export function escapeICSText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}
