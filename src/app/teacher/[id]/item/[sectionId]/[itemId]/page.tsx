'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ExternalLink, FileText, Sparkles } from 'lucide-react';
import { useCourse } from '@/lib/courses';
import { useMaterials, updateMaterial } from '@/lib/materials';
import type { Access } from '@/lib/materials';
import TypeDropdown from '@/components/teacher/TypeDropdown';
import DatePill from '@/components/teacher/DatePill';
import AccessDropdown from '@/components/teacher/AccessDropdown';
import ReviewStepper from '@/components/teacher/ReviewStepper';
import TeacherBottomBar from '@/components/teacher/TeacherBottomBar';

export default function ItemEditPage() {
  const params = useParams();
  const router = useRouter();
  const courseId = params.id as string;
  const sectionId = params.sectionId as string;
  const itemId = params.itemId as string;

  const { course } = useCourse(courseId);
  const { sections, loading: materialsLoading, refresh } = useMaterials(courseId);
  const section = sections.find((s) => s.id === sectionId);
  const originalItem = section?.items.find((it) => it.id === itemId);

  const [name, setName] = useState('');
  const [type, setType] = useState('Homework');
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [opensDate, setOpensDate] = useState<string | null>(null);
  const [closesDate, setClosesDate] = useState<string | null>(null);
  const [access, setAccess] = useState<Access>('Hidden');
  const [customTypes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!originalItem) return;
    setName(originalItem.name);
    setType(originalItem.type);
    setDueDate(originalItem.dueDate);
    setOpensDate(originalItem.opensDate);
    setClosesDate(originalItem.closesDate);
    setAccess(originalItem.access);
  }, [originalItem]);

  if (course === undefined || materialsLoading) return null;

  if (!course || course.role !== 'teacher' || !section || !originalItem) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: '#bbb' }}>
        Item not found.
      </div>
    );
  }

  async function handleSave() {
    setSaving(true);
    await updateMaterial(itemId, { name, type, access, dueDate, opensDate, closesDate });
    await refresh();
    setSaving(false);
    router.back();
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        background: 'var(--app-bg)',
        overflow: 'hidden',
      }}
    >
      {/* Top bar */}
      <div
        style={{
          height: 54,
          display: 'flex',
          alignItems: 'center',
          padding: '0 24px',
          background: '#fff',
          borderBottom: '1px solid rgba(0,0,0,0.08)',
          flexShrink: 0,
          gap: 10,
        }}
      >
        <button
          onClick={() => router.back()}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13.5,
            color: '#555',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            fontWeight: 500,
          }}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          Edit assignment
        </button>

        <span style={{ color: '#ddd' }}>·</span>
        <span style={{ fontSize: 13.5, color: '#bbb', flex: 1 }}>{course.title}</span>

        {originalItem.reviewedAt === null && (
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: 5,
              background: '#fffbeb',
              color: '#b45309',
              flexShrink: 0,
            }}
          >
            <Sparkles size={10} strokeWidth={2} />
            AI estimate — review before saving
          </span>
        )}

        {originalItem.flaggedLineCount > 0 && (
          <a
            href="#review"
            title="Some lines had low OCR confidence — jump down to review them"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              fontWeight: 600,
              padding: '3px 8px',
              borderRadius: 5,
              background: '#fef2f2',
              color: '#b91c1c',
              flexShrink: 0,
              textDecoration: 'none',
              cursor: 'pointer',
            }}
          >
            <AlertTriangle size={10} strokeWidth={2} />
            {originalItem.flaggedLineCount} line{originalItem.flaggedLineCount === 1 ? '' : 's'} to check
          </a>
        )}

        <button
          onClick={handleSave}
          disabled={saving}
          style={{
            padding: '8px 20px',
            background: saving ? 'rgba(91,78,245,0.6)' : 'var(--acc)',
            color: '#fff',
            border: 'none',
            borderRadius: 9,
            fontSize: 13.5,
            fontWeight: 600,
            cursor: saving ? 'default' : 'pointer',
          }}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {/* Scrollable content */}
      <div style={{ flex: 1, overflow: 'auto', padding: '28px 0' }}>
        <div style={{ maxWidth: 720, margin: '0 auto', padding: '0 32px', display: 'flex', flexDirection: 'column', gap: 28 }}>

          {/* DETAILS */}
          <section>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: '#bbb',
                marginBottom: 10,
              }}
            >
              Details
            </div>
            <div
              style={{
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.09)',
                borderRadius: 14,
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 20,
              }}
            >
              {/* Name */}
              <div>
                <label
                  style={{ fontSize: 13, color: '#888', fontWeight: 500, display: 'block', marginBottom: 8 }}
                >
                  Assignment name
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{
                    width: '100%',
                    fontSize: 16,
                    fontWeight: 600,
                    color: '#111',
                    border: '1px solid rgba(0,0,0,0.12)',
                    borderRadius: 10,
                    padding: '12px 14px',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--acc)'; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.12)'; }}
                />
              </div>

              {/* File */}
              <div>
                <label style={{ fontSize: 13, color: '#888', fontWeight: 500, display: 'block', marginBottom: 8 }}>
                  File
                </label>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 14px',
                    border: '1px solid rgba(0,0,0,0.1)',
                    borderRadius: 10,
                  }}
                >
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      background: 'rgba(91,78,245,0.08)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FileText size={17} color="var(--acc)" strokeWidth={1.75} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: '#111', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {originalItem.name}
                    </div>
                    <div style={{ fontSize: 12, color: '#bbb', marginTop: 1 }}>
                      {originalItem.status === 'indexed'
                        ? 'Indexed for the tutor'
                        : originalItem.status === 'processing'
                        ? 'Processing…'
                        : originalItem.status === 'failed'
                        ? 'Processing failed'
                        : 'Awaiting review'}
                    </div>
                  </div>
                  <a
                    href={`/api/materials/${itemId}/file`}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '7px 14px',
                      border: '1px solid rgba(91,78,245,0.3)',
                      borderRadius: 8,
                      background: '#fff',
                      fontSize: 13,
                      color: 'var(--acc)',
                      cursor: 'pointer',
                      fontWeight: 500,
                      flexShrink: 0,
                      textDecoration: 'none',
                    }}
                  >
                    <ExternalLink size={14} strokeWidth={1.75} />
                    View file
                  </a>
                </div>
              </div>

              {/* Type & access */}
              <div>
                <label style={{ fontSize: 13, color: '#888', fontWeight: 500, display: 'block', marginBottom: 10 }}>
                  Type &amp; access
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <TypeDropdown
                    value={type}
                    onChange={setType}
                    customTypes={customTypes}
                    onAddType={() => {}}
                  />
                  <AccessDropdown value={access} onChange={setAccess} />
                </div>
              </div>

              {/* Schedule */}
              <div>
                <label style={{ fontSize: 13, color: '#888', fontWeight: 500, display: 'block', marginBottom: 10 }}>
                  Schedule
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <DatePill
                    label="Due"
                    value={dueDate}
                    onChange={setDueDate}
                    nullLabel="No due date"
                    nullActionLabel="Clear due date"
                  />
                  <DatePill
                    label="Opens"
                    value={opensDate}
                    onChange={setOpensDate}
                    nullLabel="Always open"
                    nullActionLabel="Set always open"
                  />
                  <DatePill
                    label="Closes"
                    value={closesDate}
                    onChange={setClosesDate}
                    nullLabel="Never closes"
                    nullActionLabel="Set never closes"
                  />
                </div>
                <p style={{ fontSize: 12, color: '#bbb', marginTop: 8, marginBottom: 0 }}>
                  Opens/closes control when students can access this item — most assignments can leave these unset.
                </p>
              </div>
            </div>
          </section>

          {/* LINES TO CHECK — bottom of the page deliberately: this is
              the last thing a teacher deals with, and the header badge
              (and the compact assignment-row badge) link straight down
              to it via #review. One flagged line at a time; see
              ReviewStepper for why. */}
          {originalItem.flaggedLines.length > 0 && (
            <ReviewStepper itemId={itemId} flaggedLines={originalItem.flaggedLines} onResolved={refresh} />
          )}

        </div>
      </div>

      <TeacherBottomBar />
    </div>
  );
}
