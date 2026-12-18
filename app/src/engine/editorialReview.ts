import { jsonrepair } from 'jsonrepair';
import type {
  AIConfig,
  BookProject,
  EditorialReviewChapterNote,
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
      description:
        'A substantive 2-3 paragraph (separated by \\n\\n) senior developmental editor opening letter: what makes the premise/book compelling, a candid diagnosis of where the draft currently breaks down, and the core structural shift needed in revision.'
    },
    strengths: {
      type: 'array',
      description:
        'Substantive strengths of the manuscript worth preserving in revision (scale count dynamically to genuine strengths).',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short 3-7 word headline of what works well.' },
          detail: {
            type: 'string',
            description: '2-3 sentences explaining specifically how this element works and why to protect it during rewrites.'
          },
          chapterNumber: { type: 'integer', description: 'Chapter number exemplifying this strength.' },
          paragraphId: { type: 'string', description: 'Exact [Cx.Py] coordinate of supporting passage.' },
          quote: { type: 'string', description: 'Short verbatim quote copied directly from that paragraph.' }
        },
        required: ['title', 'detail']
      }
    },
    sections: {
      type: 'array',
      description:
        'Five developmental editorial lens sections covering the full manuscript. Scale finding count dynamically based on real issues present; omit filler when a lens has no real issues.',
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
            description:
              'Real, substantive developmental findings in this lens. Include as many genuine issues as exist (0 if clean; do not pad or truncate significant issues).',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Concise 4-10 word summary of the editorial issue.' },
                severity: {
                  type: 'string',
                  enum: ['major', 'moderate', 'note'],
                  description: 'major for structural/logic gaps; moderate for pacing/voice friction; note for finer developmental observations.'
                },
                detail: {
                  type: 'string',
                  description:
                    'Thorough 2-4 sentence editor diagnosis explaining specifically what is happening on the page, where it breaks down, and which chapters/beats are affected.'
                },
                whyItMatters: {
                  type: 'string',
                  description:
                    '1-2 sentences explaining how this hurts reader comprehension, tension, trust, or emotional/intellectual payoff.'
                },
                howToFix: {
                  type: 'array',
                  items: { type: 'string' },
                  description:
                    '2-3 concrete, step-by-step revision actions telling the writer specifically what scene, beat, rule, or clarification to add, cut, or reshape.'
                },
                suggestion: {
                  type: 'string',
                  description: 'Concise 1-line summary of the primary revision step.'
                },
                chapters: {
                  type: 'array',
                  items: { type: 'integer' },
                  description: 'Chapter numbers where this pattern or gap appears.'
                },
                evidence: {
                  type: 'array',
                  description: '1-4 short verbatim quotes from the manuscript grounding this finding.',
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
              required: [
                'title',
                'severity',
                'detail',
                'whyItMatters',
                'howToFix',
                'suggestion',
                'chapters',
                'evidence'
              ]
            }
          }
        },
        required: ['key', 'title', 'findings']
      }
    },
    chapterNotes: {
      type: 'array',
      description: 'Chapter-by-chapter structural breakdown covering every chapter in the manuscript.',
      items: {
        type: 'object',
        properties: {
          chapterNumber: { type: 'integer', description: 'Exact chapter number.' },
          roleInArc: {
            type: 'string',
            description: 'Concise 4-8 word summary of what structural job this chapter does in the book.'
          },
          assessment: {
            type: 'string',
            description: '1-3 sentence candid evaluation of whether the chapter fulfills that job effectively.'
          },
          keyFix: {
            type: 'string',
            description: 'The single highest-leverage structural revision to make in this chapter.'
          }
        },
        required: ['chapterNumber', 'roleInArc', 'assessment', 'keyFix']
      }
    },
    priorities: {
      type: 'array',
      description:
        'Ordered revision roadmap (highest structural impact first), telling the author the exact sequence of big-picture passes to tackle.',
      items: { type: 'string' }
    }
  },
  required: ['overview', 'strengths', 'sections', 'chapterNotes', 'priorities']
};

function describeBookScale(totalWords: number, chapterCount: number): string {
  if (totalWords < 15_000) {
    return `Short / Novella-scale manuscript (${totalWords.toLocaleString()} words across ${chapterCount} chapter${chapterCount === 1 ? '' : 's'})`;
  }
  if (totalWords <= 50_000) {
    return `Standard-length manuscript (${totalWords.toLocaleString()} words across ${chapterCount} chapters)`;
  }
  return `Full-length book (${totalWords.toLocaleString()} words across ${chapterCount} chapters)`;
}

function buildEditorialReviewPrompt(book: BookProject): { system: string; user: string } {
  const isNonfiction = book.settings.bookType === 'nonfiction';
  const totalWords = book.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const scaleNote = describeBookScale(totalWords, book.chapters.length);

  const lensSpec = isNonfiction
    ? `Cover these 5 lenses in "sections" using the exact keys:
1. key: "logic-and-rules" — title: "Logic, Evidence & Definitions": Flag unsupported claims, missing premises, undefined core terms, or assertions that contradict earlier claims without reconciliation.
2. key: "character-or-argument" — title: "Thesis & Argument Consistency": Flag thesis drift, shifting conclusions, underdeveloped counterarguments, or unclear framing across chapters.
3. key: "dialogue-and-voice" — title: "Voice, Clarity & Repetition": Flag repetitive phrasing, tonal whiplash, overly dense exposition, or examples/quotes that sound interchangeable.
4. key: "structure-and-pacing" — title: "Structure, Causality & Flow": Flag uneven chapter balance, transitions that don't earn the next chapter, buried key points, or redundant sections.
5. key: "ending-and-payoff" — title: "Conclusion & Payoff": Evaluate whether the ending delivers on the opening promise, answers the central question, and gives the reader clear closure.`
    : `Cover these 5 lenses in "sections" using the exact keys:
1. key: "logic-and-rules" — title: "Logic, World Rules & Paradoxes": Identify unexplained mechanics, missing causal rules, unmotivated object/location logic, or unclear stakes. IMPORTANT EDITORIAL DISTINCTION: Deliberate contradictions or surreal/speculative paradoxes can be powerful literary devices, whereas unexplained contradictions read like authorial mistakes. Explicitly distinguish intentional paradoxes that need clearer internal rules from genuine gaps.
2. key: "character-or-argument" — title: "Character Motivation & Arcs": Flag shifting goals, abrupt acceptance of extraordinary events, inconsistent allegiances, unclear antagonists, interchangeable voices, or flattened emotional reactions.
3. key: "dialogue-and-voice" — title: "Dialogue, Voice & Repetition": Flag repetitive Q&A evasiveness, cryptic riddle-speak loops, characters sounding interchangeable, overused verbal tics/phrases, or exposition-heavy scenes.
4. key: "structure-and-pacing" — title: "Structure, Causality & Pacing": Evaluate whether scenes cause the next scene (rather than episodic weirdness), whether reveals arrive at the right beat, whether early setups pay off, and whether chapters feel balanced.
5. key: "ending-and-payoff" — title: "Ending, Payoff & Closure": Be candid about whether the climax mechanism actually makes causal sense, whether the protagonist's opening question is resolved, and whether the ending earns its final note.`;

  const system = `You are a veteran senior developmental editor at a major publishing house writing a thorough, actionable Editorial Letter for a writer about to revise their draft.
Every full-text paragraph in the manuscript is tagged with [Cx.Py].
Manuscript scale: ${scaleNote}.

${lensSpec}

PROFESSIONAL STANDARDS (CRITICAL):
1. **Dynamic Depth & Honest Scope:** Scale the number and depth of your findings naturally to the actual complexity and problems in THIS manuscript. Never artificially pad empty praise or invent fake issues just to fill slots—AND never truncate a complex manuscript down to 1-2 superficial notes per section when there are 4-6 real structural, causal, or character problems to unpack.
2. **Zero Filler / Anti-Sycophancy:** NEVER create a finding whose message is "No changes needed" or "Everything works here." Praise belongs in "strengths" and "overview". Every item inside "sections[].findings" MUST be a real problem or opportunity for strengthening the manuscript. If a lens truly has zero issues, return "findings": [] for that section.
3. **Actionable Revision Coaching:** An author should be able to open their manuscript and know *exactly* what to rewrite after reading your note. For every finding:
   - Write a rigorous 2-4 sentence "detail" diagnosing what is happening on the page.
   - Write "whyItMatters" explaining the impact on reader comprehension, tension, or payoff.
   - Write 2-3 concrete "howToFix" steps naming specific scenes, beats, rules, or chapters to add, merge, cut, or clarify—avoid vague advice like "tighten pacing" or "deepen character".
4. **Chapter-by-Chapter Breakdown:** Include one entry in "chapterNotes" for EVERY chapter in the manuscript (Ch. 1 through Ch. ${book.chapters.length}), naming its structural job, candidly assessing how well it works, and naming the single highest-leverage fix.
5. **Strict Grounding:** NEVER invent or paraphrase quotes. Copy exact short verbatim phrases directly from the cited [Cx.Py] paragraph.
6. Return strictly valid RFC 8259 JSON matching the requested schema.`;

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
          .slice(0, 40)
          .map((e) => `- ${e.name} (${e.category}): ${e.role}${e.summary ? ` — ${e.summary}` : ''}`)
          .join('\n')
      : '(None extracted yet)';

  const threadsCompact =
    book.plotThreads.length > 0
      ? book.plotThreads
          .slice(0, 25)
          .map((t) => `- ${t.title} [${t.status}, Ch. ${t.startChapter}->${t.endChapter}]: ${t.notes}`)
          .join('\n')
      : '(None mapped yet)';

  const worldNotes = book.settings.worldNotes?.trim()
    ? `\nAuthor's Context & World Rules: ${book.settings.worldNotes.trim()}`
    : '';

  const user = `Book: "${book.title}" | Type: ${isNonfiction ? 'Nonfiction' : 'Fiction'} (${book.genre || 'General'}) | POV: ${book.settings.pov} | Tense: ${book.settings.tense} | Scale: ${scaleNote}${worldNotes}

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
      whyItMatters?: string;
      howToFix?: unknown;
      suggestion?: string;
      chapters?: unknown;
      evidence?: Array<{ chapterNumber?: number; paragraphId?: string; quote?: string }>;
    }>;
  }>;
  chapterNotes?: Array<{
    chapterNumber?: number;
    roleInArc?: string;
    assessment?: string;
    keyFix?: string;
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
    thinkingLevel: 'high',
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
      const sectionKey = sec.key?.trim() || `section-${idx + 1}`;
      const findings: EditorialReviewFinding[] = (sec.findings ?? [])
        .filter((f) => Boolean(f?.title?.trim() && f?.detail?.trim()))
        // Guard against filler "No changes needed" findings
        .filter((f) => !/^\s*no changes needed/i.test(f.suggestion ?? ''))
        .map((f, fIdx) => {
          const evidence = verifyEvidenceAgainstBook(book, f.evidence);
          const chapters = normalizeChapters(f.chapters, evidence);
          const sev: EditorialReviewFinding['severity'] =
            f.severity === 'major' || f.severity === 'moderate' ? f.severity : 'note';
          const howToFix = Array.isArray(f.howToFix)
            ? f.howToFix.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
            : [];
          return {
            id: `finding-${sectionKey}-${fIdx}`,
            title: f.title!.trim(),
            severity: sev,
            detail: f.detail!.trim(),
            whyItMatters: f.whyItMatters?.trim() || undefined,
            howToFix: howToFix.length > 0 ? howToFix : undefined,
            suggestion: f.suggestion?.trim() || howToFix[0] || '',
            chapters,
            evidence,
            addressed: false
          };
        })
        .filter((f) => f.chapters.length > 0 || f.evidence.length > 0 || f.detail.length > 0);

      return {
        key: sectionKey,
        title: sec.title!.trim(),
        findings
      };
    })
    .filter((sec) => sec.findings.length > 0);

  const chapterNotes: EditorialReviewChapterNote[] = (parsed.chapterNotes ?? [])
    .filter(
      (cn) =>
        typeof cn?.chapterNumber === 'number' &&
        Number.isFinite(cn.chapterNumber) &&
        Boolean(cn.roleInArc?.trim() || cn.assessment?.trim())
    )
    .map((cn) => ({
      chapterNumber: Math.round(cn.chapterNumber!),
      roleInArc: cn.roleInArc?.trim() || '',
      assessment: cn.assessment?.trim() || '',
      keyFix: cn.keyFix?.trim() || ''
    }))
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  return {
    generatedAt: new Date().toISOString(),
    manuscriptHash: computeManuscriptHash(book),
    overview: parsed.overview?.trim() || 'Editorial review completed.',
    strengths,
    sections,
    chapterNotes: chapterNotes.length > 0 ? chapterNotes : undefined,
    priorities: (parsed.priorities ?? [])
      .map((p) => p.replace(/^\s*\d+[.)]\s+/, '').trim())
      .filter(Boolean),
    addressedPriorities: []
  };
}
