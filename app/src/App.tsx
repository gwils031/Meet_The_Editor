import { saveAs } from 'file-saver';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  PanelRight,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Square,
  Sun,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AISetupModal } from './components/AISetupModal';
import { AnnotatedLensView } from './components/AnnotatedLensView';
import { BookshelfView } from './components/BookshelfView';
import { ContinuityResolverView } from './components/ContinuityResolverView';
import { ExportModal } from './components/ExportModal';
import { OnboardingFlow } from './components/OnboardingFlow';
import { PlotBoardView } from './components/PlotBoardView';
import { SettingsView } from './components/SettingsView';
import { StoryBibleView } from './components/StoryBibleView';
import { WebChatBridgeModal } from './components/WebChatBridgeModal';
import { WriteView } from './components/WriteView';
import { isAIConfigured, PROVIDER_PRESETS, type AIProgressEvent } from './engine/aiClient';
import { applyChapterSummariesToBook, isChapterCacheValid } from './engine/chapterCache';
import {
  exportAnnotatedDocx,
  exportCleanDocx,
  exportStoryBibleMarkdown
} from './engine/docxIO';
import { importManuscriptFile } from './engine/manuscriptImport';
import {
  auditChapterPolishAI,
  auditCrossChapterContinuity,
  auditPlotThreadsAndTimeline,
  buildWebChatPrompt,
  computeConflictFingerprint,
  extractStoryBibleFromBook,
  parseContinuityOutput,
  parseFullManuscriptScanOutput,
  parsePlotThreadsOutput,
  parseStoryBibleOutput,
  runFullManuscriptScan,
  type AuditKind
} from './engine/geminiAuditor';
import { lintChapterWithHarper } from './engine/harperEngine';
import {
  auditChapterMechanics,
  auditChapterPolish,
  buildBookAuditIndex,
  detectUnlistedProperNouns
} from './engine/localAuditor';
import {
  loadAIConfig,
  loadBooks,
  loadBooksAsync,
  loadDismissedKeys,
  loadOnboardingDone,
  loadTheme,
  saveAIConfig,
  saveBooksAsync,
  saveDismissedKeys,
  saveOnboardingDone,
  saveTheme
} from './engine/storage';
import type {
  AIConfig,
  AppScreen,
  BookProject,
  BookSettings,
  Chapter,
  ContinuityConflict,
  EditorMode,
  LeftSection,
  MechanicsAlert,
  PlotThread,
  PolishNote,
  StoryBibleEntity
} from './types';

export default function App() {
  const [books, setBooks] = useState<BookProject[]>(() => loadBooks());
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() => loadDismissedKeys());
  const [isDark, setIsDark] = useState<boolean>(() => loadTheme());
  const [aiConfig, setAIConfig] = useState<AIConfig>(() => {
    const loaded = loadAIConfig();
    if (loaded.provider === 'gemini') {
      const nextFast =
        loaded.fastModel === 'gemini-4-hydrogen' ? 'gemini-3.5-flash-lite' : loaded.fastModel;
      const nextReasoning =
        loaded.reasoningModel === 'gemini-4-neon' || loaded.reasoningModel === 'gemini-4-carbon'
          ? 'gemini-4-hydrogen'
          : loaded.reasoningModel;
      if (nextFast !== loaded.fastModel || nextReasoning !== loaded.reasoningModel) {
        const upgraded = { ...loaded, fastModel: nextFast, reasoningModel: nextReasoning };
        saveAIConfig(upgraded);
        return upgraded;
      }
    }
    return loaded;
  });
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => !isAIConfigured(loadAIConfig()) && !loadOnboardingDone()
  );
  const [aiBusy, setAiBusy] = useState<'full' | 'bible' | 'continuity' | 'plot' | 'polish' | null>(
    null
  );
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiBanner, setAiBanner] = useState<{
    tone: 'busy' | 'success' | 'error';
    message: string;
  } | null>(null);
  const [harperAlerts, setHarperAlerts] = useState<MechanicsAlert[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [webChatKind, setWebChatKind] = useState<AuditKind | null>(null);
  const [showAISetupModal, setShowAISetupModal] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('bookshelf');
  const [activeBookId, setActiveBookId] = useState<string>(() => loadBooks()[0]?.id ?? 'glass-harbor');
  const [mode, setMode] = useState<EditorMode>('write');
  const [leftSection, setLeftSection] = useState<LeftSection>({
    type: 'chapter',
    chapterId: 'ch-9'
  });
  const [activeChapterId, setActiveChapterId] = useState<string>('ch-9');
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);

  const [isFocusMode, setIsFocusMode] = useState(false);
  const [showSceneCast, setShowSceneCast] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showReadAloud, setShowReadAloud] = useState(false);
  const [isReadingAloud, setIsReadingAloud] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [toast, setToast] = useState<string | null>(null);

  // Hydrate from IndexedDB (supports large libraries & portrait images beyond 5MB localStorage)
  useEffect(() => {
    let active = true;
    void loadBooksAsync().then((idbBooks) => {
      if (active && idbBooks && idbBooks.length > 0) {
        setBooks(idbBooks);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist books (IndexedDB + localStorage), theme, and dismissed flags locally
  useEffect(() => {
    void saveBooksAsync(books);
  }, [books]);

  // Writer keyboard shortcuts: Ctrl+1..5 to switch modes/lenses, Ctrl+\ for Focus Mode
  useEffect(() => {
    if (screen !== 'workspace') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '\\') {
        e.preventDefault();
        setIsFocusMode((f) => !f);
      } else if (e.key === '1') {
        e.preventDefault();
        setMode('write');
        setResolvingConflictId(null);
      } else if (e.key === '2') {
        e.preventDefault();
        setMode('continuity');
        setResolvingConflictId(null);
      } else if (e.key === '3') {
        e.preventDefault();
        setMode('plot');
        setResolvingConflictId(null);
      } else if (e.key === '4') {
        e.preventDefault();
        setMode('mechanics');
        setResolvingConflictId(null);
      } else if (e.key === '5') {
        e.preventDefault();
        setMode('polish');
        setResolvingConflictId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen]);

  useEffect(() => {
    saveDismissedKeys(dismissedKeys);
  }, [dismissedKeys]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    saveTheme(isDark);
  }, [isDark]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Cancel browser TTS on unmount or chapter change
  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [activeChapterId]);

  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0] ?? null;
  const activeChapter = activeBook
    ? activeBook.chapters.find((c) => c.id === activeChapterId) ?? activeBook.chapters[0]
    : null;

  const dismissedSet = useMemo(() => new Set(dismissedKeys), [dismissedKeys]);
  const deferredBook = useDeferredValue(activeBook);

  // Precompute book-wide index ONCE (O(N)) and defer updates so typing stays 60fps on 120k-word novels
  const bookAuditIndex = useMemo(
    () => (deferredBook ? buildBookAuditIndex(deferredBook) : null),
    [deferredBook]
  );

  const liveMechanicsByChapter = useMemo(() => {
    const map = new Map<string, MechanicsAlert[]>();
    if (!deferredBook || !bookAuditIndex) return map;
    for (const ch of deferredBook.chapters) {
      map.set(ch.id, auditChapterMechanics(deferredBook, ch, dismissedSet, bookAuditIndex));
    }
    return map;
  }, [deferredBook, bookAuditIndex, dismissedSet]);

  const livePolishByChapter = useMemo(() => {
    const map = new Map<string, PolishNote[]>();
    if (!deferredBook) return map;
    for (const ch of deferredBook.chapters) {
      map.set(ch.id, auditChapterPolish(deferredBook, ch, dismissedSet));
    }
    return map;
  }, [deferredBook, dismissedSet]);

  const activeMechanicsAlerts = useMemo(() => {
    if (!activeChapter) return [];
    const local = liveMechanicsByChapter.get(activeChapter.id) ?? [];
    const merged = [...local];
    const seen = new Set(local.map((m) => m.matchText.toLowerCase()));
    for (const h of harperAlerts) {
      if (h.chapterId !== activeChapter.id) continue;
      if (dismissedSet.has(h.id) || seen.has(h.matchText.toLowerCase())) continue;
      seen.add(h.matchText.toLowerCase());
      merged.push(h);
    }
    return merged;
  }, [activeChapter, liveMechanicsByChapter, harperAlerts, dismissedSet]);

  const activePolishNotes = useMemo(() => {
    if (!activeChapter || !activeBook) return [];
    const local = livePolishByChapter.get(activeChapter.id) ?? [];
    const savedForChapter = activeBook.polishNotes.filter(
      (n) => n.chapterId === activeChapter.id && n.status === 'open' && !dismissedSet.has(n.id)
    );
    return [...savedForChapter, ...local];
  }, [activeChapter, activeBook, livePolishByChapter, dismissedSet]);

  // Run Harper WASM (real offline Rust grammar & spelling checker) asynchronously on the active chapter
  useEffect(() => {
    if (screen !== 'workspace' || !deferredBook || !activeChapter) {
      setHarperAlerts([]);
      return;
    }
    let cancelled = false;
    void lintChapterWithHarper(deferredBook, activeChapter, dismissedSet).then((results) => {
      if (!cancelled) setHarperAlerts(results);
    });
    return () => {
      cancelled = true;
    };
  }, [screen, deferredBook, activeChapter, dismissedSet]);

  const unlistedNames = useMemo(
    () => (deferredBook && activeChapter ? detectUnlistedProperNouns(deferredBook, activeChapter) : []),
    [deferredBook, activeChapter]
  );

  const showToast = (msg: string) => setToast(msg);

  const updateActiveBook = (updater: (book: BookProject) => BookProject) => {
    if (!activeBook) return;
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== activeBook.id) return b;
        const updated = updater(b);
        const totalWords = updated.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
        return { ...updated, wordCount: totalWords, lastEdited: 'Edited just now' };
      })
    );
  };

  // Real browser Text-to-Speech controls
  const startSpeech = (rate = speechRate) => {
    if (!activeChapter) return;
    if (!('speechSynthesis' in window)) {
      showToast('Read-Aloud is not supported in this browser');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(
      `Chapter ${activeChapter.number}. ${activeChapter.title}. ${activeChapter.paragraphs.join(' ')}`
    );
    utterance.rate = rate;
    utterance.onend = () => setIsReadingAloud(false);
    utterance.onerror = () => setIsReadingAloud(false);
    window.speechSynthesis.speak(utterance);
    setShowReadAloud(true);
    setIsReadingAloud(true);
  };

  const togglePlayPauseSpeech = () => {
    if (!('speechSynthesis' in window)) return;
    if (isReadingAloud) {
      window.speechSynthesis.pause();
      setIsReadingAloud(false);
    } else if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setIsReadingAloud(true);
    } else {
      startSpeech();
    }
  };

  const stopSpeech = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsReadingAloud(false);
    setShowReadAloud(false);
  };

  const handleOpenBook = (bookId: string) => {
    const target = books.find((b) => b.id === bookId);
    if (!target) return;
    const defaultChapter = target.chapters.find((c) => c.number === 9) ?? target.chapters[0];
    setActiveBookId(bookId);
    setActiveChapterId(defaultChapter.id);
    setLeftSection({ type: 'chapter', chapterId: defaultChapter.id });
    setMode('write');
    setResolvingConflictId(null);
    setScreen('workspace');
  };

  const handleCreateBook = () => {
    const id = `book-${Date.now()}`;
    const chId = `ch-${Date.now()}`;
    const newBook: BookProject = {
      id,
      title: 'Untitled Manuscript',
      subtitle: 'New Draft',
      genre: 'Fiction',
      draftLabel: 'Draft 1',
      wordCount: 0,
      lastEdited: 'Just now',
      coverTone: 'amber',
      coverAccent: '#C4842D',
      chapters: [
        {
          id: chId,
          number: 1,
          title: 'Opening Scene',
          wordCount: 0,
          dayLabel: 'Day 1',
          location: 'Unset',
          paragraphs: [''],
          alerts: { continuity: 0, mechanics: 0, polish: 0 }
        }
      ],
      entities: [],
      conflicts: [],
      mechanicsAlerts: [],
      polishNotes: [],
      plotThreads: [],
      settings: {
        pov: 'Third-Person Limited',
        tense: 'Past Tense',
        dialect: 'US English',
        dailyWordGoal: 1000,
        customDictionary: [],
        watchWords: ['just', 'suddenly', 'felt']
      }
    };
    setBooks((prev) => [newBook, ...prev]);
    setActiveBookId(id);
    setActiveChapterId(chId);
    setLeftSection({ type: 'chapter', chapterId: chId });
    setMode('write');
    setScreen('workspace');
    showToast('New manuscript created');
  };

  const handleImportDocx = async (file: File) => {
    try {
      setIsImporting(true);
      const imported = await importManuscriptFile(file);
      setBooks((prev) => [imported, ...prev]);
      setActiveBookId(imported.id);
      setActiveChapterId(imported.chapters[0].id);
      setLeftSection({ type: 'chapter', chapterId: imported.chapters[0].id });
      setMode('write');
      setResolvingConflictId(null);
      setScreen('workspace');
      showToast(
        `Imported "${imported.title}" (${imported.chapters.length} ch., ${imported.wordCount.toLocaleString()} words)`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not read that manuscript file'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleSelectMode = (nextMode: EditorMode) => {
    setMode(nextMode);
    setResolvingConflictId(null);
    if (nextMode !== 'plot' && leftSection.type !== 'chapter' && activeChapter) {
      setLeftSection({ type: 'chapter', chapterId: activeChapter.id });
    }
  };

  const handleJumpToChapter = (chapterId: string) => {
    const found = activeBook.chapters.find((c) => c.id === chapterId);
    if (!found) {
      showToast('Chapter not drafted yet');
      return;
    }
    setActiveChapterId(found.id);
    setLeftSection({ type: 'chapter', chapterId: found.id });
    setResolvingConflictId(null);
    if (mode === 'plot') setMode('continuity');
  };

  const handleJumpToChapterNumber = (chapterNumber: number) => {
    const found = activeBook.chapters.find((c) => c.number === chapterNumber);
    if (!found) {
      showToast(`Chapter ${chapterNumber} is planned on your timeline`);
      return;
    }
    handleJumpToChapter(found.id);
  };

  const handleAddChapter = () => {
    const nextNum = Math.max(0, ...activeBook.chapters.map((c) => c.number)) + 1;
    const newId = `ch-${Date.now()}`;
    updateActiveBook((book) => ({
      ...book,
      chapters: [
        ...book.chapters,
        {
          id: newId,
          number: nextNum,
          title: 'Untitled Chapter',
          wordCount: 0,
          dayLabel: `Day ${nextNum}`,
          location: 'TBD',
          paragraphs: [''],
          alerts: { continuity: 0, mechanics: 0, polish: 0 }
        }
      ]
    }));
    setActiveChapterId(newId);
    setLeftSection({ type: 'chapter', chapterId: newId });
    setMode('write');
    showToast(`Added Chapter ${nextNum}`);
  };

  const handleUpdateParagraphs = (paragraphs: string[]) => {
    if (!activeChapter) return;
    const words = paragraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((c) =>
        c.id === activeChapter.id ? { ...c, paragraphs, wordCount: words } : c
      )
    }));
  };

  const handleUpdateSingleParagraph = (paragraphIndex: number, nextText: string) => {
    if (!activeChapter) return;
    const nextParagraphs = activeChapter.paragraphs.map((p, idx) =>
      idx === paragraphIndex ? nextText : p
    );
    handleUpdateParagraphs(nextParagraphs);
    showToast('Paragraph updated');
  };

  const handleUpdateChapterMeta = (
    patch: Partial<Pick<Chapter, 'title' | 'dayLabel' | 'location'>>
  ) => {
    if (!activeChapter) return;
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((c) => (c.id === activeChapter.id ? { ...c, ...patch } : c))
    }));
  };

  const handleMoveChapter = (chapterId: string, direction: -1 | 1) => {
    updateActiveBook((book) => {
      const idx = book.chapters.findIndex((c) => c.id === chapterId);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= book.chapters.length) return book;
      const reordered = [...book.chapters];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);
      return {
        ...book,
        chapters: reordered.map((ch, i) => ({ ...ch, number: i + 1 }))
      };
    });
  };

  const handleDeleteChapter = (chapterId: string) => {
    if (activeBook.chapters.length <= 1) {
      showToast('A manuscript needs at least one chapter');
      return;
    }
    const remaining = activeBook.chapters.filter((c) => c.id !== chapterId);
    updateActiveBook((book) => ({
      ...book,
      chapters: remaining.map((ch, i) => ({ ...ch, number: i + 1 }))
    }));
    if (activeChapterId === chapterId) {
      setActiveChapterId(remaining[0].id);
      setLeftSection({ type: 'chapter', chapterId: remaining[0].id });
    }
    showToast('Chapter deleted');
  };

  const handleUpdateBookMeta = (
    bookId: string,
    patch: Partial<Pick<BookProject, 'title' | 'subtitle' | 'draftLabel' | 'coverTone'>>
  ) => {
    setBooks((prev) =>
      prev.map((b) => (b.id === bookId ? { ...b, ...patch, lastEdited: 'Edited just now' } : b))
    );
  };

  const handleDeleteBook = (bookId: string) => {
    setBooks((prev) => {
      const next = prev.filter((b) => b.id !== bookId);
      if (activeBookId === bookId) {
        setActiveBookId(next[0]?.id ?? '');
        if (next.length === 0) setScreen('bookshelf');
      }
      return next;
    });
    showToast('Manuscript removed from library');
  };

  const handleReplaceInWholeBook = (findText: string, replaceText: string): number => {
    if (!activeBook || !findText) return 0;
    let total = 0;
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) => {
        const nextParagraphs = ch.paragraphs.map((p) => {
          const count = p.split(findText).length - 1;
          total += count;
          return count > 0 ? p.split(findText).join(replaceText) : p;
        });
        const words = nextParagraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;
        return { ...ch, paragraphs: nextParagraphs, wordCount: words };
      })
    }));
    return total;
  };

  const handleSaveSnapshot = () => {
    if (!activeChapter) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const count = (activeChapter.snapshots?.length ?? 0) + 1;
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) =>
        ch.id === activeChapter.id
          ? {
              ...ch,
              snapshots: [
                {
                  id: `snap-${Date.now()}`,
                  label: `Snapshot ${count}`,
                  createdAt: timeStr,
                  wordCount: ch.wordCount,
                  paragraphs: [...ch.paragraphs]
                },
                ...(ch.snapshots ?? [])
              ]
            }
          : ch
      )
    }));
    showToast(`Saved Snapshot ${count} for Chapter ${activeChapter.number}`);
  };

  const handleRestoreSnapshot = (snapshotId: string) => {
    if (!activeChapter) return;
    const snap = activeChapter.snapshots?.find((s) => s.id === snapshotId);
    if (!snap) return;
    handleUpdateParagraphs([...snap.paragraphs]);
    showToast(`Restored "${snap.label}"`);
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    if (!activeChapter) return;
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) =>
        ch.id === activeChapter.id
          ? { ...ch, snapshots: (ch.snapshots ?? []).filter((s) => s.id !== snapshotId) }
          : ch
      )
    }));
  };

  const handleUpdateEntity = (updated: StoryBibleEntity) => {
    updateActiveBook((book) => ({
      ...book,
      entities: book.entities.map((e) => (e.id === updated.id ? updated : e)),
      settings: {
        ...book.settings,
        customDictionary: book.settings.customDictionary.includes(updated.name)
          ? book.settings.customDictionary
          : [...book.settings.customDictionary, updated.name]
      }
    }));
  };

  const handleDeleteEntity = (entityId: string) => {
    updateActiveBook((book) => ({
      ...book,
      entities: book.entities.filter((e) => e.id !== entityId)
    }));
    showToast('Entry removed from Story Bible');
  };

  const handleUpdateThread = (updated: PlotThread) => {
    updateActiveBook((book) => ({
      ...book,
      plotThreads: book.plotThreads.map((t) => (t.id === updated.id ? updated : t))
    }));
  };

  const handleDeleteThread = (threadId: string) => {
    updateActiveBook((book) => ({
      ...book,
      plotThreads: book.plotThreads.filter((t) => t.id !== threadId)
    }));
    showToast('Plot thread deleted');
  };

  const handleResolveConflict = (
    conflictId: string,
    action: 'update-bible' | 'update-chapter' | 'flag' | 'dismiss'
  ) => {
    const conflict = activeBook.conflicts.find((c) => c.id === conflictId);
    if (!conflict) return;

    updateActiveBook((book) => {
      const nextChapters =
        action === 'update-chapter'
          ? book.chapters.map((ch) =>
              ch.id === conflict.chapterId
                ? {
                    ...ch,
                    paragraphs: ch.paragraphs.map((p) =>
                      p.replace(conflict.currentPhrase, conflict.earlierPhrase)
                    )
                  }
                : ch
            )
          : book.chapters;

      return {
        ...book,
        chapters: nextChapters,
        conflicts: book.conflicts.map((c) =>
          c.id === conflictId
            ? {
                ...c,
                status:
                  action === 'dismiss' ? 'dismissed' : action === 'flag' ? 'flagged' : 'resolved'
              }
            : c
        )
      };
    });

    setResolvingConflictId(null);
    const messages = {
      'update-chapter': `Updated Ch. ${conflict.chapterNumber} to "${conflict.earlierPhrase}"`,
      'update-bible': `Updated Story Bible to "${conflict.currentPhrase}"`,
      flag: 'Flagged for rewrite',
      dismiss: 'Dismissed'
    };
    showToast(messages[action]);
  };

  const handleApplyMechanicsFix = (alertId: string) => {
    const alert = activeMechanicsAlerts.find((m) => m.id === alertId);
    if (!alert) return;

    if (alert.replacement !== undefined) {
      updateActiveBook((book) => ({
        ...book,
        chapters: book.chapters.map((ch) =>
          ch.id === alert.chapterId
            ? {
                ...ch,
                paragraphs: ch.paragraphs.map((p) => p.replace(alert.matchText, alert.replacement!))
              }
            : ch
        )
      }));
    }
    showToast(alert.fixLabel);
  };

  const handleDismissMechanics = (alertId: string) => {
    setDismissedKeys((prev) => (prev.includes(alertId) ? prev : [...prev, alertId]));
    showToast('Ignored');
  };

  const handleAddWordToDictionary = (word: string, alertId: string) => {
    const clean = word.trim();
    if (clean) {
      updateActiveBook((book) => ({
        ...book,
        settings: {
          ...book.settings,
          customDictionary: book.settings.customDictionary.includes(clean)
            ? book.settings.customDictionary
            : [...book.settings.customDictionary, clean]
        }
      }));
    }
    setDismissedKeys((prev) => (prev.includes(alertId) ? prev : [...prev, alertId]));
    showToast(`Added "${clean}" to custom dictionary`);
  };

  const formatAIProgress = (taskLabel: string, ev: AIProgressEvent): string => {
    if (ev.stage === 'fallback' && ev.note) return ev.note;
    const prefix = ev.note ? `${taskLabel} · ${ev.note}` : `${taskLabel} (${ev.model})`;
    if (ev.stage === 'connecting') return `${prefix} — connecting…`;
    if (ev.stage === 'thinking') return `${prefix} — reading & cross-checking…`;
    const kb = ev.charsReceived ? ` · ${(ev.charsReceived / 1024).toFixed(1)} KB` : '';
    return `${prefix} — receiving results${kb}…`;
  };

  const handleCancelAI = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiBusy(null);
    setAiBanner({ tone: 'error', message: 'Scan cancelled.' });
  };

  const mergeStoryBibleEntities = (
    existing: StoryBibleEntity[],
    incoming: StoryBibleEntity[]
  ): { merged: StoryBibleEntity[]; addedNames: string[] } => {
    const byKey = new Map(existing.map((e) => [e.name.toLowerCase().trim(), e]));
    const addedNames: string[] = [];
    const updatedMap = new Map(byKey);

    for (const inc of incoming) {
      const key = inc.name.toLowerCase().trim();
      const prev = updatedMap.get(key);
      if (!prev) {
        updatedMap.set(key, inc);
        addedNames.push(inc.name);
      } else {
        const traitMap = new Map(prev.traits.map((t) => [t.label.toLowerCase().trim(), t]));
        for (const t of inc.traits) {
          const tk = t.label.toLowerCase().trim();
          if (!traitMap.has(tk)) traitMap.set(tk, t);
        }
        const mentionKeys = new Set(prev.mentions.map((m) => `${m.chapterNumber}:${m.quote}`));
        const mergedMentions = [...prev.mentions];
        for (const m of inc.mentions) {
          const mk = `${m.chapterNumber}:${m.quote}`;
          if (!mentionKeys.has(mk)) {
            mentionKeys.add(mk);
            mergedMentions.push(m);
          }
        }
        updatedMap.set(key, {
          ...prev,
          aliases: Array.from(new Set([...prev.aliases, ...inc.aliases])),
          summary: prev.summary || inc.summary,
          carryoverState: inc.carryoverState || prev.carryoverState,
          knowledgeNotes: inc.knowledgeNotes || prev.knowledgeNotes,
          chaptersPresent: Array.from(
            new Set([...prev.chaptersPresent, ...inc.chaptersPresent])
          ).sort((a, b) => a - b),
          traits: Array.from(traitMap.values()),
          mentions: mergedMentions.slice(0, 12)
        });
      }
    }

    return { merged: Array.from(updatedMap.values()), addedNames };
  };

  const mergeContinuityConflicts = (
    existing: ContinuityConflict[],
    incoming: ContinuityConflict[]
  ): ContinuityConflict[] => {
    const archived = existing.filter((c) => c.status !== 'open');
    const suppressed = new Set(
      archived.map(
        (c) =>
          c.fingerprint ??
          computeConflictFingerprint(
            c.earlierChapterNumber,
            c.earlierPhrase,
            c.chapterNumber,
            c.currentPhrase
          )
      )
    );
    const fresh = incoming.filter((c) => {
      const fp =
        c.fingerprint ??
        computeConflictFingerprint(
          c.earlierChapterNumber,
          c.earlierPhrase,
          c.chapterNumber,
          c.currentPhrase
        );
      return !suppressed.has(fp);
    });
    return [...fresh, ...archived];
  };

  const handleRunPolishAuditAI = async () => {
    const cfg = requireAIConfig();
    if (!cfg || !activeBook || !activeChapter) return;
    if (cfg.provider === 'webchat') {
      showToast('AI Chapter Polish works best with a free Gemini API key — add one in AI Setup');
      setShowAISetupModal(true);
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('polish');
      const label = `Polishing Chapter ${activeChapter.number}`;
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const notes = await auditChapterPolishAI(cfg, activeBook, activeChapter, {
        signal: controller.signal,
        onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
      });
      updateActiveBook((book) => ({
        ...book,
        polishNotes: [
          ...notes,
          ...book.polishNotes.filter((n) => n.chapterId !== activeChapter.id)
        ]
      }));
      const msg =
        notes.length > 0
          ? `Found ${notes.length} high-impact line-editing notes for Chapter ${activeChapter.number}`
          : `Chapter ${activeChapter.number} reads cleanly — no major prose issues found`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg = err instanceof Error ? `Polish failed: ${err.message}` : 'Polish failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleActionPolish = (
    noteId: string,
    action: 'mark' | 'dismiss' | 'replace',
    replacement?: string
  ) => {
    const note = activePolishNotes.find((p) => p.id === noteId);
    if (!note) return;

    if (action === 'replace' && replacement) {
      const nextText = replacement.startsWith('(') ? '' : replacement;
      updateActiveBook((book) => ({
        ...book,
        chapters: book.chapters.map((ch) =>
          ch.id === note.chapterId
            ? {
                ...ch,
                paragraphs: ch.paragraphs.map((p) =>
                  p.replace(note.matchText, nextText).replace(/\s{2,}/g, ' ')
                )
              }
            : ch
        )
      }));
      showToast(nextText ? `Replaced with "${nextText}"` : `Cut "${note.matchText}"`);
      return;
    }

    setDismissedKeys((prev) => (prev.includes(noteId) ? prev : [...prev, noteId]));
    showToast(action === 'mark' ? 'Marked for polish' : 'Dismissed');
  };

  const handleQuickAddEntity = (
    name: string,
    category: StoryBibleEntity['category'] = 'characters'
  ) => {
    if (!activeChapter) return;
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('');
    const newEnt: StoryBibleEntity = {
      id: `ent-${Date.now()}`,
      name,
      aliases: [name],
      category,
      role: 'Added from manuscript',
      avatarInitials: initials || 'NE',
      avatarTone: 'amber',
      summary: `Spotted in Chapter ${activeChapter.number}.`,
      traits: [{ label: 'First Mention', value: `Chapter ${activeChapter.number}` }],
      carryoverState: `Introduced in Chapter ${activeChapter.number}`,
      chaptersPresent: [activeChapter.number],
      mentions: [
        {
          chapterId: activeChapter.id,
          chapterNumber: activeChapter.number,
          quote: '"Referenced in current chapter..."'
        }
      ]
    };
    updateActiveBook((book) => ({
      ...book,
      entities: [newEnt, ...book.entities],
      settings: {
        ...book.settings,
        customDictionary: book.settings.customDictionary.includes(name)
          ? book.settings.customDictionary
          : [...book.settings.customDictionary, name]
      }
    }));
    showToast(`Added "${name}" to Story Bible & Dictionary`);
  };

  const handleToggleThreadResolved = (threadId: string) => {
    updateActiveBook((book) => ({
      ...book,
      plotThreads: book.plotThreads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              status: t.status === 'resolved' ? 'open' : 'resolved',
              statusText:
                t.status === 'resolved'
                  ? `Open · Setup Ch. ${t.startChapter}`
                  : `Resolved · Ch. ${t.startChapter} → Ch. ${t.endChapter}`
            }
          : t
      )
    }));
  };

  const handleAddThread = () => {
    updateActiveBook((book) => ({
      ...book,
      plotThreads: [
        ...book.plotThreads,
        {
          id: `thread-${Date.now()}`,
          title: 'Elian Vance’s Brass Key',
          status: 'open',
          statusText: 'Open · Setup Ch. 1, Last mentioned Ch. 2',
          tone: 'amber',
          startChapter: 1,
          endChapter: 6,
          category: "Chekhov's Guns",
          notes: 'Left beside Mara’s teacup; unlocks the harbormaster’s cabinet.'
        }
      ]
    }));
    showToast('Added plot thread');
  };

  const handleUpdateSettings = (next: BookSettings) => {
    updateActiveBook((book) => ({ ...book, settings: next }));
  };

  const handleSaveAIConfig = (next: AIConfig) => {
    setAIConfig(next);
    saveAIConfig(next);
    showToast(
      isAIConfigured(next)
        ? `Saved ${PROVIDER_PRESETS[next.provider].label} settings`
        : 'AI settings saved (local-only mode)'
    );
  };

  const handleExportBackup = () => {
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), books }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    saveAs(blob, `Folio_Library_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    showToast('Downloaded library backup (.json)');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { books?: BookProject[] };
      if (!Array.isArray(parsed.books) || parsed.books.length === 0) {
        showToast('Backup file did not contain any manuscripts');
        return;
      }
      setBooks(parsed.books);
      setActiveBookId(parsed.books[0].id);
      setActiveChapterId(parsed.books[0].chapters[0]?.id ?? 'ch-1');
      setShowAISetupModal(false);
      showToast(`Restored ${parsed.books.length} manuscripts from backup`);
    } catch {
      showToast('Could not read backup file');
    }
  };

  const requireAIConfig = (): AIConfig | null => {
    if (isAIConfigured(aiConfig)) return aiConfig;
    setShowAISetupModal(true);
    showToast('Connect your AI provider key to run deep audits');
    return null;
  };

  const handleFullManuscriptScanAI = async () => {
    const cfg = requireAIConfig();
    if (!cfg || !activeBook) return;
    if (cfg.provider === 'webchat') {
      setWebChatKind('full');
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('full');
      const label = `Scanning "${activeBook.title}"`;
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const { entities: extracted, plotThreads, conflicts: found, chapterSummaries, contextStats } =
        await runFullManuscriptScan(cfg, activeBook, {
          signal: controller.signal,
          onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
        });
      updateActiveBook((book) => {
        const { merged, addedNames } = mergeStoryBibleEntities(book.entities, extracted);
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          entities: merged,
          plotThreads: plotThreads.length > 0 ? plotThreads : book.plotThreads,
          conflicts: mergeContinuityConflicts(book.conflicts, found),
          settings: {
            ...book.settings,
            customDictionary: Array.from(
              new Set([...book.settings.customDictionary, ...addedNames])
            )
          }
        };
      });
      const savingsNote =
        contextStats.savingsPercent > 0 ? ` · saved ${contextStats.savingsPercent}% tokens` : '';
      const msg = `Scan complete — ${extracted.length} Story Bible entries, ${plotThreads.length} plot threads, ${found.length} continuity checks${savingsNote}`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? `Manuscript scan failed: ${err.message}` : 'Manuscript scan failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleScanStoryBibleAI = async () => {
    if (activeBook && activeBook.plotThreads.length === 0 && activeBook.conflicts.length === 0) {
      await handleFullManuscriptScanAI();
      return;
    }
    const cfg = requireAIConfig();
    if (!cfg || !activeBook) return;
    if (cfg.provider === 'webchat') {
      setWebChatKind('bible');
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('bible');
      const label = 'Scanning Story Bible';
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const { entities: extracted, chapterSummaries, contextStats } =
        await extractStoryBibleFromBook(cfg, activeBook, {
          signal: controller.signal,
          onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
        });
      updateActiveBook((book) => {
        const { merged, addedNames } = mergeStoryBibleEntities(book.entities, extracted);
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          entities: merged,
          settings: {
            ...book.settings,
            customDictionary: Array.from(new Set([...book.settings.customDictionary, ...addedNames]))
          }
        };
      });
      const savingsNote =
        contextStats.savingsPercent > 0 ? ` · saved ${contextStats.savingsPercent}% tokens` : '';
      const msg =
        extracted.length > 0
          ? `Story Bible scan complete — found ${extracted.length} entries${savingsNote}`
          : `Story Bible scan finished, but no new entries were returned${savingsNote}`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg = err instanceof Error ? `Story Bible scan failed: ${err.message}` : 'AI scan failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleRunContinuityAuditAI = async () => {
    if (activeBook && activeBook.entities.length === 0 && activeBook.plotThreads.length === 0) {
      await handleFullManuscriptScanAI();
      return;
    }
    const cfg = requireAIConfig();
    if (!cfg || !activeBook) return;
    if (cfg.provider === 'webchat') {
      setWebChatKind('continuity');
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('continuity');
      const label = 'Auditing Continuity';
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const { conflicts: found, chapterSummaries, contextStats } =
        await auditCrossChapterContinuity(cfg, activeBook, {
          signal: controller.signal,
          onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
        });
      updateActiveBook((book) => {
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          conflicts: mergeContinuityConflicts(book.conflicts, found)
        };
      });
      const savingsNote =
        contextStats.savingsPercent > 0 ? ` (saved ${contextStats.savingsPercent}% tokens)` : '';
      const msg =
        found.length > 0
          ? `Continuity audit found ${found.length} grounded check${found.length === 1 ? '' : 's'}${savingsNote}`
          : `Continuity audit complete — no contradictions found${savingsNote}`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? `Continuity audit failed: ${err.message}` : 'Continuity audit failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleAuditPlotThreadsAI = async () => {
    if (activeBook && activeBook.entities.length === 0 && activeBook.conflicts.length === 0) {
      await handleFullManuscriptScanAI();
      return;
    }
    const cfg = requireAIConfig();
    if (!cfg || !activeBook) return;
    if (cfg.provider === 'webchat') {
      setWebChatKind('plot');
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('plot');
      const label = 'Mapping Plot Threads';
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const { threads, chapterSummaries, contextStats } = await auditPlotThreadsAndTimeline(
        cfg,
        activeBook,
        {
          signal: controller.signal,
          onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
        }
      );
      updateActiveBook((book) => {
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          plotThreads: threads.length > 0 ? threads : book.plotThreads
        };
      });
      const savingsNote =
        contextStats.savingsPercent > 0 ? ` (saved ${contextStats.savingsPercent}% tokens)` : '';
      const msg = `Plot audit mapped ${threads.length} story threads${savingsNote}`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg = err instanceof Error ? `Plot audit failed: ${err.message}` : 'Plot audit failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleClearAICache = () => {
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) => ({ ...ch, aiCache: undefined }))
    }));
    showToast('Cleared chapter summary cache — next AI audit will scan full text');
  };

  const handleApplyWebChatResponse = (rawResponse: string) => {
    if (!webChatKind || !activeBook) return;
    if (webChatKind === 'full') {
      const { entities: extracted, plotThreads, conflicts: found, chapterSummaries } =
        parseFullManuscriptScanOutput(rawResponse, activeBook);
      updateActiveBook((book) => {
        const existingNames = new Set(book.entities.map((e) => e.name.toLowerCase()));
        const fresh = extracted.filter((e) => !existingNames.has(e.name.toLowerCase()));
        const addedNames = fresh.map((e) => e.name);
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          entities: [...fresh, ...book.entities],
          plotThreads: plotThreads.length > 0 ? plotThreads : book.plotThreads,
          conflicts: [...found, ...book.conflicts.filter((c) => c.status !== 'open')],
          settings: {
            ...book.settings,
            customDictionary: Array.from(
              new Set([...book.settings.customDictionary, ...addedNames])
            )
          }
        };
      });
      setWebChatKind(null);
      const msg = `Imported ${extracted.length} Story Bible entries, ${plotThreads.length} plot threads, and ${found.length} continuity checks`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } else if (webChatKind === 'bible') {
      const { entities: extracted, chapterSummaries } = parseStoryBibleOutput(
        rawResponse,
        activeBook
      );
      updateActiveBook((book) => {
        const { merged, addedNames } = mergeStoryBibleEntities(book.entities, extracted);
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          entities: merged,
          settings: {
            ...book.settings,
            customDictionary: Array.from(new Set([...book.settings.customDictionary, ...addedNames]))
          }
        };
      });
      setWebChatKind(null);
      showToast(
        `Imported ${extracted.length} Story Bible entries` +
          (chapterSummaries.length > 0 ? ` · cached ${chapterSummaries.length} chapter summaries` : '')
      );
    } else if (webChatKind === 'continuity') {
      const { conflicts: found, chapterSummaries } = parseContinuityOutput(rawResponse, activeBook);
      updateActiveBook((book) => {
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          conflicts: mergeContinuityConflicts(book.conflicts, found)
        };
      });
      setWebChatKind(null);
      showToast(
        (found.length > 0
          ? `Imported ${found.length} verified continuity conflict${found.length === 1 ? '' : 's'}`
          : 'No verbatim contradictions found in reply') +
          (chapterSummaries.length > 0 ? ` · cached ${chapterSummaries.length} summaries` : '')
      );
    } else if (webChatKind === 'plot') {
      const { threads, chapterSummaries } = parsePlotThreadsOutput(rawResponse);
      updateActiveBook((book) => {
        const { chapters: nextChapters } = applyChapterSummariesToBook(book, chapterSummaries);
        return {
          ...book,
          chapters: nextChapters,
          plotThreads: threads.length > 0 ? threads : book.plotThreads
        };
      });
      setWebChatKind(null);
      showToast(
        `Imported ${threads.length} plot threads` +
          (chapterSummaries.length > 0 ? ` · cached ${chapterSummaries.length} summaries` : '')
      );
    }
  };

  const handleCompleteOnboarding = (nextConfig: AIConfig, skippedAI: boolean) => {
    setAIConfig(nextConfig);
    saveAIConfig(nextConfig);
    saveOnboardingDone(true);
    setShowOnboarding(false);
    showToast(
      !skippedAI && isAIConfigured(nextConfig)
        ? `Connected to ${PROVIDER_PRESETS[nextConfig.provider].label}`
        : 'Ready to write — add an AI key anytime in AI Setup'
    );
  };

  if (showOnboarding) {
    return (
      <OnboardingFlow
        initialConfig={aiConfig}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onComplete={handleCompleteOnboarding}
        onImportFirstDocx={(file, nextConfig) => {
          setAIConfig(nextConfig);
          saveAIConfig(nextConfig);
          saveOnboardingDone(true);
          setShowOnboarding(false);
          void handleImportDocx(file);
        }}
      />
    );
  }

  if (screen === 'bookshelf' || !activeBook || !activeChapter) {
    return (
      <>
        <BookshelfView
          books={books}
          isDark={isDark}
          isAIConnected={isAIConfigured(aiConfig)}
          isImporting={isImporting}
          onToggleTheme={() => setIsDark((d) => !d)}
          onOpenAISetup={() => setShowAISetupModal(true)}
          onOpenBook={handleOpenBook}
          onCreateBook={handleCreateBook}
          onImportFile={(file) => void handleImportDocx(file)}
          onUpdateBookMeta={handleUpdateBookMeta}
          onDeleteBook={handleDeleteBook}
        />
        {showAISetupModal ? (
          <AISetupModal
            config={aiConfig}
            onSave={handleSaveAIConfig}
            onExportBackup={handleExportBackup}
            onImportBackup={(file) => void handleImportBackup(file)}
            onReplayOnboarding={() => {
              saveOnboardingDone(false);
              setShowOnboarding(true);
            }}
            onClose={() => setShowAISetupModal(false)}
          />
        ) : null}

        {toast ? (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-md">
            {toast}
          </div>
        ) : null}
      </>
    );
  }

  const getChapterBadgeCount = (chId: string): number => {
    if (mode === 'continuity') {
      return activeBook.conflicts.filter((c) => c.chapterId === chId && c.status === 'open').length;
    }
    if (mode === 'mechanics') {
      return (liveMechanicsByChapter.get(chId) ?? []).length;
    }
    if (mode === 'polish') {
      return (livePolishByChapter.get(chId) ?? []).length;
    }
    return 0;
  };

  const resolvingConflict = activeBook.conflicts.find((c) => c.id === resolvingConflictId) ?? null;
  const resolvingEntity = resolvingConflict
    ? activeBook.entities.find((e) => e.id === resolvingConflict.entityId)
    : undefined;

  const isFullWidthView = mode === 'plot' || resolvingConflict !== null;

  return (
    <div className="h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-hidden">
      {/* QUIET NATIVE-FEEL TOP TITLEBAR */}
      <header className="h-12 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-3.5 flex items-center justify-between gap-4 shrink-0 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              setScreen('bookshelf');
            }}
            title="Back to Library"
            className="p-1.5 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="font-serif-book text-[15px] font-medium truncate">
            {activeBook.title}
          </span>
          <span className="text-[11px] text-[var(--ink-muted)] hidden lg:inline shrink-0">
            {activeBook.draftLabel}
          </span>
        </div>

        {/* Center: Clean Flat Segmented Mode & Lens Switcher */}
        <nav
          aria-label="Modes and Lenses"
          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--bg-subtle)]/80 shrink-0"
        >
          {(
            [
              { id: 'write', label: 'Write', dot: null },
              { id: 'continuity', label: 'Continuity', dot: 'bg-[var(--amber-accent)]' },
              { id: 'plot', label: 'Plot', dot: 'bg-[var(--amber-accent)]' },
              { id: 'mechanics', label: 'Mechanics', dot: 'bg-[var(--slate-accent)]' },
              { id: 'polish', label: 'Polish', dot: 'bg-[var(--ochre-accent)]' }
            ] as const
          ).map((item) => {
            const isActive = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectMode(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-md text-xs transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] font-medium shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {isActive && item.dot ? (
                  <span className={`w-1.5 h-1.5 rounded-full ${item.dot}`} />
                ) : null}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Quiet Utility Actions */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={aiBusy !== null}
            onClick={() => void handleFullManuscriptScanAI()}
            title="Scan manuscript for Story Bible, Plot Threads, and Continuity in one pass"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--amber-ink)] bg-[var(--amber-tint)]/80 hover:bg-[var(--amber-tint)] border border-[var(--amber-border)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${aiBusy === 'full' ? 'animate-spin' : ''}`} />
            <span className="hidden lg:inline">
              {aiBusy === 'full' ? 'Scanning…' : 'Scan Book'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => (showReadAloud ? stopSpeech() : startSpeech())}
            title="Read Aloud"
            className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              showReadAloud
                ? 'bg-[var(--amber-tint)] text-[var(--amber-ink)] font-medium'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Read</span>
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            title="Import / Export .docx"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            title={isDark ? 'Daylight Parchment' : 'Late-Night Study'}
            className="p-1.5 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setIsFocusMode((f) => !f)}
            title={isFocusMode ? 'Show Panels' : 'Focus Mode'}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              isFocusMode
                ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
            }`}
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* LIVE AI SCAN / AUDIT STATUS BAR */}
      {aiBanner ? (
        <div
          className={`min-h-9 py-1.5 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-xs shrink-0 ${
            aiBanner.tone === 'error'
              ? 'bg-[var(--terra-tint)] text-[var(--terra-ink)]'
              : aiBanner.tone === 'success'
                ? 'bg-[var(--sage-tint)] text-[var(--sage-ink)]'
                : 'bg-[var(--amber-tint)] text-[var(--amber-ink)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {aiBanner.tone === 'busy' ? (
              <span className="w-2 h-2 rounded-full bg-current animate-pulse shrink-0" />
            ) : null}
            <span className="truncate font-medium">{aiBanner.message}</span>
          </div>
          {aiBanner.tone === 'busy' ? (
            <button
              type="button"
              onClick={handleCancelAI}
              className="text-[11px] font-medium opacity-80 hover:opacity-100 underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAiBanner(null)}
              className="text-[11px] opacity-75 hover:opacity-100 underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      ) : null}

      {/* REAL BROWSER TTS READ-ALOUD STRIP */}
      {showReadAloud ? (
        <div className="h-9 border-b border-[var(--border-hairline)] bg-[var(--amber-tint)]/60 px-4 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlayPauseSpeech}
              className="w-5 h-5 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] flex items-center justify-center cursor-pointer"
            >
              {isReadingAloud ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={stopSpeech}
              title="Stop reading"
              className="p-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
            >
              <Square className="w-3 h-3" />
            </button>
            <span className="font-medium text-[var(--ink-primary)]">
              Reading Chapter {activeChapter.number}
            </span>
            <div className="flex items-center gap-1 ml-2">
              {[0.9, 1.0, 1.2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => {
                    setSpeechRate(rate);
                    startSpeech(rate);
                  }}
                  className={`px-1.5 py-0.5 rounded font-mono-meta text-[10px] cursor-pointer ${
                    speechRate === rate
                      ? 'bg-[var(--bg-card)] text-[var(--ink-primary)] font-semibold'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {rate.toFixed(1)}×
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={stopSpeech}
            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* MAIN WORKSPACE */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {!isFocusMode && !isFullWidthView ? (
          <aside className="w-56 border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] flex flex-col shrink-0 overflow-hidden">
            <div className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
              <div>
                <div className="flex items-center justify-between px-2 mb-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">
                    Manuscript
                  </span>
                  <button
                    type="button"
                    onClick={handleAddChapter}
                    title="New Chapter"
                    className="p-0.5 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-0.5">
                  {activeBook.chapters.map((ch, idx) => {
                    const isSelected =
                      leftSection.type === 'chapter' && leftSection.chapterId === ch.id;
                    const badgeCount = getChapterBadgeCount(ch.id);

                    return (
                      <div
                        key={ch.id}
                        className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md text-[12.5px] transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveChapterId(ch.id);
                            setLeftSection({ type: 'chapter', chapterId: ch.id });
                          }}
                          className="flex-1 text-left truncate cursor-pointer"
                        >
                          <span className="font-mono-meta text-[11px] text-[var(--ink-muted)] mr-1.5">
                            {ch.number}
                          </span>
                          {ch.title}
                        </button>

                        {/* Hover chapter reorder / delete controls */}
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                          {idx > 0 ? (
                            <button
                              type="button"
                              title="Move up"
                              onClick={() => handleMoveChapter(ch.id, -1)}
                              className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                          ) : null}
                          {idx < activeBook.chapters.length - 1 ? (
                            <button
                              type="button"
                              title="Move down"
                              onClick={() => handleMoveChapter(ch.id, 1)}
                              className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          ) : null}
                          {activeBook.chapters.length > 1 ? (
                            <button
                              type="button"
                              title="Delete chapter"
                              onClick={() => {
                                if (window.confirm(`Delete Chapter ${ch.number}: "${ch.title}"?`)) {
                                  handleDeleteChapter(ch.id);
                                }
                              }}
                              className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--terra-ink)] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          ) : null}
                        </div>

                        {mode !== 'write' ? (
                          <span className="group-hover:hidden shrink-0">
                            {badgeCount > 0 ? (
                              <span className="font-mono-meta text-[11px] text-[var(--ink-muted)]">
                                {badgeCount}
                              </span>
                            ) : (
                              <Check className="w-3 h-3 text-[var(--sage-ink)] opacity-75" />
                            )}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--border-hairline)]">
                <span className="block px-2 mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">
                  Story Bible
                </span>
                <div className="space-y-0.5">
                  {(
                    [
                      { id: 'characters', label: 'Characters' },
                      { id: 'locations', label: 'Locations' },
                      { id: 'items-lore', label: 'Items & Lore' }
                    ] as const
                  ).map((item) => {
                    const isSelected =
                      leftSection.type === 'story-bible' && leftSection.category === item.id;
                    const count = activeBook.entities.filter((e) => e.category === item.id).length;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setLeftSection({ type: 'story-bible', category: item.id });
                          setSelectedEntityId(null);
                        }}
                        className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[12.5px] transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        <span>{item.label}</span>
                        <span className="font-mono-meta text-[11px] text-[var(--ink-muted)]">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setLeftSection({ type: 'settings' })}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  leftSection.type === 'settings'
                    ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)]'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Book Settings</span>
              </button>
            </div>
          </aside>
        ) : null}

        {isFocusMode ? (
          <button
            type="button"
            onClick={() => setIsFocusMode(false)}
            title="Show Sidebar"
            className="fixed left-3 top-1/2 -translate-y-1/2 z-30 p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        ) : null}

        {resolvingConflict ? (
          <ContinuityResolverView
            conflict={resolvingConflict}
            conflictIndex={Math.max(
              0,
              activeBook.conflicts.findIndex((c) => c.id === resolvingConflict.id)
            )}
            totalConflicts={activeBook.conflicts.length}
            entity={resolvingEntity}
            onBack={() => setResolvingConflictId(null)}
            onResolve={handleResolveConflict}
            onOpenFullProfile={(ent) => {
              setResolvingConflictId(null);
              setSelectedEntityId(ent.id);
              setLeftSection({ type: 'story-bible', category: ent.category });
            }}
          />
        ) : mode === 'plot' ? (
          <PlotBoardView
            chapters={activeBook.chapters}
            activeChapterNumber={activeChapter.number}
            threads={activeBook.plotThreads}
            isAuditingPlot={aiBusy === 'plot' || aiBusy === 'full'}
            onAuditPlotThreads={() => void handleAuditPlotThreadsAI()}
            onJumpToChapterNumber={handleJumpToChapterNumber}
            onToggleThreadResolved={handleToggleThreadResolved}
            onUpdateThread={handleUpdateThread}
            onDeleteThread={handleDeleteThread}
            onAddThread={handleAddThread}
          />
        ) : leftSection.type === 'story-bible' ? (
          <StoryBibleView
            category={leftSection.category}
            entities={activeBook.entities}
            activeChapter={activeChapter}
            selectedEntityId={selectedEntityId}
            isScanning={aiBusy === 'bible' || aiBusy === 'full'}
            onScanManuscript={() => void handleScanStoryBibleAI()}
            onJumpToChapter={handleJumpToChapter}
            onAddEntity={(cat) => handleQuickAddEntity('New Entry', cat)}
            onUpdateEntity={handleUpdateEntity}
            onDeleteEntity={handleDeleteEntity}
            onToast={showToast}
          />
        ) : leftSection.type === 'settings' ? (
          <SettingsView
            bookTitle={activeBook.title}
            settings={activeBook.settings}
            aiConfig={aiConfig}
            cachedChapterCount={activeBook.chapters.filter((ch) => isChapterCacheValid(ch)).length}
            totalChapterCount={activeBook.chapters.length}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onUpdateSettings={handleUpdateSettings}
            onOpenAISetup={() => setShowAISetupModal(true)}
            onClearAICache={handleClearAICache}
          />
        ) : mode === 'write' ? (
          <WriteView
            chapter={activeChapter}
            entities={activeBook.entities}
            unlistedNames={unlistedNames}
            dailyWordGoal={activeBook.settings.dailyWordGoal}
            isFocusMode={isFocusMode}
            showSceneCast={showSceneCast}
            onToggleFocusMode={() => setIsFocusMode((f) => !f)}
            onToggleSceneCast={() => setShowSceneCast((s) => !s)}
            onUpdateParagraphs={handleUpdateParagraphs}
            onReplaceInWholeBook={handleReplaceInWholeBook}
            onUpdateChapterMeta={handleUpdateChapterMeta}
            onSaveSnapshot={handleSaveSnapshot}
            onRestoreSnapshot={handleRestoreSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
            onOpenEntityInBible={(ent) => {
              setSelectedEntityId(ent.id);
              setLeftSection({ type: 'story-bible', category: ent.category });
            }}
            onQuickAddEntity={(name) => handleQuickAddEntity(name, 'characters')}
            onToast={showToast}
          />
        ) : (
          <AnnotatedLensView
            lens={mode}
            chapter={activeChapter}
            conflicts={activeBook.conflicts}
            mechanicsAlerts={activeMechanicsAlerts}
            polishNotes={activePolishNotes}
            isFocusMode={isFocusMode}
            isAuditingContinuity={aiBusy === 'continuity' || aiBusy === 'full'}
            isAuditingPolish={aiBusy === 'polish'}
            onRunContinuityAudit={() => void handleRunContinuityAuditAI()}
            onRunPolishAudit={() => void handleRunPolishAuditAI()}
            onOpenConflictResolver={(id) => setResolvingConflictId(id)}
            onQuickDismissConflict={(id) => handleResolveConflict(id, 'dismiss')}
            onJumpToChapter={handleJumpToChapter}
            onApplyMechanicsFix={handleApplyMechanicsFix}
            onDismissMechanics={handleDismissMechanics}
            onAddWordToDictionary={handleAddWordToDictionary}
            onActionPolish={handleActionPolish}
            onUpdateParagraph={handleUpdateSingleParagraph}
            onStartReadAloud={() => startSpeech()}
          />
        )}

        {isFocusMode ? (
          <button
            type="button"
            onClick={() => setIsFocusMode(false)}
            title="Show Margin"
            className="fixed right-3 top-1/2 -translate-y-1/2 z-30 p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {/* REAL IMPORT / EXPORT MODAL */}
      {showExportModal ? (
        <ExportModal
          bookTitle={activeBook.title}
          draftLabel={activeBook.draftLabel}
          onClose={() => setShowExportModal(false)}
          onExportCleanDocx={async () => {
            await exportCleanDocx(activeBook);
            showToast(`Downloaded "${activeBook.title}.docx"`);
          }}
          onExportAnnotatedDocx={async () => {
            const count = await exportAnnotatedDocx(activeBook, liveMechanicsByChapter);
            showToast(`Downloaded annotated .docx with ${count} Word margin comments`);
          }}
          onExportStyleSheet={() => {
            exportStoryBibleMarkdown(activeBook);
            showToast(`Downloaded Story Bible Style Sheet (.md)`);
          }}
          onImportDocxFile={handleImportDocx}
        />
      ) : null}

      {webChatKind ? (() => {
        const bundle = buildWebChatPrompt(webChatKind, activeBook);
        return (
          <WebChatBridgeModal
            kind={webChatKind}
            bookTitle={activeBook.title}
            promptText={bundle.prompt}
            contextStats={bundle.contextStats}
            onApplyResponse={handleApplyWebChatResponse}
            onClose={() => setWebChatKind(null)}
          />
        );
      })() : null}

      {showAISetupModal ? (
        <AISetupModal
          config={aiConfig}
          onSave={handleSaveAIConfig}
          onExportBackup={handleExportBackup}
          onImportBackup={(file) => void handleImportBackup(file)}
          onReplayOnboarding={() => {
            saveOnboardingDone(false);
            setShowOnboarding(true);
          }}
          onClose={() => setShowAISetupModal(false)}
        />
      ) : null}

      {toast ? (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-md">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
