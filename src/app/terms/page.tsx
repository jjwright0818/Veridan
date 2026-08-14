'use client';

import Link from 'next/link';
import { GraduationCap, ArrowLeft, AlertTriangle } from 'lucide-react';

const LAST_UPDATED = 'August 13, 2026';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 26 }}>
      <h2 style={{ fontSize: 15.5, fontWeight: 700, color: '#111', marginBottom: 8 }}>{title}</h2>
      <div style={{ fontSize: 14.5, color: '#555', lineHeight: 1.7 }}>{children}</div>
    </div>
  );
}

export default function TermsPage() {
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
            Terms of Service
          </h1>
          <p style={{ fontSize: 13, color: '#aaa', marginBottom: 20 }}>
            Last updated: {LAST_UPDATED}
          </p>

          {/* Draft / not-yet-legally-reviewed notice — visible to every reader, not just noted internally. */}
          <div
            style={{
              display: 'flex',
              gap: 12,
              alignItems: 'flex-start',
              background: '#fff7ed',
              border: '1px solid #fdba74',
              borderRadius: 12,
              padding: '16px 18px',
              marginBottom: 28,
            }}
          >
            <AlertTriangle size={18} color="#c2620a" strokeWidth={2} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ fontSize: 13.5, color: '#7c3f0a', lineHeight: 1.6 }}>
              <strong>Draft — not yet reviewed by counsel.</strong> This is a starter Terms of
              Service written for Veridan and has not undergone formal legal review. It is
              presented in good faith to describe how the service actually works today, but it
              should not be treated as a final or legally vetted agreement until reviewed by
              qualified counsel.
            </div>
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
            <Section title="1. What Veridan is">
              Veridan is an AI tutoring platform used inside real classrooms. A teacher uploads
              and approves their own course materials — slides, notes, problem sets — for a
              specific class, and students in that class chat with a tutor whose answers are
              grounded in that material rather than generic internet content. The tutor is
              designed to teach using guiding questions and hints in the sequence the teacher
              actually used, rather than simply handing over finished answers. Access to Veridan
              is provisioned through a school or institution (via an access code), not open
              public signup.
            </Section>

            <Section title="2. Acceptable use">
              Veridan is a tool for learning, not a tool for getting graded work done without
              doing the work. You agree to use it consistently with your school&apos;s academic
              integrity policies — for example, not submitting Veridan&apos;s responses as your
              own unaided work where your school prohibits that, and not attempting to manipulate
              the tutor (through prompt tricks or otherwise) into producing a direct answer key it
              is deliberately designed to withhold. Beyond that, you agree not to: share your
              account, password, or your school&apos;s access/join codes with anyone not
              authorized to have them; upload or submit material you don&apos;t have the right to
              share; attempt to access another student&apos;s conversations, materials, or
              identity; interfere with or attempt to circumvent the safeguards described in
              Section 6; or use the service to harass, abuse, or harm another person. Your school
              may have its own, additional acceptable-use rules for Veridan, and those apply on
              top of this section.
            </Section>

            <Section title="3. Accounts">
              You&apos;re responsible for keeping your login credentials confidential and for
              activity that happens under your account. Provide accurate information when you
              sign up, and use one account per person. Because Veridan accounts are provisioned
              through your school or institution&apos;s own arrangement with Veridan rather than
              by an individual signing up independently on the open internet, if you&apos;re a
              minor, your use is understood to be authorized and supervised through that
              institutional relationship — including any parental or guardian consent your school
              is responsible for obtaining under applicable law — rather than through a
              standalone consent process run by Veridan itself. If you believe your account has
              been accessed without authorization, contact us immediately (Section 9).
            </Section>

            <Section title="4. Course materials and content ownership">
              Materials a teacher uploads (slides, notes, problem sets, and similar course
              content) remain the property of that teacher and/or their school — Veridan does not
              claim ownership of them. Uploading material to Veridan grants us only the limited
              right to store, index, and process it so the tutor can be grounded in it for that
              class. Messages you send to the tutor remain yours, but you grant Veridan the
              rights needed to store, process, log, and — in aggregated or de-identified form —
              analyze them in order to operate the service, including the teacher-facing
              dashboards that surface where a class is generally getting stuck. AI-generated
              responses you receive are provided for your own personal, educational use in
              connection with your coursework; Veridan does not restrict your use of an
              individual response, but the underlying tutor, prompts, retrieval system, and
              product itself remain Veridan&apos;s.
            </Section>

            <Section title="5. AI-generated content — please read this section">
              Tutor responses are generated by third-party large language models, grounded, where
              possible, in retrieved passages from your teacher&apos;s approved materials. That
              grounding reduces but does not eliminate the chance of an answer being incomplete,
              outdated, or simply wrong — AI-generated content can be mistaken even when it sounds
              confident. Veridan is a supplement to instruction, not a substitute for your teacher
              or for professional educational judgment, and it does not verify or guarantee the
              factual accuracy of anything it generates. If a tutor response conflicts with what
              your teacher has taught, or you&apos;re relying on it for something that matters
              (a grade, a deadline, a safety-relevant fact), check with your teacher rather than
              treating the tutor as the final word.
            </Section>

            <Section title="6. Data handling and privacy">
              Veridan takes specific technical steps to protect student data — including keeping
              identity data separate from academic/chat data, and stripping a student&apos;s name
              before any message is sent to an AI provider. Rather than duplicate that
              explanation here (and risk it drifting out of sync), the authoritative description
              of how Veridan handles your data lives on the{' '}
              <Link href="/about" style={{ color: 'var(--acc)', fontWeight: 600 }}>
                About page&apos;s &quot;Safety &amp; privacy&quot; tab
              </Link>
              . That page is part of how we describe our data practices to you and is
              incorporated into these Terms by reference.
            </Section>

            <Section title="7. Service availability and limitation of liability">
              Veridan is provided &quot;as is&quot; and &quot;as available,&quot; without
              warranties of any kind, express or implied, including as to accuracy, reliability,
              or fitness for a particular purpose. We don&apos;t guarantee the service will be
              uninterrupted, error-free, or available at all times. To the fullest extent
              permitted by law, Veridan and its team are not liable for indirect, incidental, or
              consequential damages arising from your use of the service, or for educational
              outcomes (grades, test results, or similar) associated with using or not using it.
              Nothing in this section limits liability where the law does not allow it to be
              limited.
            </Section>

            <Section title="8. Termination">
              Your access to Veridan is generally tied to your enrollment or employment at a
              participating school and to your school&apos;s own agreement with Veridan — access
              may end when either of those ends. We may also suspend or terminate an individual
              account for violating Section 2 or otherwise misusing the service. You can request
              that your account be closed at any time by contacting us (Section 9); what happens
              to your data on closure is described on the Safety &amp; privacy page referenced in
              Section 6.
            </Section>

            <Section title="9. Changes to these terms">
              We may update these Terms as Veridan changes — for example, as new features are
              added or as we get formal legal review of this document. We&apos;ll update the
              &quot;Last updated&quot; date above when we do, and for material changes we may
              require you to accept the updated Terms again before continuing to use the service.
              Continuing to use Veridan after a change that doesn&apos;t require re-acceptance
              means you accept the updated Terms.
            </Section>

            <Section title="10. Contact">
              Questions about these Terms can be sent to{' '}
              <a href="mailto:support@veridan.org" style={{ color: 'var(--acc)', fontWeight: 600 }}>
                support@veridan.org
              </a>
              .
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}
