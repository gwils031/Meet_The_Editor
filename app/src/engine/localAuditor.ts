import type { BookProject, Chapter, MechanicsAlert, PolishNote } from '../types';

// Same-paragraph only (no newline crossing), case-insensitive backreference
const DUPLICATE_WORD_RE = /\b([a-zA-Z]{2,})[ \t\u00A0]+\1\b/gi;
// Grammatical or idiomatic doubles that are usually intentional ("had had", "that that", "what it is is")
const LEGIT_DOUBLED_WORDS = new Set([
  'had', 'that', 'is', 'do', 'very', 'no', 'so', 'bye', 'ha', 'haha', 'hee', 'ho', 'far', 'really',
  'knock', 'tut', 'tsk', 'well', 'there', 'now', 'go', 'yes', 'oh', 'ah', 'boo', 'chop', 'hush',
  'pooh', 'night', 'many', 'blah', 'yada', 'la', 'na', 'choo', 'bang', 'tick', 'tock', 'quick',
  'more', 'again', 'round', 'over', 'on', 'dum', 'mm', 'hmm', 'uh', 'er', 'um', 'rah', 'wait'
]);
// Minimum normalized length for a single repeated paragraph to count (avoids "Seven." / "No." echoes)
const MIN_REPEAT_PARA_CHARS = 12;
const MIN_REPEAT_PARA_WORDS = 3;
const MIN_REPEAT_SENTENCE_WORDS = 6;
const MAX_REPEAT_BLOCK = 3;
const SENTENCE_SPAN_RE = /[^.!?\u2026]+(?:[.!?\u2026]+["\u201D\u2019')\]]*)?\s*/g;
const DOUBLE_SPACE_RE = / {2,}/g;
const DIALOGUE_TAG_PERIOD_RE = /([.])[”"]\s+(he|she|they|[A-Z][a-z]+)\s+(said|asked|whispered|murmured|replied|muttered|called|shouted|replied)\b/g;
const FILTER_WORD_RE = /\b(she|he|they|I)\s+(saw|heard|felt|realized|noticed|watched)\b/gi;
// Only match MID-SENTENCE capitalized words so sentence/dialogue starters like "Come" / "Some" are never confused with proper nouns
const MID_SENTENCE_PROPER_RE = /(?<![.!?\n“"‘']\s)(?<!^[“"‘']?)\b([A-Z][a-z]{3,})\b/g;

const COMMON_ENGLISH_CAPITALIZED = new Set([
  'The', 'This', 'That', 'These', 'Those', 'When', 'Where', 'While', 'Then', 'There', 'Their',
  'They', 'Them', 'Inside', 'Outside', 'After', 'Before', 'Every', 'From', 'With', 'Without',
  'About', 'Above', 'Below', 'Beneath', 'Behind', 'Between', 'Through', 'Toward', 'Towards',
  'Across', 'Against', 'Along', 'Around', 'During', 'Until', 'Unless', 'Because', 'Although',
  'Though', 'However', 'Suddenly', 'Finally', 'Slowly', 'Quickly', 'Quietly', 'Chapter', 'Draft',
  'Still', 'Never', 'Always', 'Maybe', 'Perhaps', 'Nothing', 'Something', 'Everyone', 'Nobody',
  'Someone', 'Come', 'Some', 'Here', 'What', 'Wait', 'Good', 'Look', 'Take', 'Stop', 'Keep',
  'Back', 'Down', 'Over', 'Just', 'Only', 'Even', 'Your', 'More', 'Most', 'Much', 'Each', 'Both',
  'None', 'Been', 'Have', 'Will', 'Were', 'Into', 'Than', 'Like', 'Time', 'Make', 'Made', 'Said',
  'Left', 'Right', 'Long', 'Last', 'Next', 'First', 'Once', 'Under', 'Could', 'Would', 'Should',
  'Might', 'Must', 'Does', 'Three', 'Four', 'Five', 'Seven', 'Eight', 'Nine', 'Morning', 'Night',
  'Evening', 'Winter', 'Summer', 'Autumn', 'Spring', 'October', 'November', 'December', 'January',
  'February', 'March', 'April', 'June', 'July', 'August', 'September', 'Monday', 'Tuesday',
  'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'
]);

const STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'almost', 'alone', 'along', 'already', 'always', 'among',
  'another', 'around', 'asked', 'away', 'back', 'because', 'been', 'before', 'began', 'behind',
  'being', 'below', 'beneath', 'beside', 'between', 'beyond', 'could', 'didnt', 'doesnt', 'down',
  'during', 'enough', 'every', 'first', 'found', 'from', 'front', 'going', 'great', 'hadnt',
  'have', 'having', 'head', 'here', 'herself', 'himself', 'into', 'just', 'keep', 'knew', 'know',
  'last', 'later', 'left', 'like', 'little', 'long', 'look', 'looked', 'looking', 'made', 'make',
  'many', 'might', 'more', 'most', 'much', 'must', 'myself', 'never', 'next', 'night', 'nothing',
  'once', 'only', 'open', 'other', 'over', 'place', 'right', 'room', 'said', 'same', 'seem',
  'seemed', 'should', 'side', 'since', 'small', 'some', 'something', 'soon', 'still', 'stood',
  'such', 'take', 'tell', 'than', 'that', 'their', 'them', 'then', 'there', 'these', 'they',
  'thing', 'think', 'this', 'those', 'though', 'thought', 'three', 'through', 'time', 'told',
  'took', 'toward', 'towards', 'turned', 'under', 'until', 'upon', 'very', 'voice', 'want',
  'water', 'were', 'what', 'when', 'where', 'which', 'while', 'white', 'whole', 'whose', 'will',
  'with', 'within', 'without', 'word', 'words', 'work', 'would', 'years', 'your'
]);

const CRUTCH_ALTERNATIVES: Record<string, string[]> = {
  scanning: ['searching', 'peering through', 'tracing'],
  suddenly: ['at once', 'without warning', '(cut entirely)'],
  just: ['(cut entirely)', 'merely', 'barely'],
  nodded: ['inclined her head', 'agreed', 'let out a breath'],
  shrugged: ['lifted a shoulder', 'stayed quiet'],
  felt: ['(show physical sensation)']
};

const CLICHE_LIST: { phrase: string; alternatives: string[]; note: string }[] = [
  {
    phrase: 'skeletal silhouettes',
    alternatives: ['ribbed timbers', 'ragged spars', 'tangled web of rigging'],
    note: 'Familiar literary shorthand. Consider grounded maritime textures.'
  },
  {
    phrase: 'let out a breath she didn’t know she was holding',
    alternatives: ['exhaled slowly', 'her shoulders dropped'],
    note: 'Overused fiction trope—consider a fresher physical beat.'
  },
  {
    phrase: 'piercing gaze',
    alternatives: ['steady stare', 'unblinking look'],
    note: 'Common cliché; try grounding the eye contact in an action.'
  }
];

function levenshtein1(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) diffs++;
  return diffs === 1;
}

/** Case-, quote- and whitespace-insensitive form used for repeat detection. */
function normalizeForRepeat(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(normalized: string): number {
  return normalized ? normalized.split(' ').length : 0;
}

/** Short stable FNV-1a hash so dismissal ids survive paragraph re-numbering. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function snippetOf(text: string, max = 80): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut;
}

function paraRange(start: number, count: number): string {
  return count === 1 ? `¶${start + 1}` : `¶${start + 1}–${start + count}`;
}

export interface BookAuditIndex {
  globalNounCounts: Map<string, number>;
  /** Precomputed O(1) lookup from rare proper noun -> established spelling variant */
  properNounVariants: Map<string, { candidate: string; count: number }>;
  bookLower: string;
}

/**
 * Precomputes book-wide proper noun frequencies, spelling-variant map, and lowercase corpus ONCE per book.
 */
export function buildBookAuditIndex(book: BookProject): BookAuditIndex {
  const globalNounCounts = new Map<string, number>();
  const allParts: string[] = [];

  for (const ch of book.chapters) {
    const text = ch.paragraphs.join('\n\n');
    allParts.push(text);
    for (const para of ch.paragraphs) {
      for (const match of para.matchAll(MID_SENTENCE_PROPER_RE)) {
        const word = match[1];
        if ((match.index ?? 0) > 2 && !COMMON_ENGLISH_CAPITALIZED.has(word)) {
          globalNounCounts.set(word, (globalNounCounts.get(word) ?? 0) + 1);
        }
      }
    }
  }

  for (const dictWord of book.settings.customDictionary) {
    if (/^[A-Z]/.test(dictWord) && !dictWord.includes(' ')) {
      globalNounCounts.set(dictWord, (globalNounCounts.get(dictWord) ?? 0) + 5);
    }
  }

  // Precompute variant pairs once across unique nouns (instead of re-scanning per word occurrence)
  const properNounVariants = new Map<string, { candidate: string; count: number }>();
  const entries = Array.from(globalNounCounts.entries()).filter(([w]) => w.length >= 5);
  const frequent = entries.filter(([, count]) => count >= 4);
  for (const [word, myCount] of entries) {
    const lowerWord = word.toLowerCase();
    for (const [candidate, candCount] of frequent) {
      if (
        candCount >= myCount + 3 &&
        Math.abs(word.length - candidate.length) <= 1 &&
        levenshtein1(lowerWord, candidate.toLowerCase())
      ) {
        properNounVariants.set(word, { candidate, count: candCount });
        break;
      }
    }
  }

  return {
    globalNounCounts,
    properNounVariants,
    bookLower: allParts.join(' ').toLowerCase()
  };
}

/**
 * Deterministic zero-cost Mechanics engine:
 * - Cross-chapter proper noun spelling variants (e.g., Eldorya vs Eldoria)
 * - Compound / hyphenation consistency (e.g., harbor master vs harbormaster)
 * - Doubled words (e.g., "the the")
 * - Repeated passages (1–3 paragraphs duplicated back-to-back) & repeated sentences within a paragraph
 * - Unclosed dialogue quotation marks & dialogue tag punctuation
 * - Extra double spaces
 */
export function auditChapterMechanics(
  book: BookProject,
  chapter: Chapter,
  dismissedSet: Set<string>,
  precomputedIndex?: BookAuditIndex
): MechanicsAlert[] {
  const alerts: MechanicsAlert[] = [];
  const seenKeys = new Set<string>();
  const chapterText = chapter.paragraphs.join('\n\n');

  const pushAlert = (alert: MechanicsAlert) => {
    if (dismissedSet.has(alert.id) || seenKeys.has(alert.id)) return;
    seenKeys.add(alert.id);
    alerts.push(alert);
  };

  // 1. Use precomputed O(1) proper-noun variant map
  const { properNounVariants, bookLower } = precomputedIndex ?? buildBookAuditIndex(book);

  chapter.paragraphs.forEach((para, pIdx) => {
    for (const match of para.matchAll(MID_SENTENCE_PROPER_RE)) {
      const word = match[1];
      if ((match.index ?? 0) <= 2 || COMMON_ENGLISH_CAPITALIZED.has(word)) continue;
      const variant = properNounVariants.get(word);
      if (variant) {
        pushAlert({
          id: `mech-var-${chapter.id}-${word}`,
          chapterId: chapter.id,
          category: 'Spelling Variant',
          title: `'${word}' vs '${variant.candidate}' (${variant.count}x)`,
          description: `Ch. ${chapter.number} uses '${word}', while '${variant.candidate}' is established across the manuscript.`,
          matchText: word,
          paragraphIndex: pIdx,
          replacement: variant.candidate,
          fixLabel: `Standardize to ${variant.candidate}`,
          status: 'open'
        });
      }
    }
  });

  // 2. Compound / hyphenation consistency (e.g., "harbor master" vs "harbormaster")
  const compoundPairs: [string, string][] = [
    ['harbor master', 'harbormaster'],
    ['sea wall', 'sea-wall'],
    ['slip way', 'slipway'],
    ['dry dock', 'drydock']
  ];
  for (const [spaced, closed] of compoundPairs) {
    if (chapterText.toLowerCase().includes(spaced)) {
      const closedCount = bookLower.split(closed).length - 1;
      if (closedCount >= 1 || book.settings.customDictionary.includes(closed)) {
        const actualIdx = chapterText.toLowerCase().indexOf(spaced);
        const exactMatch = chapterText.slice(actualIdx, actualIdx + spaced.length);
        pushAlert({
          id: `mech-comp-${chapter.id}-${spaced}`,
          chapterId: chapter.id,
          category: 'Hyphenation Inconsistency',
          title: `'${exactMatch}' vs '${closed}'`,
          description: `Used as two words here, whereas earlier chapters use '${closed}'.`,
          matchText: exactMatch,
          replacement: closed,
          fixLabel: `Unify to ${closed}`,
          status: 'open'
        });
      }
    }
  }

  // 3. Doubled words ("the the"), skipping intentional doubles ("had had") and proper names ("Bora Bora")
  chapter.paragraphs.forEach((para, pIdx) => {
    for (const match of para.matchAll(DUPLICATE_WORD_RE)) {
      const full = match[0];
      const single = match[1];
      if (LEGIT_DOUBLED_WORDS.has(single.toLowerCase())) continue;
      const secondWord = full.slice(full.length - single.length);
      if (/^[A-Z]/.test(secondWord)) continue;
      pushAlert({
        id: `mech-dup-${chapter.id}-p${pIdx}-${full.toLowerCase()}`,
        chapterId: chapter.id,
        category: 'Repeated Word / Typo',
        title: `Duplicate: '${full}'`,
        description: `Repeated word detected in Chapter ${chapter.number}.`,
        matchText: full,
        paragraphIndex: pIdx,
        replacement: single,
        fixLabel: 'Fix: remove duplicate',
        status: 'open'
      });
    }
  });

  // 3b. Missing space after sentence-ending period (e.g., "keep.Do", "REVISIONS.SUBJECT")
  const missingSpaceRe = /\b([A-Za-z]{3,})\.([A-Z][A-Za-z]{1,})\b/g;
  const ignoreDomainExts = new Set(['com', 'org', 'net', 'edu', 'gov', 'io', 'co', 'uk']);
  chapter.paragraphs.forEach((para, pIdx) => {
    for (const match of para.matchAll(missingSpaceRe)) {
      const left = match[1];
      const right = match[2];
      if (ignoreDomainExts.has(right.toLowerCase())) continue;
      const full = match[0];
      const fixed = `${left}. ${right}`;
      pushAlert({
        id: `mech-space-${chapter.id}-p${pIdx}-${full}`,
        chapterId: chapter.id,
        category: 'Punctuation Alert',
        title: `Missing space: '${full}'`,
        description: `Two sentences appear joined without a space after the period.`,
        matchText: full,
        paragraphIndex: pIdx,
        replacement: fixed,
        fixLabel: `Change to '${fixed}'`,
        status: 'open'
      });
    }
  });

  // 3c. Dialogue tag punctuation ("Hello." she said. -> "Hello," she said.)
  const dialogueTagRe =
    /([^"\u201C\u201D\n]{1,24})\.(["\u201D])\s+(said|asked|replied|whispered|muttered|murmured|called|shouted|answered|added|continued|insisted|admitted|warned)\b/g;
  chapter.paragraphs.forEach((para, pIdx) => {
    for (const match of para.matchAll(dialogueTagRe)) {
      const full = match[0];
      const wordBefore = match[1];
      const closeQuote = match[2];
      const verb = match[3];
      const fixed = `${wordBefore},${closeQuote} ${verb}`;
      pushAlert({
        id: `mech-dlg-${chapter.id}-p${pIdx}-${full}`,
        chapterId: chapter.id,
        category: 'Punctuation Alert',
        title: `Dialogue tag punctuation`,
        description: `Use a comma instead of a period before a lowercase dialogue tag (“${verb}”).`,
        matchText: full,
        paragraphIndex: pIdx,
        replacement: fixed,
        fixLabel: `Change to “${fixed.trim()}”`,
        status: 'open'
      });
    }
  });

  // 3d. Straight vs. curly apostrophe consistency across the manuscript
  const curlyCount = (book.chapters.map((c) => c.paragraphs.join(' ')).join(' ').match(/\u2019/g) ?? []).length;
  const straightCount = (book.chapters.map((c) => c.paragraphs.join(' ')).join(' ').match(/[A-Za-z]'[A-Za-z]/g) ?? []).length;
  if (curlyCount >= 10 && curlyCount > straightCount * 3) {
    const strayStraightRe = /\b([A-Za-z]+)'([A-Za-z]+)\b/g;
    chapter.paragraphs.forEach((para, pIdx) => {
      for (const match of para.matchAll(strayStraightRe)) {
        const full = match[0];
        const fixed = `${match[1]}\u2019${match[2]}`;
        pushAlert({
          id: `mech-apos-${chapter.id}-p${pIdx}-${full}`,
          chapterId: chapter.id,
          category: 'Punctuation Alert',
          title: `Straight apostrophe: '${full}'`,
          description: `The rest of your manuscript uses curly apostrophes (’), while '${full}' uses a straight apostrophe.`,
          matchText: full,
          paragraphIndex: pIdx,
          replacement: fixed,
          fixLabel: `Change to ${fixed}`,
          status: 'open'
        });
      }
    });
  }

  // 3e. Stray double spaces inside prose
  const doubleSpaceRe = /([A-Za-z0-9.,;!?])  +([A-Za-z0-9"\u201C])/g;
  chapter.paragraphs.forEach((para, pIdx) => {
    for (const match of para.matchAll(doubleSpaceRe)) {
      const full = match[0];
      const fixed = `${match[1]} ${match[2]}`;
      pushAlert({
        id: `mech-dblsp-${chapter.id}-p${pIdx}-${full}`,
        chapterId: chapter.id,
        category: 'Punctuation Alert',
        title: `Extra space: '${full}'`,
        description: `Stray double space detected between words or sentences.`,
        matchText: full,
        paragraphIndex: pIdx,
        replacement: fixed,
        fixLabel: `Fix spacing`,
        status: 'open'
      });
    }
  });

  // 4. Unclosed dialogue quotes & unclosed *italics* per paragraph
  chapter.paragraphs.forEach((para, idx) => {
    const stripped = para.replace(/\*\*[^*]+\*\*/g, '').replace(/^\s*\*\s*\*\s*\*\s*$/, '');
    const singleStars = (stripped.match(/\*/g) ?? []).length;
    if (singleStars % 2 === 1) {
      const snippet = para.slice(0, Math.min(48, para.length)).trim();
      pushAlert({
        id: `mech-ital-${chapter.id}-p${idx}`,
        chapterId: chapter.id,
        category: 'Punctuation Alert',
        title: `Unclosed italics (*) in paragraph ${idx + 1}`,
        description: `Paragraph ${idx + 1} has an odd number of '*' italics markers.`,
        matchText: snippet,
        paragraphIndex: idx,
        fixLabel: `Check italics in paragraph ${idx + 1}`,
        status: 'open'
      });
    }
    const straightCount = (para.match(/"/g) ?? []).length;
    const openCurly = (para.match(/“/g) ?? []).length;
    const closeCurly = (para.match(/”/g) ?? []).length;
    const hasUnclosed = straightCount % 2 === 1 || openCurly > closeCurly;

    if (hasUnclosed && para.trim().length > 10) {
      const words = para.trim().split(/\s+/);
      const tail = words.slice(-2).join(' ');
      const quoteChar = openCurly > closeCurly ? '”' : '"';
      pushAlert({
        id: `mech-quote-${chapter.id}-${idx}`,
        chapterId: chapter.id,
        category: 'Punctuation Alert',
        title: 'Missing dialogue close quote',
        description: `Paragraph ${idx + 1} has an unclosed quotation mark.`,
        matchText: tail,
        paragraphIndex: idx,
        replacement: `${tail}${quoteChar}`,
        fixLabel: 'Insert Quote',
        status: 'open'
      });
    }
  });

  // 5. Dialogue-tag punctuation ("Move quickly." she murmured -> comma before speech tag)
  for (const match of chapterText.matchAll(DIALOGUE_TAG_PERIOD_RE)) {
    const full = match[0];
    const fixed = full.replace(/\.([”"])/, ',$1');
    pushAlert({
      id: `mech-dtag-${chapter.id}-${full}`,
      chapterId: chapter.id,
      category: 'Punctuation Alert',
      title: 'Dialogue tag punctuation',
      description: 'Use a comma instead of a period before a dialogue tag (e.g., “Move quickly,” she murmured).',
      matchText: full,
      replacement: fixed,
      fixLabel: 'Change period to comma',
      status: 'open'
    });
  }

  // 6. Extra double spaces
  if (DOUBLE_SPACE_RE.test(chapterText)) {
    pushAlert({
      id: `mech-space-${chapter.id}`,
      chapterId: chapter.id,
      category: 'Punctuation Alert',
      title: 'Extra double space',
      description: 'Found consecutive spaces in this chapter.',
      matchText: '  ',
      replacement: ' ',
      fixLabel: 'Collapse spaces',
      status: 'open'
    });
  }

  // 7. Repeated passages: a run of 1–3 paragraphs immediately repeated verbatim (copy-paste slips)
  const paras = chapter.paragraphs;
  const norms = paras.map(normalizeForRepeat);
  const isProse = (n: string) => /[a-z0-9]/.test(n);
  const blockEquals = (a: number, b: number, n: number) => {
    for (let k = 0; k < n; k++) {
      if (norms[a + k] !== norms[b + k]) return false;
    }
    return true;
  };
  for (let i = 0; i < norms.length; ) {
    let hit = 0;
    for (let n = MAX_REPEAT_BLOCK; n >= 1; n--) {
      if (i + 2 * n > norms.length) continue;
      if (!blockEquals(i, i + n, n)) continue;
      let chars = 0;
      let prose = true;
      for (let k = 0; k < n; k++) {
        if (!isProse(norms[i + k])) prose = false;
        chars += norms[i + k].length;
      }
      if (!prose || chars < MIN_REPEAT_PARA_CHARS) continue;
      if (n === 1 && countWords(norms[i]) < MIN_REPEAT_PARA_WORDS) continue;
      // A block of identical paragraphs is better described as a single-paragraph repeat
      if (n > 1 && norms.slice(i, i + n).every((s) => s === norms[i])) continue;
      // 3+ consecutive copies (chants, refrains) or a block already preceded by itself are deliberate
      if (i + 3 * n <= norms.length && blockEquals(i, i + 2 * n, n)) continue;
      if (i - n >= 0 && blockEquals(i - n, i, n)) continue;
      hit = n;
      break;
    }
    if (!hit) {
      i++;
      continue;
    }
    const dupStart = i + hit;
    const blockKey = norms.slice(i, i + hit).join('\n');
    const lead = snippetOf(paras[dupStart], 48);
    const label = hit === 1 ? 'Repeated paragraph' : `Repeated passage (${hit} paragraphs)`;
    pushAlert({
      id: `mech-reppara-${chapter.id}-${shortHash(blockKey)}`,
      chapterId: chapter.id,
      category: 'Repeated Word / Typo',
      title: `${label}: ${paraRange(i, hit)} repeated as ${paraRange(dupStart, hit)}`,
      description: `“${lead}${lead.length < paras[dupStart].trim().length ? '…' : ''}” appears twice in a row verbatim — likely a copy-paste slip. Delete ${paraRange(dupStart, hit)} if unintended.`,
      matchText: snippetOf(paras[dupStart]),
      paragraphIndex: dupStart,
      fixLabel: `Review ${paraRange(dupStart, hit)}`,
      status: 'open'
    });
    i += 2 * hit;
  }

  // 8. Repeated sentence inside one paragraph ("She left. She left." with 6+ words) — one-click removal
  paras.forEach((para, pIdx) => {
    if (para.length < 40) return;
    const spans: { start: number; end: number; norm: string }[] = [];
    for (const m of para.matchAll(SENTENCE_SPAN_RE)) {
      const start = m.index ?? 0;
      spans.push({ start, end: start + m[0].length, norm: normalizeForRepeat(m[0]) });
    }
    for (let k = 0; k + 1 < spans.length; k++) {
      const a = spans[k];
      const b = spans[k + 1];
      if (a.norm !== b.norm || countWords(a.norm) < MIN_REPEAT_SENTENCE_WORDS) continue;
      const full = para.slice(a.start, b.end).trimEnd();
      const single = para.slice(a.start, a.end).trimEnd();
      pushAlert({
        id: `mech-repsent-${chapter.id}-${shortHash(a.norm)}`,
        chapterId: chapter.id,
        category: 'Repeated Word / Typo',
        title: `Repeated sentence in ${paraRange(pIdx, 1)}`,
        description: `“${snippetOf(single, 60)}${single.length > 60 ? '…' : ''}” is written twice in a row — likely a copy-paste slip.`,
        matchText: full,
        paragraphIndex: pIdx,
        replacement: single,
        fixLabel: 'Fix: remove duplicate sentence',
        status: 'open'
      });
      k++;
    }
  });

  return alerts;
}

/**
 * Low-noise deterministic Prose Polish engine:
 * Only flags genuinely high-signal craft issues (no nitpicking normal past-perfect verbs or 2-sentence paragraphs).
 */
export function auditChapterPolish(
  book: BookProject,
  chapter: Chapter,
  dismissedSet: Set<string>
): PolishNote[] {
  const notes: PolishNote[] = [];
  const seenKeys = new Set<string>();
  const chapterFullLower = chapter.paragraphs.join(' ').toLowerCase();

  const pushNote = (note: PolishNote) => {
    if (dismissedSet.has(note.id) || seenKeys.has(note.id)) return;
    seenKeys.add(note.id);
    notes.push(note);
  };

  // Pre-count watch words across the chapter; only flag when actually overused (3+ times in one chapter)
  const overusedWatchWords = new Map<string, number>();
  for (const watch of book.settings.watchWords) {
    const re = new RegExp(`\\b${watch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    const count = (chapterFullLower.match(re) ?? []).length;
    if (count >= 3) {
      overusedWatchWords.set(watch, count);
    }
  }

  chapter.paragraphs.forEach((para, pIdx) => {
    const lowerPara = para.toLowerCase();

    // 1. Overused watch-list crutch words (only when 3+ times in chapter)
    for (const [watch, count] of overusedWatchWords.entries()) {
      const re = new RegExp(`\\b${watch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      const m = para.match(re);
      if (m) {
        pushNote({
          id: `pol-watch-${chapter.id}-${watch}`,
          chapterId: chapter.id,
          category: 'Overused Verb',
          title: `Repeated crutch word: '${m[0]}' (${count}x in Ch. ${chapter.number})`,
          description: `'${m[0]}' appears ${count} times in this chapter. Consider trimming a few uses to sharpen your prose.`,
          matchText: m[0],
          paragraphIndex: pIdx,
          alternatives: CRUTCH_ALTERNATIVES[watch.toLowerCase()],
          status: 'open'
        });
      }
    }

    // 2. Clichés
    for (const item of CLICHE_LIST) {
      const idx = lowerPara.indexOf(item.phrase);
      if (idx !== -1) {
        const exact = para.slice(idx, idx + item.phrase.length);
        pushNote({
          id: `pol-cliche-${chapter.id}-${item.phrase}`,
          chapterId: chapter.id,
          category: 'Image Cliché',
          title: `'${exact}'`,
          description: item.note,
          matchText: exact,
          paragraphIndex: pIdx,
          alternatives: item.alternatives,
          isBracketed: true,
          status: 'open'
        });
      }
    }

    // 3. Sensory filter words (capped cleanly so it doesn't spam)
    for (const m of para.matchAll(FILTER_WORD_RE)) {
      pushNote({
        id: `pol-filter-${chapter.id}-${m[0].toLowerCase()}`,
        chapterId: chapter.id,
        category: 'Filter Word',
        title: `Sensory filter: '${m[0]}'`,
        description: 'Dropping the filter verb puts the reader directly inside the character’s experience.',
        matchText: m[0],
        paragraphIndex: pIdx,
        status: 'open'
      });
    }

    // 4. Severe word echoes (6+ letter non-common words repeated within 10 words)
    const tokens = para.match(/[a-zA-Z’']+/g) ?? [];
    for (let i = 0; i < tokens.length; i++) {
      const w = tokens[i].toLowerCase().replace(/[^a-z]/g, '');
      if (w.length < 6 || STOPWORDS.has(w)) continue;
      for (let j = i + 1; j < Math.min(tokens.length, i + 10); j++) {
        const w2 = tokens[j].toLowerCase().replace(/[^a-z]/g, '');
        if (w === w2) {
          pushNote({
            id: `pol-echo-${chapter.id}-${pIdx}-${w}`,
            chapterId: chapter.id,
            category: 'Overused Verb',
            title: `Tight word echo: '${tokens[i]}'`,
            description: `'${tokens[i]}' repeats within ${j - i} words in paragraph ${pIdx + 1}.`,
            matchText: tokens[i],
            paragraphIndex: pIdx,
            status: 'open'
          });
          break;
        }
      }
    }

    // 5. True wall-of-text cadence run (4+ consecutive 25+ word sentences)
    const sentences = para
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const veryLong = sentences.filter((s) => s.split(/\s+/).length >= 25);
    if (veryLong.length >= 4) {
      pushNote({
        id: `pol-cadence-${chapter.id}-${pIdx}`,
        chapterId: chapter.id,
        category: 'Cadence & Rhythm',
        title: 'Dense sentence run',
        description: `Paragraph ${pIdx + 1} stacks ${veryLong.length} long sentences in a row. Breaking one up may improve flow.`,
        matchText: veryLong[0].slice(0, 60),
        paragraphIndex: pIdx,
        isBracketed: true,
        status: 'open'
      });
    }
  });

  return notes;
}

/**
 * Discovers capitalized proper nouns in the active chapter that are not yet in the Story Bible.
 */
export function detectUnlistedProperNouns(book: BookProject, chapter: Chapter): string[] {
  const knownLower = new Set<string>();
  for (const ent of book.entities) {
    knownLower.add(ent.name.toLowerCase());
    for (const alias of ent.aliases) {
      knownLower.add(alias.toLowerCase());
      for (const part of alias.split(/\s+/)) {
        if (part.length >= 3) knownLower.add(part.toLowerCase());
      }
    }
  }
  for (const w of book.settings.customDictionary) {
    knownLower.add(w.toLowerCase());
  }

  const text = chapter.paragraphs.join(' ');
  const counts = new Map<string, number>();

  // Only look at mid-sentence capitalized words so sentence-initial words don't trigger noise
  const midSentenceRe = /(?<![.!?\n“"]\s)\b([A-Z][a-z]{3,})\b/g;
  for (const m of text.matchAll(midSentenceRe)) {
    const word = m[1];
    if (COMMON_ENGLISH_CAPITALIZED.has(word)) continue;
    if (knownLower.has(word.toLowerCase())) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([word]) => word);
}
