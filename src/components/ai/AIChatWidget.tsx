import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  X,
  Send,
  Trash2,
  AlertCircle,
  Bot,
  Mic,
  Square,
  Volume2,
  VolumeX,
  Loader2,
} from 'lucide-react';
import { PopcornTransaction } from '../../types/popcorn';
import { buildDealsDataSummary } from '../../utils/aiDataSummary';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
  isVoice?: boolean;
  timestamp: string;
}

interface AIChatWidgetProps {
  transactions: PopcornTransaction[];
  activeDealName?: string | null;
}

type VoicePhase = 'idle' | 'recording' | 'processing' | 'speaking';

const MAX_RECORDING_SECONDS = 60;

const DEAL_STARTER_CHIPS = [
  'هەر نێرەرێک چەند تۆن باری ناردووە؟',
  'کۆی پارەی نێردراو بۆ هەر کەسێک چەندە؟',
  'چەند تۆن بار ماوە بگات بۆ هەر مامەڵەیەک؟',
  'کۆی خەرجییەکانی لقی ئێران و عێراق چەندە؟',
];

// Tiny valid silent WAV used to unlock iPhone Safari audio playback on a direct user click
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function pickSupportedAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/aac',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore browser check errors
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Render safe inline **bold** segments without dangerouslySetInnerHTML
 */
function renderInlineFormatting(line: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-white font-numeric">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Render clean structured AI message with bullets and bold financial figures
 */
function FormattedMessage({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }

        const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pr-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-1.5 shrink-0" />
              <span className="flex-1 break-words">{renderInlineFormatting(bulletMatch[1])}</span>
            </div>
          );
        }

        return (
          <p key={idx} className="break-words">
            {renderInlineFormatting(line)}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Deals-Only AI Financial Assistant Widget with Direct Voice Conversation ("گفتوگۆی ڕاستەوخۆ").
 * Mounted exclusively inside PopcornManagement ("مامەڵە کردنی کاڵا"),
 * so leaving that section immediately unmounts the button, stops any audio/mic, and closes the drawer.
 */
export const AIChatWidget: React.FC<AIChatWidgetProps> = ({
  transactions,
  activeDealName = null,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Voice conversation states
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingTtsMessageId, setLoadingTtsMessageId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // MediaRecorder & Audio playback refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingMimeRef = useRef<string>('audio/webm');
  const recordingTimerRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const audioUnlockedRef = useRef<boolean>(false);

  // Cache synthesized TTS audio per message ID so replaying is instant
  const ttsCacheRef = useRef<Map<string, { base64: string; mimeType: string }>>(new Map());

  // Scoped strictly to مامەڵە کردنی کاڵا live Firestore deals, trucks, senders, expenses & recipients
  const liveDealsSummary = useMemo(
    () =>
      buildDealsDataSummary({
        transactions,
        activeDealName,
      }),
    [transactions, activeDealName]
  );

  const stopAudioPlayback = useCallback(() => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.currentTime = 0;
      } catch {
        // Ignore
      }
    }
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    setSpeakingMessageId(null);
    setLoadingTtsMessageId(null);
    setVoicePhase((prev) => (prev === 'speaking' ? 'idle' : prev));
  }, []);

  const cleanupMediaStream = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  // Unlock reusable HTMLAudioElement inside a direct user click gesture (critical for iPhone Safari)
  const unlockAudioForSafari = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
      audioElRef.current.setAttribute('playsinline', 'true');
    }
    if (audioUnlockedRef.current) return;
    try {
      const el = audioElRef.current;
      el.src = SILENT_WAV_DATA_URI;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            el.pause();
            el.currentTime = 0;
            audioUnlockedRef.current = true;
          })
          .catch(() => {
            // Will retry on next user gesture
          });
      }
    } catch {
      // Ignore unlock failures
    }
  }, []);

  // Cleanup everything on unmount (e.g., when navigating out of مامەڵە کردنی کاڵا)
  useEffect(() => {
    return () => {
      cleanupMediaStream();
      stopAudioPlayback();
    };
  }, [cleanupMediaStream, stopAudioPlayback]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      if (voicePhase === 'idle') {
        const timer = setTimeout(() => inputRef.current?.focus(), 180);
        return () => clearTimeout(timer);
      }
    }
  }, [isOpen, messages, isLoading, voicePhase]);

  // Synthesize & play AI reply via /api/tts (gracefully falls back to text-only on any error)
  const speakReplyText = useCallback(
    async (text: string, messageId: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      stopAudioPlayback();
      setLoadingTtsMessageId(messageId);

      try {
        let cached = ttsCacheRef.current.get(messageId);

        if (!cached) {
          const response = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: trimmed }),
          });

          if (!response.ok) {
            setLoadingTtsMessageId(null);
            return;
          }

          const data = await response.json().catch(() => ({}));
          if (!data?.audioBase64) {
            setLoadingTtsMessageId(null);
            return;
          }

          cached = {
            base64: data.audioBase64,
            mimeType: data.mimeType || 'audio/wav',
          };
          ttsCacheRef.current.set(messageId, cached);
        }

        if (!audioElRef.current) {
          audioElRef.current = new Audio();
          audioElRef.current.setAttribute('playsinline', 'true');
        }

        const blobUrl = base64ToBlobUrl(cached.base64, cached.mimeType);
        activeBlobUrlRef.current = blobUrl;

        const audio = audioElRef.current;
        audio.src = blobUrl;

        audio.onended = () => {
          stopAudioPlayback();
        };
        audio.onerror = () => {
          stopAudioPlayback();
        };

        setLoadingTtsMessageId(null);
        setSpeakingMessageId(messageId);
        setVoicePhase('speaking');

        await audio.play();
      } catch {
        // Graceful fallback: keep text visible without crashing
        stopAudioPlayback();
      }
    },
    [stopAudioPlayback]
  );

  const appendErrorBubble = useCallback((errorText: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `err-${Date.now()}`,
        role: 'model',
        text: errorText,
        isError: true,
        timestamp: new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
  }, []);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading || voicePhase === 'recording') return;

    unlockAudioForSafari();
    stopAudioPlayback();

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
    };

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);
    setVoicePhase('processing');

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          dataSummary: liveDealsSummary,
          voiceMode: autoSpeak,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json().catch(() => ({}))
        : {};

      if (!response.ok) {
        const friendlyError =
          payload?.message ||
          (response.status === 404
            ? 'خزمەتگوزاری AI (`/api/chat`) بەردەست نییە لەم ژینگەیەدا. لەسەر Vercel بە دانانی `GEMINI_API_KEY` کار دەکات.'
            : 'نەتوانرا پەیوەندی بە یاریدەدەری مامەڵەکانەوە بکرێت. تکایە دووبارە هەوڵ بدەرەوە.');
        appendErrorBubble(friendlyError);
        setVoicePhase('idle');
        return;
      }

      const replyText =
        typeof payload?.reply === 'string' && payload.reply.trim()
          ? payload.reply.trim()
          : 'وەڵامێک وەرنەگیرا. تکایە دووبارە پرسیارەکەت بنێرە.';

      const aiMsgId = `ai-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: aiMsgId,
          role: 'model',
          text: replyText,
          timestamp: new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ]);

      setVoicePhase('idle');

      if (autoSpeak) {
        speakReplyText(replyText, aiMsgId);
      }
    } catch {
      appendErrorBubble(
        'کێشەی هێڵی ئینتەرنێت یان پەیوەندی بە سێرڤەرەوە ڕوویدا. تکایە دڵنیابە لە پەیوەندییەکەت و دووبارە هەوڵ بدەرەوە.\n(Network error while connecting to AI assistant.)'
      );
      setVoicePhase('idle');
    } finally {
      setIsLoading(false);
    }
  };

  const sendVoiceBlob = async (audioBlob: Blob, mimeType: string) => {
    if (!audioBlob || audioBlob.size < 200) {
      setVoicePhase('idle');
      return;
    }

    setIsLoading(true);
    setVoicePhase('processing');

    const placeholderUserId = `user-voice-${Date.now()}`;
    const nowTime = new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    });

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [
      ...prev,
      {
        id: placeholderUserId,
        role: 'user',
        text: '🎤 پرسیاری دەنگی...',
        isVoice: true,
        timestamp: nowTime,
      },
    ]);

    try {
      const audioBase64 = await blobToBase64(audioBlob);

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          audioMimeType: mimeType || 'audio/webm',
          history: historyPayload,
          dataSummary: liveDealsSummary,
          voiceMode: true,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json().catch(() => ({}))
        : {};

      if (!response.ok) {
        const friendlyError =
          payload?.message ||
          'نەتوانرا دەنگەکە بنێردرێت بۆ یاریدەدەری زیرەک. تکایە دووبارە هەوڵ بدەرەوە.';
        appendErrorBubble(friendlyError);
        setVoicePhase('idle');
        return;
      }

      const transcriptText =
        typeof payload?.transcript === 'string' && payload.transcript.trim()
          ? payload.transcript.trim()
          : 'پرسیاری دەنگی';

      const replyText =
        typeof payload?.reply === 'string' && payload.reply.trim()
          ? payload.reply.trim()
          : 'وەڵامێک وەرنەگیرا. تکایە دووبارە هەوڵ بدەرەوە.';

      const aiMsgId = `ai-${Date.now()}`;

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === placeholderUserId ? { ...m, text: transcriptText } : m
        ),
        {
          id: aiMsgId,
          role: 'model',
          text: replyText,
          timestamp: new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ]);

      setVoicePhase('idle');

      if (autoSpeak) {
        speakReplyText(replyText, aiMsgId);
      }
    } catch {
      appendErrorBubble(
        'کێشەی هێڵی ئینتەرنێت یان ناردنی دەنگ ڕوویدا. تکایە دووبارە هەوڵ بدەرەوە.'
      );
      setVoicePhase('idle');
    } finally {
      setIsLoading(false);
    }
  };

  const stopRecordingAndSend = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupMediaStream();
        setVoicePhase('idle');
      }
    } else {
      cleanupMediaStream();
      setVoicePhase('idle');
    }
  }, [cleanupMediaStream]);

  const handleMicToggle = async () => {
    unlockAudioForSafari();

    // If currently recording, stop and send audio
    if (voicePhase === 'recording') {
      stopRecordingAndSend();
      return;
    }

    // If currently speaking, stop audio first
    if (voicePhase === 'speaking') {
      stopAudioPlayback();
    }

    if (isLoading) return;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      appendErrorBubble(
        'وێبگەڕەکەت پشتگیری تۆمارکردنی دەنگ ناکات. تکایە وێبگەڕی نوێ (Chrome یان Safari) بەکاربهێنە.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const selectedMime = pickSupportedAudioMimeType();
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 36000,
      };
      if (selectedMime) {
        recorderOptions.mimeType = selectedMime;
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, recorderOptions);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      recordingMimeRef.current = recorder.mimeType || selectedMime || 'audio/webm';
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mime = recordingMimeRef.current || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        audioChunksRef.current = [];
        cleanupMediaStream();
        setRecordingSeconds(0);
        sendVoiceBlob(blob, mime);
      };

      recorder.onerror = () => {
        cleanupMediaStream();
        setRecordingSeconds(0);
        setVoicePhase('idle');
        appendErrorBubble('هەڵەیەک لە تۆمارکردنی دەنگ ڕوویدا. تکایە دووبارە هەوڵ بدەرەوە.');
      };

      recorder.start(250);
      setRecordingSeconds(0);
      setVoicePhase('recording');

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            stopRecordingAndSend();
          }
          return next;
        });
      }, 1000);
    } catch (err: any) {
      cleanupMediaStream();
      setVoicePhase('idle');
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        appendErrorBubble('تکایە ڕێگە بە مایکرۆفۆن بدە لە سێتینگی وێبگەڕەکە');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        appendErrorBubble('هیچ مایکرۆفۆنێک لەسەر ئامێرەکەت نەدۆزرایەوە.');
      } else {
        appendErrorBubble('تکایە ڕێگە بە مایکرۆفۆن بدە لە سێتینگی وێبگەڕەکە');
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleClearChat = () => {
    stopAudioPlayback();
    ttsCacheRef.current.clear();
    setMessages([]);
    inputRef.current?.focus();
  };

  return (
    <div className="no-print">
      {/* Floating Glowing AI Trigger Button (Bottom-Left for RTL — Deals Section Only) */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        onClick={() => {
          unlockAudioForSafari();
          if (isOpen) {
            stopAudioPlayback();
            if (voicePhase === 'recording') {
              cleanupMediaStream();
              setRecordingSeconds(0);
              setVoicePhase('idle');
            }
          }
          setIsOpen((prev) => !prev);
        }}
        className="ai-chat-fab fixed bottom-20 left-3.5 sm:bottom-6 sm:left-6 z-40 w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white cursor-pointer select-none"
        title="یاریدەدەری مامەڵە کردنی کاڵا (AI)"
        aria-label="یاریدەدەری مامەڵە کردنی کاڵا (AI)"
        aria-expanded={isOpen}
      >
        <AnimatePresence mode="wait" initial={false}>
          {isOpen ? (
            <motion.span
              key="close-icon"
              initial={{ rotate: -90, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              exit={{ rotate: 90, opacity: 0 }}
              transition={{ duration: 0.16 }}
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" />
            </motion.span>
          ) : (
            <motion.span
              key="sparkle-icon"
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.7, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="relative flex items-center justify-center"
            >
              <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-200 drop-shadow-[0_0_8px_rgba(16,185,129,0.9)]" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      {/* Glassmorphic AI Chat Drawer */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
            dir="rtl"
            className="ai-chat-drawer fixed bottom-36 left-2 right-2 sm:bottom-24 sm:left-6 sm:right-auto sm:w-[390px] z-50 rounded-2xl overflow-hidden flex flex-col"
          >
            {/* Top Neon Accent Line */}
            <div className="ai-chat-top-glow h-[2px] w-full shrink-0" />

            {/* Header */}
            <div className="px-3.5 py-3 border-b border-white/[0.08] bg-[#0b0f19]/90 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-[13px] font-bold text-white truncate">
                    یاریدەدەری مامەڵە کردنی کاڵا (AI)
                  </h3>
                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate">
                      {activeDealName
                        ? `مامەڵەی چالاک: ${activeDealName}`
                        : `پەیوەستە بە داتای ڕاستەوخۆی ${transactions.length} مامەڵە`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {/* Direct Voice Mode / Auto-Speak Toggle (گفتوگۆی ڕاستەوخۆ) */}
                <button
                  type="button"
                  onClick={() => {
                    unlockAudioForSafari();
                    setAutoSpeak((prev) => {
                      const next = !prev;
                      if (!next) stopAudioPlayback();
                      return next;
                    });
                  }}
                  className={`ai-voice-toggle-btn px-2 py-1.5 rounded-lg text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                    autoSpeak ? 'is-enabled' : ''
                  }`}
                  title={
                    autoSpeak
                      ? 'گفتوگۆی ڕاستەوخۆ چالاکە (کلیک بکە بۆ بێدەنگکردن)'
                      : 'گفتوگۆی ڕاستەوخۆ ناچالاکە (کلیک بکە بۆ چالاککردن)'
                  }
                  aria-label="گفتوگۆی ڕاستەوخۆ"
                  aria-pressed={autoSpeak}
                >
                  {autoSpeak ? (
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden sm:inline">گفتوگۆی ڕاستەوخۆ</span>
                </button>

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearChat}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title="پاککردنەوەی گفتوگۆ"
                    aria-label="پاککردنەوەی گفتوگۆ"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPlayback();
                    if (voicePhase === 'recording') {
                      cleanupMediaStream();
                      setRecordingSeconds(0);
                      setVoicePhase('idle');
                    }
                    setIsOpen(false);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                  title="داخستن"
                  aria-label="داخستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Messages Area */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-combobox-scrollbar min-h-[250px] max-h-[50vh] sm:max-h-[390px]">
              {messages.length === 0 ? (
                <div className="space-y-4 py-2">
                  <div className="ai-bubble-assistant p-3.5 rounded-2xl text-xs text-slate-200 space-y-1.5">
                    <div className="flex items-center gap-2 text-emerald-300 font-bold">
                      <Bot className="w-4 h-4 shrink-0" />
                      <span>سڵاو! یاریدەدەری مامەڵەکان ئامادەیە</span>
                    </div>
                    <p className="text-slate-400 leading-relaxed text-[11px]">
                      دەتوانیت بە نووسین یان بە مایکرۆفۆن (🎤) پرسیار بکەیت دەربارەی تۆنی بارهەڵگرەکان، نێرەرەکان، خەرجییەکانی لقی ئێران و عێراق، یان پارەی نێردراو بۆ هەر کەسێک.
                    </p>
                  </div>

                  {/* Deal-Specific Quick-Ask Starter Chips */}
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-semibold text-slate-400 px-1">
                      پرسیارە خێراکان:
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {DEAL_STARTER_CHIPS.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => sendMessage(chip)}
                          disabled={isLoading || voicePhase === 'recording'}
                          className="ai-starter-chip text-right px-3 py-2 rounded-xl text-[11px] font-medium text-slate-200 hover:text-white transition-all cursor-pointer flex items-center justify-between gap-2 disabled:opacity-50"
                        >
                          <span>{chip}</span>
                          <Sparkles className="w-3 h-3 text-emerald-400/80 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isThisSpeaking = speakingMessageId === msg.id;
                  const isThisLoadingTts = loadingTtsMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === 'user' ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs ${
                          msg.role === 'user'
                            ? 'ai-bubble-user text-white rounded-tr-sm'
                            : msg.isError
                            ? 'ai-bubble-error text-rose-200 rounded-tl-sm'
                            : 'ai-bubble-assistant text-slate-200 rounded-tl-sm'
                        }`}
                      >
                        {msg.isError ? (
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            <div className="space-y-1 whitespace-pre-line leading-relaxed text-[11px]">
                              {msg.text}
                            </div>
                          </div>
                        ) : msg.role === 'model' ? (
                          <FormattedMessage text={msg.text} />
                        ) : (
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.text}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <span
                            className={`text-[9px] font-numeric ${
                              msg.role === 'user' ? 'text-emerald-200/70' : 'text-slate-500'
                            }`}
                            dir="ltr"
                          >
                            {msg.timestamp}
                          </span>

                          {/* Per-Message Replay Speaker Button (🔊) on AI replies */}
                          {msg.role === 'model' && !msg.isError && (
                            <button
                              type="button"
                              onClick={() => {
                                unlockAudioForSafari();
                                if (isThisSpeaking) {
                                  stopAudioPlayback();
                                } else {
                                  speakReplyText(msg.text, msg.id);
                                }
                              }}
                              disabled={isThisLoadingTts}
                              className={`p-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-[10px] ${
                                isThisSpeaking
                                  ? 'text-emerald-300 bg-emerald-500/15'
                                  : 'text-slate-400 hover:text-emerald-300 hover:bg-white/[0.06]'
                              }`}
                              title={isThisSpeaking ? 'وەستاندنی دەنگ' : 'گوێگرتنەوە'}
                              aria-label={isThisSpeaking ? 'وەستاندنی دەنگ' : 'گوێگرتنەوە'}
                            >
                              {isThisLoadingTts ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                              ) : isThisSpeaking ? (
                                <Square className="w-3 h-3 fill-current" />
                              ) : (
                                <Volume2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Animated Typing Indicator */}
              {isLoading && (
                <div className="flex justify-end">
                  <div className="ai-bubble-assistant px-3.5 py-2.5 rounded-2xl rounded-tl-sm flex items-center gap-1.5">
                    <span className="ai-typing-dot w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span className="ai-typing-dot w-1.5 h-1.5 rounded-full bg-cyan-400" />
                    <span className="ai-typing-dot w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Active Voice Status Indicator Bar (Recording / Processing / Speaking) */}
            <AnimatePresence>
              {voicePhase !== 'idle' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="ai-voice-status-bar px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] shrink-0 overflow-hidden"
                >
                  {voicePhase === 'recording' && (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping shrink-0" />
                        <span className="text-rose-200 font-medium truncate">
                          گوێت لێیە... دووبارە دابگرە بۆ ناردن
                        </span>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-300 font-bold font-numeric shrink-0"
                        dir="ltr"
                      >
                        {formatTimer(recordingSeconds)}
                      </span>
                    </>
                  )}

                  {voicePhase === 'processing' && (
                    <div className="flex items-center gap-2 text-cyan-300 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>خەریکە داتاکان دەپشکنێت...</span>
                    </div>
                  )}

                  {voicePhase === 'speaking' && (
                    <>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex items-center gap-0.5 h-4 shrink-0">
                          <span className="ai-sound-bar" />
                          <span className="ai-sound-bar" />
                          <span className="ai-sound-bar" />
                          <span className="ai-sound-bar" />
                        </div>
                        <span className="text-emerald-300 font-semibold truncate">قسە دەکات...</span>
                      </div>
                      <button
                        type="button"
                        onClick={stopAudioPlayback}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors shrink-0"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>وەستاندن</span>
                      </button>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Input Bar with Microphone & Send Buttons */}
            <form
              onSubmit={handleSubmit}
              className="p-2.5 border-t border-white/[0.08] bg-[#070a12]/95 flex items-center gap-1.5 shrink-0"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isLoading || voicePhase === 'recording'}
                placeholder={
                  voicePhase === 'recording'
                    ? 'خەریکە تۆمار دەکات...'
                    : 'پرسیارێک دەربارەی مامەڵەکان بنووسە...'
                }
                className="flex-1 bg-[#0f1626] border border-white/10 focus:border-emerald-500/50 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition-colors disabled:opacity-60 min-w-0"
              />

              {/* Microphone Button */}
              <button
                type="button"
                onClick={handleMicToggle}
                disabled={isLoading && voicePhase !== 'recording'}
                className={`ai-mic-btn w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  voicePhase === 'recording' ? 'is-recording' : ''
                }`}
                title={
                  voicePhase === 'recording'
                    ? 'وەستاندن و ناردنی دەنگ'
                    : 'پرسیار بە دەنگ (مایکرۆفۆن)'
                }
                aria-label={
                  voicePhase === 'recording'
                    ? 'وەستاندن و ناردنی دەنگ'
                    : 'پرسیار بە دەنگ (مایکرۆفۆن)'
                }
              >
                {voicePhase === 'recording' ? (
                  <Square className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              {/* Send Text Button */}
              <button
                type="submit"
                disabled={isLoading || voicePhase === 'recording' || !input.trim()}
                className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-600 hover:from-emerald-400 hover:to-cyan-500 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-emerald-950/50"
                title="ناردن"
                aria-label="ناردن"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
