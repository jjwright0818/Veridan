// Sequence-aware retrieval — not plain top-k similarity search. The
// point is to ground answers in the same pool of material and the same
// order the class actually covered it in, not just whatever is
// topically similar regardless of when it was taught. See
// claude/implementation.md for the full design discussion.
//
// Pipeline: embed the question -> find a "root" section (the student's
// chosen "main context section" always wins as a candidate; otherwise
// the top semantic match) -> walk backward through every section taught
// at or before the root, most recent first (the "backbone") -> search
// for the most relevant chunks within just that backbone -> if that
// comes up thin, broaden to an unscoped sweep of the whole class as a
// fallback. Separately (Step 3.14), a student can also pick specific
// files to include in full regardless of the root/backbone — "this
// section anchors retrieval" and "send these exact files in full" are
// independent choices, not the same one.
//
// Only ever touches `chunks` (via match_chunks, see the migration) —
// never `chunks_hidden`. There is no code path here that can reach it.
import { createAdminClient } from '@/lib/db/admin';
import { embed } from '@/lib/llm/openai';
import { scrubNames, type NameFields } from '@/lib/scrub/names';

interface SectionInfo {
  id: string;
  title: string;
  taughtDate: string | null;
  position: number;
}

interface MatchedChunk {
  sectionId: string;
  materialId: string;
  content: string;
}

interface MatchChunkRow {
  chunk_id: string;
  material_id: string;
  section_id: string;
  content: string;
  similarity: number;
}

// A chunk labeled with which material it actually came from — needed so
// the model can name a real assignment ("Homework 4") when tagging a
// struggle signal, instead of guessing from raw chunk text. Section
// grouping alone (the original design) never carried this.
export interface RetrievedChunk {
  content: string;
  materialId: string;
  materialName: string;
}

export interface RetrievedSection {
  sectionId: string;
  title: string;
  taughtDate: string | null;
  chunks: RetrievedChunk[];
}

export interface RetrievedContext {
  // Explicitly selected materials, in full — either individually picked
  // files (Step 3.14's per-file selection) or a whole section's worth
  // (the "main context section" concept, or notes-only's name-match).
  // Deliberately a flat list, not grouped by section: files can come
  // from different sections across separate picks in the same message.
  attachedMaterials: { id: string; name: string; content: string }[];
  backboneSections: RetrievedSection[];
  broadSweep: RetrievedSection[];
  // Every material genuinely present in this turn's context (attached +
  // backbone + broad sweep), deduped. The one source of truth for
  // validating a model-claimed material reference before it's stored —
  // see src/lib/llm/chat.ts's resolveMaterialReference.
  validMaterials: { id: string; name: string }[];
}

const ROOT_SEARCH_COUNT = 5;
const BACKBONE_CHUNK_COUNT = 14;
const BROAD_SWEEP_COUNT = 8;
const MIN_BACKBONE_HITS = 4; // below this, also run the broad sweep

// Sections without a taught_date can't be confidently placed in the
// sequence — fall back to `position` (always set, and correlates
// reasonably well with teaching order in practice, since sections get
// created as the course progresses). Prefixed so dated sections always
// outrank undated ones for "how recent is this" purposes, rather than
// excluding undated sections from the backbone entirely.
function sectionSortKey(s: SectionInfo): string {
  return s.taughtDate ? `1-${s.taughtDate}` : `0-${String(s.position).padStart(6, '0')}`;
}

async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embed([text]);
  return vector;
}

async function getClassSections(classId: string): Promise<SectionInfo[]> {
  const db = createAdminClient();
  const { data, error } = await db.from('sections').select('id, title, taught_date, position').eq('class_id', classId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((s) => ({ id: s.id, title: s.title, taughtDate: s.taught_date, position: s.position }));
}

async function matchChunks(
  classId: string,
  queryEmbedding: number[],
  matchCount: number,
  sectionIds?: string[]
): Promise<MatchedChunk[]> {
  const db = createAdminClient();
  const { data, error } = await db.rpc('match_chunks', {
    query_embedding: queryEmbedding,
    target_class_id: classId,
    match_count: matchCount,
    filter_section_ids: sectionIds ?? null,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as MatchChunkRow[]).map((row) => ({
    sectionId: row.section_id,
    materialId: row.material_id,
    content: row.content,
  }));
}

async function getMaterialNames(materialIds: string[]): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(materialIds)];
  if (uniqueIds.length === 0) return new Map();
  const db = createAdminClient();
  const { data, error } = await db.from('materials').select('id, name').in('id', uniqueIds);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((m) => [m.id as string, m.name as string]));
}

// The "main context section" (Step 3.14 — separate from which specific
// files get attached in full) always wins outright as a root candidate;
// otherwise the nearest semantic match. Among whatever candidates exist,
// the one taught latest becomes the root — walking backward from the
// most recent relevant point captures everything earlier without
// missing anything the way starting from an earlier candidate could.
function findRootSection(
  sections: SectionInfo[],
  semanticHits: MatchedChunk[],
  mainSectionId?: string
): SectionInfo | null {
  const candidates: SectionInfo[] = [];
  if (mainSectionId) {
    const main = sections.find((s) => s.id === mainSectionId);
    if (main) candidates.push(main);
  }
  for (const hit of semanticHits) {
    const section = sections.find((s) => s.id === hit.sectionId);
    if (section && !candidates.some((c) => c.id === section.id)) candidates.push(section);
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => sectionSortKey(b).localeCompare(sectionSortKey(a)));
  return candidates[0];
}

function buildBackbone(sections: SectionInfo[], root: SectionInfo): SectionInfo[] {
  const rootKey = sectionSortKey(root);
  return sections
    .filter((s) => sectionSortKey(s).localeCompare(rootKey) <= 0)
    .sort((a, b) => sectionSortKey(b).localeCompare(sectionSortKey(a)));
}

function groupChunksBySection(
  sections: SectionInfo[],
  chunks: MatchedChunk[],
  materialNames: Map<string, string>
): RetrievedSection[] {
  const bySection = new Map<string, RetrievedChunk[]>();
  for (const chunk of chunks) {
    const list = bySection.get(chunk.sectionId) ?? [];
    list.push({
      content: chunk.content,
      materialId: chunk.materialId,
      materialName: materialNames.get(chunk.materialId) ?? 'Untitled material',
    });
    bySection.set(chunk.sectionId, list);
  }

  const result: RetrievedSection[] = [];
  for (const [sectionId, sectionChunks] of bySection) {
    const section = sections.find((s) => s.id === sectionId);
    result.push({
      sectionId,
      title: section?.title ?? 'Untitled section',
      taughtDate: section?.taughtDate ?? null,
      chunks: sectionChunks,
    });
  }

  return result.sort((a, b) => {
    const sa = sections.find((s) => s.id === a.sectionId);
    const sb = sections.find((s) => s.id === b.sectionId);
    if (!sa || !sb) return 0;
    return sectionSortKey(sb).localeCompare(sectionSortKey(sa));
  });
}

async function getAttachedSectionMaterials(sectionId: string): Promise<{ id: string; name: string; content: string }[]> {
  const db = createAdminClient();
  const { data, error } = await db.from('materials').select('id, name, content').eq('section_id', sectionId).neq('access', 'Hidden');
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((m): m is { id: string; name: string; content: string } => !!m.content)
    .map((m) => ({ id: m.id, name: m.name, content: m.content }));
}

// Individually picked files (Step 3.14) — fetched by id directly, not
// scoped to one section, since a student can pick files from more than
// one section across separate visits to the attach panel before sending.
// Exported — also used by src/lib/chat/walkthrough.ts to fetch a
// problem's own material content for extractNumberedItem.
export async function getMaterialsByIds(materialIds: string[]): Promise<{ id: string; name: string; content: string }[]> {
  if (materialIds.length === 0) return [];
  const db = createAdminClient();
  const { data, error } = await db
    .from('materials')
    .select('id, name, content')
    .in('id', materialIds)
    .neq('access', 'Hidden');
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((m): m is { id: string; name: string; content: string } => !!m.content)
    .map((m) => ({ id: m.id, name: m.name, content: m.content }));
}

function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// "Give me the questions on homework 2" names a specific material
// directly — cheaper and more precise than a similarity search to just
// check whether the question mentions an actual material's name. A
// minimum normalized length guards against a short, generic material
// name ("Notes", "Quiz") matching almost anything by accident.
const MIN_MATERIAL_NAME_MATCH_LENGTH = 5;

// Words that show up in nearly every material name and carry no
// disambiguating signal on their own ("Lecture Notes 2.1" and "Problem
// Set 2" both contain generic type words) — a student saying just "the
// syllabus" should still match a material literally named "Course
// Syllabus" even though they didn't say "course," so the word-level
// fallback below only requires the *distinctive* words in a name, not
// every word in it.
const GENERIC_NAME_WORDS = new Set([
  'lecture', 'notes', 'note', 'problem', 'problems', 'set', 'sets', 'homework',
  'assignment', 'assignments', 'reading', 'guide', 'slides', 'slide', 'lesson',
  'course', 'chapter', 'unit', 'week', 'day', 'part', 'section', 'the', 'a', 'an', 'of', 'and', 'for',
]);

function significantNameWords(name: string): string[] {
  return name
    .split(/[^a-zA-Z0-9]+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC_NAME_WORDS.has(w.toLowerCase()));
}

async function findMaterialByName(
  classId: string,
  normalizedQuestion: string
): Promise<{ id: string; name: string; content: string } | null> {
  const db = createAdminClient();
  const { data: sections } = await db.from('sections').select('id').eq('class_id', classId);
  const sectionIds = (sections ?? []).map((s) => s.id as string);
  if (sectionIds.length === 0) return null;

  const { data, error } = await db
    .from('materials')
    .select('id, name, content')
    .in('section_id', sectionIds)
    .neq('access', 'Hidden');
  if (error) throw new Error(error.message);

  // Two-tier match, most confident first: (1) the question contains the
  // material's full name verbatim ("Problem Set 2"), or (2) failing
  // that, every distinctive word in the name shows up somewhere in the
  // question ("the syllabus" -> "Course Syllabus," since "course" is
  // generic and only "syllabus" needs to match). Tier 2 only fires when
  // there's at least one distinctive word to check — a name made up
  // entirely of generic words never matches on tier 2 alone.
  let best: { id: string; name: string; content: string } | null = null;
  let bestScore = 0;
  for (const m of data ?? []) {
    if (!m.content) continue;
    const normalizedName = normalizeForMatch(m.name as string);
    let score = 0;
    if (normalizedName.length >= MIN_MATERIAL_NAME_MATCH_LENGTH && normalizedQuestion.includes(normalizedName)) {
      score = 2;
    } else {
      const words = significantNameWords(m.name as string);
      if (words.length > 0 && words.every((w) => normalizedQuestion.includes(normalizeForMatch(w)))) {
        score = 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = { id: m.id as string, name: m.name as string, content: m.content as string };
    }
  }
  return best;
}

// Class-wide fallback for when nothing is explicitly in scope — a
// student naming a specific problem in a bare message ("can we work on
// problem set 2 question 4?") with nothing attached and no main section
// selected used to mean the walkthrough system had no candidate material
// to check that reference against at all, and silently never engaged.
// Name match first (cheap, precise when it hits — findMaterialByName
// above), semantic search as the real fallback, since a name match alone
// misses phrasing that doesn't happen to repeat the filename's own
// distinctive words ("problem set 2" doesn't say "derivatives," so
// findMaterialByName's word-overlap check alone would miss
// problem_set_2_derivatives.pdf even though it's obviously the right
// file). Callers gate when this runs — it's a real embedding + search
// call, not free, so it shouldn't fire on every plain conversational
// turn that has nothing to do with a specific problem.
export async function findLikelyMaterials(
  classId: string,
  question: string,
  names: NameFields
): Promise<{ id: string; name: string; content: string }[]> {
  const scrubbedQuestion = scrubNames(question, names);
  const normalizedQuestion = normalizeForMatch(scrubbedQuestion);

  const namedMaterial = await findMaterialByName(classId, normalizedQuestion);
  if (namedMaterial) return [namedMaterial];

  const DISCOVERY_CHUNK_COUNT = 6;
  const queryEmbedding = await embedQuery(scrubbedQuestion);
  const chunks = await matchChunks(classId, queryEmbedding, DISCOVERY_CHUNK_COUNT);
  const materialIds = [...new Set(chunks.map((c) => c.materialId))];
  return getMaterialsByIds(materialIds);
}

// "Give me the questions for problem 4" is asking for one numbered item
// out of a material, not the whole document — heuristic, not exact:
// looks for a line that opens with "N." or "N)" (optionally wrapped in
// a LaTeX \section*{...}), which is how every problem set here numbers
// its parts in practice. Best-effort: if nothing matches, the caller
// falls back to returning the whole material rather than nothing.
// Exported — also the cache-key resolver for cached problem walkthroughs
// (src/lib/chat/walkthrough.ts), which reuses this exact regex rather
// than a second copy of it.
export const NUMBERED_ITEM_QUERY = /\b(?:problem|question|part|number|#)\s*#?\s*(\d{1,3})\b/i;
const NUMBERED_HEADING = /^\s*(?:\\section\*\{)?\s*(\d{1,3})[.)]\s*/gm;

export function extractNumberedItem(content: string, itemNumber: number): string | null {
  const headings = [...content.matchAll(NUMBERED_HEADING)].map((m) => ({
    index: m.index ?? 0,
    number: Number(m[1]),
  }));
  const targetIdx = headings.findIndex((h) => h.number === itemNumber);
  if (targetIdx === -1) return null;
  const end = targetIdx + 1 < headings.length ? headings[targetIdx + 1].index : content.length;
  const excerpt = content.slice(headings[targetIdx].index, end).trim();
  return excerpt.length > 0 ? excerpt : null;
}

// Ingestion-time enumeration (problem/topic quantification) — same
// heading pattern extractNumberedItem already uses, just collecting
// every number found instead of extracting one. Deliberately the
// deterministic half of a union with the classifier's own reported
// list (src/lib/ingest/pipeline.ts): regex catches this course's actual
// numbering convention reliably; the model's list supplements whatever
// a different convention would miss. Neither is trusted alone.
export function enumerateNumberedItems(content: string): number[] {
  const numbers = new Set([...content.matchAll(NUMBERED_HEADING)].map((m) => Number(m[1])));
  return [...numbers].sort((a, b) => a - b);
}

// Applied wherever notes-only would otherwise hand back a whole
// material — if the question named a specific numbered item, narrow
// each material down to just that excerpt (labeled so it's clear which
// problem it is); if extraction doesn't find that number in any of
// them, fall back to the full material(s) rather than returning nothing.
function narrowToNumberedItem<T extends { name: string; content: string }>(materials: T[], itemNumber: number): T[] {
  const narrowed = materials
    .map((m) => {
      const excerpt = extractNumberedItem(m.content, itemNumber);
      return excerpt ? { ...m, name: `${m.name} — Problem ${itemNumber}`, content: excerpt } : null;
    })
    .filter((m): m is T => m !== null);
  return narrowed.length > 0 ? narrowed : materials;
}

// The chunker's own ~100-char overlap window (src/lib/ingest/chunk.ts)
// means two adjacent top-K hits from the same material often repeat
// that shared text and each cut off mid-word at their own boundary —
// splice any pair whose tail/head textually overlap into one continuous
// block instead of showing both fragments side by side.
const MIN_MERGE_OVERLAP = 40;

function mergeOverlap(a: string, b: string): string | null {
  const maxOverlap = Math.min(a.length, b.length, 300);
  for (let len = maxOverlap; len >= MIN_MERGE_OVERLAP; len--) {
    if (a.slice(-len) === b.slice(0, len)) return a + b.slice(len);
  }
  return null;
}

function mergeOverlappingChunks(chunks: MatchedChunk[]): MatchedChunk[] {
  const result: MatchedChunk[] = [];
  for (const chunk of chunks) {
    let merged = false;
    for (let i = 0; i < result.length; i++) {
      if (result[i].materialId !== chunk.materialId) continue;
      const forward = mergeOverlap(result[i].content, chunk.content);
      if (forward) {
        result[i] = { ...result[i], content: forward };
        merged = true;
        break;
      }
      const backward = mergeOverlap(chunk.content, result[i].content);
      if (backward) {
        result[i] = { ...result[i], content: backward };
        merged = true;
        break;
      }
    }
    if (!merged) result.push(chunk);
  }
  return result;
}

// Notes-only mode (outline.md #18) needs a narrower retrieval shape than
// real chat, not the same one. retrieveContext's backbone+broad-sweep
// walk exists so a *generative* answer has continuity material to draw
// on if needed — but with no model to filter it, showing that whole
// walk straight to the student means irrelevant material (the syllabus,
// unrelated earlier sections) shows up alongside whatever they actually
// asked for. This never calls an LLM either, matching notes-only's whole
// point for AI-skeptical students — the fix is a better-shaped retrieval,
// not a model call to clean up an overly broad one.
export async function retrieveNotesOnlyContext(
  classId: string,
  question: string,
  names: NameFields,
  mainSectionId?: string,
  attachedMaterialIds: string[] = []
): Promise<RetrievedContext> {
  const scrubbedQuestion = scrubNames(question, names);
  // "Give me the questions for problem 4" — if a specific numbered item
  // is named, narrow whatever material(s) below resolve to down to just
  // that excerpt instead of the whole file, wherever it's found.
  const numberedMatch = scrubbedQuestion.match(NUMBERED_ITEM_QUERY);
  const itemNumber = numberedMatch ? Number(numberedMatch[1]) : null;

  // Individually picked files win outright — the student said "these
  // specific files," so show exactly those and nothing else.
  if (attachedMaterialIds.length > 0) {
    const attachedMaterials = await getMaterialsByIds(attachedMaterialIds);
    if (attachedMaterials.length > 0) {
      const narrowed = itemNumber !== null ? narrowToNumberedItem(attachedMaterials, itemNumber) : attachedMaterials;
      return {
        attachedMaterials: narrowed,
        backboneSections: [],
        broadSweep: [],
        validMaterials: attachedMaterials.map((m) => ({ id: m.id, name: m.name })),
      };
    }
  }

  // No specific files, but a main context section is set — treat it the
  // same way an explicit attachment has always worked here: in full.
  if (mainSectionId) {
    const materials = await getAttachedSectionMaterials(mainSectionId);
    if (materials.length > 0) {
      const narrowed = itemNumber !== null ? narrowToNumberedItem(materials, itemNumber) : materials;
      return {
        attachedMaterials: narrowed,
        backboneSections: [],
        broadSweep: [],
        validMaterials: materials.map((m) => ({ id: m.id, name: m.name })),
      };
    }
  }

  const normalizedQuestion = normalizeForMatch(scrubbedQuestion);

  const namedMaterial = await findMaterialByName(classId, normalizedQuestion);
  if (namedMaterial) {
    const narrowed = itemNumber !== null ? narrowToNumberedItem([namedMaterial], itemNumber) : [namedMaterial];
    return {
      attachedMaterials: narrowed,
      backboneSections: [],
      broadSweep: [],
      validMaterials: [{ id: namedMaterial.id, name: namedMaterial.name }],
    };
  }

  // No name match — a plain top-K similarity search, deliberately not
  // the sequence-aware backbone walk. Notes-only wants the passages
  // actually relevant to the question, not everything a generative
  // answer might also want for continuity. Overlapping adjacent hits
  // from the same material are merged (mergeOverlappingChunks) so the
  // reply doesn't repeat the chunker's own overlap window as two
  // disconnected, mid-word-cut fragments.
  const NOTES_ONLY_CHUNK_COUNT = 6;
  const [sections, queryEmbedding] = await Promise.all([getClassSections(classId), embedQuery(scrubbedQuestion)]);
  const rawChunks = await matchChunks(classId, queryEmbedding, NOTES_ONLY_CHUNK_COUNT);
  const chunks = mergeOverlappingChunks(rawChunks);
  const materialNames = await getMaterialNames(chunks.map((c) => c.materialId));
  const backboneSections = groupChunksBySection(sections, chunks, materialNames);

  return {
    attachedMaterials: [],
    backboneSections,
    broadSweep: [],
    validMaterials: [...materialNames].map(([id, name]) => ({ id, name })),
  };
}

export async function retrieveContext(
  classId: string,
  question: string,
  names: NameFields,
  mainSectionId?: string,
  attachedMaterialIds: string[] = []
): Promise<RetrievedContext> {
  // Embedding is its own outbound OpenAI call, independent of chatComplete's
  // scrub step — scrub here too, or a raw name in the question would leak
  // to the embeddings endpoint even though the eventual chat reply is clean.
  const scrubbedQuestion = scrubNames(question, names);
  const [sections, queryEmbedding, attachedMaterials] = await Promise.all([
    getClassSections(classId),
    embedQuery(scrubbedQuestion),
    getMaterialsByIds(attachedMaterialIds),
  ]);

  const semanticHits = await matchChunks(classId, queryEmbedding, ROOT_SEARCH_COUNT);
  // The main context section is a root candidate only — it no longer
  // implies "dump this section's materials" the way a single attachment
  // used to (Step 3.14 separates the two: which section anchors
  // retrieval vs. which files get sent in full). Explicitly picking a
  // section's files via attachedMaterialIds still gets them included in
  // full, same as before, just via the general attachedMaterials path.
  const root = findRootSection(sections, semanticHits, mainSectionId);

  // A material already sent in full (attachedMaterials) is excluded from
  // the chunk search below — otherwise its content would appear twice in
  // the same prompt, once whole and once again as smaller retrieved
  // chunks alongside it.
  const attachedIds = new Set(attachedMaterialIds);

  let backboneChunks: MatchedChunk[] = [];
  const backbone = root ? buildBackbone(sections, root) : [];
  if (root) {
    const rawBackbone = await matchChunks(classId, queryEmbedding, BACKBONE_CHUNK_COUNT, backbone.map((s) => s.id));
    backboneChunks = mergeOverlappingChunks(rawBackbone.filter((c) => !attachedIds.has(c.materialId)));
  }

  const totalBackboneHits = backboneChunks.length;
  let sweepChunks: MatchedChunk[] = [];
  const alreadyIncludedSections = new Set(backboneChunks.map((c) => c.sectionId));
  if (totalBackboneHits < MIN_BACKBONE_HITS) {
    const rawSweep = await matchChunks(classId, queryEmbedding, BROAD_SWEEP_COUNT);
    sweepChunks = mergeOverlappingChunks(
      rawSweep.filter((c) => !alreadyIncludedSections.has(c.sectionId) && !attachedIds.has(c.materialId))
    );
  }

  // One lookup for every material name this turn's context touches —
  // attached materials already carry their own name, so only chunk-level
  // material ids (backbone + sweep) need resolving here.
  const materialNames = await getMaterialNames([...backboneChunks, ...sweepChunks].map((c) => c.materialId));

  const backboneSections = groupChunksBySection(backbone, backboneChunks, materialNames);
  const broadSweep = groupChunksBySection(sections, sweepChunks, materialNames);

  const validMaterials = new Map<string, string>();
  for (const m of attachedMaterials) validMaterials.set(m.id, m.name);
  for (const [id, name] of materialNames) validMaterials.set(id, name);

  return {
    attachedMaterials,
    backboneSections,
    broadSweep,
    validMaterials: [...validMaterials].map(([id, name]) => ({ id, name })),
  };
}
