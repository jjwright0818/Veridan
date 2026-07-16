'use client';

import { HelpCircle, History, Paperclip, Sparkles, MessageSquareText, Compass } from 'lucide-react';

interface HowToUseProps {
  onBack: () => void;
}

function Step({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof History;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: 'flex', gap: 16, marginBottom: 26 }}>
      <div
        style={{
          width: 38,
          height: 38,
          borderRadius: 10,
          background: 'var(--acc-light)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Icon size={18} color="var(--acc)" strokeWidth={1.85} />
      </div>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ fontSize: 15.5, fontWeight: 700, color: '#111', marginBottom: 6 }}>{title}</h3>
        <div style={{ fontSize: 14, color: '#555', lineHeight: 1.7 }}>{children}</div>
      </div>
    </div>
  );
}

export default function HowToUse({ onBack }: HowToUseProps) {
  return (
    <div style={{ flex: 1, overflow: 'auto' }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '48px 32px 60px' }}>
        {/* Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 14, marginBottom: 40 }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 16,
              background: 'var(--acc-light)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <HelpCircle size={28} color="var(--acc)" strokeWidth={1.75} />
          </div>
          <div>
            <h2 style={{ fontSize: 24, fontWeight: 700, color: '#111', marginBottom: 6 }}>How to use Veridan</h2>
            <p style={{ fontSize: 14.5, color: '#888', lineHeight: 1.6 }}>
              A quick walkthrough of everything available to you in the chat.
            </p>
          </div>
        </div>

        {/* Steps */}
        <Step icon={History} title="Your chat history">
          Every conversation is saved automatically and listed under &quot;Recent&quot; in the
          left sidebar. Click any past chat to pick it back up right where you left off, or hit
          &quot;New chat&quot; to start over. Each class keeps its own separate history, so
          nothing crosses over between courses.
        </Step>

        <Step icon={Paperclip} title="Attaching files">
          The <strong>+</strong> button next to the message box does two different things:
          <ul style={{ margin: '8px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>
              <strong>Upload a file</strong> — attach something from your own device (a PDF,
              image, or text file) for just this one message. It&apos;s sent straight to the
              model for that question only, and is never stored or resent on later turns.
            </li>
            <li>
              <strong>Upload course material</strong> — pull in your teacher&apos;s actual
              materials for the class. Browse by section, then either check individual files to
              attach in full, or mark a whole section as your <strong>Main</strong> context — that
              anchors what the tutor retrieves from for the rest of the conversation, not just
              one message.
            </li>
          </ul>
        </Step>

        <Step icon={Sparkles} title="Choosing a model">
          The model button in the toolbar defaults to Claude Sonnet 5. Click it to switch:
          <ul style={{ margin: '8px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>
              <strong>Claude Sonnet 5 / GPT-5.6 Terra</strong> — two different underlying AI
              models. Both follow the same materials-grounded, Socratic approach — pick whichever
              explains things best to you.
            </li>
            <li>
              <strong>Notes only</strong> — skips the AI entirely and returns the actual source
              passages from your teacher&apos;s materials, with no generated text. Useful when you
              just want the primary source, or want to check the tutor&apos;s explanation against
              it directly.
            </li>
          </ul>
          Your choice is remembered the next time you open a chat.
        </Step>

        <Step icon={MessageSquareText} title="Getting good answers">
          A few things that make a real difference in what you get back:
          <ul style={{ margin: '8px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>
              Be specific about what you&apos;re stuck on. &quot;I don&apos;t understand why we
              set the determinant to zero&quot; gets a far more useful answer than &quot;help with
              eigenvalues.&quot;
            </li>
            <li>
              Show your work. If you&apos;ve already tried something, paste it in — the tutor can
              meet you where you actually are instead of starting over.
            </li>
            <li>
              Ask &quot;why,&quot; not just &quot;what.&quot; The tutor is built to walk you
              through reasoning rather than hand over a final answer — ask for the next step or a
              hint instead of &quot;just tell me the answer.&quot;
            </li>
            <li>One question at a time reads better than several unrelated ones in one message.</li>
            <li>
              Name the specific assignment or section you mean, and pair it with &quot;Upload
              course material&quot; above — that&apos;s what gets you grounded, on-topic help
              instead of a generic answer.
            </li>
          </ul>
        </Step>

        <Step icon={Compass} title="How it teaches">
          Veridan is designed to guide, not just answer — expect questions back, hints before full
          solutions, and explanations that follow the same steps your teacher actually used in
          class. Curious about the mechanics behind that? Check out &quot;What is Veridan?&quot;
          from the sign-in screen.
        </Step>

        {/* Back */}
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
          <button
            onClick={onBack}
            style={{
              padding: '11px 28px',
              borderRadius: 12,
              border: 'none',
              background: 'var(--acc)',
              color: '#fff',
              fontSize: 14.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Back to Veridan
          </button>
        </div>
      </div>
    </div>
  );
}
