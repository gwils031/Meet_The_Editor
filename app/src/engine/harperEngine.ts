import type { LocalLinter } from 'harper.js';
import type { BookProject, Chapter, MechanicsAlert } from '../types';

let linterPromise: Promise<LocalLinter> | null = null;

async function getHarperLinter(): Promise<LocalLinter> {
  if (!linterPromise) {
    linterPromise = (async () => {
      const [{ Dialect, LocalLinter: HarperLocalLinter }, { binaryInlined }] = await Promise.all([
        import('harper.js'),
        import('harper.js/binaryInlined')
      ]);
      const linter = new HarperLocalLinter({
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

    // Sync dialect (0 = American, 1 = British)
    const targetDialect = book.settings.dialect === 'UK English' ? 1 : 0;
    await linter.setDialect(targetDialect);

    // Sync custom dictionary + Story Bible names so character/place names are never flagged
    const customWords = new Set<string>(book.settings.customDictionary);
    for (const ent of book.entities) {
      for (const token of [ent.name, ...ent.aliases]) {
        for (const word of token.split(/\s+/)) {
          const clean = word.replace(/[^a-zA-Z'-]/g, '');
          if (clean.length >= 2) customWords.add(clean);
        }
      }
    }
    await linter.clearWords();
    if (customWords.size > 0) {
      await linter.importWords(Array.from(customWords));
    }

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

      lint.free();

      if (!problem || problem.length > 80) continue;
      // Skip overly rigid capitalization/sentence-fragment nags on literary dialogue
      if (kind.toLowerCase().includes('capitalization') && problem.length <= 2) continue;

      const id = `harper-${chapter.id}-${kind}-${problem}`;
      if (dismissedSet.has(id) || seen.has(id)) continue;
      seen.add(id);

      alerts.push({
        id,
        chapterId: chapter.id,
        category: mapHarperKind(kind),
        title: firstSuggestion ? `'${problem}' → '${firstSuggestion}'` : `${kind}: '${problem}'`,
        description: message,
        matchText: problem,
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
