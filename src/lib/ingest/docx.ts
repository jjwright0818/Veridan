// Native DOCX extraction. Mammoth reads the file's actual text directly
// (zero cost, zero OCR risk) and is the default for every DOCX — Mathpix
// is only invoked when the file structurally contains something mammoth
// can't read: an embedded picture or a native Word equation object.
// Both are detectable directly from the .docx zip structure (word/media/
// for images, <m:oMath> tags in document.xml for equations) rather than
// guessed at, unlike the PDF case where "does this page have an
// equation" was never a clean signal.
//
// See claude/implementation.md — this replaced sending every DOCX
// through Mathpix after real uploads showed native Word tables getting
// emitted twice (once as a proper table, once flattened into disconnected
// lines), which was a major source of low-confidence noise for content
// that didn't actually need OCR in the first place.

import JSZip from 'jszip';
import mammoth from 'mammoth';
import { getMaterialFileSignedUrl } from '@/lib/db/admin';
import { convertToMarkdown, type ConversionResult } from './mathpix';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface DocxStructure {
  hasImages: boolean;
  hasEquationObjects: boolean;
}

async function inspectDocxStructure(buffer: Buffer): Promise<DocxStructure> {
  const zip = await JSZip.loadAsync(buffer);
  const hasImages = Object.keys(zip.files).some(
    (path) => path.startsWith('word/media/') && !zip.files[path].dir
  );

  const documentXmlFile = zip.file('word/document.xml');
  const documentXml = documentXmlFile ? await documentXmlFile.async('text') : '';
  const hasEquationObjects = documentXml.includes('<m:oMath');

  return { hasImages, hasEquationObjects };
}

// Extracts embedded picture bytes for the vision-review call — only
// called when inspectDocxStructure already found something in
// word/media/, so this never runs for the common (plain-text) case.
export async function extractDocxImages(
  buffer: Buffer
): Promise<{ buffer: Buffer; mimeType: string }[]> {
  const zip = await JSZip.loadAsync(buffer);
  const mediaPaths = Object.keys(zip.files).filter(
    (path) => path.startsWith('word/media/') && !zip.files[path].dir
  );

  const images: { buffer: Buffer; mimeType: string }[] = [];
  for (const path of mediaPaths) {
    const ext = path.split('.').pop()?.toLowerCase();
    const mimeType =
      ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'bmp' ? 'image/bmp' : 'image/jpeg';
    if (!['png', 'jpeg', 'jpg', 'gif', 'bmp'].includes(ext ?? '')) continue; // skip non-raster media (e.g. embedded .emf drawings)
    const data = await zip.files[path].async('nodebuffer');
    images.push({ buffer: data, mimeType });
  }
  return images;
}

// Mathpix wraps every equation in unambiguous delimiters — pulling those
// spans out is a plain structural extraction, not a fuzzy comparison
// against mammoth's output (which was ruled out earlier as too fragile).
const MATH_SPAN_PATTERNS = [/\\\([\s\S]*?\\\)/g, /\\\[[\s\S]*?\\\]/g, /\$\$[\s\S]*?\$\$/g];

function extractMathSpans(mmd: string): string[] {
  const spans: string[] = [];
  for (const pattern of MATH_SPAN_PATTERNS) {
    for (const match of mmd.matchAll(pattern)) spans.push(match[0]);
  }
  return spans;
}

export interface DocxExtractionResult extends ConversionResult {
  // Populated only when inspectDocxStructure found embedded pictures —
  // the caller passes these to the same OpenAI review call used for
  // flagged lines, so a detected diagram gets an AI-suggested
  // description a teacher can accept or replace, rather than silently
  // riding along inside the appended Mathpix text with no review step.
  images: { buffer: Buffer; mimeType: string }[];
}

export async function extractDocxContent(buffer: Buffer, storagePath: string): Promise<DocxExtractionResult> {
  const mammothResult = await mammoth.extractRawText({ buffer });
  const baseText = mammothResult.value.trim();

  const structure = await inspectDocxStructure(buffer);
  if (!structure.hasImages && !structure.hasEquationObjects) {
    return { content: baseText, minConfidence: null, flaggedLineCount: 0, lineConfidences: [], images: [] };
  }

  const fileUrl = await getMaterialFileSignedUrl(storagePath, 300);
  const mathpixResult = await convertToMarkdown(fileUrl);
  const images = structure.hasImages ? await extractDocxImages(buffer) : [];

  if (structure.hasEquationObjects && !structure.hasImages) {
    const mathSpans = extractMathSpans(mathpixResult.content);
    const content =
      mathSpans.length > 0
        ? `${baseText}\n\n--- Equations detected in this document ---\n\n${mathSpans.join('\n\n')}`
        : baseText;
    return { ...mathpixResult, content, images };
  }

  // Contains a picture — appending Mathpix's full output rather than
  // trying to isolate just the image-relevant part, which (unlike math
  // spans) we haven't verified is cleanly separable from a real example.
  const content = `${baseText}\n\n--- Additional content detected (image/equations) ---\n\n${mathpixResult.content}`;
  return { ...mathpixResult, content, images };
}
