import { NextRequest, NextResponse } from 'next/server';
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
  walkthroughEscalationComplete,
  sumUsage,
  type AttachedFile,
  type TutorTurnResult,
  type ToolHandlers,
  type ToolCallRecord,
} from '@/lib/llm/chat';
import { buildWalkthroughDeliverySystemPrompt } from '@/lib/llm/prompts/walkthrough-delivery';
import { buildWalkthroughEscalationSystemPrompt } from '@/lib/llm/prompts/walkthrough-escalation';
import { getUserIdentity } from '@/lib/identity/admin';
import { scrubNames, type NameFields } from '@/lib/scrub/names';
import {
  createSession,
  getOwnedSession,
  getSessionHistory,
  appendMessage,
  setSessionTitle,
  getSessionSection,
  updateSessionSection,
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
  type StoredWalkthrough,
} from '@/lib/chat/walkthrough';
import { checkLimit, recordUsage, extractClientIp } from '@/lib/chat/rateLimit';
import { logTurnTrace } from '@/lib/chat/turnTrace';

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
// every Claude call (whether or not a walkthrough is already active),
// executed server-side and adjudicated the same way the regex path is
// — never trusted as a bare model self-report. advance_step is the sole
// write path for step state — resolvedStepIndex in the model's own
// structured output is telemetry only. See src/lib/chat/walkthrough.ts
// (tryAdvanceStep, verifyProblemNumber, getOrCreateWalkthrough) and
// src/lib/llm/anthropic.ts (the tool loop itself).
//
// gpt4 is gone entirely (cost refactor Phase 2) — Claude is the only
// provider for chat now. openai.ts is ingestion-only.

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
  file: File | null;
}

// Most requests are plain JSON — a file rides along as multipart
// instead (Composer.tsx only builds FormData when one's attached), so
// this is the one place that has to handle both shapes.
async function parseRequest(request: NextRequest): Promise<ParsedRequest> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const file = formData.get('file');
    return {
      classId: formData.get('classId'),
      message: (formData.get('message') as string | null ?? '').trim(),
      mainSectionId: (formData.get('mainSectionId') as string | null) ?? undefined,
      attachedMaterialIds: formData.getAll('attachedMaterialIds').map(String),
      requestedSessionId: (formData.get('sessionId') as string | null) ?? undefined,
      modelRaw: formData.get('model'),
      file: file instanceof File ? file : null,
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
    file: null,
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

// Escalation's context used to be *only* the walkthrough's own pre-
// computed solution — no live retrieval at all. Generation now bakes
// commonly-needed supplementary content into each step up front, but it
// can't anticipate everything, so escalation still gets its own real
// retrieval, scoped to the student's specific question, as a second
// line of grounding before falling back to the model's own general
// knowledge.
async function buildEscalationSystemPrompt(
  classId: string,
  message: string,
  names: NameFields,
  effectiveMainSectionId: string | undefined,
  attachedMaterialIds: string[],
  walkthrough: StoredWalkthrough
): Promise<string> {
  const fullContext = buildFullContext(walkthrough);
  const ragContext = await retrieveContext(classId, message, names, effectiveMainSectionId, attachedMaterialIds);
  const ragBlock = buildRetrievedMaterialBlock(ragContext);
  return `${buildWalkthroughEscalationSystemPrompt()}\n\n${fullContext}\n\n=== Additional course material retrieved for this specific question (may or may not be relevant — use it only if it actually bears on the gap) ===\n\n${ragBlock}`;
}

export async function POST(request: NextRequest) {
  const { classId, message, mainSectionId, attachedMaterialIds, requestedSessionId, modelRaw, file } =
    await parseRequest(request);
  const notesOnly = modelRaw === 'notes-only';

  if (typeof classId !== 'string' || !classId) {
    return NextResponse.json({ error: 'classId is required.' }, { status: 400 });
  }
  if (!message) {
    return NextResponse.json({ error: 'message is required.' }, { status: 400 });
  }

  // A student's own ad hoc attachment (Step 3.13) — validated once,
  // here, before it's ever passed down. Never sent to Mathpix (ephemeral
  // and ungraded, not course material — paying for OCR on it isn't
  // warranted); never stored; never resent on a later turn.
  let attachedFile: AttachedFile | null = null;
  if (file) {
    if (notesOnly) {
      return NextResponse.json(
        { error: "Notes only mode can't use an uploaded file — switch models first." },
        { status: 400 }
      );
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json({ error: 'That file is too large — attachments are limited to 1MB.' }, { status: 400 });
    }
    if (!SUPPORTED_FILE_TYPES.has(file.type)) {
      return NextResponse.json({ error: 'Unsupported file type — try a PDF, image, or text file.' }, { status: 400 });
    }
    attachedFile = { buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type, name: file.name };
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

    // Notes-only stops here — no model call of any kind, no synthesis,
    // no persistence, and no walkthrough involvement either. Also a
    // narrower retrieval than real chat: a plain name-match or top-K
    // similarity search (retrieveNotesOnlyContext), not the sequence-
    // aware backbone walk built for a generative answer.
    if (notesOnly) {
      const notesContext = await retrieveNotesOnlyContext(classId, message, names, mainSectionId, attachedMaterialIds);
      return NextResponse.json({ reply: buildNotesOnlyReply(notesContext), mode: 'notes-only' });
    }

    // Session resolved once, upfront — both the walkthrough path (needs
    // a session id to look up/create its step-progress row) and the
    // normal path share it.
    const owned = requestedSessionId ? await getOwnedSession(requestedSessionId, classId, auth.ownerCode) : null;
    const sessionId = owned?.id ?? (await createSession(classId, auth.ownerCode, auth.role, mainSectionId));
    const history = owned ? await getSessionHistory(sessionId) : [];
    const isFirstTurn = history.length === 0;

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
    let isNewWalkthrough = false;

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
        await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
        await appendMessage(sessionId, {
          role: 'assistant',
          content: reply,
          model: 'claude',
          topic: null,
          struggling: false,
          materialId: null,
          problemLabel: null,
        });
        void logTurnTrace({
          sessionId,
          branch: 'problem_not_found',
          toolCalls: [],
          stepBefore: stepBeforeTrace,
          stepAfter: stepBeforeTrace,
          onTopic: null,
          needsEscalation: false,
          problemComplete: false,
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
        isNewWalkthrough = progress.isNew;
        currentStep = progress.currentStep;
      }
    }

    // Server-adjudicated tools, available on BOTH the ordinary-chat and
    // walkthrough-delivery calls below — a free-form reference the
    // regex missed can still open a walkthrough mid-turn via
    // open_problem, and advance_step is the sole write path for step
    // state (resolvedStepIndex in the model's structured output is
    // telemetry only, never read to mutate current_step).
    const toolHandlers: ToolHandlers = {
      async openProblem(problemNumber) {
        if (!Number.isFinite(problemNumber)) {
          return { content: 'No valid problem number was given.', summary: 'invalid problem_number' };
        }
        if (walkthrough && problemNumber === walkthrough.problemNumber) {
          return {
            content: `Problem ${problemNumber} is already the active problem — no need to reopen it.`,
            summary: `already active: ${problemNumber}`,
          };
        }
        const ref = await verifyProblemNumber(
          problemNumber,
          classId,
          message,
          names,
          effectiveMainSectionId,
          attachedMaterialIds,
          walkthrough?.materialId
        );
        if (!ref) {
          return {
            content: `Problem ${problemNumber} could not be found in the materials available for this class — tell the student plainly, don't guess at its content.`,
            summary: `not found: ${problemNumber}`,
          };
        }
        const created = await getOrCreateWalkthrough(classId, ref);
        if (!created) {
          return {
            content: `Problem ${problemNumber} exists, but this class has hit today's limit on generating new walkthroughs — help the student with it as ordinary course material instead, without step-by-step tracking.`,
            summary: `generation cap hit: ${problemNumber}`,
          };
        }
        walkthrough = created;
        const progress = await getOrCreateProgress(sessionId, created.id);
        isNewWalkthrough = progress.isNew;
        currentStep = progress.currentStep;
        const windowed = buildWindowedContext(created, currentStep);
        return {
          content: `Opened Problem ${problemNumber}.\n\n${windowed}`,
          summary: `opened ${problemNumber} at step ${currentStep}`,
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
    };

    // The single merged call for this turn — walkthrough delivery
    // (Haiku, Socratic voice) if one is active going in, otherwise
    // ordinary chat (Sonnet, general tutor voice). Either way, the tools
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
        `${buildWalkthroughDeliverySystemPrompt(isNewWalkthrough)}\n\n${windowedContext}`,
        message,
        names,
        history,
        isFirstTurn,
        toolHandlers,
        sessionId
      );
      totalUsage = turn.usage;
      allToolCalls.push(...turn.toolCalls);
    } else {
      const context = await retrieveContext(classId, message, names, effectiveMainSectionId, attachedMaterialIds);
      const systemPrompt = buildTutorSystemPrompt();
      const userPrompt = buildUserPromptWithContext(message, context);
      turn = await chatComplete(
        systemPrompt,
        userPrompt,
        names,
        history,
        context.validMaterials,
        isFirstTurn,
        toolHandlers,
        attachedFile,
        sessionId
      );
      totalUsage = turn.usage;
      allToolCalls.push(...turn.toolCalls);
    }

    // Escalation only ever applies once a walkthrough is actually in
    // play (either active going in, or opened mid-turn via the tool
    // above) — buildEscalationSystemPrompt fundamentally needs a
    // StoredWalkthrough to build its full-context grounding from.
    // Ordinary chat with genuinely nothing walkthrough-related has no
    // equivalent escalation mechanism, same as before this refactor.
    if (turn.onTopic && turn.needsEscalation && walkthrough) {
      const escalationPrompt = await buildEscalationSystemPrompt(
        classId,
        message,
        names,
        effectiveMainSectionId,
        attachedMaterialIds,
        walkthrough
      );
      const escalation = await walkthroughEscalationComplete(escalationPrompt, message, names, sessionId);
      const windowedContext = buildWindowedContext(walkthrough, currentStep);
      const redelivery = await walkthroughDeliveryComplete(
        `${buildWalkthroughDeliverySystemPrompt(false)}\n\n${windowedContext}\n\n=== Newly worked out guidance for the student's current difficulty ===\n\n${escalation.work}`,
        message,
        names,
        history,
        isFirstTurn,
        toolHandlers,
        sessionId
      );
      totalUsage = sumUsage(totalUsage, escalation.usage, redelivery.usage);
      allToolCalls.push(...redelivery.toolCalls);
      turn = redelivery;
      await appendCommonQuestion(walkthrough.id, currentStep, { trigger: message, guidance: turn.reply });
    }

    const finalReply = turn.onTopic ? turn.reply : buildOffTopicReply(walkthrough);

    await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
    await appendMessage(sessionId, {
      role: 'assistant',
      content: scrubNames(finalReply, names),
      model: 'claude',
      topic: turn.onTopic ? turn.topic : null,
      struggling: turn.onTopic && turn.struggling,
      materialId: walkthrough ? walkthrough.materialId : turn.materialId,
      problemLabel: walkthrough ? `Problem ${walkthrough.problemNumber}` : turn.problemLabel,
    });
    if (isFirstTurn && turn.title) await setSessionTitle(sessionId, turn.title);

    await recordUsage(clientIp, totalUsage.outputTokens);

    void logTurnTrace({
      sessionId,
      branch: !turn.onTopic ? 'off_topic' : walkthrough ? 'walkthrough_delivery' : 'ordinary_chat',
      toolCalls: allToolCalls,
      stepBefore: stepBeforeTrace,
      stepAfter: walkthrough ? currentStep : null,
      onTopic: turn.onTopic,
      needsEscalation: turn.needsEscalation,
      problemComplete: turn.problemComplete,
    });

    return NextResponse.json({ reply: finalReply, sessionId, title: isFirstTurn ? turn.title ?? undefined : undefined });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Chat failed.' }, { status: 500 });
  }
}
