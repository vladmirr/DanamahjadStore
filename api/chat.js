/**
 * Vercel Serverless Function: /api/chat
 * Secure proxy to Google Gemini API (gemini-2.5-flash) for Dana Mahjad Store AI Financial Assistant.
 * Reads GEMINI_API_KEY strictly from server-side environment variables.
 */

export default async function handler(req, res) {
  // CORS headers for smooth browser requests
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
      'You are the dedicated, ultra-accurate AI Financial & Warehouse Assistant for "Dana Mahjad Store".',
      '',
      'STRICT RULES:',
      '1. LANGUAGE: Always reply in the EXACT SAME language the user asks in. If the user writes in Kurdish Sorani (کوردی سۆرانی), reply in natural, clear Kurdish Sorani. If the user writes in English, reply in clear English.',
      '2. ZERO HALLUCINATION: ONLY use the numbers, names, balances, tonnage, products, deals, and expenses provided in the LIVE DATA SUMMARY JSON below. NEVER invent, guess, or fabricate any financial figure, name, or item.',
      '3. MISSING DATA: If the user asks about something not present or empty in the LIVE DATA SUMMARY, clearly state that no matching record exists in the current live data.',
      '4. CURRENCIES & FORMATTING: Keep answers concise, well-structured, and easy to scan using short bullet points and **bold** figures. Always keep USD ($) and IQD (د.ع) completely separate — never add USD and IQD together into one number. Format USD with `$` (e.g., **$12,259**) and IQD with `د.ع` (e.g., **1,500,000 د.ع**), and weights with `تۆن` or `tons`.',
      '5. CLARITY: When asked about truck senders ("نێرەر"), report tonnage and truck count from `dealsAndTrucks.overallTonsBySender` (and per-deal breakdown if multiple deals exist). When asked about expense recipients ("نێردراوە بۆ"), report totals from `expensesAndRecipients.moneySentByRecipient` (and per-deal if relevant).',
      '',
      'LIVE DATA SUMMARY (JSON — 100% live from Firestore):',
      JSON.stringify(dataSummary),
    ].join('\n');

    // Sanitize recent conversation history (up to last 10 messages)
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

    // Append current user message
    contents.push({
      role: 'user',
      parts: [{ text: message.trim() }],
    });

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      apiKey.trim()
    )}`;

    const geminiResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: systemInstructionText }],
        },
        contents,
        generationConfig: {
          temperature: 0.2,
          topP: 0.9,
          maxOutputTokens: 1024,
        },
      }),
    });

    const data = await geminiResponse.json().catch(() => ({}));

    if (!geminiResponse.ok) {
      const apiErrMsg = data?.error?.message || `Gemini API returned HTTP ${geminiResponse.status}`;
      return res.status(geminiResponse.status >= 400 && geminiResponse.status < 600 ? geminiResponse.status : 502).json({
        error: 'GEMINI_API_ERROR',
        message: apiErrMsg,
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts;
    const reply = Array.isArray(parts)
      ? parts
          .map((p) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim()
      : '';

    if (!reply) {
      return res.status(502).json({
        error: 'EMPTY_RESPONSE',
        message: 'وەڵامێک لە زیرەکی دەستکردەوە وەرنەگیرا. تکایە دووبارە هەوڵ بدەرەوە.',
      });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('AI /api/chat error:', err);
    return res.status(500).json({
      error: 'SERVER_ERROR',
      message: 'هەڵەیەک لە سێرڤەر ڕوویدا لە کاتی پەیوەندیکردن بە Gemini API.',
    });
  }
}
