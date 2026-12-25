import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { BookProject, Chapter } from '../types';
import { parseEpubArrayBuffer } from './epubIO';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const SUPPORTED_IMPORT_ACCEPT = '.docx,.epub,.pdf,.txt,.md,.rtf,.html,.htm';
export const SUPPORTED_IMPORT_EXTENSIONS = ['docx', 'epub', 'pdf', 'txt', 'md', 'rtf', 'html', 'htm'];

const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';

const CHAPTER_HEADING_RE = new RegExp(
  `^(?:chapter|ch\\.?)\\s+(\\d+|[ivxlcdm]+|(?:${NUMBER_WORDS})(?:[\\s-](?:${NUMBER_WORDS}))?)\\s*[:.\\-—]?\\s*(.*)$`,
  'i'
);

const SPECIAL_CHAPTER_RE = /^(prologue|epilogue|interlude|afterword|introduction)\s*[:.\-—]?\s*(.*)$/i;
const PAGE_NUMBER_ONLY_RE = /^\d{1,4}$/;
const END_MARKER_RE = /^[—\-–\s]*end[—\-–\s]*$/i;

function countWords(paragraphs: string[]): number {
  const joined = paragraphs.join(' ').trim();
  if (!joined) return 0;
  return joined.split(/\s+/).length;
}

function toCleanTitleCase(str: string): string {
  const trimmed = str.replace(/[*_`]+/g, '').trim();
  if (!trimmed) return '';
  // If it's ALL CAPS (e.g. "THE HOUSE THAT COUNTED"), convert to graceful Title Case
  if (trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)) {
    const minor = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'and', 'or', 'but', 'after', 'with']);
    return trimmed
      .toLowerCase()
      .split(/\s+/)
      .map((w, idx) => (idx === 0 || !minor.has(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  return trimmed;
}

interface ParsedBlock {
  text: string;
  isHeading?: boolean;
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

function splitBlocksIntoChapters(blocks: ParsedBlock[], fallbackTitle: string): {
  detectedBookTitle: string;
  detectedSubtitle: string;
  chapters: Chapter[];
} {
  const cleaned = blocks
    .map((b) => ({ ...b, text: b.text.replace(/\s+/g, ' ').trim() }))
    .filter((b) => b.text.length > 0 && !PAGE_NUMBER_ONLY_RE.test(b.text) && !END_MARKER_RE.test(b.text));

  let detectedBookTitle = fallbackTitle;
  let detectedSubtitle = 'Imported Manuscript';

  // Detect front-matter title page before the first chapter heading
  const firstChapterIdx = cleaned.findIndex(
    (b) =>
      CHAPTER_HEADING_RE.test(b.text) ||
      SPECIAL_CHAPTER_RE.test(b.text) ||
      (b.isHeading && /^chapter\b/i.test(b.text))
  );

  let startIndex = 0;
  if (firstChapterIdx > 0 && firstChapterIdx <= 4) {
    const frontMatter = cleaned.slice(0, firstChapterIdx).map((b) => b.text);
    if (frontMatter[0] && frontMatter[0].length <= 90) {
      detectedBookTitle = toCleanTitleCase(frontMatter[0]);
    }
    if (frontMatter[1] && frontMatter[1].length <= 120) {
      detectedSubtitle = frontMatter[1];
    }
    startIndex = firstChapterIdx;
  }

  const chapters: Chapter[] = [];
  let currentTitle = 'Chapter 1';
  let currentParagraphs: string[] = [];

  const pushChapter = () => {
    const paras = currentParagraphs.map((p) => p.trim()).filter(Boolean);
    if (paras.length === 0 && chapters.length > 0) return;
    const num = chapters.length + 1;
    chapters.push({
      id: `ch-${Date.now()}-${num}`,
      number: num,
      title: toCleanTitleCase(currentTitle) || `Chapter ${num}`,
      wordCount: countWords(paras),
      dayLabel: `Day ${num}`,
      location: 'Unset',
      paragraphs: paras.length > 0 ? paras : [''],
      alerts: { continuity: 0, mechanics: 0, polish: 0 }
    });
  };

  for (let i = startIndex; i < cleaned.length; i++) {
    const block = cleaned[i];
    const text = block.text;

    const chMatch = text.match(CHAPTER_HEADING_RE);
    const specialMatch = text.match(SPECIAL_CHAPTER_RE);
    const isExplicitHeading = Boolean(block.isHeading && text.length <= 100);

    if (chMatch || specialMatch || isExplicitHeading) {
      if (currentParagraphs.length > 0) {
        pushChapter();
        currentParagraphs = [];
      }

      if (chMatch) {
        const inlineSubtitle = chMatch[2]?.trim();
        if (inlineSubtitle) {
          currentTitle = inlineSubtitle;
        } else {
          // Check for a two-line heading (e.g., "CHAPTER ONE" followed by "THE HOUSE THAT COUNTED")
          const next = cleaned[i + 1];
          const nextLooksLikeSubtitle =
            next &&
            next.text.length <= 75 &&
            !CHAPTER_HEADING_RE.test(next.text) &&
            !SPECIAL_CHAPTER_RE.test(next.text) &&
            !/[.!?]$/.test(next.text) &&
            (next.isHeading || next.text === next.text.toUpperCase() || next.text.split(/\s+/).length <= 8);

          if (nextLooksLikeSubtitle) {
            currentTitle = next.text;
            i++; // consume subtitle line
          } else {
            currentTitle = `Chapter ${chMatch[1]}`;
          }
        }
      } else if (specialMatch) {
        currentTitle = specialMatch[2]?.trim()
          ? `${specialMatch[1]}: ${specialMatch[2].trim()}`
          : specialMatch[1];
      } else {
        currentTitle = text.replace(/^#+\s*/, '');
      }
    } else {
      currentParagraphs.push(text);
    }
  }

  pushChapter();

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

  return { detectedBookTitle, detectedSubtitle, chapters };
}

async function parseDocxToBlocks(file: File): Promise<ParsedBlock[]> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const doc = new DOMParser().parseFromString(result.value, 'text/html');
  const blocks: ParsedBlock[] = [];
  for (const el of Array.from(doc.body.children)) {
    const tag = el.tagName.toUpperCase();
    const isHeading = tag === 'H1' || tag === 'H2' || tag === 'H3';
    const text = isHeading
      ? (el.textContent ?? '').trim()
      : htmlElementToInlineMarkdown(el).trim();
    if (text) blocks.push({ text, isHeading });
  }
  return blocks;
}

async function parsePdfToBlocks(file: File): Promise<ParsedBlock[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const blocks: ParsedBlock[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();

    // Group PDF text items into visual lines using their Y coordinate
    interface PdfLine {
      y: number;
      x: number;
      fontSize: number;
      text: string;
    }
    const lines: PdfLine[] = [];

    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      if (!str.trim()) continue;
      const transform = rawItem.transform as number[];
      const x = transform[4] ?? 0;
      const y = Math.round(transform[5] ?? 0);
      const fontSize = Math.abs(transform[0] || transform[3] || 12);

      const existing = lines.find((l) => Math.abs(l.y - y) <= 3);
      if (existing) {
        existing.text += (existing.text.endsWith('-') || str.startsWith(' ') ? '' : ' ') + str;
      } else {
        lines.push({ y, x, fontSize, text: str });
      }
    }

    // Sort top-to-bottom (higher Y is higher on a PDF page)
    lines.sort((a, b) => b.y - a.y);

    // Determine normal left margin for paragraph indentation detection
    const bodyXs = lines.map((l) => Math.round(l.x)).filter((x) => x > 30 && x < 180);
    const minLeftMargin = bodyXs.length > 0 ? Math.min(...bodyXs) : 72;

    let paraBuf = '';
    let prevY: number | null = null;
    let prevFontSize = 12;

    const flushPara = (isHeading = false) => {
      const cleaned = paraBuf.replace(/\s+/g, ' ').trim();
      if (cleaned && !PAGE_NUMBER_ONLY_RE.test(cleaned) && !END_MARKER_RE.test(cleaned)) {
        blocks.push({ text: cleaned, isHeading });
      }
      paraBuf = '';
    };

    for (const line of lines) {
      const trimmed = line.text.trim();
      if (!trimmed || PAGE_NUMBER_ONLY_RE.test(trimmed)) continue;

      const isHeadingLine =
        CHAPTER_HEADING_RE.test(trimmed) ||
        SPECIAL_CHAPTER_RE.test(trimmed) ||
        line.fontSize >= 14.5;

      const verticalGap = prevY !== null ? prevY - line.y : 0;
      const isIndentedStart = line.x - minLeftMargin >= 14;
      const isNewParagraph =
        isHeadingLine ||
        prevY === null ||
        verticalGap > Math.max(prevFontSize * 1.55, 19) ||
        isIndentedStart;

      if (isHeadingLine) {
        flushPara(false);
        blocks.push({ text: trimmed, isHeading: true });
        prevY = line.y;
        prevFontSize = line.fontSize;
        continue;
      }

      if (isNewParagraph && paraBuf) {
        flushPara(false);
      }

      if (paraBuf) {
        // Rejoin hyphenated line breaks cleanly
        if (paraBuf.endsWith('-') && /^[a-z]/.test(trimmed)) {
          paraBuf = paraBuf.slice(0, -1) + trimmed;
        } else {
          paraBuf += ' ' + trimmed;
        }
      } else {
        paraBuf = trimmed;
      }

      prevY = line.y;
      prevFontSize = line.fontSize;
    }

    flushPara(false);
    // Yield periodically on large PDFs so the browser stays responsive
    if (p % 5 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return blocks;
}

function parsePlainOrMarkdownToBlocks(rawText: string): ParsedBlock[] {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const chunks = normalized.split(/\n{2,}/);
  const blocks: ParsedBlock[] = [];

  for (const chunk of chunks) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    // Handle two-line chapter headings inside the same blank-line block
    if (lines.length === 2 && CHAPTER_HEADING_RE.test(lines[0])) {
      blocks.push({ text: lines[0], isHeading: true });
      blocks.push({ text: lines[1], isHeading: true });
      continue;
    }

    const joined = lines.join(' ');
    const isMdHeading = /^#{1,3}\s+/.test(joined);
    blocks.push({
      text: isMdHeading ? joined.replace(/^#{1,3}\s+/, '') : joined,
      isHeading: isMdHeading || CHAPTER_HEADING_RE.test(joined)
    });
  }
  return blocks;
}

function parseRtfToBlocks(rawRtf: string): ParsedBlock[] {
  // Lightweight RTF-to-plain-text converter preserving paragraph breaks (\par)
  const text = rawRtf
    .replace(/\{\\fonttbl[\s\S]*?\}/g, '')
    .replace(/\{\\colortbl[\s\S]*?\}/g, '')
    .replace(/\{\\stylesheet[\s\S]*?\}/g, '')
    .replace(/\\par[d]?/g, '\n\n')
    .replace(/\\line/g, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => String.fromCharCode(Number(code) & 0xffff))
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');

  return parsePlainOrMarkdownToBlocks(text);
}

function parseHtmlToBlocks(rawHtml: string): ParsedBlock[] {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const blocks: ParsedBlock[] = [];
  const elements = doc.body.querySelectorAll('h1, h2, h3, p, blockquote, div');
  const visited = new Set<Element>();

  elements.forEach((el) => {
    if (el.tagName === 'DIV' && el.querySelector('p, h1, h2, h3')) return;
    if (visited.has(el)) return;
    visited.add(el);
    const tag = el.tagName.toUpperCase();
    const isHeading = tag === 'H1' || tag === 'H2' || tag === 'H3';
    const text = isHeading
      ? (el.textContent ?? '').trim()
      : htmlElementToInlineMarkdown(el).trim();
    if (text) blocks.push({ text, isHeading });
  });

  return blocks.length > 0 ? blocks : parsePlainOrMarkdownToBlocks(doc.body.textContent ?? '');
}

/**
 * Universal Manuscript Importer: supports .docx, .epub, .pdf, .txt, .md, .rtf, and .html/.htm.
 */
export async function importManuscriptFile(file: File): Promise<BookProject> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const fallbackTitle = toCleanTitleCase(
    file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported Manuscript'
  );

  let detectedBookTitle = fallbackTitle;
  let detectedSubtitle = 'Imported Manuscript';
  let chapters: Chapter[] = [];

  if (ext === 'epub') {
    const parsed = await parseEpubArrayBuffer(await file.arrayBuffer(), fallbackTitle);
    detectedBookTitle = parsed.detectedBookTitle;
    detectedSubtitle = parsed.detectedSubtitle;
    chapters = parsed.chapters;
  } else {
    let blocks: ParsedBlock[] = [];
    if (ext === 'docx') {
      blocks = await parseDocxToBlocks(file);
    } else if (ext === 'pdf') {
      blocks = await parsePdfToBlocks(file);
    } else if (ext === 'rtf') {
      blocks = parseRtfToBlocks(await file.text());
    } else if (ext === 'html' || ext === 'htm') {
      blocks = parseHtmlToBlocks(await file.text());
    } else if (ext === 'txt' || ext === 'md') {
      blocks = parsePlainOrMarkdownToBlocks(await file.text());
    } else {
      throw new Error(`Unsupported file type (.${ext}). Try .docx, .epub, .pdf, .md, .txt, .rtf, or .html.`);
    }

    const split = splitBlocksIntoChapters(blocks, fallbackTitle);
    detectedBookTitle = split.detectedBookTitle;
    detectedSubtitle = split.detectedSubtitle;
    chapters = split.chapters;
  }

  const totalWords = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);

  return {
    id: `book-${Date.now()}`,
    title: detectedBookTitle,
    subtitle: detectedSubtitle,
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
      watchWords: ['just', 'suddenly', 'nodded', 'shrugged', 'felt', 'seemed']
    }
  };
}
