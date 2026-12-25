import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import type { BookProject, Chapter } from '../types';

const CHAPTER_HEADING_RE =
  /^(?:chapter|ch\.?)\s+(\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s*[:.\-—]?\s*(.*)$/i;

function countWords(paragraphs: string[]): number {
  const joined = paragraphs.join(' ').trim();
  if (!joined) return 0;
  return joined.split(/\s+/).length;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMarkdownToXhtml(text: string): string {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let out = '';
  let lastIndex = 0;

  for (const match of text.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out += escapeXml(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      out += `<strong>${escapeXml(token.slice(2, -2))}</strong>`;
    } else if (token.startsWith('*') && token.endsWith('*')) {
      out += `<em>${escapeXml(token.slice(1, -1))}</em>`;
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    out += escapeXml(text.slice(lastIndex));
  }

  return out;
}

function htmlElementToInlineMarkdown(el: Element): string {
  let out = '';
  el.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent ?? '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as Element;
      const tag = child.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'nav') return;
      if (tag === 'br') {
        out += ' ';
        return;
      }
      const inner = htmlElementToInlineMarkdown(child);
      if (!inner) return;
      if (tag === 'em' || tag === 'i') out += `*${inner}*`;
      else if (tag === 'strong' || tag === 'b') out += `**${inner}**`;
      else out += inner;
    }
  });
  return out;
}

function resolveZipPath(baseDir: string, relativeHref: string): string {
  const cleanHref = relativeHref.split('#')[0].split('?')[0];
  let decoded = cleanHref;
  try {
    decoded = decodeURIComponent(cleanHref);
  } catch {
    // Keep original if malformed URI encoding
  }
  const combined = baseDir ? `${baseDir}/${decoded}` : decoded;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function cleanChapterHeading(rawHeading: string): string {
  const trimmed = rawHeading.replace(/\s+/g, ' ').trim();
  const match = trimmed.match(CHAPTER_HEADING_RE);
  if (match && match[2]?.trim()) {
    return match[2].trim();
  }
  return trimmed;
}

function extractSectionsFromHtml(
  rawHtml: string,
  fallbackTitle: string
): Array<{ title: string; paragraphs: string[] }> {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('script, style, nav').forEach((el) => el.remove());

  const elements = Array.from(doc.body.querySelectorAll('h1, h2, h3, p, blockquote, div'));
  const sections: Array<{ title: string; paragraphs: string[] }> = [];
  let currentTitle = fallbackTitle;
  let currentParas: string[] = [];

  for (const el of elements) {
    const tag = el.tagName.toUpperCase();
    if (tag === 'DIV' && el.querySelector('p, h1, h2, h3, blockquote, div')) continue;
    if (el.closest('blockquote') && tag !== 'BLOCKQUOTE') continue;

    const isHeading = tag === 'H1' || tag === 'H2' || tag === 'H3';
    const rawText = isHeading
      ? (el.textContent ?? '').replace(/\s+/g, ' ').trim()
      : htmlElementToInlineMarkdown(el).replace(/\s+/g, ' ').trim();

    if (!rawText) continue;

    if (isHeading && rawText.length <= 120) {
      if (currentParas.length > 0) {
        sections.push({ title: currentTitle, paragraphs: currentParas });
        currentParas = [];
        currentTitle = cleanChapterHeading(rawText);
      } else {
        // Combine two-line chapter headings (e.g., "Chapter 1" then "The Storm")
        if (
          currentTitle !== fallbackTitle &&
          /^chapter\s+\w+$/i.test(currentTitle) &&
          !CHAPTER_HEADING_RE.test(rawText)
        ) {
          currentTitle = rawText;
        } else {
          currentTitle = cleanChapterHeading(rawText);
        }
      }
      continue;
    }

    currentParas.push(rawText);
  }

  if (currentParas.length > 0) {
    sections.push({ title: currentTitle, paragraphs: currentParas });
  }

  return sections;
}

export interface ParsedEpubResult {
  detectedBookTitle: string;
  detectedSubtitle: string;
  chapters: Chapter[];
}

/**
 * Parses a DRM-free EPUB 2 / EPUB 3 archive into structured Alle chapters.
 */
export async function parseEpubArrayBuffer(
  arrayBuffer: ArrayBuffer,
  fallbackTitle: string
): Promise<ParsedEpubResult> {
  const zip = await JSZip.loadAsync(arrayBuffer);

  // Detect DRM-encrypted content (ignore font obfuscation)
  const encFile = zip.file('META-INF/encryption.xml');
  if (encFile) {
    const encXml = await encFile.async('string');
    const hasNonFontEncryption =
      /EncryptedData/i.test(encXml) &&
      !/http:\/\/www\.idpf\.org\/2008\/embedding|http:\/\/ns\.adobe\.com\/pdf\/enc#RC/i.test(encXml);
    if (hasNonFontEncryption) {
      throw new Error(
        'This EPUB appears to be DRM-protected and cannot be imported. Please use a DRM-free .epub file.'
      );
    }
  }

  // Locate OPF package file via META-INF/container.xml
  let opfPath = '';
  const containerFile = zip.file('META-INF/container.xml');
  if (containerFile) {
    const containerXml = await containerFile.async('string');
    const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml');
    const rootfile = containerDoc.querySelector('rootfile');
    opfPath = rootfile?.getAttribute('full-path') ?? '';
  }
  if (!opfPath) {
    const anyOpf = Object.keys(zip.files).find((name) => name.toLowerCase().endsWith('.opf'));
    if (!anyOpf) {
      throw new Error('Invalid EPUB: could not find package .opf file.');
    }
    opfPath = anyOpf;
  }

  const opfFile = zip.file(opfPath);
  if (!opfFile) {
    throw new Error(`Invalid EPUB: package file "${opfPath}" is missing.`);
  }

  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const opfXml = await opfFile.async('string');
  const opfDoc = new DOMParser().parseFromString(opfXml, 'application/xml');

  const getMetaText = (localName: string): string => {
    const all = Array.from(opfDoc.getElementsByTagName('*'));
    const match = all.find((el) => el.localName === localName && el.textContent?.trim());
    return match?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  };

  const detectedBookTitle = getMetaText('title') || fallbackTitle;
  const creator = getMetaText('creator');
  const description = getMetaText('description');
  const detectedSubtitle = creator
    ? `By ${creator}`
    : description
      ? description.slice(0, 120)
      : 'Imported EPUB';

  // Map manifest items
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  Array.from(opfDoc.querySelectorAll('manifest > item')).forEach((item) => {
    const id = item.getAttribute('id') ?? '';
    const href = item.getAttribute('href') ?? '';
    const mediaType = item.getAttribute('media-type') ?? '';
    const properties = item.getAttribute('properties') ?? '';
    if (id && href) {
      manifest.set(id, { href, mediaType, properties });
    }
  });

  // Walk spine in reading order
  const spineRefs = Array.from(opfDoc.querySelectorAll('spine > itemref'))
    .map((ref) => ({
      idref: ref.getAttribute('idref') ?? '',
      linear: ref.getAttribute('linear') ?? 'yes'
    }))
    .filter((r) => r.idref && r.linear !== 'no');

  const chapters: Chapter[] = [];
  const stamp = Date.now();
  const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  for (let idx = 0; idx < spineRefs.length; idx++) {
    // Yield periodically so large EPUBs (50+ chapters) never freeze the UI
    if (idx > 0 && idx % 3 === 0) {
      await yieldToMain();
    }
    const ref = spineRefs[idx];
    const item = manifest.get(ref.idref);
    if (!item) continue;
    const isHtml =
      item.mediaType.includes('html') || /\.(x?html?|htm)$/i.test(item.href);
    if (!isHtml) continue;
    if (/\bnav\b/i.test(item.properties)) continue;
    // Skip cover / titlepage / copyright boilerplate files when real chapters exist
    const baseFileName = item.href.split('/').pop() ?? '';
    if (
      spineRefs.length > 1 &&
      (/^(?:cover|title(?:page)?|toc|nav|copyright|colophon)\.x?html?$/i.test(baseFileName) ||
        /^(?:cover|titlepage|nav|toc)$/i.test(ref.idref))
    ) {
      continue;
    }

    const fullPath = resolveZipPath(opfDir, item.href);
    const entry = zip.file(fullPath);
    if (!entry) continue;

    const rawHtml = await entry.async('string');
    const sections = extractSectionsFromHtml(rawHtml, `Chapter ${chapters.length + 1}`);

    for (const section of sections) {
      const words = countWords(section.paragraphs);
      // Skip tiny cover / title / copyright-only pages if we already have or will have real chapters
      if (words === 0) continue;
      const num = chapters.length + 1;
      chapters.push({
        id: `ch-${stamp}-${num}`,
        number: num,
        title: section.title || `Chapter ${num}`,
        wordCount: words,
        dayLabel: `Day ${num}`,
        location: 'Unset',
        paragraphs: section.paragraphs,
        alerts: { continuity: 0, mechanics: 0, polish: 0 }
      });
    }
  }

  if (chapters.length === 0) {
    throw new Error('No readable chapters were found inside this EPUB.');
  }

  return { detectedBookTitle, detectedSubtitle, chapters };
}

/**
 * Builds a standards-compliant EPUB 3 (with EPUB 2 NCX fallback) Blob from a BookProject.
 */
export async function buildEpubBlob(book: BookProject): Promise<Blob> {
  const zip = new JSZip();
  const bookId = `urn:uuid:alle-${book.id.replace(/[^a-zA-Z0-9-]/g, '')}`;
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const lang = book.settings.dialect === 'UK English' ? 'en-GB' : 'en-US';
  const safeTitle = escapeXml(book.title || 'Untitled Manuscript');
  const safeSubtitle = escapeXml(book.subtitle || '');

  // 1. mimetype MUST be uncompressed and first
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  // 2. META-INF/container.xml
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`
  );

  // 3. OEBPS/styles.css
  zip.file(
    'OEBPS/styles.css',
    `body {
  font-family: Georgia, "Times New Roman", serif;
  line-height: 1.65;
  margin: 1.5em;
  color: #1c1917;
}
h1.book-title {
  text-align: center;
  font-size: 2em;
  margin-top: 3em;
  margin-bottom: 0.4em;
  font-weight: normal;
}
p.book-subtitle {
  text-align: center;
  font-style: italic;
  color: #57534e;
  margin-bottom: 1em;
}
p.book-draft {
  text-align: center;
  font-size: 0.85em;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #78716c;
}
h1.chapter-heading {
  font-size: 1.45em;
  font-weight: normal;
  margin-top: 2em;
  margin-bottom: 1.2em;
  page-break-before: always;
}
p {
  margin: 0 0 0.75em 0;
  text-indent: 1.2em;
}
h1 + p, p.first-para {
  text-indent: 0;
}
`
  );

  // 4. Title page
  zip.file(
    'OEBPS/title.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}" lang="${lang}">
<head>
  <meta charset="UTF-8"/>
  <title>${safeTitle}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <h1 class="book-title">${safeTitle}</h1>
  ${safeSubtitle ? `<p class="book-subtitle">${safeSubtitle}</p>` : ''}
  <p class="book-draft">${escapeXml(book.draftLabel || 'Draft 1')}</p>
</body>
</html>
`
  );

  // 5. Chapter XHTML files
  const manifestItems: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="styles.css" media-type="text/css"/>`,
    `<item id="titlepage" href="title.xhtml" media-type="application/xhtml+xml"/>`
  ];
  const spineItems: string[] = [`<itemref idref="titlepage"/>`];
  const navLinks: string[] = [`<li><a href="title.xhtml">${safeTitle}</a></li>`];
  const ncxPoints: string[] = [
    `<navPoint id="navPoint-0" playOrder="1">
      <navLabel><text>${safeTitle}</text></navLabel>
      <content src="title.xhtml"/>
    </navPoint>`
  ];

  book.chapters.forEach((chapter, idx) => {
    const fileName = `chapter-${idx + 1}.xhtml`;
    const itemId = `ch${idx + 1}`;
    const heading = `Chapter ${chapter.number}: ${chapter.title}`;
    const safeHeading = escapeXml(heading);

    const paraHtml = chapter.paragraphs
      .filter((p) => p.trim().length > 0)
      .map(
        (p, pIdx) =>
          `  <p${pIdx === 0 ? ' class="first-para"' : ''}>${inlineMarkdownToXhtml(p)}</p>`
      )
      .join('\n');

    zip.file(
      `OEBPS/${fileName}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}" lang="${lang}">
<head>
  <meta charset="UTF-8"/>
  <title>${safeHeading}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <h1 class="chapter-heading">${safeHeading}</h1>
${paraHtml}
</body>
</html>
`
    );

    manifestItems.push(
      `<item id="${itemId}" href="${fileName}" media-type="application/xhtml+xml"/>`
    );
    spineItems.push(`<itemref idref="${itemId}"/>`);
    navLinks.push(`<li><a href="${fileName}">${safeHeading}</a></li>`);
    ncxPoints.push(
      `<navPoint id="navPoint-${idx + 1}" playOrder="${idx + 2}">
      <navLabel><text>${safeHeading}</text></navLabel>
      <content src="${fileName}"/>
    </navPoint>`
    );
  });

  // 6. EPUB 3 Navigation Document (nav.xhtml)
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">
<head>
  <meta charset="UTF-8"/>
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Table of Contents</h1>
    <ol>
      ${navLinks.join('\n      ')}
    </ol>
  </nav>
</body>
</html>
`
  );

  // 7. EPUB 2 NCX Fallback (toc.ncx)
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${bookId}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${safeTitle}</text></docTitle>
  <navMap>
    ${ncxPoints.join('\n    ')}
  </navMap>
</ncx>
`
  );

  // 8. Package Document (content.opf)
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" xml:lang="${lang}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">${bookId}</dc:identifier>
    <dc:title>${safeTitle}</dc:title>
    <dc:language>${lang}</dc:language>
    ${safeSubtitle ? `<dc:description>${safeSubtitle}</dc:description>` : ''}
    <meta property="dcterms:modified">${modifiedIso}</meta>
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine toc="ncx">
    ${spineItems.join('\n    ')}
  </spine>
</package>
`
  );

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE'
  });
}

/**
 * Generates and downloads a clean EPUB 3 ebook file for the given BookProject.
 */
export async function exportEpub(book: BookProject): Promise<void> {
  const blob = await buildEpubBlob(book);
  const safeName = (book.title || 'Manuscript').replace(/[^\w\s-]/g, '').trim() || 'Manuscript';
  saveAs(blob, `${safeName}.epub`);
}
