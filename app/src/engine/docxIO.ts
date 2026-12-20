import {
  AlignmentType,
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun
} from 'docx';
import { saveAs } from 'file-saver';
import mammoth from 'mammoth';
import type {
  BookProject,
  Chapter,
  ContinuityConflict,
  EditorialReviewReport,
  MechanicsAlert,
  PolishNote
} from '../types';

const CHAPTER_HEADING_RE = /^(chapter|ch\.?)\s+(\d+|[ivxlcdm]+)\s*[:.\-—]?\s*(.*)$/i;

function countWords(paragraphs: string[]): number {
  const joined = paragraphs.join(' ').trim();
  if (!joined) return 0;
  return joined.split(/\s+/).length;
}

/**
 * Converts inline **bold** and *italic* markers into real Word TextRuns.
 */
function parseInlineRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;

  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      runs.push(new TextRun({ text: text.slice(lastIndex, idx), font: 'Georgia', size: 24 }));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push(new TextRun({ text: token.slice(2, -2), bold: true, font: 'Georgia', size: 24 }));
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push(new TextRun({ text: token.slice(1, -1), italics: true, font: 'Georgia', size: 24 }));
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    runs.push(new TextRun({ text: text.slice(lastIndex), font: 'Georgia', size: 24 }));
  }

  return runs.length > 0 ? runs : [new TextRun({ text, font: 'Georgia', size: 24 })];
}

function htmlElementToInlineMarkdown(el: Element): string {
  let out = '';
  el.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as Element;
      const tag = child.tagName.toLowerCase();
      const inner = htmlElementToInlineMarkdown(child);
      if (!inner) return;
      if (tag === 'em' || tag === 'i') out += `*${inner}*`;
      else if (tag === 'strong' || tag === 'b') out += `**${inner}**`;
      else out += inner;
    }
  });
  return out;
}

/**
 * Parses a real .docx file into a structured BookProject split by headings / Chapter lines.
 */
export async function importDocxFile(file: File): Promise<BookProject> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });

  const parser = new DOMParser();
  const doc = parser.parseFromString(result.value, 'text/html');
  const nodes = Array.from(doc.body.children);

  const chapters: Chapter[] = [];
  let currentTitle = 'Opening';
  let currentParagraphs: string[] = [];

  const pushCurrentChapter = () => {
    const cleaned = currentParagraphs.map((p) => p.trim()).filter(Boolean);
    if (cleaned.length === 0 && chapters.length > 0) return;
    const num = chapters.length + 1;
    chapters.push({
      id: `ch-${Date.now()}-${num}`,
      number: num,
      title: currentTitle || `Chapter ${num}`,
      wordCount: countWords(cleaned),
      dayLabel: `Day ${num}`,
      location: 'Unset',
      paragraphs: cleaned.length > 0 ? cleaned : [''],
      alerts: { continuity: 0, mechanics: 0, polish: 0 }
    });
  };

  for (const el of nodes) {
    const text = (el.textContent ?? '').trim();
    if (!text) continue;

    const isHeading = el.tagName === 'H1' || el.tagName === 'H2';
    const chapterMatch = text.match(CHAPTER_HEADING_RE);

    if (isHeading || chapterMatch) {
      if (currentParagraphs.length > 0) {
        pushCurrentChapter();
        currentParagraphs = [];
      }
      if (chapterMatch) {
        currentTitle = chapterMatch[3]?.trim() || `Chapter ${chapterMatch[2]}`;
      } else {
        currentTitle = text;
      }
    } else {
      currentParagraphs.push(htmlElementToInlineMarkdown(el).trim());
    }
  }

  pushCurrentChapter();

  if (chapters.length === 0) {
    chapters.push({
      id: `ch-${Date.now()}-1`,
      number: 1,
      title: 'Chapter 1',
      wordCount: 0,
      dayLabel: 'Day 1',
      location: 'Unset',
      paragraphs: [''],
      alerts: { continuity: 0, mechanics: 0, polish: 0 }
    });
  }

  const baseTitle = file.name.replace(/\.docx$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Manuscript';
  const totalWords = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);

  return {
    id: `book-${Date.now()}`,
    title: baseTitle,
    subtitle: 'Imported from Word (.docx)',
    genre: 'Fiction',
    draftLabel: 'Draft 1',
    wordCount: totalWords,
    lastEdited: 'Imported just now',
    coverTone: 'slate',
    coverAccent: '#466885',
    chapters,
    entities: [],
    conflicts: [],
    mechanicsAlerts: [],
    polishNotes: [],
    plotThreads: [],
    settings: {
      pov: 'Third-Person Limited',
      tense: 'Past Tense',
      dialect: 'US English',
      dailyWordGoal: 1500,
      customDictionary: [],
      watchWords: ['just', 'suddenly', 'nodded', 'shrugged', 'felt']
    }
  };
}

/**
 * Exports a clean, standard-formatted manuscript .docx file.
 */
export async function exportCleanDocx(book: BookProject): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({
      text: book.title,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 }
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${book.draftLabel} · ${book.wordCount.toLocaleString()} words`,
          italics: true,
          color: '666666'
        })
      ],
      alignment: AlignmentType.CENTER,
      spacing: { after: 600 }
    })
  ];

  book.chapters.forEach((chapter, idx) => {
    children.push(
      new Paragraph({
        text: `Chapter ${chapter.number}: ${chapter.title}`,
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: idx > 0,
        spacing: { before: 240, after: 240 }
      })
    );

    for (const para of chapter.paragraphs) {
      const isSceneBreak = para.trim() === '* * *' || para.trim() === '***';
      children.push(
        new Paragraph({
          alignment: isSceneBreak ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { after: 180, line: 360 },
          children: isSceneBreak
            ? [new TextRun({ text: '* * *', font: 'Georgia', size: 24 })]
            : parseInlineRuns(para)
        })
      );
    }
  });

  const doc = new Document({
    sections: [{ children }]
  });

  const blob = await Packer.toBlob(doc);
  const safeName = book.title.replace(/[^a-z0-9\s-]/gi, '').trim().replace(/\s+/g, '_');
  saveAs(blob, `${safeName}_${book.draftLabel.replace(/\s+/g, '_')}.docx`);
}

/**
 * Exports a non-destructive .docx with native Word margin comments for open Continuity & Mechanics flags.
 */
/**
 * Exports an Annotated Editorial Copy (.docx) with real native Microsoft Word
 * Margin Comments for every open Continuity conflict, Grammar Check alert,
 * and Style/Polish note — supporting multiple comments per paragraph while
 * preserving bold/italic formatting.
 */
export async function exportAnnotatedDocx(
  book: BookProject,
  liveMechanicsByChapter: Map<string, MechanicsAlert[]>,
  livePolishByChapter?: Map<string, PolishNote[]>
): Promise<number> {
  const comments: {
    id: number;
    author: string;
    date: Date;
    children: Paragraph[];
  }[] = [];

  let nextCommentId = 1;
  const children: Paragraph[] = [
    new Paragraph({
      text: `${book.title} — Editorial Audit Copy`,
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 400 }
    })
  ];

  book.chapters.forEach((chapter, idx) => {
    children.push(
      new Paragraph({
        text: `Chapter ${chapter.number}: ${chapter.title}`,
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: idx > 0,
        spacing: { before: 240, after: 240 }
      })
    );

    const chapterConflicts: ContinuityConflict[] = book.conflicts.filter(
      (c) => c.chapterId === chapter.id && c.status === 'open'
    );
    const chapterMechanics: MechanicsAlert[] = (liveMechanicsByChapter.get(chapter.id) ?? []).filter(
      (m) => m.status === 'open'
    );
    const chapterPolish: PolishNote[] = (
      livePolishByChapter?.get(chapter.id) ??
      book.polishNotes.filter((p) => p.chapterId === chapter.id)
    ).filter((p) => p.status === 'open');

    const usedIds = new Set<string>();

    chapter.paragraphs.forEach((para, pIdx) => {
      interface PendingCommentSpan {
        start: number;
        end: number;
        body: string;
      }

      const rawSpans: PendingCommentSpan[] = [];

      for (const c of chapterConflicts) {
        if (usedIds.has(c.id) || !c.currentPhrase) continue;
        const pos = para.indexOf(c.currentPhrase);
        if (pos !== -1) {
          usedIds.add(c.id);
          rawSpans.push({
            start: pos,
            end: pos + c.currentPhrase.length,
            body: `[Continuity · ${c.shortLabel}] ${c.summary} (Ch. ${c.earlierChapterNumber}: "${c.earlierPhrase}")`
          });
        }
      }

      for (const m of chapterMechanics) {
        if (usedIds.has(m.id) || !m.matchText) continue;
        if (m.paragraphIndex !== undefined && m.paragraphIndex !== pIdx) continue;
        const pos = para.indexOf(m.matchText);
        if (pos !== -1) {
          usedIds.add(m.id);
          rawSpans.push({
            start: pos,
            end: pos + m.matchText.length,
            body: `[Grammar · ${m.category}] ${m.title} — ${m.description}`
          });
        }
      }

      for (const p of chapterPolish) {
        if (usedIds.has(p.id) || !p.matchText || p.paragraphIndex !== pIdx) continue;
        const pos = para.indexOf(p.matchText);
        if (pos !== -1) {
          usedIds.add(p.id);
          const alts = p.alternatives?.length ? ` Suggestions: ${p.alternatives.join(' / ')}` : '';
          rawSpans.push({
            start: pos,
            end: pos + p.matchText.length,
            body: `[Style · ${p.category}] ${p.title} — ${p.description}${alts}`
          });
        }
      }

      // Sort by start position, then longest first; keep all non-overlapping spans
      rawSpans.sort((a, b) => a.start - b.start || b.end - a.end);
      const spans: PendingCommentSpan[] = [];
      let cursor = 0;
      for (const sp of rawSpans) {
        if (sp.start >= cursor) {
          spans.push(sp);
          cursor = sp.end;
        }
      }

      if (spans.length === 0) {
        children.push(
          new Paragraph({
            spacing: { after: 180, line: 360 },
            children: parseInlineRuns(para)
          })
        );
        return;
      }

      const paraChildren: (TextRun | CommentRangeStart | CommentRangeEnd | CommentReference)[] = [];
      let pos = 0;

      for (const sp of spans) {
        if (sp.start > pos) {
          paraChildren.push(...parseInlineRuns(para.slice(pos, sp.start)));
        }
        const commentId = nextCommentId++;
        comments.push({
          id: commentId,
          author: 'Alle Editor',
          date: new Date(),
          children: [new Paragraph({ text: sp.body })]
        });
        paraChildren.push(
          new CommentRangeStart(commentId),
          ...parseInlineRuns(para.slice(sp.start, sp.end)),
          new CommentRangeEnd(commentId),
          new CommentReference(commentId)
        );
        pos = sp.end;
      }

      if (pos < para.length) {
        paraChildren.push(...parseInlineRuns(para.slice(pos)));
      }

      children.push(
        new Paragraph({
          spacing: { after: 180, line: 360 },
          children: paraChildren
        })
      );
    });
  });

  const doc = new Document({
    comments: { children: comments },
    sections: [{ children }]
  });

  const blob = await Packer.toBlob(doc);
  const safeName = book.title.replace(/[^a-z0-9\s-]/gi, '').trim().replace(/\s+/g, '_');
  saveAs(blob, `${safeName}_Annotated_Audit.docx`);
  return comments.length;
}

/**
 * Exports the Developmental Editorial Letter as a clean Markdown document.
 */
export function exportEditorialLetterMarkdown(book: BookProject, review: EditorialReviewReport): void {
  const lines: string[] = [
    `# Editorial Letter: ${book.title}`,
    `Generated: ${new Date(review.generatedAt).toLocaleString()}`,
    '',
    '## Overall Assessment',
    review.overview,
    ''
  ];

  if (review.strengths.length > 0) {
    lines.push('## What’s Working', '');
    for (const s of review.strengths) {
      const ch = s.chapterNumber ? ` (Ch. ${s.chapterNumber})` : '';
      lines.push(`### ${s.title}${ch}`, s.detail);
      if (s.quote) lines.push(`> “${s.quote}”`);
      lines.push('');
    }
  }

  for (const section of review.sections) {
    lines.push(`## ${section.title}`, '');
    section.findings.forEach((f, idx) => {
      const statusTag = f.addressed ? ' [Addressed]' : '';
      lines.push(`### ${idx + 1}. ${f.title} (${f.severity.toUpperCase()})${statusTag}`);
      lines.push('', f.detail);
      if (f.whyItMatters) lines.push('', `**Why it matters:** ${f.whyItMatters}`);
      const steps = f.howToFix && f.howToFix.length > 0 ? f.howToFix : f.suggestion ? [f.suggestion] : [];
      if (steps.length > 0) {
        lines.push('', '**How to fix:**');
        steps.forEach((step, sIdx) => lines.push(`${sIdx + 1}. ${step}`));
      }
      if (f.evidence.length > 0) {
        lines.push('', '**Evidence:**');
        for (const ev of f.evidence) {
          lines.push(`- ${ev.paragraphId || `Ch. ${ev.chapterNumber}`}: “${ev.quote}”`);
        }
      }
      lines.push('');
    });
  }

  if (review.chapterNotes && review.chapterNotes.length > 0) {
    lines.push('## Chapter-by-Chapter Arc', '');
    for (const cn of review.chapterNotes) {
      lines.push(`### Chapter ${cn.chapterNumber} — ${cn.roleInArc}`);
      lines.push(cn.assessment);
      if (cn.keyFix) lines.push(`**Highest-leverage fix:** ${cn.keyFix}`);
      lines.push('');
    }
  }

  if (review.priorities.length > 0) {
    lines.push('## Revision Priorities', '');
    const addressedSet = new Set(review.addressedPriorities ?? []);
    review.priorities.forEach((p, idx) => {
      const clean = p.replace(/^\s*\d+[.)]\s+/, '').trim();
      const check = addressedSet.has(idx) ? 'x' : ' ';
      lines.push(`${idx + 1}. [${check}] ${clean}`);
    });
    lines.push('');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const safeName = book.title.replace(/[<>:"/\\|?*]+/g, '').trim() || 'Book';
  saveAs(blob, `${safeName} - Editorial Letter.md`);
}

/**
 * Exports the Story Bible & Standing Style Rules as a portable Markdown Style Sheet.
 */
export function exportStoryBibleMarkdown(book: BookProject): void {
  const lines: string[] = [
    `# ${book.title} — Story Bible & Style Sheet`,
    '',
    `- **Draft:** ${book.draftLabel}`,
    `- **POV:** ${book.settings.pov}`,
    `- **Tense:** ${book.settings.tense}`,
    `- **Spelling Standard:** ${book.settings.dialect}`,
    `- **Custom Dictionary:** ${book.settings.customDictionary.join(', ') || 'None'}`,
    ''
  ];

  const categories: { id: 'characters' | 'locations' | 'items-lore'; label: string }[] = [
    { id: 'characters', label: 'Characters' },
    { id: 'locations', label: 'Locations' },
    { id: 'items-lore', label: 'Items & Lore' }
  ];

  for (const cat of categories) {
    const items = book.entities.filter((e) => e.category === cat.id);
    if (items.length === 0) continue;
    lines.push(`## ${cat.label}`, '');
    for (const ent of items) {
      lines.push(`### ${ent.name}`);
      lines.push(`*${ent.role}*`, '');
      lines.push(ent.summary, '');
      for (const t of ent.traits) {
        lines.push(`- **${t.label}:** ${t.value}`);
      }
      if (ent.carryoverState) {
        lines.push(`- **Current State:** ${ent.carryoverState}`);
      }
      lines.push('');
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const safeName = book.title.replace(/[^a-z0-9\s-]/gi, '').trim().replace(/\s+/g, '_');
  saveAs(blob, `${safeName}_Style_Sheet.md`);
}
