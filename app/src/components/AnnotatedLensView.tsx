import { ArrowLeftRight, Check, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  Chapter,
  ContinuityConflict,
  MechanicsAlert,
  PolishNote
} from '../types';

interface AnnotatedLensViewProps {
  lens: 'continuity' | 'grammar';
  chapter: Chapter;
  conflicts: ContinuityConflict[];
  mechanicsAlerts: MechanicsAlert[];
  polishNotes: PolishNote[];
  isFocusMode: boolean;
  isAuditingPolish: boolean;
  onRunPolishAudit: () => void;
  onOpenConflictResolver: (conflictId: string) => void;
  onQuickDismissConflict: (conflictId: string) => void;
  onJumpToChapter: (chapterId: string) => void;
  onApplyMechanicsFix: (alertId: string) => void;
  onDismissMechanics: (alertId: string) => void;
  onAddWordToDictionary: (word: string, alertId: string) => void;
  onActionPolish: (
    noteId: string,
    action: 'mark' | 'dismiss' | 'replace',
    replacement?: string
  ) => void;
  onUpdateParagraph: (paragraphIndex: number, nextText: string) => void;
  onStartReadAloud: () => void;
}

interface AnchorPopoverState {
  id: string;
  kind: 'continuity' | 'mechanics' | 'polish';
  top: number;
  left: number;
}

interface HighlightSpan {
  start: number;
  end: number;
  id: string;
  className: string;
  kind: 'continuity' | 'mechanics' | 'polish';
}

function renderInlineMarkdown(segment: string, keyPrefix: string): React.ReactNode {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const m of segment.matchAll(tokenRe)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) {
      parts.push(segment.slice(lastIndex, idx));
    }
    const token = m[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={`${keyPrefix}-b-${idx}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={`${keyPrefix}-i-${idx}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex === 0) return segment;
  if (lastIndex < segment.length) {
    parts.push(segment.slice(lastIndex));
  }
  return parts;
}

export function AnnotatedLensView({
  lens,
  chapter,
  conflicts,
  mechanicsAlerts,
  polishNotes,
  isFocusMode,
  isAuditingPolish,
  onRunPolishAudit,
  onOpenConflictResolver,
  onQuickDismissConflict,
  onJumpToChapter,
  onApplyMechanicsFix,
  onDismissMechanics,
  onAddWordToDictionary,
  onActionPolish,
  onUpdateParagraph,
  onStartReadAloud
}: AnnotatedLensViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [popover, setPopover] = useState<AnchorPopoverState | null>(null);
  const [grammarFilter, setGrammarFilter] = useState<'all' | 'grammar' | 'style'>('all');
  const [expandedAlternativesId, setExpandedAlternativesId] = useState<string | null>(null);
  const [editingParaIndex, setEditingParaIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const readerContainerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPopover(null);
    setSelectedId(null);
    setEditingParaIndex(null);
  }, [lens, chapter.id]);

  useEffect(() => {
    if (!popover) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopover(null);
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest('[data-inline-suggestion="true"]')) return;
      setPopover(null);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [popover]);

  const openConflicts = conflicts.filter(
    (c) => c.chapterId === chapter.id && (c.status === 'open' || c.status === 'flagged')
  );
  const openMechanics = mechanicsAlerts.filter(
    (m) => m.chapterId === chapter.id && m.status === 'open'
  );
  const openPolish = polishNotes.filter((p) => p.chapterId === chapter.id && p.status === 'open');

  const showMechanics = lens === 'grammar' && (grammarFilter === 'all' || grammarFilter === 'grammar');
  const showPolish = lens === 'grammar' && (grammarFilter === 'all' || grammarFilter === 'style');

  const activeCount =
    lens === 'continuity'
      ? openConflicts.length
      : (showMechanics ? openMechanics.length : 0) + (showPolish ? openPolish.length : 0);

  const rightSidebarBg =
    lens === 'grammar' ? 'bg-[var(--slate-sidebar)]' : 'bg-[var(--bg-sidebar)]/65';

  const openAnchoredPopover = (
    el: HTMLElement,
    id: string,
    kind: 'continuity' | 'mechanics' | 'polish',
    forceOpen = false
  ) => {
    const container = readerContainerRef.current;
    if (!container) return;

    const elRect = el.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();

    const popoverWidth = 304;
    const rawLeft = elRect.left - containerRect.left;
    const maxLeft = Math.max(16, container.clientWidth - popoverWidth - 16);
    const clampedLeft = Math.min(Math.max(16, rawLeft), maxLeft);
    const top = elRect.bottom - containerRect.top + container.scrollTop + 8;

    setSelectedId(id);
    setPopover((prev) =>
      !forceOpen && prev?.id === id ? null : { id, kind, top, left: clampedLeft }
    );
  };

  const focusInlineSuggestion = (id: string, kind: 'continuity' | 'mechanics' | 'polish') => {
    setSelectedId(id);
    const container = readerContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-suggestion-id="${id}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    openAnchoredPopover(target, id, kind, true);
  };

  /**
   * Multi-span non-overlapping highlighter so EVERY issue in a paragraph is underlined simultaneously.
   */
  const renderParagraphWithHighlights = (text: string, pIndex: number) => {
    const candidates: {
      id: string;
      phrase: string;
      className: string;
      kind: 'continuity' | 'mechanics' | 'polish';
    }[] = [];

    if (lens === 'continuity') {
      for (const c of openConflicts) {
        candidates.push({
          id: c.id,
          phrase: c.currentPhrase,
          className: 'underline-continuity',
          kind: 'continuity'
        });
      }
    } else if (lens === 'grammar') {
      if (showMechanics) {
        for (const m of openMechanics) {
          if (m.paragraphIndex !== undefined && m.paragraphIndex !== pIndex) continue;
          candidates.push({
            id: m.id,
            phrase: m.matchText,
            className: 'underline-mechanics',
            kind: 'mechanics'
          });
        }
      }
      if (showPolish) {
        for (const p of openPolish) {
          if (p.paragraphIndex === pIndex && p.matchText.length < 48) {
            candidates.push({
              id: p.id,
              phrase: p.matchText,
              className: 'underline-polish',
              kind: 'polish'
            });
          }
        }
      }
    }

    const foundSpans: HighlightSpan[] = [];
    for (const c of candidates) {
      if (!c.phrase) continue;
      const idx = text.indexOf(c.phrase);
      if (idx !== -1) {
        foundSpans.push({
          start: idx,
          end: idx + c.phrase.length,
          id: c.id,
          className: c.className,
          kind: c.kind
        });
      }
    }

    if (foundSpans.length === 0) return renderInlineMarkdown(text, `p-${pIndex}`);

    // Sort by start position, then longer phrase first; filter out overlaps
    foundSpans.sort((a, b) => a.start - b.start || b.end - a.end);
    const nonOverlapping: HighlightSpan[] = [];
    let cursor = 0;
    for (const span of foundSpans) {
      if (span.start >= cursor) {
        nonOverlapping.push(span);
        cursor = span.end;
      }
    }

    const nodes: React.ReactNode[] = [];
    let pos = 0;
    for (const span of nonOverlapping) {
      if (span.start > pos) {
        nodes.push(renderInlineMarkdown(text.slice(pos, span.start), `p-${pIndex}-${pos}`));
      }
      nodes.push(
        <span
          key={`${span.id}-${span.start}`}
          role="button"
          tabIndex={0}
          data-inline-suggestion="true"
          data-suggestion-id={span.id}
          onClick={(e) => {
            e.stopPropagation();
            openAnchoredPopover(e.currentTarget, span.id, span.kind);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openAnchoredPopover(e.currentTarget, span.id, span.kind);
            }
          }}
          className={`${span.className} ${selectedId === span.id ? 'active' : ''} outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)] rounded-[2px]`}
        >
          {text.slice(span.start, span.end)}
        </span>
      );
      pos = span.end;
    }
    if (pos < text.length) {
      nodes.push(renderInlineMarkdown(text.slice(pos), `p-${pIndex}-end`));
    }

    return nodes;
  };

  const activePopoverConflict =
    popover?.kind === 'continuity' ? openConflicts.find((c) => c.id === popover.id) ?? null : null;
  const activePopoverMechanic =
    popover?.kind === 'mechanics' ? openMechanics.find((m) => m.id === popover.id) ?? null : null;
  const activePopoverPolish =
    popover?.kind === 'polish' ? openPolish.find((p) => p.id === popover.id) ?? null : null;

  return (
    <div
      data-tour-feature={lens === 'continuity' ? 'continuity-panel' : 'grammar-panel'}
      className="flex-1 flex min-h-0 overflow-hidden"
    >
      {/* Expansive Annotated Manuscript Reader */}
      <div
        ref={readerContainerRef}
        className="flex-1 overflow-y-auto px-8 sm:px-16 py-12 bg-[var(--bg-canvas)] relative"
      >
        <div className="max-w-[64ch] mx-auto">
          <header className="mb-9">
            <div className="flex items-center justify-between gap-4 text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-2.5">
              <span>
                Chapter {chapter.number} · {chapter.wordCount.toLocaleString()} words ·{' '}
                {lens === 'continuity' ? 'Continuity' : 'Grammar Check'}
              </span>
              <span className="normal-case tracking-normal hidden sm:inline">
                Double-click any paragraph to edit
              </span>
            </div>
            <h1 className="font-serif-book text-[34px] font-normal leading-[1.2] tracking-[-0.015em]">
              {chapter.title}
            </h1>
          </header>

          {/* Manuscript Prose */}
          <div className="space-y-6 font-serif-book text-[19px] leading-[1.85] text-[var(--ink-primary)]">
            {chapter.paragraphs.map((paragraph, pIdx) => {
              const hasBracket =
                showPolish &&
                openPolish.some((p) => p.isBracketed && p.paragraphIndex === pIdx);
              const isEditingThis = editingParaIndex === pIdx;

              return (
                <div
                  key={`${chapter.id}-p-${pIdx}`}
                  onDoubleClick={() => {
                    setPopover(null);
                    setEditingParaIndex(pIdx);
                    setEditingDraft(paragraph);
                  }}
                  className={
                    hasBracket
                      ? 'relative pl-5 -ml-5 border-l-2 border-[var(--ochre-accent)]'
                      : ''
                  }
                >
                  {isEditingThis ? (
                    <div className="rounded-lg border border-[var(--amber-border)] bg-[var(--bg-card)] p-3 font-sans">
                      <textarea
                        value={editingDraft}
                        onChange={(e) => setEditingDraft(e.target.value)}
                        rows={4}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingParaIndex(null);
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            onUpdateParagraph(pIdx, editingDraft);
                            setEditingParaIndex(null);
                          }
                        }}
                        className="w-full bg-transparent font-serif-book text-[18px] leading-[1.75] text-[var(--ink-primary)] resize-y focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
                        <button
                          type="button"
                          onClick={() => setEditingParaIndex(null)}
                          className="px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateParagraph(pIdx, editingDraft);
                            setEditingParaIndex(null);
                          }}
                          className="px-3 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium hover:opacity-90 cursor-pointer"
                        >
                          Save paragraph
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p>{renderParagraphWithHighlights(paragraph, pIdx)}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* GOOGLE DOCS-STYLE ANCHORED FLOATING POPOVER */}
        {popover && (activePopoverConflict || activePopoverMechanic || activePopoverPolish) ? (
          <div
            ref={popoverRef}
            style={{ top: popover.top, left: popover.left }}
            className="absolute z-40 w-[304px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)] p-3.5"
          >
            {activePopoverConflict ? (
              <div>
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div
                    className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                      activePopoverConflict.severity === 'note'
                        ? 'text-[var(--amber-ink)]'
                        : 'text-[var(--terra-ink)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        activePopoverConflict.severity === 'note'
                          ? 'bg-[var(--amber-accent)]'
                          : 'bg-[var(--terra-accent)]'
                      }`}
                    />
                    <span>{activePopoverConflict.shortLabel}</span>
                    {activePopoverConflict.severity === 'note' ? (
                      <span className="text-[10px] font-normal text-[var(--ink-muted)]">· Note</span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPopover(null)}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs font-medium text-[var(--ink-primary)] mb-1">
                  Ch. {activePopoverConflict.earlierChapterNumber} ‘{activePopoverConflict.earlierPhrase}’ → Ch.{' '}
                  {activePopoverConflict.chapterNumber} ‘{activePopoverConflict.currentPhrase}’
                </p>
                <p className="text-[11.5px] text-[var(--ink-secondary)] leading-relaxed mb-3">
                  {activePopoverConflict.summary}
                </p>
                <div className="flex items-center gap-2.5 pt-2.5 border-t border-[var(--border-hairline)] text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const id = activePopoverConflict.id;
                      setPopover(null);
                      onOpenConflictResolver(id);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-[11px] font-medium hover:opacity-90 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>Compare</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPopover(null);
                      onJumpToChapter(activePopoverConflict.earlierChapterId);
                    }}
                    className="text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
                  >
                    Ch. {activePopoverConflict.earlierChapterNumber}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onQuickDismissConflict(activePopoverConflict.id);
                      setPopover(null);
                    }}
                    className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}

            {activePopoverMechanic ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--slate-ink)]">
                    {activePopoverMechanic.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPopover(null)}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onApplyMechanicsFix(activePopoverMechanic.id);
                    setPopover(null);
                  }}
                  className="w-full text-left px-3 py-2 rounded-md bg-[var(--slate-tint)] hover:opacity-90 border border-[var(--slate-border)] transition-opacity mb-2 cursor-pointer"
                >
                  <span className="text-[11px] text-[var(--slate-ink)] block">Change to</span>
                  <span className="font-serif-book text-base font-medium text-[var(--ink-primary)]">
                    {activePopoverMechanic.replacement ?? activePopoverMechanic.fixLabel}
                  </span>
                </button>

                <p className="text-[11.5px] text-[var(--ink-secondary)] leading-relaxed mb-2.5">
                  {activePopoverMechanic.description}
                </p>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-[11px]">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        onDismissMechanics(activePopoverMechanic.id);
                        setPopover(null);
                      }}
                      className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      Ignore
                    </button>
                    {activePopoverMechanic.category === 'Spelling Variant' ? (
                      <button
                        type="button"
                        onClick={() => {
                          onAddWordToDictionary(
                            activePopoverMechanic.matchText,
                            activePopoverMechanic.id
                          );
                          setPopover(null);
                        }}
                        className="text-[var(--slate-ink)] hover:underline cursor-pointer"
                      >
                        Add to dictionary
                      </button>
                    ) : null}
                  </div>
                  <span className="text-[var(--ink-muted)]">Click to apply</span>
                </div>
              </div>
            ) : null}

            {activePopoverPolish ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ochre-ink)]">
                    {activePopoverPolish.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPopover(null)}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-xs font-medium text-[var(--ink-primary)] mb-1">
                  {activePopoverPolish.title}
                </p>
                <p className="text-[11.5px] text-[var(--ink-secondary)] leading-relaxed mb-2.5">
                  {activePopoverPolish.description}
                </p>

                {activePopoverPolish.alternatives ? (
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {activePopoverPolish.alternatives.map((alt) => (
                      <button
                        key={alt}
                        type="button"
                        onClick={() => {
                          onActionPolish(activePopoverPolish.id, 'replace', alt);
                          setPopover(null);
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--ochre-tint)] border border-[var(--ochre-border)] text-[11.5px] font-medium text-[var(--ink-primary)] hover:opacity-90 cursor-pointer"
                      >
                        “{alt}”
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="flex items-center gap-3 pt-2 border-t border-[var(--border-hairline)] text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const pIdx = activePopoverPolish.paragraphIndex;
                      setPopover(null);
                      setEditingParaIndex(pIdx);
                      setEditingDraft(chapter.paragraphs[pIdx] ?? '');
                    }}
                    className="font-medium text-[var(--ochre-ink)] hover:underline underline-offset-2 cursor-pointer"
                  >
                    Edit paragraph
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onActionPolish(activePopoverPolish.id, 'dismiss');
                      setPopover(null);
                    }}
                    className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Right Editorial Margin */}
      {!isFocusMode ? (
        <aside
          data-tour-feature="grammar-margin-panel"
          className={`w-72 lg:w-80 border-l border-[var(--border-hairline)] ${rightSidebarBg} flex flex-col shrink-0 overflow-hidden transition-colors duration-200`}
        >
          <div className="h-10 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
              {lens === 'continuity' ? 'Continuity' : 'Grammar Check'}
            </span>
            <div className="flex items-center gap-2.5">
              {lens === 'grammar' ? (
                <button
                  type="button"
                  data-tour="grammar-polish-ai"
                  disabled={isAuditingPolish}
                  onClick={onRunPolishAudit}
                  className="text-[11px] font-medium text-[var(--ochre-ink)] hover:underline underline-offset-2 disabled:opacity-50 cursor-pointer"
                >
                  {isAuditingPolish ? 'Polishing…' : 'Polish with AI'}
                </button>
              ) : null}
              <span className="font-mono-meta text-[11px] text-[var(--ink-muted)]">
                {activeCount === 0 ? 'Clear' : `${activeCount} open`}
              </span>
            </div>
          </div>

          {lens === 'grammar' ? (
            <div className="px-4 border-b border-[var(--border-hairline)] flex items-center gap-4 text-[11px] shrink-0">
              {(
                [
                  { id: 'all', label: `All (${openMechanics.length + openPolish.length})` },
                  { id: 'grammar', label: `Grammar (${openMechanics.length})` },
                  { id: 'style', label: `Style (${openPolish.length})` }
                ] as const
              ).map((tab) => {
                const active = grammarFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-tour={tab.id === 'style' ? 'grammar-filter-style' : undefined}
                    onClick={() => {
                      setGrammarFilter(tab.id);
                      setPopover(null);
                    }}
                    className={`py-2 -mb-px border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] font-medium'
                        : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {activeCount === 0 ? (
              <div className="px-5 py-12 text-center">
                <Check className="w-5 h-5 text-[var(--sage-ink)] mx-auto mb-2" />
                <p className="font-serif-book text-base text-[var(--ink-primary)]">
                  Chapter {chapter.number} is clear
                </p>
                <p className="text-xs text-[var(--ink-muted)] mt-1">
                  No remaining {lens === 'continuity' ? 'continuity' : 'grammar or style'} notes.
                </p>
              </div>
            ) : null}

            {lens === 'continuity'
              ? openConflicts.map((c) => (
                  <div
                    key={c.id}
                    onClick={() => focusInlineSuggestion(c.id, 'continuity')}
                    className={`px-4 py-4 transition-colors cursor-pointer ${
                      selectedId === c.id ? 'bg-[var(--bg-card)]/80' : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <div
                      className={`flex items-center gap-1.5 text-[11px] font-semibold mb-1 ${
                        c.severity === 'note' ? 'text-[var(--amber-ink)]' : 'text-[var(--terra-ink)]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          c.severity === 'note'
                            ? 'bg-[var(--amber-accent)]'
                            : 'bg-[var(--terra-accent)]'
                        }`}
                      />
                      <span>{c.shortLabel}</span>
                      {c.status === 'flagged' ? (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--terra-tint)] text-[var(--terra-ink)] text-[10px] font-medium">
                          Flagged
                        </span>
                      ) : c.severity === 'note' ? (
                        <span className="text-[10px] font-normal text-[var(--ink-muted)]">
                          · Verify if intentional
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs font-medium text-[var(--ink-primary)] mb-1">
                      Ch. {c.earlierChapterNumber} ‘{c.earlierPhrase}’ → Ch. {c.chapterNumber} ‘
                      {c.currentPhrase}’
                    </p>
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed mb-3">
                      {c.summary}
                    </p>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenConflictResolver(c.id);
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-[11px] font-medium hover:opacity-90 cursor-pointer"
                      >
                        Compare
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToChapter(c.earlierChapterId);
                        }}
                        className="text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
                      >
                        Ch. {c.earlierChapterNumber}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickDismissConflict(c.id);
                        }}
                        className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))
              : null}

            {showMechanics
              ? openMechanics.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => focusInlineSuggestion(m.id, 'mechanics')}
                    className={`px-4 py-4 transition-colors cursor-pointer ${
                      selectedId === m.id ? 'bg-[var(--bg-card)]/80' : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--slate-ink)] mb-1">
                      {m.category}
                    </div>
                    <p className="text-xs font-medium text-[var(--ink-primary)] mb-1">{m.title}</p>
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed mb-3">
                      {m.description}
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyMechanicsFix(m.id);
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--slate-accent)] text-white text-[11px] font-medium hover:opacity-90 cursor-pointer"
                      >
                        {m.fixLabel}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDismissMechanics(m.id);
                        }}
                        className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))
              : null}

            {showPolish
              ? openPolish.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => focusInlineSuggestion(p.id, 'polish')}
                    className={`px-4 py-4 transition-colors cursor-pointer ${
                      selectedId === p.id ? 'bg-[var(--bg-card)]/80' : 'hover:bg-[var(--hover)]'
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ochre-ink)] mb-1">
                      {p.category}
                    </div>
                    <p className="text-xs font-medium text-[var(--ink-primary)] mb-1">{p.title}</p>
                    <p className="text-xs text-[var(--ink-secondary)] leading-relaxed mb-3">
                      {p.description}
                    </p>

                    {p.alternatives && expandedAlternativesId === p.id ? (
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {p.alternatives.map((alt) => (
                          <button
                            key={alt}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onActionPolish(p.id, 'replace', alt);
                            }}
                            className="px-2 py-0.5 rounded border border-[var(--ochre-border)] bg-[var(--bg-card)] text-[11px] text-[var(--ink-primary)] hover:bg-[var(--ochre-tint)] cursor-pointer"
                          >
                            “{alt}”
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex items-center gap-3">
                      {p.alternatives ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedAlternativesId((prev) => (prev === p.id ? null : p.id));
                          }}
                          className="text-[11px] font-medium text-[var(--ochre-ink)] hover:underline underline-offset-2 cursor-pointer"
                        >
                          {expandedAlternativesId === p.id ? 'Hide ideas' : 'Alternatives'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onStartReadAloud();
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ochre-ink)] hover:underline underline-offset-2 cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>Listen</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onActionPolish(p.id, 'mark');
                        }}
                        className="text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        Mark
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onActionPolish(p.id, 'dismiss');
                        }}
                        className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))
              : null}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
