import { createHash } from 'crypto';
import { createAdminClient, uploadMaterialFile, getMaterialFileSignedUrl } from '@/lib/db/admin';
import { classifyAndReview, embed } from '@/lib/llm/openai';
import { toIsoDateOrNull } from '@/lib/date';
import { chunkText } from './chunk';
import { convertToMarkdown, type LineConfidence } from './mathpix';
import { extractDocxContent, DOCX_MIME } from './docx';
import { enumerateNumberedItems } from '@/lib/rag/retrieve';

export interface MaterialRow {
  id: string;
  section_id: string;
  name: string;
  type: string;
  content: string | null;
  due_date: string | null;
  opens_date: string | null;
  closes_date: string | null;
  access: 'Students' | 'Bot only' | 'Hidden';
  position: number;
  storage_path: string;
  mime_type: string;
  file_size: number;
  status: string;
  topics: string[] | null;
  problem_numbers: number[] | null;
  file_hash: string | null;
  min_confidence: number | null;
  flagged_line_count: number;
  line_confidences: LineConfidence[] | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface CreateMaterialResult {
  material: MaterialRow;
  deduped: boolean;
}

function hashBuffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}


// Catches accidental re-uploads of a byte-identical file — a rename or a
// re-export with actual changes produces a different hash and is never
// treated as a duplicate, so there's no ambiguous "replace or keep both"
// case to prompt about: identical bytes mean reprocessing would produce
// an identical result, so skipping is strictly correct.
async function findMaterialByHash(
  db: ReturnType<typeof createAdminClient>,
  classId: string,
  hash: string
): Promise<MaterialRow | null> {
  const { data, error } = await db
    .from('materials')
    .select('*, sections!inner(class_id)')
    .eq('sections.class_id', classId)
    .eq('file_hash', hash)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as MaterialRow | null;
}

interface MaterialTextResult {
  content: string;
  minConfidence: number | null;
  flaggedLineCount: number;
  lineConfidences: LineConfidence[];
  images: { buffer: Buffer; mimeType: string }[];
}

// Text used for classification input and as materials.content. Plain
// text files are read directly (nothing to convert, no confidence
// signal since there's no OCR involved). DOCX uses mammoth by default
// (see docx.ts for why) and only calls Mathpix when it structurally
// contains something mammoth can't read. Everything else (PDF/PPTX)
// goes through Mathpix, which needs a URL it can fetch the file from —
// hence uploading to storage before extraction, not after.
async function getMaterialText(storagePath: string, buffer: Buffer, mimeType: string): Promise<MaterialTextResult> {
  if (mimeType === 'text/plain' || mimeType === 'text/markdown') {
    return { content: buffer.toString('utf-8'), minConfidence: null, flaggedLineCount: 0, lineConfidences: [], images: [] };
  }
  if (mimeType === DOCX_MIME) {
    return extractDocxContent(buffer, storagePath);
  }
  const fileUrl = await getMaterialFileSignedUrl(storagePath, 300);
  const result = await convertToMarkdown(fileUrl);
  return { ...result, images: [] };
}

// Upload path: store the raw file, extract, classify + get a second
// opinion on anything flagged (one merged call — see openai.ts for why),
// create (or reuse) a section, and insert the material row. No embedding
// yet — that's gated behind teacher review (see embedMaterial below).
//
// Cost note: Mathpix conversion is the only paid step here besides the
// classify+review call — a flat per-page fee regardless of content
// density, well under the per-class budget even at full-semester
// volume. There's no expensive whole-document vision-transcription path
// anymore (Mathpix replaced it).
export async function classifyAndCreateMaterial(
  classId: string,
  buffer: Buffer,
  filename: string,
  mimeType: string,
  targetSectionId: string | null
): Promise<CreateMaterialResult> {
  const db = createAdminClient();

  const hash = hashBuffer(buffer);
  const existing = await findMaterialByHash(db, classId, hash);
  if (existing) return { material: existing, deduped: true };

  // itemNames gives the classifier actual signal to judge topical fit
  // against (see extract-material.ts) — a bare section title like
  // "Syllabus" isn't enough on its own to tell it apart from, say, a
  // section that should hold Week 2's materials.
  const { data: existingSectionsRaw, error: sectionsError } = await db
    .from('sections')
    .select('id, title, materials(name)')
    .eq('class_id', classId);
  if (sectionsError) throw new Error(sectionsError.message);

  const existingSections = (existingSectionsRaw ?? []).map((s) => ({
    id: s.id as string,
    title: s.title as string,
    itemNames: ((s.materials ?? []) as { name: string }[]).map((m) => m.name).slice(0, 6),
  }));

  // Class-wide, not section-scoped — struggle tracking (insights.ts)
  // aggregates by exact topic string at the class level, so matching
  // needs the same scope: a topic introduced in one section's material
  // should still get reused by a later material in a different section
  // if it's genuinely the same concept.
  const { data: topicRows, error: topicsError } = await db
    .from('materials')
    .select('topics, sections!inner(class_id)')
    .eq('sections.class_id', classId);
  if (topicsError) throw new Error(topicsError.message);
  const existingTopics = [...new Set((topicRows ?? []).flatMap((m) => (m.topics as string[] | null) ?? []))].sort();

  const storagePath = await uploadMaterialFile(classId, filename, buffer, mimeType);
  const extracted = await getMaterialText(storagePath, buffer, mimeType);

  const linesForReview = extracted.lineConfidences.map((line, index) => ({ index, text: line.text }));
  const imagesForReview = extracted.images.map((img, index) => ({ index, ...img }));

  const { classification, lineVerdicts, imageDescriptions } = await classifyAndReview(
    extracted.content,
    filename,
    existingSections,
    existingTopics,
    linesForReview,
    imagesForReview
  );

  const verdictByIndex = new Map(lineVerdicts.map((v) => [v.index, v]));
  const lineConfidences = extracted.lineConfidences
    .map((line, i) => ({ line, verdict: verdictByIndex.get(i) }))
    .filter(({ verdict }) => verdict?.needsReview ?? true)
    .map(({ line, verdict }) => ({ ...line, suggestedText: verdict?.suggestedText || line.text }));

  let content = extracted.content;
  if (imageDescriptions.length > 0) {
    const descriptions = imageDescriptions.map((d) => `[Image ${d.index + 1}]: ${d.description}`).join('\n\n');
    content = `${content}\n\n--- AI-suggested image descriptions (review and edit as needed) ---\n\n${descriptions}`;
  }

  // Ingestion enumeration — union of the deterministic regex scan (this
  // course's actual numbered-heading convention, same pattern
  // verifyProblemNumber's own extraction already relies on) and the
  // classifier's own reported list (catches a different convention the
  // regex wouldn't recognize). Neither list alone is trusted as
  // complete; simple union, not a reconciliation pass — this is meant
  // to stay a plain presence check, not a judgment call.
  const detectedProblemNumbers = enumerateNumberedItems(extracted.content);
  const problemNumbers = [...new Set([...detectedProblemNumbers, ...classification.problemNumbers])].sort(
    (a, b) => a - b
  );

  let sectionId = targetSectionId;
  if (!sectionId) {
    sectionId = classification.sectionId;
    if (!sectionId) {
      const { count } = await db
        .from('sections')
        .select('id', { count: 'exact', head: true })
        .eq('class_id', classId);
      const { data: newSection, error: createSectionError } = await db
        .from('sections')
        .insert({
          class_id: classId,
          title: classification.newSectionTitle || filename,
          taught_date: toIsoDateOrNull(classification.taughtDate),
          position: count ?? 0,
          prerequisites: classification.prerequisites,
        })
        .select('id')
        .single();
      if (createSectionError) throw new Error(createSectionError.message);
      sectionId = newSection.id;
    }
  }

  const { count: itemCount } = await db
    .from('materials')
    .select('id', { count: 'exact', head: true })
    .eq('section_id', sectionId);

  const { data: material, error: materialError } = await db
    .from('materials')
    .insert({
      section_id: sectionId,
      name: classification.name || filename,
      type: classification.type,
      content,
      due_date: toIsoDateOrNull(classification.dueDate),
      closes_date: toIsoDateOrNull(classification.closesDate),
      access: classification.access,
      position: itemCount ?? 0,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size: buffer.byteLength,
      file_hash: hash,
      topics: classification.topics.length > 0 ? classification.topics : null,
      problem_numbers: problemNumbers.length > 0 ? problemNumbers : null,
      min_confidence: extracted.minConfidence,
      flagged_line_count: lineConfidences.length,
      line_confidences: lineConfidences.length > 0 ? lineConfidences : null,
      status: 'pending',
    })
    .select('*')
    .single();
  if (materialError) throw new Error(materialError.message);

  return { material: material as MaterialRow, deduped: false };
}

// Review-approval path: chunk + embed, routing to the retrievable
// (`chunks`) or excluded (`chunks_hidden`) table based on current
// access. Re-running this (e.g. after an access change) clears prior
// rows first, so a material's chunks always live in exactly one table.
export async function embedMaterial(materialId: string): Promise<void> {
  const db = createAdminClient();

  const { data: material, error } = await db
    .from('materials')
    .select('id, content, access, section_id, type')
    .eq('id', materialId)
    .single();
  if (error) throw new Error(error.message);

  await db.from('chunks').delete().eq('material_id', materialId);
  await db.from('chunks_hidden').delete().eq('material_id', materialId);

  if (!material.content) {
    await db.from('materials').update({ status: 'failed' }).eq('id', materialId);
    return;
  }

  await db.from('materials').update({ status: 'processing' }).eq('id', materialId);

  const chunks = chunkText(material.content);
  if (chunks.length === 0) {
    await db.from('materials').update({ status: 'failed' }).eq('id', materialId);
    return;
  }

  const embeddings = await embed(chunks);
  const targetTable = material.access === 'Hidden' ? 'chunks_hidden' : 'chunks';

  const rows = chunks.map((content, i) => ({
    material_id: materialId,
    content,
    embedding: embeddings[i],
    chunk_index: i,
    metadata: { section_id: material.section_id, type: material.type },
  }));

  const { error: insertError } = await db.from(targetTable).insert(rows);
  if (insertError) throw new Error(insertError.message);

  await db.from('materials').update({ status: 'indexed' }).eq('id', materialId);
}
