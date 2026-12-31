import sharp from 'sharp';
import { z } from 'zod';

const aiResponseSchema = z.object({
  title: z.string().min(1).max(100),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).min(1).max(10),
});

const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

export interface AiSuggestions {
  suggestedTitle: string;
  suggestedTags: string[];
}

export async function generateAiTags(rawBuffer: Buffer): Promise<AiSuggestions> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { suggestedTitle: '', suggestedTags: [] };
  }

  try {
    // Extract frame 0 (default in sharp when animated is false) as a lightweight JPEG
    const keyframe = await sharp(rawBuffer)
      .resize({ width: 512, withoutEnlargement: true })
      .jpeg({ quality: 75 })
      .toBuffer();

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: 'Analyze this meme/reaction image or GIF frame. Return a short catchy title (2-5 words) and 5-8 lowercase single-word or short reaction/emotion tags people would type to search for this reaction (e.g., "angry", "shocked", "laughing", "cat", "bruh").',
                },
                {
                  inline_data: {
                    mime_type: 'image/jpeg',
                    data: keyframe.toString('base64'),
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                title: { type: 'STRING' },
                tags: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['title', 'tags'],
            },
          },
        }),
      }
    );

    if (!res.ok) {
      console.error('[AI Tagger] HTTP error:', res.status, await res.text());
      return { suggestedTitle: '', suggestedTags: [] };
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      console.error('[AI Tagger] Empty candidate:', JSON.stringify(json));
      return { suggestedTitle: '', suggestedTags: [] };
    }

    const parsed = aiResponseSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) {
      console.error('[AI Tagger] Zod validation failed:', rawText, parsed.error.flatten());
      return { suggestedTitle: '', suggestedTags: [] };
    }

    return {
      suggestedTitle: parsed.data.title,
      suggestedTags: [...new Set(parsed.data.tags)],
    };
  } catch (err) {
    console.error('[AI Tagger] Exception:', err);
    return { suggestedTitle: '', suggestedTags: [] };
  }
}