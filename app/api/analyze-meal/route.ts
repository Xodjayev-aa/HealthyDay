import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const jsonError = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError('Request must contain valid JSON. You can still enter nutrition manually.', 400);
  }
  const mealName = typeof body.mealName === 'string' ? body.mealName.trim().slice(0, 300) : '';
  const image = typeof body.image === 'string' ? body.image : '';
  if (!mealName && !image) return jsonError('Add a meal name or photo to continue.', 400);
  if (image && (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 4_250_000)) {
    return jsonError('Use a valid JPG, PNG, WEBP or GIF image no larger than 3 MB. You can also enter nutrition manually.', 400);
  }
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return jsonError('AI estimates are not configured yet. Add a meal below, or enter a manual estimate.', 503);

  const promptText = `Estimate the nutrition in this meal${mealName ? `, described as: ${mealName}` : ''}. Return only a valid JSON object with this exact shape: {"foods":["food item"],"calories": number, "protein": number, "carbs": number, "fats": number}. Use plausible approximate whole-number values for the visible/mentioned serving. Do not include markdown or extra keys.`;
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
      : upstream.status === 404 ? 'The meal analysis model is temporarily unavailable. Please try again or enter nutrition manually.'
      : upstream.status === 405 ? 'The meal analysis service rejected this request. Please try again or enter nutrition manually.'
      : 'Meal analysis could not process that request. Try again or enter nutrition manually.';
    let providerMessage = '';
    try {
      const payload: unknown = await upstream.json();
      const error = payload && typeof payload === 'object' ? (payload as { error?: { message?: unknown } }).error : undefined;
      if (typeof error?.message === 'string') providerMessage = error.message.slice(0, 240);
    } catch { /* provider may return a non-JSON error body */ }
    console.error('Groq meal analysis failed:', { status: upstream.status, model, providerMessage });
    return jsonError(message, status);
  }
  try {
    const result: unknown = await upstream.json();
    const text = (result as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
    const parsed: unknown = JSON.parse(typeof text === 'string' ? text : '');
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid response shape');
    const data = parsed as Record<string, unknown>;
    const nutritionValue = (value: unknown) => {
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0 || number > 100_000) throw new Error('Invalid nutrition value');
      return Math.round(number);
    };
    if (!Array.isArray(data.foods) || !['calories', 'protein', 'carbs', 'fats'].every(key => key in data)) throw new Error('Missing nutrition fields');
    const foods = data.foods.filter((food): food is string => typeof food === 'string').map(food => food.trim().slice(0, 80)).filter(Boolean).slice(0, 10);
    return NextResponse.json({
      foods,
      calories: nutritionValue(data.calories), protein: nutritionValue(data.protein),
      carbs: nutritionValue(data.carbs), fats: nutritionValue(data.fats),
      disclaimer: 'Nutrition estimates are approximate and are not medical advice.',
    });
  } catch {
    return jsonError('We could not read a reliable estimate. Try again or enter nutrition manually.', 502);
  }
}
