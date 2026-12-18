import { ArrowRight, Check, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Chapter, PlotThread } from '../types';

interface PlotBoardViewProps {
  chapters: Chapter[];
  activeChapterNumber: number;
  threads: PlotThread[];
  isAuditingPlot: boolean;
  onAuditPlotThreads: () => void;
  onJumpToChapterNumber: (chapterNumber: number) => void;
  onToggleThreadResolved: (threadId: string) => void;
  onUpdateThread: (thread: PlotThread) => void;
  onDeleteThread: (threadId: string) => void;
  onAddThread: () => void;
}

const THREAD_TONES: Record<PlotThread['tone'], { bg: string; border: string; bar: string }> = {
  amber: {
    bg: 'bg-[var(--amber-tint)]',
    border: 'border-[var(--amber-border)]',
    bar: 'bg-[var(--amber-accent)]'
  },
  slate: {
    bg: 'bg-[var(--slate-tint)]',
    border: 'border-[var(--slate-border)]',
    bar: 'bg-[var(--slate-accent)]'
  },
  sage: {
    bg: 'bg-[var(--sage-tint)]',
    border: 'border-[var(--sage-border)]',
    bar: 'bg-[var(--sage-accent)]'
  },
  terra: {
    bg: 'bg-[var(--terra-tint)]',
    border: 'border-[var(--terra-border)]',
    bar: 'bg-[var(--terra-accent)]'
  }
};

export function PlotBoardView({
  chapters,
  activeChapterNumber,
  threads,
  isAuditingPlot,
  onAuditPlotThreads,
  onJumpToChapterNumber,
  onToggleThreadResolved,
  onUpdateThread,
  onDeleteThread,
  onAddThread
}: PlotBoardViewProps) {
  const [activeFilter, setActiveFilter] = useState<string>('All');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(threads[0]?.id ?? null);

  // 100% dynamic timeline columns derived from the actual book's chapters
  const totalSlots = useMemo(() => {
    const maxCh = Math.max(
      ...chapters.map((c) => c.number),
      ...threads.map((t) => t.endChapter),
      6
    );
    return Math.min(Math.max(maxCh, chapters.length), 24);
  }, [chapters, threads]);

  const chapterByNumber = useMemo(
    () => new Map(chapters.map((c) => [c.number, c])),
    [chapters]
  );

  const timelineSlots = useMemo(() => {
    const slots: { num: number; label: string; drafted: boolean }[] = [];
    for (let i = 1; i <= totalSlots; i++) {
      const ch = chapterByNumber.get(i);
      slots.push({
        num: i,
        label: ch ? ch.title : 'Planned',
        drafted: Boolean(ch)
      });
    }
    return slots;
  }, [totalSlots, chapterByNumber]);

  const elapsedDays = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const ch of chapters) {
      const label = ch.dayLabel?.trim();
      if (label && !seen.has(label)) {
        seen.add(label);
        list.push(label);
      }
    }
    return list;
  }, [chapters]);

  const activeLocations = useMemo(() => {
    const list: string[] = [];
    for (const ch of chapters) {
      const loc = ch.location?.trim();
      if (loc && loc !== 'Unset' && loc !== 'TBD' && list[list.length - 1] !== loc) {
        list.push(loc);
      }
    }
    return list;
  }, [chapters]);

  const visibleThreads = threads.filter((t) => {
    if (activeFilter === 'All') return true;
    if (activeFilter === 'Resolved') return t.status === 'resolved';
    return t.category === activeFilter;
  });

  const resolvedCount = threads.filter((t) => t.status === 'resolved').length;
  const openCount = threads.length - resolvedCount;
  const selectedThread = threads.find((t) => t.id === selectedThreadId) ?? threads[0] ?? null;

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
      {/* Main Timeline Canvas */}
      <div className="flex-1 overflow-y-auto px-8 md:px-12 py-9 space-y-8">
        {/* Dynamic Chapter Strip */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
              Chapter Timeline ({chapters.length} drafted)
            </h2>
            <span className="text-[11px] text-[var(--ink-muted)]">Select a chapter to open</span>
          </div>
          <div className="overflow-x-auto pt-2 pb-1">
            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${totalSlots}, minmax(74px, 1fr))`,
                minWidth: `${totalSlots * 78}px`
              }}
            >
              {timelineSlots.map((ch) => {
                const isActive = ch.num === activeChapterNumber;
                return (
                  <button
                    key={ch.num}
                    type="button"
                    onClick={() => onJumpToChapterNumber(ch.num)}
                    className={`relative rounded-md px-2 py-2 text-left border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--amber-tint)] border-[var(--amber-accent)]'
                        : !ch.drafted
                          ? 'bg-transparent border-dashed border-[var(--border-hairline)] text-[var(--ink-muted)]'
                          : 'bg-[var(--bg-card)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {isActive ? (
                      <span className="w-2 h-2 rounded-full bg-[var(--amber-accent)] absolute -top-1 left-1/2 -translate-x-1/2" />
                    ) : null}
                    <div className="font-mono-meta text-[11px] font-medium">Ch.{ch.num}</div>
                    <div className="text-[11px] text-[var(--ink-secondary)] truncate mt-0.5" title={ch.label}>
                      {ch.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Dynamic Elapsed Time + Locations */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6 border-t border-[var(--border-hairline)]">
          <div className="lg:col-span-5">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)] mb-2.5">
              Elapsed Time
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {elapsedDays.length > 0 ? (
                elapsedDays.map((day, idx) => (
                  <span key={day} className="inline-flex items-center gap-2">
                    <span className="font-mono-meta text-[11px] text-[var(--ink-primary)]">{day}</span>
                    {idx < elapsedDays.length - 1 ? (
                      <span className="text-[var(--ink-muted)]">—</span>
                    ) : null}
                  </span>
                ))
              ) : (
                <span className="text-[var(--ink-muted)]">Set day labels in Write Mode headers</span>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)] mb-2.5">
              Locations Sequence
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
              {activeLocations.length > 0 ? (
                activeLocations.map((loc, idx) => (
                  <span key={`${loc}-${idx}`} className="inline-flex items-center gap-1.5">
                    <span className="text-[var(--ink-primary)]">{loc}</span>
                    {idx < activeLocations.length - 1 ? (
                      <ArrowRight className="w-3 h-3 text-[var(--ink-muted)]" />
                    ) : null}
                  </span>
                ))
              ) : (
                <span className="text-[var(--ink-muted)]">Set chapter locations in Write Mode headers</span>
              )}
            </div>
          </div>
        </section>

        {/* Threads Gantt Board */}
        <section className="pt-6 border-t border-[var(--border-hairline)]">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-secondary)]">
              Open & Resolved Threads
            </h3>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={isAuditingPlot}
                onClick={onAuditPlotThreads}
                className="text-xs font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 disabled:opacity-50 cursor-pointer"
              >
                {isAuditingPlot ? 'Auditing plot…' : 'Audit with AI'}
              </button>
              <button
                type="button"
                onClick={onAddThread}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add thread</span>
              </button>
            </div>
          </div>

          {visibleThreads.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-[var(--border-hairline)] rounded-lg">
              <p className="font-serif-book text-base text-[var(--ink-secondary)]">
                No plot threads tracked yet.
              </p>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                Click “Add thread” to track a Chekhov’s gun manually, or “Audit with AI” to map them automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto pb-2">
              <div className="space-y-2.5 relative" style={{ minWidth: `${totalSlots * 78}px` }}>
                <div
                  className="absolute inset-0 grid pointer-events-none"
                  style={{ gridTemplateColumns: `repeat(${totalSlots}, 1fr)` }}
                >
                  {timelineSlots.map((c) => (
                    <div
                      key={c.num}
                      className="border-r border-[var(--border-hairline)] last:border-r-0"
                    />
                  ))}
                </div>

                {visibleThreads.map((thread) => {
                  const tone = THREAD_TONES[thread.status === 'resolved' ? 'sage' : thread.tone];
                  const clampedStart = Math.max(1, Math.min(totalSlots, thread.startChapter));
                  const clampedEnd = Math.max(clampedStart, Math.min(totalSlots, thread.endChapter));
                  const leftPct = ((clampedStart - 1) / totalSlots) * 100;
                  const widthPct = ((clampedEnd - clampedStart + 1) / totalSlots) * 100;
                  const isSelected = selectedThread?.id === thread.id;

                  return (
                    <div key={thread.id} className="relative h-14">
                      <button
                        type="button"
                        onClick={() => setSelectedThreadId(thread.id)}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute inset-y-0 rounded-md border ${tone.bg} ${tone.border} overflow-hidden text-left pl-3.5 pr-3 py-2 flex flex-col justify-center transition-all cursor-pointer ${
                          isSelected ? 'ring-1 ring-[var(--ink-primary)]' : ''
                        }`}
                      >
                        <span className={`absolute inset-y-0 left-0 w-1 ${tone.bar}`} />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--ink-primary)] truncate">
                            {thread.title}
                          </span>
                          {thread.status === 'resolved' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--sage-ink)] shrink-0">
                              <Check className="w-3 h-3" />
                              Resolved
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[11px] text-[var(--ink-secondary)] truncate mt-0.5">
                          {thread.statusText}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Editable Selected Thread Detail Strip */}
          {selectedThread ? (
            <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-meta text-[var(--ink-muted)]">
                    <span>Setup Ch.</span>
                    <input
                      type="number"
                      min={1}
                      max={totalSlots}
                      value={selectedThread.startChapter}
                      onChange={(e) => {
                        const start = Math.max(1, Number(e.target.value) || 1);
                        onUpdateThread({
                          ...selectedThread,
                          startChapter: start,
                          endChapter: Math.max(start, selectedThread.endChapter)
                        });
                      }}
                      className="w-12 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-transparent text-[var(--ink-primary)]"
                    />
                    <span>→ Latest Ch.</span>
                    <input
                      type="number"
                      min={selectedThread.startChapter}
                      max={totalSlots}
                      value={selectedThread.endChapter}
                      onChange={(e) => {
                        const end = Math.max(selectedThread.startChapter, Number(e.target.value) || selectedThread.startChapter);
                        onUpdateThread({ ...selectedThread, endChapter: end });
                      }}
                      className="w-12 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-transparent text-[var(--ink-primary)]"
                    />
                    <span>· {selectedThread.category}</span>
                  </div>
                  <input
                    type="text"
                    value={selectedThread.title}
                    onChange={(e) => onUpdateThread({ ...selectedThread, title: e.target.value })}
                    className="w-full font-serif-book text-lg text-[var(--ink-primary)] bg-transparent border-b border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--border-strong)] focus:outline-none pb-0.5"
                  />
                  <input
                    type="text"
                    value={selectedThread.notes}
                    onChange={(e) => onUpdateThread({ ...selectedThread, notes: e.target.value })}
                    placeholder="Add editorial notes about this thread…"
                    className="w-full text-xs text-[var(--ink-secondary)] bg-transparent border-b border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--border-strong)] focus:outline-none pb-0.5"
                  />
                </div>
                <div className="flex items-center gap-2.5 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => onJumpToChapterNumber(selectedThread.startChapter)}
                    className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
                  >
                    Open Ch. {selectedThread.startChapter}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleThreadResolved(selectedThread.id)}
                    className="px-3 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium hover:opacity-90 cursor-pointer"
                  >
                    {selectedThread.status === 'resolved' ? 'Re-open' : 'Mark resolved'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteThread(selectedThread.id);
                      setSelectedThreadId(null);
                    }}
                    title="Delete thread"
                    className="p-1.5 rounded text-[var(--ink-muted)] hover:text-[var(--terra-ink)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {/* Quiet Right Filter & Summary Rail */}
      <aside className="w-60 border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 p-5 shrink-0 hidden lg:flex flex-col gap-6">
        <div>
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-2.5">
            Filter Threads
          </h4>
          <div className="space-y-0.5">
            {[
              { id: 'All', label: `All Threads (${threads.length})` },
              { id: "Chekhov's Guns", label: "Chekhov's Guns" },
              { id: 'Unresolved Subplots', label: 'Unresolved Subplots' },
              { id: 'Resolved', label: `Resolved (${resolvedCount})` },
              { id: 'Suspense / Pacing', label: 'Suspense / Pacing' }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFilter(f.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  activeFilter === f.id
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-5 border-t border-[var(--border-hairline)] space-y-2 text-xs">
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-2.5">
            Summary
          </h4>
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Chapters</span>
            <span className="font-mono-meta text-[var(--ink-primary)]">{chapters.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Time span</span>
            <span className="font-mono-meta text-[var(--ink-primary)]">
              {elapsedDays.length > 1
                ? `${elapsedDays[0]}–${elapsedDays[elapsedDays.length - 1]}`
                : elapsedDays[0] || 'Unset'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Open threads</span>
            <span className="font-mono-meta text-[var(--ink-primary)]">{openCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--ink-secondary)]">Resolved</span>
            <span className="font-mono-meta text-[var(--sage-ink)]">{resolvedCount}</span>
          </div>
        </div>
      </aside>
    </div>
  );
}
