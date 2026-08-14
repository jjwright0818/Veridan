# Veridan Codebase Audit

Read-only discovery. No files modified. All claims below are anchored to file paths and line numbers as of this audit. Where behavior could not be confirmed from static reading (e.g. real token counts, real latency), it is marked **unmeasured** rather than estimated as fact.

---

## 1. LLM Call Inventory

Every outbound call to Anthropic, OpenAI, or Mathpix lives in exactly four files: `src/lib/llm/anthropic.ts`, `src/lib/llm/openai.ts` (all model calls), and `src/lib/ingest/mathpix.ts` (all Mathpix calls, invoked from `src/lib/ingest/pipeline.ts` and `src/lib/ingest/docx.ts`). Confirmed by grep for `.messages.create(`, `.responses.create(`, `.embeddings.create(`, and `mathpix.com` across `src/` — no other call sites exist. No Batch API (Anthropic Message Batches or OpenAI Batches) is used anywhere; every call is synchronous/real-time.

### 1.1 Anthropic (`src/lib/llm/anthropic.ts`)

| # | Function | Line (call) | Model | Trigger |
|---|---|---|---|---|
| A1 | `anthropicChatComplete` | 100 | `claude-sonnet-5` (const `MODEL`, line 33) | Per student message, ordinary (non-walkthrough) chat |
| A2 | `anthropicGenerateWalkthrough` | 123 | `claude-sonnet-5` | Cache-miss only, ≤1× per (material, problem_number, provider_family) ever |
| A3 | `anthropicWalkthroughDelivery` | 151 | `claude-haiku-4-5` (const `WALKTHROUGH_TURN_MODEL`, line 39) | Per turn while a walkthrough is active; up to 2× in one turn (initial attempt + post-escalation redelivery) |
| A4 | `anthropicWalkthroughRoute` | 178 | `claude-haiku-4-5` | **Every** real (non-notes-only) chat turn, unconditionally |
| A5 | `anthropicWalkthroughEscalation` | 201 | `claude-sonnet-5` | Conditionally, 0–1× per turn, only when the router or the delivery model flags the turn as outside given guidance |

**A1 — `anthropicChatComplete`, system prompt** (built by `buildTutorSystemPrompt`, `src/lib/rag/prompt.ts:13-84`, quoted in full):

> You are a tutor for this specific course, standing in for the teacher.
> Everything you're given below is drawn from this teacher's own materials,
> in the order they actually taught it — treat it as the source of truth
> for what the student has seen and how it was framed, not just topically
> related background.
>
> Use it as the backbone for helping the student work through their
> question or problem. Prefer methods and steps shown in the material
> you've been given over generic alternative approaches, even if a
> different method is equally valid — the goal is continuity with how
> this class has been taught, not just a correct answer. Guide the student
> toward understanding rather than simply stating final answers, especially
> for anything that looks like a graded problem.
>
> Never invent a specific example, problem, or number and present it as
> if it came from the teacher's material. Only cite a worked example,
> practice problem, or exact figure if it is verbatim in the context
> below. If you want to illustrate a method and the exact problem you'd
> like isn't in what you were given, either use one that actually is
> there, or clearly label a new one as your own example, not the
> teacher's ("here's an example I'm making up to illustrate this" or
> similar) — never blur the two together.
>
> If the provided material doesn't actually cover what's being asked, say
> so plainly rather than inventing something that sounds plausible. This
> is about topic coverage, not self-doubt: if the context below already
> grounds your answer, don't undercut it with a disclaimer about not
> being sure you have "the real" problem in front of you — you do, it's
> right there. A student naming a specific problem number that genuinely
> isn't in scope is handled before you're ever called (see
> src/lib/chat/walkthrough.ts's verifyProblemNumber and route.ts's
> handling when it fails) — that's not something to hedge about here.
>
> If you offer a supplementary tip, mnemonic, or alternate way of
> thinking about something beyond what's in the material, that's fine as
> long as it doesn't conflict with the method or framing the material
> actually shows — but offer it as itself, with no claim about whose
> preference it reflects. Never attribute it to "the teacher," "your
> instructor," or a hedge like "some instructors prefer..." unless that
> preference is actually stated in the material you were given.
>
> Whenever your answer involves working through a problem with more than
> one step, make each step visually distinct — never blend a sequence of
> steps into a single flowing paragraph. Give each one its own line, led
> by a short bolded label ("**Step 1: ...**") or a number, with the actual
> computation on its own display equation rather than embedded mid-sentence.
> A student should be able to scan straight down the steps and see exactly
> where they are, not have to parse them out of prose. This isn't only for
> multi-step sequences — a single important result (a derivative, a
> simplified expression, a final answer) is usually worth its own display
> equation too, not folded into a sentence, even when nothing else around
> it needs step-by-step formatting.
>
> Format math with dollar signs — $...$ for inline, $$...$$ for a
> display equation on its own line — not \\(...\\) or \\[...\\].
>
> Alongside your reply, you're also tagging this exchange for the
> teacher's own benefit (they'll never see the raw tags, just an
> aggregated "recurring struggles" view later) — fill in:
> - "topic": a short, general concept name for what this exchange is
>   about (e.g. "quotient rule"), or null if it doesn't fit one cleanly.
> - "struggling": true only if the student's message shows real
>   difficulty with the material (confusion, a wrong approach, repeated
>   attempts) — not just "asked a question." Most exchanges are false.
> - "material": if this exchange is clearly about one specific assignment
>   or document from the context you were given, name it exactly as
>   labeled there (e.g. "Homework 4") plus a short problem label if one is
>   identifiable (e.g. "Question 3") — otherwise null. Never invent a
>   material name that isn't literally one of the labels in your context;
>   if you're not sure which one it is, use null instead of guessing.

- **Dynamic content inserted**: retrieved course context (`buildUserPromptWithContext`, `src/lib/rag/prompt.ts:434-436`, built from `retrieveContext`, `src/lib/rag/retrieve.ts:504-571`) + full conversation history + student's message, appended as the final user turn (`anthropic.ts:76-98`). An ad hoc student file attachment (PDF/image) is inlined as a native `document`/`image` content block on this turn only (`anthropic.ts:82-95`).
- **Input/output size**: history is the **full, untruncated session history** (see §5) — grows unboundedly for the life of a session. Retrieved context is bounded per-turn: up to `BACKBONE_CHUNK_COUNT=14` + `BROAD_SWEEP_COUNT=8` chunks of ≤1000 chars each (`retrieve.ts:79-81`, `chunk.ts:4`), plus any explicitly attached materials in full (unbounded by chunk size). Output capped at `MAX_OUTPUT_TOKENS=4096` (`chat.ts:66`). Real token counts: **unmeasured** (no logging of `response.usage` found outside the rate-limit counter, which only records output tokens, not a full breakdown).
- **Caching**: `cache_control: ephemeral` on the system prompt (`anthropic.ts:106`) and on the last history turn (`buildHistoryMessages`, `anthropic.ts:58-64`) — full prior-history prefix is cache-eligible on every subsequent turn.
- **Batching**: none.

**A3/A4 — walkthrough delivery/router system prompts**: quoted in full already in the conversation context above (`walkthrough-delivery.ts:14-97`, `walkthrough-router.ts:22-139`); not re-quoted here to avoid duplication — see those files directly.

- **A3 dynamic content**: windowed walkthrough content (`buildWindowedContext`, `walkthrough.ts:395-418`) — full title+expression+guidance for every step up to and including the student's current step, bare title only for the next step, nothing for steps beyond that (the actual leak-prevention mechanism, not a prompt instruction). On escalation redelivery, a second block of "newly worked out guidance" is appended (`route.ts:521,558`). Size grows with `currentStep` (bounded by the problem's own step count, typically small — unmeasured in the general case).
- **A4 dynamic content**: `buildRouterContext` (`walkthrough.ts:435-455`) — this is the **only place** a cheap/jailbreakable-tier model is given the **full, un-windowed** solution for the active problem (explicit design tradeoff, justified because the router's output is 6 structured fields, never prose — `walkthrough.ts:427-434`), plus full content of every candidate material in scope. History is truncated to the last `MAX_ROUTER_HISTORY_TURNS=16` turns (`chat.ts:79,301`) — the **only** call site in the codebase that truncates history.
- **Caching**: both A3 and A4 use `cache_control: ephemeral` on system + last history turn, same mechanism as A1.

**A2 — `anthropicGenerateWalkthrough`**: instructions from `buildGenerateWalkthroughInstructions` (`generate-walkthrough.ts:13-77`, quoted in full above in conversation context) sent as a **single user message**, no `system` field at all (`anthropic.ts:118-131`) — this call has **no prompt caching**, which is consistent with it being a one-time call with no repeated prefix. Dynamic content: the problem text plus every retrieved-context chunk relabeled as `C1, C2, ...` (`walkthrough.ts:197-209`). Output capped at `MAX_WALKTHROUGH_TOKENS=8192`.

**A5 — `anthropicWalkthroughEscalation`**: system prompt is `buildWalkthroughEscalationSystemPrompt()` (`walkthrough-escalation.ts:15-53`, quoted in full above) concatenated with `buildFullContext(walkthrough)` (every step, in full) and a second RAG pull scoped to the student's specific question (`route.ts:165-177`, `buildEscalationSystemPrompt`). **Notable finding**: unlike A1/A3/A4, this call passes `system` as a **plain string**, not `[{type:'text', text: system, cache_control:...}]` (`anthropic.ts:204`) — **no prompt caching on this call**, despite it carrying the single largest static payload in the walkthrough system (the entire worked solution + a fresh RAG pull, re-sent from scratch on every escalation, never cached even though the walkthrough content itself is static and reused across students). No conversation history sent (single-shot). Output capped at 8192 but real output ("just the math for one gap") is likely a small fraction of that — unmeasured.

### 1.2 OpenAI (`src/lib/llm/openai.ts`)

Two API keys are used, split by purpose: `OPENAI_CHAT_API_KEY` for student-facing chat/walkthrough calls (`createOpenAIChatClient`, line 28), `OPENAI_INGESTION_API_KEY` for classification and embeddings (`createOpenAIClient`, line 22).

| # | Function | Line (call) | Model | Trigger |
|---|---|---|---|---|
| O1 | `openaiChatComplete` | 92 | `gpt-5.6-terra` (const `CHAT_MODEL`, line 45) | Mirrors A1 — the GPT-side of the student's model picker |
| O2 | `openaiGenerateWalkthrough` | 114 | `gpt-5.6-terra` | Mirrors A2 |
| O3 | `openaiWalkthroughDelivery` | 141 | `gpt-5.6-luna` (const `WALKTHROUGH_TURN_MODEL`, line 56) | Mirrors A3 |
| O4 | `openaiWalkthroughRoute` | 169 | `gpt-5.6-luna` | Mirrors A4 |
| O5 | `openaiWalkthroughEscalation` | 195 | `gpt-5.6-terra` | Mirrors A5 |
| O6 | `classifyAndReview` | 298 | `gpt-5.4-mini` (const `EXTRACT_MODEL`, line 34) | Per teacher material upload |
| O7 | `embed` | 327 | `text-embedding-3-small` (const `EMBED_MODEL`, line 35) | Per material **approval** (post-review), batched across all of that material's chunks in one call |

O1–O5 use the same system prompts as A1–A5 (shared builder functions imported from `src/lib/rag/prompt.ts` and `src/lib/llm/prompts/`) — same dynamic-content and sizing notes apply. All five carry a hardcoded `reasoning: { effort: 'xhigh' }` (lines 100, 118, 149, 177, 200) — a code comment (`openai.ts:39-44`) states this is deliberate because these models default to `medium` effort otherwise, which the comment claims benchmarks meaningfully weaker; this claim is **not independently verified in this audit**.

**Caching**: no explicit `cache_control` anywhere in this file — a comment (`openai.ts:62-66`) asserts OpenAI's automatic prompt caching covers any repeated prefix without opt-in. This is **not verified by this audit** (no cache-hit telemetry read anywhere in the code) — it's a documented assumption, not a measured behavior.

**O6 — `classifyAndReview` system/instructions** (`buildClassifyAndReviewPrompt`, composed from `buildClassificationInstructions` + `buildReviewInstructions`, all in `src/lib/llm/prompts/`, quoted in full above in conversation context): sent as `input_text` inside the single user message content array, **not** via the Responses API's `instructions` field (`openai.ts:275-301`) — unlike O1–O5, there is no separated "system" channel for this call at all.

- **Dynamic content**: full extracted document text (potentially the entire PDF/DOCX transcription, unbounded — this runs **before** chunking), the original filename, up to 6 named existing-sections-with-item-lists for classification context, any Mathpix-flagged lines, and any embedded images as base64 `input_image` blocks (`openai.ts:275-296`).
- **Notable finding**: this call sets **no `max_output_tokens`** (`openai.ts:298-301`) — every other OpenAI call in this file caps output; this one does not.
- **Input/output size**: scales directly with document length and image count; a large PDF's full extracted text is sent as one block. **Unmeasured** in practice.

**O7 — `embed`**: no prompt/instructions at all — raw `texts: string[]` array of chunk contents (each ≤1000 chars, `chunk.ts:4`) passed directly to `embeddings.create` (`openai.ts:327`). Batched: `embedMaterial` (`pipeline.ts:215-256`) chunks a material's full `content` via `chunkText` and embeds every chunk in one call.

### 1.3 Mathpix (`src/lib/ingest/mathpix.ts`)

Not an LLM call (OCR/document-conversion API), included per the request's explicit scope.

- **Trigger**: `convertToMarkdown(fileUrl)` (`mathpix.ts:111-149`) is called from `getMaterialText` (`pipeline.ts:78-88`) for every PDF/PPTX upload unconditionally, and from `extractDocxContent` (`docx.ts:86-113`) for a DOCX **only if** it structurally contains an embedded image or a native Word equation object (`docx.ts:90-96`) — plain-text DOCX files never touch Mathpix (mammoth handles them directly, `docx.ts:87-88`).
- **Flow**: submit job (`POST /v3/pdf`, `mathpix.ts:112-124`, `improve_mathpix: false` to opt out of Mathpix's own training retention) → poll `GET /v3/pdf/{id}` every 2s up to a 120s timeout (`mathpix.ts:131-146`) → fetch `.mmd` markdown result and `.lines.json` per-line confidence (`mathpix.ts:137-140`, `154-186`).
- **No caching/batching**: each upload is a fresh synchronous job; no request-level caching applies (this is not an LLM completion endpoint).

---

## 2. Agent Flow — One Student Message, End to End

Entry point: `POST /api/chat` (`src/app/api/chat/route.ts:179-636`). All hop numbers below reference this file unless noted.

1. **Parse & validate** (`route.ts:180-232`): parses JSON or multipart body (`parseRequest`, lines 106-133), validates `classId`/`message`, validates an optional attached file (≤1MB, allow-listed MIME types), checks class access (`requireClassAccess`, `src/lib/rag/auth.ts`), checks the per-IP daily output-token budget (`checkLimit`, `src/lib/chat/rateLimit.ts:37-48`) **before any model or embedding call**.
2. **Notes-only short-circuit** (lines 244-247): if `model === 'notes-only'`, calls `retrieveNotesOnlyContext` (`src/lib/rag/retrieve.ts:425-502`) and returns `buildNotesOnlyReply` (`src/lib/rag/prompt.ts:445-469`) directly — **no LLM call, no persistence, no walkthrough involvement at all**. This is a genuine dead end from the rest of the flow, by design.
3. **Session resolution** (lines 253-256): loads or creates a `chat_sessions` row (`getOwnedSession`/`createSession`, `src/lib/chat/history.ts`), loads **full** message history (`getSessionHistory`, no `LIMIT`).
4. **Effective main-section resolution** (lines 269-277): resolves which section anchors retrieval this turn — explicit `mainSectionId` → derived from first attached material's section (`getMaterialSectionId`, `walkthrough.ts:167-172`) → persisted `chat_sessions.attached_section_id` (`getSessionSection`, `history.ts:104-109`) — and persists it forward if changed (`updateSessionSection`).
5. **Router hop** (lines 290-305) — **this is the routing decision logic**, and it is the sole entry point into the cached-walkthrough system:
   - `getActiveProgressForSession` (`walkthrough.ts:315-334`) — any walkthrough this session already touched, scoped to the chosen provider family.
   - `getCandidateMaterials` (`walkthrough.ts:47-54`) — explicit-scope-only materials (attached files, or the whole main section) — no discovery yet.
   - `buildRouterContext` (`walkthrough.ts:435-455`) assembles the router's input (full active-walkthrough content if any, + candidate materials in full).
   - `walkthroughRouteComplete` (`src/lib/llm/chat.ts:292-309`) → routes to A4/O4 depending on the student's picked model. **Receives**: system prompt + router context + last 16 history turns + raw message. **Returns**: `WalkthroughRouteResult` — `onTopic`, `problemNumber`, `continuingActiveWalkthrough`, `resolvedStepIndex`, `problemComplete`, `needsEscalation`, `struggling`, plus token usage.
6. **Off-topic branch** (lines 307-321): if `!router.onTopic`, returns a **template string** (`buildOffTopicReply`, lines 139-144, no model call) and persists both turns. Terminal.
7. **Problem-number resolution** (lines 323-359): the router's `problemNumber` is combined with two deterministic regex backstops — `NUMBERED_ITEM_QUERY` (`retrieve.ts:347`, "problem 5"/"question 5"/"#5") and `NEXT_PROBLEM_PHRASE` (`route.ts:77`, "next problem"/"move on", only anchored when a walkthrough is already active). These backstops are explicitly documented as widening what counts as "a number was named," never widening what counts as a verified match (lines 323-334).
8. **Walkthrough resolution branch** (lines 361-411):
   - If staying on the already-active walkthrough (no different problem number named): reuse it, floor `currentStep` at the max of the router's resolved step and the stored progress (never regresses, line 363).
   - Else, if a problem number was named: `verifyProblemNumber` (`walkthrough.ts:82-119`) re-extracts the problem from real material content (explicit-scope candidates → the active walkthrough's own material as fallback → class-wide semantic discovery via `findLikelyMaterials`, `retrieve.ts:320-336`, only reached here). If it fails to verify, returns a deterministic `buildProblemNotFoundReply` (line 149-151) — **no model call for this failure path** — and the turn ends (lines 385-399).
   - If verified: `getOrCreateWalkthrough` (`walkthrough.ts:258-271`) — cache hit reads `problem_walkthroughs` directly; cache miss triggers A2/O2 generation (gated by a per-class daily cap, `checkGenerationLimit`, `rateLimit.ts:104-114`; a capped miss falls through to ordinary chat, not an error).
9. **Delivery hop(s)** (lines 413-593) — three mutually exclusive destinations once a walkthrough is resolved:
   - **`problemComplete` branch** (427-457): one `walkthroughDeliveryComplete` call (→ A3/O3) with `buildFullContext` (no windowing — nothing left to protect), a hardcoded congratulatory instruction appended. Terminal.
   - **First-turn orientation branch** (459-496): reached only when this is the student's first turn on this problem *and* the router couldn't resolve a step — one delivery call with `buildWindowedContext(walkthrough, 0)`, asking the student where to start rather than assuming step 1. Terminal.
   - **Normal delivery branch** (498-571): one delivery call with `buildWindowedContext(walkthrough, currentStep)`. Two sub-paths converge on a second delivery call: (a) `router.needsEscalation` is true → escalate immediately before any delivery attempt; (b) delivery's own `onTrack` comes back false → escalate *after* the first attempt. Either way, escalation is `walkthroughEscalationComplete` (→ A5/O5, with `buildEscalationSystemPrompt` fusing `buildFullContext` + a fresh `retrieveContext` scoped to the student's question), followed by a **second** delivery call with the escalation's output folded into the system prompt as "newly worked out guidance." The escalation's answer is also written back into the cache via `appendCommonQuestion` (`walkthrough.ts:370-387`) so future students hitting the same gap don't re-escalate.
   - `advanceStep` persists the (never-regressing) step; `appendMessage` persists both turns (scrubbed); `recordUsage` updates the per-IP rate-limit counter with **only** output tokens.
10. **Fallthrough to ordinary chat** (lines 594-632): reached only if step 5–9 never resolved a walkthrough (no active session walkthrough, no valid problem number). `retrieveContext` (full backbone+broad-sweep retrieval, `retrieve.ts:504-571`) → `chatComplete` (→ A1/O1) → persist → return.

**Dead code / unreached paths found**: none in the walkthrough/chat flow itself. The prior regex-based `resolveProblemReference` resolver referenced in several comments (e.g. `walkthrough-router.ts:3`, `route.ts:327`) has been fully deleted — no remaining file or function by that name exists (confirmed by grep). `getWalkthrough` (`walkthrough.ts:150-165`) is exported but only ever called from **within the same file** (`generateWalkthrough`'s unique-constraint race fallback, line 243; `getOrCreateWalkthrough`, line 263) — not dead, but not used cross-module either. `src/lib/demo-chat.ts` looks legacy by name but is live: it now only exports a shared message-id counter (`nextMessageId`), imported by `ChatPage.tsx:5` — its own comment (lines 1-5) confirms all canned-reply content was removed once both student and teacher-preview chat moved to the real `/api/chat` endpoint.

---

## 3. Data Models

All tables live in the main Supabase project (`supabase/migrations/0001`–`0008`), accessed exclusively via the service-role client `createAdminClient()` (`src/lib/db/admin.ts`) — every table has RLS enabled with **zero policies**, so authorization is entirely enforced in Next.js API routes, not in Postgres.

### 3.1 Walkthrough cache — `problem_walkthroughs` (`0007_walkthroughs_and_rate_limits.sql`)

```
id                uuid pk
material_id       uuid fk -> materials, on delete cascade
problem_number    integer
problem_text      text            -- re-extracted via extractNumberedItem each cache lookup for consistency, not trusted as static
provider_family   text check in ('claude','gpt4')
steps             jsonb           -- WalkthroughStep[]: index, title, expression, guidance, citedLabels, requiresAttempt, commonQuestions[]
citations         jsonb           -- { [label]: { materialId, materialName, excerpt } }
created_at        timestamptz
unique (material_id, problem_number, provider_family)
```

- **Written**: `walkthrough.ts:generateWalkthrough` (lines 223-235, insert), `walkthrough.ts:appendCommonQuestion` (lines 370-387, update — self-improving cache, folds a successful escalation's answer back into `steps[i].commonQuestions`, capped at `MAX_COMMON_QUESTIONS_PER_STEP=5` with substring-based dedup, lines 346-362).
- **Read**: `getWalkthrough` (lines 150-165, exact-match on the unique key), `getActiveProgressForSession` (lines 315-334, joined against `walkthrough_progress`).
- **Invalidation**: **none**. There is no update/delete path for `steps`/`citations` other than the additive `commonQuestions` append. A changed source material does not invalidate or regenerate an existing cached walkthrough for the same `(material_id, problem_number, provider_family)` — the unique constraint means a re-upload with the same material id and problem number would need a fresh row to differ, but nothing in the code deletes or versions an existing walkthrough when the underlying material content changes.
- **Answer-key equivalence**: explicitly called out in the migration's own comment (`0007...sql`, top) and in `walkthrough.ts:17-19` — never embedded/chunked (no `chunks`/`chunks_hidden` row is ever created from this table), and no student-reachable GET endpoint returns it directly (confirmed: no `/api/`... route selects from `problem_walkthroughs`; the only reads are server-side inside `walkthrough.ts`).

### 3.2 "Answer-key table" — no dedicated table; folded into `materials`

There is no separate answer-key table. An answer key is just a `materials` row with `access = 'Hidden'` (`0002_materials.sql`), which physically routes its chunks into `chunks_hidden` instead of `chunks` at embed time (`pipeline.ts:225-226,242`) — access-based exclusion is a **separate table**, not a row filter (`0004_match_chunks.sql`'s comment states `match_chunks` has no parameter that can reach `chunks_hidden` at all). The ingestion classifier is instructed to default to `Hidden` for anything that "looks like an answer key, solutions, or anything a student shouldn't see" (`extract-material.ts:68-71`), but this is an AI estimate — `materials.reviewed_at` stays null until a teacher confirms it (`0002...sql`), and access is teacher-editable pre-approval.

### 3.3 Student/session state

- **`chat_sessions`** (`0005_chat_history.sql`, renamed in `0006`): `id`, `class_id`, `owner_code` (student pseudonym or teacher's raw identity-project id — teachers are not pseudonymized), `owner_role` (`'student'|'teacher'`, added in `0006`, used to exclude teacher preview sessions from struggle insights, `insights.ts:36-43`), `title`, `attached_section_id` (fk → `sections`, the "which file is this conversation about" persistence — written by `createSession`/`updateSessionSection`, read by `getSessionSection`), `created_at`, `updated_at`.
- **`chat_messages`** (`0005`): `id`, `session_id`, `role`, `content` (**always scrubbed** — placeholder tokens, never a real name, per the migration's own comment), `model` (`'claude'|'gpt4'`, null for user turns), `topic`, `struggling`, `material_id` (fk, server-verified against real retrieval before storage — never trusted as a bare model self-report, `chat.ts:103-110`), `problem_label` (free text, **not** independently verified).
- **`walkthrough_progress`** (`0007`): `session_id` + `walkthrough_id` (unique pair — one session can touch multiple problems over its life), `current_step`, `updated_at`. This is the per-conversation windowing boundary consumed by `buildWindowedContext`.
- **`rate_limit_usage`** (`0007`): `ip_address` + `window_start` (date, fixed UTC-day window) unique pair, `output_token_count`. Tracks **output** tokens only, not input.
- **`walkthrough_generation_usage`** (`0007`): `class_id` + `window_start` unique pair, `generation_count` — a separate axis from the per-IP limit above, capping new (cache-miss) generations per class per day (default 30, `rateLimit.ts:97-101`); cache hits never touch this table.

### 3.4 pgvector setup

- **`chunks`** and **`chunks_hidden`** (`0002_materials.sql`) — identical shape, physically separate tables (not a shared table with an access filter): `id`, `material_id` (fk cascade), `content` (text), `embedding vector(1536)`, `chunk_index`, `metadata jsonb` (currently just `{ section_id, type }`, set at insert time in `pipeline.ts:249`), `created_at`.
- **What's embedded**: `material.content` (the full extracted/transcribed text, post-Mathpix or post-mammoth), chunked by `chunkText` (`chunk.ts:7-21`) — a **plain character-window chunker**, not token- or semantic-aware, deliberately per a stated "no LangChain/LlamaIndex" constraint (`chunk.ts:2`).
- **Chunk size**: `CHUNK_SIZE=1000` characters, `CHUNK_OVERLAP=100` characters (`chunk.ts:4-5`).
- **Model**: `text-embedding-3-small` (`openai.ts:35`), 1536 dimensions (matches the column declaration).
- **Similarity search**: `match_chunks` Postgres function (`0004_match_chunks.sql`) — cosine distance (`<=>`) ordering, joins `chunks → materials → sections` to scope by `class_id` (chunks has no direct `class_id` column), optional `filter_section_ids` array param. **Only ever selects from `chunks`** — no code path or function parameter can reach `chunks_hidden` (`retrieve.ts:2,19` comment, confirmed structurally by the migration).
- **Trigger for embedding**: not upload — **approval**. `embedMaterial` (`pipeline.ts:215-256`) runs only from `/api/materials/[id]/approve` (line 23) or `/api/classes/[id]/materials/approve-all` (line 41), after `reviewed_at` is set. Re-running `embedMaterial` (e.g. after an access change) first deletes any existing rows in both `chunks` and `chunks_hidden` for that material (`pipeline.ts:225-226`) so a material's chunks always live in exactly one of the two tables.

### 3.5 Mathpix output storage

Stored directly on the `materials` row (`0003_material_dedupe_confidence.sql`), not a separate table:
- `file_hash` (sha256 of the raw upload buffer, `pipeline.ts:38-40`, used for byte-identical dedupe on re-upload, `pipeline.ts:48-61`).
- `min_confidence` (real, whole-document minimum line confidence from Mathpix; null for plain text/no-OCR paths).
- `flagged_line_count` (integer, count of lines that survived both the Mathpix-native gate and the OpenAI second-opinion review).
- `line_confidences` (jsonb array of `{ text, confidence, page?, suggestedText? }` — **already the final, filtered flagged set** by the time it's stored, per `map.ts:79-82`; the migration's own comment (`0003...sql`) notes this was meant to shrink to below-gate-only lines once the confidence gate was calibrated from real data, but the code still stores the full flagged set as of this audit).

The raw Mathpix markdown (`.mmd`) itself is **not stored separately** — it's merged directly into `materials.content` (see §4). The raw per-line confidence JSON (`.lines.json`) is not stored verbatim either; only the derived, gate-filtered `LineConfidence[]` subset survives into `materials.line_confidences`.

**Original page images**: **not retained anywhere in this codebase.** The only file persisted to storage is the original uploaded document itself (`uploadMaterialFile`, `pipeline.ts:129`, via `src/lib/db/admin.ts`) — no per-page rasterized image is fetched from Mathpix or stored. (Embedded DOCX pictures are a separate, unrelated case — see §4.)

---

## 4. Ingestion Pipeline — Teacher PDF Upload to Queryable Content

Entry: `POST /api/materials` (`src/app/api/materials/route.ts:33-75`) → `classifyAndCreateMaterial` (`pipeline.ts:100-209`).

1. **MIME resolution & auth** (`materials/route.ts:17-56`): resolves MIME from `file.type` or filename extension against an allow-list (PDF, DOCX, PPTX, .txt, .md); `requireTeacherForClass` auth check.
2. **Hash dedupe** (`pipeline.ts:109-111`): sha256 of the raw buffer checked against existing materials in the same class (`findMaterialByHash`, lines 48-61) — a byte-identical re-upload short-circuits and returns the existing row (`deduped: true`), no re-processing.
3. **Existing-section context** (`pipeline.ts:117-127`): pulls every section's title + up to 6 item names, feeds the classifier's section-fit judgment.
4. **Storage upload** (`pipeline.ts:129`, `uploadMaterialFile`): the raw file goes to Supabase Storage **before** extraction — Mathpix needs a fetchable URL, not a local buffer.
5. **Text extraction** (`getMaterialText`, `pipeline.ts:78-88`) — three paths:
   - `.txt`/`.md`: read directly, no OCR, no confidence signal.
   - DOCX: `extractDocxContent` (`docx.ts:86-113`) — mammoth extracts raw text first (zero cost); `inspectDocxStructure` (lines 28-39) checks the zip for `word/media/*` images and `<m:oMath>` equation tags. If neither is present, mammoth's text is the final result — **Mathpix is never called**. If equations are present (no images), Mathpix's output is called only to pull out equation spans (`extractMathSpans`, lines 69-75, matched via `\(...\)`, `\[...\]`, `$$...$$` patterns) which are appended after mammoth's text. If images are present, the **entire** Mathpix markdown output is appended (not just an isolated relevant portion — the code comment at `docx.ts:108-110` explicitly notes this wasn't verified as cleanly separable).
   - PDF/PPTX: always through Mathpix (`convertToMarkdown`, via a signed 300-second Storage URL, `pipeline.ts:85-86`).
6. **Mathpix confidence read** (§1.3 flow) — `fetchConfidence` (`mathpix.ts:154-186`) walks the arbitrarily-nested `.lines.json` response tree (schema not pinned by Mathpix's own docs, per the code comment, `mathpix.ts:68-73`) collecting every `{confidence, text}`-shaped object. **Stage-1 gate** (`isLineFlagged`, `mathpix.ts:39-42`, exported and reused by `map.ts`): a line is flagged if `confidence < UNIVERSAL_GATE (0.2)` regardless of content, or `confidence < MATH_GATE (0.6)` **and** it looks like math (`looksLikeMath`, checks for `\(`, `\[`, `$`, `\begin{` markers). This two-tier design is justified in a comment (`mathpix.ts:16-27`) as calibrated from real data showing every flagged-prose false positive turned out correct — just informally notated.
7. **Stage-2 AI review** (`classifyAndReview`, §1.2 O6) — the stage-1-flagged lines (plus any DOCX embedded images) get a **second opinion** from `gpt-5.4-mini`, given full-document context. For each flagged line: a boolean `needsReview` verdict plus a `suggestedText` reconstruction (always generated, regardless of verdict, since raw OCR/LaTeX isn't teacher-legible) — instructed to fall back to describing the general topic rather than inventing exact symbols if it can't confidently reconstruct (`review-flagged.ts:38-42`). For each detected image: a plain-language description. This is composed into the **same call** as classification (`buildClassifyAndReviewPrompt`) specifically so the full document doesn't have to be sent twice (`classify-and-review.ts:1-7`).
8. **Verdict filtering** (`pipeline.ts:143-147`): only lines whose stage-2 verdict is `needsReview: true` (or has no verdict at all — fail-open to "still flagged") survive into `materials.line_confidences`; each surviving line's stored `suggestedText` prefers the stage-2 reconstruction, falling back to the raw OCR text.
9. **Content assembly** (`pipeline.ts:149-153`): if any images were described, their descriptions are appended to `content` as a labeled "AI-suggested image descriptions (review and edit as needed)" block — this is the one piece of AI output folded directly into the stored transcription rather than kept as separate review metadata.
10. **Section resolution** (`pipeline.ts:155-177`): explicit `targetSectionId` from the upload request wins; otherwise the classifier's estimated `sectionId`; otherwise a brand-new section is created from the classifier's `newSectionTitle`.
11. **Material row insert** (`pipeline.ts:184-206`): `status: 'pending'`, `reviewed_at` implicitly null (column default) — **classification/extraction never triggers embedding**. `access` defaults to the classifier's estimate (fails closed toward `Hidden` per the classification prompt's own instruction, `extract-material.ts:68-71`).
12. **Teacher review** (separate, later, human-in-the-loop step — `ReviewStepper.tsx`, `/api/materials/[id]/approve`, `/api/materials/[id]/clear-flag`): a teacher works through `flaggedLines` one at a time (`clear-flag/route.ts`, appends a rewrite to `content` rather than splicing in-place, since Mathpix's line text isn't guaranteed to substring-match the saved markdown exactly), then approves — which sets `reviewed_at` and calls `embedMaterial` (§3.4) synchronously in the same request (`approve/route.ts:22-23`, `approve-all/route.ts:40-45`, no job queue — sequential, one material at a time even in the bulk-approve path).

**Intermediate artifacts saved vs. discarded**: saved — the original uploaded file (Storage), the merged extracted text (`materials.content`), the gate-filtered flagged-line set (`materials.line_confidences`), whole-document `min_confidence`/`flagged_line_count`. Discarded — the raw Mathpix `.lines.json` response (only the filtered subset survives), the raw `.mmd` output when DOCX-with-images appends the full thing wholesale (not separately retrievable afterward), any embedded DOCX picture bytes once the stage-2 review call has consumed them (`extractDocxImages`, `docx.ts:44-62` — extracted to memory for the review call, never persisted to Storage).

**Original page images**: not retained (see §3.5).

---

## 5. State & Context Assembly

- **Conversation history storage**: `chat_messages`, one row per turn, always scrubbed content (§3.3). Read via `getSessionHistory` (`history.ts:52-61`) — a plain `select ... order by created_at asc`, **no `.limit()`**.
- **Full replay vs. truncation**: **full replay**, for every call site except one. `route.ts:255` loads the complete history once per request (`const history = owned ? await getSessionHistory(sessionId) : []`) and passes the same array into `chatComplete` (line 600-609) and every `walkthroughDeliveryComplete` call (lines 436, 476, 526, 540, 563) with **no slicing**. The **sole exception** is the router: `walkthroughRouteComplete` (`chat.ts:301`) slices to `history.slice(-MAX_ROUTER_HISTORY_TURNS)` (16 turns) before ever reaching the provider call. This means a long-running session resends its **entire** transcript, raw, on every ordinary-chat or delivery turn — the only mitigation is prompt caching (Anthropic: explicit `cache_control` on the last history turn, §1.1; OpenAI: assumed automatic caching, unverified, §1.2). There is no summarization, compaction, or windowing of `chat_messages` history anywhere in the codebase.
- **Context assembly per call type**:
  - Ordinary chat (A1/O1): `buildUserPromptWithContext` = retrieved material block + student's question, as the final turn; full history as prior turns.
  - Walkthrough delivery (A3/O3): system prompt + `buildWindowedContext` (bounded by step count, not session length) fused in; full (untruncated) history as prior turns.
  - Router (A4/O4): system prompt + `buildRouterContext` (full active-walkthrough content + full candidate materials); **truncated** (16-turn) history.
  - Escalation (A5/O5): system prompt + `buildFullContext` + fresh RAG pull; **no** history at all (single-shot, stateless within the call).
- **Where a per-turn state object would naturally live**: there isn't one today — per-turn state is assembled as a scatter of local variables inside the `POST` handler (`walkthrough`, `currentStep`, `isNewWalkthrough`, `totalUsage`, `effectiveMainSectionId`, all declared/mutated across `route.ts:269-593`) rather than a single struct threaded through the hops. The closest thing to a persisted "current turn" object is the combination of `chat_sessions.attached_section_id` (which file) and `walkthrough_progress.current_step` (which step) — two separate tables, joined only implicitly by `session_id`, not modeled as one row. A natural home for a consolidated per-turn/per-session state object would be either (a) a single `chat_sessions`-adjacent row extended with the walkthrough pointer (collapsing `walkthrough_progress` into `chat_sessions` as nullable columns, since a session's "active" walkthrough is already resolved by most-recently-`updated_at`, `walkthrough.ts:315-334`), or (b) an explicit in-memory `TurnContext` type constructed once near the top of `POST` and passed down instead of the current positional-argument threading through `chatComplete`/`walkthroughDeliveryComplete`/etc. Neither exists today.

---

## 6. Cost Hotspots — Top 5 Call Sites, Ranked

Ranking method: `frequency × token volume`, using code-derived structural signals (call-site trigger frequency, context-assembly bounds from §1/§5). Dollar figures are given only where pricing is confidently known; OpenAI-side pricing (`gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.4-mini`, `text-embedding-3-small`) was **not sourced or verified as part of this audit** and is intentionally omitted rather than guessed. Anthropic list pricing (verified): Sonnet 5 $3/$15 per MTok in/out ($2/$10 introductory through 2026-08-31); Haiku 4.5 $1/$5 per MTok in/out.

| Rank | Call site | Why it ranks here |
|---|---|---|
| 1 | **A4/O4 — walkthrough router** (`walkthrough-router.ts` + `chat.ts:292-309`) | Highest **frequency** in the codebase — fires on literally every real (non-notes-only) student turn, unconditionally (`route.ts:290-305`), even when no walkthrough is or becomes active. Runs on the cheap tier (Haiku 4.5 / Luna) per-call, but the per-call cost isn't negligible: it's the only call fed **full un-windowed walkthrough content** (`buildRouterContext`) whenever a walkthrough is active, on top of up to 16 history turns. At Haiku 4.5 pricing this is individually cheap, but it is the single highest-volume call and runs even on turns that end up routing to ordinary chat — i.e., it's pure overhead layered in front of every other path. |
| 2 | **A1/O1 — ordinary chat** (`chatComplete`) | Fed the **entire untruncated session history** (§5) plus up to 22 retrieved chunks worth of context (14 backbone + 8 broad-sweep) or full attached-material content. Token volume grows monotonically with session length — a long-running conversation's Nth turn resends N-1 turns' worth of prior text. Runs on the expensive tier (Sonnet 5 / Terra). Caching mitigates the repeated-history cost on the Anthropic side (explicit `cache_control`) but the growth is still real, uncapped, and — for OpenAI — relies on an unverified automatic-caching assumption. |
| 3 | **A3/O3 — walkthrough delivery** | Same unbounded-history problem as A1/O1 (§5 — no slicing applied), runs on the cheap tier per-call but up to **twice per turn** (initial attempt + post-escalation redelivery), and is the second-most-frequent call after the router (fires on every turn where a walkthrough is active, which — given the router runs first on every turn and actively floors/never-reverts the active step — is likely to be the steady-state common case in any session working through problem sets). |
| 4 | **A5/O5 — walkthrough escalation** | Lower frequency (conditional, 0–1× per turn) but the single **largest static payload of any call in the system** — `buildFullContext` (every step of the walkthrough, in full) plus a fresh, independent `retrieveContext` RAG pull (up to 22 more chunks) — and, on the Anthropic side, this is the **one call with no prompt caching at all** (§1.1 — plain-string `system`, not the cached array form used by every other Anthropic walkthrough call). Every escalation re-sends this large payload from scratch, uncached, even though the walkthrough content itself is static and shared across every student who hits the same problem. |
| 5 | **O6 — `classifyAndReview` (ingestion)** | Lowest frequency (once per teacher upload, not per student turn) but potentially the largest **single-call** payload in the entire system — the full extracted document text pre-chunking (no size cap applied before this call) plus any embedded images as vision content, and it is the **only OpenAI call with no `max_output_tokens` set** (§1.2), meaning both its input and output sides are structurally uncapped. At classroom scale this is amortized across a small, human-paced number of uploads, which is why it ranks below the per-turn student-facing calls despite the larger per-call payload. |

**Flag — large static content sent uncached on every call**: the clearest instance is A5 (§ above, `anthropic.ts:195-209` vs. the caching pattern used at `anthropic.ts:100-113`, `140-160`, `168-187`). A secondary instance: A2/O2 (walkthrough generation) sends a full, potentially large labeled-context block with **no caching at all** (`anthropic.ts:118-131` has no `system`/`cache_control`), but this is defensible since it's a genuine one-time call with no repeated prefix to cache against.

---

## 7. Coupling Risks

### (a) Removing the router agent (A4/O4, `walkthrough-router.ts`, `walkthroughRouteComplete`)

The router is the **sole entry point** into the entire cached-walkthrough system — every other walkthrough-path function is downstream of a router decision, not independently reachable. Files that would need rework if the router were removed:

- `src/app/api/chat/route.ts` (lines 290-594) — the entire walkthrough branch is structured around consuming the router's 6 output fields (`onTopic`, `problemNumber`, `continuingActiveWalkthrough`, `resolvedStepIndex`, `problemComplete`, `needsEscalation`, `struggling`). Removing the router removes: off-topic redirect (step 6, §2), problem-number recognition for free-form phrasing (the regex backstops `NUMBERED_ITEM_QUERY`/`NEXT_PROBLEM_PHRASE` are explicitly documented as backstops *under* the router's judgment, not replacements for it — `route.ts:323-334`), step-progress resolution (`resolvedStepIndex`), problem-completion detection, and escalation triggering. Without a replacement, this whole branch degenerates to "never enter the walkthrough system" (falls through to ordinary chat unconditionally) or needs an entirely different triggering mechanism.
- `src/lib/chat/walkthrough.ts` — `verifyProblemNumber` (lines 82-119) is only ever called from the router branch of `route.ts`; its class-wide discovery fallback (`findLikelyMaterials`) is explicitly gated on "the router already decided this message names a real problem number" (`walkthrough.ts:105-110`) rather than an independent trigger — removing the router removes the only thing that currently decides *when* this expensive discovery path runs.
- `src/lib/chat/walkthrough.ts` — `buildRouterContext` (lines 435-455) becomes dead code.
- `src/lib/llm/chat.ts` — `walkthroughRouteComplete` (lines 292-309) becomes dead code; `MAX_ROUTER_TOKENS`/`MAX_ROUTER_HISTORY_TURNS` constants become unused.
- `src/lib/llm/anthropic.ts` / `src/lib/llm/openai.ts` — `anthropicWalkthroughRoute`/`openaiWalkthroughRoute` become dead code.
- `src/lib/rag/prompt.ts` — `WalkthroughRouterOutput`, `buildWalkthroughRouterSchema`, `parseWalkthroughRouterOutput` (lines 313-397) become dead code.
- `src/lib/llm/prompts/walkthrough-router.ts` — the whole file becomes dead code.

### (b) Restricting the tutor's context to a single walkthrough step

Interpreting "the tutor" as the delivery model (A3/O3) and "context" as what `buildWindowedContext` supplies:

- `src/lib/chat/walkthrough.ts` — `buildWindowedContext` (lines 395-418) would need its "current step + next step's bare title" shape reduced to current-step-only; `buildFullContext` (lines 423-425) is defined **in terms of** `buildWindowedContext` (`currentStep = steps.length - 1`) — restricting the underlying function to single-step output breaks `buildFullContext` too, unless it's special-cased separately.
- `src/lib/llm/prompts/walkthrough-delivery.ts` — the system prompt has an explicit clause built around having the *next* step's title available ("You have the title of the step that comes after the current one, so you can reference that something else is coming next" — lines 64-69) — this instruction becomes false/misleading if next-step lookahead is removed.
- `src/app/api/chat/route.ts` — three call sites depend on **more** than single-step context and would break under a hard single-step restriction: the `problemComplete` branch (line 429, `buildFullContext` — needs every step, justified as "no leak risk since nothing left to protect"); the `buildEscalationSystemPrompt` helper (lines 165-177, also `buildFullContext` — escalation's entire design premise is that the strong model gets the full solution with "no leak risk here" per `walkthrough-escalation.ts:16-25`); and the first-turn orientation branch (line 471, `buildWindowedContext(walkthrough, 0)` — step 0 windowing, unaffected by a stricter cap, but demonstrates the function is called with varying windows, not always "current step").
- **Escalation specifically is the highest-risk break**: `buildWalkthroughEscalationSystemPrompt` (`walkthrough-escalation.ts:15-53`) is written entirely around the premise "there is no leak risk here" because it receives the complete solution — restricting context to a single step would either silently degrade escalation quality (the strong model loses grounding in how earlier/later steps were framed) or require a second, parallel context-assembly path just for escalation, duplicating what `buildFullContext` already does.

### (c) Swapping Mathpix for direct vision extraction

- `src/lib/ingest/mathpix.ts` — the entire module (`convertToMarkdown`, `isLineFlagged`, `UNIVERSAL_GATE`/`MATH_GATE`, the `LineConfidence` type) is Mathpix-API-shaped; a vision-based extractor would not natively produce Mathpix's per-line `confidence` scores, which the whole downstream confidence-gate/review system assumes exists.
- `src/lib/ingest/pipeline.ts` — `getMaterialText` (lines 78-88) directly branches on calling `convertToMarkdown`; `classifyAndCreateMaterial` stores `min_confidence`/`flagged_line_count`/`line_confidences` straight from the `ConversionResult` shape (lines 199-201) — a vision extractor without an equivalent confidence signal would need these to be null/synthesized, changing the review UX from "flagged lines to check" to "nothing ever flagged" unless a replacement confidence heuristic is built.
- `src/lib/ingest/docx.ts` — calls `convertToMarkdown` as its own fallback specifically for embedded images/equation objects (lines 95-96) and imports its `ConversionResult` type; **note this path is already conditional** — plain-text DOCX files never touch Mathpix today, so a swap's blast radius on DOCX is limited to the image/equation branch.
- `src/lib/ingest/map.ts` — `findContextAfter` (lines 34-45) is written specifically around Mathpix's documented quirk that `.lines.json` text and `.mmd` content "aren't guaranteed to match character-for-character" (comment, lines 28-33) — this reconciliation logic is meaningless (or needs rewriting) against a different extractor's output shape. `toClientMaterial` (lines 85-105) surfaces `flaggedLines` derived from `row.line_confidences`, a Mathpix-shaped concept end to end.
- `src/lib/llm/openai.ts` / `src/lib/llm/prompts/review-flagged.ts` / `classify-and-review.ts` — the entire "second opinion on flagged lines" review call is keyed to receiving Mathpix-flagged lines as input (`flaggedLines: { index, text }[]`); its prompt is written around "each numbered line below was already flagged by an OCR confidence check" (`review-flagged.ts:20-22`) — a vision extractor with a different (or no) confidence signal breaks this call's premise, not just its plumbing.
- `supabase/migrations/0003_material_dedupe_confidence.sql` — `min_confidence`, `flagged_line_count`, `line_confidences` columns are schema-level commitments to Mathpix's confidence-scoring concept.
- `src/app/api/materials/[id]/clear-flag/route.ts` — operates directly on the `line_confidences` array shape and its Mathpix-derived semantics (appends a rewrite rather than in-place editing, specifically because of the Mathpix line/mmd text-matching quirk noted above).
- `src/components/teacher/ReviewStepper.tsx` — the entire flagged-line review UI consumes `flaggedLines: FlaggedLine[]`, which only exists because of Mathpix's per-line confidence output; a vision extractor without an equivalent per-line signal removes this UI's reason to exist in its current form.
- Env/config: `MATHPIX_APP_ID`, `MATHPIX_APP_KEY` (`.env.example`) would become unused; nothing else references them outside `mathpix.ts`.

---

## Summary of Notable Findings (cross-referenced above, collected here for visibility)

1. **No prompt caching on the largest walkthrough-escalation payload** — `anthropicWalkthroughEscalation` passes `system` as a plain string instead of the cached-array form every other Anthropic walkthrough call uses (§1.1, `anthropic.ts:204`).
2. **No output token cap on `classifyAndReview`** — the one OpenAI call without `max_output_tokens` set, also the one call with no size bound on its input document text (§1.2, `openai.ts:298-301`).
3. **Full, untruncated session history is resent on every ordinary-chat and walkthrough-delivery call** — only the router truncates (§5). This is a structural, unbounded cost driver for long-running sessions, mitigated only by (partially verified) prompt caching.
4. **No invalidation path for cached walkthroughs** — a source material edit does not regenerate or invalidate an existing `problem_walkthroughs` row (§3.1).
5. **Original page images are not retained anywhere** — only the source file and derived text survive ingestion (§3.5).
6. **OpenAI automatic prompt-caching reliance is an unverified assumption**, not a measured behavior — no cache-hit telemetry is read anywhere in the code (§1.2).
7. **No dead agent code found** in the walkthrough/router/delivery/escalation system — the prior regex-based resolver was fully removed, and every current prompt builder and orchestration function has a live call site.
