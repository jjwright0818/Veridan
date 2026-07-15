// Shared message-id counter for the student chat and the teacher's "try
// it as a student" preview — both now call the real /api/chat endpoint
// for every model, including "notes-only" (see src/app/api/chat/route.ts
// and src/lib/rag/prompt.ts's buildNotesOnlyReply), so this file no
// longer holds any canned reply content.

let msgId = 0;

export function nextMessageId(): string {
  return String(++msgId);
}
