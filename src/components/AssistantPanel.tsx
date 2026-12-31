import { Brain, Compass, Send, Trash2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  type AssistantChatResponse,
  type AssistantGameContext,
  type AssistantMemoryResponse,
  type AssistantTurn,
  CITY_LANDMARKS,
} from '../../shared/protocol';

const SESSION_KEY = 'apna_shahar_ai_session_v1';

interface Props {
  contextProvider: () => AssistantGameContext;
  onSetWaypoint: (landmarkId: string) => void;
}

const STARTER_PROMPTS = [
  'Paise kaise kamau jaldi?',
  'Chai & Cafe kahan hai?',
  'Mere stats check karke tip do',
  'Mera naam yaad rakhna',
];

export const AssistantPanel: React.FC<Props> = ({ contextProvider, onSetWaypoint }) => {
  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      return localStorage.getItem(SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [memoryFacts, setMemoryFacts] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMem, setLoadingMem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNlpDetails, setShowNlpDetails] = useState(true);
  const [memoryMode, setMemoryMode] = useState<'active' | 'empty'>('empty');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const loadMemory = async () => {
      setLoadingMem(true);
      try {
        const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
        const res = await fetch(`/api/assistant/memory${qs}`);
        if (!res.ok) return;
        const data = (await res.json()) as AssistantMemoryResponse;
        if (cancelled) return;
        if (data.sessionId && data.sessionId !== sessionId) {
          setSessionId(data.sessionId);
          try {
            localStorage.setItem(SESSION_KEY, data.sessionId);
          } catch {
            // ignore
          }
        }
        setTurns(data.turns || []);
        setMemoryFacts(data.memoryFacts || []);
        setMemoryMode(data.turnCount > 0 ? 'active' : 'empty');
      } catch {
        // Offline or unreachable server handled cleanly
      } finally {
        if (!cancelled) setLoadingMem(false);
      }
    };
    void loadMemory();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, loading]);

  const sendMessage = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || loading) return;
    setInput('');
    setError(null);

    const optimisticTurn: AssistantTurn = {
      id: `local-${Date.now()}`,
      role: 'user',
      text,
      timestamp: Date.now(),
    };
    setTurns((prev) => [...prev, optimisticTurn]);
    setLoading(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionId || undefined,
          message: text,
          context: contextProvider(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not reach AI Assistant.');
      }

      const payload = data as AssistantChatResponse;
      if (payload.sessionId && payload.sessionId !== sessionId) {
        setSessionId(payload.sessionId);
        try {
          localStorage.setItem(SESSION_KEY, payload.sessionId);
        } catch {
          // ignore
        }
      }

      setTurns((prev) => [...prev, payload.turn]);
      setMemoryFacts(payload.memoryFacts || []);
      setMemoryMode(payload.turnCount > 0 ? 'active' : 'empty');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setTurns((prev) => prev.filter((t) => t.id !== optimisticTurn.id));
    } finally {
      setLoading(false);
    }
  };

  const handleClearMemory = async () => {
    setError(null);
    try {
      const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '';
      const res = await fetch(`/api/assistant/memory${qs}`, { method: 'DELETE' });
      if (res.ok) {
        const data = (await res.json()) as AssistantMemoryResponse;
        setSessionId(data.sessionId);
        setTurns([]);
        setMemoryFacts([]);
        setMemoryMode('empty');
      }
    } catch {
      setError('Unable to clear memory right now.');
    }
  };

  const lastAssistant = [...turns].reverse().find((t) => t.role === 'assistant');

  return (
    <div className="flex h-full flex-col">
      {/* Header strip */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
            <Brain className="h-4 w-4 text-sky-400 shrink-0" />
            <span className="truncate">Shahar Mitra</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>NLP Guide</span>
            <span aria-hidden="true">·</span>
            <span>{memoryMode === 'active' ? `${turns.length} turns remembered` : 'Memory ready'}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowNlpDetails((v) => !v)}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              showNlpDetails
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                : 'text-slate-400 hover:bg-white/10 hover:text-white border border-white/10'
            }`}
          >
            NLP Tags
          </button>
          <button
            type="button"
            onClick={handleClearMemory}
            disabled={turns.length === 0 && memoryFacts.length === 0}
            title="Clear conversation memory"
            className="rounded-md border border-white/10 p-1.5 text-slate-400 hover:bg-white/10 hover:text-rose-300 disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Remembered facts summary */}
      {memoryFacts.length > 0 && (
        <div className="mt-2 rounded-lg border border-sky-400/20 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-100">
          <span className="font-semibold text-sky-300">Memory:</span>{' '}
          <span>{memoryFacts.join(' · ')}</span>
        </div>
      )}

      {/* Conversation feed */}
      <div className="thin-scroll mt-2 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {loadingMem && turns.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">Loading memory...</p>
        ) : turns.length === 0 ? (
          <div className="space-y-3 py-2">
            <p className="text-xs leading-relaxed text-slate-300">
              Ask me anything in Hinglish, Hindi, or English — directions, jobs, stats, or follow-up questions. I remember our chat context across turns.
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {STARTER_PROMPTS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => void sendMessage(sp)}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((t) => {
            const lm =
              t.nlp?.suggestedLandmarkId
                ? CITY_LANDMARKS.find((l) => l.id === t.nlp?.suggestedLandmarkId)
                : null;
            return (
              <div
                key={t.id}
                className={`flex flex-col ${t.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    t.role === 'user'
                      ? 'bg-amber-500 text-slate-950 font-medium'
                      : 'bg-slate-800/95 text-slate-100 border border-white/10'
                  }`}
                >
                  {t.text}
                </div>
                {t.role === 'assistant' && t.nlp && (showNlpDetails || lm) && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[10px] text-slate-400">
                    {showNlpDetails && (
                      <>
                        <span>{t.nlp.intent.replace('_', ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t.nlp.language}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t.nlp.sentiment}</span>
                        {t.nlp.entities.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-sky-300/90">{t.nlp.entities.join(', ')}</span>
                          </>
                        )}
                      </>
                    )}
                    {lm && (
                      <button
                        type="button"
                        onClick={() => onSetWaypoint(lm.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Compass className="h-3 w-3" />
                        <span>Guide to {lm.name}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {loading && (
          <div className="text-xs text-slate-400">Thinking with conversation memory...</div>
        )}
        {error && (
          <div className="rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Follow-up suggestions */}
      {lastAssistant?.nlp?.followUpSuggestions &&
        lastAssistant.nlp.followUpSuggestions.length > 0 &&
        !loading && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {lastAssistant.nlp.followUpSuggestions.slice(0, 2).map((sug) => (
              <button
                key={sug}
                type="button"
                onClick={() => void sendMessage(sug)}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer truncate max-w-full"
              >
                {sug}
              </button>
            ))}
          </div>
        )}

      {/* Input box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="mt-2 flex items-center gap-1.5 border-t border-white/10 pt-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Shahar Mitra..."
          className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900/90 px-2.5 py-1.5 text-xs text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 cursor-pointer shrink-0"
          aria-label="Send message to AI assistant"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
};
