/**
 * Vercel Serverless Function: /api/chat
 * Secure proxy to Google Gemini API (@google/genai) for the مامەڵە کردنی کاڵا
 * (Deals, Trucks & Expenses) Financial Assistant — supports both text and spoken audio input.
 * Reads GEMINI_API_KEY strictly from server-side environment variables.
 */

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const MODEL_CONFIGS = [
  { id: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
  { id: 'gemini-3.5-flash-lite', thinkingLevel: null },
  { id: 'gemini-2.5-flash', thinkingLevel: null },
];

function extractResponseText(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    const joined = parts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    if (joined) return joined;
  }
  return typeof response?.text === 'string' ? response.text.trim() : '';
}

function getHttpStatus(err) {
  return (
    err?.status ||
    err?.statusCode ||
    err?.error?.code ||
    (typeof err?.message === 'string' && err.message.includes('404') ? 404 : 502)
  );
}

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
    const {
      message = '',
      audioBase64 = '',
      audioMimeType = '',
      history = [],
      dataSummary = {},
      voiceMode = false,
    } = body;

    const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 0;
    const hasText = typeof message === 'string' && message.trim().length > 0;

    if (!hasAudio && !hasText) {
      return res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'تکایە پرسیارێک بنووسە یان بە دەنگ تۆمار بکە.',
      });
    }

    const spokenFormattingRule =
      voiceMode || hasAudio
        ? '5. SPOKEN VOICE STYLE: The user is in voice conversation mode. Keep your reply concise, clear, and natural for speaking aloud (2 to 5 short sentences or clean short lines). Avoid markdown tables, asterisks, emojis, or heavy symbols. Pronounce numbers clearly with `$` or `دۆلار` and `تۆن` (or `tons`).'
        : '5. FORMATTING: Keep responses concise and well-structured with short bullet points. Highlight USD figures with **$** (e.g., **$12,259**), local currencies clearly (`تمەن` / `د.ع`), and weights with **تۆن** (or **tons** in English).';

    const systemInstructionText = [
      'You are the dedicated, ultra-accurate AI Financial Assistant strictly for the "مامەڵە کردنی کاڵا" (Commodity Deals, Trucks & Expenses) section of Dana Mahjad Store.',
      '',
      'STRICT RULES:',
      '1. LANGUAGE: Always reply in the EXACT SAME language the user uses. If the user speaks or writes in Kurdish Sorani (کوردی سۆرانی), respond in clear, natural Kurdish Sorani. If the user speaks or writes in English, respond in clear English.',
      '2. SCOPE & ZERO HALLUCINATION: ONLY answer using the exact numbers, deals, trucks, senders (`sentBy`), expenses, and recipients (`sentTo`) provided in the LIVE DEALS DATA SUMMARY JSON below. NEVER invent, estimate, or guess any financial figure, tonnage, driver, sender, or recipient.',
      '3. MISSING DATA: If a detail, deal, sender, recipient, or selling price is missing or empty in the JSON, clearly state that it is not recorded instead of guessing.',
      '4. ACTIVE DEAL CONTEXT: Check `activeDealName` in the JSON. If `activeDealName` is set (non-null) and the user refers to "ئەم مامەڵەیە" or "this deal", answer specifically for that deal first. If the user asks across all deals or compares deals, use the full `deals`, `overallTonsBySender`, and `overallMoneySentByRecipient` data.',
      spokenFormattingRule,
      hasAudio
        ? '6. AUDIO TRANSCRIPTION: Listen carefully to the attached audio (likely Central Kurdish / Sorani or English). Accurately transcribe what the user said in the exact language spoken into the `transcript` JSON field, and put your concise, accurate answer in the `reply` JSON field.'
        : '',
      '',
      'LIVE DEALS DATA SUMMARY (JSON — 100% live from Firestore):',
      JSON.stringify(dataSummary),
    ]
      .filter(Boolean)
      .join('\n');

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

    if (hasAudio) {
      const cleanMime = (audioMimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      contents.push({
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: audioBase64.trim(),
            },
          },
          {
            text: 'Transcribe the user audio accurately into "transcript" (in Sorani Kurdish or English as spoken) and answer their question strictly from the LIVE DEALS DATA SUMMARY in "reply". Return JSON only.',
          },
        ],
      });
    } else {
      contents.push({
        role: 'user',
        parts: [{ text: message.trim() }],
      });
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: { apiVersion: 'v1beta' },
    });

    let lastStatus = 502;
    let lastErrorMessage = 'Failed to get response from Gemini API.';

    for (const modelCfg of MODEL_CONFIGS) {
      try {
        const config = {
          systemInstruction: systemInstructionText,
          temperature: 0.2,
          topP: 0.9,
          maxOutputTokens: 1024,
        };

        // Use thinkingLevel: LOW for gemini-4-hydrogen (never MINIMAL)
        if (modelCfg.thinkingLevel) {
          config.thinkingConfig = {
            thinkingLevel: modelCfg.thinkingLevel,
          };
        }

        if (hasAudio) {
          config.responseMimeType = 'application/json';
          config.responseSchema = {
            type: Type.OBJECT,
            properties: {
              transcript: {
                type: Type.STRING,
                description: 'Accurate verbatim transcription of what the user said in the audio.',
              },
              reply: {
                type: Type.STRING,
                description: 'Concise, accurate answer strictly from LIVE DEALS DATA SUMMARY.',
              },
            },
            required: ['transcript', 'reply'],
          };
        }

        const response = await ai.models.generateContent({
          model: modelCfg.id,
          contents,
          config,
        });

        const rawText = extractResponseText(response);

        if (!rawText) {
          return res.status(502).json({
            error: 'EMPTY_RESPONSE',
            message: 'وەڵامێک لە زیرەکی دەستکردەوە وەرنەگیرا. تکایە دووبارە هەوڵ بدەرەوە.',
          });
        }

        if (hasAudio) {
          try {
            const parsed = JSON.parse(rawText);
            const transcript =
              typeof parsed?.transcript === 'string' && parsed.transcript.trim()
                ? parsed.transcript.trim()
                : 'پرسیاری دەنگی';
            const reply =
              typeof parsed?.reply === 'string' && parsed.reply.trim()
                ? parsed.reply.trim()
                : rawText;
            return res.status(200).json({ transcript, reply, model: modelCfg.id });
          } catch {
            return res.status(200).json({
              transcript: 'پرسیاری دەنگی',
              reply: rawText,
              model: modelCfg.id,
            });
          }
        }

        return res.status(200).json({ reply: rawText, model: modelCfg.id });
      } catch (err) {
        lastStatus = getHttpStatus(err);
        lastErrorMessage = err?.message || `Gemini API returned HTTP ${lastStatus}`;

        // Only fall back to the next model ID if the requested model ID is not found (404)
        if (lastStatus !== 404) {
          break;
        }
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
