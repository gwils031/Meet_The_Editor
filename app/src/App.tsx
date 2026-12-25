import { saveAs } from 'file-saver';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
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
  X
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AISetupModal } from './components/AISetupModal';
import { AnnotatedLensView } from './components/AnnotatedLensView';
import { BookshelfView } from './components/BookshelfView';
import { ContinuityResolverView } from './components/ContinuityResolverView';
import { EditorialReviewView } from './components/EditorialReviewView';
import { ExportModal } from './components/ExportModal';
import { InteractiveWalkthrough, type WalkthroughStep } from './components/InteractiveWalkthrough';
import { SettingsView } from './components/SettingsView';
import { StoryBibleView } from './components/StoryBibleView';
import { WebChatBridgeModal } from './components/WebChatBridgeModal';
import { WriteView } from './components/WriteView';
import {
  isAIConfigured,
  PROVIDER_PRESETS,
  registerAICancelHandler,
  type AIProgressEvent
} from './engine/aiClient';
import {
  applyChapterSummariesToBook,
  hashChapterContent,
  isChapterCacheValid
} from './engine/chapterCache';
import {
  exportAnnotatedDocx,
  exportCleanDocx,
  exportEditorialLetterMarkdown,
  exportStoryBibleMarkdown
} from './engine/docxIO';
import { runEditorialReviewAI } from './engine/editorialReview';
import { exportEpub } from './engine/epubIO';
import { importManuscriptFile } from './engine/manuscriptImport';
import {
  auditChapterPolishAI,
  buildWebChatPrompt,
  computeConflictFingerprint,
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
  loadTheme,
  loadTourDone,
  saveAIConfig,
  saveBooksAsync,
  saveDismissedKeys,
  saveTheme,
  saveTourDone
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
        loaded.reasoningModel === 'gemini-4-neon' ||
        loaded.reasoningModel === 'gemini-4-carbon' ||
        loaded.reasoningModel === 'gemini-4-hydrogen'
          ? 'gemini-helium'
          : loaded.reasoningModel;
      if (nextFast !== loaded.fastModel || nextReasoning !== loaded.reasoningModel) {
        const upgraded = { ...loaded, fastModel: nextFast, reasoningModel: nextReasoning };
        saveAIConfig(upgraded);
        return upgraded;
      }
    }
    return loaded;
  });
  const [showTour, setShowTour] = useState<boolean>(() => !loadTourDone());
  const [tourStepIndex, setTourStepIndex] = useState<number>(0);
  const [aiBusy, setAiBusy] = useState<
    'full' | 'bible' | 'continuity' | 'plot' | 'polish' | 'review' | null
  >(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const [aiBanner, setAiBanner] = useState<{
    tone: 'busy' | 'success' | 'error';
    message: string;
  } | null>(null);
  const [harperByChapter, setHarperByChapter] = useState<Map<string, MechanicsAlert[]>>(
    () => new Map()
  );
  const harperCacheRef = useRef<Map<string, { key: string; alerts: MechanicsAlert[] }>>(new Map());
  const lastSnapshotWordsRef = useRef<Map<string, number>>(new Map());
  const [isImporting, setIsImporting] = useState(false);
  const [webChatKind, setWebChatKind] = useState<AuditKind | null>(null);
  const [showAISetupModal, setShowAISetupModal] = useState(false);

  const [screen, setScreen] = useState<AppScreen>('bookshelf');
  const [activeBookId, setActiveBookId] = useState<string>(() => loadBooks()[0]?.id ?? 'glass-harbor');
  const [mode, setMode] = useState<EditorMode>('write');
  const [reviewSubTab, setReviewSubTab] = useState<'letter' | 'continuity'>('letter');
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

  // Debounced persistence (IndexedDB primary) so typing, imports, and scans never block the UI thread
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void saveBooksAsync(books);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [books]);

  // Writer keyboard shortcuts: Ctrl+1..3 to switch modes, Ctrl+\ for Focus Mode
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
        setMode('review');
        setResolvingConflictId(null);
      } else if (e.key === '3') {
        e.preventDefault();
        setMode('grammar');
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

  const mergedMechanicsByChapter = useMemo(() => {
    const map = new Map<string, MechanicsAlert[]>();
    if (!deferredBook) return map;
    for (const ch of deferredBook.chapters) {
      const local = liveMechanicsByChapter.get(ch.id) ?? [];
      const harper = harperByChapter.get(ch.id) ?? [];
      const merged = [...local];
      const seen = new Set(
        local.map((m) => `${m.paragraphIndex ?? 'x'}:${m.matchText.toLowerCase()}`)
      );
      for (const h of harper) {
        const key = `${h.paragraphIndex ?? 'x'}:${h.matchText.toLowerCase()}`;
        if (dismissedSet.has(h.id) || seen.has(key)) continue;
        seen.add(key);
        merged.push(h);
      }
      map.set(ch.id, merged);
    }
    return map;
  }, [deferredBook, liveMechanicsByChapter, harperByChapter, dismissedSet]);

  const mergedPolishByChapter = useMemo(() => {
    const map = new Map<string, PolishNote[]>();
    if (!deferredBook) return map;
    for (const ch of deferredBook.chapters) {
      const local = livePolishByChapter.get(ch.id) ?? [];
      const saved = deferredBook.polishNotes.filter(
        (n) => n.chapterId === ch.id && n.status === 'open' && !dismissedSet.has(n.id)
      );
      map.set(ch.id, [...saved, ...local]);
    }
    return map;
  }, [deferredBook, livePolishByChapter, dismissedSet]);

  const activeMechanicsAlerts = useMemo(
    () => (activeChapter ? mergedMechanicsByChapter.get(activeChapter.id) ?? [] : []),
    [activeChapter, mergedMechanicsByChapter]
  );

  const activePolishNotes = useMemo(
    () => (activeChapter ? mergedPolishByChapter.get(activeChapter.id) ?? [] : []),
    [activeChapter, mergedPolishByChapter]
  );

  // Run Harper WASM (real offline Rust grammar & spelling engine) on the active chapter first,
  // then lazily across remaining uncached chapters so sidebar badges & Word exports are always accurate.
  useEffect(() => {
    if (screen !== 'workspace' || !deferredBook || !activeChapter) {
      return;
    }
    let cancelled = false;
    const emptyDismissed = new Set<string>();
    const settingsSig = `${deferredBook.settings.dialect}|${deferredBook.settings.customDictionary.join(',')}|${deferredBook.entities.map((e) => e.name).join(',')}`;

    const orderedChapters = [
      activeChapter,
      ...deferredBook.chapters.filter((ch) => ch.id !== activeChapter.id)
    ];

    void (async () => {
      const pendingBatch = new Map<string, MechanicsAlert[]>();
      const flushBatch = () => {
        if (pendingBatch.size === 0) return;
        const snapshot = new Map(pendingBatch);
        pendingBatch.clear();
        setHarperByChapter((prev) => {
          let changed = false;
          const next = new Map(prev);
          for (const [id, alerts] of snapshot.entries()) {
            if (prev.get(id) !== alerts) {
              next.set(id, alerts);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      };

      const yieldToUI = (ms: number) =>
        new Promise<void>((resolve) => window.setTimeout(resolve, ms));

      for (let i = 0; i < orderedChapters.length; i++) {
        const ch = orderedChapters[i];
        if (cancelled) return;
        const cacheKey = `${hashChapterContent(ch)}|${settingsSig}`;
        const cached = harperCacheRef.current.get(ch.id);
        if (cached && cached.key === cacheKey) {
          pendingBatch.set(ch.id, cached.alerts);
          if (i === 0) flushBatch();
          continue;
        }
        // Yield briefly between background chapters so UI interactions stay smooth
        if (i > 0) {
          await yieldToUI(60);
          if (cancelled) return;
        }
        const results = await lintChapterWithHarper(deferredBook, ch, emptyDismissed);
        if (cancelled) return;
        harperCacheRef.current.set(ch.id, { key: cacheKey, alerts: results });
        pendingBatch.set(ch.id, results);
        // Flush active chapter immediately; batch background chapters in groups of 4
        if (i === 0 || pendingBatch.size >= 4) {
          flushBatch();
        }
      }
      if (!cancelled) flushBatch();
    })();

    return () => {
      cancelled = true;
    };
  }, [screen, deferredBook, activeChapter]);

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
      // If user uploaded their first manuscript during the onboarding tour, advance straight to the Write desk step
      if (showTour && tourStepIndex === 1) {
        setTourStepIndex(3);
      }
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
    if (leftSection.type !== 'chapter' && activeChapter) {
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
    if (mode === 'review' && reviewSubTab === 'letter') setMode('write');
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

  const persistSnapshotToDisk = (
    bookTitle: string,
    chapterNumber: number,
    chapterTitle: string,
    snapshotLabel: string,
    wordCount: number,
    paragraphs: string[]
  ) => {
    if (typeof window === 'undefined' || !window.alleDesktop) return;
    void window.alleDesktop.saveSnapshotFile({
      bookTitle,
      chapterNumber,
      chapterTitle,
      snapshotLabel,
      wordCount,
      content: paragraphs.join('\n\n')
    });
  };

  const handleOpenSnapshotsFolder = () => {
    if (typeof window === 'undefined' || !window.alleDesktop || !activeBook) return;
    void window.alleDesktop.openSnapshotsFolder(activeBook.title);
  };

  const handleUpdateParagraphs = (paragraphs: string[]) => {
    if (!activeChapter || !activeBook) return;
    const words = paragraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;

    const autoThreshold = activeBook.settings.autoSnapshotWords ?? 250;
    if (!lastSnapshotWordsRef.current.has(activeChapter.id)) {
      const latestSnapWords = activeChapter.snapshots?.[0]?.wordCount ?? activeChapter.wordCount;
      lastSnapshotWordsRef.current.set(activeChapter.id, latestSnapWords);
    }
    const baselineWords = lastSnapshotWordsRef.current.get(activeChapter.id) ?? activeChapter.wordCount;
    const shouldAutoSnapshot = autoThreshold > 0 && Math.abs(words - baselineWords) >= autoThreshold;

    let autoSnap: Chapter['snapshots'] extends Array<infer T> | undefined ? T | null : never = null;
    if (shouldAutoSnapshot) {
      lastSnapshotWordsRef.current.set(activeChapter.id, words);
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const label = `Auto · ${words.toLocaleString()}w`;
      autoSnap = {
        id: `snap-auto-${Date.now()}`,
        label,
        createdAt: timeStr,
        wordCount: words,
        paragraphs: [...paragraphs],
        isAuto: true
      };
      persistSnapshotToDisk(
        activeBook.title,
        activeChapter.number,
        activeChapter.title,
        label,
        words,
        paragraphs
      );
    }

    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((c) => {
        if (c.id !== activeChapter.id) return c;
        if (!autoSnap) return { ...c, paragraphs, wordCount: words };
        const existing = c.snapshots ?? [];
        const manualSnaps = existing.filter((s) => !s.isAuto);
        const autoSnaps = [autoSnap, ...existing.filter((s) => s.isAuto)].slice(0, 30);
        const combined = [...autoSnaps, ...manualSnaps].sort((a, b) =>
          b.id.localeCompare(a.id)
        );
        return { ...c, paragraphs, wordCount: words, snapshots: combined };
      })
    }));

    if (shouldAutoSnapshot) {
      showToast(
        window.alleDesktop
          ? `Auto-saved snapshot (${words.toLocaleString()} words) to Documents/Alle Snapshots`
          : `Auto-saved snapshot (${words.toLocaleString()} words)`
      );
    }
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
    if (!activeChapter || !activeBook) return;
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const count = (activeChapter.snapshots?.filter((s) => !s.isAuto).length ?? 0) + 1;
    const label = `Snapshot ${count}`;
    lastSnapshotWordsRef.current.set(activeChapter.id, activeChapter.wordCount);
    persistSnapshotToDisk(
      activeBook.title,
      activeChapter.number,
      activeChapter.title,
      label,
      activeChapter.wordCount,
      activeChapter.paragraphs
    );
    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) =>
        ch.id === activeChapter.id
          ? {
              ...ch,
              snapshots: [
                {
                  id: `snap-${Date.now()}`,
                  label,
                  createdAt: timeStr,
                  wordCount: ch.wordCount,
                  paragraphs: [...ch.paragraphs],
                  isAuto: false
                },
                ...(ch.snapshots ?? [])
              ]
            }
          : ch
      )
    }));
    showToast(
      window.alleDesktop
        ? `Saved ${label} for Chapter ${activeChapter.number} (backed up to Documents/Alle Snapshots)`
        : `Saved ${label} for Chapter ${activeChapter.number}`
    );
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

  const handleSaveConflictRewrite = (
    conflictId: string,
    target: 'current' | 'earlier',
    nextText: string,
    markResolved: boolean
  ) => {
    const conflict = activeBook?.conflicts.find((c) => c.id === conflictId);
    if (!conflict) return;

    const targetChapterId = target === 'current' ? conflict.chapterId : conflict.earlierChapterId;
    const oldExcerpt = target === 'current' ? conflict.currentExcerpt : conflict.earlierExcerpt;
    const oldPhrase = target === 'current' ? conflict.currentPhrase : conflict.earlierPhrase;

    updateActiveBook((book) => ({
      ...book,
      chapters: book.chapters.map((ch) => {
        if (ch.id !== targetChapterId) return ch;
        let updated = false;
        const nextParagraphs = ch.paragraphs.map((p) => {
          if (!updated && (p === oldExcerpt || (oldPhrase && p.includes(oldPhrase)))) {
            updated = true;
            return nextText;
          }
          return p;
        });
        const words = nextParagraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;
        return { ...ch, paragraphs: nextParagraphs, wordCount: words };
      }),
      conflicts: book.conflicts.map((c) => {
        if (c.id !== conflictId) return c;
        return {
          ...c,
          currentExcerpt: target === 'current' ? nextText : c.currentExcerpt,
          earlierExcerpt: target === 'earlier' ? nextText : c.earlierExcerpt,
          status: markResolved ? 'resolved' : c.status
        };
      })
    }));

    if (markResolved) {
      setResolvingConflictId(null);
      showToast(`Saved rewrite & resolved conflict`);
    } else {
      showToast(`Saved rewrite to Chapter ${target === 'current' ? conflict.chapterNumber : conflict.earlierChapterNumber}`);
    }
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
        chapters: book.chapters.map((ch) => {
          if (ch.id !== alert.chapterId) return ch;
          let replaced = false;
          const nextParagraphs = ch.paragraphs.map((p, idx) => {
            if (alert.paragraphIndex !== undefined) {
              return idx === alert.paragraphIndex
                ? p.replace(alert.matchText, alert.replacement!)
                : p;
            }
            if (!replaced && p.includes(alert.matchText)) {
              replaced = true;
              return p.replace(alert.matchText, alert.replacement!);
            }
            return p;
          });
          return { ...ch, paragraphs: nextParagraphs };
        })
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

  useEffect(() => {
    registerAICancelHandler(aiBusy ? handleCancelAI : null);
    return () => registerAICancelHandler(null);
  }, [aiBusy]);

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
    saveAs(blob, `Alle_Library_Backup_${new Date().toISOString().slice(0, 10)}.json`);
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
      const msg = `Scan complete — ${extracted.length} Story Bible entries, ${found.length} continuity checks${savingsNote}`;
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

  const handleRunEditorialReviewAI = async () => {
    const cfg = requireAIConfig();
    if (!cfg || !activeBook) return;
    if (cfg.provider === 'webchat') {
      showToast('Editorial Review requires an API provider like Google Gemini — add a free key in AI Setup');
      setShowAISetupModal(true);
      return;
    }
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    try {
      setAiBusy('review');
      const label = `Reviewing "${activeBook.title}"`;
      setAiBanner({ tone: 'busy', message: `${label}…` });
      const report = await runEditorialReviewAI(cfg, activeBook, {
        signal: controller.signal,
        onProgress: (ev) => setAiBanner({ tone: 'busy', message: formatAIProgress(label, ev) })
      });
      updateActiveBook((book) => ({
        ...book,
        editorialReview: report
      }));
      const findingCount = report.sections.reduce((sum, s) => sum + s.findings.length, 0);
      const msg = `Editorial letter ready — ${report.strengths.length} strengths, ${findingCount} developmental notes`;
      setAiBanner({ tone: 'success', message: msg });
      showToast(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? `Editorial review failed: ${err.message}` : 'Editorial review failed';
      setAiBanner({ tone: 'error', message: msg });
      showToast(msg);
    } finally {
      aiAbortRef.current = null;
      setAiBusy(null);
    }
  };

  const handleToggleReviewFindingAddressed = (findingId: string) => {
    updateActiveBook((book) => {
      if (!book.editorialReview) return book;
      return {
        ...book,
        editorialReview: {
          ...book.editorialReview,
          sections: book.editorialReview.sections.map((sec) => ({
            ...sec,
            findings: sec.findings.map((f, fIdx) => {
              const id = f.id || `finding-${sec.key}-${fIdx}`;
              return id === findingId ? { ...f, id, addressed: !f.addressed } : f;
            })
          }))
        }
      };
    });
  };

  const handleToggleReviewPriorityAddressed = (priorityIndex: number) => {
    updateActiveBook((book) => {
      if (!book.editorialReview) return book;
      const current = new Set(book.editorialReview.addressedPriorities ?? []);
      if (current.has(priorityIndex)) current.delete(priorityIndex);
      else current.add(priorityIndex);
      return {
        ...book,
        editorialReview: {
          ...book.editorialReview,
          addressedPriorities: Array.from(current).sort((a, b) => a - b)
        }
      };
    });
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

  const tourActionsRef = useRef({
    goBookshelf: () => {},
    openAISetup: () => {},
    closeAISetup: () => {},
    ensureWorkspaceChapter: () => {},
    toggleReference: () => {},
    openStoryBible: (_cat: 'characters' | 'locations' | 'items-lore') => {},
    openSettings: () => {},
    openReviewLetter: () => {},
    openReviewContinuity: () => {},
    openGrammar: () => {},
    toggleTheme: () => {},
    returnToWrite: () => {}
  });

  tourActionsRef.current = {
    goBookshelf: () => {
      stopSpeech();
      setShowAISetupModal(false);
      setResolvingConflictId(null);
      setScreen('bookshelf');
    },
    openAISetup: () => {
      setShowAISetupModal(true);
    },
    closeAISetup: () => {
      setShowAISetupModal(false);
    },
    ensureWorkspaceChapter: () => {
      setIsFocusMode(false);
      setShowSceneCast(false);
      setResolvingConflictId(null);
      if (books.length === 0) {
        handleCreateBook();
        return;
      }
      const targetBook = activeBook ?? books[0];
      if (targetBook) {
        setActiveBookId(targetBook.id);
        const targetCh =
          targetBook.chapters.find((c) => c.id === activeChapterId) ?? targetBook.chapters[0];
        if (targetCh) {
          setActiveChapterId(targetCh.id);
          setLeftSection({ type: 'chapter', chapterId: targetCh.id });
        }
        setMode('write');
        setScreen('workspace');
      }
    },
    toggleReference: () => {
      setShowSceneCast(true);
    },
    openStoryBible: (cat) => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      setLeftSection({ type: 'story-bible', category: cat });
      setSelectedEntityId(null);
    },
    openSettings: () => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      setLeftSection({ type: 'settings' });
    },
    openReviewLetter: () => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      if (activeChapter) {
        setLeftSection({ type: 'chapter', chapterId: activeChapter.id });
      }
      setMode('review');
      setReviewSubTab('letter');
    },
    openReviewContinuity: () => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      if (activeChapter) {
        setLeftSection({ type: 'chapter', chapterId: activeChapter.id });
      }
      setMode('review');
      setReviewSubTab('continuity');
    },
    openGrammar: () => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      if (activeChapter) {
        setLeftSection({ type: 'chapter', chapterId: activeChapter.id });
      }
      setMode('grammar');
    },
    toggleTheme: () => {
      setIsDark((d) => !d);
    },
    returnToWrite: () => {
      setIsFocusMode(false);
      setResolvingConflictId(null);
      if (activeChapter) {
        setLeftSection({ type: 'chapter', chapterId: activeChapter.id });
      }
      setMode('write');
    }
  };

  const walkthroughSteps = useMemo<WalkthroughStep[]>(
    () => [
      // --- LIBRARY: AI KEYS & FIRST MANUSCRIPT (Beret: normal, friendly) ---
      {
        id: 'bookshelf-ai',
        character: 'beret',
        selector: '[data-tour="bookshelf-ai-setup"]',
        revealSelector: '[data-tour-feature="ai-setup-modal"]',
        message:
          'Hey, welcome to Alle! First up, click AI Setup to connect your AI key (or pick free copy-paste chat).',
        exploreMessage:
          'Pick Google Gemini (free key), another provider, or Free Web Chat—paste your key, hit Test & Save, or click Next to skip for now.',
        mood: 'wave',
        placement: 'bottom',
        explorePlacement: 'bottom-right',
        onEnter: () => tourActionsRef.current.goBookshelf(),
        onManualNext: () => tourActionsRef.current.openAISetup()
      },
      {
        id: 'bookshelf-import',
        character: 'beret',
        selector: '[data-tour="bookshelf-import"]',
        message:
          'Now let’s bring in your first manuscript. Click Import File to upload a .docx, .pdf, .md, .txt, .rtf, or .html draft—or click Next to start blank.',
        mood: 'point',
        placement: 'bottom',
        waitForExternalAdvance: true,
        onEnter: () => tourActionsRef.current.goBookshelf()
      },
      {
        id: 'bookshelf-open',
        character: 'beret',
        selector: '[data-tour="bookshelf-first-book"]',
        fallbackSelector: '[data-tour="bookshelf-new-book"]',
        message:
          'Let’s head into your writing desk. Click your book (or New Book) to open it.',
        mood: 'point',
        placement: 'right',
        onEnter: () => tourActionsRef.current.goBookshelf(),
        onManualNext: () => tourActionsRef.current.ensureWorkspaceChapter()
      },

      // --- WRITING PAGE (Cheerleader: way too excited & girly!) ---
      {
        id: 'write-reference',
        character: 'cheerleader',
        selector: '[data-tour="write-reference"]',
        revealSelector: '[data-tour-feature="write-reference-panel"]',
        message:
          'OMG HIII!! Welcome to your writing desk!! Click Reference right now—you’re literally going to LOVE this!!',
        exploreMessage:
          'AAAH SO CUTE RIGHT?! You can peek at all your Characters, Locations, and Lore right next to your draft without even leaving!! Hit Next when you’re ready, bestie!!',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'left',
        onEnter: () => tourActionsRef.current.ensureWorkspaceChapter(),
        onManualNext: () => tourActionsRef.current.toggleReference()
      },
      {
        id: 'write-find',
        character: 'cheerleader',
        selector: '[data-tour="write-find"]',
        revealSelector: '[data-tour-feature="write-find-bar"]',
        message:
          'WAIT!! Click Find & Replace—it’s such a lifesaver!!',
        exploreMessage:
          'YAY!! You can search this chapter OR swap a character’s name across your ENTIRE book in like two seconds!! Go you!!',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'bottom',
        onEnter: () => tourActionsRef.current.returnToWrite()
      },
      {
        id: 'write-snapshots',
        character: 'cheerleader',
        selector: '[data-tour="write-snapshots"]',
        revealSelector: '[data-tour-feature="write-snapshots-panel"]',
        message:
          'Ooh ooh!! Click Snapshots!! Never lose a cute paragraph ever again!!',
        exploreMessage:
          'SO smart, right?! Save a quick checkpoint before any big rewrite and jump back anytime you want!!',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'bottom',
        onEnter: () => tourActionsRef.current.returnToWrite()
      },
      {
        id: 'write-read-aloud',
        character: 'cheerleader',
        selector: '[data-tour="write-read-aloud"]',
        message:
          'AND OMG!! Click Read Aloud whenever you want Alle to read your chapter out loud—hearing your story is SO fun!!',
        mood: 'point',
        placement: 'bottom',
        interceptClick: true,
        onEnter: () => tourActionsRef.current.returnToWrite()
      },

      // --- STORY BIBLE & CHAPTERS & SETTINGS (French Chef!) ---
      {
        id: 'sidebar-characters',
        character: 'chef',
        selector: '[data-tour="sidebar-bible-characters"]',
        revealSelector: '[data-tour-feature="story-bible-panel"]',
        message:
          'Bonjour, mon ami! Welcome to your Story Bible—ze finest ingredients of your book. Click Characters, s’il vous plaît!',
        exploreMessage:
          'Magnifique! Here you inspect your cast—filter by chapter, edit traits or aliases, and click chapter badges to jump straight to a scene.',
        mood: 'point',
        placement: 'right',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openStoryBible('characters')
      },
      {
        id: 'sidebar-locations',
        character: 'chef',
        selector: '[data-tour="sidebar-bible-locations"]',
        revealSelector: '[data-tour-feature="story-bible-panel"]',
        message:
          'Très bien! Next, click Locations to visit ze places where your story simmers.',
        exploreMessage:
          'Voilà! Keep every setting, landmark, and sensory detail seasoned consistently across your book.',
        mood: 'point',
        placement: 'right',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openStoryBible('locations')
      },
      {
        id: 'sidebar-items-lore',
        character: 'chef',
        selector: '[data-tour="sidebar-bible-items-lore"]',
        revealSelector: '[data-tour-feature="story-bible-panel"]',
        message:
          'Ooh là là! Click Items & Lore for ze special objects and secret rules of your world.',
        exploreMessage:
          'C’est parfait! Track every heirloom, rule, and worldbuilding note so nothing gets lost in ze kitchen.',
        mood: 'point',
        placement: 'right',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openStoryBible('items-lore')
      },
      {
        id: 'sidebar-chapters',
        character: 'chef',
        selector: '[data-tour="sidebar-first-chapter"]',
        revealSelector: '[data-tour="sidebar-chapters"]',
        message:
          'Allons-y! Click your chapter at ze top of ze sidebar to return to your manuscript.',
        exploreMessage:
          'Et voilà! All your chapters live right here—click + above to add a fresh one, or hover any chapter to reorder it.',
        mood: 'point',
        placement: 'right',
        explorePlacement: 'right',
        onManualNext: () => tourActionsRef.current.returnToWrite()
      },
      {
        id: 'sidebar-settings',
        character: 'chef',
        selector: '[data-tour="sidebar-settings"]',
        revealSelector: '[data-tour-feature="settings-panel"]',
        message:
          'Un dernier ingrédient! Click Book Settings at ze bottom-left to customize your recipe.',
        exploreMessage:
          'Très chic! Switch Fiction or Nonfiction, set your genre, add world rules for ze AI, or adjust your daily word goal.',
        mood: 'point',
        placement: 'right',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openSettings()
      },

      // --- TOP-RIGHT ICONS (Beret: normal, helpful) ---
      {
        id: 'header-scan-book',
        character: 'beret',
        selector: '[data-tour="header-scan-book"]',
        message:
          'Back up top—Scan Book runs a full-manuscript AI sweep to fill in your Story Bible and flag continuity slip-ups. Click it to continue.',
        mood: 'point',
        placement: 'bottom',
        interceptClick: true,
        onEnter: () => tourActionsRef.current.returnToWrite()
      },
      {
        id: 'header-export',
        character: 'beret',
        selector: '[data-tour="header-export"]',
        message:
          'Click Export whenever you’re ready to download a clean .docx, a .docx with Word margin comments, or your Story Bible.',
        mood: 'point',
        placement: 'bottom',
        interceptClick: true
      },
      {
        id: 'header-theme',
        character: 'beret',
        selector: '[data-tour="header-theme"]',
        message:
          'Click the moon/sun icon to switch between Daylight Parchment and Late-Night Study.',
        mood: 'wave',
        placement: 'bottom',
        onManualNext: () => tourActionsRef.current.toggleTheme()
      },
      {
        id: 'header-focus',
        character: 'beret',
        selector: '[data-tour="header-focus"]',
        message:
          'Click Focus Mode anytime you want to hide the sidebars and just write.',
        mood: 'point',
        placement: 'bottom',
        interceptClick: true
      },

      // --- REVIEW (French Chef!) & GRAMMAR CHECK (Cheerleader finale!) ---
      {
        id: 'tab-review',
        character: 'chef',
        selector: '[data-tour="tab-review"]',
        revealSelector: '[data-tour-feature="editorial-letter-panel"]',
        message:
          'Bonjour encore! Time for ze taste test—click Review to open your Editorial Letter!',
        exploreMessage:
          'Magnifique! Run a developmental edit here for strengths, revision priorities, and chapter notes you can check off one by one.',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openReviewLetter()
      },
      {
        id: 'review-continuity',
        character: 'chef',
        selector: '[data-tour="review-continuity"]',
        revealSelector: '[data-tour-feature="continuity-panel"]',
        message:
          'Ah, attention! Click Continuity to catch any contradictions hiding between chapters.',
        exploreMessage:
          'Voilà! Click any highlighted line or margin card here to compare chapters side by side and resolve contradictions cleanly.',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'bottom-right',
        onEnter: () => tourActionsRef.current.openReviewLetter(),
        onManualNext: () => tourActionsRef.current.openReviewContinuity()
      },
      {
        id: 'tab-grammar',
        character: 'cheerleader',
        selector: '[data-tour="tab-grammar"]',
        revealSelector: '[data-tour-feature="grammar-panel"]',
        message:
          'YAYY I’M BACK!! Click Grammar Check for instant offline spelling checks AND sparkly AI line editing!!',
        exploreMessage:
          'EEEK LOOK HOW CLEAN THIS IS!! Instant offline grammar notes pop right up in your draft and in the margin—just click any note to fix it!!',
        mood: 'point',
        placement: 'bottom',
        explorePlacement: 'bottom-right',
        onManualNext: () => tourActionsRef.current.openGrammar()
      },
      {
        id: 'grammar-filter-style',
        character: 'cheerleader',
        selector: '[data-tour="grammar-filter-style"]',
        revealSelector: '[data-tour-feature="grammar-margin-panel"]',
        message:
          'Click Style over in the margin to filter just your line-editing notes!!',
        exploreMessage:
          'GO BESTIE!! You can flip between All, Grammar, and Style right here anytime you’re polishing a chapter!!',
        mood: 'point',
        placement: 'left',
        explorePlacement: 'left',
        onEnter: () => tourActionsRef.current.openGrammar()
      },
      {
        id: 'grammar-polish-ai',
        character: 'cheerleader',
        selector: '[data-tour="grammar-polish-ai"]',
        message:
          'OMG LAST STOP!! Polish with AI gives you extra rhythm and clarity suggestions!! Click it to finish—YOU’RE GOING TO CRUSH THIS BOOK!!',
        mood: 'wave',
        placement: 'left',
        interceptClick: true
      }
    ],
    []
  );

  const handleStartTour = () => {
    setTourStepIndex(0);
    setShowTour(true);
  };

  const handleFinishTour = () => {
    saveTourDone(true);
    setShowTour(false);
    tourActionsRef.current.returnToWrite();
    showToast('Tour complete — click the compass anytime to replay');
  };

  const handleDismissTour = () => {
    saveTourDone(true);
    setShowTour(false);
  };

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
          onStartTour={handleStartTour}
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
            onReplayTour={handleStartTour}
            onClose={() => {
              setShowAISetupModal(false);
              if (showTour && tourStepIndex === 0) {
                setTourStepIndex(1);
              }
            }}
          />
        ) : null}

        {toast ? (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-md">
            {toast}
          </div>
        ) : null}

        <InteractiveWalkthrough
          steps={walkthroughSteps}
          isOpen={showTour}
          stepIndex={tourStepIndex}
          onStepIndexChange={setTourStepIndex}
          onComplete={handleFinishTour}
          onDismiss={handleDismissTour}
        />
      </>
    );
  }

  const getChapterBadgeCount = (chId: string): number => {
    if (mode === 'review' && reviewSubTab === 'continuity') {
      return activeBook.conflicts.filter(
        (c) => c.chapterId === chId && (c.status === 'open' || c.status === 'flagged')
      ).length;
    }
    if (mode === 'grammar') {
      return (
        (mergedMechanicsByChapter.get(chId) ?? []).length +
        (mergedPolishByChapter.get(chId) ?? []).length
      );
    }
    return 0;
  };

  const totalOpenConflicts = activeBook.conflicts.filter(
    (c) => c.status === 'open' || c.status === 'flagged'
  ).length;
  const showChapterBadges = mode === 'grammar' || (mode === 'review' && reviewSubTab === 'continuity');

  const resolvingConflict = activeBook.conflicts.find((c) => c.id === resolvingConflictId) ?? null;
  const resolvingEntity = resolvingConflict
    ? activeBook.entities.find((e) => e.id === resolvingConflict.entityId)
    : undefined;

  const isFullWidthView = resolvingConflict !== null;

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
              { id: 'review', label: 'Review', dot: 'bg-[var(--amber-accent)]' },
              { id: 'grammar', label: 'Grammar Check', dot: 'bg-[var(--slate-accent)]' }
            ] as const
          ).map((item) => {
            const isActive = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={`tab-${item.id}`}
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
            data-tour="header-scan-book"
            disabled={aiBusy !== null}
            onClick={() => void handleFullManuscriptScanAI()}
            title="Scan manuscript for Story Bible and Continuity checks"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--amber-ink)] bg-[var(--amber-tint)]/80 hover:bg-[var(--amber-tint)] border border-[var(--amber-border)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${aiBusy === 'full' ? 'animate-spin' : ''}`} />
            <span className="hidden lg:inline">
              {aiBusy === 'full' ? 'Scanning…' : 'Scan Book'}
            </span>
          </button>

          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              data-tour="header-export"
              onClick={() => setShowExportModal(true)}
              title="Import / Export .docx"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Export</span>
            </button>

            <button
              type="button"
              data-tour="header-theme"
              onClick={() => setIsDark((d) => !d)}
              title={isDark ? 'Daylight Parchment' : 'Late-Night Study'}
              className="p-1.5 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              data-tour="header-focus"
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

            <button
              type="button"
              onClick={handleStartTour}
              title="Guided Tour"
              className="p-1.5 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
            </button>
          </div>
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
              <div data-tour="sidebar-chapters">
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
                          data-tour={idx === 0 ? 'sidebar-first-chapter' : undefined}
                          onClick={() => {
                            setActiveChapterId(ch.id);
                            setLeftSection({ type: 'chapter', chapterId: ch.id });
                            if (mode === 'review' && reviewSubTab === 'letter') setMode('write');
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

                        {showChapterBadges ? (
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
                  {activeBook.settings.bookType === 'nonfiction' ? 'Reference Bible' : 'Story Bible'}
                </span>
                <div className="space-y-0.5">
                  {(
                    activeBook.settings.bookType === 'nonfiction'
                      ? ([
                          { id: 'characters', label: 'People' },
                          { id: 'locations', label: 'Places & Orgs' },
                          { id: 'items-lore', label: 'Concepts & Terms' }
                        ] as const)
                      : ([
                          { id: 'characters', label: 'Characters' },
                          { id: 'locations', label: 'Locations' },
                          { id: 'items-lore', label: 'Items & Lore' }
                        ] as const)
                  ).map((item) => {
                    const isSelected =
                      leftSection.type === 'story-bible' && leftSection.category === item.id;
                    const count = activeBook.entities.filter((e) => e.category === item.id).length;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-tour={`sidebar-bible-${item.id}`}
                        onClick={() => {
                          setResolvingConflictId(null);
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
                data-tour="sidebar-settings"
                onClick={() => {
                  setResolvingConflictId(null);
                  setLeftSection({ type: 'settings' });
                }}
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
            onSaveRewrite={handleSaveConflictRewrite}
            onOpenFullProfile={(ent) => {
              setResolvingConflictId(null);
              setSelectedEntityId(ent.id);
              setLeftSection({ type: 'story-bible', category: ent.category });
            }}
          />
        ) : leftSection.type === 'story-bible' ? (
          <StoryBibleView
            bookType={activeBook.settings.bookType}
            category={leftSection.category}
            entities={activeBook.entities}
            activeChapter={activeChapter}
            selectedEntityId={selectedEntityId}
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
            onOpenSnapshotsFolder={handleOpenSnapshotsFolder}
          />
        ) : mode === 'review' ? (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="h-10 px-6 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center gap-6 text-xs shrink-0">
              <button
                type="button"
                data-tour="review-letter"
                onClick={() => setReviewSubTab('letter')}
                className={`h-full -mb-px border-b-2 transition-colors cursor-pointer ${
                  reviewSubTab === 'letter'
                    ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] font-medium'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                Editorial Letter
              </button>
              <button
                type="button"
                data-tour="review-continuity"
                onClick={() => setReviewSubTab('continuity')}
                className={`h-full -mb-px border-b-2 transition-colors cursor-pointer ${
                  reviewSubTab === 'continuity'
                    ? 'border-[var(--ink-primary)] text-[var(--ink-primary)] font-medium'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {totalOpenConflicts > 0 ? `Continuity (${totalOpenConflicts})` : 'Continuity'}
              </button>
            </div>

            {reviewSubTab === 'letter' ? (
              <EditorialReviewView
                book={activeBook}
                isRunning={aiBusy === 'review'}
                onRunReview={() => void handleRunEditorialReviewAI()}
                onJumpToChapterNumber={handleJumpToChapterNumber}
                onToggleFindingAddressed={handleToggleReviewFindingAddressed}
                onTogglePriorityAddressed={handleToggleReviewPriorityAddressed}
              />
            ) : (
              <AnnotatedLensView
                lens="continuity"
                chapter={activeChapter}
                conflicts={activeBook.conflicts}
                mechanicsAlerts={activeMechanicsAlerts}
                polishNotes={activePolishNotes}
                isFocusMode={isFocusMode}
                isAuditingPolish={aiBusy === 'polish'}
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
          </div>
        ) : mode === 'write' ? (
          <WriteView
            bookTitle={activeBook.title}
            chapter={activeChapter}
            entities={activeBook.entities}
            flaggedConflicts={activeBook.conflicts.filter(
              (c) => c.chapterId === activeChapter.id && c.status === 'flagged'
            )}
            unlistedNames={unlistedNames}
            dailyWordGoal={activeBook.settings.dailyWordGoal}
            autoSnapshotWords={activeBook.settings.autoSnapshotWords ?? 250}
            isFocusMode={isFocusMode}
            showSceneCast={showSceneCast}
            showReadAloud={showReadAloud}
            onToggleFocusMode={() => setIsFocusMode((f) => !f)}
            onToggleSceneCast={() => setShowSceneCast((s) => !s)}
            onToggleReadAloud={() => (showReadAloud ? stopSpeech() : startSpeech())}
            onUpdateParagraphs={handleUpdateParagraphs}
            onReplaceInWholeBook={handleReplaceInWholeBook}
            onUpdateChapterMeta={handleUpdateChapterMeta}
            onSaveSnapshot={handleSaveSnapshot}
            onRestoreSnapshot={handleRestoreSnapshot}
            onDeleteSnapshot={handleDeleteSnapshot}
            onOpenSnapshotsFolder={handleOpenSnapshotsFolder}
            onResolveFlaggedConflict={(id) => {
              updateActiveBook((book) => ({
                ...book,
                conflicts: book.conflicts.map((c) =>
                  c.id === id ? { ...c, status: 'resolved' } : c
                )
              }));
              showToast('Marked flagged rewrite as fixed');
            }}
            onOpenFlaggedConflict={(id) => setResolvingConflictId(id)}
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
            isAuditingPolish={aiBusy === 'polish'}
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
          hasEditorialReview={Boolean(activeBook.editorialReview)}
          onClose={() => setShowExportModal(false)}
          onExportCleanDocx={async () => {
            await exportCleanDocx(activeBook);
            showToast(`Downloaded "${activeBook.title}.docx"`);
          }}
          onExportAnnotatedDocx={async () => {
            const count = await exportAnnotatedDocx(
              activeBook,
              mergedMechanicsByChapter,
              mergedPolishByChapter
            );
            showToast(`Downloaded annotated .docx with ${count} Word margin comments`);
          }}
          onExportEpub={async () => {
            await exportEpub(activeBook);
            showToast(`Downloaded "${activeBook.title}.epub"`);
          }}
          onExportEditorialLetter={() => {
            if (activeBook.editorialReview) {
              exportEditorialLetterMarkdown(activeBook, activeBook.editorialReview);
              showToast(`Downloaded Editorial Letter (.md)`);
            }
          }}
          onExportStyleSheet={() => {
            exportStoryBibleMarkdown(activeBook);
            showToast(`Downloaded Story Bible Style Sheet (.md)`);
          }}
          onExportLibraryBackup={handleExportBackup}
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
          onReplayTour={handleStartTour}
          onClose={() => setShowAISetupModal(false)}
        />
      ) : null}

      {toast ? (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[var(--ink-primary)] text-[var(--bg-canvas)] text-xs font-medium shadow-md">
          {toast}
        </div>
      ) : null}

      <InteractiveWalkthrough
        steps={walkthroughSteps}
        isOpen={showTour}
        stepIndex={tourStepIndex}
        onStepIndexChange={setTourStepIndex}
        onComplete={handleFinishTour}
        onDismiss={handleDismissTour}
      />
    </div>
  );
}
