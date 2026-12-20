import { NextRequest, NextResponse } from 'next/server';
import { isSupportedMealImage } from '@/lib/meal-input';

export const runtime = 'nodejs';

const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });
const MAX_REQUEST_BYTES = 6_000_000;
const MAX_MEAL_NAME_LENGTH = 300;

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) return jsonError('Request is too large.', 413);

  let body: unknown;
  try {
    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_REQUEST_BYTES) return jsonError('Request is too large.', 413);
    body = JSON.parse(rawBody);
  } catch {
    return jsonError('Request must contain valid JSON. You can still enter nutrition manually.', 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('Invalid request format.', 400);
  const input = body as Record<string, unknown>;
  const mealName = typeof input.mealName === 'string' ? input.mealName.trim().slice(0, MAX_MEAL_NAME_LENGTH) : '';
  const image = typeof input.image === 'string' ? input.image : '';
  if (!mealName && !image) return jsonError('Add a meal name or photo to continue.', 400);
  if (image && !isSupportedMealImage(image)) {
    return jsonError('Please upload a valid JPG, PNG or WEBP image no larger than 4 MB. You can also enter nutrition manually.', 400);
  }
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return jsonError('AI estimates are not configured yet. Add a meal below, or enter a manual estimate.', 503);

  const promptText = `You estimate meal nutrition from the user's description${image ? ' and photo' : ''}. ${mealName ? `Description: ${mealName}.` : ''} Identify only reasonably supported foods; do not invent ingredients. Estimate a typical realistic serving and total calories, protein, carbohydrates, and fats as whole numbers. A photo cannot establish exact weights, so do not claim precision. Return only JSON with this shape: {"foods":["food item"],"calories": number, "protein": number, "carbs": number, "fats": number}. No markdown or extra keys.`;
  const model = image ? 'qwen/qwen3.8-27b' : 'openai/gpt-oss-120b';
  const messages = image
    ? [{ role: 'user', content: [{ type: 'text', text: promptText }, { type: 'image_url', image_url: { url: image } }] }]
    : [{ role: 'user', content: promptText }];

  let upstream: Response;
  try {
    upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_completion_tokens: 400, response_format: { type: 'json_object' } }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return jsonError(timeout ? 'Meal analysis timed out. Try again or enter nutrition manually.' : 'Meal analysis is temporarily unavailable. Please enter nutrition manually.', 503);
  }
  if (!upstream.ok) {
    const status = upstream.status === 429 ? 429 : upstream.status === 401 || upstream.status === 403 ? 503 : upstream.status >= 500 ? 503 : 502;
    const message = upstream.status === 429 ? 'Meal analysis is busy right now. Please wait a moment or enter nutrition manually.'
      : upstream.status === 401 || upstream.status === 403 ? 'Meal analysis is not configured correctly. Please enter nutrition manually.'
      : 'Meal analysis could not process that request. Try again or enter nutrition manually.';
    console.error('Groq meal analysis failed:', upstream.status);
    return jsonError(message, status);
  }
  try {
    const result: unknown = await upstream.json();
    const text = (result as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
    const parsed: unknown = JSON.parse(typeof text === 'string' ? text : '');
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid response shape');
    const data = parsed as Record<string, unknown>;
    const nutritionValue = (value: unknown) => {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100_000) throw new Error('Invalid nutrition value');
      const number = value;
      return Math.round(number);
    };
    if (!Array.isArray(data.foods) || !data.foods.some(food => typeof food === 'string' && food.trim()) || !['calories', 'protein', 'carbs', 'fats'].every(key => key in data)) throw new Error('Missing nutrition fields');
    return NextResponse.json({
      foods: data.foods.filter((food): food is string => typeof food === 'string' && food.trim().length > 0).map(food => food.trim().slice(0, 80)).slice(0, 10),
      calories: nutritionValue(data.calories), protein: nutritionValue(data.protein),
      carbs: nutritionValue(data.carbs), fats: nutritionValue(data.fats),
      disclaimer: 'Nutrition estimates are approximate and are not medical advice.',
    });
  } catch {
    return jsonError('We could not read a reliable estimate. Try again or enter nutrition manually.', 502);
  }
}
