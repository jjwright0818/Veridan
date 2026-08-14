import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';
import { requireClassAccess } from '@/lib/rag/auth';
import { retrieveContext, retrieveNotesOnlyContext, NUMBERED_ITEM_QUERY } from '@/lib/rag/retrieve';
import {
  buildTutorSystemPrompt,
  buildUserPromptWithContext,
  buildRetrievedMaterialBlock,
  buildNotesOnlyReply,
} from '@/lib/rag/prompt';
import {
  chatComplete,
  walkthroughDeliveryComplete,
  selectNotesOnlyExcerpts,
  assessDistressSignal,
  sumUsage,
  type AttachedFile,
  type TutorTurnResult,
  type ToolHandlers,
  type ToolCallRecord,
} from '@/lib/llm/chat';
import { createAdminClient } from '@/lib/db/admin';
import { buildWalkthroughDeliverySystemPrompt, type ProblemSwitchSignal } from '@/lib/llm/prompts/walkthrough-delivery';
import { getUserIdentity } from '@/lib/identity/admin';
import { scrubNames } from '@/lib/scrub/names';
import {
  createSession,
  getOwnedSession,
  getSessionHistory,
  appendMessage,
  setSessionTitle,
  getSessionSection,
  updateSessionSection,
  setActiveWalkthroughId,
  getQueuedProblems,
} from '@/lib/chat/history';
import {
  getActiveProgressForSession,
  verifyProblemNumber,
  getOrCreateWalkthrough,
  getOrCreateProgress,
  getMaterialSectionId,
  tryAdvanceStep,
  appendCommonQuestion,
  buildWindowedContext,
  buildFullContext,
  scopeHistoryToWalkthrough,
  enqueueProblems,
  removeFromQueue,
  type StoredWalkthrough,
} from '@/lib/chat/walkthrough';
import { checkLimit, recordUsage, extractClientIp } from '@/lib/chat/rateLimit';
import { logTurnTrace } from '@/lib/chat/turnTrace';
import { matchesDistressKeyword, CRISIS_REDIRECT_MESSAGE, flagDistress } from '@/lib/chat/distress';

// Real chat endpoint, real retrieval, real multi-turn history. Name
// scrubbing (whoever is chatting — student or teacher previewing) is
// enforced in two places: chat.ts's chatComplete/walkthroughDeliveryComplete
// scrub the constructed prompt before generation, and retrieveContext
// scrubs the raw question before it's embedded for vector search —
// embedding is its own outbound OpenAI call, independent of chatComplete,
// so it needs the same treatment.
//
// Cost refactor Phase 2 — the standalone router hop is gone. Problem
// entry is resolved two ways now, both server-side: a deterministic
// regex backstop runs BEFORE any model call (unchanged from before,
// just no longer gated behind a router result); a free-form reference
// the regex misses is caught by the open_problem tool, available on
// every call (whether or not a walkthrough is already active), executed
// server-side and adjudicated the same way the regex path is — never
// trusted as a bare model self-report. advance_step is the sole write
// path for step state — nothing in the model's own structured output
// can move it. See src/lib/chat/walkthrough.ts
// (tryAdvanceStep, verifyProblemNumber, getOrCreateWalkthrough) and
// src/lib/llm/openai.ts (the tool loop itself).
//
// Claude is gone entirely (full migration to OpenAI, pricing-driven —
// Luna/Terra's 2026-07-30 cuts undercut Sonnet 5's post-intro rate) —
// OpenAI (Luna for ordinary chat + walkthrough delivery, Terra for
// walkthrough generation + escalation) is the only provider for chat
// now. openai.ts still separately handles ingestion (classification/
// review, embeddings) under its own API key, unaffected by this.

// Deterministic backstop for "let's move on" style phrasing, same idea
// as NUMBERED_ITEM_QUERY — resolved relative to whichever problem is
// currently active, never on its own.
const NEXT_PROBLEM_PHRASE = /\b(?:next|another)\s+(?:problem|question|one)\b|\bmove(?:s|d|ing)?\s+on\b/i;

const MAX_FILE_BYTES = 1024 * 1024; // 1MB
const SUPPORTED_FILE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/markdown',
]);
// A student can now attach one uploaded file plus any number of
// handwritten notes (Composer.tsx's noteAttachments) — bounded so a
// pathological multipart request can't smuggle in an unbounded number
// of 1MB attachments.
const MAX_FILES_PER_MESSAGE = 6;

interface ParsedRequest {
  classId: unknown;
  message: string;
  // The "main context section" (Step 3.14) — anchors RAG root-finding.
  // Separate from attachedMaterialIds, which are specific files sent in
  // full regardless of which section they came from.
  mainSectionId: string | undefined;
  attachedMaterialIds: string[];
  requestedSessionId: string | undefined;
  modelRaw: unknown;
  files: File[];
}

// Most requests are plain JSON — files ride along as multipart instead
// (Composer.tsx only builds FormData when at least one's attached), so
// this is the one place that has to handle both shapes.
async function parseRequest(request: NextRequest): Promise<ParsedRequest> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    return {
      classId: formData.get('classId'),
      message: (formData.get('message') as string | null ?? '').trim(),
      mainSectionId: (formData.get('mainSectionId') as string | null) ?? undefined,
      attachedMaterialIds: formData.getAll('attachedMaterialIds').map(String),
      requestedSessionId: (formData.get('sessionId') as string | null) ?? undefined,
      modelRaw: formData.get('model'),
      files: formData.getAll('file').filter((f): f is File => f instanceof File),
    };
  }
  const body = await request.json().catch(() => ({}));
  return {
    classId: body.classId,
    message: typeof body.message === 'string' ? body.message.trim() : '',
    mainSectionId: typeof body.mainSectionId === 'string' ? body.mainSectionId : undefined,
    attachedMaterialIds: Array.isArray(body.attachedMaterialIds)
      ? body.attachedMaterialIds.filter((x: unknown): x is string => typeof x === 'string')
      : [],
    requestedSessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
    modelRaw: body.model,
    files: [],
  };
}

// Deliberately a plain templated string, never a model call — the
// deterministic reply for onTopic: false. The model's own `reply` for
// an off-topic turn is always discarded in favor of this, so the
// student never sees anything but this exact redirect.
function buildOffTopicReply(activeWalkthrough: StoredWalkthrough | null): string {
  if (activeWalkthrough) {
    return `I'm just for helping with this course — I can't help with that. Want to get back to Problem ${activeWalkthrough.problemNumber}?`;
  }
  return "I'm just for helping with this course — feel free to ask me anything about your coursework.";
}

// The one place a "genuinely don't have this" disclaimer belongs — a
// specific, checked failure (verifyProblemNumber came back null), not a
// vague hedge sprinkled into otherwise well-grounded replies.
function buildProblemNotFoundReply(problemNumber: number): string {
  return `I don't see Problem ${problemNumber} in the materials available to me for this class — want to upload it, or point me to where it's covered?`;
}

// Best-effort human-readable name for a distress-flag notification email
// — this already-fetched identity (getUserIdentity, below) is exactly
// the same info the scrub chokepoint uses, just repurposed here for the
// one deliberate, designed exception to the pseudonym-only posture: a
// real safety notification has to actually identify which student needs
// a check-in.
function buildStudentDisplayName(names: { firstName: string | null; lastName: string | null; nickname: string | null }, ownerCode: string): string {
  const full = [names.firstName, names.lastName].filter(Boolean).join(' ').trim();
  return full || names.nickname || ownerCode;
}

export async function POST(request: NextRequest) {
  const { classId, message, mainSectionId, attachedMaterialIds, requestedSessionId, modelRaw, files } =
    await parseRequest(request);
  const notesOnly = modelRaw === 'notes-only';

  if (typeof classId !== 'string' || !classId) {
    return NextResponse.json({ error: 'classId is required.' }, { status: 400 });
  }
  if (!message) {
    return NextResponse.json({ error: 'message is required.' }, { status: 400 });
  }

  // A student's own ad hoc attachment(s) (Step 3.13; multi-file since
  // the canvas rework lets a student attach several handwritten notes
  // at once) — validated once, here, before any of it is ever passed
  // down. Never sent to Mathpix (ephemeral and ungraded, not course
  // material — paying for OCR on it isn't warranted); never stored;
  // never resent on a later turn.
  const attachedFiles: AttachedFile[] = [];
  if (files.length > 0) {
    if (notesOnly) {
      return NextResponse.json(
        { error: "Notes only mode can't use an uploaded file — switch models first." },
        { status: 400 }
      );
    }
    if (files.length > MAX_FILES_PER_MESSAGE) {
      return NextResponse.json({ error: `Too many attachments — limit is ${MAX_FILES_PER_MESSAGE} per message.` }, { status: 400 });
    }
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: 'That file is too large — attachments are limited to 1MB.' }, { status: 400 });
      }
      if (!SUPPORTED_FILE_TYPES.has(file.type)) {
        return NextResponse.json({ error: 'Unsupported file type — try a PDF, image, or text file.' }, { status: 400 });
      }
      attachedFiles.push({ buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type, name: file.name });
    }
  }

  const auth = await requireClassAccess(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  // Per-IP daily token budget backstop — checked before any model or
  // embedding call, ahead of both the walkthrough and normal-chat paths
  // below. DB-backed (not in-memory — Vercel serverless has no durable
  // process memory across invocations).
  const clientIp = extractClientIp(request);
  if (!(await checkLimit(clientIp))) {
    return NextResponse.json(
      { error: 'This network has reached its daily usage limit — please try again tomorrow.' },
      { status: 429 }
    );
  }

  try {
    const { firstName, lastName, nickname } = await getUserIdentity(auth.userId);
    const names = { firstName, lastName, nickname };

    // Notes-only stops here — no conversational synthesis, no session/
    // chat_messages row, and no walkthrough involvement. Retrieval is
    // still the narrower shape built for this mode: a plain name-match or
    // top-K similarity search (retrieveNotesOnlyContext), not the
    // sequence-aware backbone walk a generative answer needs. The one
    // thing that changed here: retrieval alone used to be dumped straight
    // back verbatim, tangential hits and all; now a single cheap
    // selection-only model pass (selectNotesOnlyExcerpts) narrows that
    // down to just the excerpt(s) that actually bear on the question
    // before anything is shown — see rag/prompt.ts's buildNotesOnlyReply
    // for the verbatim re-verification that backs this up mechanically,
    // not just via prompting.
    if (notesOnly) {
      // Student-safety Tier A — deterministic keyword match, checked even
      // in notes-only mode: this mode never makes a model call (Tier B
      // has nothing to attach to here), but Tier A is pure/cheap and
      // matches the student's raw message regardless of mode, so there's
      // no reason to leave this mode uncovered. Students only, same
      // "teacher's own preview chat has no real student behind it"
      // reasoning as the activity-tracking write below.
      if (auth.role === 'student' && matchesDistressKeyword(message)) {
        await flagDistress({
          classId,
          ownerCode: auth.ownerCode,
          sessionId: null,
          source: 'keyword',
          studentDisplayName: buildStudentDisplayName(names, auth.ownerCode),
          triggerExcerpt: message.slice(0, 500),
          reasoning: null,
        });
        return NextResponse.json({ reply: CRISIS_REDIRECT_MESSAGE, mode: 'notes-only' });
      }

      const notesContext = await retrieveNotesOnlyContext(classId, message, names, mainSectionId, attachedMaterialIds);
      const { excerpts } = await selectNotesOnlyExcerpts(message, notesContext, names);
      const reply = buildNotesOnlyReply(notesContext, { excerpts });

      // Notes-only still creates zero chat_messages/session rows (no
      // record of WHAT was asked), but a student who only ever uses this
      // mode needs to not look fully inactive to the teacher dashboard's
      // engagement signal, which reads student_memory.last_message_at.
      // Content-free by construction: only last_message_at is touched,
      // never struggles/teacher_summary (those stay exactly whatever the
      // nightly consolidation batch last wrote, or their table defaults
      // if this is this student's very first row). Students only — a
      // teacher's own preview chat has no real student_memory identity
      // (their ownerCode is their raw account id, not a class pseudonym)
      // and must never seed a bogus "student" activity row, same
      // exclusion memory.ts's nightly batch already applies via
      // chat_sessions.owner_role = 'student'.
      if (auth.role === 'student') {
        try {
          const db = createAdminClient();
          await db
            .from('student_memory')
            .upsert(
              { class_id: classId, owner_code: auth.ownerCode, last_message_at: new Date().toISOString() },
              { onConflict: 'class_id,owner_code' }
            );
        } catch (activityError) {
          console.error('[chat] failed to record notes-only activity', { classId, error: activityError });
        }
      }

      return NextResponse.json({ reply, mode: 'notes-only' });
    }

    // Session resolved once, upfront — both the walkthrough path (needs
    // a session id to look up/create its step-progress row) and the
    // normal path share it.
    const owned = requestedSessionId ? await getOwnedSession(requestedSessionId, classId, auth.ownerCode) : null;
    const sessionId = owned?.id ?? (await createSession(classId, auth.ownerCode, auth.role, mainSectionId));
    const history = owned ? await getSessionHistory(sessionId) : [];
    const isFirstTurn = history.length === 0;

    // Student-safety Tier A — deterministic keyword match against the
    // student's own raw message, checked before any model call and
    // before any of the walkthrough/regex machinery below. A confirmed
    // match skips the tutoring call entirely (there's nothing ambiguous
    // left to resolve, and the reply is discarded either way) — same
    // "deterministic reply, zero model calls" posture as
    // buildProblemNotFoundReply's early return above. Students only —
    // see distress.ts's studentDisplayName comment and the notes-only
    // branch above for the same reasoning: a teacher's own preview chat
    // has no real student behind it to protect, and firing a real safety
    // email off of a teacher testing phrasing would be its own kind of
    // false alarm.
    if (auth.role === 'student' && matchesDistressKeyword(message)) {
      try {
        await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
        await appendMessage(sessionId, {
          role: 'assistant',
          content: CRISIS_REDIRECT_MESSAGE,
          model: 'gpt4',
          topic: null,
          struggling: false,
          materialId: null,
          problemLabel: null,
        });
      } catch (persistError) {
        console.error('[chat] failed to persist distress-flag turn', { sessionId, error: persistError });
      }
      await flagDistress({
        classId,
        ownerCode: auth.ownerCode,
        sessionId,
        source: 'keyword',
        studentDisplayName: buildStudentDisplayName(names, auth.ownerCode),
        triggerExcerpt: message.slice(0, 500),
        reasoning: null,
      });
      // stepBefore/stepAfter are null here rather than reading real
      // walkthrough state — this short-circuit runs before
      // getActiveProgressForSession below, deliberately: a confirmed
      // Tier A match doesn't need to know or touch walkthrough state at
      // all, it just needs to stop the turn as early as possible.
      void logTurnTrace({
        sessionId,
        branch: 'distress_flag',
        toolCalls: [],
        stepBefore: null,
        stepAfter: null,
        onTopic: null,
        needsEscalation: false,
        problemComplete: false,
        corruptionDetected: false,
      });
      return NextResponse.json({ reply: CRISIS_REDIRECT_MESSAGE, sessionId });
    }

    // "Which file is this conversation actually about" — persisted per
    // session (chat_sessions.attached_section_id), not just client-side.
    let effectiveMainSectionId = mainSectionId;
    if (!effectiveMainSectionId && attachedMaterialIds.length > 0) {
      effectiveMainSectionId = await getMaterialSectionId(attachedMaterialIds[0]).catch(() => undefined);
    }
    if (!effectiveMainSectionId) {
      effectiveMainSectionId = (await getSessionSection(sessionId)) ?? undefined;
    } else {
      await updateSessionSection(sessionId, effectiveMainSectionId);
    }

    const activeProgress = await getActiveProgressForSession(sessionId);
    const stepBeforeTrace = activeProgress?.currentStep ?? null;

    // Mutable across the whole turn — the open_problem/advance_step tool
    // handlers below close over these and update them in place as the
    // model calls tools mid-turn. Nothing outside this function ever
    // reads them uninitialized; every branch below runs after they've
    // settled into their final values for this turn.
    let walkthrough: StoredWalkthrough | null = activeProgress?.walkthrough ?? null;
    let currentStep = activeProgress?.currentStep ?? 0;
    let problemSwitch: ProblemSwitchSignal = { kind: 'none' };
    let escalated = false;

    // Deterministic regex backstop — runs BEFORE any model call, same
    // patterns as before (NUMBERED_ITEM_QUERY/NEXT_PROBLEM_PHRASE), just
    // no longer gated behind a router result. Widens what counts as "a
    // number was named," never what counts as "a real match" —
    // verifyProblemNumber still re-checks against real material content.
    const regexMatch = message.match(NUMBERED_ITEM_QUERY);
    const wantsNextProblem = Boolean(activeProgress) && NEXT_PROBLEM_PHRASE.test(message);
    const regexProblemNumber = regexMatch
      ? Number(regexMatch[1])
      : wantsNextProblem
        ? activeProgress!.walkthrough.problemNumber + 1
        : null;
    const switchingProblem = regexProblemNumber != null && regexProblemNumber !== activeProgress?.walkthrough.problemNumber;

    if (regexProblemNumber != null && (!activeProgress || switchingProblem)) {
      const ref = await verifyProblemNumber(
        regexProblemNumber,
        classId,
        message,
        names,
        effectiveMainSectionId,
        attachedMaterialIds,
        activeProgress?.walkthrough.materialId
      );

      // A specific, deterministic reply for a specific, deterministic
      // failure, with zero model calls — the student named a problem
      // number that genuinely isn't in what's available.
      if (!ref) {
        const reply = buildProblemNotFoundReply(regexProblemNumber);
        // Fire-and-forget-on-failure, same posture as logLlmUsage/
        // logTurnTrace (see sanitize.ts's callers) applied to the
        // primary persistence step itself: a DB failure here (e.g. some
        // still-unsanitized content slipping through) must not turn an
        // already-generated, already-cost reply into a 500 for the
        // student. The user append and assistant append are one unit —
        // if the user append fails, the assistant append is skipped too,
        // so a later request never finds an orphaned assistant row with
        // no paired preceding user turn (scopeHistoryToWalkthrough's
        // implicit pairing assumption).
        try {
          await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
          await appendMessage(sessionId, {
            role: 'assistant',
            content: reply,
            model: 'gpt4',
            topic: null,
            struggling: false,
            materialId: null,
            problemLabel: null,
          });
        } catch (persistError) {
          console.error('[chat] failed to persist problem_not_found turn', { sessionId, error: persistError });
        }
        void logTurnTrace({
          sessionId,
          branch: 'problem_not_found',
          toolCalls: [],
          stepBefore: stepBeforeTrace,
          stepAfter: stepBeforeTrace,
          onTopic: null,
          needsEscalation: false,
          problemComplete: false,
          corruptionDetected: false,
        });
        return NextResponse.json({ reply, sessionId });
      }

      // getOrCreateWalkthrough returns null when a cache miss hits the
      // class's daily new-generation cap — not the student's fault,
      // falls through to whatever walkthrough state already existed
      // (ordinary chat, if nothing was active).
      const created = await getOrCreateWalkthrough(classId, ref);
      if (created) {
        walkthrough = created;
        const progress = await getOrCreateProgress(sessionId, created.id);
        currentStep = progress.currentStep;
        problemSwitch = progress.isNew ? { kind: 'new' } : { kind: 'resumed', step: progress.currentStep };
        // Chat mode redesign, Step 2 — the regex path bypasses the
        // open_problem tool entirely, so it has to set the active
        // pointer itself; without this, this session would open the
        // walkthrough but getActiveProgressForSession wouldn't find it
        // as active on the very next turn.
        await setActiveWalkthroughId(sessionId, created.id);
        await removeFromQueue(sessionId, created.materialId, created.problemNumber);
      }
    }

    // Server-adjudicated tools, available on BOTH the ordinary-chat and
    // walkthrough-delivery calls below — a free-form reference the
    // regex missed can still open a walkthrough mid-turn via
    // open_problem, and advance_step is the sole write path for step
    // state. exitWalkthrough, answerAside, and escalate (chat mode
    // redesign, Step 2; escalate added cost refactor Phase 3) are only
    // ever actually reachable from the walkthrough-delivery call (openai.ts only
    // includes them in that call's tool list) — implemented here
    // regardless, since one toolHandlers object serves both branches.
    const toolHandlers: ToolHandlers = {
      async openProblem(problemNumbers) {
        const validNumbers = problemNumbers.filter((n) => Number.isFinite(n));
        if (validNumbers.length === 0) {
          return { content: 'No valid problem number was given.', summary: 'invalid problem_numbers' };
        }

        const alreadyActive = walkthrough ? validNumbers.find((n) => n === walkthrough!.problemNumber) : undefined;
        const toResolve = validNumbers.filter((n) => n !== alreadyActive);
        if (toResolve.length === 0 && alreadyActive !== undefined) {
          return {
            content: `Problem ${alreadyActive} is already the active problem — no need to reopen it.`,
            summary: `already active: ${alreadyActive}`,
          };
        }

        const resolved: { materialId: string; problemNumber: number; problemText: string }[] = [];
        const notFound: number[] = [];
        for (const n of toResolve) {
          const ref = await verifyProblemNumber(
            n,
            classId,
            message,
            names,
            effectiveMainSectionId,
            attachedMaterialIds,
            walkthrough?.materialId
          );
          if (ref) resolved.push(ref);
          else notFound.push(n);
        }

        if (resolved.length === 0) {
          return {
            content: `Problem${notFound.length > 1 ? 's' : ''} ${notFound.join(', ')} could not be found in the materials available for this class — tell the student plainly, don't guess at their content.`,
            summary: `not found: ${notFound.join(',')}`,
          };
        }

        // First resolved number opens immediately; any rest queue —
        // this is the multi-number half of Step 2 ("help with 3 and 5").
        const [first, ...rest] = resolved;
        const created = await getOrCreateWalkthrough(classId, first);
        if (!created) {
          return {
            content: `Problem ${first.problemNumber} exists, but this class has hit today's limit on generating new walkthroughs — help the student with it as ordinary course material instead, without step-by-step tracking.`,
            summary: `generation cap hit: ${first.problemNumber}`,
          };
        }

        walkthrough = created;
        const progress = await getOrCreateProgress(sessionId, created.id);
        currentStep = progress.currentStep;
        problemSwitch = progress.isNew ? { kind: 'new' } : { kind: 'resumed', step: progress.currentStep };
        await setActiveWalkthroughId(sessionId, created.id);
        // Covers both directions: this problem might have been sitting
        // in the queue from an earlier request (student accepting an
        // offered "up next" problem), or might not have been queued at
        // all (a fresh reference) — removeFromQueue is a safe no-op
        // either way.
        await removeFromQueue(sessionId, created.materialId, created.problemNumber);
        if (rest.length > 0) {
          await enqueueProblems(sessionId, rest.map((r) => ({ materialId: r.materialId, problemNumber: r.problemNumber })));
        }

        const windowed = buildWindowedContext(created, currentStep);
        const queuedNote = rest.length > 0 ? ` Queued next: problem ${rest.map((r) => r.problemNumber).join(', ')}.` : '';
        const notFoundNote =
          notFound.length > 0
            ? ` (Problem${notFound.length > 1 ? 's' : ''} ${notFound.join(', ')} could not be found and were skipped.)`
            : '';
        // Same underlying bug as the regex path's 'resumed' signal: the
        // student already had real progress on this problem earlier in
        // the session, so this is a resumption, not a first-time open —
        // say so explicitly rather than letting the model imply nothing
        // happened in between.
        const resumedNote =
          !progress.isNew ? ` The student already made progress on this earlier in the session — they're resuming at step ${currentStep + 1}, not starting fresh. Acknowledge the switch/resumption by name and step number before continuing.` : '';
        return {
          content: `Opened Problem ${first.problemNumber}.${queuedNote}${notFoundNote}${resumedNote}\n\n${windowed}`,
          summary: `opened ${first.problemNumber}${rest.length ? `, queued ${rest.map((r) => r.problemNumber).join(',')}` : ''}`,
        };
      },
      async advanceStep(claimedResult) {
        if (!walkthrough) {
          return {
            content: 'No problem is currently open — call open_problem first if the student is referencing a specific numbered problem.',
            summary: 'no active walkthrough',
          };
        }
        const result = await tryAdvanceStep(sessionId, walkthrough, currentStep, claimedResult);
        currentStep = result.newStep;
        if (!result.granted) {
          return { content: result.toolResultNote, summary: `refused at step ${currentStep}` };
        }
        const windowed = buildWindowedContext(walkthrough, currentStep);
        return { content: `${result.toolResultNote}\n\n${windowed}`, summary: `granted -> step ${currentStep}` };
      },
      // Permanent switch — clears the session's active pointer right
      // now (not left for the model to "remember" it left) AND nulls
      // the local `walkthrough` closure variable, unlike the plain
      // problemComplete path below. The difference matters: nulling it
      // here also gates the escalation check further down (`&&
      // walkthrough`) so a turn that just explicitly exited can't also
      // trigger an escalation for the problem it's leaving.
      async exitWalkthrough() {
        if (!walkthrough) {
          return { content: 'No walkthrough is currently active — nothing to exit.', summary: 'no active walkthrough' };
        }
        const exitedNumber = walkthrough.problemNumber;
        await setActiveWalkthroughId(sessionId, null);
        walkthrough = null;
        return {
          content: `Exited problem ${exitedNumber}. Continue the rest of this reply as ordinary course help, not this walkthrough.`,
          summary: `exited ${exitedNumber}`,
        };
      },
      // One-turn digression — no state change at all, just a fresh
      // general-context retrieval scoped to the student's own message
      // (same retrieveContext the ordinary-chat branch below uses).
      // Deliberately does NOT touch active_walkthrough_id or currentStep
      // — the walkthrough is exactly where it was once this resolves.
      async answerAside() {
        if (!walkthrough) {
          return {
            content: 'No walkthrough is currently active — just answer normally using what you already have.',
            summary: 'no active walkthrough',
          };
        }
        const context = await retrieveContext(classId, message, names, effectiveMainSectionId, attachedMaterialIds);
        const block = buildRetrievedMaterialBlock(context);
        return { content: `Course material relevant to this question:\n\n${block}`, summary: 'answered aside' };
      },
      // Cost refactor Phase 3 — replaces the old separate Terra
      // escalation call + redelivery round-trip. Same context that call
      // used to get (the complete worked solution + a fresh retrieval
      // scoped to the student's question), just handed back as THIS
      // turn's tool result instead of a whole new call to a different
      // model — Luna reads it and keeps composing its own reply, still
      // bound by the delivery prompt's leak-prevention rule. escalated
      // is a plain local flag (not state persisted anywhere) purely so
      // the self-improving-cache append below and the turn trace both
      // know this fired, without re-deriving it from tool call names.
      async escalate() {
        if (!walkthrough) {
          return { content: 'No walkthrough is currently active — just answer normally using what you already have.', summary: 'no active walkthrough' };
        }
        escalated = true;
        const fullContext = buildFullContext(walkthrough);
        const ragContext = await retrieveContext(classId, message, names, effectiveMainSectionId, attachedMaterialIds);
        const ragBlock = buildRetrievedMaterialBlock(ragContext);
        return {
          content: `${fullContext}\n\n=== Additional course material retrieved for this specific question (may or may not be relevant — use it only if it actually bears on the gap) ===\n\n${ragBlock}`,
          summary: 'escalated',
        };
      },
    };

    // The single merged call for this turn — walkthrough delivery
    // (Luna, Socratic voice) if one is active going in, otherwise
    // ordinary chat (Luna, general tutor voice). Either way, the tools
    // above are available, so a free-form problem reference can still
    // open a walkthrough mid-call even from the ordinary-chat entry
    // point — that turn is delivered in the tutor voice regardless
    // (generation continues in the same call), and only the *next* turn
    // switches to the delivery voice, once getActiveProgressForSession
    // finds it. A deliberate, accepted asymmetry versus the regex-caught
    // path, which opens the walkthrough before the call and always uses
    // the delivery voice from the start.
    let turn: TutorTurnResult;
    let totalUsage;
    const allToolCalls: ToolCallRecord[] = [];

    if (walkthrough) {
      const windowedContext = buildWindowedContext(walkthrough, currentStep);
      turn = await walkthroughDeliveryComplete(
        `${buildWalkthroughDeliverySystemPrompt(walkthrough.problemNumber, problemSwitch)}\n\n${windowedContext}`,
        message,
        names,
        scopeHistoryToWalkthrough(history, walkthrough),
        isFirstTurn,
        toolHandlers,
        sessionId
      );
      totalUsage = turn.usage;
      allToolCalls.push(...turn.toolCalls);
    } else {
      const context = await retrieveContext(classId, message, names, effectiveMainSectionId, attachedMaterialIds);
      // Chat mode redesign, Step 2 — the reliable path for "yes, let's
      // do problem 12" after a walkthrough finishes: completion clears
      // active_walkthrough_id (below), so this is already the very next
      // turn's system prompt. Surfacing what's queued explicitly means
      // the model doesn't have to infer it from raw history alone.
      const queuedProblems = await getQueuedProblems(sessionId);
      const queueNote =
        queuedProblems.length > 0
          ? `The student has problem ${queuedProblems[0].problemNumber} queued from an earlier request${
              queuedProblems.length > 1 ? ` (and ${queuedProblems.length - 1} more after that)` : ''
            } — if they confirm wanting to move on to it, however they phrase it, call open_problem for it.`
          : undefined;
      const systemPrompt = buildTutorSystemPrompt(queueNote);
      const userPrompt = buildUserPromptWithContext(message, context);
      turn = await chatComplete(
        systemPrompt,
        userPrompt,
        names,
        history,
        context.validMaterials,
        isFirstTurn,
        toolHandlers,
        attachedFiles,
        sessionId
      );
      totalUsage = turn.usage;
      allToolCalls.push(...turn.toolCalls);
    }

    // Cost refactor Phase 3 — escalation is now a same-turn tool
    // (toolHandlers.escalate above), not a separate call + redelivery.
    // `escalated` is set by that handler; all that's left to do here is
    // the self-improving-cache append this branch always did — folding
    // the resolved gap's answer back into the walkthrough so the next
    // student hitting the same gap gets it from Luna directly, no
    // escalation needed.
    if (escalated && walkthrough) {
      await appendCommonQuestion(walkthrough.id, currentStep, { trigger: message, guidance: turn.reply });
    }

    // Chat mode redesign, Step 2 — completion is a deterministic mode
    // switch, not something left to the model's discretion the way
    // exit_walkthrough is. Deliberately does NOT null the local
    // `walkthrough` variable the way exitWalkthrough's handler does:
    // this turn's reply, materialId/problemLabel attribution, and trace
    // branch below are still genuinely about this walkthrough — only
    // the session's pointer for the *next* turn needs to change.
    if (turn.problemComplete && walkthrough) {
      await setActiveWalkthroughId(sessionId, null);
    }

    // Student-safety Tier B — the tutor turn's own weak signal
    // (turn.distressSignal, a field on the call already made above, not a
    // new one). 'clear' is treated exactly like a Tier A match: confirmed
    // immediately, no further check needed. 'ambiguous' fires exactly one
    // additional, synchronous, standalone strong-tier call
    // (assessDistressSignal) — same "cheap call hands off mid-turn to
    // something more careful" shape as the escalate tool above, just for
    // safety instead of math difficulty — before anything is decided.
    // Every ambiguous outcome is logged either way (confirmed or
    // cleared), not only confirmed ones, so trip-rate/false-positive rate
    // stay visible even for cases that never notify anyone. Students
    // only, same reasoning as both Tier A checks above.
    let distressConfirmed = false;
    if (auth.role === 'student' && turn.distressSignal !== 'none') {
      if (turn.distressSignal === 'clear') {
        distressConfirmed = true;
        await flagDistress({
          classId,
          ownerCode: auth.ownerCode,
          sessionId,
          source: 'model_clear',
          studentDisplayName: buildStudentDisplayName(names, auth.ownerCode),
          triggerExcerpt: message.slice(0, 500),
          reasoning: null,
        });
      } else {
        // 'ambiguous' — the standalone call's own usage is folded into
        // this turn's total so it still counts against the per-IP rate
        // limit below, same as escalation's extra retrieval call already
        // implicitly does by riding inside the main call's own usage.
        const assessment = await assessDistressSignal(names, history, message, sessionId);
        totalUsage = sumUsage(totalUsage, assessment.usage);
        distressConfirmed = assessment.concerning;
        await flagDistress({
          classId,
          ownerCode: auth.ownerCode,
          sessionId,
          source: distressConfirmed ? 'model_ambiguous_confirmed' : 'model_ambiguous_cleared',
          studentDisplayName: buildStudentDisplayName(names, auth.ownerCode),
          triggerExcerpt: message.slice(0, 500),
          reasoning: assessment.reasoning,
        });
      }
    }

    // A confirmed distress signal (Tier A already returned earlier; this
    // is Tier B's 'clear' or a standalone-confirmed 'ambiguous') overrides
    // everything else this turn, including onTopic — the crisis redirect
    // replaces the model's own reply regardless of what else it decided.
    const finalReply = distressConfirmed
      ? CRISIS_REDIRECT_MESSAGE
      : turn.onTopic
        ? turn.reply
        : buildOffTopicReply(walkthrough);

    // Same fire-and-forget-on-failure posture as the problem_not_found
    // branch above (and logLlmUsage/logTurnTrace's existing precedent):
    // persistence failing here must not turn an already-generated,
    // already-cost reply into a 500. User append, assistant append, and
    // title-set are one unit — if the user append fails, the rest are
    // skipped too, so a later request never finds an orphaned assistant
    // row with no paired preceding user turn.
    try {
      await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
      await appendMessage(sessionId, {
        role: 'assistant',
        content: scrubNames(finalReply, names),
        model: 'gpt4',
        // topic/struggling are no longer set per-turn (cost refactor Phase
        // 3) — that signal is moving to a nightly batched pass over each
        // student's full day of turns instead of a live field on every
        // single one. These two columns stay false/null until that job
        // exists and writes them itself; the teacher-facing "recurring
        // struggles" view will show nothing new until it does.
        topic: null,
        struggling: false,
        materialId: walkthrough ? walkthrough.materialId : turn.materialId,
        problemLabel: walkthrough ? `Problem ${walkthrough.problemNumber}` : turn.problemLabel,
      });
      if (isFirstTurn && turn.title) await setSessionTitle(sessionId, turn.title);
    } catch (persistError) {
      console.error('[chat] failed to persist chat turn', { sessionId, error: persistError });
    }

    await recordUsage(clientIp, totalUsage.outputTokens);

    void logTurnTrace({
      sessionId,
      branch: distressConfirmed ? 'distress_flag' : !turn.onTopic ? 'off_topic' : walkthrough ? 'walkthrough_delivery' : 'ordinary_chat',
      toolCalls: allToolCalls,
      stepBefore: stepBeforeTrace,
      stepAfter: walkthrough ? currentStep : null,
      onTopic: turn.onTopic,
      needsEscalation: escalated,
      problemComplete: turn.problemComplete,
      corruptionDetected: turn.corruptionDetected,
    });

    return NextResponse.json({ reply: finalReply, sessionId, title: isFirstTurn ? turn.title ?? undefined : undefined });
  } catch (err) {
    // Full detail stays server-side only — never forward a raw
    // provider/SDK error string (HTTP status, provider error body, stack
    // trace) to the client. ChatPage.tsx renders whatever `error` comes
    // back directly inside the chat transcript as if it were the
    // assistant's own reply, so anything technical that leaks here reads
    // to the student as if the tutor said it.
    console.error('[chat] request failed', err);
    const rateLimited =
      (err instanceof OpenAI.APIError && err.status === 429) ||
      (typeof err === 'object' && err !== null && 'status' in err && (err as { status?: unknown }).status === 429);
    const clientError = rateLimited
      ? 'The AI service is busy right now — please try again in a minute.'
      : 'Something went wrong on our end — please try again.';
    return NextResponse.json({ error: clientError }, { status: rateLimited ? 429 : 500 });
  }
}
