import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Chapter, PlotThread } from '../types';

interface PlotBoardViewProps {
  chapters: Chapter[];
  threads: PlotThread[];
  onJumpToChapterNumber: (chapterNumber: number) => void;
  onToggleThreadResolved: (threadId: string) => void;
  onUpdateThread: (thread: PlotThread) => void;
  onDeleteThread: (threadId: string) => void;
  onAddThread: () => void;
}

export function PlotBoardView({
  chapters,
  threads,
  onJumpToChapterNumber,
  onToggleThreadResolved,
  onUpdateThread,
  onDeleteThread,
  onAddThread
}: PlotBoardViewProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);

  const maxChapter = Math.max(1, ...chapters.map((c) => c.number));
  const resolvedCount = threads.filter((t) => t.status === 'resolved').length;
  const openCount = threads.length - resolvedCount;

  const visibleThreads = threads
    .filter((t) => {
      if (filter === 'open') return t.status !== 'resolved';
      if (filter === 'resolved') return t.status === 'resolved';
      return true;
    })
    .sort((a, b) => {
      // Surface Needs Payoff / Potential Plot Holes first, then Active, then Resolved
      const rank = (t: PlotThread) => {
        if (t.status === 'resolved') return 3;
        if (t.category === 'Unresolved Subplots' || t.category === "Chekhov's Guns") return 0;
        return 1;
      };
      return rank(a) - rank(b) || a.startChapter - b.startChapter;
    });

  const needsPayoffCount = threads.filter(
    (t) =>
      t.status !== 'resolved' &&
      (t.category === 'Unresolved Subplots' || t.category === "Chekhov's Guns")
  ).length;

  return (
    <div className="flex-1 overflow-y-auto px-8 md:px-14 py-10 bg-[var(--bg-canvas)]">
      <div className="max-w-3xl mx-auto">
        {/* Clean Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-1">
              Plot &amp; Threads
            </p>
            <h1 className="font-serif-book text-3xl font-normal tracking-tight">
              Story Arcs &amp; Setups
            </h1>
          </div>

          <button
            type="button"
            onClick={onAddThread}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add thread</span>
          </button>
        </div>

        {/* Minimal 3-Tab Filter Strip */}
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] mb-2 text-xs">
          <div className="flex items-center gap-5">
            {[
              { id: 'all' as const, label: `All (${threads.length})` },
              { id: 'open' as const, label: `Open & Unresolved (${openCount})` },
              { id: 'resolved' as const, label: `Resolved (${resolvedCount})` }
            ].map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`pb-2.5 -mb-px border-b-2 transition-colors cursor-pointer ${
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
          {needsPayoffCount > 0 ? (
            <span className="pb-2 text-[11px] text-[var(--terra-ink)] font-medium">
              {needsPayoffCount} needing payoff
            </span>
          ) : null}
        </div>

        {/* Clean Hairline-Separated Thread List */}
        {visibleThreads.length === 0 ? (
          <div className="py-16 text-center">
            <p className="font-serif-book text-lg text-[var(--ink-secondary)]">
              {threads.length === 0 ? 'No plot threads tracked yet.' : 'Nothing in this filter.'}
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-1.5">
              {threads.length === 0
                ? 'Click “Scan Book” in the top bar to map arcs and unresolved setups automatically, or add one manually.'
                : 'Switch filters above to view your other threads.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {visibleThreads.map((thread) => {
              const isResolved = thread.status === 'resolved';
              const isEditing = editingId === thread.id;
              const spanLabel =
                thread.startChapter === thread.endChapter
                  ? `Ch. ${thread.startChapter}`
                  : `Ch. ${thread.startChapter} → Ch. ${thread.endChapter}`;

              return (
                <article key={thread.id} className="py-5">
                  {isEditing ? (
                    <div className="space-y-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] p-4">
                      <input
                        type="text"
                        value={thread.title}
                        onChange={(e) => onUpdateThread({ ...thread, title: e.target.value })}
                        placeholder="Thread title"
                        className="w-full font-serif-book text-lg text-[var(--ink-primary)] bg-transparent border-b border-[var(--border-hairline)] focus:border-[var(--border-strong)] focus:outline-none pb-1"
                      />
                      <textarea
                        rows={2}
                        value={thread.notes}
                        onChange={(e) => onUpdateThread({ ...thread, notes: e.target.value })}
                        placeholder="Editorial notes on setup, payoff, or open questions…"
                        className="w-full text-xs text-[var(--ink-secondary)] bg-transparent border border-[var(--border-hairline)] rounded-md p-2 focus:border-[var(--border-strong)] focus:outline-none resize-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 font-mono-meta text-[11px] text-[var(--ink-muted)]">
                          <span>Ch.</span>
                          <input
                            type="number"
                            min={1}
                            max={maxChapter}
                            value={thread.startChapter}
                            onChange={(e) => {
                              const start = Math.max(1, Number(e.target.value) || 1);
                              onUpdateThread({
                                ...thread,
                                startChapter: start,
                                endChapter: Math.max(start, thread.endChapter)
                              });
                            }}
                            className="w-12 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                          />
                          <span>to Ch.</span>
                          <input
                            type="number"
                            min={thread.startChapter}
                            max={maxChapter}
                            value={thread.endChapter}
                            onChange={(e) => {
                              const end = Math.max(
                                thread.startChapter,
                                Number(e.target.value) || thread.startChapter
                              );
                              onUpdateThread({ ...thread, endChapter: end });
                            }}
                            className="w-12 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-6">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isResolved ? 'bg-[var(--sage-accent)]' : 'bg-[var(--amber-accent)]'
                            }`}
                          />
                          <h2
                            className={`font-serif-book text-[19px] leading-snug ${
                              isResolved
                                ? 'text-[var(--ink-secondary)] line-through decoration-[var(--border-strong)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {thread.title}
                          </h2>
                        </div>

                        <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed pl-3.5">
                          {thread.notes || thread.statusText}
                        </p>

                        <div className="flex flex-wrap items-center gap-3 mt-2 pl-3.5 text-[11px] text-[var(--ink-muted)]">
                          <button
                            type="button"
                            onClick={() => onJumpToChapterNumber(thread.startChapter)}
                            className="font-mono-meta text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline underline-offset-2 cursor-pointer"
                          >
                            {spanLabel}
                          </button>
                          <span>·</span>
                          <span>{thread.category}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onToggleThreadResolved(thread.id)}
                          title={isResolved ? 'Re-open thread' : 'Mark resolved'}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                            isResolved
                              ? 'text-[var(--sage-ink)] bg-[var(--sage-tint)] hover:opacity-85'
                              : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>{isResolved ? 'Resolved' : 'Resolve'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(thread.id)}
                          title="Edit thread"
                          className="p-1.5 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteThread(thread.id)}
                          title="Delete thread"
                          className="p-1.5 rounded text-[var(--ink-muted)] hover:text-[var(--terra-ink)] hover:bg-[var(--hover)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
