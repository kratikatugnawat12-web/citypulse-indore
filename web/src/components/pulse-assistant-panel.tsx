"use client";

import { motion } from "framer-motion";
import {
  Check,
  Copy,
  Maximize2,
  SendHorizontal,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TopographicContours } from "@/components/editorial-visuals";
import { EDITORIAL_EASE } from "@/components/motion-primitives";
import { PulseMarkdown } from "@/components/pulse-markdown";
import {
  AssistantChartBlock,
  AssistantMapPreviewBlock,
  AssistantTableBlock,
  PulseAiCrest,
} from "@/components/pulse-rich-blocks";
import { formatCityTime } from "@/config/city.config";
import {
  askPulseAI,
  clearStoredMessages,
  loadStoredMessages,
  saveStoredMessages,
  type AssistantMessage,
  type AssistantRole,
} from "@/lib/assistant";
import { useCurrentUser } from "@/lib/auth";

const CITIZEN_PROMPTS = [
  "Which areas have the highest garbage complaints?",
  "Summarise current civic complaints and statuses in Indore",
  "Where are the active urban hotspots in Indore?",
  "Explain the 48h RiskCast ML predictions and limitations",
];

const OFFICER_PROMPTS = [
  "Which unresolved cases should officers prioritise first?",
  "Which areas have the highest garbage complaints?",
  "Where are the active urban hotspots in Indore?",
  "Explain the 48h RiskCast ML predictions and limitations",
];

interface PulseAssistantPanelProps {
  mode: "floating" | "fullscreen";
  onClose?: () => void;
  externalPrompt?: { id: number; text: string } | null;
}

export function PulseAssistantPanel({
  mode,
  onClose,
  externalPrompt = null,
}: PulseAssistantPanelProps) {
  const { data: user } = useCurrentUser();
  const role: AssistantRole = user?.role ?? "anonymous";
  const isOfficerOrAdmin = role === "field_officer" || role === "admin";
  const suggestedPrompts = isOfficerOrAdmin ? OFFICER_PROMPTS : CITIZEN_PROMPTS;

  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const lastExternalIdRef = useRef<number>(0);

  useEffect(() => {
    setMessages(loadStoredMessages());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveStoredMessages(messages);
  }, [messages, hydrated]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendQuestion(rawText: string) {
    const text = rawText.trim();
    if (!text || loading) return;

    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setLoading(true);

    try {
      const reply = await askPulseAI(
        text,
        nextHistory.map((m) => ({ sender: m.sender, content: m.content })),
      );
      const assistantMsg: AssistantMessage = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: "assistant",
        content: reply.answer,
        timestamp: reply.generated_at,
        role: reply.role,
        sources_used: reply.sources_used,
        chart: reply.chart,
        table: reply.table,
        map_highlight: reply.map_highlight,
        follow_ups: reply.follow_ups,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const errText =
        err instanceof Error
          ? err.message
          : "PulseAI could not complete that query. Please retry.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: "assistant",
          content: errText,
          timestamp: new Date().toISOString(),
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  // Triggered when a prompt is clicked from the /assistant sidebar
  useEffect(() => {
    if (!externalPrompt || externalPrompt.id === lastExternalIdRef.current) return;
    lastExternalIdRef.current = externalPrompt.id;
    void sendQuestion(externalPrompt.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt]);

  function handleClear() {
    setMessages([]);
    clearStoredMessages();
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  const roleBadgeText =
    role === "admin"
      ? "Admin Mode"
      : role === "field_officer"
        ? "Officer Mode"
        : role === "citizen"
          ? "Citizen Mode"
          : "Public Mode";

  return (
    <div
      data-testid="pulseai-panel"
      className={`flex flex-col overflow-hidden bg-surface-raised ${
        mode === "floating"
          ? "h-full rounded-sm border border-gold/55 shadow-editorial-lg"
          : "h-[calc(100vh-14.5rem)] min-h-[540px] rounded-sm border border-line-strong shadow-editorial"
      }`}
    >
      {/* Editorial Deep Forest Header */}
      <div className="relative flex shrink-0 items-center justify-between gap-3 overflow-hidden border-b border-gold/35 bg-forest px-4 py-3 text-ivory">
        <TopographicContours stroke="#D8C6AA" opacity={0.08} />
        <div className="relative z-10 flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-gold/45 bg-forest-deep">
            <PulseAiCrest className="h-5 w-5" tone="ivory" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-serif text-base font-medium tracking-tight text-ivory">
                PulseAI
              </h2>
              <span className="inline-flex items-center gap-1 rounded-sm border border-gold/40 bg-forest-deep/90 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-gold-bright">
                <Shield className="h-2.5 w-2.5" strokeWidth={1.6} />
                <span>{roleBadgeText}</span>
              </span>
            </div>
            <p className="truncate font-mono text-[10px] text-sandstone/85">
              Your Urban Intelligence Assistant · Live Indore Data
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              title="Clear conversation"
              aria-label="Clear conversation"
              data-testid="pulseai-clear-btn"
              className="rounded-sm p-1.5 text-sandstone/80 transition-colors hover:bg-forest-hover hover:text-ivory"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          )}
          {mode === "floating" && (
            <Link
              href="/assistant"
              onClick={onClose}
              title="Open full-screen assistant"
              aria-label="Open full-screen assistant"
              className="rounded-sm p-1.5 text-sandstone/80 transition-colors hover:bg-forest-hover hover:text-ivory"
            >
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            </Link>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close PulseAI"
              aria-label="Close PulseAI"
              className="rounded-sm p-1.5 text-sandstone/80 transition-colors hover:bg-forest-hover hover:text-ivory"
            >
              <X className="h-4 w-4" strokeWidth={1.6} />
            </button>
          )}
        </div>
      </div>

      {/* Conversation Feed */}
      <div className="relative flex-1 overflow-y-auto bg-surface-base bg-paper-grid px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-lg py-4">
            <div className="rounded-sm border border-line-subtle bg-surface-raised p-5 shadow-editorial">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-gold">
                <span className="inline-block h-px w-5 bg-gold" />
                <span>Grounded Civic Intelligence</span>
              </div>
              <h3 className="mt-2 font-serif text-xl font-medium text-forest">
                Ask PulseAI about Indore&apos;s live civic data.
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                Every answer is computed directly from CityPulse&apos;s live PostGIS incidents,
                GeoPulse hotspots, RiskCast ML forecasts, and PriorityAI queue — never invented.
              </p>

              <div className="mt-4">
                <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                  Suggested Questions
                </div>
                <div className="flex flex-wrap gap-2">
                  {suggestedPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendQuestion(prompt)}
                      className="rounded-sm border border-line-strong bg-surface-base px-3 py-1.5 text-left text-[11px] font-medium text-forest transition-all duration-150 hover:border-signal hover:bg-signal-muted hover:text-forest"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.sender === "user";
            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: EDITORIAL_EASE }}
                className={`flex ${isUser ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[92%] rounded-sm border px-4 py-3 ${
                    isUser
                      ? "border-forest bg-forest text-ivory shadow-sm"
                      : msg.error
                        ? "border-sev-critical/45 bg-sev-critical/10 text-ink-primary"
                        : "border-line-subtle bg-surface-raised text-ink-primary shadow-editorial"
                  }`}
                >
                  {/* Message Header */}
                  <div
                    className={`mb-1.5 flex items-center justify-between gap-4 font-mono text-[10px] ${
                      isUser ? "text-sandstone/80" : "text-ink-muted"
                    }`}
                  >
                    <span className="uppercase tracking-[0.14em]">
                      {isUser ? "You" : "PulseAI"}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums">{formatCityTime(msg.timestamp, false)}</span>
                      {!isUser && !msg.error && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          aria-label="Copy response"
                          className="inline-flex items-center gap-1 rounded-sm border border-line-subtle bg-surface-base px-1.5 py-0.5 text-[9px] text-ink-secondary transition-colors hover:border-gold hover:text-forest"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-sev-ok" strokeWidth={1.8} />
                              <span className="text-sev-ok">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-2.5 w-2.5" strokeWidth={1.6} />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Body */}
                  {isUser ? (
                    <p className="text-xs leading-relaxed text-ivory">{msg.content}</p>
                  ) : (
                    <>
                      <PulseMarkdown content={msg.content} />
                      {msg.chart && <AssistantChartBlock chart={msg.chart} />}
                      {msg.table && <AssistantTableBlock table={msg.table} />}
                      {msg.map_highlight && (
                        <AssistantMapPreviewBlock
                          highlight={msg.map_highlight}
                          onNavigate={mode === "floating" ? onClose : undefined}
                        />
                      )}

                      {/* Live data sources provenance */}
                      {msg.sources_used && msg.sources_used.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line-subtle pt-2 font-mono text-[9px] text-ink-muted">
                          <span className="uppercase tracking-wider text-gold">Live sources:</span>
                          {msg.sources_used.slice(0, 4).map((src) => (
                            <span
                              key={src}
                              className="rounded-sm border border-line-subtle bg-surface-base px-1.5 py-0.5"
                            >
                              {src}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Contextual follow-up chips */}
                      {msg.follow_ups && msg.follow_ups.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {msg.follow_ups.map((qText) => (
                            <button
                              key={qText}
                              type="button"
                              disabled={loading}
                              onClick={() => void sendQuestion(qText)}
                              className="rounded-sm border border-line-strong bg-surface-base px-2.5 py-1 text-left text-[10px] text-forest transition-colors hover:border-signal hover:bg-signal-muted disabled:opacity-50"
                            >
                              {qText}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            );
          })
        )}

        {/* Animated Typing Indicator */}
        {loading && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex justify-start"
          >
            <div className="inline-flex items-center gap-3 rounded-sm border border-line-subtle bg-surface-raised px-4 py-2.5 shadow-editorial">
              <div className="flex items-center gap-1">
                {[0, 1, 2].map((dot) => (
                  <motion.span
                    key={dot}
                    className="h-1.5 w-1.5 rounded-full bg-signal"
                    animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }}
                    transition={{
                      duration: 0.9,
                      delay: dot * 0.16,
                      repeat: Infinity,
                      ease: "easeInOut",
                    }}
                  />
                ))}
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Querying live Indore telemetry...
              </span>
            </div>
          </motion.div>
        )}

        <div ref={listEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
        className="shrink-0 border-t border-line-subtle bg-surface-raised p-3"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
            data-testid="pulseai-input"
            placeholder="Ask about garbage hotspots, RiskCast predictions, or priority cases..."
            className="h-10 flex-1 rounded-sm border border-line-strong bg-surface-base px-3 text-xs text-ink-primary placeholder:text-ink-muted focus:border-signal focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            data-testid="pulseai-send-btn"
            aria-label="Send message"
            className="inline-flex h-10 items-center gap-1.5 rounded-sm bg-forest px-4 text-xs font-semibold text-ivory transition-colors hover:bg-forest-hover disabled:opacity-45"
          >
            <span className="hidden sm:inline">Ask</span>
            <SendHorizontal className="h-3.5 w-3.5 text-gold-bright" strokeWidth={1.7} />
          </button>
        </div>
      </form>
    </div>
  );
}
