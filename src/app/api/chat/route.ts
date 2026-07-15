import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { retrieveContext, retrieveNotesOnlyContext } from '@/lib/rag/retrieve';
import { buildTutorSystemPrompt, buildUserPromptWithContext, buildNotesOnlyReply } from '@/lib/rag/prompt';
import { chatComplete, walkthroughTurnComplete, type ChatModelId, type AttachedFile } from '@/lib/llm/chat';
import { buildWalkthroughTurnSystemPrompt } from '@/lib/llm/prompts/walkthrough-turn';
import { getUserIdentity } from '@/lib/identity/admin';
import { scrubNames } from '@/lib/scrub/names';
import { createSession, getOwnedSession, getSessionHistory, appendMessage, setSessionTitle } from '@/lib/chat/history';
import {
  resolveProblemReference,
  getOrCreateWalkthrough,
  getOrCreateProgress,
  advanceStep,
  appendCommonQuestion,
  buildWindowedContext,
  buildFullContext,
} from '@/lib/chat/walkthrough';
import { checkLimit, recordUsage, extractClientIp } from '@/lib/chat/rateLimit';

// Real chat endpoint, real retrieval, real multi-turn history (outline.md
// Phase 3 items #18-20). Name scrubbing (whoever is chatting — student or
// teacher previewing) is enforced in two places: chat.ts's chatComplete
// scrubs the constructed prompt before generation (whichever provider it
// routes to), and retrieveContext scrubs the raw question before it's
// embedded for vector search — embedding is its own outbound OpenAI call,
// independent of chatComplete, so it needs the same treatment.
//
// Persistence applies to both roles identically (Step 3.10) — a
// teacher's "try it as a student" preview is real practice for them, not
// just a demo, so it gets the same session/history treatment a student
// does. What differs is ownership: a student session is keyed to their
// pseudonym, a teacher session to their own raw id (never pseudonymized
// — Step 1.2), and struggle-insight aggregation excludes teacher-owned
// sessions (src/lib/chat/insights.ts) so a teacher's own testing never
// shows up as a student struggling.
//
// Cached problem walkthroughs (Step 3.17) plug in as a branch right
// after the session is resolved: resolveProblemReference is a cheap,
// deterministic, zero-model-call check — if it doesn't resolve (no
// specific numbered problem in scope), this falls straight through to
// the exact retrieveContext + chatComplete path that's always run here,
// unchanged.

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

export async function POST(request: NextRequest) {
  const { classId, message, mainSectionId, attachedMaterialIds, requestedSessionId, modelRaw, file } =
    await parseRequest(request);
  const notesOnly = modelRaw === 'notes-only';
  // Student picks the model directly (Composer.tsx) — 'claude' -> Sonnet
  // 5, 'gpt4' -> Terra. Default to 'claude' if missing/unrecognized,
  // matching the picker's own default selected state. For an active
  // walkthrough this is a provider *family*, not a literal model — the
  // family's strong tier solves/escalates, its cheap tier delivers (see
  // claude/implementation.md Step 3.17).
  const chatModel: ChatModelId = modelRaw === 'gpt4' ? 'gpt4' : 'claude';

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

  // Per-IP daily token budget backstop (Step 3.17) — checked before any
  // model or embedding call, ahead of both the walkthrough and normal-
  // chat paths below. DB-backed (not in-memory — Vercel serverless has
  // no durable process memory across invocations).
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
    // no persistence, and no walkthrough involvement either (it stays
    // exactly as Step 3.15 built it). Also a narrower retrieval than real
    // chat: a plain name-match or top-K similarity search
    // (retrieveNotesOnlyContext), not the sequence-aware backbone walk
    // built for a generative answer.
    if (notesOnly) {
      const notesContext = await retrieveNotesOnlyContext(classId, message, names, mainSectionId, attachedMaterialIds);
      return NextResponse.json({ reply: buildNotesOnlyReply(notesContext), mode: 'notes-only' });
    }

    // Session resolved once, upfront — both the walkthrough path (needs
    // a session id to look up/create its step-progress row) and the
    // normal path share it, rather than each resolving it separately the
    // way only the normal path used to.
    const owned = requestedSessionId ? await getOwnedSession(requestedSessionId, classId, auth.ownerCode) : null;
    const sessionId = owned?.id ?? (await createSession(classId, auth.ownerCode, auth.role, mainSectionId));
    const history = owned ? await getSessionHistory(sessionId) : [];
    const isFirstTurn = history.length === 0;

    // Cached problem walkthroughs (Step 3.17) — deterministic, zero-
    // model-call resolution. Doesn't resolve ⇒ this is ordinary chat,
    // falls through to the unchanged path below.
    const problemRef = await resolveProblemReference(message, mainSectionId, attachedMaterialIds);

    // getOrCreateWalkthrough returns null when a cache miss hits the
    // class's daily new-generation cap (src/lib/chat/rateLimit.ts's
    // checkGenerationLimit) — that's not the student's fault, so this
    // falls through to ordinary chat below rather than denying anything.
    const walkthrough = problemRef ? await getOrCreateWalkthrough(classId, problemRef, chatModel) : null;

    if (walkthrough) {
      const currentStep = await getOrCreateProgress(sessionId, walkthrough.id);

      const windowedContext = buildWindowedContext(walkthrough, currentStep);
      let turn = await walkthroughTurnComplete(
        `${buildWalkthroughTurnSystemPrompt()}\n\n${windowedContext}`,
        message,
        names,
        chatModel,
        history,
        isFirstTurn,
        'delivery'
      );
      let totalUsage = turn.usage;

      // The cheap model flagged this turn as outside what it was given
      // — one real turn from the strong tier that solved this problem in
      // the first place, using the full (non-windowed) solution. No leak
      // risk here: this is the model that generated it.
      if (!turn.onTrack) {
        const fullContext = buildFullContext(walkthrough);
        const escalated = await walkthroughTurnComplete(
          `${buildWalkthroughTurnSystemPrompt()}\n\n${fullContext}`,
          message,
          names,
          chatModel,
          history,
          isFirstTurn,
          'escalation'
        );
        totalUsage = {
          inputTokens: totalUsage.inputTokens + escalated.usage.inputTokens,
          outputTokens: totalUsage.outputTokens + escalated.usage.outputTokens,
        };
        turn = escalated;

        // Self-improving cache: fold this escalation's answer back into
        // the step it happened at, so the next student hitting the same
        // gap is answered by the cheap model directly, without escalating
        // again.
        await appendCommonQuestion(walkthrough.id, currentStep, { trigger: message, guidance: turn.reply });
      }

      if (turn.studentAttempted && currentStep < walkthrough.steps.length - 1) {
        await advanceStep(sessionId, walkthrough.id, currentStep + 1);
      }

      await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
      await appendMessage(sessionId, {
        role: 'assistant',
        content: scrubNames(turn.reply, names),
        model: chatModel,
        topic: turn.topic,
        struggling: turn.struggling,
        materialId: walkthrough.materialId,
        problemLabel: `Problem ${walkthrough.problemNumber}`,
      });
      if (isFirstTurn && turn.title) await setSessionTitle(sessionId, turn.title);

      await recordUsage(clientIp, totalUsage.outputTokens);

      return NextResponse.json({ reply: turn.reply, sessionId, title: isFirstTurn ? turn.title : undefined });
    }

    const context = await retrieveContext(classId, message, names, mainSectionId, attachedMaterialIds);

    const systemPrompt = buildTutorSystemPrompt();
    const userPrompt = buildUserPromptWithContext(message, context);
    const result = await chatComplete(
      systemPrompt,
      userPrompt,
      names,
      chatModel,
      history,
      context.validMaterials,
      isFirstTurn,
      attachedFile
    );

    // Stored content is always the bare exchange (scrubbed), not the
    // context-augmented prompt sent to the model this turn — replaying
    // old retrieved context on every future turn would be redundant (and
    // potentially stale) when the assistant's own past reply already
    // reflects what it needed from that context. The attached file
    // itself is never stored either, for the same "ephemeral, this turn
    // only" reason.
    await appendMessage(sessionId, { role: 'user', content: scrubNames(message, names) });
    await appendMessage(sessionId, {
      role: 'assistant',
      content: scrubNames(result.reply, names),
      model: chatModel,
      topic: result.topic,
      struggling: result.struggling,
      materialId: result.materialId,
      problemLabel: result.problemLabel,
    });
    if (isFirstTurn && result.title) await setSessionTitle(sessionId, result.title);

    await recordUsage(clientIp, result.usage.outputTokens);

    return NextResponse.json({ reply: result.reply, sessionId, title: isFirstTurn ? result.title : undefined });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Chat failed.' }, { status: 500 });
  }
}
