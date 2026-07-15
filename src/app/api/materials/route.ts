import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForClass } from '@/lib/ingest/auth';
import { classifyAndCreateMaterial } from '@/lib/ingest/pipeline';
import { toClientMaterial } from '@/lib/ingest/map';
import { DOCX_MIME } from '@/lib/ingest/docx';

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/markdown',
  DOCX_MIME,
  PPTX_MIME,
]);

function resolveMimeType(file: File): string | null {
  if (file.type && ALLOWED_MIME_TYPES.has(file.type)) return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.md')) return 'text/markdown';
  if (name.endsWith('.txt')) return 'text/plain';
  if (name.endsWith('.docx')) return DOCX_MIME;
  if (name.endsWith('.pptx')) return PPTX_MIME;
  return null;
}

// Multipart upload. Runs extraction+classification synchronously (no
// background job queue — a deliberate MVP simplification) and returns
// the created material with reviewed_at: null. Embedding does not run
// yet; that's gated behind teacher review (see /api/materials/[id]/approve
// and the PATCH route).
export async function POST(request: NextRequest) {
  const formData = await request.formData();
  const classId = formData.get('classId');
  const sectionId = formData.get('sectionId');
  const file = formData.get('file');

  if (typeof classId !== 'string' || !classId) {
    return NextResponse.json({ error: 'classId is required.' }, { status: 400 });
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'A file is required.' }, { status: 400 });
  }

  const auth = await requireTeacherForClass(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const mimeType = resolveMimeType(file);
  if (!mimeType) {
    return NextResponse.json(
      { error: 'Only PDF, Word (.docx), PowerPoint (.pptx), .txt, and .md files are supported right now.' },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const resolvedSectionId = typeof sectionId === 'string' && sectionId ? sectionId : null;

  try {
    const { material, deduped } = await classifyAndCreateMaterial(
      classId,
      buffer,
      file.name,
      mimeType,
      resolvedSectionId
    );
    return NextResponse.json({ ...toClientMaterial(material), deduped });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Upload processing failed.' },
      { status: 500 }
    );
  }
}
