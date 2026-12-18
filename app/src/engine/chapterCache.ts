import type { BookProject, Chapter, ChapterSummaryCache } from '../types';

/**
 * Fast deterministic FNV-1a 32-bit hash of a chapter's editorial content.
 * Changes whenever title, timeline day, location, or any paragraph text is edited.
 */
export function hashChapterContent(chapter: Chapter): string {
  const input = `${chapter.title}|${chapter.dayLabel}|${chapter.location}|${chapter.paragraphs.join('\n\n')}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function isChapterCacheValid(chapter: Chapter): boolean {
  return Boolean(chapter.aiCache && chapter.aiCache.contentHash === hashChapterContent(chapter));
}

export interface SmartContextResult {
  serialized: string;
  fullTextChapters: number[];
  cachedChapters: number[];
  rawTokensEst: number;
  sentTokensEst: number;
  savingsPercent: number;
}

export interface ResolvedParagraph {
  chapter: Chapter;
  paragraphIndex: number;
  text: string;
}

/**
 * Deterministically resolves a coordinate like "C3.P41" or "[C3.P41]" back to the real
 * chapter and paragraph text in the local manuscript.
 */
export function resolveParagraphById(
  book: BookProject,
  rawId: string | undefined
): ResolvedParagraph | null {
  if (!rawId) return null;
  const match = rawId.trim().match(/C(\d+)\s*[.:_-]\s*P(\d+)/i);
  if (!match) return null;
  const chNum = Number(match[1]);
  const pIdx = Number(match[2]);
  const chapter = book.chapters.find((c) => c.number === chNum);
  if (!chapter) return null;
  if (pIdx < 0 || pIdx >= chapter.paragraphs.length) return null;
  return {
    chapter,
    paragraphIndex: pIdx,
    text: chapter.paragraphs[pIdx]
  };
}

/**
 * Formats a single chapter with compact Paragraph-ID tags ([C1.P0], [C1.P1], ...)
 * so the AI can anchor every Story Bible mention, Continuity conflict, and Polish note
 * directly to exact local paragraphs without fragile substring copying.
 */
export function formatIndexedChapterBody(chapter: Chapter): string {
  return chapter.paragraphs
    .map((p, idx) => `[C${chapter.number}.P${idx}] ${p}`)
    .join('\n\n');
}

/**
 * Builds a token-efficient, Paragraph-ID-indexed manuscript context:
 * - Unchanged chapters -> compact cached editorial summary + verbatim canon keyQuotes (with [Cx.Py] IDs)
 * - New or edited chapters -> full verbatim chapter text tagged with [Cx.Py] paragraph IDs
 */
export function buildSmartManuscriptContext(book: BookProject): SmartContextResult {
  const fullTextChapters: number[] = [];
  const cachedChapters: number[] = [];
  const sections: string[] = [];
  let rawChars = 0;

  for (const ch of book.chapters) {
    const fullBody = formatIndexedChapterBody(ch);
    const fullHeader = `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) ===`;
    rawChars += fullHeader.length + fullBody.length;

    if (isChapterCacheValid(ch) && ch.aiCache) {
      cachedChapters.push(ch.number);
      const quoteLines =
        ch.aiCache.keyQuotes.length > 0
          ? `\nVerbatim Canon Facts:\n${ch.aiCache.keyQuotes.map((q) => `- ${q}`).join('\n')}`
          : '';
      sections.push(
        `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) [CACHED SUMMARY — UNCHANGED] ===\n${ch.aiCache.summary}${quoteLines}`
      );
    } else {
      fullTextChapters.push(ch.number);
      sections.push(
        `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) [FULL TEXT — NEW OR EDITED] ===\n${fullBody}`
      );
    }
  }

  const serialized = sections.join('\n\n');
  const rawTokensEst = Math.max(1, Math.round(rawChars / 4));
  const sentTokensEst = Math.max(1, Math.round(serialized.length / 4));
  const savingsPercent =
    cachedChapters.length > 0 && rawTokensEst > sentTokensEst
      ? Math.round(((rawTokensEst - sentTokensEst) / rawTokensEst) * 100)
      : 0;

  return {
    serialized,
    fullTextChapters,
    cachedChapters,
    rawTokensEst,
    sentTokensEst,
    savingsPercent
  };
}

export interface IncomingChapterSummary {
  chapterNumber: number;
  summary: string;
  keyQuotes?: string[];
  dayLabel?: string;
  location?: string;
}

/**
 * Applies newly generated AI chapter digests back onto the book's chapters with fresh content hashes.
 * Also auto-fills default/unset `dayLabel` and `location` metadata so Plot Board timelines populate automatically.
 */
export function applyChapterSummariesToBook(
  book: BookProject,
  incoming: IncomingChapterSummary[]
): { chapters: Chapter[]; updatedCount: number } {
  if (!incoming.length) return { chapters: book.chapters, updatedCount: 0 };
  const byNumber = new Map(incoming.map((s) => [s.chapterNumber, s]));
  const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  let updatedCount = 0;

  const chapters = book.chapters.map((ch) => {
    const item = byNumber.get(ch.number);
    if (!item || !item.summary?.trim()) return ch;
    updatedCount++;
    const cache: ChapterSummaryCache = {
      contentHash: hashChapterContent(ch),
      summary: item.summary.trim(),
      keyQuotes: (item.keyQuotes ?? []).filter(Boolean).slice(0, 6),
      cachedAt: now
    };
    const isDefaultDay = !ch.dayLabel || /^Day\s+\d+$/i.test(ch.dayLabel.trim());
    const isDefaultLoc = !ch.location || /^(Unset|TBD)$/i.test(ch.location.trim());
    return {
      ...ch,
      dayLabel: isDefaultDay && item.dayLabel?.trim() ? item.dayLabel.trim() : ch.dayLabel,
      location: isDefaultLoc && item.location?.trim() ? item.location.trim() : ch.location,
      aiCache: cache
    };
  });

  return { chapters, updatedCount };
}
