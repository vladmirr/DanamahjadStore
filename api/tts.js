/**
 * Vercel Serverless Function: /api/tts
 * Generates spoken audio replies in Central Kurdish (Sorani) and English
 * using Gemini 3.8 Flash-Lite TTS (`gemini-3.8-flash-lite-tts`) via `@google/genai` (v1beta).
 * Reads GEMINI_API_KEY strictly from server-side environment variables.
 */

import { GoogleGenAI } from '@google/genai';

const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

/**
 * Strip markdown/visual-only formatting so TTS reads clean natural speech verbatim.
 * Never inject tone instructions into the text itself — style goes strictly in speechMetadata.
 */
function sanitizeForSpeech(rawText) {
  return String(rawText || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[•\-*]\s+/gm, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '، ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 1800);
}

/**
 * Wrap raw PCM (audio/L16 or audio/pcm) into a standard browser-playable WAV container
 * so audio plays reliably on both iPhone Safari and desktop Chrome/Edge.
 */
function wrapPcmAsWavBase64(pcmBase64, mimeType) {
  const rateMatch = String(mimeType || '').match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;

  const pcmBuffer = Buffer.from(pcmBase64, 'base64');
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  header.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]).toString('base64');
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
      message: 'GEMINI_API_KEY is not configured.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { text = '', voiceName = 'Kore' } = body;

    const cleanTranscript = sanitizeForSpeech(text);
    if (!cleanTranscript) {
      return res.status(400).json({ error: 'INVALID_TEXT', message: 'Text is required for TTS.' });
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: { apiVersion: 'v1beta' },
    });

    const response = await ai.models.generateContent({
      model: TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanTranscript,
              speechMetadata: {
                style: 'clear, calm, helpful, natural conversational tone',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: typeof voiceName === 'string' && voiceName.trim() ? voiceName.trim() : 'Kore',
            },
          },
        },
      },
    });

    const parts = response?.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p) => p?.inlineData?.data);

    if (!audioPart?.inlineData?.data) {
      return res.status(502).json({
        error: 'NO_AUDIO_RETURNED',
        message: 'No audio data returned from Gemini TTS.',
      });
    }

    const rawMime = audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
    const rawData = audioPart.inlineData.data;

    // Convert raw PCM/L16 to browser-playable WAV if needed
    const isRawPcm =
      /^audio\/(l16|pcm)/i.test(rawMime) || rawMime.toLowerCase().includes('codec=pcm');

    const playableBase64 = isRawPcm ? wrapPcmAsWavBase64(rawData, rawMime) : rawData;
    const playableMimeType = isRawPcm ? 'audio/wav' : rawMime;

    return res.status(200).json({
      audioBase64: playableBase64,
      mimeType: playableMimeType,
    });
  } catch (err) {
    console.error('AI /api/tts error:', err);
    const status = err?.status || err?.statusCode || 502;
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      error: 'TTS_ERROR',
      message: err?.message || 'Failed to synthesize speech.',
    });
  }
}
