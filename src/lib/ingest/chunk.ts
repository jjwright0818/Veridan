// Simple character-window chunker — deliberately not semantic/token-aware
// per "lightweight custom pipeline, no LangChain/LlamaIndex" (claude/CLAUDE.md).

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 100;

export function chunkText(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= CHUNK_SIZE) return [trimmed];

  const chunks: string[] = [];
  let start = 0;
  while (start < trimmed.length) {
    const end = Math.min(start + CHUNK_SIZE, trimmed.length);
    chunks.push(trimmed.slice(start, end).trim());
    if (end === trimmed.length) break;
    start = end - CHUNK_OVERLAP;
  }
  return chunks.filter((c) => c.length > 0);
}
