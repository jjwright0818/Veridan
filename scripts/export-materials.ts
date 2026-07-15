// One-off dev utility: dump a class's uploaded materials — original file
// alongside the Mathpix-parsed transcription — to local files, so they
// can be handed to a separate reviewer (e.g. a second Claude session) to
// check the transcription against the actual source document. Not part
// of the app; run manually via `npm run export-materials -- <classId>`.

process.loadEnvFile('.env');

import { writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { createAdminClient } from '../src/lib/db/admin';

async function main() {
  const classId = process.argv[2];
  if (!classId) {
    console.error('Usage: npm run export-materials -- <classId>');
    process.exit(1);
  }

  const db = createAdminClient();

  const { data: sections, error: sectionsError } = await db
    .from('sections')
    .select('id')
    .eq('class_id', classId);
  if (sectionsError) throw new Error(sectionsError.message);

  const sectionIds = (sections ?? []).map((s) => s.id);
  if (sectionIds.length === 0) {
    console.log('No sections found for this class.');
    return;
  }

  const { data: materials, error: materialsError } = await db
    .from('materials')
    .select('name, content, storage_path, flagged_line_count, min_confidence, line_confidences')
    .in('section_id', sectionIds);
  if (materialsError) throw new Error(materialsError.message);

  const outDir = path.join('exports', classId);
  mkdirSync(outDir, { recursive: true });

  for (const material of materials ?? []) {
    const safeName = material.name.replace(/[/\\?%*:|"<>]/g, '-');

    const { data: fileBlob, error: downloadError } = await db.storage
      .from('materials')
      .download(material.storage_path);
    if (downloadError) {
      console.error(`  ! could not download ${material.name}: ${downloadError.message}`);
    } else {
      const ext = path.extname(material.storage_path) || path.extname(material.name);
      const buffer = Buffer.from(await fileBlob.arrayBuffer());
      writeFileSync(path.join(outDir, `${safeName}${ext}`), buffer);
    }

    if (material.content) {
      writeFileSync(path.join(outDir, `${safeName}.transcription.md`), material.content, 'utf-8');
    }

    // Confidence next to text, one detected OCR line per row — lets a
    // reviewer (human or LLM) correlate a given score against whether
    // that specific line was actually transcribed correctly, which is
    // what a real gate threshold should be picked from.
    const lineConfidences = material.line_confidences as { text: string; confidence: number }[] | null;
    if (lineConfidences && lineConfidences.length > 0) {
      const annotated = lineConfidences
        .map((l) => `[${l.confidence.toFixed(3)}] ${l.text}`)
        .join('\n');
      writeFileSync(path.join(outDir, `${safeName}.confidence.md`), annotated, 'utf-8');
    }

    const flag = material.flagged_line_count > 0 ? ` (${material.flagged_line_count} flagged lines)` : '';
    console.log(`✓ ${material.name}${flag}`);
  }

  console.log(`\nExported to ./${outDir}`);
  console.log('Each material has up to three files: the original, {name}.transcription.md');
  console.log('(the parsed text), and {name}.confidence.md (each detected line prefixed with');
  console.log('its Mathpix confidence score). Point a separate Claude session at this folder');
  console.log('and ask it to compare the original against the transcription line by line,');
  console.log('noting the confidence score for anything it finds wrong or dropped — that');
  console.log('correlation is what the real gate threshold should be picked from.');
}

main();
