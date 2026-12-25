import { Archive, BookOpen, BookText, FileDown, FileText, FileUp, MessageSquareText, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { SUPPORTED_IMPORT_ACCEPT } from '../engine/manuscriptImport';

interface ExportModalProps {
  bookTitle: string;
  draftLabel: string;
  hasEditorialReview?: boolean;
  onClose: () => void;
  onExportCleanDocx: () => Promise<void>;
  onExportAnnotatedDocx: () => Promise<void>;
  onExportEpub?: () => Promise<void>;
  onExportStyleSheet: () => void;
  onExportEditorialLetter?: () => void;
  onExportLibraryBackup?: () => void;
  onImportDocxFile: (file: File) => Promise<void>;
}

export function ExportModal({
  bookTitle,
  draftLabel,
  hasEditorialReview,
  onClose,
  onExportCleanDocx,
  onExportAnnotatedDocx,
  onExportEpub,
  onExportStyleSheet,
  onExportEditorialLetter,
  onExportLibraryBackup,
  onImportDocxFile
}: ExportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const runAction = async (label: string, fn: () => Promise<void> | void) => {
    try {
      setBusy(label);
      await fn();
      onClose();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] shadow-[var(--shadow-popover)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] flex items-center justify-between">
          <div>
            <h3 className="font-serif-book text-lg font-medium">Import & Export</h3>
            <p className="text-xs text-[var(--ink-secondary)]">
              {bookTitle} · {draftLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-[var(--hover)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('clean', onExportCleanDocx)}
            className="w-full text-left p-4 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
          >
            <FileDown className="w-4 h-4 text-[var(--ink-primary)] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">
                {busy === 'clean' ? 'Generating .docx…' : 'Export Clean Manuscript (.docx)'}
              </p>
              <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                Standard book formatting ready for Microsoft Word, Google Docs, or beta readers.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('annotated', onExportAnnotatedDocx)}
            className="w-full text-left p-4 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--slate-border)] hover:bg-[var(--slate-tint)]/40 transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
          >
            <MessageSquareText className="w-4 h-4 text-[var(--slate-ink)] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">
                {busy === 'annotated'
                  ? 'Building annotated .docx…'
                  : 'Export Annotated Copy (.docx with Word Margin Comments)'}
              </p>
              <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                Inserts all open Continuity, Grammar Check, and Style notes as native Word comments—non-destructive.
              </p>
            </div>
          </button>

          {onExportEpub ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('epub', onExportEpub)}
              className="w-full text-left p-4 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
            >
              <BookOpen className="w-4 h-4 text-[var(--ink-primary)] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium">
                  {busy === 'epub' ? 'Building .epub…' : 'Export Ebook (.epub)'}
                </p>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  Standards-compliant EPUB 3 with table of contents and chapter breaks for Kindle, Apple Books, or Kobo.
                </p>
              </div>
            </button>
          ) : null}

          {hasEditorialReview && onExportEditorialLetter ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('letter', onExportEditorialLetter)}
              className="w-full text-left p-4 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--amber-border)] hover:bg-[var(--amber-tint)]/40 transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-4 h-4 text-[var(--amber-ink)] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium">Export Editorial Letter (.md)</p>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  Full developmental review, chapter-by-chapter arc notes, and revision priorities.
                </p>
              </div>
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void runAction('bible', onExportStyleSheet)}
            className="w-full text-left p-4 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--sage-border)] hover:bg-[var(--sage-tint)]/40 transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
          >
            <BookText className="w-4 h-4 text-[var(--sage-ink)] mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">Export Story Bible & Style Sheet (.md)</p>
              <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                Portable reference of characters, locations, custom spellings, and standing rules.
              </p>
            </div>
          </button>

          {onExportLibraryBackup ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAction('backup', onExportLibraryBackup)}
              className="w-full text-left p-3.5 rounded-lg border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--hover)] transition-colors flex items-start gap-3.5 cursor-pointer disabled:opacity-50"
            >
              <Archive className="w-4 h-4 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium">Backup Entire Library (.json)</p>
                <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                  Save all manuscripts, Story Bibles, snapshots, and reviews to a single backup file.
                </p>
              </div>
            </button>
          ) : null}

          <div className="pt-3 border-t border-[var(--border-hairline)]">
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORTED_IMPORT_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void runAction('import', () => onImportDocxFile(file));
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-[var(--border-strong)] hover:border-[var(--ink-primary)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>
                {busy === 'import'
                  ? 'Importing manuscript…'
                  : 'Import Manuscript (.docx, .epub, .pdf, .md, .txt, .rtf, .html)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
