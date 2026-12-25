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
  applyChapterSummariesToBook,
  buildSmartManuscriptContext,
  formatIndexedChapterBody,
  isChapterCacheValid,
  resolveParagraphById,
  type IncomingChapterSummary,
  type SmartContextResult
} from './chapterCache';
import {
  buildChronologyIndex,
  buildModifiedObjectIndex,
  buildRecurringPropIndex
} from './suspectIndex';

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
      '[Alle AI] JSON parse & jsonrepair failed:',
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
    console.warn('[Alle AI] Malformed JSON on first attempt, retrying once:', parseErr);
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
    name: { type: 'string', description: 'Canonical name of the character, person, location, organization, object, or concept.' },
    aliases: { type: 'array', items: { type: 'string' }, description: 'Short names, titles, or alternate references used in the text.' },
    category: { type: 'string', enum: ['characters', 'locations', 'items-lore'], description: 'characters (people), locations (places/orgs), or items-lore (objects/concepts/events).' },
    role: { type: 'string', description: 'Concise 3-7 word role or significance.' },
    summary: { type: 'string', description: '1-2 sentence factual summary grounded strictly in the manuscript.' },
    traits: {
      type: 'array',
      description: 'Key verifiable physical, biographical, or factual traits.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          value: { type: 'string' }
        },
        required: ['label', 'value']
      }
    },
    carryoverState: { type: 'string', description: 'Latest known status, location, or inventory state.' },
    knowledgeNotes: { type: 'string', description: 'Key fact or secret they know or do not know yet.' },
    chaptersPresent: { type: 'array', items: { type: 'integer' }, description: 'List of chapter numbers where this entity appears or is referenced.' },
    mentions: {
      type: 'array',
      description: '1-3 grounded verbatim quotes from the text.',
      items: {
        type: 'object',
        properties: {
          chapterNumber: { type: 'integer' },
          paragraphId: { type: 'string', description: 'Exact coordinate like C1.P4.' },
          quote: { type: 'string', description: 'Short verbatim quote from that paragraph.' }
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
    title: { type: 'string', description: 'Concise name of the plot arc, unresolved setup, Chekhov gun, or nonfiction theme.' },
    status: {
      type: 'string',
      enum: ['open', 'active', 'resolved', 'setup'],
      description: 'ONLY use "resolved" when the manuscript explicitly explains, settles, or pays off the thread on the page. Ambiguous endings, unexplained mysteries, or reappearing elements without explanation MUST remain "open" or "setup".'
    },
    statusText: { type: 'string', description: '1-line status citing setup chapter and latest chapter.' },
    startChapter: { type: 'integer' },
    endChapter: { type: 'integer' },
    category: {
      type: 'string',
      enum: ["Chekhov's Guns", 'Unresolved Subplots', 'Resolved', 'Suspense / Pacing'],
      description: 'Use "Chekhov\'s Guns" for concrete dropped objects/clues/deadlines, "Unresolved Subplots" for unanswered mysteries/arcs, "Resolved" ONLY for explicitly concluded threads, and "Suspense / Pacing" for structural tension threads.'
    },
    notes: { type: 'string', description: '1-sentence editorial note on payoff, gap, or development.' }
  },
  required: ['title', 'status', 'statusText', 'startChapter', 'endChapter', 'category', 'notes']
};

const CONFLICT_SCHEMA = {
  type: 'object',
  properties: {
    entityName: { type: 'string', description: 'Name of the affected person, object, location, or concept.' },
    title: { type: 'string', description: 'Short descriptive headline of the discrepancy.' },
    shortLabel: { type: 'string', description: '2-3 word label (e.g., Date Mismatch, Material Drift, Inventory Slip).' },
    severity: {
      type: 'string',
      enum: ['must-check', 'note'],
      description: 'must-check for unacknowledged accidental slips (physical, prop, inventory, trait, or date/number errors); note for unexplained paradoxes or contradictions noticed by characters without an established cause or rule.'
    },
    chapterNumber: { type: 'integer', description: 'Chapter number of the later conflicting passage.' },
    currentParagraphId: { type: 'string', description: 'Exact [Cx.Py] coordinate of the later passage (e.g. C5.P210). Never guess P0.' },
    currentPhrase: { type: 'string', description: 'Exact 2-8 word verbatim phrase copied directly from currentParagraphId.' },
    earlierChapterNumber: { type: 'integer', description: 'Chapter number of the earlier established passage.' },
    earlierParagraphId: { type: 'string', description: 'Exact [Cx.Py] coordinate of the earlier passage (e.g. C3.P77). Never guess P0.' },
    earlierPhrase: { type: 'string', description: 'Exact 2-8 word verbatim phrase copied directly from earlierParagraphId.' },
    isNarratorAcknowledged: {
      type: 'boolean',
      description: 'True ONLY if the manuscript explicitly EXPLAINS the logical cause or rule behind the change (never true merely because a character reacts with shock or says it is impossible).'
    },
    whyUnintentional: { type: 'string', description: '1-sentence proof that this is a concrete discrepancy rather than a macro plot premise.' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    summary: { type: 'string', description: 'Calm, concise 1-sentence editor note explaining the discrepancy.' }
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

const CONTINUITY_TIMELINE_SYSTEM = `You are a specialist book fact-checker and chronology editor performing an EXHAUSTIVE TIMELINE, DATES, AGES & NUMBERS AUDIT (fiction or nonfiction, checking BOTH cross-chapter AND within-chapter).
Every paragraph is tagged with [Cx.Py]. You are also given an auto-extracted CHRONOLOGY & NUMERIC INDEX listing every explicit year, date, clock time, age, and numbered item in the book.

YOUR ONLY FOCUS: Cross-check EVERY entry in the Chronology Index against every other entry AND the full text—from Chapter 1 all the way through the FINAL chapter. Do NOT stop after finding 2 or 3 items!
Look for:
1. Impossible chronology: e.g., an event, document, or birth dated AFTER or BEFORE it could physically occur relative to other established dates.
2. Birth-year / age / elapsed-time math contradictions and conflicting birth years or dates for the same person across chapters.
3. Time-of-day, day-of-week, or sequence contradictions (e.g., narrator or phone states one day/clock time while another passage states a conflicting day/time).
4. Unreconciled numeric, headcount, room-number, or statistic/figure shifts across chapters that silently increment or change without an explicit explanation.
5. Vital-status contradictions (e.g., a character explicitly established as dead or buried later appearing and interacting physically without an explicit explanation or rule).

TWO-TIER SEVERITY RULE (CRITICAL):
- Flag EVERY concrete contradiction above UNLESS the manuscript explicitly explains the logical cause or mechanism behind it.
- A character reacting with confusion or saying "that's impossible" does NOT explain a contradiction — still flag it!
- Assign severity: "must-check" for unacknowledged accidental date/age/number/timeline slips.
- Assign severity: "note" for unexplained paradoxes or contradictions noticed by characters where no underlying rule or cause is established.

Be exhaustive—return EVERY concrete timeline/date/number/vital-status discrepancy you find across ALL chapters (up to 15).
Cite exact [Cx.Py] paragraph IDs ("earlierParagraphId", "currentParagraphId") and short 2-8 word EXACT verbatim phrases ("earlierPhrase", "currentPhrase") from those paragraphs.`;

const CONTINUITY_PHYSICAL_SYSTEM = `You are a specialist continuity copyeditor performing an EXHAUSTIVE PROPS, PHYSICAL DETAILS, SPATIAL & INVENTORY AUDIT (fiction or nonfiction, checking BOTH cross-chapter AND within-chapter).
Every paragraph is tagged with [Cx.Py]. You are given TWO auto-extracted ledgers:
- MODIFIED-OBJECT INDEX: recurring nouns that appear with different material, color, or state descriptors across the book.
- RECURRING PROP & HANDLING LEDGER: recurring portable objects and every chapter/paragraph where they are picked up, left behind, pocketed, placed, or used.

YOUR ONLY FOCUS: Inspect EVERY entry in BOTH ledgers AND track physical objects, fixed architectural features, locations, character traits, and item inventory from Chapter 1 all the way through the FINAL chapter. Do NOT stop after Chapter 1!
Look for:
1. Prop / object material, color, lettering, or physical detail drift (e.g., an object described as metal or white in an earlier chapter later described as wooden or gold without explanation).
2. Fixed architectural / spatial contradictions (e.g., a structure established with no windows later having characters walk to a window, or a fixed feature of Location A appearing in Location B without explanation).
3. Inventory & container teleportation / staging slips: audit the RECURRING PROP & HANDLING LEDGER closely for an object left behind or placed in Location/Container A silently appearing inside a bag, pocket, or another location in a later chapter with NO transfer or pickup in between, OR using a device established as broken/disconnected without explanation.
4. Character physical trait drift (e.g., facial hair, scars, eye color), name/signage spelling contradictions, or nonfiction terminology/definition contradictions.

TWO-TIER SEVERITY RULE (CRITICAL):
- Flag EVERY concrete physical, trait, spatial, or inventory contradiction above UNLESS the manuscript explicitly explains how it changed.
- Assign severity: "must-check" for silent/unacknowledged slips (including accidental trait, lettering, prop, window/feature, or bag/pocket inventory contradictions).
- Assign severity: "note" for unexplained physical/object paradoxes noticed by characters where no underlying rule is established.

Be exhaustive—return EVERY concrete physical/spatial/inventory discrepancy you find across ALL chapters through the final chapter (up to 15).
Cite exact [Cx.Py] paragraph IDs ("earlierParagraphId", "currentParagraphId") and short 2-8 word EXACT verbatim phrases ("earlierPhrase", "currentPhrase") from those paragraphs.`;

const STORY_BIBLE_AND_PLOT_SYSTEM_BASE = `You are a meticulous developmental and copyeditor building a COMPREHENSIVE Reference Bible and Thread Map from a manuscript (fiction or nonfiction).
Every full-text paragraph is tagged with [Cx.Py]. Unchanged chapters may appear as [CACHED SUMMARY] digests. You are also given an auto-extracted RECURRING PROP INDEX listing portable objects and items that appear across multiple chapters.

1. "entities" (BE THOROUGH — do NOT stop at 3 or 4 entries! Aim for 12-26 entries on a multi-chapter manuscript):
   - "characters": Extract EVERY recurring or speaking character (fiction) or key person/subject/historical figure (nonfiction), including notable minor figures (e.g., clerks, lawyers, antagonists, specialists).
   - "locations": Extract EVERY distinct named setting, building, town, or landmark (fiction) or city/institution/organization (nonfiction).
   - "items-lore": Cross-check the RECURRING PROP INDEX and extract EVERY recurring physical prop, key, document, photograph, light source, vessel/tool, or core world-rule/event (fiction) OR core concept, term, framework, or primary source (nonfiction). Aim for 6-12 items-lore entries on a multi-chapter manuscript — NEVER stop at 3!
   - Include accurate chaptersPresent, concise traits, and grounded mentions.

2. "plotThreads" (BE THOROUGH — map 8-16 concrete threads):
   - Include ALL major plot arcs, mysteries, and character arcs (fiction) or core arguments and case studies (nonfiction).
   - STRICT RULE ON "resolved": NEVER mark a thread status as "resolved" (or category "Resolved") just because it reappears in the final chapter or ends ambiguously! ONLY use "resolved" when the manuscript explicitly explains, settles, or delivers a concrete on-page payoff. If a mystery, fate, or object's rules remain ambiguous or unexplained at the end, keep it "open" under "Unresolved Subplots" (or "Chekhov's Guns").
   - EXPLICITLY hunt for dropped objects, unexplained dates/deadlines, unrecovered items, unanswered promises/warnings, and unpaid setups ("Chekhov's Guns" or "Unresolved Subplots") so the author never accidentally drops a thread!`;

const PLOT_SYSTEM_BASE = `You are a developmental book editor mapping narrative arcs, setups/Chekhov's guns, and subplots (fiction) OR recurring themes, arguments, and case studies (nonfiction) across chapters.
Return 8-16 concrete threads grounded in the manuscript with accurate startChapter, endChapter, status, and category.
- STRICT RULE ON "resolved": NEVER mark a thread status as "resolved" (or category "Resolved") merely because it reappears near the end or concludes ambiguously. Only mark "resolved" when explicitly explained or settled on the page.
- Actively hunt for concrete dropped setups, objects, deadlines, unrecovered items, and unanswered promises under "Chekhov's Guns" and "Unresolved Subplots".`;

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
      prompt: `${CONTINUITY_TIMELINE_SYSTEM}\n\n${CONTINUITY_PHYSICAL_SYSTEM}\n\nReturn ONLY valid JSON matching { conflicts }.\n\n---\nStory Bible Canon:\n${bibleSummary || '(None yet)'}\n\nManuscript:\n${ctx.serialized}`,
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
 * when the book fits comfortably in a small token budget (<= 15,000 words).
 * Above 15,000 words, uses Smart Cache hybrid context (compact chapter summaries +
 * verbatim canon quotes + zero-token suspect indexes) to cut token usage by ~80-90%.
 */
function buildContinuityManuscriptContext(book: BookProject): {
  serialized: string;
  usedFullText: boolean;
  contextStats: SmartContextResult;
} {
  const smartCtx = buildSmartManuscriptContext(book);
  const totalWords = book.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  if (totalWords <= 15_000) {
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

async function runParallelContinuityCritics(
  config: AIConfig,
  book: BookProject,
  entitiesPool: StoryBibleEntity[],
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>,
  stageLabel = 'Continuity Critic'
): Promise<{ conflicts: ContinuityConflict[]; contextStats: SmartContextResult }> {
  const header = buildBookContextHeader(book);
  const bibleSummary = entitiesPool
    .slice(0, 40)
    .map(
      (e) =>
        `- ${e.name} (${e.category}): ${e.traits.map((t) => `${t.label}=${t.value}`).join(', ') || e.role}`
    )
    .join('\n');

  const contCtx = buildContinuityManuscriptContext(book);
  const chronologyIndex = buildChronologyIndex(book);
  const modifiedObjectIndex = buildModifiedObjectIndex(book);
  const recurringPropIndex = buildRecurringPropIndex(book);

  const timelinePrompt = `${header}\n\nCHRONOLOGY & NUMERIC INDEX (Auto-Extracted):\n${chronologyIndex}\n\nReference Bible Fact Ledger:\n${bibleSummary || '(None yet)'}\n\nManuscript (with [Cx.Py] Paragraph IDs):\n${contCtx.serialized}`;

  const physicalPrompt = `${header}\n\nMODIFIED-OBJECT & PROP INDEX (Auto-Extracted):\n${modifiedObjectIndex}\n\nRECURRING PROP & HANDLING LEDGER (Auto-Extracted):\n${recurringPropIndex}\n\nReference Bible Fact Ledger:\n${bibleSummary || '(None yet)'}\n\nManuscript (with [Cx.Py] Paragraph IDs):\n${contCtx.serialized}`;

  const continuityThinking: 'medium' | 'high' = contCtx.usedFullText ? 'high' : 'medium';

  // Run 2 focused specialist critics in parallel on the 500-RPD / 15-RPM tier
  // Pass A: Chronology, dates, ages, and numbers (with deterministic Chronology Index)
  // Pass B: Props, physical details, spatial continuity, and inventory/staging (with deterministic Modified-Object Index)
  const [timelineRes, physicalRes] = await Promise.all([
    runAndParseJson<{ conflicts?: RawConflict[] }>(
      config,
      'fast',
      CONTINUITY_TIMELINE_SYSTEM,
      timelinePrompt,
      {
        jsonSchema: CONTINUITY_SCHEMA,
        thinkingLevel: continuityThinking,
        onProgress: (ev) =>
          options?.onProgress?.({
            ...ev,
            note: ev.note ?? `${stageLabel} (Timeline & Physical Checks) · ${ev.model}`
          }),
        signal: options?.signal
      }
    ).catch((err) => {
      if (options?.signal?.aborted) throw err;
      console.warn('[Alle Continuity] Timeline pass failed:', err);
      return { conflicts: [] as RawConflict[] };
    }),
    runAndParseJson<{ conflicts?: RawConflict[] }>(
      config,
      'fast',
      CONTINUITY_PHYSICAL_SYSTEM,
      physicalPrompt,
      {
        jsonSchema: CONTINUITY_SCHEMA,
        thinkingLevel: continuityThinking,
        signal: options?.signal
      }
    ).catch((err) => {
      if (options?.signal?.aborted) throw err;
      console.warn('[Alle Continuity] Physical pass failed:', err);
      return { conflicts: [] as RawConflict[] };
    })
  ]);

  const rawCombined = [...(timelineRes.conflicts ?? []), ...(physicalRes.conflicts ?? [])];
  const groundedAll = mapRawConflicts(rawCombined, book, entitiesPool);

  // Deduplicate overlapping findings from the two passes by fingerprint
  const seenFp = new Set<string>();
  const deduped: ContinuityConflict[] = [];
  for (const c of groundedAll) {
    const fp = c.fingerprint ?? `${c.earlierChapterNumber}:${c.earlierPhrase}->${c.chapterNumber}:${c.currentPhrase}`;
    if (seenFp.has(fp)) continue;
    seenFp.add(fp);
    deduped.push(c);
  }

  const verified = await filterConflictsWithDecisionVerifier(config, book, deduped, options);
  console.info(
    `[Alle Continuity] raw=${rawCombined.length} (timeline=${timelineRes.conflicts?.length ?? 0}, physical=${physicalRes.conflicts?.length ?? 0}), grounded=${deduped.length}, verified=${verified.length}`
  );
  return { conflicts: verified, contextStats: contCtx.contextStats };
}

const CHUNK_WORD_THRESHOLD = 18_000;
const MAX_WORDS_PER_CHUNK = 14_000;

function groupChaptersIntoChunks(chapters: Chapter[], maxWords = MAX_WORDS_PER_CHUNK): Chapter[][] {
  const chunks: Chapter[][] = [];
  let current: Chapter[] = [];
  let currentWords = 0;

  for (const ch of chapters) {
    const w = Math.max(1, ch.wordCount);
    if (current.length > 0 && currentWords + w > maxWords) {
      chunks.push(current);
      current = [ch];
      currentWords = w;
    } else {
      current.push(ch);
      currentWords += w;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function mergeChunkEntities(
  existing: StoryBibleEntity[],
  incoming: StoryBibleEntity[]
): StoryBibleEntity[] {
  const byName = new Map(existing.map((e) => [e.name.toLowerCase().trim(), e]));
  for (const inc of incoming) {
    const key = inc.name.toLowerCase().trim();
    const prev = byName.get(key);
    if (!prev) {
      byName.set(key, inc);
      continue;
    }
    const traitMap = new Map(prev.traits.map((t) => [t.label.toLowerCase().trim(), t]));
    for (const t of inc.traits) {
      const tk = t.label.toLowerCase().trim();
      if (!traitMap.has(tk)) traitMap.set(tk, t);
    }
    const mentionKeys = new Set(prev.mentions.map((m) => `${m.chapterNumber}:${m.quote}`));
    const mergedMentions = [...prev.mentions];
    for (const m of inc.mentions) {
      const mk = `${m.chapterNumber}:${m.quote}`;
      if (!mentionKeys.has(mk)) {
        mentionKeys.add(mk);
        mergedMentions.push(m);
      }
    }
    byName.set(key, {
      ...prev,
      aliases: Array.from(new Set([...prev.aliases, ...inc.aliases])),
      summary: prev.summary || inc.summary,
      carryoverState: inc.carryoverState || prev.carryoverState,
      knowledgeNotes: inc.knowledgeNotes || prev.knowledgeNotes,
      chaptersPresent: Array.from(
        new Set([...prev.chaptersPresent, ...inc.chaptersPresent])
      ).sort((a, b) => a - b),
      traits: Array.from(traitMap.values()),
      mentions: mergedMentions.slice(0, 12)
    });
  }
  return Array.from(byName.values());
}

/**
 * Industry-standard 2-Stage Manuscript Scan (+ Chunked Map-Reduce for Large Books + Cached Stage 2):
 * - Stage 1 (Fast, gemini-3.5-flash-lite): Extracts Reference Bible + Plot/Theme Threads + Chapter Summaries.
 *   For large manuscripts (>18k uncached words), automatically chunks into ~14k-word windows with a rolling
 *   entity registry so output JSON never truncates and every chapter is read in full at most once.
 * - Stage 2 (Parallel Specialist Critics): Applies Stage 1's fresh chapter summaries BEFORE running so
 *   large books use compact summaries + verbatim canon quotes + zero-token suspect indexes (~80-90% fewer tokens).
 */
export async function runFullManuscriptScan(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<FullManuscriptScanResult> {
  const header = buildBookContextHeader(book);
  const ctx = buildSmartManuscriptContext(book);
  const recurringPropIndex = buildRecurringPropIndex(book);

  const uncachedChapters = book.chapters.filter((ch) => !isChapterCacheValid(ch));
  const uncachedWords = uncachedChapters.reduce((sum, ch) => sum + ch.wordCount, 0);

  let entities: StoryBibleEntity[] = [];
  let plotThreads: PlotThread[] = [];
  let chapterSummaries: IncomingChapterSummary[] = [];

  if (uncachedWords > CHUNK_WORD_THRESHOLD && uncachedChapters.length > 1) {
    // Chunked rolling Map-Reduce for large manuscripts
    const chunks = groupChaptersIntoChunks(uncachedChapters, MAX_WORDS_PER_CHUNK);
    const seenThreadTitles = new Set<string>();

    for (let idx = 0; idx < chunks.length; idx++) {
      if (options?.signal?.aborted) throw new Error('Scan cancelled.');
      // Yield briefly to keep UI responsive between chunks
      if (idx > 0) await new Promise<void>((r) => setTimeout(r, 0));

      const chunk = chunks[idx];
      const chRange =
        chunk.length === 1
          ? `Ch. ${chunk[0].number}`
          : `Ch. ${chunk[0].number}–${chunk[chunk.length - 1].number}`;
      const chunkNumbers = chunk.map((c) => c.number);
      const chunkBody = chunk
        .map(
          (ch) =>
            `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) ===\n${formatIndexedChapterBody(ch)}`
        )
        .join('\n\n');

      const rollingEntities = [...book.entities, ...entities]
        .slice(0, 40)
        .map((e) => `- ${e.name} (${e.category}): ${e.role || e.summary.slice(0, 80)}`)
        .join('\n');

      const chunkSys = `${STORY_BIBLE_AND_PLOT_SYSTEM_BASE}${buildSummaryCacheInstruction(chunkNumbers)}`;
      const chunkPrompt = `${header}\n\nALREADY KNOWN ENTITIES (Reuse these exact names if they reappear):\n${rollingEntities || '(None yet)'}\n\nMANUSCRIPT CHUNK ${idx + 1}/${chunks.length} (${chRange}):\n${chunkBody}`;

      const parsed = await runAndParseJson<{
        entities?: RawEntity[];
        plotThreads?: RawPlotThread[];
        chapterSummaries?: IncomingChapterSummary[];
      }>(config, 'fast', chunkSys, chunkPrompt, {
        jsonSchema: STORY_BIBLE_AND_PLOT_SCHEMA,
        thinkingLevel: 'low',
        onProgress: (ev) =>
          options?.onProgress?.({
            ...ev,
            note:
              ev.note ??
              `Stage 1/2 (Chunk ${idx + 1}/${chunks.length} · ${chRange}) · ${ev.model}`
          }),
        signal: options?.signal
      });

      entities = mergeChunkEntities(entities, mapRawEntities(parsed.entities, book));
      for (const th of mapRawPlotThreads(parsed.plotThreads)) {
        const key = th.title.toLowerCase().trim();
        if (!seenThreadTitles.has(key)) {
          seenThreadTitles.add(key);
          plotThreads.push(th);
        }
      }
      if (parsed.chapterSummaries?.length) {
        chapterSummaries.push(...parsed.chapterSummaries);
      }
    }
  } else {
    // Single-pass Stage 1 for small/medium or mostly-cached manuscripts
    const stage1Sys = `${STORY_BIBLE_AND_PLOT_SYSTEM_BASE}${buildSummaryCacheInstruction(ctx.fullTextChapters)}`;
    const stage1Parsed = await runAndParseJson<{
      entities?: RawEntity[];
      plotThreads?: RawPlotThread[];
      chapterSummaries?: IncomingChapterSummary[];
    }>(
      config,
      'fast',
      stage1Sys,
      `${header}\n\nRECURRING PROP INDEX (Auto-Extracted):\n${recurringPropIndex}\n\n${ctx.serialized}`,
      {
        jsonSchema: STORY_BIBLE_AND_PLOT_SCHEMA,
        thinkingLevel: 'medium',
        onProgress: (ev) =>
          options?.onProgress?.({
            ...ev,
            note: ev.note ?? `Stage 1/2 (Reference Bible & Threads) · ${ev.model}`
          }),
        signal: options?.signal
      }
    );

    entities = mapRawEntities(stage1Parsed.entities, book);
    plotThreads = mapRawPlotThreads(stage1Parsed.plotThreads);
    chapterSummaries = stage1Parsed.chapterSummaries ?? [];
  }

  // Apply Stage 1's newly generated chapter summaries BEFORE Stage 2 runs so large books
  // don't re-send 100% of the full manuscript twice to the Continuity Critics!
  const { chapters: cachedChapters } = applyChapterSummariesToBook(book, chapterSummaries);
  const bookWithFreshCache: BookProject = { ...book, chapters: cachedChapters };

  // Stage 2: Parallel Specialist Continuity Critics (Timeline/Math + Props/Spatial/Inventory)
  const combinedEntities = mergeChunkEntities(book.entities, entities);
  const { conflicts } = await runParallelContinuityCritics(
    config,
    bookWithFreshCache,
    combinedEntities,
    options,
    'Stage 2/2'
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
  const { conflicts, contextStats } = await runParallelContinuityCritics(
    config,
    book,
    book.entities,
    options,
    'Continuity Audit'
  );
  return { conflicts, chapterSummaries: [], contextStats };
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
Identify ONLY the 3 to 7 highest-impact prose improvements:
- Accidental narrative tense slips against the manuscript's established tense (${book.settings.tense}) outside direct quotes.
- Wordy/bureaucratic phrasing, buried lead, unclear transition, jargon without clarity, or weak verb.
Respect the author's tone and expertise.${watchList}
For each note, cite the exact paragraphId (e.g. "C${chapter.number}.P4") and a short 2-8 word verbatim matchText from that paragraph.
IMPORTANT: Only include "alternatives" if each option is an EXACT grammatical drop-in replacement for matchText (otherwise omit "alternatives").`
    : `You are a thoughtful, voice-preserving literary line editor polishing a single chapter of fiction.
Every paragraph is tagged with a coordinate like [C${chapter.number}.P0].
Identify ONLY the 3 to 7 highest-impact improvements in this chapter:
- Accidental narrative tense slips against the manuscript's established tense (${book.settings.tense}) outside dialogue, or accidental POV slips / head-hopping against ${book.settings.pov}.
- Awkward phrasing, telling instead of showing, unclear staging, flat dialogue beat, or a genuinely weak verb.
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
