import { ArrowLeft, ArrowUpRight } from 'lucide-react';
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
  onOpenFullProfile
}: ContinuityResolverViewProps) {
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
          <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--terra-ink)] mb-1.5">
            Continuity Conflict · Item {conflictIndex + 1} of {totalConflicts}
          </p>
          <h1 className="font-serif-book text-3xl font-normal tracking-tight">
            {conflict.title}
          </h1>
        </header>

        {/* Side-by-Side Comparison */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 flex flex-col justify-between">
            <div>
              <div className="pb-3 mb-4 border-b border-[var(--border-hairline)] text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                Current Passage — Chapter {conflict.chapterNumber}: {conflict.chapterTitle}
              </div>
              <p className="font-serif-book text-[18px] leading-[1.8] text-[var(--ink-primary)]">
                {renderHighlightedExcerpt(conflict.currentExcerpt, conflict.currentPhrase)}
              </p>
            </div>
            <div className="mt-6 pt-3 border-t border-[var(--border-hairline)] font-mono-meta text-[11px] text-[var(--ink-muted)]">
              Ch. {conflict.chapterNumber} · p. {conflict.pageNumber} · Active Draft
            </div>
          </section>

          <section className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 flex flex-col justify-between">
            <div>
              <div className="pb-3 mb-4 border-b border-[var(--border-hairline)] text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                Earlier Canon — Chapter {conflict.earlierChapterNumber}: {conflict.earlierChapterTitle}
              </div>
              <p className="font-serif-book text-[18px] leading-[1.8] text-[var(--ink-primary)]">
                {renderHighlightedExcerpt(conflict.earlierExcerpt, conflict.earlierPhrase)}
              </p>
            </div>
            <div className="mt-6 pt-3 border-t border-[var(--border-hairline)] font-mono-meta text-[11px] text-[var(--ink-muted)]">
              Ch. {conflict.earlierChapterNumber} · p. {conflict.earlierPageNumber} · Established Canon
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
            className="px-3 py-1.5 rounded-md text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
          >
            Flag for rewrite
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
