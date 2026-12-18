import { jsonrepair } from 'jsonrepair';
import type {
  AIConfig,
  BookProject,
  Chapter,
  ContinuityConflict,
  PlotThread,
  PolishNote,
  StoryBibleEntity
} from '../types';
import {
  runAIText,
  verifyContinuityWithDecision2,
  type RunAIOptions
} from './aiClient';
import {
  buildSmartManuscriptContext,
  formatIndexedChapterBody,
  resolveParagraphById,
  type IncomingChapterSummary,
  type SmartContextResult
} from './chapterCache';

export type AuditKind = 'full' | 'bible' | 'continuity' | 'plot';

function parseJsonResponse<T>(raw: string | null | undefined): T {
  if (!raw) throw new Error('Empty response from AI.');
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const tryParse = (str: string): T | null => {
    try {
      return JSON.parse(str) as T;
    } catch {
      return null;
    }
  };

  // 1. Direct parse
  const direct = tryParse(candidate);
  if (direct !== null) return direct;

  // 2. Extract outermost { ... } (or from first { to end if truncated)
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const slice =
    firstBrace !== -1
      ? lastBrace > firstBrace
        ? candidate.slice(firstBrace, lastBrace + 1)
        : candidate.slice(firstBrace)
      : candidate;

  const fromSlice = tryParse(slice);
  if (fromSlice !== null) return fromSlice;

  // 3. Industry-standard jsonrepair (handles missing commas, unescaped quotes, truncation, trailing commas)
  try {
    const repaired = jsonrepair(slice);
    return JSON.parse(repaired) as T;
  } catch (err) {
    console.error(
      '[Folio AI] JSON parse & jsonrepair failed:',
      err,
      'Preview:',
      slice.slice(0, 500)
    );
    const reason = err instanceof Error ? err.message : 'Invalid JSON syntax';
    throw new Error(`AI returned unreadable JSON (${reason.slice(0, 90)}).`);
  }
}

async function runAndParseJson<T>(
  config: AIConfig,
  tier: 'fast' | 'reasoning',
  systemInstruction: string,
  userPrompt: string,
  options?: RunAIOptions
): Promise<T> {
  const firstRaw = await runAIText(config, tier, systemInstruction, userPrompt, options);
  try {
    return parseJsonResponse<T>(firstRaw);
  } catch (parseErr) {
    if (options?.signal?.aborted) throw parseErr;
    console.warn('[Folio AI] Malformed JSON on first attempt, retrying once:', parseErr);
    options?.onProgress?.({
      stage: 'fallback',
      model: tier === 'fast' ? config.fastModel : config.reasoningModel,
      note: 'AI returned malformed JSON — retrying cleanly…'
    });
    const retryRaw = await runAIText(
      config,
      tier,
      `${systemInstruction}\n\nCRITICAL: Return strictly valid RFC 8259 JSON. Escape all interior double quotes as \\" or use single quotes inside string values.`,
      userPrompt,
      options
    );
    return parseJsonResponse<T>(retryRaw);
  }
}

export function computeConflictFingerprint(
  earlierChapterNumber: number,
  earlierPhrase: string,
  chapterNumber: number,
  currentPhrase: string
): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return `${earlierChapterNumber}:${norm(earlierPhrase)}->${chapterNumber}:${norm(currentPhrase)}`;
}

function buildBookContextHeader(book: BookProject): string {
  const kind = book.settings.bookType === 'nonfiction' ? 'Nonfiction' : 'Fiction';
  const notes = book.settings.worldNotes?.trim()
    ? `\nAuthor's Context & World Rules: ${book.settings.worldNotes.trim()}`
    : '';
  return `Book: "${book.title}" | Type: ${kind} (${book.genre || kind}) | POV: ${book.settings.pov} | Tense: ${book.settings.tense}${notes}`;
}
function makeInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'EN'
  );
}

function normalizeCategory(raw: string | undefined): StoryBibleEntity['category'] {
  const lower = (raw ?? '').toLowerCase().trim();
  if (lower.includes('char') || lower.includes('person') || lower.includes('people')) {
    return 'characters';
  }
  if (lower.includes('loc') || lower.includes('place') || lower.includes('setting')) {
    return 'locations';
  }
  return 'items-lore';
}

function normalizeChapterNumbers(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const nums: number[] = [];
  for (const item of raw) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      nums.push(item);
    } else if (typeof item === 'string') {
      const m = item.match(/\d+/);
      if (m) nums.push(Number(m[0]));
    }
  }
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

/**
 * Grounds a short phrase against real text, tolerating curly quotes, dashes,
 * casing, extra whitespace, and ellipses. Returns the exact verbatim substring
 * from `text` if found, or null.
 */
function findGroundedPhrase(text: string, phrase: string | undefined): string | null {
  if (!phrase || !phrase.trim()) return null;
  const cleaned = phrase.trim().replace(/^[“"'`]+|[”"'`]+$/g, '').trim();
  if (!cleaned) return null;

  if (text.includes(cleaned)) return cleaned;

  const ciIdx = text.toLowerCase().indexOf(cleaned.toLowerCase());
  if (ciIdx !== -1) {
    return text.slice(ciIdx, ciIdx + cleaned.length);
  }

  // Normalize curly quotes, dashes, and spaces while tracking original indices
  const normalizeChar = (ch: string) => {
    if (ch === '“' || ch === '”') return '"';
    if (ch === '‘' || ch === '’') return "'";
    if (ch === '—' || ch === '–') return '-';
    if (/\s/.test(ch)) return ' ';
    return ch.toLowerCase();
  };

  let normText = '';
  const idxMap: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < text.length; i++) {
    const nc = normalizeChar(text[i]);
    if (nc === ' ') {
      if (prevSpace) continue;
      prevSpace = true;
    } else {
      prevSpace = false;
    }
    normText += nc;
    idxMap.push(i);
  }

  const normalizeStr = (s: string) => {
    let out = '';
    let ps = false;
    for (const ch of s) {
      const nc = normalizeChar(ch);
      if (nc === ' ') {
        if (ps) continue;
        ps = true;
      } else {
        ps = false;
      }
      out += nc;
    }
    return out.trim();
  };

  // Try full phrase, then split segments around ellipses ("...")
  const segments = [cleaned, ...cleaned.split(/\.{2,}|…/).map((s) => s.trim())].filter(
    (s) => s.length >= 3
  );

  for (const seg of segments) {
    const normSeg = normalizeStr(seg);
    if (!normSeg) continue;
    const foundIdx = normText.indexOf(normSeg);
    if (foundIdx !== -1) {
      const origStart = idxMap[foundIdx];
      const origEnd = idxMap[Math.min(foundIdx + normSeg.length - 1, idxMap.length - 1)] + 1;
      return text.slice(origStart, origEnd);
    }
  }

  // Token-window fallback: try 3-word or 2-word sub-spans from the phrase
  const words = cleaned.split(/\s+/).filter((w) => w.length >= 2);
  for (let win = Math.min(4, words.length); win >= 2; win--) {
    for (let start = 0; start <= words.length - win; start++) {
      const sub = words.slice(start, start + win).join(' ');
      const normSub = normalizeStr(sub);
      const foundIdx = normText.indexOf(normSub);
      if (foundIdx !== -1) {
        const origStart = idxMap[foundIdx];
        const origEnd = idxMap[Math.min(foundIdx + normSub.length - 1, idxMap.length - 1)] + 1;
        return text.slice(origStart, origEnd);
      }
    }
  }

  return null;
}

/**
 * Resolves a conflict anchor strictly against the real manuscript text.
 * 1. Checks the cited Paragraph-ID first (must actually contain the phrase!).
 * 2. If the model's paragraph index was off or guessed (e.g. P0), searches the
 *    entire cited chapter for the exact/normalized phrase.
 * 3. NEVER falls back to slicing Paragraph 0 — if the phrase isn't genuinely
 *    grounded in the chapter, returns null so hallucinations are rejected.
 */
function resolveConflictAnchor(
  book: BookProject,
  chapterNumber: number,
  paragraphId: string | undefined,
  phrase: string | undefined,
  fallbackExcerpt: string | undefined
): { chapter: Chapter; phrase: string; excerpt: string } | null {
  const byId = resolveParagraphById(book, paragraphId);
  if (byId) {
    const exactInId =
      findGroundedPhrase(byId.text, phrase) ?? findGroundedPhrase(byId.text, fallbackExcerpt);
    if (exactInId) {
      return {
        chapter: byId.chapter,
        phrase: exactInId,
        excerpt: byId.text
      };
    }
  }

  const chapter = byId?.chapter ?? book.chapters.find((c) => c.number === Number(chapterNumber));
  if (!chapter) return null;

  for (const para of chapter.paragraphs) {
    const hit = findGroundedPhrase(para, phrase);
    if (hit) {
      return { chapter, phrase: hit, excerpt: para };
    }
  }

  for (const para of chapter.paragraphs) {
    const hit = findGroundedPhrase(para, fallbackExcerpt);
    if (hit) {
      return { chapter, phrase: hit, excerpt: para };
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Strict JSON Schemas (natively enforced by Gemini Interactions API)
// ---------------------------------------------------------------------------

const ENTITY_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    aliases: { type: 'array', items: { type: 'string' } },
    category: { type: 'string', enum: ['characters', 'locations', 'items-lore'] },
    role: { type: 'string' },
    summary: { type: 'string' },
    traits: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' }
        },
        required: ['label', 'value']
      }
    },
    carryoverState: { type: 'string' },
    knowledgeNotes: { type: 'string' },
    chaptersPresent: { type: 'array', items: { type: 'integer' } },
    mentions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          chapterNumber: { type: 'integer' },
          paragraphId: { type: 'string' },
          quote: { type: 'string' }
        },
        required: ['chapterNumber', 'quote']
      }
    }
  },
  required: ['name', 'category', 'role', 'summary', 'chaptersPresent']
};

const PLOT_THREAD_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    status: { type: 'string', enum: ['open', 'active', 'resolved', 'setup'] },
    statusText: { type: 'string' },
    startChapter: { type: 'integer' },
    endChapter: { type: 'integer' },
    category: {
      type: 'string',
      enum: ["Chekhov's Guns", 'Unresolved Subplots', 'Resolved', 'Suspense / Pacing']
    },
    notes: { type: 'string' }
  },
  required: ['title', 'status', 'statusText', 'startChapter', 'endChapter', 'category', 'notes']
};

const CONFLICT_SCHEMA = {
  type: 'object',
  properties: {
    entityName: { type: 'string' },
    title: { type: 'string' },
    shortLabel: { type: 'string' },
    severity: { type: 'string', enum: ['must-check', 'note'] },
    chapterNumber: { type: 'integer' },
    currentParagraphId: { type: 'string' },
    currentPhrase: { type: 'string' },
    earlierChapterNumber: { type: 'integer' },
    earlierParagraphId: { type: 'string' },
    earlierPhrase: { type: 'string' },
    isNarratorAcknowledged: { type: 'boolean' },
    whyUnintentional: { type: 'string' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    summary: { type: 'string' }
  },
  required: [
    'title',
    'shortLabel',
    'severity',
    'chapterNumber',
    'currentParagraphId',
    'currentPhrase',
    'earlierChapterNumber',
    'earlierParagraphId',
    'earlierPhrase',
    'isNarratorAcknowledged',
    'whyUnintentional',
    'confidence',
    'summary'
  ]
};

const CHAPTER_SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    chapterNumber: { type: 'integer' },
    dayLabel: { type: 'string' },
    location: { type: 'string' },
    summary: { type: 'string' },
    keyQuotes: { type: 'array', items: { type: 'string' } }
  },
  required: ['chapterNumber', 'dayLabel', 'location', 'summary', 'keyQuotes']
};

const STORY_BIBLE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    entities: { type: 'array', items: ENTITY_SCHEMA },
    chapterSummaries: { type: 'array', items: CHAPTER_SUMMARY_SCHEMA }
  },
  required: ['entities', 'chapterSummaries']
};

const CONTINUITY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    conflicts: { type: 'array', items: CONFLICT_SCHEMA }
  },
  required: ['conflicts']
};

const PLOT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    threads: { type: 'array', items: PLOT_THREAD_SCHEMA },
    chapterSummaries: { type: 'array', items: CHAPTER_SUMMARY_SCHEMA }
  },
  required: ['threads', 'chapterSummaries']
};

const CHAPTER_POLISH_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    notes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['Overused Verb', 'Image Cliché', 'Cadence & Rhythm', 'Filter Word']
          },
          title: { type: 'string' },
          description: { type: 'string' },
          paragraphId: { type: 'string' },
          matchText: { type: 'string' },
          alternatives: { type: 'array', items: { type: 'string' } }
        },
        required: ['category', 'title', 'description', 'paragraphId', 'matchText']
      }
    }
  },
  required: ['notes']
};

// ---------------------------------------------------------------------------
// Prompts (Fact-Ledger + Paragraph-ID Grounding)
// ---------------------------------------------------------------------------

function buildSummaryCacheInstruction(fullTextChapters: number[]): string {
  if (fullTextChapters.length === 0) {
    return `\n- All chapters are already cached summaries; return "chapterSummaries": [].`;
  }
  return `\n- ALSO include "chapterSummaries" for each [FULL TEXT — NEW OR EDITED] chapter (${fullTextChapters.map((n) => `Ch. ${n}`).join(', ')}):
  - "dayLabel": Short timeline or section anchor (e.g., "Day 1 · Autumn", "June 1998", or for nonfiction "Part I · Foundations").
  - "location": Primary setting, place, or topic scope of this chapter (2-5 words).
  - "summary": 90-140 word dense editorial digest covering key events/arguments, people/characters, physical details, numbers/dates, and takeaways.
  - "keyQuotes": 3-5 short verbatim canon facts prefixed with their paragraph ID, e.g. "[C2.P14] Exact short fact from text."`;
}

const FULL_MANUSCRIPT_SYSTEM_BASE = `You are a senior developmental and copyeditor analyzing a manuscript (fiction or nonfiction).
Every full-text paragraph is tagged with a coordinate like [C1.P0], [C3.P41]. Unchanged chapters may appear as [CACHED SUMMARY] digests with [Cx.Py] canon facts. Treat both as canon.

1. "entities" (Reference Bible / Fact Ledger):
   - For fiction: extract recurring characters ("characters"), places/settings ("locations"), and key objects/world-lore ("items-lore").
   - For nonfiction: extract key people/subjects/authors ("characters"), places/institutions/organizations ("locations"), and key concepts/terms/sources/frameworks ("items-lore").
   - Ground traits, carryoverState, and mentions strictly in the text.

2. "plotThreads" (Narrative Arcs / Thematic Threads):
   - For fiction: map 5-10 major plot arcs, mysteries, setups/Chekhov's guns, and character arcs.
   - For nonfiction: map 5-10 major recurring arguments, case studies, core themes, and narrative threads across chapters.

3. "conflicts" (Cross-Chapter Consistency & Continuity Audit):
   - Flag ONLY genuine, UNACKNOWLEDGED authorial slips (contradictory physical details, dates/numbers/age math, name/term inconsistencies, or impossible staging/claims).
   - NEVER flag intentional plot twists, genre/speculative mechanics, or changes explicitly noticed/explained by the narrator.
   - Cite exact paragraph IDs ("earlierParagraphId", "currentParagraphId") and short 2-8 word verbatim phrases.`;

const STORY_BIBLE_SYSTEM_BASE = `You are a meticulous copyeditor building a Reference Bible from a manuscript (fiction or nonfiction).
Every full-text paragraph is tagged with [Cx.Py].
- "characters": recurring characters (fiction) or key people/subjects/historical figures (nonfiction).
- "locations": settings/places (fiction) or cities/institutions/organizations (nonfiction).
- "items-lore": key props/objects/world-rules (fiction) or key concepts/terms/frameworks/sources (nonfiction).
Ground every fact strictly in the text.`;

const STORY_BIBLE_AND_PLOT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    entities: { type: 'array', items: ENTITY_SCHEMA },
    plotThreads: { type: 'array', items: PLOT_THREAD_SCHEMA },
    chapterSummaries: { type: 'array', items: CHAPTER_SUMMARY_SCHEMA }
  },
  required: ['entities', 'plotThreads', 'chapterSummaries']
};

const CONTINUITY_SYSTEM_BASE = `You are an eagle-eyed book copyeditor performing a CROSS-CHAPTER CONSISTENCY & CONTINUITY AUDIT across fiction or nonfiction.
Every paragraph is tagged with a coordinate like [C1.P0], [C3.P41].

YOUR JOB: Catch concrete cross-chapter detail discrepancies so the author can review them quickly (either fix an accidental slip or dismiss if intentional).

LOOK CAREFULLY FOR:
1. Prop / object / setting detail drift: An object's material, color, size, or count changes silently between chapters (e.g., a metal box later described as wooden; a brass key later called silver; a room or landmark described differently).
2. Date, birth-year, age, and elapsed-time math discrepancies: e.g., stated birth year vs stated age at a dated event, or "X years ago" vs "Y years ago" not adding up.
3. Physical trait, name spelling, or character detail drift (eye color, hair, scar location, spelling of names/places).
4. Inventory, staging, or nonfiction factual drift: Using an item left behind without retrieving it, or contradicting a number, date, quote, or term definition across chapters.

WHAT NOT TO FLAG:
- Do NOT flag high-level macro plot arcs or supernatural/speculative premises (e.g., a presumed-dead character reappearing as a major plot reveal).
- Do NOT flag a change that the prose EXPLICITLY remarks on as having changed (e.g., "was no longer scratched out", "his scar was gone", "had vanished").
- Always respect any Author's Context & World Rules provided in the prompt.

SEVERITY & SELF-CRITIQUE:
- Set "severity": "must-check" for concrete unacknowledged slips (material/color/name/math/fact drift), and "note" for borderline or possibly intentional detail shifts worth a quick author double-check.
- Set "isNarratorAcknowledged": true ONLY if the prose explicitly remarks that the detail changed.
- Set "confidence": "high" | "medium" | "low".

GROUNDING RULE:
- Cite the exact [Cx.Py] paragraph IDs ("earlierParagraphId", "currentParagraphId") where each detail appears, and copy a short 2-8 word EXACT verbatim phrase ("earlierPhrase", "currentPhrase") directly from those exact paragraphs.`;

const STORY_BIBLE_AND_PLOT_SYSTEM_BASE = `You are a meticulous developmental and copyeditor building a Reference Bible and Thread Map from a manuscript (fiction or nonfiction).
Every full-text paragraph is tagged with [Cx.Py]. Unchanged chapters may appear as [CACHED SUMMARY] digests.
1. "entities":
   - "characters": notable characters (fiction) or key people/subjects (nonfiction).
   - "locations": settings/places (fiction) or institutions/places/organizations (nonfiction).
   - "items-lore": key props/objects/world-rules (fiction) or core concepts/terms/sources (nonfiction).
2. "plotThreads": Map 5-10 major plot arcs, setups/Chekhov's guns, and subplots (fiction) OR recurring arguments, case studies, and thematic arcs (nonfiction) with accurate startChapter, endChapter, status ("open" | "active" | "resolved" | "setup"), and category.`;

const PLOT_SYSTEM_BASE = `You are a developmental book editor mapping narrative arcs, setups/Chekhov's guns, and subplots (fiction) OR recurring themes, arguments, and case studies (nonfiction) across chapters.
Return 5-10 concrete threads grounded in the manuscript with accurate startChapter, endChapter, status, and category.`;

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

interface RawEntity {
  name: string;
  aliases?: string[];
  category?: string;
  role?: string;
  summary?: string;
  traits?: { label: string; value: string }[];
  carryoverState?: string;
  knowledgeNotes?: string;
  chaptersPresent?: unknown;
  mentions?: { chapterNumber: number; paragraphId?: string; quote: string }[];
}

interface RawConflict {
  entityName?: string;
  title: string;
  shortLabel: string;
  severity?: 'must-check' | 'note';
  chapterNumber: number;
  currentParagraphId?: string;
  currentPhrase: string;
  currentExcerpt?: string;
  earlierChapterNumber: number;
  earlierParagraphId?: string;
  earlierPhrase: string;
  earlierExcerpt?: string;
  isNarratorAcknowledged?: boolean;
  whyUnintentional?: string;
  confidence?: 'high' | 'medium' | 'low';
  summary: string;
}

interface RawPlotThread {
  title: string;
  status: 'open' | 'active' | 'resolved' | 'setup';
  statusText: string;
  startChapter: number;
  endChapter: number;
  category: PlotThread['category'];
  notes: string;
}

function mapRawEntities(rawEntities: RawEntity[] | undefined, book: BookProject): StoryBibleEntity[] {
  const chapterByNumber = new Map(book.chapters.map((ch) => [ch.number, ch]));
  const tones: StoryBibleEntity['avatarTone'][] = ['amber', 'slate', 'sage', 'terra'];

  return (rawEntities ?? [])
    .filter((item) => Boolean(item?.name?.trim()))
    .map((item, idx) => ({
      id: `ent-ai-${Date.now()}-${idx}`,
      name: item.name.trim(),
      aliases: item.aliases?.length ? item.aliases : [item.name.trim()],
      category: normalizeCategory(item.category),
      role: item.role || 'Story element',
      avatarInitials: makeInitials(item.name),
      avatarTone: tones[idx % tones.length],
      summary: item.summary || '',
      traits: Array.isArray(item.traits) ? item.traits : [],
      carryoverState: item.carryoverState || '',
      knowledgeNotes: item.knowledgeNotes,
      chaptersPresent: normalizeChapterNumbers(item.chaptersPresent),
      mentions: (item.mentions ?? []).map((m) => {
        const resolved = resolveParagraphById(book, m.paragraphId);
        const ch = resolved?.chapter ?? chapterByNumber.get(Number(m.chapterNumber)) ?? book.chapters[0];
        return {
          chapterId: ch?.id ?? 'ch-1',
          chapterNumber: ch?.number ?? (Number(m.chapterNumber) || 1),
          quote: m.quote || resolved?.text.slice(0, 110) || ''
        };
      })
    }));
}

function mapRawConflicts(
  rawConflicts: RawConflict[] | undefined,
  book: BookProject,
  entitiesPool: StoryBibleEntity[]
): ContinuityConflict[] {
  const verified: ContinuityConflict[] = [];

  for (const [idx, c] of (rawConflicts ?? []).entries()) {
    // Drop only items the model itself marked as explicitly acknowledged by the narrator
    if (c.isNarratorAcknowledged === true) {
      continue;
    }

    let currAnchor = resolveConflictAnchor(
      book,
      c.chapterNumber,
      c.currentParagraphId,
      c.currentPhrase,
      c.currentExcerpt
    );
    let prevAnchor = resolveConflictAnchor(
      book,
      c.earlierChapterNumber,
      c.earlierParagraphId,
      c.earlierPhrase,
      c.earlierExcerpt
    );

    if (!currAnchor || !prevAnchor) continue;
    // Skip degenerate same-paragraph self-matches
    if (
      currAnchor.chapter.id === prevAnchor.chapter.id &&
      currAnchor.excerpt === prevAnchor.excerpt
    ) {
      continue;
    }

    // Ensure earlierChapter is actually earlier (or swap if model reversed them)
    if (prevAnchor.chapter.number > currAnchor.chapter.number) {
      const tmp = currAnchor;
      currAnchor = prevAnchor;
      prevAnchor = tmp;
    }

    const matchedEntity = entitiesPool.find(
      (e) =>
        c.entityName &&
        (e.name.toLowerCase().includes(c.entityName.toLowerCase()) ||
          e.aliases.some((a) => a.toLowerCase() === c.entityName?.toLowerCase()))
    );

    const fingerprint = computeConflictFingerprint(
      prevAnchor.chapter.number,
      prevAnchor.phrase,
      currAnchor.chapter.number,
      currAnchor.phrase
    );

    verified.push({
      id: `conf-ai-${Date.now()}-${idx}`,
      entityId: matchedEntity?.id ?? entitiesPool[0]?.id ?? '',
      title: c.title,
      shortLabel: c.shortLabel || 'Continuity Check',
      severity: c.severity === 'note' ? 'note' : 'must-check',
      chapterId: currAnchor.chapter.id,
      chapterNumber: currAnchor.chapter.number,
      chapterTitle: currAnchor.chapter.title,
      pageNumber: Math.max(1, currAnchor.chapter.number * 14),
      currentPhrase: currAnchor.phrase,
      currentExcerpt: currAnchor.excerpt,
      earlierChapterId: prevAnchor.chapter.id,
      earlierChapterNumber: prevAnchor.chapter.number,
      earlierChapterTitle: prevAnchor.chapter.title,
      earlierPageNumber: Math.max(1, prevAnchor.chapter.number * 14),
      earlierPhrase: prevAnchor.phrase,
      earlierExcerpt: prevAnchor.excerpt,
      summary: c.summary,
      fingerprint,
      status: 'open'
    });
  }

  return verified;
}

function mapRawPlotThreads(rawThreads: RawPlotThread[] | undefined): PlotThread[] {
  const toneByStatus: Record<PlotThread['status'], PlotThread['tone']> = {
    open: 'amber',
    active: 'slate',
    resolved: 'sage',
    setup: 'terra'
  };

  return (rawThreads ?? [])
    .filter((t) => Boolean(t?.title?.trim()))
    .map((t, idx) => ({
      id: `thread-ai-${Date.now()}-${idx}`,
      title: t.title.trim(),
      status: t.status || 'open',
      statusText: t.statusText || `Ch. ${t.startChapter || 1} → Ch. ${t.endChapter || 1}`,
      tone: toneByStatus[t.status] ?? 'amber',
      startChapter: Math.max(1, Number(t.startChapter) || 1),
      endChapter: Math.max(1, Number(t.endChapter) || Number(t.startChapter) || 1),
      category: t.category || 'Unresolved Subplots',
      notes: t.notes || ''
    }));
}

export interface FullManuscriptScanResult {
  entities: StoryBibleEntity[];
  plotThreads: PlotThread[];
  conflicts: ContinuityConflict[];
  chapterSummaries: IncomingChapterSummary[];
  contextStats: SmartContextResult;
}

export function parseFullManuscriptScanOutput(
  raw: string,
  book: BookProject
): Omit<FullManuscriptScanResult, 'contextStats'> {
  const parsed = parseJsonResponse<{
    entities?: RawEntity[];
    plotThreads?: RawPlotThread[];
    conflicts?: RawConflict[];
    chapterSummaries?: IncomingChapterSummary[];
  }>(raw);

  const entities = mapRawEntities(parsed.entities, book);
  const combinedPool = [...entities, ...book.entities];
  const plotThreads = mapRawPlotThreads(parsed.plotThreads);
  const conflicts = mapRawConflicts(parsed.conflicts, book, combinedPool);

  return {
    entities,
    plotThreads,
    conflicts,
    chapterSummaries: parsed.chapterSummaries ?? []
  };
}

export function parseStoryBibleOutput(
  raw: string,
  book: BookProject
): { entities: StoryBibleEntity[]; chapterSummaries: IncomingChapterSummary[] } {
  const parsed = parseJsonResponse<{
    entities?: RawEntity[];
    chapterSummaries?: IncomingChapterSummary[];
  }>(raw);
  return {
    entities: mapRawEntities(parsed.entities, book),
    chapterSummaries: parsed.chapterSummaries ?? []
  };
}

export function parseContinuityOutput(
  raw: string,
  book: BookProject
): { conflicts: ContinuityConflict[]; chapterSummaries: IncomingChapterSummary[] } {
  const parsed = parseJsonResponse<{
    conflicts?: RawConflict[];
    chapterSummaries?: IncomingChapterSummary[];
  }>(raw);
  return {
    conflicts: mapRawConflicts(parsed.conflicts, book, book.entities),
    chapterSummaries: parsed.chapterSummaries ?? []
  };
}

export function parsePlotThreadsOutput(raw: string): {
  threads: PlotThread[];
  chapterSummaries: IncomingChapterSummary[];
} {
  const parsed = parseJsonResponse<{
    threads?: RawPlotThread[];
    chapterSummaries?: IncomingChapterSummary[];
  }>(raw);
  return {
    threads: mapRawPlotThreads(parsed.threads),
    chapterSummaries: parsed.chapterSummaries ?? []
  };
}

// ---------------------------------------------------------------------------
// Web Chat Prompt Builder
// ---------------------------------------------------------------------------

export interface WebChatPromptBundle {
  prompt: string;
  contextStats: SmartContextResult;
}

export function buildWebChatPrompt(kind: AuditKind, book: BookProject): WebChatPromptBundle {
  const ctx = buildSmartManuscriptContext(book);
  const cacheInstr = buildSummaryCacheInstruction(ctx.fullTextChapters);

  if (kind === 'full') {
    return {
      prompt: `${FULL_MANUSCRIPT_SYSTEM_BASE}${cacheInstr}\n\nReturn ONLY valid JSON matching { entities, plotThreads, conflicts, chapterSummaries }.\n\n---\nBook: "${book.title}" (${book.settings.pov}, ${book.settings.tense})\n\n${ctx.serialized}`,
      contextStats: ctx
    };
  }
  if (kind === 'bible') {
    return {
      prompt: `${STORY_BIBLE_SYSTEM_BASE}${cacheInstr}\n\nReturn ONLY valid JSON matching { entities, chapterSummaries }.\n\n---\nBook: "${book.title}" (${book.settings.pov}, ${book.settings.tense})\n\n${ctx.serialized}`,
      contextStats: ctx
    };
  }
  if (kind === 'continuity') {
    const bibleSummary = book.entities
      .map(
        (e) =>
          `- ${e.name} (${e.category}): ${e.traits.map((t) => `${t.label}=${t.value}`).join(', ')}`
      )
      .join('\n');
    return {
      prompt: `${CONTINUITY_SYSTEM_BASE}${cacheInstr}\n\nReturn ONLY valid JSON matching { conflicts, chapterSummaries }.\n\n---\nStory Bible Canon:\n${bibleSummary || '(None yet)'}\n\nManuscript:\n${ctx.serialized}`,
      contextStats: ctx
    };
  }
  return {
    prompt: `${PLOT_SYSTEM_BASE}${cacheInstr}\n\nReturn ONLY valid JSON matching { threads, chapterSummaries }.\n\n---\nBook: "${book.title}"\n\n${ctx.serialized}`,
    contextStats: ctx
  };
}

// ---------------------------------------------------------------------------
// Live AI Runners (Interactions API + Streaming + Strict JSON Schema)
// ---------------------------------------------------------------------------

/**
 * Builds full [Cx.Py]-indexed manuscript text for the dedicated Continuity Critic
 * when the book fits comfortably in context (<= 35,000 words), so the Critic can
 * inspect exact prose details (like "metal box" vs "wooden box") and exact [Cx.Py] IDs.
 * Falls back to Smart Cache hybrid context for massive novels (> 35,000 words).
 */
function buildContinuityManuscriptContext(book: BookProject): {
  serialized: string;
  usedFullText: boolean;
  contextStats: SmartContextResult;
} {
  const smartCtx = buildSmartManuscriptContext(book);
  const totalWords = book.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  if (totalWords <= 35_000) {
    const sections = book.chapters.map(
      (ch) =>
        `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) ===\n${formatIndexedChapterBody(ch)}`
    );
    return {
      serialized: sections.join('\n\n'),
      usedFullText: true,
      contextStats: smartCtx
    };
  }
  return {
    serialized: smartCtx.serialized,
    usedFullText: false,
    contextStats: smartCtx
  };
}

async function filterConflictsWithDecisionVerifier(
  config: AIConfig,
  book: BookProject,
  conflicts: ContinuityConflict[],
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<ContinuityConflict[]> {
  if (conflicts.length === 0 || config.provider !== 'gemini') return conflicts;
  const verdicts = await verifyContinuityWithDecision2(
    config,
    conflicts.map((c) => ({
      id: c.id,
      bookType: book.settings.bookType ?? 'fiction',
      genre: book.genre || 'General',
      worldNotes: book.settings.worldNotes,
      earlierChapterNumber: c.earlierChapterNumber,
      earlierExcerpt: c.earlierExcerpt,
      earlierPhrase: c.earlierPhrase,
      chapterNumber: c.chapterNumber,
      currentExcerpt: c.currentExcerpt,
      currentPhrase: c.currentPhrase,
      summary: c.summary
    })),
    options
  );
  return conflicts
    .filter((c) => verdicts.has(c.id))
    .map((c) => ({
      ...c,
      severity: verdicts.get(c.id) ?? c.severity
    }));
}

/**
 * Industry-standard 2-Stage Manuscript Scan (+ Calibrated Decision-2 Verification for Gemini):
 * - Stage 1 (Fast, gemini-3.5-flash-lite, 500 RPD): Extracts Reference Bible + Plot/Theme Threads + Chapter Summaries & Metadata.
 * - Stage 2 (Focused Critic, gemini-4-hydrogen): Runs dedicated Cross-Chapter Continuity Verification against
 *   real [Cx.Py]-indexed prose + Stage-1 Fact Ledger + self-critique fields, then verifies with `gemini-decision-2`.
 */
export async function runFullManuscriptScan(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<FullManuscriptScanResult> {
  const header = buildBookContextHeader(book);

  // Stage 1: Reference Bible + Plot/Theme Threads + Smart Chapter Summaries (fast model, uses Smart Cache)
  const ctx = buildSmartManuscriptContext(book);
  const stage1Sys = `${STORY_BIBLE_AND_PLOT_SYSTEM_BASE}${buildSummaryCacheInstruction(ctx.fullTextChapters)}`;

  const stage1Parsed = await runAndParseJson<{
    entities?: RawEntity[];
    plotThreads?: RawPlotThread[];
    chapterSummaries?: IncomingChapterSummary[];
  }>(
    config,
    'fast',
    stage1Sys,
    `${header}\n\n${ctx.serialized}`,
    {
      jsonSchema: STORY_BIBLE_AND_PLOT_SCHEMA,
      thinkingLevel: 'low',
      onProgress: (ev) =>
        options?.onProgress?.({
          ...ev,
          note: ev.note ?? `Stage 1/2 (Reference Bible & Threads) · ${ev.model}`
        }),
      signal: options?.signal
    }
  );

  const entities = mapRawEntities(stage1Parsed.entities, book);
  const plotThreads = mapRawPlotThreads(stage1Parsed.plotThreads);
  const chapterSummaries = stage1Parsed.chapterSummaries ?? [];

  // Stage 2: Dedicated Continuity Critic (reasoning model, real [Cx.Py]-indexed text)
  const combinedEntities = [...entities, ...book.entities];
  const bibleSummary = combinedEntities
    .slice(0, 40)
    .map(
      (e) =>
        `- ${e.name} (${e.category}): ${e.traits.map((t) => `${t.label}=${t.value}`).join(', ') || e.role}`
    )
    .join('\n');

  const contCtx = buildContinuityManuscriptContext(book);
  const stage2Parsed = await runAndParseJson<{
    conflicts?: RawConflict[];
  }>(
    config,
    'reasoning',
    CONTINUITY_SYSTEM_BASE,
    `${header}\n\nReference Bible Fact Ledger:\n${bibleSummary || '(None yet)'}\n\nManuscript (with [Cx.Py] Paragraph IDs):\n${contCtx.serialized}`,
    {
      jsonSchema: CONTINUITY_SCHEMA,
      thinkingLevel: 'medium',
      onProgress: (ev) =>
        options?.onProgress?.({
          ...ev,
          note: ev.note ?? `Stage 2/2 (Continuity Critic) · ${ev.model}`
        }),
      signal: options?.signal
    }
  );

  const groundedConflicts = mapRawConflicts(stage2Parsed.conflicts, book, combinedEntities);
  const conflicts = await filterConflictsWithDecisionVerifier(
    config,
    book,
    groundedConflicts,
    options
  );
  console.info(
    `[Folio Continuity] raw=${stage2Parsed.conflicts?.length ?? 0}, grounded=${groundedConflicts.length}, verified=${conflicts.length}`
  );

  return {
    entities,
    plotThreads,
    conflicts,
    chapterSummaries,
    contextStats: ctx
  };
}

export async function extractStoryBibleFromBook(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<{
  entities: StoryBibleEntity[];
  chapterSummaries: IncomingChapterSummary[];
  contextStats: SmartContextResult;
}> {
  const ctx = buildSmartManuscriptContext(book);
  const sys = `${STORY_BIBLE_SYSTEM_BASE}${buildSummaryCacheInstruction(ctx.fullTextChapters)}`;
  const output = await runAIText(
    config,
    'fast',
    sys,
    `${buildBookContextHeader(book)}\n\n${ctx.serialized}`,
    {
      jsonSchema: STORY_BIBLE_SCHEMA,
      thinkingLevel: 'low',
      onProgress: options?.onProgress,
      signal: options?.signal
    }
  );
  const { entities, chapterSummaries } = parseStoryBibleOutput(output, book);
  return { entities, chapterSummaries, contextStats: ctx };
}

export async function auditCrossChapterContinuity(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<{
  conflicts: ContinuityConflict[];
  chapterSummaries: IncomingChapterSummary[];
  contextStats: SmartContextResult;
}> {
  const contCtx = buildContinuityManuscriptContext(book);
  const bibleSummary = book.entities
    .slice(0, 40)
    .map(
      (e) =>
        `- ${e.name} (${e.category}): ${e.traits.map((t) => `${t.label}=${t.value}`).join(', ') || e.role}`
    )
    .join('\n');

  const output = await runAIText(
    config,
    'reasoning',
    CONTINUITY_SYSTEM_BASE,
    `${buildBookContextHeader(book)}\n\nReference Bible Fact Ledger:\n${bibleSummary || '(None yet)'}\n\nManuscript (with [Cx.Py] Paragraph IDs):\n${contCtx.serialized}`,
    {
      jsonSchema: CONTINUITY_SCHEMA,
      thinkingLevel: 'medium',
      onProgress: options?.onProgress,
      signal: options?.signal
    }
  );
  const { conflicts: grounded, chapterSummaries } = parseContinuityOutput(output, book);
  const conflicts = await filterConflictsWithDecisionVerifier(config, book, grounded, options);
  console.info(
    `[Folio Continuity] grounded=${grounded.length}, verified=${conflicts.length}`
  );
  return { conflicts, chapterSummaries, contextStats: contCtx.contextStats };
}

export async function auditPlotThreadsAndTimeline(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<{
  threads: PlotThread[];
  chapterSummaries: IncomingChapterSummary[];
  contextStats: SmartContextResult;
}> {
  const ctx = buildSmartManuscriptContext(book);
  const sys = `${PLOT_SYSTEM_BASE}${buildSummaryCacheInstruction(ctx.fullTextChapters)}`;
  const output = await runAIText(
    config,
    'reasoning',
    sys,
    `${buildBookContextHeader(book)}\n\n${ctx.serialized}`,
    {
      jsonSchema: PLOT_SCHEMA,
      thinkingLevel: 'low',
      onProgress: options?.onProgress,
      signal: options?.signal
    }
  );
  const { threads, chapterSummaries } = parsePlotThreadsOutput(output);
  return { threads, chapterSummaries, contextStats: ctx };
}

/**
 * Smart Single-Chapter Line Editor (Polish Lens — works for both Fiction & Nonfiction).
 * Uses gemini-3.5-flash-lite (500 RPD free tier) with thinking_level: 'low' and Paragraph-ID grounding.
 */
export async function auditChapterPolishAI(
  config: AIConfig,
  book: BookProject,
  chapter: Chapter,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<PolishNote[]> {
  const isNonfiction = book.settings.bookType === 'nonfiction';
  const watchList =
    book.settings.watchWords.length > 0
      ? `\nAuthor's watch words to trim when overused: ${book.settings.watchWords.join(', ')}.`
      : '';

  const systemInstruction = isNonfiction
    ? `You are a sharp, voice-preserving nonfiction line editor polishing a single chapter.
Every paragraph is tagged with a coordinate like [C${chapter.number}.P0].
Identify ONLY the 3 to 6 highest-impact prose improvements (wordy/bureaucratic phrasing, buried lead, unclear transition, jargon without clarity, or weak verb).
Respect the author's tone and expertise.${watchList}
For each note, cite the exact paragraphId (e.g. "C${chapter.number}.P4") and a short 2-8 word verbatim matchText from that paragraph.
IMPORTANT: Only include "alternatives" if each option is an EXACT grammatical drop-in replacement for matchText (otherwise omit "alternatives").`
    : `You are a thoughtful, voice-preserving literary line editor polishing a single chapter of fiction.
Every paragraph is tagged with a coordinate like [C${chapter.number}.P0].
Identify ONLY the 3 to 6 highest-impact improvements in this chapter (awkward phrasing, telling instead of showing, unclear staging, flat dialogue beat, or a genuinely weak verb).
Respect the author's deliberate rhythm and voice—do NOT nitpick stylistic fragments or normal past-perfect verbs.${watchList}
For each note, cite the exact paragraphId (e.g. "C${chapter.number}.P4") and a short 2-8 word verbatim matchText from that paragraph.
IMPORTANT: Only include "alternatives" if each option is an EXACT grammatical drop-in replacement for matchText (otherwise omit "alternatives").`;

  const output = await runAIText(
    config,
    'fast',
    systemInstruction,
    `${buildBookContextHeader(book)}\nChapter ${chapter.number}: ${chapter.title}\n\n${formatIndexedChapterBody(chapter)}`,
    {
      jsonSchema: CHAPTER_POLISH_SCHEMA,
      thinkingLevel: 'low',
      onProgress: options?.onProgress,
      signal: options?.signal
    }
  );

  const parsed = parseJsonResponse<{
    notes?: Array<{
      category?: PolishNote['category'];
      title: string;
      description: string;
      paragraphId?: string;
      matchText: string;
      alternatives?: string[];
    }>;
  }>(output);

  const verified: PolishNote[] = [];
  for (const [idx, item] of (parsed.notes ?? []).entries()) {
    if (!item.matchText) continue;

    // Resolve by Paragraph ID first, then scan chapter paragraphs
    const byId = resolveParagraphById(book, item.paragraphId);
    let pIdx = -1;
    let groundedMatch: string | null = null;

    if (byId && byId.chapter.id === chapter.id) {
      pIdx = byId.paragraphIndex;
      groundedMatch = findGroundedPhrase(byId.text, item.matchText);
    }

    if (!groundedMatch) {
      for (let i = 0; i < chapter.paragraphs.length; i++) {
        const hit = findGroundedPhrase(chapter.paragraphs[i], item.matchText);
        if (hit) {
          pIdx = i;
          groundedMatch = hit;
          break;
        }
      }
    }

    if (pIdx === -1 || !groundedMatch) continue;
    verified.push({
      id: `pol-ai-${chapter.id}-${Date.now()}-${idx}`,
      chapterId: chapter.id,
      category: item.category ?? 'Cadence & Rhythm',
      title: item.title,
      description: item.description,
      matchText: groundedMatch,
      paragraphIndex: pIdx,
      alternatives: item.alternatives?.filter(Boolean).slice(0, 3),
      status: 'open'
    });
  }
  return verified;
}
