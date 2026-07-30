'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { nextMessageId } from '@/lib/demo-chat';
import type { Course } from '@/lib/courses';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import WelcomeCards from './WelcomeCards';
import ChatThread, { Message } from './ChatThread';
import Composer, { type ModelId } from './Composer';
import HowToUse from './HowToUse';
import type { Chat } from './ChatHistoryPanel';

type View = 'welcome' | 'chat' | 'how-to-use';

interface ChatPageProps {
  courseId: string;
  course: Course;
  // Set when rendered from the teacher's dedicated chat page — TopBar's
  // back link points at the dashboard instead of "All courses."
  backHref?: string;
  backLabel?: string;
}

// The real chat experience — shared by the student's own chat
// (src/app/course/[id]/page.tsx) and the teacher's "try it as a
// student" preview (src/app/teacher/[id]/chat/page.tsx), which is a
// thin wrapper around this same component (Step 3.13), not a
// separately maintained copy. This is what keeps the two roles' chat
// actually in sync structurally, rather than by remembering to mirror
// every change into two places by hand — which is exactly the kind of
// drift that had crept in before this extraction.
export default function ChatPage({ courseId, course, backHref, backLabel }: ChatPageProps) {
  const [view, setView] = useState<View>('welcome');
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeChat, setActiveChat] = useState<string | undefined>(undefined);
  const [composerValue, setComposerValue] = useState('');
  const [pending, setPending] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);

  async function refreshChats() {
    const { data } = await api<{ sessions: { id: string; title: string | null; updatedAt: string }[] }>(
      `/api/classes/${courseId}/chat-sessions`
    );
    setChats((data?.sessions ?? []).map((s) => ({ id: s.id, title: s.title ?? 'New chat' })));
  }

  useEffect(() => {
    refreshChats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  // "Notes only" goes through the same real endpoint as normal chat —
  // the server decides whether to synthesize a reply or just quote
  // retrieved passages back, based on `model` (see /api/chat/route.ts).
  // `activeChat` doubles as the real session id — undefined means "no
  // session yet," and the server creates one on the first send.
  async function handleSend(
    text: string,
    model: ModelId,
    mainSectionId?: string,
    attachedMaterialIds?: string[],
    file?: File,
    attachmentLabels?: string[]
  ) {
    const userMsg: Message = { id: nextMessageId(), role: 'user', content: text, attachments: attachmentLabels };
    setMessages((m) => [...m, userMsg]);
    setView('chat');

    const wasFirstMessage = !activeChat;
    setPending(true);
    // A file rides along as multipart — everything else stays plain
    // JSON, the common case, unaffected. The file is ephemeral: sent for
    // this one request only, never stored, never resent on later turns.
    let requestInit: RequestInit;
    if (file) {
      const formData = new FormData();
      formData.append('classId', courseId);
      formData.append('message', text);
      formData.append('model', model);
      if (mainSectionId) formData.append('mainSectionId', mainSectionId);
      for (const id of attachedMaterialIds ?? []) formData.append('attachedMaterialIds', id);
      if (activeChat) formData.append('sessionId', activeChat);
      formData.append('file', file);
      requestInit = { method: 'POST', body: formData };
    } else {
      requestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: courseId,
          message: text,
          model,
          mainSectionId,
          attachedMaterialIds,
          sessionId: activeChat,
        }),
      };
    }
    const { data, error } = await api<{ reply: string; mode?: 'notes-only'; sessionId?: string | null; title?: string }>(
      '/api/chat',
      requestInit
    );
    setPending(false);

    setMessages((m) => [
      ...m,
      {
        id: nextMessageId(),
        role: 'assistant',
        mode: data?.mode,
        content: data?.reply ?? `Something went wrong: ${error}`,
        // Not for notes-only — that's quoted source material, not a
        // generated conversational reply, so it should just appear.
        animate: !data?.mode,
      },
    ]);

    if (data?.sessionId && data.sessionId !== activeChat) setActiveChat(data.sessionId);
    if (wasFirstMessage && data?.title) refreshChats();
  }

  function handleNewChat() {
    setMessages([]);
    setActiveChat(undefined);
    setComposerValue('');
    setView('welcome');
  }

  async function handleSelectChat(id: string) {
    setActiveChat(id);
    setView('chat');
    setMessages([]);
    const { data } = await api<{ messages: { id: string; role: 'user' | 'assistant'; content: string }[] }>(
      `/api/classes/${courseId}/chat-sessions/${id}`
    );
    setMessages((data?.messages ?? []).map((m) => ({ id: m.id, role: m.role, content: m.content })));
  }

  return (
    <div style={{ display: 'flex', height: '100vh', background: 'var(--app-bg)', overflow: 'hidden' }}>
      <Sidebar
        activeChat={activeChat}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onHowToUse={() => setView('how-to-use')}
        chats={chats}
      />

      {/* Main column — overflow visible so composer dropdowns can escape upward */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <TopBar course={course} backHref={backHref} backLabel={backLabel} />

        {view === 'how-to-use' ? (
          <HowToUse onBack={() => setView('welcome')} />
        ) : (
          <>
            {/* Scrollable content */}
            <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
              {view === 'welcome' ? (
                <WelcomeCards course={course} onCardClick={(p) => setComposerValue(p)} />
              ) : (
                <ChatThread messages={messages} pending={pending} />
              )}
            </div>
            {/* Composer outside the scroll area so panels can escape upward */}
            <Composer
              key={activeChat ?? 'new'}
              value={composerValue}
              onChange={setComposerValue}
              onSend={handleSend}
              course={course}
            />
          </>
        )}
      </div>
    </div>
  );
}
