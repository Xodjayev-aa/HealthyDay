import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'AI estimates are not configured yet. Add a meal below, or enter a manual estimate.' }, { status: 503 });
  }

  try {
    const body = await request.json();
    const mealName = typeof body.mealName === 'string' ? body.mealName.trim().slice(0, 300) : '';
    const image = typeof body.image === 'string' ? body.image : '';
    if (!mealName && !image) return NextResponse.json({ error: 'Add a meal name or photo to continue.' }, { status: 400 });
    if (image && (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(image) || image.length > 9_000_000)) {
      return NextResponse.json({ error: 'Use a JPG, PNG, WEBP or GIF image smaller than 6 MB.' }, { status: 400 });
    }

    const promptText = `Estimate the nutrition in this meal${mealName ? `, described as: ${mealName}` : ''}. Return only a valid JSON object with this exact shape: {"foods":["food item"],"calories": number, "protein": number, "carbs": number, "fats": number}. Use plausible approximate whole-number values for the visible/mentioned serving. Do not include markdown or extra keys.`;

    const model = image
      ? 'meta-llama/llama-4-maverick-17b-128e-instruct'
      : 'llama-3.3-70b-versatile';

    const messages = image
      ? [{
          role: 'user',
          content: [
            { type: 'text', text: promptText },
            { type: 'image_url', image_url: { url: image } },
          ],
        }]
      : [{ role: 'user', content: promptText }];

    const groq = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 400,
        response_format: { type: 'json_object' },
      }),
    });

    if (!groq.ok) {
      const details = await groq.text();
      console.error('Groq meal analysis failed:', groq.status, details.slice(0, 500));
      let reason = 'Meal analysis failed. Try again or use manual entry.';
      try {
        const errJson = JSON.parse(details);
        if (errJson?.error?.message) reason = errJson.error.message;
      } catch { /* ignore */ }
      return NextResponse.json({ error: reason }, { status: 502 });
    }

    const result = await groq.json();
    const text = result.choices?.[0]?.message?.content;
    const parsed = JSON.parse(typeof text === 'string' ? text : '');
    const numeric = (value: unknown) => Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;

    return NextResponse.json({
      foods: Array.isArray(parsed.foods) ? parsed.foods.map((food: unknown) => String(food).slice(0, 80)).slice(0, 10) : [],
      calories: numeric(parsed.calories),
      protein: numeric(parsed.protein),
      carbs: numeric(parsed.carbs),
      fats: numeric(parsed.fats),
    });
  } catch (error) {
    console.error('Meal analysis request error:', error);
    return NextResponse.json({ error: 'We couldn’t read that meal. Please try again or enter it manually.' }, { status: 500 });
  }
}
