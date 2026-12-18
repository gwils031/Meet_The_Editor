import { RefreshCw } from 'lucide-react';
import type { BookProject, EditorialReviewFinding } from '../types';
import { computeManuscriptHash } from '../engine/editorialReview';

interface EditorialReviewViewProps {
  book: BookProject;
  isRunning: boolean;
  onRunReview: () => void;
  onJumpToChapterNumber: (chapterNumber: number) => void;
}

const SEVERITY_META: Record<
  EditorialReviewFinding['severity'],
  { label: string; dot: string; text: string }
> = {
  major: {
    label: 'Major',
    dot: 'bg-[var(--terra-accent)]',
    text: 'text-[var(--terra-ink)]'
  },
  moderate: {
    label: 'Moderate',
    dot: 'bg-[var(--amber-accent)]',
    text: 'text-[var(--amber-ink)]'
  },
  note: {
    label: 'Note',
    dot: 'bg-[var(--ink-muted)]',
    text: 'text-[var(--ink-muted)]'
  }
};

export function EditorialReviewView({
  book,
  isRunning,
  onRunReview,
  onJumpToChapterNumber
}: EditorialReviewViewProps) {
  const review = book.editorialReview;
  const isNonfiction = book.settings.bookType === 'nonfiction';
  const currentHash = computeManuscriptHash(book);
  const isStale = Boolean(review && review.manuscriptHash !== currentHash);

  if (!review) {
    return (
      <div className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]">
        <div className="max-w-2xl mx-auto pt-10">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-1.5">
            Developmental Edit
          </p>
          <h1 className="font-serif-book text-3xl font-normal tracking-tight mb-4">
            Editorial Review
          </h1>
          <p className="text-[14px] text-[var(--ink-secondary)] leading-relaxed mb-6">
            {isNonfiction
              ? 'Get a big-picture developmental editor’s letter covering your core logic, definitions, thesis consistency, voice, chapter flow, and conclusion—distinct from line-level grammar and copyediting.'
              : 'Get a big-picture developmental editor’s letter covering your story’s internal rules (separating intentional paradoxes from missing explanations), character motivation, dialogue patterns, scene causality, and ending payoff.'}
          </p>

          <div className="border-t border-[var(--border-hairline)] pt-6 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={isRunning}
              onClick={onRunReview}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
              <span>{isRunning ? 'Writing editorial letter…' : 'Write editorial letter'}</span>
            </button>
            <span className="text-xs text-[var(--ink-muted)]">
              On-demand only · uses 1 AI request · never runs automatically
            </span>
          </div>
        </div>
      </div>
    );
  }

  const formattedDate = (() => {
    try {
      return new Date(review.generatedAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      });
    } catch {
      return '';
    }
  })();

  return (
    <div className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]">
      <div className="max-w-3xl mx-auto">
        {/* Letter Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[var(--border-hairline)]">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-1">
              Developmental Edit
            </p>
            <h1 className="font-serif-book text-3xl font-normal tracking-tight">
              Editorial Letter
            </h1>
            <div className="flex flex-wrap items-center gap-2.5 mt-2 text-xs text-[var(--ink-muted)]">
              {formattedDate ? <span>Written {formattedDate}</span> : null}
              {isStale ? (
                <>
                  <span>·</span>
                  <span className="text-[var(--amber-ink)] font-medium">
                    Manuscript changed since this review
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={onRunReview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--hover)] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? 'Regenerating…' : 'Regenerate'}</span>
          </button>
        </div>

        {/* Overall Assessment */}
        <section className="py-7 border-b border-[var(--border-hairline)]">
          <h2 className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-3">
            Overall Assessment
          </h2>
          <p className="font-serif-book text-[16.5px] leading-[1.7] text-[var(--ink-primary)]">
            {review.overview}
          </p>
        </section>

        {/* What's Working */}
        {review.strengths.length > 0 ? (
          <section className="py-7 border-b border-[var(--border-hairline)]">
            <h2 className="text-[11px] uppercase tracking-[0.14em] text-[var(--sage-ink)] mb-4">
              What’s Working
            </h2>
            <div className="space-y-4">
              {review.strengths.map((item, idx) => (
                <div key={idx} className="pl-3.5 border-l-2 border-[var(--sage-accent)]/60">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-serif-book text-[17px] text-[var(--ink-primary)]">
                      {item.title}
                    </h3>
                    {item.chapterNumber ? (
                      <button
                        type="button"
                        onClick={() => onJumpToChapterNumber(item.chapterNumber!)}
                        className="font-mono-meta text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:underline underline-offset-2 cursor-pointer"
                      >
                        Ch. {item.chapterNumber}
                      </button>
                    ) : null}
                  </div>
                  <p className="text-[13.5px] text-[var(--ink-secondary)] leading-relaxed mt-1">
                    {item.detail}
                  </p>
                  {item.quote ? (
                    <p className="font-serif-book italic text-[13px] text-[var(--ink-muted)] mt-1.5">
                      “{item.quote}”
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Editorial Lenses */}
        <div className="divide-y divide-[var(--border-hairline)]">
          {review.sections.map((section) => (
            <section key={section.key} className="py-8">
              <h2 className="font-serif-book text-2xl font-normal text-[var(--ink-primary)] mb-5">
                {section.title}
              </h2>

              <div className="space-y-6">
                {section.findings.map((finding, fIdx) => {
                  const sev = SEVERITY_META[finding.severity];
                  return (
                    <article key={fIdx} className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sev.dot}`} />
                          <h3 className="font-serif-book text-[18px] text-[var(--ink-primary)]">
                            {finding.title}
                          </h3>
                        </div>
                        <span className={`text-[11px] font-medium ${sev.text}`}>{sev.label}</span>
                      </div>

                      <p className="text-[13.5px] text-[var(--ink-secondary)] leading-relaxed pl-3.5">
                        {finding.detail}
                      </p>

                      {finding.suggestion ? (
                        <p className="text-[13px] text-[var(--ink-primary)] leading-relaxed pl-3.5">
                          <span className="text-[11px] uppercase tracking-[0.1em] text-[var(--ink-muted)] mr-1.5">
                            Direction:
                          </span>
                          {finding.suggestion}
                        </p>
                      ) : null}

                      {finding.evidence.length > 0 || finding.chapters.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1 pl-3.5 text-[11px]">
                          {finding.evidence.map((ev, eIdx) => (
                            <button
                              key={eIdx}
                              type="button"
                              onClick={() => onJumpToChapterNumber(ev.chapterNumber)}
                              title={`Jump to Chapter ${ev.chapterNumber}`}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] text-left cursor-pointer"
                            >
                              <span className="font-mono-meta text-[10.5px] text-[var(--ink-muted)]">
                                {ev.paragraphId || `Ch. ${ev.chapterNumber}`}
                              </span>
                              <span className="italic truncate max-w-[260px]">“{ev.quote}”</span>
                            </button>
                          ))}

                          {finding.evidence.length === 0 &&
                            finding.chapters.map((chNum) => (
                              <button
                                key={chNum}
                                type="button"
                                onClick={() => onJumpToChapterNumber(chNum)}
                                className="font-mono-meta px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                              >
                                Ch. {chNum}
                              </button>
                            ))}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Top Revision Priorities */}
        {review.priorities.length > 0 ? (
          <section className="py-7 border-t border-[var(--border-hairline)]">
            <h2 className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-4">
              Revision Priorities
            </h2>
            <ol className="space-y-2.5">
              {review.priorities.map((priority, idx) => (
                <li
                  key={idx}
                  className="flex items-baseline gap-3 text-[13.5px] text-[var(--ink-primary)] leading-relaxed"
                >
                  <span className="font-mono-meta text-[11px] text-[var(--ink-muted)] w-4 shrink-0">
                    {idx + 1}.
                  </span>
                  <span>{priority}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
    </div>
  );
}
