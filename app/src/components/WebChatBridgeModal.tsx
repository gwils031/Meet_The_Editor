import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useState } from 'react';
import type { SmartContextResult } from '../engine/chapterCache';
import type { AuditKind } from '../engine/geminiAuditor';

interface WebChatBridgeModalProps {
  kind: AuditKind;
  bookTitle: string;
  promptText: string;
  contextStats: SmartContextResult;
  onApplyResponse: (rawResponse: string) => void;
  onClose: () => void;
}

const KIND_LABELS: Record<AuditKind, { title: string; subtitle: string }> = {
  full: {
    title: 'Full Manuscript Scan (Free Web Chat)',
    subtitle: 'Populate Story Bible, Plot Threads, and Continuity in one copy-paste pass.'
  },
  bible: {
    title: 'Auto-Scan Story Bible (Free Web Chat)',
    subtitle: 'Extract characters, locations, traits, and verbatim quotes using any free AI chat.'
  },
  continuity: {
    title: 'Continuity Audit (Free Web Chat)',
    subtitle: 'Find cross-chapter contradictions with verbatim citations using any free AI chat.'
  },
  plot: {
    title: 'Plot Threads Audit (Free Web Chat)',
    subtitle: 'Map setups, Chekhov’s guns, and resolved payoffs using any free AI chat.'
  }
};

export function WebChatBridgeModal({
  kind,
  bookTitle,
  promptText,
  contextStats,
  onApplyResponse,
  onClose
}: WebChatBridgeModalProps) {
  const [copied, setCopied] = useState(false);
  const [pastedReply, setPastedReply] = useState('');
  const [error, setError] = useState<string | null>(null);

  const meta = KIND_LABELS[kind];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Could not access clipboard automatically — select and copy the prompt manually.');
    }
  };

  const handleApply = () => {
    if (!pastedReply.trim()) {
      setError('Paste the AI’s reply first.');
      return;
    }
    try {
      setError(null);
      onApplyResponse(pastedReply);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Could not read the AI reply (${err.message}). Make sure you copied the full JSON block.`
          : 'Could not read the AI reply. Make sure you copied the full JSON block.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] flex items-center justify-between">
          <div>
            <h3 className="font-serif-book text-lg font-medium">{meta.title}</h3>
            <p className="text-xs text-[var(--ink-secondary)]">
              {bookTitle} · No API key or billing needed
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-[var(--hover)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Step 1: Copy Prompt + Open Free Web Chat */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                1. Copy your manuscript audit prompt
              </span>
              <span className="font-mono-meta text-[11px] text-[var(--ink-muted)]">
                ~{contextStats.sentTokensEst.toLocaleString()} tokens
                {contextStats.savingsPercent > 0 ? ` (−${contextStats.savingsPercent}% cached)` : ''}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-secondary)]">{meta.subtitle}</p>
            <div className="px-3 py-2 rounded-md bg-[var(--bg-sidebar)]/70 border border-[var(--border-hairline)] text-[11px] text-[var(--ink-secondary)] flex flex-wrap items-center justify-between gap-2">
              <span>
                Smart cache: <strong className="text-[var(--ink-primary)]">{contextStats.cachedChapters.length}</strong> unchanged (summary) ·{' '}
                <strong className="text-[var(--ink-primary)]">{contextStats.fullTextChapters.length}</strong> edited/new (full text)
              </span>
              {contextStats.savingsPercent > 0 ? (
                <span className="text-[var(--sage-ink)] font-medium">
                  Saved {contextStats.savingsPercent}% tokens
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Prompt Copied!' : 'Copy Audit Prompt'}</span>
              </button>

              <span className="text-[11px] text-[var(--ink-muted)] ml-1">Open free chat:</span>
              {[
                { label: 'Gemini', url: 'https://gemini.google.com' },
                { label: 'ChatGPT', url: 'https://chatgpt.com' },
                { label: 'Claude', url: 'https://claude.ai' }
              ].map((site) => (
                <a
                  key={site.label}
                  href={site.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                >
                  <span>{site.label}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          </div>

          {/* Step 2: Paste Reply Back */}
          <div className="pt-4 border-t border-[var(--border-hairline)] space-y-2">
            <label className="block">
              <span className="text-xs font-semibold text-[var(--ink-primary)] block mb-1.5">
                2. Paste the AI’s reply here
              </span>
              <textarea
                value={pastedReply}
                onChange={(e) => {
                  setPastedReply(e.target.value);
                  setError(null);
                }}
                rows={7}
                placeholder='Paste the JSON response from ChatGPT, Claude, or Gemini here…'
                className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs font-mono-meta resize-y focus:outline-none focus:border-[var(--ink-primary)]"
              />
            </label>

            {error ? (
              <p className="text-xs text-[var(--terra-ink)] bg-[var(--terra-tint)] border border-[var(--terra-border)] rounded-md px-3 py-2">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-md text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={!pastedReply.trim()}
              className="px-4 py-2 rounded-md text-xs font-medium bg-[var(--amber-accent)] text-white hover:opacity-95 disabled:opacity-45 cursor-pointer"
            >
              Apply Results to Folio
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
