import type { BookProject } from '../types';

const CHRONOLOGY_LINE_RE =
  /\b(?:1[0-9]{3}|20[0-9]{2})\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}\b|\b\d{1,2}:\d{2}\b|\b(?:midnight|noon|dawn|dusk)\b|\b(?:born in|years?\s+ago|weeks?\s+ago|months?\s+ago|days?\s+ago|until\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b|\b(?:room|door|floor|section|part|figure|table|token|number)\s+\d+\b|\b(?:dated|age|old)\s+\d{1,4}\b/i;

// High-signal physical/editorial descriptor families (materials, colors, sizes, states)
const DESCRIPTOR_WORDS = new Set([
  // Materials
  'metal', 'wooden', 'wood', 'brass', 'silver', 'gold', 'golden', 'iron', 'steel', 'copper',
  'glass', 'stone', 'brick', 'plastic', 'leather', 'cloth', 'paper', 'velvet', 'silk', 'cotton',
  'wool', 'ceramic', 'porcelain', 'marble', 'concrete', 'bronze', 'tin', 'ivory', 'bone',
  // Colors
  'red', 'blue', 'green', 'yellow', 'black', 'white', 'gray', 'grey', 'brown', 'hazel', 'amber',
  'pale', 'dark', 'bright', 'silver', 'crimson', 'scarlet', 'blonde', 'blond', 'auburn', 'chestnut',
  // Sizes & shapes
  'small', 'tiny', 'little', 'large', 'big', 'tall', 'short', 'long', 'narrow', 'wide', 'heavy',
  'thin', 'thick', 'round', 'square', 'circular', 'oval', 'flat',
  // States & sides
  'left', 'right', 'empty', 'full', 'blank', 'broken', 'cracked', 'open', 'closed', 'locked',
  'unlocked', 'disconnected', 'scratched', 'intact', 'dry', 'wet', 'warm', 'cold', 'old', 'new',
  'recent', 'ancient', 'dead', 'alive', 'missing', 'hidden', 'loose', 'folded', 'torn'
]);

const SKIP_NOUNS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'into', 'onto', 'over', 'under', 'about',
  'after', 'before', 'between', 'through', 'during', 'without', 'against', 'toward', 'towards',
  'moment', 'time', 'times', 'thing', 'things', 'something', 'nothing', 'everything', 'anything',
  'someone', 'anyone', 'everyone', 'nobody', 'way', 'ways', 'side', 'end', 'part', 'place',
  'man', 'woman', 'boy', 'girl', 'child', 'person', 'people', 'one', 'two', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine', 'ten', 'first', 'second', 'third', 'last', 'next',
  'other', 'another', 'same', 'own', 'few', 'many', 'more', 'most', 'some', 'such', 'only',
  'just', 'still', 'even', 'very', 'much', 'there', 'here', 'where', 'when', 'while', 'then',
  'than', 'been', 'were', 'was', 'had', 'have', 'has', 'did', 'does', 'could', 'would', 'should',
  'said', 'asked', 'told', 'looked', 'stood', 'sat', 'went', 'came', 'made', 'took', 'gave',
  'felt', 'knew', 'thought', 'seemed', 'began', 'stopped', 'turned', 'held', 'left', 'right',
  'eyes', 'hand', 'hands', 'face', 'head', 'voice', 'feet', 'step', 'steps', 'word', 'words',
  'year', 'years', 'day', 'days', 'night', 'morning', 'afternoon', 'evening', 'minute', 'minutes',
  'hour', 'hours', 'week', 'weeks', 'month', 'months', 'life', 'lives', 'story', 'version',
  'house', 'room', 'town', 'road', 'street', 'water'
]);

function compactSentence(para: string, maxLen = 150): string {
  const clean = para.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Deterministic local pre-scanner (<5ms, zero tokens):
 * Extracts every paragraph with explicit years, dates, clock times, elapsed-time math,
 * or numbered rooms/items/figures so the Timeline Critic sees every chronology fact side-by-side.
 */
export function buildChronologyIndex(book: BookProject, maxEntries = 70): string {
  const entries: string[] = [];

  for (const ch of book.chapters) {
    for (let pIdx = 0; pIdx < ch.paragraphs.length; pIdx++) {
      const para = ch.paragraphs[pIdx];
      if (!CHRONOLOGY_LINE_RE.test(para)) continue;
      entries.push(`[C${ch.number}.P${pIdx}] ${compactSentence(para, 165)}`);
      if (entries.length >= maxEntries) break;
    }
    if (entries.length >= maxEntries) break;
  }

  return entries.length > 0 ? entries.join('\n') : '(No explicit dates or timestamps detected)';
}

interface ObjectOccurrence {
  coord: string;
  descriptor: string;
  phrase: string;
}

/**
 * Deterministic local pre-scanner (<5ms, zero tokens):
 * Finds every recurring noun across the manuscript that appears with 2+ DIFFERENT
 * physical/material/color/state descriptors (e.g., "small metal box" vs "small wooden box",
 * "blank face" vs "hands moved smoothly") so the Physical Critic never misses a late-chapter slip.
 */
export function buildModifiedObjectIndex(book: BookProject, maxNouns = 35): string {
  // Matches: [optional modifier] <descriptor> <noun>
  const phraseRe = /\b(?:([a-z]+)\s+)?([a-z]+)\s+([a-z]{3,})\b/gi;
  const byNoun = new Map<string, ObjectOccurrence[]>();

  for (const ch of book.chapters) {
    for (let pIdx = 0; pIdx < ch.paragraphs.length; pIdx++) {
      const para = ch.paragraphs[pIdx];
      const coord = `[C${ch.number}.P${pIdx}]`;
      for (const m of para.matchAll(phraseRe)) {
        const prevWord = m[1]?.toLowerCase() ?? '';
        const desc = m[2].toLowerCase();
        const noun = m[3].toLowerCase();

        if (!DESCRIPTOR_WORDS.has(desc)) continue;
        if (SKIP_NOUNS.has(noun) || DESCRIPTOR_WORDS.has(noun)) continue;
        // Skip common verb endings mistakenly captured as nouns
        if (/(?:ing|ed|ly)$/.test(noun)) continue;

        const fullPhrase =
          prevWord && DESCRIPTOR_WORDS.has(prevWord)
            ? `${prevWord} ${desc} ${noun}`
            : `${desc} ${noun}`;

        const list = byNoun.get(noun) ?? [];
        // Avoid duplicate identical descriptor in the same paragraph
        if (!list.some((item) => item.coord === coord && item.descriptor === desc)) {
          list.push({ coord, descriptor: desc, phrase: fullPhrase });
          byNoun.set(noun, list);
        }
      }
    }
  }

  // Keep ONLY nouns that appear with at least 2 DIFFERENT descriptors across the book
  const conflicting: Array<{ noun: string; distinctCount: number; items: ObjectOccurrence[] }> = [];
  for (const [noun, items] of byNoun.entries()) {
    const distinctDescriptors = new Set(items.map((i) => i.descriptor));
    if (distinctDescriptors.size >= 2) {
      conflicting.push({ noun, distinctCount: distinctDescriptors.size, items });
    }
  }

  // Prioritize nouns with 2-4 distinct descriptors (highest signal-to-noise for prop drift)
  conflicting.sort((a, b) => {
    const aScore = a.distinctCount <= 4 ? 0 : 1;
    const bScore = b.distinctCount <= 4 ? 0 : 1;
    return aScore - bScore || a.items.length - b.items.length;
  });

  const lines = conflicting.slice(0, maxNouns).map(({ noun, items }) => {
    const compact = items
      .slice(0, 6)
      .map((i) => `${i.coord} "${i.phrase}"`)
      .join(' | ');
    return `- ${noun}: ${compact}`;
  });

  return lines.length > 0
    ? lines.join('\n')
    : '(No recurring modified-object descriptor variations detected)';
}
