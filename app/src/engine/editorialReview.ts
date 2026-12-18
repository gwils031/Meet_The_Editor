import { jsonrepair } from 'jsonrepair';
import type {
  AIConfig,
  BookProject,
  EditorialReviewEvidence,
  EditorialReviewFinding,
  EditorialReviewReport,
  EditorialReviewSection,
  EditorialReviewStrength
} from '../types';
import { runAIText, type RunAIOptions } from './aiClient';
import {
  buildSmartManuscriptContext,
  formatIndexedChapterBody,
  resolveParagraphById
} from './chapterCache';

/**
 * Deterministic FNV-1a hash of the full manuscript (titles + paragraphs).
 * Used to detect when the author has edited the draft since the last Editorial Review.
 */
export function computeManuscriptHash(book: BookProject): string {
  const input = book.chapters
    .map((ch) => `${ch.number}:${ch.title}\n${ch.paragraphs.join('\n')}`)
    .join('\n---\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsNormalizedQuote(paragraphText: string, quote: string): boolean {
  const qNorm = normalizeForMatch(quote).replace(/^["']|["']$/g, '').trim();
  if (qNorm.length < 3) return false;
  const pNorm = normalizeForMatch(paragraphText);
  if (pNorm.includes(qNorm)) return true;

  // Fallback for multi-clause quotes joined by ellipsis
  const segments = qNorm
    .split(/\.{2,}|…/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  return segments.some((seg) => pNorm.includes(seg));
}

function verifyEvidenceAgainstBook(
  book: BookProject,
  rawEvidence: Array<{ chapterNumber?: number; paragraphId?: string; quote?: string }> | undefined
): EditorialReviewEvidence[] {
  if (!Array.isArray(rawEvidence)) return [];
  const grounded: EditorialReviewEvidence[] = [];

  for (const item of rawEvidence) {
    const quote = item?.quote?.trim();
    if (!quote) continue;

    // 1. Check exact cited paragraphId first
    const byId = resolveParagraphById(book, item.paragraphId);
    if (byId && containsNormalizedQuote(byId.text, quote)) {
      grounded.push({
        chapterNumber: byId.chapter.number,
        paragraphId: `C${byId.chapter.number}.P${byId.paragraphIndex}`,
        quote
      });
      continue;
    }

    // 2. Fall back to searching the cited chapter
    const targetChapterNum = Number(item.chapterNumber) || byId?.chapter.number;
    const ch = targetChapterNum
      ? book.chapters.find((c) => c.number === targetChapterNum)
      : undefined;
    if (!ch) continue;

    const matchIdx = ch.paragraphs.findIndex((p) => containsNormalizedQuote(p, quote));
    if (matchIdx !== -1) {
      grounded.push({
        chapterNumber: ch.number,
        paragraphId: `C${ch.number}.P${matchIdx}`,
        quote
      });
    }
  }

  return grounded;
}

function verifyStrengthQuote(
  book: BookProject,
  chapterNumber: number | undefined,
  paragraphId: string | undefined,
  quote: string | undefined
): { chapterNumber?: number; quote?: string } {
  const cleanQuote = quote?.trim();
  const byId = resolveParagraphById(book, paragraphId);
  const resolvedChNum = byId?.chapter.number ?? (chapterNumber ? Number(chapterNumber) : undefined);

  if (!cleanQuote) {
    return resolvedChNum ? { chapterNumber: resolvedChNum } : {};
  }

  if (byId && containsNormalizedQuote(byId.text, cleanQuote)) {
    return { chapterNumber: byId.chapter.number, quote: cleanQuote };
  }

  if (resolvedChNum) {
    const ch = book.chapters.find((c) => c.number === resolvedChNum);
    if (ch && ch.paragraphs.some((p) => containsNormalizedQuote(p, cleanQuote))) {
      return { chapterNumber: ch.number, quote: cleanQuote };
    }
  }

  return resolvedChNum ? { chapterNumber: resolvedChNum } : {};
}

function parseJsonResponse<T>(raw: string | null | undefined): T {
  if (!raw) throw new Error('Empty response from AI.');
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Extract outermost braces if extra prose wrapped the JSON
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    const slice =
      firstBrace !== -1
        ? lastBrace > firstBrace
          ? candidate.slice(firstBrace, lastBrace + 1)
          : candidate.slice(firstBrace)
        : candidate;
    try {
      return JSON.parse(slice) as T;
    } catch {
      const repaired = jsonrepair(slice);
      return JSON.parse(repaired) as T;
    }
  }
}

const EDITORIAL_REVIEW_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    overview: {
      type: 'string',
      description: '2-4 sentence candid, constructive senior developmental editor assessment of the manuscript.'
    },
    strengths: {
      type: 'array',
      description: '3-5 genuine strengths of the manuscript (atmosphere, core concept, voice, argument, structure).',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short 3-6 word headline of what works well.' },
          detail: { type: 'string', description: '1-2 sentences explaining why this strength resonates.' },
          chapterNumber: { type: 'integer', description: 'Chapter number exemplifying this strength.' },
          paragraphId: { type: 'string', description: 'Exact [Cx.Py] coordinate of supporting passage.' },
          quote: { type: 'string', description: 'Short verbatim quote copied directly from that paragraph.' }
        },
        required: ['title', 'detail']
      }
    },
    sections: {
      type: 'array',
      description: 'Five developmental editorial lens sections covering the full manuscript.',
      items: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            enum: [
              'logic-and-rules',
              'character-or-argument',
              'dialogue-and-voice',
              'structure-and-pacing',
              'ending-and-payoff'
            ],
            description: 'Stable key identifying the developmental lens.'
          },
          title: {
            type: 'string',
            description: 'Human-readable section heading tailored to fiction or nonfiction.'
          },
          findings: {
            type: 'array',
            description: '2-5 specific, actionable developmental findings in this lens.',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Concise 4-9 word summary of the editorial issue.' },
                severity: {
                  type: 'string',
                  enum: ['major', 'moderate', 'note'],
                  description: 'major for structural/logic gaps; moderate for pacing/voice friction; note for finer observations.'
                },
                detail: {
                  type: 'string',
                  description: 'Specific, editor-voice diagnosis explaining what is happening on the page and why it matters to readers.'
                },
                suggestion: {
                  type: 'string',
                  description: 'Concrete, actionable revision suggestion showing how the author can address it.'
                },
                chapters: {
                  type: 'array',
                  items: { type: 'integer' },
                  description: 'Chapter numbers where this pattern or gap appears.'
                },
                evidence: {
                  type: 'array',
                  description: '1-3 short verbatim quotes from the manuscript grounding this finding.',
                  items: {
                    type: 'object',
                    properties: {
                      chapterNumber: { type: 'integer', description: 'Chapter number of the quote.' },
                      paragraphId: { type: 'string', description: 'Exact coordinate like C2.P14.' },
                      quote: { type: 'string', description: 'Exact short verbatim phrase copied directly from that paragraph.' }
                    },
                    required: ['chapterNumber', 'paragraphId', 'quote']
                  }
                }
              },
              required: ['title', 'severity', 'detail', 'suggestion', 'chapters', 'evidence']
            }
          }
        },
        required: ['key', 'title', 'findings']
      }
    },
    priorities: {
      type: 'array',
      description: 'Top 5-8 ordered revision priorities from highest to lowest structural impact.',
      items: { type: 'string' }
    }
  },
  required: ['overview', 'strengths', 'sections', 'priorities']
};

function buildEditorialReviewPrompt(book: BookProject): { system: string; user: string } {
  const isNonfiction = book.settings.bookType === 'nonfiction';
  const lensSpec = isNonfiction
    ? `Cover these 5 lenses in "sections" using the exact keys:
1. key: "logic-and-rules" — title: "Logic, Evidence & Definitions": Flag unsupported claims, missing premises, undefined core terms, or assertions that contradict earlier claims without reconciliation.
2. key: "character-or-argument" — title: "Thesis & Argument Consistency": Flag thesis drift, shifting conclusions, underdeveloped counterarguments, or unclear framing across chapters.
3. key: "dialogue-and-voice" — title: "Voice, Clarity & Repetition": Flag repetitive phrasing, tonal whiplash, overly dense exposition, or examples/quotes that sound interchangeable.
4. key: "structure-and-pacing" — title: "Structure, Causality & Flow": Flag uneven chapter balance, transitions that don't earn the next chapter, buried key points, or redundant sections.
5. key: "ending-and-payoff" — title: "Conclusion & Payoff": Evaluate whether the ending delivers on the opening promise, answers the central question, and gives the reader clear closure.`
    : `Cover these 5 lenses in "sections" using the exact keys:
1. key: "logic-and-rules" — title: "Logic, World Rules & Paradoxes": Identify unexplained mechanics, missing causal rules, or unclear stakes. IMPORTANT EDITORIAL DISTINCTION: Deliberate contradictions or surreal/speculative paradoxes can be powerful literary devices, whereas unexplained contradictions look like authorial mistakes. Explicitly distinguish intentional paradoxes that need clearer internal rules from genuine unmotivated gaps.
2. key: "character-or-argument" — title: "Character Motivation & Arcs": Flag shifting goals, abrupt acceptance of extraordinary events, inconsistent allegiances, unclear antagonists, or flattened emotional reactions.
3. key: "dialogue-and-voice" — title: "Dialogue, Voice & Repetition": Flag repetitive Q&A evasiveness, characters sounding interchangeable, overused verbal tics/crutches, or exposition-heavy scenes.
4. key: "structure-and-pacing" — title: "Structure, Causality & Pacing": Evaluate whether scenes cause the next scene, whether turns/reveals arrive at the right structural beat, and whether chapters feel balanced.
5. key: "ending-and-payoff" — title: "Ending, Payoff & Closure": Evaluate whether the climax resolves the protagonist's opening objective, pays off major setups, and establishes what actually changed.`;

  const system = `You are a seasoned senior developmental book editor writing a candid, specific, and genuinely helpful Editorial Letter for an author.
Every full-text paragraph in the manuscript is tagged with a coordinate like [C1.P0], [C3.P12].

${lensSpec}

STRICT RULES:
- Base every observation strictly on the manuscript text. NEVER invent or paraphrase quotes — copy short verbatim phrases directly from the cited [Cx.Py] paragraph.
- Do NOT duplicate surface typos or minor line-level copyedits unless part of a macro pattern; focus on big-picture developmental craft, clarity, causality, and reader experience.
- Be specific, warm, and constructive—point out what works alongside what needs deeper structural revision.
- Return strictly valid RFC 8259 JSON matching the requested schema.`;

  const totalWords = book.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const manuscriptText =
    totalWords <= 35_000
      ? book.chapters
          .map(
            (ch) =>
              `=== CHAPTER ${ch.number}: ${ch.title} (${ch.dayLabel} | ${ch.location}) ===\n${formatIndexedChapterBody(ch)}`
          )
          .join('\n\n')
      : buildSmartManuscriptContext(book).serialized;

  const bibleCompact =
    book.entities.length > 0
      ? book.entities
          .slice(0, 35)
          .map((e) => `- ${e.name} (${e.category}): ${e.role}${e.summary ? ` — ${e.summary}` : ''}`)
          .join('\n')
      : '(None extracted yet)';

  const threadsCompact =
    book.plotThreads.length > 0
      ? book.plotThreads
          .slice(0, 20)
          .map((t) => `- ${t.title} [${t.status}, Ch. ${t.startChapter}->${t.endChapter}]: ${t.notes}`)
          .join('\n')
      : '(None mapped yet)';

  const worldNotes = book.settings.worldNotes?.trim()
    ? `\nAuthor's Context & World Rules: ${book.settings.worldNotes.trim()}`
    : '';

  const user = `Book: "${book.title}" | Type: ${isNonfiction ? 'Nonfiction' : 'Fiction'} (${book.genre || 'General'}) | POV: ${book.settings.pov} | Tense: ${book.settings.tense} | Words: ${totalWords.toLocaleString()}${worldNotes}

Reference Bible Summary:
${bibleCompact}

Tracked Plot / Theme Threads:
${threadsCompact}

Manuscript:
${manuscriptText}`;

  return { system, user };
}

interface RawReviewPayload {
  overview?: string;
  strengths?: Array<{
    title?: string;
    detail?: string;
    chapterNumber?: number;
    paragraphId?: string;
    quote?: string;
  }>;
  sections?: Array<{
    key?: string;
    title?: string;
    findings?: Array<{
      title?: string;
      severity?: string;
      detail?: string;
      suggestion?: string;
      chapters?: unknown;
      evidence?: Array<{ chapterNumber?: number; paragraphId?: string; quote?: string }>;
    }>;
  }>;
  priorities?: string[];
}

function normalizeChapters(raw: unknown, evidence: EditorialReviewEvidence[]): number[] {
  const nums = new Set<number>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'number' && Number.isFinite(item) && item > 0) nums.add(Math.round(item));
    }
  }
  for (const ev of evidence) {
    if (ev.chapterNumber > 0) nums.add(ev.chapterNumber);
  }
  return Array.from(nums).sort((a, b) => a - b);
}

/**
 * Runs a single-call developmental Editorial Review over the manuscript.
 * Always on-demand (never triggered automatically during background scans).
 */
export async function runEditorialReviewAI(
  config: AIConfig,
  book: BookProject,
  options?: Pick<RunAIOptions, 'onProgress' | 'signal'>
): Promise<EditorialReviewReport> {
  const { system, user } = buildEditorialReviewPrompt(book);
  const runOpts: RunAIOptions = {
    jsonSchema: EDITORIAL_REVIEW_SCHEMA,
    thinkingLevel: 'medium',
    onProgress: (ev) =>
      options?.onProgress?.({
        ...ev,
        note: ev.note ?? `Developmental Editorial Letter · ${ev.model}`
      }),
    signal: options?.signal
  };

  let raw = await runAIText(config, 'reasoning', system, user, runOpts);
  let parsed: RawReviewPayload;
  try {
    parsed = parseJsonResponse<RawReviewPayload>(raw);
  } catch (err) {
    if (options?.signal?.aborted) throw err;
    options?.onProgress?.({
      stage: 'fallback',
      model: config.reasoningModel,
      note: 'AI returned malformed JSON — retrying editorial letter cleanly…'
    });
    raw = await runAIText(
      config,
      'reasoning',
      `${system}\n\nCRITICAL: Return strictly valid RFC 8259 JSON. Escape interior double quotes as \\" or use single quotes inside strings.`,
      user,
      runOpts
    );
    parsed = parseJsonResponse<RawReviewPayload>(raw);
  }

  const strengths: EditorialReviewStrength[] = (parsed.strengths ?? [])
    .filter((s) => Boolean(s?.title?.trim() && s?.detail?.trim()))
    .map((s) => {
      const verified = verifyStrengthQuote(book, s.chapterNumber, s.paragraphId, s.quote);
      return {
        title: s.title!.trim(),
        detail: s.detail!.trim(),
        ...verified
      };
    });

  const sections: EditorialReviewSection[] = (parsed.sections ?? [])
    .filter((sec) => Boolean(sec?.title?.trim()))
    .map((sec, idx) => {
      const findings: EditorialReviewFinding[] = (sec.findings ?? [])
        .filter((f) => Boolean(f?.title?.trim() && f?.detail?.trim()))
        .map((f) => {
          const evidence = verifyEvidenceAgainstBook(book, f.evidence);
          const chapters = normalizeChapters(f.chapters, evidence);
          const sev: EditorialReviewFinding['severity'] =
            f.severity === 'major' || f.severity === 'moderate' ? f.severity : 'note';
          return {
            title: f.title!.trim(),
            severity: sev,
            detail: f.detail!.trim(),
            suggestion: f.suggestion?.trim() || '',
            chapters,
            evidence
          };
        })
        .filter((f) => f.chapters.length > 0 || f.evidence.length > 0 || f.detail.length > 0);

      return {
        key: sec.key?.trim() || `section-${idx + 1}`,
        title: sec.title!.trim(),
        findings
      };
    })
    .filter((sec) => sec.findings.length > 0);

  return {
    generatedAt: new Date().toISOString(),
    manuscriptHash: computeManuscriptHash(book),
    overview: parsed.overview?.trim() || 'Editorial review completed.',
    strengths,
    sections,
    priorities: (parsed.priorities ?? []).map((p) => p.trim()).filter(Boolean)
  };
}
