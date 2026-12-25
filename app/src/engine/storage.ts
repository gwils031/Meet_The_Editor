import { INITIAL_BOOKS } from '../data/mockBooks';
import type { AIConfig, BookProject } from '../types';

const BOOKS_KEY = 'folio.books.v2';
const LEGACY_BOOKS_KEY = 'folio.books.v1';
const THEME_KEY = 'folio.theme.v1';
const DISMISSED_KEY = 'folio.dismissed.v2';
const AI_CONFIG_KEY = 'folio.aiConfig.v1';
const LEGACY_GEMINI_KEY = 'folio.geminiKey.v1';
const TOUR_KEY = 'folio.tourDone.v1';

export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'gemini',
  apiKey: (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() || '',
  fastModel: 'gemini-3.5-flash-lite',
  reasoningModel: 'gemini-helium',
  baseUrl: 'http://localhost:11434/v1'
};

const IDB_NAME = 'folio_library_db';
const IDB_STORE = 'kv';

function openIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export async function loadBooksAsync(): Promise<BookProject[] | null> {
  const db = await openIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(BOOKS_KEY);
    req.onsuccess = () => {
      const val = req.result as BookProject[] | undefined;
      resolve(Array.isArray(val) && val.length > 0 ? val : null);
    };
    req.onerror = () => resolve(null);
  });
}

export async function saveBooksAsync(books: BookProject[]): Promise<void> {
  const db = await openIDB();
  if (db) {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(books, BOOKS_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
  // Keep synchronous localStorage mirror only for small libraries (<40k total words)
  // so huge novels never block the main UI thread with multi-MB JSON.stringify.
  const totalWords = books.reduce((sum, b) => sum + (b.wordCount || 0), 0);
  if (!db || totalWords <= 40_000) {
    saveBooks(books);
  }
}

export function loadBooks(): BookProject[] {
  try {
    // Clean up legacy demo data from v1 so library starts completely clean
    window.localStorage.removeItem(LEGACY_BOOKS_KEY);
    const raw = window.localStorage.getItem(BOOKS_KEY);
    if (!raw) return INITIAL_BOOKS;
    const parsed = JSON.parse(raw) as BookProject[];
    if (!Array.isArray(parsed)) return INITIAL_BOOKS;
    return parsed;
  } catch {
    return INITIAL_BOOKS;
  }
}

export function saveBooks(books: BookProject[]): void {
  try {
    window.localStorage.setItem(BOOKS_KEY, JSON.stringify(books));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadTheme(): boolean {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark';
  } catch {
    return false;
  }
}

export function saveTheme(isDark: boolean): void {
  try {
    window.localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
  } catch {
    // Ignore
  }
}

export function loadDismissedKeys(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDismissedKeys(keys: string[]): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(keys));
  } catch {
    // Ignore
  }
}

export function loadAIConfig(): AIConfig {
  try {
    const raw = window.localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AIConfig>;
      return {
        ...DEFAULT_AI_CONFIG,
        ...parsed,
        apiKey: parsed.apiKey?.trim() ? parsed.apiKey : DEFAULT_AI_CONFIG.apiKey
      };
    }
    const legacyKey = window.localStorage.getItem(LEGACY_GEMINI_KEY);
    if (legacyKey) {
      return { ...DEFAULT_AI_CONFIG, apiKey: legacyKey };
    }
    return DEFAULT_AI_CONFIG;
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

export function saveAIConfig(config: AIConfig): void {
  try {
    window.localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}

export function loadTourDone(): boolean {
  try {
    return window.localStorage.getItem(TOUR_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveTourDone(done: boolean): void {
  try {
    if (done) {
      window.localStorage.setItem(TOUR_KEY, 'true');
    } else {
      window.localStorage.removeItem(TOUR_KEY);
    }
  } catch {
    // Ignore
  }
}
