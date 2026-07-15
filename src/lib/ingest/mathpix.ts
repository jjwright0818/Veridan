// Math-aware document conversion (PDF/DOCX/PPTX -> markdown+LaTeX). Used
// for every ingested file except .txt/.md, which need no conversion at
// all. Replaces the old local-extraction-first (pdf-parse/mammoth) +
// OpenAI-vision-fallback pipeline — see claude/implementation.md for why:
// Mathpix is cheaper per page, benchmarks meaningfully more accurate on
// math specifically, and covers PPTX/DOCX natively (no separate
// conversion step needed).
//
// Async job API: submit a URL Mathpix can fetch, poll until the job
// completes, then fetch the rendered markdown plus per-line confidence.

const MATHPIX_BASE = 'https://api.mathpix.com/v3/pdf';
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 120_000;

// Two-tier gate, set from real calibration data (see claude/implementation.md):
// checking real flagged lines against the source documents showed every
// false positive was prose (or informally-notated-but-correct math) —
// Mathpix's confidence tracks how canonical the notation looks, not
// whether the content is right, so a flat cutoff over everything just
// generates noise. Splitting it in two fixes that:
//  - below UNIVERSAL_GATE: flag regardless of content type — this low,
//    something may be genuinely wrong either way.
//  - between UNIVERSAL_GATE and MATH_GATE: flag only if it looks like
//    math/table content — prose in this band has never turned out wrong
//    in what we've checked, so it's excluded rather than reviewed.
// Exported so map.ts (and the OpenAI review call) apply this exact same
// rule, not a duplicated copy of it.
export const UNIVERSAL_GATE = 0.2;
export const MATH_GATE = 0.6;
const DIAGNOSTIC_BUCKETS = [0.9, 0.8, 0.75, 0.7, 0.6, 0.5, 0.2];

const MATH_MARKERS = ['\\(', '\\[', '$', '\\begin{'];

function looksLikeMath(text: string): boolean {
  return MATH_MARKERS.some((marker) => text.includes(marker));
}

export function isLineFlagged(line: LineConfidence): boolean {
  if (line.confidence < UNIVERSAL_GATE) return true;
  return line.confidence < MATH_GATE && looksLikeMath(line.text);
}

function mathpixHeaders(): Record<string, string> {
  return {
    app_id: process.env.MATHPIX_APP_ID!,
    app_key: process.env.MATHPIX_APP_KEY!,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface LineConfidence {
  text: string;
  confidence: number;
  // Best-effort — see collectLines. Not always present; the UI degrades
  // gracefully to not showing a page when it isn't.
  page?: number;
  // Filled in by the stage-2 OpenAI review (pipeline.ts), not present on
  // what Mathpix itself returns — a clean, human-readable reconstruction
  // of what the line likely says, shown to the teacher instead of raw
  // OCR/LaTeX source.
  suggestedText?: string;
}

// Mathpix's exact lines.json nesting isn't pinned down in their public
// docs (varies between a flat list and pages[].lines[] in what's
// documented elsewhere) — rather than hardcode a path that might be
// wrong, walk the whole tree and collect every line-like object (a
// numeric "confidence"/"confidence_rate" alongside a "text" string).
// Under-collecting just means a missed diagnostic, not a broken upload.
//
// currentPage carries a page number down from any ancestor object that
// looks like a page wrapper (e.g. `{ page: 3, lines: [...] }`), in case
// the number isn't co-located directly on the line object itself — best
// effort either way, never required for the rest of the pipeline to work.
function collectLines(node: unknown, out: LineConfidence[], currentPage?: number): void {
  if (Array.isArray(node)) {
    for (const item of node) collectLines(item, out, currentPage);
    return;
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const pageRaw = obj.page ?? obj.page_number ?? obj.page_num;
    const page = typeof pageRaw === 'number' ? pageRaw : currentPage;

    const conf = obj.confidence ?? obj.confidence_rate;
    if (typeof conf === 'number' && typeof obj.text === 'string') {
      out.push({ text: obj.text, confidence: conf, ...(page !== undefined ? { page } : {}) });
    }
    for (const value of Object.values(obj)) collectLines(value, out, page);
  }
}

export interface ConversionResult {
  content: string;
  minConfidence: number | null;
  flaggedLineCount: number;
  // Full per-line list, kept temporarily for gate calibration (cross-
  // checking real confidence scores against actual transcription
  // accuracy) — see scripts/export-materials.ts and the note on
  // materials.line_confidences in the migration.
  lineConfidences: LineConfidence[];
}

// fileUrl must be reachable by Mathpix's servers (a signed Supabase
// Storage URL, not a local path) — it's only fetched once at job
// submission, so it doesn't need to stay valid for the whole poll loop.
export async function convertToMarkdown(fileUrl: string): Promise<ConversionResult> {
  const submitRes = await fetch(MATHPIX_BASE, {
    method: 'POST',
    headers: { ...mathpixHeaders(), 'Content-Type': 'application/json' },
    // No conversion_formats field: MMD is the default v3/pdf output,
    // fetched below via the `.mmd` result extension — conversion_formats
    // is only for requesting *additional* derived formats (docx, html,
    // etc.) we don't need, and the API rejects "mmd" as a value there.
    //
    // improve_mathpix: false opts every request out of Mathpix's QA/
    // training retention — teacher-uploaded course material is never
    // used to improve their models. See claude/implementation.md.
    body: JSON.stringify({ url: fileUrl, improve_mathpix: false }),
  });
  const submitBody = await submitRes.json();
  if (!submitRes.ok || !submitBody.pdf_id) {
    throw new Error(submitBody.error || 'Mathpix rejected the file.');
  }
  const pdfId = submitBody.pdf_id as string;

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const statusRes = await fetch(`${MATHPIX_BASE}/${pdfId}`, { headers: mathpixHeaders() });
    const statusBody = await statusRes.json();

    if (statusBody.status === 'completed') {
      const mmdRes = await fetch(`${MATHPIX_BASE}/${pdfId}.mmd`, { headers: mathpixHeaders() });
      if (!mmdRes.ok) throw new Error('Mathpix result fetch failed.');
      const content = await mmdRes.text();
      return { content, ...(await fetchConfidence(pdfId)) };
    }
    if (statusBody.status === 'error') {
      throw new Error(statusBody.error_info?.message || 'Mathpix processing failed.');
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error('Mathpix processing timed out.');
}

// Best-effort — confidence is a review-triage signal, not something an
// upload should fail over. Any error here just means no confidence data
// for this material (min_confidence stays null, nothing gets flagged).
async function fetchConfidence(
  pdfId: string
): Promise<{ minConfidence: number | null; flaggedLineCount: number; lineConfidences: LineConfidence[] }> {
  const empty = { minConfidence: null, flaggedLineCount: 0, lineConfidences: [] };
  try {
    const res = await fetch(`${MATHPIX_BASE}/${pdfId}.lines.json`, { headers: mathpixHeaders() });
    if (!res.ok) return empty;

    const body = await res.json();
    const lines: LineConfidence[] = [];
    collectLines(body, lines);
    if (lines.length === 0) return empty;

    const confidences = lines.map((l) => l.confidence);
    const minConfidence = Math.min(...confidences);
    // Stage-1 filter only (numeric gate + math-line check) — the OpenAI
    // second-opinion pass (pipeline.ts) narrows this further before
    // anything actually gets stored as flagged on the material row.
    const flagged = lines.filter(isLineFlagged);

    const bucketCounts = DIAGNOSTIC_BUCKETS.map(
      (t) => `<=${t}: ${confidences.filter((c) => c <= t).length}`
    ).join(', ');
    console.log(
      `[mathpix] pdf ${pdfId}: ${confidences.length} lines, min ${minConfidence.toFixed(3)}, ` +
        `stage-1 flagged ${flagged.length}, buckets ${bucketCounts}`
    );

    return { minConfidence, flaggedLineCount: flagged.length, lineConfidences: flagged };
  } catch {
    return empty;
  }
}
