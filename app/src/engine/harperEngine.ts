import type { Linter } from 'harper.js';
import type { BookProject, Chapter, MechanicsAlert } from '../types';

let linterPromise: Promise<Linter> | null = null;
let lastSyncedDictSig = '';

async function getHarperLinter(): Promise<Linter> {
  if (!linterPromise) {
    linterPromise = (async () => {
      const [{ Dialect, WorkerLinter, LocalLinter }, { binaryInlined }] = await Promise.all([
        import('harper.js'),
        import('harper.js/binaryInlined')
      ]);
      // Prefer WorkerLinter so 27MB Rust WASM runs completely off the main UI thread
      const LinterCtor = typeof Worker !== 'undefined' ? WorkerLinter : LocalLinter;
      const linter = new LinterCtor({
        binary: binaryInlined,
        dialect: Dialect.American
      });
      await linter.setup();
      return linter;
    })();
  }
  return linterPromise;
}

function mapHarperKind(kind: string): MechanicsAlert['category'] {
  const lower = kind.toLowerCase();
  if (lower.includes('spell')) return 'Spelling Variant';
  if (lower.includes('repeat') || lower.includes('redund')) return 'Repeated Word / Typo';
  if (lower.includes('punct') || lower.includes('quote') || lower.includes('space')) {
    return 'Punctuation Alert';
  }
  return 'Grammar & Correctness';
}

/**
 * Runs Harper WASM (100% offline Rust grammar & spelling engine) on a single chapter,
 * automatically respecting the book's US/UK dialect, Custom Dictionary, and Story Bible names.
 */
export async function lintChapterWithHarper(
  book: BookProject,
  chapter: Chapter,
  dismissedSet: Set<string>
): Promise<MechanicsAlert[]> {
  try {
    const linter = await getHarperLinter();

    // Only re-sync dialect & custom dictionary to the worker when they actually change
    const targetDialect = book.settings.dialect === 'UK English' ? 1 : 0;
    const customWords = new Set<string>(book.settings.customDictionary);
    for (const ent of book.entities) {
      for (const token of [ent.name, ...ent.aliases]) {
        for (const word of token.split(/\s+/)) {
          const clean = word.replace(/[^a-zA-Z'-]/g, '');
          if (clean.length >= 2) customWords.add(clean);
        }
      }
    }
    const sortedWords = Array.from(customWords).sort();
    const dictSig = `${targetDialect}|${sortedWords.join(',')}`;
    if (dictSig !== lastSyncedDictSig) {
      await linter.setDialect(targetDialect);
      await linter.clearWords();
      if (sortedWords.length > 0) {
        await linter.importWords(sortedWords);
      }
      lastSyncedDictSig = dictSig;
    }

    // Compute exact character offset ranges for each paragraph so every alert maps to its exact paragraph
    const paraBounds: { start: number; end: number; index: number }[] = [];
    let cursor = 0;
    chapter.paragraphs.forEach((p, idx) => {
      const start = cursor;
      const end = start + p.length;
      paraBounds.push({ start, end, index: idx });
      cursor = end + 2; // '\n\n' join separator
    });

    const findParaIndex = (offset: number): number | undefined => {
      for (const b of paraBounds) {
        if (offset >= b.start && offset <= b.end) return b.index;
      }
      return undefined;
    };

    const text = chapter.paragraphs.join('\n\n');
    if (!text.trim()) return [];

    const lints = await linter.lint(text);
    const alerts: MechanicsAlert[] = [];
    const seen = new Set<string>();

    for (const lint of lints) {
      const problem = lint.get_problem_text().trim();
      const kind = lint.lint_kind_pretty();
      const message = lint.message();
      const suggestions = lint.suggestions();
      const firstSuggestion = suggestions[0]?.get_replacement_text();
      const spanStart = lint.span().start;
      const paragraphIndex = findParaIndex(spanStart);

      if (typeof lint.free === 'function') {
        lint.free();
      }

      if (!problem || problem.length > 80) continue;
      // Skip overly rigid capitalization/sentence-fragment nags on literary dialogue
      if (kind.toLowerCase().includes('capitalization') && problem.length <= 2) continue;

      const id = `harper-${chapter.id}-${paragraphIndex ?? 'x'}-${kind}-${problem}`;
      if (dismissedSet.has(id) || seen.has(id)) continue;
      seen.add(id);

      alerts.push({
        id,
        chapterId: chapter.id,
        category: mapHarperKind(kind),
        title: firstSuggestion ? `'${problem}' → '${firstSuggestion}'` : `${kind}: '${problem}'`,
        description: message,
        matchText: problem,
        paragraphIndex,
        replacement: firstSuggestion,
        fixLabel: firstSuggestion ? `Change to “${firstSuggestion}”` : 'Review',
        status: 'open'
      });

      if (alerts.length >= 40) break;
    }

    return alerts;
  } catch {
    return [];
  }
}
