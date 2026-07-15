-- Vector similarity search for the student chat's retrieval pipeline.
-- Deliberately only ever selects from `chunks`, never `chunks_hidden` —
-- there is no parameter that could widen it to the excluded table. That
-- physical separation (not a filter this function could get wrong) is
-- what keeps Hidden-access material out of anything a student can query.
--
-- Joins through materials -> sections to scope by class_id, since chunks
-- has no direct class_id column — section_id in chunks.metadata is a
-- denormalized convenience field, not the authoritative source.
create or replace function match_chunks(
  query_embedding vector(1536),
  target_class_id uuid,
  match_count int default 8,
  filter_section_ids uuid[] default null
)
returns table (
  chunk_id uuid,
  material_id uuid,
  section_id uuid,
  content text,
  similarity float
)
language sql stable
as $$
  select
    chunks.id as chunk_id,
    chunks.material_id,
    materials.section_id,
    chunks.content,
    1 - (chunks.embedding <=> query_embedding) as similarity
  from chunks
  join materials on materials.id = chunks.material_id
  join sections on sections.id = materials.section_id
  where sections.class_id = target_class_id
    and (filter_section_ids is null or materials.section_id = any(filter_section_ids))
  order by chunks.embedding <=> query_embedding
  limit match_count;
$$;
