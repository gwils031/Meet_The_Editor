import { saveAs } from 'file-saver';
import { Check, Download, RefreshCw } from 'lucide-react';
import type { BookProject, EditorialReviewFinding, EditorialReviewReport } from '../types';
import { computeManuscriptHash } from '../engine/editorialReview';

interface EditorialReviewViewProps {
  book: BookProject;
  isRunning: boolean;
  onRunReview: () => void;
  onJumpToChapterNumber: (chapterNumber: number) => void;
  onToggleFindingAddressed: (findingId: string) => void;
  onTogglePriorityAddressed: (priorityIndex: number) => void;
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

function resolveFindingId(sectionKey: string, idx: number, finding: EditorialReviewFinding): string {
  return finding.id || `finding-${sectionKey}-${idx}`;
}

function buildEditorialLetterMarkdown(book: BookProject, review: EditorialReviewReport): string {
  const lines: string[] = [
    `# Editorial Letter: ${book.title}`,
    `Generated: ${new Date(review.generatedAt).toLocaleString()}`,
    '',
    '## Overall Assessment',
    review.overview,
    ''
  ];

  if (review.strengths.length > 0) {
    lines.push('## What’s Working', '');
    for (const s of review.strengths) {
      const ch = s.chapterNumber ? ` (Ch. ${s.chapterNumber})` : '';
      lines.push(`### ${s.title}${ch}`, s.detail);
      if (s.quote) lines.push(`> “${s.quote}”`);
      lines.push('');
    }
  }

  for (const section of review.sections) {
    lines.push(`## ${section.title}`, '');
    section.findings.forEach((f, idx) => {
      const statusTag = f.addressed ? ' [Addressed]' : '';
      lines.push(`### ${idx + 1}. ${f.title} (${f.severity.toUpperCase()})${statusTag}`);
      lines.push('', f.detail);
      if (f.whyItMatters) {
        lines.push('', `**Why it matters:** ${f.whyItMatters}`);
      }
      const steps = f.howToFix && f.howToFix.length > 0 ? f.howToFix : f.suggestion ? [f.suggestion] : [];
      if (steps.length > 0) {
        lines.push('', '**How to fix:**');
        steps.forEach((step, sIdx) => lines.push(`${sIdx + 1}. ${step}`));
      }
      if (f.evidence.length > 0) {
        lines.push('', '**Evidence:**');
        for (const ev of f.evidence) {
          lines.push(`- ${ev.paragraphId || `Ch. ${ev.chapterNumber}`}: “${ev.quote}”`);
        }
      }
      lines.push('');
    });
  }

  if (review.chapterNotes && review.chapterNotes.length > 0) {
    lines.push('## Chapter-by-Chapter Arc', '');
    for (const cn of review.chapterNotes) {
      lines.push(`### Chapter ${cn.chapterNumber} — ${cn.roleInArc}`);
      lines.push(cn.assessment);
      if (cn.keyFix) lines.push(`**Highest-leverage fix:** ${cn.keyFix}`);
      lines.push('');
    }
  }

  if (review.priorities.length > 0) {
    lines.push('## Revision Priorities', '');
    const addressedSet = new Set(review.addressedPriorities ?? []);
    review.priorities.forEach((p, idx) => {
      const clean = p.replace(/^\s*\d+[.)]\s+/, '').trim();
      const check = addressedSet.has(idx) ? 'x' : ' ';
      lines.push(`${idx + 1}. [${check}] ${clean}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

export function EditorialReviewView({
  book,
  isRunning,
  onRunReview,
  onJumpToChapterNumber,
  onToggleFindingAddressed,
  onTogglePriorityAddressed
}: EditorialReviewViewProps) {
  const review = book.editorialReview;
  const isNonfiction = book.settings.bookType === 'nonfiction';
  const currentHash = computeManuscriptHash(book);
  const isStale = Boolean(review && review.manuscriptHash !== currentHash);

  if (!review) {
    return (
      <div
        data-tour-feature="editorial-letter-panel"
        className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]"
      >
        <div className="max-w-2xl mx-auto pt-10">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-1.5">
            Developmental Edit
          </p>
          <h1 className="font-serif-book text-3xl font-normal tracking-tight mb-4">
            Editorial Review
          </h1>
          <p className="text-[14px] text-[var(--ink-secondary)] leading-relaxed mb-6">
            {isNonfiction
              ? 'Get a full developmental editor’s letter scaled to your manuscript—diagnosing logic gaps, thesis drift, voice patterns, chapter-by-chapter structural flow, and step-by-step fixes to apply in revision.'
              : 'Get a full developmental editor’s letter scaled to your manuscript—separating intentional paradoxes from missing rules, diagnosing character motivation, dialogue patterns, scene causality, chapter-by-chapter structure, and concrete step-by-step fixes.'}
          </p>

          <div className="border-t border-[var(--border-hairline)] pt-6 flex flex-wrap items-center gap-4">
            <button
              type="button"
              data-tour="review-run-letter"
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

  const allFindings = review.sections.flatMap((s) => s.findings);
  const addressedCount = allFindings.filter((f) => f.addressed).length;
  const addressedPrioritySet = new Set(review.addressedPriorities ?? []);
  const overviewParagraphs = review.overview
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const handleExportMarkdown = () => {
    const md = buildEditorialLetterMarkdown(book, review);
    const safeTitle = book.title.replace(/[<>:"/\\|?*]+/g, '').trim() || 'Book';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    saveAs(blob, `${safeTitle} - Editorial Letter.md`);
  };

  return (
    <div
      data-tour-feature="editorial-letter-panel"
      className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]"
    >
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
              {allFindings.length > 0 ? (
                <>
                  <span>·</span>
                  <span>
                    {addressedCount} of {allFindings.length} notes addressed
                  </span>
                </>
              ) : null}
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportMarkdown}
              title="Download Editorial Letter as Markdown"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export (.md)</span>
            </button>
            <button
              type="button"
              data-tour="review-run-letter"
              disabled={isRunning}
              onClick={onRunReview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--hover)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
              <span>{isRunning ? 'Regenerating…' : 'Regenerate'}</span>
            </button>
          </div>
        </div>

        {/* Overall Assessment */}
        <section className="py-7 border-b border-[var(--border-hairline)]">
          <h2 className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-3">
            Overall Assessment
          </h2>
          <div className="space-y-3.5">
            {overviewParagraphs.map((para, idx) => (
              <p
                key={idx}
                className="font-serif-book text-[16.5px] leading-[1.7] text-[var(--ink-primary)]"
              >
                {para}
              </p>
            ))}
          </div>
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

              <div className="space-y-7">
                {section.findings.map((finding, fIdx) => {
                  const sev = SEVERITY_META[finding.severity];
                  const findingId = resolveFindingId(section.key, fIdx, finding);
                  const isAddressed = Boolean(finding.addressed);
                  const steps =
                    finding.howToFix && finding.howToFix.length > 0
                      ? finding.howToFix
                      : finding.suggestion
                        ? [finding.suggestion]
                        : [];

                  return (
                    <article key={findingId} className={`space-y-2.5 ${isAddressed ? 'opacity-65' : ''}`}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sev.dot}`} />
                          <h3
                            className={`font-serif-book text-[18px] ${
                              isAddressed
                                ? 'text-[var(--ink-secondary)] line-through decoration-[var(--border-strong)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {finding.title}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className={`text-[11px] font-medium ${sev.text}`}>{sev.label}</span>
                          <button
                            type="button"
                            onClick={() => onToggleFindingAddressed(findingId)}
                            title={isAddressed ? 'Re-open note' : 'Mark note addressed'}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                              isAddressed
                                ? 'text-[var(--sage-ink)] bg-[var(--sage-tint)] hover:opacity-85'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                            <span>{isAddressed ? 'Addressed' : 'Mark addressed'}</span>
                          </button>
                        </div>
                      </div>

                      <p className="text-[13.5px] text-[var(--ink-secondary)] leading-relaxed pl-3.5">
                        {finding.detail}
                      </p>

                      {finding.whyItMatters ? (
                        <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed pl-3.5 border-l border-[var(--border-strong)] ml-3.5">
                          <span className="text-[11px] uppercase tracking-[0.1em] text-[var(--ink-muted)] mr-1.5">
                            Why it matters:
                          </span>
                          {finding.whyItMatters}
                        </p>
                      ) : null}

                      {steps.length > 0 ? (
                        <div className="pl-3.5 space-y-1.5">
                          <span className="block text-[11px] uppercase tracking-[0.1em] text-[var(--ink-muted)]">
                            {steps.length > 1 ? 'How to fix' : 'Direction'}
                          </span>
                          {steps.length === 1 ? (
                            <p className="text-[13px] text-[var(--ink-primary)] leading-relaxed">
                              {steps[0]}
                            </p>
                          ) : (
                            <ol className="space-y-1.5">
                              {steps.map((step, sIdx) => (
                                <li
                                  key={sIdx}
                                  className="flex items-baseline gap-2 text-[13px] text-[var(--ink-primary)] leading-relaxed"
                                >
                                  <span className="font-mono-meta text-[11px] text-[var(--ink-muted)] shrink-0">
                                    {sIdx + 1}.
                                  </span>
                                  <span>{step}</span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </div>
                      ) : null}

                      {finding.evidence.length > 0 || finding.chapters.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 pl-3.5 text-[11px]">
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

        {/* Chapter-by-Chapter Structural Arc */}
        {review.chapterNotes && review.chapterNotes.length > 0 ? (
          <section className="py-8 border-t border-[var(--border-hairline)]">
            <h2 className="font-serif-book text-2xl font-normal text-[var(--ink-primary)] mb-5">
              Chapter-by-Chapter Arc
            </h2>
            <div className="divide-y divide-[var(--border-hairline)]">
              {review.chapterNotes.map((cn) => {
                const matchedChapter = book.chapters.find((c) => c.number === cn.chapterNumber);
                return (
                  <div key={cn.chapterNumber} className="py-4 space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onJumpToChapterNumber(cn.chapterNumber)}
                        className="font-serif-book text-[17px] text-[var(--ink-primary)] hover:underline underline-offset-2 text-left cursor-pointer"
                      >
                        <span className="font-mono-meta text-[12px] text-[var(--ink-muted)] mr-2">
                          Ch. {cn.chapterNumber}
                        </span>
                        {matchedChapter?.title ? `${matchedChapter.title} · ` : ''}
                        <span className="text-[var(--ink-secondary)] italic">{cn.roleInArc}</span>
                      </button>
                    </div>
                    {cn.assessment ? (
                      <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed">
                        {cn.assessment}
                      </p>
                    ) : null}
                    {cn.keyFix ? (
                      <p className="text-[13px] text-[var(--ink-primary)] leading-relaxed">
                        <span className="text-[11px] uppercase tracking-[0.1em] text-[var(--ink-muted)] mr-1.5">
                          Key fix:
                        </span>
                        {cn.keyFix}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Top Revision Priorities */}
        {review.priorities.length > 0 ? (
          <section className="py-7 border-t border-[var(--border-hairline)]">
            <h2 className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-4">
              Revision Priorities
            </h2>
            <ol className="space-y-2.5">
              {review.priorities.map((priority, idx) => {
                const isDone = addressedPrioritySet.has(idx);
                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => onTogglePriorityAddressed(idx)}
                      className="w-full flex items-baseline gap-3 text-left text-[13.5px] leading-relaxed group cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 translate-y-0.5 transition-colors ${
                          isDone
                            ? 'bg-[var(--sage-tint)] border-[var(--sage-border)] text-[var(--sage-ink)]'
                            : 'border-[var(--border-strong)] text-transparent group-hover:border-[var(--ink-secondary)]'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                      </span>
                      <span className="font-mono-meta text-[11px] text-[var(--ink-muted)] w-4 shrink-0">
                        {idx + 1}.
                      </span>
                      <span
                        className={
                          isDone
                            ? 'text-[var(--ink-muted)] line-through decoration-[var(--border-strong)]'
                            : 'text-[var(--ink-primary)]'
                        }
                      >
                        {priority.replace(/^\s*\d+[.)]\s+/, '').trim()}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
      </div>
    </div>
  );
}
