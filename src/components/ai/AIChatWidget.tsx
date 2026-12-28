import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, X, Send, Trash2, AlertCircle, Bot } from 'lucide-react';
import { PopcornTransaction } from '../../types/popcorn';
import { buildDealsDataSummary } from '../../utils/aiDataSummary';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
  timestamp: string;
}

interface AIChatWidgetProps {
  transactions: PopcornTransaction[];
  activeDealName?: string | null;
}

const DEAL_STARTER_CHIPS = [
  'هەر نێرەرێک چەند تۆن باری ناردووە؟',
  'کۆی پارەی نێردراو بۆ هەر کەسێک چەندە؟',
  'چەند تۆن بار ماوە بگات بۆ هەر مامەڵەیەک؟',
  'کۆی خەرجییەکانی لقی ئێران و عێراق چەندە؟',
];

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
 * Deals-Only AI Financial Assistant Widget.
 * Mounted exclusively inside PopcornManagement ("مامەڵە کردنی کاڵا"),
 * so leaving that section immediately unmounts the button and closes the drawer.
 */
export const AIChatWidget: React.FC<AIChatWidgetProps> = ({
  transactions,
  activeDealName = null,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Scoped strictly to مامەڵە کردنی کاڵا live Firestore deals, trucks, senders, expenses & recipients
  const liveDealsSummary = useMemo(
    () =>
      buildDealsDataSummary({
        transactions,
        activeDealName,
      }),
    [transactions, activeDealName]
  );

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      const timer = setTimeout(() => inputRef.current?.focus(), 180);
      return () => clearTimeout(timer);
    }
  }, [isOpen, messages, isLoading]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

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

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          dataSummary: liveDealsSummary,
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

        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'model',
            text: friendlyError,
            isError: true,
            timestamp: new Date().toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ]);
        return;
      }

      const replyText =
        typeof payload?.reply === 'string' && payload.reply.trim()
          ? payload.reply.trim()
          : 'وەڵامێک وەرنەگیرا. تکایە دووبارە پرسیارەکەت بنێرە.';

      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: 'model',
          text: replyText,
          timestamp: new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: 'کێشەی هێڵی ئینتەرنێت یان پەیوەندی بە سێرڤەرەوە ڕوویدا. تکایە دڵنیابە لە پەیوەندییەکەت و دووبارە هەوڵ بدەرەوە.\n(Network error while connecting to AI assistant.)',
          isError: true,
          timestamp: new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleClearChat = () => {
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
        onClick={() => setIsOpen((prev) => !prev)}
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
            className="ai-chat-drawer fixed bottom-36 left-2 right-2 sm:bottom-24 sm:left-6 sm:right-auto sm:w-[380px] z-50 rounded-2xl overflow-hidden flex flex-col"
          >
            {/* Top Neon Accent Line */}
            <div className="ai-chat-top-glow h-[2px] w-full shrink-0" />

            {/* Header */}
            <div className="px-4 py-3 border-b border-white/[0.08] bg-[#0b0f19]/90 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-emerald-300" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-bold text-white truncate">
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
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                  title="داخستن"
                  aria-label="داخستن"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Messages Area */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-combobox-scrollbar min-h-[260px] max-h-[52vh] sm:max-h-[400px]">
              {messages.length === 0 ? (
                <div className="space-y-4 py-2">
                  <div className="ai-bubble-assistant p-3.5 rounded-2xl text-xs text-slate-200 space-y-1.5">
                    <div className="flex items-center gap-2 text-emerald-300 font-bold">
                      <Bot className="w-4 h-4 shrink-0" />
                      <span>سڵاو! یاریدەدەری مامەڵەکان ئامادەیە</span>
                    </div>
                    <p className="text-slate-400 leading-relaxed text-[11px]">
                      پرسیار بکە دەربارەی تۆنی بارهەڵگرەکان، نێرەرەکان، خەرجییەکانی لقی ئێران و عێراق، یان پارەی نێردراو بۆ هەر کەسێک.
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
                          disabled={isLoading}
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
                messages.map((msg) => (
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
                        <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                      )}
                      <div
                        className={`text-[9px] mt-1.5 font-numeric ${
                          msg.role === 'user' ? 'text-emerald-200/70' : 'text-slate-500'
                        }`}
                        dir="ltr"
                      >
                        {msg.timestamp}
                      </div>
                    </div>
                  </div>
                ))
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

            {/* Input Bar */}
            <form
              onSubmit={handleSubmit}
              className="p-2.5 border-t border-white/[0.08] bg-[#070a12]/95 flex items-center gap-2 shrink-0"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isLoading}
                placeholder="پرسیارێک دەربارەی مامەڵەکان بنووسە..."
                className="flex-1 bg-[#0f1626] border border-white/10 focus:border-emerald-500/50 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition-colors disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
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
