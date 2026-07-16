'use client';

import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Plus,
  Sparkles,
  ChevronDown,
  ArrowUp,
  ArrowLeft,
  Upload,
  Library,
  FileText,
  X,
} from 'lucide-react';

interface HowToUseProps {
  onBack: () => void;
}

type Highlight = 'history' | 'attach' | 'model' | 'user-msg' | 'assistant-msg';

interface Step {
  title: string;
  description: React.ReactNode;
  highlight: Highlight;
}

const STEPS: Step[] = [
  {
    title: 'Your chat history',
    highlight: 'history',
    description: (
      <>
        Every conversation is saved automatically and listed under <strong>Recent</strong> in the
        left sidebar. Click any past chat to pick it back up right where you left off, or hit{' '}
        <strong>New chat</strong> to start over. Each class keeps its own separate history.
      </>
    ),
  },
  {
    title: 'Attaching files',
    highlight: 'attach',
    description: (
      <>
        The <strong>+</strong> button does two things: <strong>Upload a file</strong> attaches
        something from your own device for just this one message — never stored, never resent.{' '}
        <strong>Upload course material</strong> pulls in your teacher&apos;s actual materials for
        the class, and lets you mark a whole section as your ongoing context.
      </>
    ),
  },
  {
    title: 'Choosing a model',
    highlight: 'model',
    description: (
      <>
        Switch between <strong>Claude Sonnet 5</strong> and <strong>GPT-5.6 Terra</strong> — both
        follow the same materials-grounded, Socratic approach, so pick whichever explains things
        best to you. <strong>Notes only</strong> skips the AI and returns your teacher&apos;s
        source passages directly. Your choice is remembered next time.
      </>
    ),
  },
  {
    title: 'Getting good answers',
    highlight: 'user-msg',
    description: (
      <>
        Be specific about what you&apos;re actually stuck on, show your work if you have any, and
        ask one focused question at a time — like the example on the right, not just &quot;help
        with eigenvalues.&quot; Naming the specific assignment or section gets you more grounded
        help.
      </>
    ),
  },
  {
    title: 'How it teaches',
    highlight: 'assistant-msg',
    description: (
      <>
        Veridan is built to guide, not just answer — expect questions back and hints before full
        solutions, following the same steps your teacher actually used in class. That&apos;s a
        guiding question, not a stall — lean into it.
      </>
    ),
  },
];

const DEMO_CHATS = ['Eigenvalues of a 2×2 matrix', 'Diagonalization criteria', 'Week 3 problem set walkthr...'];

function Region({
  active,
  dimWhenInactive = true,
  children,
  style,
}: {
  active: boolean;
  dimWhenInactive?: boolean;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={{
        borderRadius: 10,
        transition: 'box-shadow 0.25s, opacity 0.25s',
        boxShadow: active ? '0 0 0 2.5px var(--acc)' : '0 0 0 2.5px transparent',
        opacity: !active && dimWhenInactive ? 0.4 : 1,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// A static, deliberately simplified replica of the real chat UI (Sidebar +
// TopBar + ChatThread + Composer) — not the live components themselves, so
// this can't drift out of sync functionally, but built from the same
// colors/shapes so what a student sees here actually looks like where
// they're about to land. Each step highlights the one region it's
// currently explaining.
function MiniDashboard({ highlight }: { highlight: Highlight }) {
  return (
    <div
      style={{
        width: 560,
        maxWidth: '100%',
        height: 380,
        background: '#fff',
        borderRadius: 18,
        border: '1px solid rgba(0,0,0,0.1)',
        boxShadow: '0 12px 40px rgba(0,0,0,0.12)',
        display: 'flex',
        overflow: 'hidden',
      }}
    >
      {/* Mini sidebar */}
      <div
        style={{
          width: 132,
          flexShrink: 0,
          background: '#ebebeb',
          borderRight: '1px solid rgba(0,0,0,0.08)',
          padding: '14px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 2px' }}>
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: 6,
              background: 'var(--acc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <GraduationCap size={11} color="#fff" strokeWidth={2} />
          </div>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: '#111' }}>Veridan</span>
        </div>

        <Region active={highlight === 'history'} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 4 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '5px 8px',
              borderRadius: 6,
              border: '1px solid rgba(0,0,0,0.13)',
              background: '#fff',
              fontSize: 9,
              fontWeight: 500,
              color: '#111',
            }}
          >
            <Plus size={9} strokeWidth={2.5} />
            New chat
          </div>
          <div style={{ fontSize: 7.5, fontWeight: 600, color: '#aaa', letterSpacing: '0.05em', padding: '2px 2px 0' }}>
            RECENT
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {DEMO_CHATS.map((c, i) => (
              <div
                key={c}
                style={{
                  fontSize: 8.5,
                  padding: '4px 6px',
                  borderRadius: 5,
                  background: i === 0 ? '#fff' : 'transparent',
                  color: i === 0 ? '#111' : '#777',
                  fontWeight: i === 0 ? 500 : 400,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {c}
              </div>
            ))}
          </div>
        </Region>
      </div>

      {/* Main column */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Mini top bar */}
        <div
          style={{
            height: 26,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            padding: '0 12px',
            borderBottom: '1px solid rgba(0,0,0,0.08)',
            gap: 4,
          }}
        >
          <ArrowLeft size={9} color="#999" />
          <span style={{ fontSize: 8, color: '#999' }}>All courses</span>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 8, fontWeight: 500, color: '#555' }}>Calc AB · MATH101</span>
        </div>

        {/* Mini thread */}
        <div style={{ flex: 1, overflow: 'hidden', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Region active={highlight === 'user-msg'} style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <div
              style={{
                background: 'var(--acc)',
                color: '#fff',
                borderRadius: '10px 10px 3px 10px',
                padding: '7px 10px',
                fontSize: 9.5,
                lineHeight: 1.5,
                maxWidth: 280,
              }}
            >
              I don&apos;t understand why we set the determinant to zero when finding eigenvalues.
            </div>
          </Region>

          <Region active={highlight === 'assistant-msg'} style={{ display: 'flex', gap: 7, alignItems: 'flex-start' }}>
            <div
              style={{
                width: 18,
                height: 18,
                borderRadius: 5,
                background: 'var(--acc)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                marginTop: 1,
              }}
            >
              <GraduationCap size={9} color="#fff" strokeWidth={2} />
            </div>
            <div
              style={{
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.09)',
                borderRadius: '3px 10px 10px 10px',
                padding: '7px 10px',
                fontSize: 9.5,
                lineHeight: 1.5,
                color: '#111',
                maxWidth: 300,
              }}
            >
              Good question — what does the determinant of (A − λI) tell us about that matrix?
              Think about when a matrix fails to be invertible.
            </div>
          </Region>
        </div>

        {/* Mini composer */}
        <div style={{ padding: '0 16px 16px', position: 'relative' }}>
          {/* Attach popover mock */}
          {highlight === 'attach' && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% - 6px)',
                left: 16,
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 9,
                boxShadow: '0 6px 20px rgba(0,0,0,0.12)',
                overflow: 'hidden',
                zIndex: 20,
                minWidth: 132,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 10px', fontSize: 8.5, color: '#111', borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
                <Upload size={9} color="#666" />
                Upload a file
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 10px', fontSize: 8.5, color: '#111' }}>
                <Library size={9} color="#666" />
                Upload course material
              </div>
            </div>
          )}

          {/* Model dropdown mock */}
          {highlight === 'model' && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% - 6px)',
                left: 52,
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 9,
                boxShadow: '0 6px 20px rgba(0,0,0,0.12)',
                overflow: 'hidden',
                zIndex: 20,
                minWidth: 128,
              }}
            >
              {[
                { icon: Sparkles, label: 'Claude Sonnet 5', active: true },
                { icon: Sparkles, label: 'GPT-5.6 Terra', active: false },
                { icon: FileText, label: 'Notes only', active: false },
              ].map(({ icon: Icon, label, active }) => (
                <div
                  key={label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px',
                    fontSize: 8.5,
                    background: active ? 'var(--acc-muted)' : 'transparent',
                    color: active ? 'var(--acc)' : '#111',
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <Icon size={9} color={active ? 'var(--acc)' : '#888'} />
                  {label}
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              background: '#fff',
              border: '1px solid rgba(0,0,0,0.1)',
              borderRadius: 12,
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: 9, color: '#bbb' }}>Ask your tutor anything…</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <Region
                active={highlight === 'attach'}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 6,
                  border: '1px solid rgba(0,0,0,0.13)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Plus size={10} color="#666" strokeWidth={2.5} />
              </Region>
              <Region
                active={highlight === 'model'}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  padding: '3px 7px',
                  borderRadius: 6,
                  border: '1px solid rgba(0,0,0,0.13)',
                }}
              >
                <Sparkles size={9} color="var(--acc)" />
                <span style={{ fontSize: 8, fontWeight: 500, color: '#444' }}>Claude Sonnet 5</span>
                <ChevronDown size={8} color="#999" />
              </Region>
              <div style={{ flex: 1 }} />
              <div
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 6,
                  background: 'var(--acc)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <ArrowUp size={11} color="#fff" strokeWidth={2.5} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function HowToUse({ onBack }: HowToUseProps) {
  const [step, setStep] = useState(0);
  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
      {/* Skip / exit */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '14px 24px 0' }}>
        <button
          onClick={onBack}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 12.5,
            color: '#999',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '4px 8px',
          }}
        >
          <X size={13} />
          Skip
        </button>
      </div>

      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 48,
          padding: '20px 32px 48px',
          flexWrap: 'wrap',
        }}
      >
        {/* Text panel */}
        <div style={{ width: 320, flexShrink: 0 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--acc)', letterSpacing: '0.05em', marginBottom: 10 }}>
            STEP {step + 1} OF {STEPS.length}
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 700, color: '#111', marginBottom: 12 }}>{current.title}</h2>
          <p style={{ fontSize: 14.5, color: '#555', lineHeight: 1.7, marginBottom: 28 }}>{current.description}</p>

          {/* Nav */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                border: '1px solid rgba(0,0,0,0.13)',
                background: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: step === 0 ? 'default' : 'pointer',
                opacity: step === 0 ? 0.4 : 1,
                flexShrink: 0,
              }}
            >
              <ChevronLeft size={17} color="#555" />
            </button>

            {/* Progress dots */}
            <div style={{ display: 'flex', gap: 6, flex: 1, justifyContent: 'center' }}>
              {STEPS.map((s, i) => (
                <button
                  key={s.title}
                  onClick={() => setStep(i)}
                  style={{
                    width: i === step ? 18 : 6,
                    height: 6,
                    borderRadius: 3,
                    border: 'none',
                    background: i === step ? 'var(--acc)' : 'rgba(0,0,0,0.13)',
                    cursor: 'pointer',
                    transition: 'width 0.2s, background 0.2s',
                    padding: 0,
                  }}
                />
              ))}
            </div>

            {isLast ? (
              <button
                onClick={onBack}
                style={{
                  padding: '0 18px',
                  height: 38,
                  borderRadius: 10,
                  border: 'none',
                  background: 'var(--acc)',
                  color: '#fff',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                Back to Veridan
              </button>
            ) : (
              <button
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  border: 'none',
                  background: 'var(--acc)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <ChevronRight size={17} color="#fff" />
              </button>
            )}
          </div>
        </div>

        {/* Live-look preview */}
        <MiniDashboard highlight={current.highlight} />
      </div>
    </div>
  );
}
