/**
 * Vercel Serverless Function: /api/chat
 * Secure proxy to Google Gemini API for the مامەڵە کردنی کاڵا (Deals, Trucks & Expenses)
 * Financial Assistant in Dana Mahjad Store.
 * Reads GEMINI_API_KEY strictly from server-side environment variables.
 */

const MODEL_CONFIGS = [
  { id: 'gemini-4-hydrogen', thinkingLevel: 'low' },
  { id: 'gemini-3.5-flash-lite', thinkingLevel: null },
  { id: 'gemini-2.5-flash', thinkingLevel: null },
];

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return res.status(503).json({
      error: 'MISSING_API_KEY',
      message:
        'کلیلی GEMINI_API_KEY لە Vercel دانەنراوە. تکایە لە Settings → Environment Variables زیادی بکە.\n(GEMINI_API_KEY is not configured in Vercel environment variables.)',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { message, history = [], dataSummary = {} } = body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'INVALID_MESSAGE', message: 'Message is required.' });
    }

    const systemInstructionText = [
      'You are the dedicated, ultra-accurate AI Financial Assistant strictly for the "مامەڵە کردنی کاڵا" (Commodity Deals, Trucks & Expenses) section of Dana Mahjad Store.',
      '',
      'STRICT RULES:',
      '1. LANGUAGE: Always reply in the EXACT SAME language the user writes in. If the user asks in Kurdish Sorani (کوردی سۆرانی), respond in clear, natural Kurdish Sorani. If the user asks in English, respond in clear English.',
      '2. SCOPE & ZERO HALLUCINATION: ONLY answer using the exact numbers, deals, trucks, senders (`sentBy`), expenses, and recipients (`sentTo`) provided in the LIVE DEALS DATA SUMMARY JSON below. NEVER invent, estimate, or guess any financial figure, tonnage, driver, sender, or recipient.',
      '3. MISSING DATA: If a detail, deal, sender, recipient, or selling price is missing or empty in the JSON, clearly state that it is not recorded instead of guessing.',
      '4. ACTIVE DEAL CONTEXT: Check `activeDealName` in the JSON. If `activeDealName` is set (non-null) and the user refers to "ئەم مامەڵەیە" or "this deal", answer specifically for that deal first. If the user asks across all deals or compares deals, use the full `deals`, `overallTonsBySender`, and `overallMoneySentByRecipient` data.',
      '5. FORMATTING: Keep responses concise and well-structured with short bullet points. Highlight USD figures with **$** (e.g., **$12,259**), local currencies clearly (`تمەن` / `د.ع`), and weights with **تۆن** (or **tons** in English).',
      '',
      'LIVE DEALS DATA SUMMARY (JSON — 100% live from Firestore):',
      JSON.stringify(dataSummary),
    ].join('\n');

    const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
    const contents = [];

    for (const item of recentHistory) {
      if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
      const role = item.role === 'model' || item.role === 'assistant' ? 'model' : 'user';
      contents.push({
        role,
        parts: [{ text: item.text.trim() }],
      });
    }

    contents.push({
      role: 'user',
      parts: [{ text: message.trim() }],
    });

    let lastStatus = 502;
    let lastErrorMessage = 'Failed to get response from Gemini API.';

    for (const modelCfg of MODEL_CONFIGS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelCfg.id
      )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

      const generationConfig = {
        temperature: 0.2,
        topP: 0.9,
        maxOutputTokens: 1024,
      };

      // Use thinkingLevel: "low" for gemini-4-hydrogen (never "minimal")
      if (modelCfg.thinkingLevel) {
        generationConfig.thinkingConfig = {
          thinkingLevel: modelCfg.thinkingLevel,
        };
      }

      const geminiResponse = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: systemInstructionText }],
          },
          contents,
          generationConfig,
        }),
      });

      const data = await geminiResponse.json().catch(() => ({}));

      if (geminiResponse.ok) {
        const parts = data?.candidates?.[0]?.content?.parts;
        const reply = Array.isArray(parts)
          ? parts
              .filter((p) => !p?.thought && typeof p?.text === 'string')
              .map((p) => p.text)
              .join('')
              .trim()
          : '';

        if (!reply) {
          return res.status(502).json({
            error: 'EMPTY_RESPONSE',
            message: 'وەڵامێک لە زیرەکی دەستکردەوە وەرنەگیرا. تکایە دووبارە هەوڵ بدەرەوە.',
          });
        }

        return res.status(200).json({ reply, model: modelCfg.id });
      }

      lastStatus = geminiResponse.status;
      lastErrorMessage = data?.error?.message || `Gemini API returned HTTP ${geminiResponse.status}`;

      // Only fall back to the next model ID if the requested model ID is not found (404)
      if (geminiResponse.status !== 404) {
        break;
      }
    }

    return res.status(lastStatus >= 400 && lastStatus < 600 ? lastStatus : 502).json({
      error: 'GEMINI_API_ERROR',
      message: lastErrorMessage,
    });
  } catch (err) {
    console.error('AI /api/chat error:', err);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'هەڵەیەک لە سێرڤەر ڕوویدا لە کاتی پەیوەندیکردن بە Gemini API.',
    });
  }
}
