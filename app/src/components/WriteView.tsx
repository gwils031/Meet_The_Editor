import { saveAs } from 'file-saver';
import {
  Bold,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Flag,
  FolderOpen,
  Heading2,
  History,
  Italic,
  Maximize2,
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
  Volume2,
  X
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Chapter, ContinuityConflict, StoryBibleEntity } from '../types';

interface WriteViewProps {
  bookTitle: string;
  chapter: Chapter;
  entities: StoryBibleEntity[];
  flaggedConflicts: ContinuityConflict[];
  unlistedNames: string[];
  dailyWordGoal: number;
  autoSnapshotWords: number;
  isFocusMode: boolean;
  showSceneCast: boolean;
  showReadAloud: boolean;
  onToggleFocusMode: () => void;
  onToggleSceneCast: () => void;
  onToggleReadAloud: () => void;
  onUpdateParagraphs: (paragraphs: string[]) => void;
  onReplaceInWholeBook: (findText: string, replaceText: string) => number;
  onUpdateChapterMeta: (patch: Partial<Pick<Chapter, 'title' | 'dayLabel' | 'location'>>) => void;
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  onDeleteSnapshot: (snapshotId: string) => void;
  onOpenSnapshotsFolder: () => void;
  onResolveFlaggedConflict: (conflictId: string) => void;
  onOpenFlaggedConflict: (conflictId: string) => void;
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
  bookTitle,
  chapter,
  entities,
  flaggedConflicts,
  unlistedNames,
  dailyWordGoal,
  autoSnapshotWords,
  isFocusMode,
  showSceneCast,
  showReadAloud,
  onToggleFocusMode,
  onToggleSceneCast,
  onToggleReadAloud,
  onUpdateParagraphs,
  onReplaceInWholeBook,
  onUpdateChapterMeta,
  onSaveSnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenSnapshotsFolder,
  onResolveFlaggedConflict,
  onOpenFlaggedConflict,
  onOpenEntityInBible,
  onQuickAddEntity,
  onToast
}: WriteViewProps) {
  const [rawText, setRawText] = useState<string>(() => chapter.paragraphs.join('\n\n'));
  const [showFlaggedTray, setShowFlaggedTray] = useState(true);
  const [showFindBar, setShowFindBar] = useState(false);
  const [findScope, setFindScope] = useState<'chapter' | 'book'>('chapter');
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [activeFormats, setActiveFormats] = useState<string[]>([]);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [refTab, setRefTab] = useState<'in-scene' | 'characters' | 'locations' | 'items-lore'>(
    'in-scene'
  );
  const [refSearch, setRefSearch] = useState('');
  const [expandedEntityId, setExpandedEntityId] = useState<string | null>(null);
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

  const handleInsertTextAtCursor = (textToInsert: string) => {
    const el = textareaRef.current;
    if (!el) {
      handleTextChange(`${rawText}${textToInsert}`, true);
      return;
    }
    const start = el.selectionStart ?? rawText.length;
    const end = el.selectionEnd ?? rawText.length;
    const nextText = rawText.slice(0, start) + textToInsert + rawText.slice(end);
    handleTextChange(nextText, true);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + textToInsert.length;
      el.setSelectionRange(pos, pos);
    });
    onToast(`Inserted "${textToInsert}"`);
  };

  const referenceList = useMemo(() => {
    const q = refSearch.trim().toLowerCase();
    const base = q
      ? entities
      : refTab === 'in-scene'
        ? detectedEntities
        : entities.filter((e) => e.category === refTab);

    if (!q) return base;
    return base.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        e.aliases.some((a) => a.toLowerCase().includes(q)) ||
        e.traits.some(
          (t) => t.label.toLowerCase().includes(q) || t.value.toLowerCase().includes(q)
        )
    );
  }, [entities, detectedEntities, refTab, refSearch]);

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
                data-tour="write-find"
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
                data-tour="write-snapshots"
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
                data-tour="write-read-aloud"
                onClick={onToggleReadAloud}
                title="Read Aloud"
                className={`p-1.5 rounded cursor-pointer transition-colors ${
                  showReadAloud
                    ? 'bg-[var(--amber-tint)] text-[var(--amber-ink)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
              <span className="w-px h-3.5 bg-[var(--border-hairline)] mx-1" />
              <button
                type="button"
                data-tour="write-reference"
                onClick={onToggleSceneCast}
                title="Reference Characters, Locations & Items without leaving Write Mode"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  showSceneCast
                    ? 'bg-[var(--amber-tint)] text-[var(--amber-ink)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <BookOpenText className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">Reference</span>
                <span className="font-mono-meta text-[11px] opacity-75">
                  {entities.length}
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
          <div
            data-tour-feature="write-find-bar"
            className="px-6 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 flex flex-wrap items-center gap-2 text-xs"
          >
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
          <div
            data-tour-feature="write-snapshots-panel"
            className="px-6 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 text-xs space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
                  Chapter {chapter.number} Snapshots
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {autoSnapshotWords > 0
                    ? `Auto-saves every ${autoSnapshotWords.toLocaleString()} words`
                    : 'Manual snapshots'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {typeof window !== 'undefined' && window.alleDesktop ? (
                  <button
                    type="button"
                    onClick={onOpenSnapshotsFolder}
                    title="Open your Documents/Alle Snapshots folder on this computer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-strong)] bg-[var(--bg-card)] text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>Open Folder</span>
                  </button>
                ) : null}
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
                No snapshots yet.{' '}
                {autoSnapshotWords > 0
                  ? `Alle will automatically save one every ${autoSnapshotWords.toLocaleString()} words (and to your Documents/Alle Snapshots folder on desktop), or click Save snapshot anytime.`
                  : 'Save one before making big cuts or rewrites so you can restore anytime.'}
              </p>
            ) : (
              <div className="space-y-1 max-h-40 overflow-y-auto">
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
                    <div className="flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        title="Download this snapshot as Markdown"
                        onClick={() => {
                          const content = `# ${bookTitle} — Chapter ${chapter.number}: ${chapter.title}\n> ${snap.label} · ${snap.wordCount} words · ${snap.createdAt}\n\n${snap.paragraphs.join('\n\n')}`;
                          const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
                          const safeCh = chapter.title.replace(/[<>:"/\\|?*]+/g, '').trim() || `Chapter_${chapter.number}`;
                          saveAs(blob, `Ch${chapter.number}_${safeCh}_${snap.label.replace(/[^a-z0-9]+/gi, '_')}.md`);
                        }}
                        className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                      </button>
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

        {/* Flagged Continuity Rewrites Strip (Red-Underlined in Editor Below) */}
        {flaggedConflicts.length > 0 && !isFocusMode ? (
          <div className="px-6 py-2.5 border-b border-[var(--terra-border)] bg-[var(--terra-tint)]/55 text-xs">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowFlaggedTray((v) => !v)}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--terra-ink)] cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {flaggedConflicts.length} flagged for rewrite in Chapter {chapter.number}
                </span>
                {showFlaggedTray ? (
                  <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 opacity-75" />
                )}
              </button>
              <span className="text-[11px] text-[var(--ink-muted)] hidden sm:inline">
                Underlined in red below
              </span>
            </div>

            {showFlaggedTray ? (
              <div className="mt-2 space-y-1.5 max-h-36 overflow-y-auto">
                {flaggedConflicts.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-2.5 rounded bg-[var(--bg-card)]/90 border border-[var(--terra-border)]/70"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="underline decoration-wavy decoration-[var(--terra-accent)] decoration-2 underline-offset-4 font-serif-book text-[13.5px] text-[var(--ink-primary)] mr-2">
                        {c.currentPhrase}
                      </span>
                      <span className="text-[11.5px] text-[var(--ink-secondary)]">
                        {c.summary}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          const el = textareaRef.current;
                          if (!el) return;
                          const idx = rawText.toLowerCase().indexOf(c.currentPhrase.toLowerCase());
                          if (idx === -1) {
                            onToast('Phrase already edited in this chapter');
                            return;
                          }
                          el.focus();
                          el.setSelectionRange(idx, idx + c.currentPhrase.length);
                          const ratio = idx / Math.max(1, rawText.length);
                          const scrollParent = el.closest('.overflow-y-auto');
                          if (scrollParent) {
                            scrollParent.scrollTo({
                              top: Math.max(0, ratio * el.scrollHeight - 160),
                              behavior: 'smooth'
                            });
                          }
                        }}
                        className="font-medium text-[var(--terra-ink)] hover:underline underline-offset-2 cursor-pointer"
                      >
                        Locate
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFlaggedConflict(c.id)}
                        className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:underline underline-offset-2 cursor-pointer"
                      >
                        Compare
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveFlaggedConflict(c.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--sage-tint)] text-[var(--sage-ink)] font-medium hover:opacity-90 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Mark fixed</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Expansive, Single-Scroll Literary Paper Sheet */}
        <div className="flex-1 overflow-y-auto px-8 sm:px-16 py-12">
          <div className="max-w-[64ch] mx-auto">
            {/* Inline-Editable Editorial Eyebrow + Chapter Title */}
            <header className="mb-9">
              <div className="flex items-center justify-between gap-4 text-[11px] uppercase tracking-[0.14em] text-[var(--ink-muted)] mb-2.5">
                <span>Chapter {chapter.number}</span>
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

            {/* Seamless Auto-Growing Literary Prose Surface with Red Underlines for Flagged Rewrites */}
            <div className="relative">
              {flaggedConflicts.length > 0 ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 font-serif-book text-[19px] leading-[1.85] text-transparent whitespace-pre-wrap break-words"
                >
                  {(() => {
                    const lowerRaw = rawText.toLowerCase();
                    const spans: { start: number; end: number }[] = [];
                    for (const c of flaggedConflicts) {
                      const p = c.currentPhrase?.trim();
                      if (!p) continue;
                      const idx = lowerRaw.indexOf(p.toLowerCase());
                      if (idx !== -1) spans.push({ start: idx, end: idx + p.length });
                    }
                    spans.sort((a, b) => a.start - b.start || b.end - a.end);
                    const merged: { start: number; end: number }[] = [];
                    let cur = 0;
                    for (const s of spans) {
                      if (s.start >= cur) {
                        merged.push(s);
                        cur = s.end;
                      }
                    }
                    if (merged.length === 0) return rawText;
                    const nodes: React.ReactNode[] = [];
                    let pos = 0;
                    for (const s of merged) {
                      if (s.start > pos) nodes.push(rawText.slice(pos, s.start));
                      nodes.push(
                        <span
                          key={s.start}
                          className="underline decoration-wavy decoration-[var(--terra-accent)] decoration-2 underline-offset-4 bg-[var(--terra-tint)]/55 rounded-[2px]"
                        >
                          {rawText.slice(s.start, s.end)}
                        </span>
                      );
                      pos = s.end;
                    }
                    if (pos < rawText.length) nodes.push(rawText.slice(pos));
                    return nodes;
                  })()}
                </div>
              ) : null}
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
                className="relative z-10 w-full bg-transparent font-serif-book text-[19px] leading-[1.85] text-[var(--ink-primary)] resize-none focus:outline-none overflow-hidden"
                placeholder="Begin writing…"
              />
            </div>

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

      {/* Inline Story Bible Reference Drawer (Characters, Locations, Items without leaving Write Mode) */}
      {showSceneCast && !isFocusMode ? (
        <aside
          data-tour-feature="write-reference-panel"
          className="w-80 border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 flex flex-col shrink-0 overflow-hidden"
        >
          <div className="h-10 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-secondary)]">
              Reference
            </span>
            <button
              type="button"
              onClick={onToggleSceneCast}
              title="Close Reference"
              className="p-1 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search + Category Tabs */}
          <div className="px-3 pt-2.5 pb-2 border-b border-[var(--border-hairline)] space-y-2 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={refSearch}
                onChange={(e) => setRefSearch(e.target.value)}
                placeholder="Search characters, places, items…"
                className="w-full pl-8 pr-6 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
              />
              {refSearch ? (
                <button
                  type="button"
                  onClick={() => setRefSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              ) : null}
            </div>

            {!refSearch ? (
              <div className="flex items-center gap-1 text-[11px]">
                {(
                  [
                    { id: 'in-scene', label: `Scene (${detectedEntities.length})` },
                    { id: 'characters', label: 'People' },
                    { id: 'locations', label: 'Places' },
                    { id: 'items-lore', label: 'Items' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRefTab(tab.id)}
                    className={`flex-1 py-1 px-1.5 rounded text-center transition-colors cursor-pointer truncate ${
                      refTab === tab.id
                        ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {referenceList.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--ink-muted)] leading-relaxed">
                {entities.length === 0
                  ? 'Click “Scan Book” in the top bar to populate your characters, locations, and items.'
                  : refSearch
                    ? `No entries match “${refSearch}”.`
                    : refTab === 'in-scene'
                      ? 'No Story Bible entries detected in this chapter yet. Switch tabs above to browse the full book.'
                      : 'No entries in this category yet.'}
              </div>
            ) : null}

            {referenceList.map((entity) => {
              const isOpen = expandedEntityId === entity.id;
              return (
                <div key={entity.id} className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setExpandedEntityId(isOpen ? null : entity.id)}
                    className="w-full text-left flex items-start justify-between gap-2.5 cursor-pointer group"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {entity.imageDataUrl && !isOpen ? (
                        <img
                          src={entity.imageDataUrl}
                          alt={entity.name}
                          className="w-7 h-9 rounded-[3px] object-cover border border-[var(--border-strong)] shrink-0 mt-0.5"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_TONES[entity.avatarTone]}`}
                          />
                          <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">
                            {entity.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--ink-muted)] pl-3.5 truncate mt-0.5">
                          {entity.role}
                        </p>
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 mt-0.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0 mt-0.5" />
                    )}
                  </button>

                  {isOpen ? (
                    <div className="pl-3.5 mt-2.5 space-y-2.5 text-xs">
                      {entity.imageDataUrl ? (
                        <img
                          src={entity.imageDataUrl}
                          alt={entity.name}
                          className="w-full max-h-44 rounded-md object-cover border border-[var(--border-hairline)]"
                        />
                      ) : null}
                      {entity.summary ? (
                        <p className="text-[11.5px] text-[var(--ink-secondary)] leading-relaxed">
                          {entity.summary}
                        </p>
                      ) : null}
                      {entity.traits.length > 0 ? (
                        <dl className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
                          {entity.traits.map((t) => (
                            <div key={t.label} className="flex justify-between gap-2">
                              <dt className="text-[var(--ink-muted)] shrink-0">{t.label}</dt>
                              <dd className="text-[var(--ink-primary)] text-right">{t.value}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {entity.carryoverState ? (
                        <p className="text-[11px] text-[var(--ink-secondary)] leading-relaxed pt-1.5 border-t border-[var(--border-hairline)]">
                          {entity.carryoverState}
                        </p>
                      ) : null}
                      {entity.knowledgeNotes ? (
                        <p className="text-[11px] text-[var(--amber-ink)] leading-relaxed">
                          {entity.knowledgeNotes}
                        </p>
                      ) : null}
                      <div className="flex items-center gap-3 pt-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => handleInsertTextAtCursor(entity.name)}
                          className="font-medium text-[var(--amber-ink)] hover:underline underline-offset-2 cursor-pointer"
                        >
                          Insert name
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenEntityInBible(entity)}
                          className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] underline underline-offset-2 ml-auto cursor-pointer"
                        >
                          Edit in Bible →
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {refTab === 'in-scene' && !refSearch && unlistedNames.length > 0 ? (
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
