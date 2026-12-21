import { FolderOpen, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { isAIConfigured, PROVIDER_PRESETS } from '../engine/aiClient';
import type { AIConfig, BookSettings } from '../types';

interface SettingsViewProps {
  bookTitle: string;
  settings: BookSettings;
  aiConfig: AIConfig;
  cachedChapterCount: number;
  totalChapterCount: number;
  isDark: boolean;
  onToggleTheme: () => void;
  onUpdateSettings: (next: BookSettings) => void;
  onOpenAISetup: () => void;
  onClearAICache: () => void;
  onOpenSnapshotsFolder?: () => void;
}

export function SettingsView({
  bookTitle,
  settings,
  aiConfig,
  cachedChapterCount,
  totalChapterCount,
  isDark,
  onToggleTheme,
  onUpdateSettings,
  onOpenAISetup,
  onClearAICache,
  onOpenSnapshotsFolder
}: SettingsViewProps) {
  const [newWord, setNewWord] = useState('');
  const [newWatchWord, setNewWatchWord] = useState('');
  const aiReady = isAIConfigured(aiConfig);
  const providerLabel = PROVIDER_PRESETS[aiConfig.provider].label;

  const addDictWord = () => {
    const trimmed = newWord.trim();
    if (!trimmed || settings.customDictionary.includes(trimmed)) return;
    onUpdateSettings({
      ...settings,
      customDictionary: [...settings.customDictionary, trimmed]
    });
    setNewWord('');
  };

  const addWatchWord = () => {
    const trimmed = newWatchWord.trim().toLowerCase();
    if (!trimmed || settings.watchWords.includes(trimmed)) return;
    onUpdateSettings({
      ...settings,
      watchWords: [...settings.watchWords, trimmed]
    });
    setNewWatchWord('');
  };

  return (
    <div
      data-tour-feature="settings-panel"
      className="flex-1 overflow-y-auto px-6 md:px-10 py-8"
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] font-semibold text-[var(--amber-ink)] mb-1">
            Standing Style Rules
          </p>
          <h2 className="font-serif-book text-3xl font-medium">
            Book Settings · {bookTitle}
          </h2>
          <p className="text-xs text-[var(--ink-secondary)] mt-1">
            These preferences guide both the instant local mechanics checker and editorial lenses so your voice stays intact.
          </p>
        </div>

        {/* Core Rules Card */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-card)] space-y-5">
          <h3 className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
            Narrative Conventions
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                Manuscript Type
              </span>
              <select
                value={settings.bookType ?? 'fiction'}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    bookType: e.target.value as 'fiction' | 'nonfiction'
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)]"
              >
                <option value="fiction">Fiction (Novel / Story)</option>
                <option value="nonfiction">Nonfiction (Memoir / Essays / Guide)</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                Point of View
              </span>
              <select
                value={settings.pov}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, pov: e.target.value as BookSettings['pov'] })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)]"
              >
                <option value="Third-Person Limited">Third-Person Limited</option>
                <option value="First-Person">First-Person</option>
                <option value="Third-Person Omniscient">Third-Person Omniscient</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                Narrative Tense
              </span>
              <select
                value={settings.tense}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, tense: e.target.value as BookSettings['tense'] })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)]"
              >
                <option value="Past Tense">Past Tense</option>
                <option value="Present Tense">Present Tense</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1.5">
                Spelling Standard
              </span>
              <select
                value={settings.dialect}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    dialect: e.target.value as BookSettings['dialect']
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)]"
              >
                <option value="US English">US English</option>
                <option value="UK English">UK English</option>
              </select>
            </label>
          </div>

          <label className="block pt-2">
            <span className="text-xs font-medium text-[var(--ink-secondary)] block mb-1">
              Editorial Context & World Rules (Optional)
            </span>
            <p className="text-[11px] text-[var(--ink-muted)] mb-2">
              Tell Alle’s AI about intentional quirks, genre conventions, or factual constraints so Continuity and Polish respect your intent.
            </p>
            <textarea
              rows={2}
              value={settings.worldNotes ?? ''}
              onChange={(e) => onUpdateSettings({ ...settings, worldNotes: e.target.value })}
              placeholder="e.g., Surreal mystery with intentional timeline shifts — only flag accidental slips. Or: Narrative nonfiction memoir set in 1990s Boston — check dates and factual consistency."
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)] resize-none"
            />
          </label>

          <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Automatic Snapshots &amp; Local Backup Folder</p>
              <p className="text-xs text-[var(--ink-secondary)]">
                Automatically saves a chapter snapshot after you write this many words—and writes a copy to Documents/Alle Snapshots on desktop.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={settings.autoSnapshotWords ?? 250}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    autoSnapshotWords: Number(e.target.value)
                  })
                }
                className="px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs text-[var(--ink-primary)]"
              >
                <option value={100}>Every 100 words</option>
                <option value={250}>Every 250 words (Recommended)</option>
                <option value={500}>Every 500 words</option>
                <option value={1000}>Every 1,000 words</option>
                <option value={0}>Manual only</option>
              </select>
              {typeof window !== 'undefined' && window.alleDesktop && onOpenSnapshotsFolder ? (
                <button
                  type="button"
                  onClick={onOpenSnapshotsFolder}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:bg-[var(--hover)] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Folder</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Reading & Writing Atmosphere</p>
              <p className="text-xs text-[var(--ink-secondary)]">
                Switch between Warm Parchment (daylight) and Late-Night Study (dark mode).
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-4 py-2 rounded-lg text-xs font-semibold border border-[var(--amber-border)] bg-[var(--amber-tint)] text-[var(--amber-ink)] cursor-pointer"
            >
              {isDark ? 'Using Late-Night Study · Switch to Light' : 'Using Warm Parchment · Switch to Dark'}
            </button>
          </div>
        </div>

        {/* Custom Dictionary */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-card)] space-y-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
              Custom Dictionary (Auto-Synced with Story Bible)
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Character names, invented places, and compound spellings here will never be flagged as typos.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {settings.customDictionary.map((word) => (
              <span
                key={word}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--slate-tint)] text-[var(--slate-ink)] border border-[var(--slate-border)]"
              >
                <span>{word}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      customDictionary: settings.customDictionary.filter((w) => w !== word)
                    })
                  }
                  className="hover:opacity-70 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addDictWord();
              }}
              placeholder="Add character or place name..."
              className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs"
            />
            <button
              type="button"
              onClick={addDictWord}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Watch-List Crutch Words */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-card)] space-y-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
              Personal Crutch / Watch-List Words (Polish Lens)
            </h3>
            <p className="text-xs text-[var(--ink-muted)] mt-1">
              Only highlighted when you switch on the Polish lens—never while you’re writing.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {settings.watchWords.map((word) => (
              <span
                key={word}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--ochre-tint)] text-[var(--ochre-ink)] border border-[var(--ochre-border)]"
              >
                <span>{word}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      watchWords: settings.watchWords.filter((w) => w !== word)
                    })
                  }
                  className="hover:opacity-70 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newWatchWord}
              onChange={(e) => setNewWatchWord(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addWatchWord();
              }}
              placeholder="Add a word to watch for..."
              className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-xs"
            />
            <button
              type="button"
              onClick={addWatchWord}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Multi-Provider BYOK AI Assistant */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-6 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--ink-secondary)]">
                AI Integration & Library Backup
              </h3>
              <span className="font-mono-meta text-[11px] text-[var(--ink-muted)]">
                · {aiReady ? `${providerLabel} connected` : 'Local only'}
              </span>
            </div>
            <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
              Connect your own Gemini, OpenAI, Claude, Free Web Chat, or local Ollama model — or back up your entire library.
            </p>
            <p className="text-[11px] text-[var(--ink-secondary)] mt-2">
              Smart summary cache:{' '}
              <span className="font-mono-meta font-medium text-[var(--ink-primary)]">
                {cachedChapterCount} / {totalChapterCount}
              </span>{' '}
              chapters cached (unchanged chapters send short digests instead of full text).
              {cachedChapterCount > 0 ? (
                <button
                  type="button"
                  onClick={onClearAICache}
                  className="ml-2 text-[var(--amber-ink)] hover:underline cursor-pointer"
                >
                  Clear cache
                </button>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAISetup}
            className="px-4 py-2 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 cursor-pointer shrink-0 self-start sm:self-center"
          >
            Configure AI & Backup
          </button>
        </div>
      </div>
    </div>
  );
}
