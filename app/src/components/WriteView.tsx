import {
  Bold,
  BookOpenText,
  ChevronDown,
  ChevronRight,
  Heading2,
  History,
  Italic,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  Quote,
  Redo2,
  RotateCcw,
  Search,
  SeparatorHorizontal,
  Trash2,
  Underline,
  Undo2,
  X
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Chapter, StoryBibleEntity } from '../types';

interface WriteViewProps {
  chapter: Chapter;
  entities: StoryBibleEntity[];
  unlistedNames: string[];
  dailyWordGoal: number;
  isFocusMode: boolean;
  showSceneCast: boolean;
  onToggleFocusMode: () => void;
  onToggleSceneCast: () => void;
  onUpdateParagraphs: (paragraphs: string[]) => void;
  onReplaceInWholeBook: (findText: string, replaceText: string) => number;
  onUpdateChapterMeta: (patch: Partial<Pick<Chapter, 'title' | 'dayLabel' | 'location'>>) => void;
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onOpenEntityInBible: (entity: StoryBibleEntity) => void;
  onQuickAddEntity: (name: string) => void;
  onToast: (message: string) => void;
}

const DOT_TONES: Record<StoryBibleEntity['avatarTone'], string> = {
  amber: 'bg-[var(--amber-accent)]',
  slate: 'bg-[var(--slate-accent)]',
  sage: 'bg-[var(--sage-accent)]',
  terra: 'bg-[var(--terra-accent)]'
};

export function WriteView({
  chapter,
  entities,
  unlistedNames,
  dailyWordGoal,
  isFocusMode,
  showSceneCast,
  onToggleFocusMode,
  onToggleSceneCast,
  onUpdateParagraphs,
  onReplaceInWholeBook,
  onUpdateChapterMeta,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenEntityInBible,
  onQuickAddEntity,
  onToast
}: WriteViewProps) {
  const [rawText, setRawText] = useState<string>(() => chapter.paragraphs.join('\n\n'));
  const [showFindBar, setShowFindBar] = useState(false);
  const [findScope, setFindScope] = useState<'chapter' | 'book'>('chapter');
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [activeFormats, setActiveFormats] = useState<string[]>([]);
  const [marginNote, setMarginNote] = useState(
    'Foreshadow Kael’s old debt to the Harbor Master before they reach the Sea-Wall.'
  );
  const [showNoteBox, setShowNoteBox] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [expandedEntityId, setExpandedEntityId] = useState<string | null>('ent-mara');
  const [history, setHistory] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastCommittedRef = useRef<string>(chapter.paragraphs.join('\n\n'));
  const undoTimerRef = useRef<number | null>(null);

  // Sync local buffer when switching chapters or when an external restore/replace updates paragraphs
  const joinedExternal = useMemo(() => chapter.paragraphs.join('\n\n'), [chapter.paragraphs]);
  useEffect(() => {
    setRawText(joinedExternal);
    lastCommittedRef.current = joinedExternal;
    setHistory([]);
    setRedoStack([]);
  }, [chapter.id]);

  // Also sync if an external action (like Restore Snapshot or Whole-Book Replace) changed the text
  useEffect(() => {
    const normalizedLocal = rawText.split(/\n{2,}/).join('\n\n');
    if (joinedExternal !== normalizedLocal) {
      setRawText(joinedExternal);
      lastCommittedRef.current = joinedExternal;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinedExternal]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Auto-grow textarea height smoothly without inner scrollbars
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 440)}px`;
  }, [rawText, showSceneCast, isFocusMode]);

  const handleTextChange = (nextRaw: string, immediateHistory = false) => {
    const prevSnapshot = lastCommittedRef.current;
    setRawText(nextRaw);

    if (immediateHistory) {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (prevSnapshot !== nextRaw) {
        setHistory((prev) => [...prev.slice(-39), prevSnapshot]);
        setRedoStack([]);
        lastCommittedRef.current = nextRaw;
      }
    } else {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        if (lastCommittedRef.current !== nextRaw) {
          setHistory((prev) => [...prev.slice(-39), lastCommittedRef.current]);
          setRedoStack([]);
          lastCommittedRef.current = nextRaw;
        }
      }, 650);
    }

    onUpdateParagraphs(nextRaw.split(/\n{2,}/));
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, rawText]);
    setRawText(previous);
    lastCommittedRef.current = previous;
    onUpdateParagraphs(previous.split(/\n{2,}/));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setHistory((prev) => [...prev, rawText]);
    setRawText(next);
    lastCommittedRef.current = next;
    onUpdateParagraphs(next.split(/\n{2,}/));
  };

  const detectedEntities = useMemo(() => {
    const lower = rawText.toLowerCase();
    return entities.filter((ent) =>
      ent.aliases.some((alias) => lower.includes(alias.toLowerCase()))
    );
  }, [rawText, entities]);

  const liveWordCount = useMemo(() => {
    const trimmed = rawText.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  }, [rawText]);

  const goalPercent = Math.min(100, Math.round((liveWordCount / Math.max(dailyWordGoal, 1)) * 100));

  const applyWrapFormat = (prefix: string, suffix: string, placeholder: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = rawText.slice(start, end) || placeholder;
    const nextText = rawText.slice(0, start) + prefix + selected + suffix + rawText.slice(end);
    handleTextChange(nextText, true);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  };

  const toggleFormat = (fmt: string) => {
    setActiveFormats((prev) =>
      prev.includes(fmt) ? prev.filter((item) => item !== fmt) : [...prev, fmt]
    );
    if (fmt === 'bold') applyWrapFormat('**', '**', 'bold text');
    else if (fmt === 'italic') applyWrapFormat('*', '*', 'thought or emphasis');
    else if (fmt === 'underline') applyWrapFormat('__', '__', 'underlined');
    else if (fmt === 'heading') applyWrapFormat('\n\n## ', '\n\n', 'Section Heading');
    else if (fmt === 'quote') applyWrapFormat('\n\n> ', '\n\n', 'Letter or quote');
  };

  const handleInsertSceneBreak = () => {
    handleTextChange(`${rawText.trimEnd()}\n\n* * *\n\n`, true);
    onToast('Inserted scene break');
  };

  const handleReplaceAll = () => {
    if (!findQuery.trim()) return;
    if (findScope === 'book') {
      const total = onReplaceInWholeBook(findQuery, replaceQuery);
      onToast(
        total > 0
          ? `Replaced ${total} occurrence${total === 1 ? '' : 's'} across the whole book`
          : `No matches for "${findQuery}" in this book`
      );
      return;
    }
    const count = rawText.split(findQuery).length - 1;
    if (count <= 0) {
      onToast(`No matches for "${findQuery}" in Chapter ${chapter.number}`);
      return;
    }
    const updated = rawText.split(findQuery).join(replaceQuery);
    handleTextChange(updated, true);
    onToast(`Replaced ${count} occurrence${count === 1 ? '' : 's'} in Chapter ${chapter.number}`);
  };

  const snapshots = chapter.snapshots ?? [];

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Main Writing Sheet */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[var(--bg-canvas)]">
        {/* Whisper-Quiet Formatting Strip */}
        {!isFocusMode ? (
          <div className="h-10 border-b border-[var(--border-hairline)] px-4 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={history.length === 0}
                title="Undo"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-3.5 bg-[var(--border-hairline)] mx-1.5" />

              <button
                type="button"
                onClick={() => toggleFormat('bold')}
                title="Bold (Ctrl+B)"
                className={`p-1.5 rounded cursor-pointer ${
                  activeFormats.includes('bold')
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('italic')}
                title="Italic (Ctrl+I)"
                className={`p-1.5 rounded cursor-pointer ${
                  activeFormats.includes('italic')
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('underline')}
                title="Underline"
                className={`p-1.5 rounded cursor-pointer ${
                  activeFormats.includes('underline')
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Underline className="w-3.5 h-3.5" />
              </button>

              <span className="w-px h-3.5 bg-[var(--border-hairline)] mx-1.5" />

              <button
                type="button"
                onClick={() => toggleFormat('heading')}
                title="Heading"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => toggleFormat('quote')}
                title="Blockquote"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <Quote className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleInsertSceneBreak}
                title="Insert Scene Break (* * *)"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <SeparatorHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowFindBar((v) => !v)}
                title="Find & Replace"
                className={`p-1.5 rounded cursor-pointer transition-colors ${
                  showFindBar
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowSnapshots((v) => !v)}
                title="Draft Snapshots"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded text-xs cursor-pointer transition-colors ${
                  showSnapshots
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                {snapshots.length > 0 ? (
                  <span className="font-mono-meta text-[10px]">{snapshots.length}</span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => setShowNoteBox((v) => !v)}
                title="Chapter Note"
                className={`p-1.5 rounded cursor-pointer transition-colors ${
                  showNoteBox
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>
              <span className="w-px h-3.5 bg-[var(--border-hairline)] mx-1" />
              <button
                type="button"
                onClick={onToggleSceneCast}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showSceneCast
                    ? 'bg-[var(--amber-tint)] text-[var(--amber-ink)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <BookOpenText className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">Scene Cast</span>
                <span className="font-mono-meta text-[11px] opacity-75">
                  {detectedEntities.length}
                </span>
              </button>
              <button
                type="button"
                onClick={onToggleFocusMode}
                title="Focus Mode (Ctrl+\)"
                className="p-1.5 rounded text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="h-10 px-6 flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Exit Focus</span>
            </button>
          </div>
        )}

        {/* Find & Replace Strip (Chapter OR Whole Book) */}
        {showFindBar ? (
          <div className="px-6 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Find…"
              className="px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] w-40 focus:outline-none focus:border-[var(--ink-primary)]"
            />
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Replace with…"
              className="px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] w-40 focus:outline-none focus:border-[var(--ink-primary)]"
            />
            <div className="inline-flex rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFindScope('chapter')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  findScope === 'chapter'
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                This chapter
              </button>
              <button
                type="button"
                onClick={() => setFindScope('book')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  findScope === 'book'
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                Whole book
              </button>
            </div>
            <button
              type="button"
              onClick={handleReplaceAll}
              className="px-2.5 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-medium hover:opacity-90 cursor-pointer"
            >
              Replace all
            </button>
            <button
              type="button"
              onClick={() => setShowFindBar(false)}
              className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] ml-auto cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {/* Draft Snapshots Tray */}
        {showSnapshots ? (
          <div className="px-6 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 text-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
                Chapter {chapter.number} Snapshots
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onSaveSnapshot}
                  className="px-2.5 py-1 rounded bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-[11px] font-medium hover:opacity-90 cursor-pointer"
                >
                  Save snapshot
                </button>
                <button
                  type="button"
                  onClick={() => setShowSnapshots(false)}
                  className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {snapshots.length === 0 ? (
              <p className="text-[11px] text-[var(--ink-muted)]">
                No snapshots yet. Save one before making big cuts or rewrites so you can restore anytime.
              </p>
            ) : (
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)]"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--ink-primary)]">{snap.label}</span>
                      <span className="text-[11px] text-[var(--ink-muted)] ml-2 font-mono-meta">
                        {snap.wordCount.toLocaleString()} words · {snap.createdAt}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(snap.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--amber-ink)] hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(snap.id)}
                        className="text-[var(--ink-muted)] hover:text-[var(--terra-ink)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Expansive, Single-Scroll Literary Paper Sheet */}
        <div className="flex-1 overflow-y-auto px-8 sm:px-16 py-12">
          <div className="max-w-[64ch] mx-auto">
            {/* Inline-Editable Editorial Eyebrow + Chapter Title */}
            <header className="mb-9">
              <div className="flex items-center justify-between gap-4 text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-2.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="shrink-0">Chapter {chapter.number} ·</span>
                  <input
                    type="text"
                    value={chapter.dayLabel}
                    onChange={(e) => onUpdateChapterMeta({ dayLabel: e.target.value })}
                    aria-label="Chapter day or date"
                    className="w-16 bg-transparent uppercase tracking-[0.14em] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] focus:text-[var(--ink-primary)] focus:outline-none border-b border-transparent focus:border-[var(--border-strong)]"
                  />
                  <span>·</span>
                  <input
                    type="text"
                    value={chapter.location}
                    onChange={(e) => onUpdateChapterMeta({ location: e.target.value })}
                    aria-label="Chapter location"
                    className="w-40 bg-transparent uppercase tracking-[0.14em] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] focus:text-[var(--ink-primary)] focus:outline-none border-b border-transparent focus:border-[var(--border-strong)]"
                  />
                </div>
                <span className="shrink-0 normal-case tracking-normal text-[var(--ink-muted)]">
                  Saved
                </span>
              </div>
              <input
                type="text"
                value={chapter.title}
                onChange={(e) => onUpdateChapterMeta({ title: e.target.value })}
                aria-label="Chapter title"
                className="w-full bg-transparent font-serif-book text-[34px] font-normal leading-[1.2] tracking-[-0.015em] text-[var(--ink-primary)] focus:outline-none border-b border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--border-strong)] pb-1"
              />
            </header>

            {showNoteBox ? (
              <div className="mb-8 pl-4 border-l-2 border-[var(--amber-accent)] py-0.5">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] uppercase tracking-[0.1em] font-semibold text-[var(--amber-ink)]">
                    Chapter Note
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNoteBox(false)}
                    className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                  >
                    Hide
                  </button>
                </div>
                <textarea
                  value={marginNote}
                  onChange={(e) => setMarginNote(e.target.value)}
                  rows={2}
                  className="w-full bg-transparent text-xs text-[var(--ink-secondary)] resize-none focus:outline-none leading-relaxed"
                />
              </div>
            ) : null}

            {/* Seamless Auto-Growing Literary Prose Surface (Zero Cursor Jumps) */}
            <textarea
              ref={textareaRef}
              value={rawText}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
                  e.preventDefault();
                  toggleFormat('bold');
                } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
                  e.preventDefault();
                  toggleFormat('italic');
                }
              }}
              spellCheck={false}
              className="w-full bg-transparent font-serif-book text-[19px] leading-[1.85] text-[var(--ink-primary)] resize-none focus:outline-none overflow-hidden"
              placeholder="Begin writing…"
            />

            <footer className="mt-12 pt-5 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--ink-muted)]">
              <span className="font-mono-meta">{liveWordCount.toLocaleString()} words</span>
              <div className="flex items-center gap-3">
                <span className="font-mono-meta">
                  {goalPercent}% of {dailyWordGoal.toLocaleString()} daily goal
                </span>
                <div className="w-20 h-1 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--ink-secondary)] transition-all duration-300"
                    style={{ width: `${goalPercent}%` }}
                  />
                </div>
              </div>
            </footer>
          </div>
        </div>
      </div>

      {/* Optional Scene Cast Drawer */}
      {showSceneCast && !isFocusMode ? (
        <aside className="w-72 border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 flex flex-col shrink-0 overflow-hidden">
          <div className="h-10 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
              In This Chapter · {detectedEntities.length}
            </span>
            <button
              type="button"
              onClick={onToggleSceneCast}
              className="p-1 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {detectedEntities.map((entity) => {
              const isOpen = expandedEntityId === entity.id;
              return (
                <div key={entity.id} className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedEntityId(isOpen ? null : entity.id)}
                    className="w-full text-left flex items-start justify-between gap-2 cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_TONES[entity.avatarTone]}`} />
                        <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">
                          {entity.name}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ink-muted)] pl-3.5 truncate mt-0.5">
                        {entity.role}
                      </p>
                    </div>
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 mt-0.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 mt-0.5" />
                    )}
                  </button>

                  {isOpen ? (
                    <div className="pl-3.5 mt-2.5 space-y-2 text-xs">
                      <dl className="space-y-1">
                        {entity.traits.slice(0, 2).map((t) => (
                          <div key={t.label} className="flex justify-between gap-2">
                            <dt className="text-[var(--ink-muted)] shrink-0">{t.label}</dt>
                            <dd className="text-[var(--ink-primary)] text-right truncate">{t.value}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="text-[11px] text-[var(--ink-secondary)] leading-relaxed pt-1.5 border-t border-[var(--border-hairline)]">
                        {entity.carryoverState}
                      </p>
                      {entity.knowledgeNotes ? (
                        <p className="text-[11px] text-[var(--amber-ink)] leading-relaxed">
                          {entity.knowledgeNotes}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenEntityInBible(entity)}
                        className="text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-2 cursor-pointer"
                      >
                        Open Story Bible entry →
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {unlistedNames.length > 0 ? (
              <div className="px-4 py-3.5 space-y-1.5">
                <p className="text-[11px] text-[var(--ink-muted)]">
                  Unlisted names in this chapter
                </p>
                {unlistedNames.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => onQuickAddEntity(name)}
                    className="flex items-center gap-1.5 text-xs font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add “{name}” to Story Bible</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
