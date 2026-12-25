import { Compass, FileUp, KeyRound, Moon, MoreHorizontal, Plus, Sun, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { SUPPORTED_IMPORT_ACCEPT } from '../engine/manuscriptImport';
import type { BookProject } from '../types';

interface BookshelfViewProps {
  books: BookProject[];
  isDark: boolean;
  isAIConnected: boolean;
  isImporting: boolean;
  onToggleTheme: () => void;
  onOpenAISetup: () => void;
  onStartTour: () => void;
  onOpenBook: (bookId: string) => void;
  onCreateBook: () => void;
  onImportFile: (file: File) => void;
  onUpdateBookMeta: (
    bookId: string,
    patch: Partial<Pick<BookProject, 'title' | 'subtitle' | 'draftLabel' | 'coverTone'>>
  ) => void;
  onDeleteBook: (bookId: string) => void;
}

const CLOTH_COVERS: Record<
  BookProject['coverTone'],
  { surface: string; spine: string; text: string; muted: string; rule: string }
> = {
  slate: {
    surface: 'bg-[#2C3E4C]',
    spine: 'bg-[#21303C]',
    text: 'text-[#F4EFE4]',
    muted: 'text-[#B9C8D4]',
    rule: 'border-[#F4EFE4]/20'
  },
  amber: {
    surface: 'bg-[#7A4B2A]',
    spine: 'bg-[#5E381E]',
    text: 'text-[#FAF5EC]',
    muted: 'text-[#E3CCB8]',
    rule: 'border-[#FAF5EC]/20'
  },
  sage: {
    surface: 'bg-[#364F40]',
    spine: 'bg-[#283C30]',
    text: 'text-[#F3F1EA]',
    muted: 'text-[#BFD0C4]',
    rule: 'border-[#F3F1EA]/20'
  }
};

const NEXT_TONE: Record<BookProject['coverTone'], BookProject['coverTone']> = {
  slate: 'amber',
  amber: 'sage',
  sage: 'slate'
};

export function BookshelfView({
  books,
  isDark,
  isAIConnected,
  isImporting,
  onToggleTheme,
  onOpenAISetup,
  onStartTour,
  onOpenBook,
  onCreateBook,
  onImportFile,
  onUpdateBookMeta,
  onDeleteBook
}: BookshelfViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [menuBookId, setMenuBookId] = useState<string | null>(null);
  const [renamingBookId, setRenamingBookId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const bumpDraft = (book: BookProject) => {
    const match = book.draftLabel.match(/(\d+)/);
    const nextNum = match ? Number(match[1]) + 1 : 2;
    onUpdateBookMeta(book.id, { draftLabel: `Draft ${nextNum}` });
    setMenuBookId(null);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onImportFile(file);
    }
  };

  return (
    <div
      className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)] flex flex-col relative"
      onClick={() => setMenuBookId(null)}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onImportFile(file);
          e.target.value = '';
        }}
      />

      {/* Full-Window Drag-and-Drop Overlay */}
      {isDragging ? (
        <div className="fixed inset-0 z-50 bg-[var(--bg-canvas)]/92 backdrop-blur-xs flex items-center justify-center p-8 pointer-events-none">
          <div className="w-full max-w-xl rounded-2xl border-2 border-dashed border-[var(--amber-accent)] bg-[var(--amber-tint)]/35 p-14 text-center">
            <UploadCloud className="w-9 h-9 text-[var(--amber-ink)] mx-auto mb-3" />
            <p className="font-serif-book text-2xl font-medium text-[var(--ink-primary)]">
              Drop manuscript to import
            </p>
            <p className="text-xs text-[var(--ink-secondary)] mt-2 font-mono-meta">
              .docx · .epub · .pdf · .md · .txt · .rtf · .html
            </p>
          </div>
        </div>
      ) : null}

      {/* Quiet Top Bar */}
      <header className="h-14 border-b border-[var(--border-hairline)] px-6 md:px-12 flex items-center justify-between">
        <div className="flex items-baseline gap-3">
          <span className="font-serif-book text-xl font-medium tracking-tight">Alle</span>
          <span className="text-xs text-[var(--ink-muted)]">Library</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onStartTour}
            title="Start guided walkthrough"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Tour</span>
          </button>
          <button
            type="button"
            data-tour="bookshelf-ai-setup"
            onClick={onOpenAISetup}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>AI Setup</span>
            {isAIConnected ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--sage-accent)]" />
            ) : null}
          </button>
          <button
            type="button"
            data-tour="bookshelf-import"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer disabled:opacity-50"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>{isImporting ? 'Importing…' : 'Import File'}</span>
          </button>
          <button
            type="button"
            data-tour="bookshelf-new-book"
            onClick={onCreateBook}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--ink-primary)] text-[var(--bg-canvas)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Book</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Switch to Daylight Parchment' : 'Switch to Late-Night Study'}
            className="p-2 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--hover)] transition-colors cursor-pointer ml-1"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Bookshelf Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-6 md:px-12 py-12 flex flex-col">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-serif-book text-3xl font-normal tracking-tight">Manuscripts</h1>
            <p className="text-sm text-[var(--ink-secondary)] mt-1">
              {books.length === 0
                ? 'Drop a book anywhere on this page to begin'
                : `${books.length} ${books.length === 1 ? 'project' : 'projects'} on your desk · drag & drop any file to import`}
            </p>
          </div>
        </div>

        {/* Clean Empty Library Drop-Zone */}
        {books.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-8">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="w-full max-w-2xl rounded-xl border border-dashed border-[var(--border-strong)] hover:border-[var(--amber-accent)] bg-[var(--bg-sidebar)]/40 hover:bg-[var(--amber-tint)]/20 transition-all p-14 text-center cursor-pointer group"
            >
              <UploadCloud className="w-8 h-8 text-[var(--ink-muted)] group-hover:text-[var(--amber-ink)] mx-auto mb-3.5 transition-colors" />
              <p className="font-serif-book text-2xl font-normal text-[var(--ink-primary)]">
                {isImporting ? 'Reading manuscript…' : 'Drop a manuscript here, or click to browse'}
              </p>
              <p className="text-xs text-[var(--ink-secondary)] mt-2">
                Automatically splits chapters and prepares your Story Bible & editorial lenses
              </p>
              <p className="font-mono-meta text-[11px] text-[var(--ink-muted)] mt-4">
                Supports .docx · .epub · .pdf · .md · .txt · .rtf · .html
              </p>
            </button>

            <button
              type="button"
              onClick={onCreateBook}
              className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] underline underline-offset-4 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Or start with a blank manuscript</span>
            </button>
          </div>
        ) : (
          /* Physical Cloth-Bound Book Grid */
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-8 gap-y-10">
            {books.map((book, idx) => {
              const cloth = CLOTH_COVERS[book.coverTone];
              const openConflicts = book.conflicts.filter((c) => c.status === 'open').length;
              const isMenuOpen = menuBookId === book.id;
              const isRenaming = renamingBookId === book.id;

              return (
                <div key={book.id} className="group relative flex flex-col">
                  <button
                    type="button"
                    data-tour={idx === 0 ? 'bookshelf-first-book' : undefined}
                    onClick={() => onOpenBook(book.id)}
                    className={`relative w-full aspect-[3/4] rounded-[4px] rounded-l-[2px] ${cloth.surface} shadow-[var(--shadow-book)] group-hover:-translate-y-1 transition-transform duration-200 overflow-hidden flex flex-col justify-between p-5 pl-7 text-left cursor-pointer focus:outline-none`}
                  >
                    <div className={`absolute inset-y-0 left-0 w-3.5 ${cloth.spine}`} />
                    <div className="absolute inset-y-0 left-3.5 w-px bg-white/15" />
                    <div className={`absolute inset-3 left-6 border ${cloth.rule} pointer-events-none`} />

                    <div className="relative z-10 flex items-center justify-between">
                      <span className={`text-[10px] uppercase tracking-[0.16em] font-medium ${cloth.muted}`}>
                        {book.draftLabel}
                      </span>
                    </div>

                    <div className="relative z-10 my-auto py-2">
                      <h2 className={`font-serif-book text-xl sm:text-[22px] font-medium leading-snug tracking-tight ${cloth.text}`}>
                        {book.title}
                      </h2>
                      <p className={`text-[11px] mt-2 leading-relaxed ${cloth.muted} line-clamp-2`}>
                        {book.subtitle}
                      </p>
                    </div>

                    <div className="relative z-10 pt-2 flex items-center justify-between">
                      <span className={`text-[10px] uppercase tracking-[0.14em] ${cloth.muted}`}>
                        {book.chapters.length} {book.chapters.length === 1 ? 'chapter' : 'chapters'}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuBookId(isMenuOpen ? null : book.id);
                    }}
                    title="Book options"
                    className="absolute top-3.5 right-3.5 z-20 p-1 rounded bg-black/20 text-white/80 hover:bg-black/40 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {isMenuOpen ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-11 right-3 z-30 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)] py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingBookId(book.id);
                          setRenameDraft(book.title);
                          setMenuBookId(null);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] cursor-pointer"
                      >
                        Rename book
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateBookMeta(book.id, { coverTone: NEXT_TONE[book.coverTone] });
                          setMenuBookId(null);
                        }}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] cursor-pointer"
                      >
                        Switch cloth cover
                      </button>
                      <button
                        type="button"
                        onClick={() => bumpDraft(book)}
                        className="w-full text-left px-3 py-1.5 hover:bg-[var(--hover)] cursor-pointer"
                      >
                        Bump draft number
                      </button>
                      <div className="my-1 border-t border-[var(--border-hairline)]" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuBookId(null);
                          if (window.confirm(`Delete "${book.title}" from your library?`)) {
                            onDeleteBook(book.id);
                          }
                        }}
                        className="w-full text-left px-3 py-1.5 text-[var(--terra-ink)] hover:bg-[var(--terra-tint)] cursor-pointer"
                      >
                        Delete manuscript
                      </button>
                    </div>
                  ) : null}

                  <div className="mt-3.5 px-0.5">
                    {isRenaming ? (
                      <input
                        type="text"
                        value={renameDraft}
                        autoFocus
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && renameDraft.trim()) {
                            onUpdateBookMeta(book.id, { title: renameDraft.trim() });
                            setRenamingBookId(null);
                          } else if (e.key === 'Escape') {
                            setRenamingBookId(null);
                          }
                        }}
                        onBlur={() => {
                          if (renameDraft.trim()) {
                            onUpdateBookMeta(book.id, { title: renameDraft.trim() });
                          }
                          setRenamingBookId(null);
                        }}
                        className="w-full px-1.5 py-0.5 text-xs rounded border border-[var(--border-strong)] bg-[var(--bg-card)]"
                      />
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-meta text-xs text-[var(--ink-primary)]">
                            {book.wordCount.toLocaleString()} words
                          </span>
                          {openConflicts > 0 ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--terra-ink)]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--terra-accent)]" />
                              {openConflicts} notes
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--ink-muted)]">Clear</span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">{book.lastEdited}</p>
                      </>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Click or Drop to Import Slot */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="group text-left flex flex-col cursor-pointer focus:outline-none"
            >
              <div className="w-full aspect-[3/4] rounded-[4px] border border-dashed border-[var(--border-strong)] hover:border-[var(--amber-accent)] bg-transparent hover:bg-[var(--hover)] transition-colors flex flex-col items-center justify-center gap-2 p-5 text-center">
                <UploadCloud className="w-5 h-5 text-[var(--ink-muted)] group-hover:text-[var(--amber-ink)] transition-colors" />
                <span className="font-serif-book text-base text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)]">
                  Import Manuscript
                </span>
                <span className="font-mono-meta text-[10px] text-[var(--ink-muted)]">
                  .docx · .epub · .pdf · .md · .txt
                </span>
              </div>
              <div className="mt-3.5 px-0.5">
                <span className="text-[11px] text-[var(--ink-muted)]">Click or drag & drop</span>
              </div>
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
