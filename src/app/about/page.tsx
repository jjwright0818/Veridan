'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  GraduationCap,
  ArrowLeft,
  GraduationCap as StudentIcon,
  Presentation,
  Cpu,
  ShieldCheck,
  BookOpen,
  ChevronRight,
  Users,
  LineChart,
  FileText,
} from 'lucide-react';

type TabId = 'student' | 'teacher' | 'backend' | 'safety';

const TABS: { id: TabId; label: string; icon: typeof StudentIcon }[] = [
  { id: 'student', label: 'Student dashboard', icon: StudentIcon },
  { id: 'teacher', label: 'Teacher dashboard', icon: Presentation },
  { id: 'backend', label: 'How it works', icon: Cpu },
  { id: 'safety', label: 'Safety & privacy', icon: ShieldCheck },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 26 }}>
      <h3 style={{ fontSize: 15.5, fontWeight: 700, color: '#111', marginBottom: 8 }}>{title}</h3>
      <div style={{ fontSize: 14.5, color: '#555', lineHeight: 1.7 }}>{children}</div>
    </div>
  );
}

// A small static replica of the real UI, not a live component — just
// enough visual fidelity (same colors/shapes) that a prospective
// student or teacher recognizes it once they're actually in the app.
function Example({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 26 }}>
      <div
        style={{
          border: '1px solid rgba(0,0,0,0.08)',
          borderRadius: 12,
          background: '#fafafa',
          padding: 16,
          overflow: 'hidden',
        }}
      >
        {children}
      </div>
      <div style={{ fontSize: 12, color: '#aaa', marginTop: 8, textAlign: 'center' }}>{caption}</div>
    </div>
  );
}

function CourseCardExample({ title, subtitle, color }: { title: string; subtitle: string; color: string }) {
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        background: '#fff',
        border: '1px solid rgba(0,0,0,0.09)',
        borderRadius: 12,
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: 8,
            background: color + '1a',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <BookOpen size={13} color={color} strokeWidth={1.75} />
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, color: '#111', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11, color: '#999' }}>{subtitle}</span>
        <ChevronRight size={12} color="#ccc" />
      </div>
    </div>
  );
}

function ChatBubbleExample() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <div
          style={{
            background: 'var(--acc)',
            color: '#fff',
            borderRadius: '12px 12px 3px 12px',
            padding: '8px 12px',
            fontSize: 12.5,
            lineHeight: 1.5,
            maxWidth: 260,
          }}
        >
          I don&apos;t understand why we set the determinant to zero.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div
          style={{
            width: 22,
            height: 22,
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
        <div
          style={{
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.09)',
            borderRadius: '3px 12px 12px 12px',
            padding: '8px 12px',
            fontSize: 12.5,
            lineHeight: 1.5,
            color: '#111',
            maxWidth: 280,
          }}
        >
          Good question — what does that determinant tell us about the matrix?
        </div>
      </div>
    </div>
  );
}

const CONSOLE_TABS = [
  { label: 'Assignments', icon: BookOpen, active: true },
  { label: 'Students', icon: Users, active: false },
  { label: 'Dashboard', icon: LineChart, active: false },
];

function ConsoleNavExample() {
  return (
    <div style={{ background: '#fff', borderRadius: 10, border: '1px solid rgba(0,0,0,0.08)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px 0' }}>
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 7,
            background: 'var(--acc)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <GraduationCap size={12} color="#fff" />
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: '#111' }}>Calculus I — Section 3</div>
      </div>
      <div style={{ display: 'flex', gap: 2, padding: '10px 14px 0' }}>
        {CONSOLE_TABS.map(({ label, icon: Icon, active }) => (
          <div
            key={label}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 11px',
              fontSize: 11.5,
              fontWeight: active ? 600 : 400,
              color: active ? 'var(--acc)' : '#999',
              borderBottom: active ? '2px solid var(--acc)' : '2px solid transparent',
            }}
          >
            <Icon size={11} />
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

const MATERIAL_ROWS: { name: string; access: 'Students' | 'Bot only' | 'Hidden' }[] = [
  { name: 'Week 2 — Lecture notes.pdf', access: 'Students' },
  { name: 'Problem Set 4.pdf', access: 'Students' },
  { name: 'Problem Set 4 — Answer key.pdf', access: 'Hidden' },
];

const ACCESS_COLOR: Record<string, string> = { Students: '#2b8a5f', 'Bot only': '#c0631a', Hidden: '#999' };

function MaterialListExample() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {MATERIAL_ROWS.map((m) => (
        <div
          key={m.name}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            background: '#fff',
            border: '1px solid rgba(0,0,0,0.08)',
            borderRadius: 8,
            padding: '8px 11px',
          }}
        >
          <FileText size={13} color="#999" strokeWidth={1.75} />
          <span style={{ flex: 1, fontSize: 12, color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {m.name}
          </span>
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: ACCESS_COLOR[m.access],
              background: ACCESS_COLOR[m.access] + '15',
              borderRadius: 5,
              padding: '2px 7px',
              flexShrink: 0,
            }}
          >
            {m.access}
          </span>
        </div>
      ))}
    </div>
  );
}

function StudentTab() {
  return (
    <>
      <Section title="Your course dashboard">
        Every class you&apos;re enrolled in shows up as a card on your home screen. Open one to
        drop straight into that class&apos;s tutor — each course has its own separate chat
        history and its own set of materials, so nothing bleeds between classes.
      </Section>
      <Example caption="Your course dashboard — one card per class">
        <div style={{ display: 'flex', gap: 12 }}>
          <CourseCardExample title="Calculus I" subtitle="Math · Ms. Rivera" color="#5b4ef5" />
          <CourseCardExample title="AP Physics" subtitle="Science · Mr. Okafor" color="#2b8a5f" />
        </div>
      </Example>
      <Section title="The chat itself">
        The tutor is grounded in your teacher&apos;s own materials for that class — the same
        slides, notes, and problem sets they actually used — not a generic answer pulled from
        wherever. When you open a fresh conversation, you&apos;ll see suggested starting points
        (like picking up an assignment or reviewing a recent topic), or you can just start
        typing.
      </Section>
      <Example caption="A real exchange — grounded and guiding, not a generic answer">
        <ChatBubbleExample />
      </Example>
      <Section title="Socratic, not just answers">
        Rather than handing you a finished solution, the tutor is built to guide you toward it —
        asking questions, offering hints, and following the same sequencing your teacher actually
        used in class. See the &quot;How it works&quot; tab for why.
      </Section>
      <Section title="Your chat history, files, and models">
        The left sidebar keeps every past conversation for a class, you can attach your own files
        or specific course materials to a question, and you can switch between a couple of
        different underlying models (or a &quot;notes only&quot; mode that skips the AI
        entirely). All of this is explained step by step from inside the chat itself — look for
        &quot;How to use Veridan&quot; at the bottom of the left sidebar.
      </Section>
    </>
  );
}

function TeacherTab() {
  return (
    <>
      <Section title="Course console">
        Each class you teach has its own console with three views: Assignments, Students, and
        Dashboard — everything scoped to that one class.
      </Section>
      <Example caption="The teacher console — Assignments, Students, and Dashboard">
        <ConsoleNavExample />
      </Example>
      <Section title="Materials power the tutor">
        The materials you upload — slides, notes, problem sets — are what the student-facing
        tutor actually draws from. You review and approve material before it&apos;s used, so
        you stay in control of exactly what the tutor is grounded in and how it&apos;s
        sequenced.
      </Section>
      <Example caption="Each item's access level controls what the tutor — and students — can see">
        <MaterialListExample />
      </Example>
      <Section title="Assignments & roster">
        Create and manage assignments, and manage who&apos;s enrolled via your class roster and
        join code.
      </Section>
      <Section title="Dashboard">
        See where your students are actually getting stuck — aggregated from real tutoring
        conversations, down to which topics and which specific assignment problems — instead
        of only finding out at grading time.
      </Section>
      <Section title="Try it as a student">
        You can open the same chat interface your students use, from inside your own course
        console, to see exactly what they see.
      </Section>
    </>
  );
}

function BackendTab() {
  return (
    <>
      <Section title="Retrieval-grounded answers (RAG)">
        Instead of relying on a model&apos;s generic training, Veridan retrieves the specific
        passages from your teacher&apos;s own approved materials relevant to your question, and
        gives those to the model as the context for its answer. That&apos;s what keeps
        explanations aligned to how your class was actually taught rather than a generic
        internet answer.
      </Section>
      <Section title="Consistent answers across students">
        When different students ask about the same underlying concept, Veridan caches the
        retrieved context so everyone is grounded in the same source material and gets
        answers consistent with each other — and with the teacher&apos;s framing — rather than
        the model improvising a different explanation each time.
      </Section>
      <Section title="The Socratic method">
        The model is deliberately instructed to teach the way a good tutor would: asking
        guiding questions, offering hints, and following the same steps and sequencing the
        teacher used — rather than just outputting a final answer. The goal is understanding,
        not a shortcut to the solution.
      </Section>
    </>
  );
}

function SafetyTab() {
  return (
    <>
      <Section title="Identity kept physically separate">
        Student identity is stored in a completely separate database from academic data,
        specifically to keep who a student is decoupled from their coursework and chat
        activity — a pseudonymization approach designed with FERPA in mind.
      </Section>
      <Section title="Names are stripped before anything leaves">
        Before a message is sent to any AI model, Veridan scans the text and replaces
        instances of the student&apos;s own name with a placeholder — the model never sees
        your real name. It&apos;s substituted back in only in what&apos;s shown to you
        afterward.
      </Section>
      <Section title="Providers chosen for data protection">
        The AI providers behind Veridan were specifically chosen because they don&apos;t train
        their models on submitted data, and only retain it for a limited window (about 30
        days) — an added layer of protection on top of everything above, not a substitute for
        it.
      </Section>
    </>
  );
}

export default function AboutPage() {
  const [tab, setTab] = useState<TabId>('student');

  return (
    <div style={{ minHeight: '100vh', background: 'var(--app-bg)', display: 'flex', flexDirection: 'column' }}>
      {/* Top bar */}
      <header
        style={{
          height: 58,
          display: 'flex',
          alignItems: 'center',
          padding: '0 28px',
          background: '#fff',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          gap: 20,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: 'var(--acc)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <GraduationCap size={18} color="#fff" strokeWidth={2} />
          </div>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#111' }}>Veridan</span>
        </div>

        <div style={{ flex: 1 }} />

        <Link
          href="/login"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13.5,
            color: '#888',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          Back to sign in
        </Link>
      </header>

      {/* Content */}
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center', padding: '48px 20px' }}>
        <div style={{ width: '100%', maxWidth: 720 }}>
          <h1 style={{ fontSize: 30, fontWeight: 700, color: '#111', marginBottom: 8 }}>
            What is Veridan?
          </h1>
          <p style={{ fontSize: 15, color: '#888', marginBottom: 28, lineHeight: 1.6 }}>
            An AI tutoring platform grounded in a specific teacher&apos;s own course material —
            not a generic tutor bolted onto a class, but one that follows the same steps,
            sequencing, and framing the teacher actually used.
          </p>

          {/* Tabs */}
          <div
            style={{
              display: 'flex',
              gap: 4,
              borderBottom: '1px solid rgba(0,0,0,0.1)',
              marginBottom: 26,
              overflowX: 'auto',
            }}
          >
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '10px 14px',
                  border: 'none',
                  background: 'transparent',
                  color: tab === id ? 'var(--acc)' : '#999',
                  fontSize: 13.5,
                  fontWeight: tab === id ? 600 : 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  borderBottom: tab === id ? '2px solid var(--acc)' : '2px solid transparent',
                  marginBottom: -1,
                }}
              >
                <Icon size={15} strokeWidth={1.9} />
                {label}
              </button>
            ))}
          </div>

          {/* Card */}
          <div
            style={{
              background: '#fff',
              border: '1px solid rgba(0,0,0,0.09)',
              borderRadius: 16,
              padding: '28px 30px',
              boxShadow: '0 4px 24px rgba(0,0,0,0.05)',
            }}
          >
            {tab === 'student' && <StudentTab />}
            {tab === 'teacher' && <TeacherTab />}
            {tab === 'backend' && <BackendTab />}
            {tab === 'safety' && <SafetyTab />}
          </div>
        </div>
      </div>
    </div>
  );
}
