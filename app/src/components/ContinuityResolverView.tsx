import { ArrowLeft, ArrowUpRight, Check, Flag, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ContinuityConflict, StoryBibleEntity } from '../types';

interface ContinuityResolverViewProps {
  conflict: ContinuityConflict;
  conflictIndex: number;
  totalConflicts: number;
  entity: StoryBibleEntity | undefined;
  onBack: () => void;
  onResolve: (
    conflictId: string,
    action: 'update-bible' | 'update-chapter' | 'flag' | 'dismiss'
  ) => void;
  onSaveRewrite: (
    conflictId: string,
    target: 'current' | 'earlier',
    nextText: string,
    markResolved: boolean
  ) => void;
  onOpenFullProfile: (entity: StoryBibleEntity) => void;
}

function renderHighlightedExcerpt(excerpt: string, phrase: string) {
  const idx = excerpt.toLowerCase().indexOf(phrase.toLowerCase());
  if (idx === -1) return excerpt;
  const before = excerpt.slice(0, idx);
  const match = excerpt.slice(idx, idx + phrase.length);
  const after = excerpt.slice(idx + phrase.length);
  return (
    <>
      {before}
      <span className="highlight-conflict">{match}</span>
      {after}
    </>
  );
}

export function ContinuityResolverView({
  conflict,
  conflictIndex,
  totalConflicts,
  entity,
  onBack,
  onResolve,
  onSaveRewrite,
  onOpenFullProfile
}: ContinuityResolverViewProps) {
  const [editingSide, setEditingSide] = useState<'current' | 'earlier' | null>(null);
  const [draftText, setDraftText] = useState('');

  useEffect(() => {
    setEditingSide(null);
    setDraftText('');
  }, [conflict.id]);

  const startEditing = (side: 'current' | 'earlier') => {
    setEditingSide(side);
    setDraftText(side === 'current' ? conflict.currentExcerpt : conflict.earlierExcerpt);
  };

  const commitEdit = (markResolved: boolean) => {
    if (!editingSide || !draftText.trim()) return;
    onSaveRewrite(conflict.id, editingSide, draftText.trim(), markResolved);
    setEditingSide(null);
  };

  return (
    <div className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]">
      <div className="max-w-5xl mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] mb-5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Chapter {conflict.chapterNumber}</span>
        </button>

        <header className="mb-8">
          <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--terra-ink)]">
              Continuity Conflict · Item {conflictIndex + 1} of {totalConflicts}
            </p>
            {conflict.status === 'flagged' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--terra-tint)] text-[var(--terra-ink)] text-[10.5px] font-medium">
                <Flag className="w-2.5 h-2.5" />
                <span>Flagged in Write</span>
              </span>
            ) : null}
          </div>
          <h1 className="font-serif-book text-3xl font-normal tracking-tight">
            {conflict.title}
          </h1>
          {conflict.summary ? (
            <p className="text-sm text-[var(--ink-secondary)] mt-2 max-w-3xl leading-relaxed">
              {conflict.summary}
            </p>
          ) : null}
        </header>

        {/* Side-by-Side Comparison with Inline Rewrite */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          {/* Current Passage */}
          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 flex flex-col justify-between">
            <div>
              <div className="pb-3 mb-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                  Current Passage — Ch. {conflict.chapterNumber}: {conflict.chapterTitle}
                </span>
                {editingSide !== 'current' ? (
                  <button
                    type="button"
                    onClick={() => startEditing('current')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Rewrite</span>
                  </button>
                ) : null}
              </div>

              {editingSide === 'current' ? (
                <div className="space-y-3">
                  <textarea
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={6}
                    autoFocus
                    className="w-full rounded-md border border-[var(--amber-border)] bg-[var(--bg-canvas)] p-3 font-serif-book text-[17px] leading-[1.75] text-[var(--ink-primary)] focus:outline-none resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setEditingSide(null)}
                      className="px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => commitEdit(false)}
                      className="px-3 py-1 rounded border border-[var(--border-strong)] text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                    >
                      Save edit
                    </button>
                    <button
                      type="button"
                      onClick={() => commitEdit(true)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium hover:opacity-90 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Save &amp; Resolve</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="font-serif-book text-[18px] leading-[1.8] text-[var(--ink-primary)]">
                  {renderHighlightedExcerpt(conflict.currentExcerpt, conflict.currentPhrase)}
                </p>
              )}
            </div>
            <div className="mt-6 pt-3 border-t border-[var(--border-hairline)] font-mono-meta text-[11px] text-[var(--ink-muted)]">
              Ch. {conflict.chapterNumber} · Active Draft
            </div>
          </section>

          {/* Earlier Canon */}
          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 flex flex-col justify-between">
            <div>
              <div className="pb-3 mb-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                  Earlier Canon — Ch. {conflict.earlierChapterNumber}: {conflict.earlierChapterTitle}
                </span>
                {editingSide !== 'earlier' ? (
                  <button
                    type="button"
                    onClick={() => startEditing('earlier')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Rewrite</span>
                  </button>
                ) : null}
              </div>

              {editingSide === 'earlier' ? (
                <div className="space-y-3">
                  <textarea
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={6}
                    autoFocus
                    className="w-full rounded-md border border-[var(--amber-border)] bg-[var(--bg-canvas)] p-3 font-serif-book text-[17px] leading-[1.75] text-[var(--ink-primary)] focus:outline-none resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setEditingSide(null)}
                      className="px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => commitEdit(false)}
                      className="px-3 py-1 rounded border border-[var(--border-strong)] text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                    >
                      Save edit
                    </button>
                    <button
                      type="button"
                      onClick={() => commitEdit(true)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium hover:opacity-90 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Save &amp; Resolve</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="font-serif-book text-[18px] leading-[1.8] text-[var(--ink-primary)]">
                  {renderHighlightedExcerpt(conflict.earlierExcerpt, conflict.earlierPhrase)}
                </p>
              )}
            </div>
            <div className="mt-6 pt-3 border-t border-[var(--border-hairline)] font-mono-meta text-[11px] text-[var(--ink-muted)]">
              Ch. {conflict.earlierChapterNumber} · Established Canon
            </div>
          </section>
        </div>

        {/* Clean Horizontal Resolve Strip */}
        <div className="py-4 px-5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 mb-10 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-[var(--ink-secondary)] mr-2">Resolve:</span>
          {conflict.earlierPhrase.length <= 42 && conflict.currentPhrase.length <= 42 ? (
            <button
              type="button"
              onClick={() => onResolve(conflict.id, 'update-chapter')}
              className="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer"
            >
              Update Ch. {conflict.chapterNumber} to “{conflict.earlierPhrase}”
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onResolve(conflict.id, 'update-bible')}
            className="px-3 py-1.5 rounded-md text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-card)] hover:bg-[var(--hover)] cursor-pointer"
          >
            Update Story Bible to “{conflict.currentPhrase}”
          </button>
          <button
            type="button"
            onClick={() => onResolve(conflict.id, 'flag')}
            title="Marks this passage with a red underline in Write mode so you can rewrite it there"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--terra-ink)] bg-[var(--terra-tint)]/70 hover:bg-[var(--terra-tint)] border border-[var(--terra-border)] cursor-pointer"
          >
            <Flag className="w-3 h-3" />
            <span>Flag for rewrite in Write</span>
          </button>
          <button
            type="button"
            onClick={() => onResolve(conflict.id, 'dismiss')}
            className="px-3 py-1.5 rounded-md text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
          >
            Dismiss
          </button>
        </div>

        {/* Clean Story Bible Reference Dossier */}
        {entity ? (
          <section className="pt-6 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between mb-5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
                Story Bible · {entity.name}
              </span>
              <button
                type="button"
                onClick={() => onOpenFullProfile(entity)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 cursor-pointer"
              >
                <span>Open full entry</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 text-xs">
              <div className="md:col-span-5 space-y-2">
                {entity.imageDataUrl ? (
                  <img
                    src={entity.imageDataUrl}
                    alt={entity.name}
                    className="w-16 h-20 rounded-[3px] object-cover border border-[var(--border-strong)] mb-3"
                  />
                ) : null}
                <p className="text-[var(--ink-secondary)] leading-relaxed mb-3">{entity.summary}</p>
                {entity.traits.map((t) => (
                  <div key={t.label} className="flex justify-between gap-4 py-1 border-b border-[var(--border-hairline)]">
                    <span className="text-[var(--ink-muted)]">{t.label}</span>
                    <span className="text-[var(--ink-primary)] text-right">{t.value}</span>
                  </div>
                ))}
              </div>

              <div className="md:col-span-7 md:border-l md:border-[var(--border-hairline)] md:pl-8 space-y-2">
                <span className="text-[11px] text-[var(--ink-muted)] block mb-2">
                  Mentions Timeline
                </span>
                {entity.mentions.map((m, idx) => (
                  <p key={`${m.chapterId}-${idx}`} className="text-[var(--ink-secondary)] leading-relaxed">
                    <span className="font-mono-meta text-[11px] text-[var(--ink-primary)] mr-2">
                      Ch.{m.chapterNumber}
                    </span>
                    <span className="font-serif-book italic">{m.quote}</span>
                  </p>
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
