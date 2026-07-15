'use client';

import { useState } from 'react';
import { FileText, Upload, ChevronDown, Check } from 'lucide-react';

type Access = 'Students' | 'Bot only' | 'Hidden';
type ItemType = 'Lecture notes' | 'Reading' | 'Problem set' | 'Homework' | 'Worksheet' | 'Answer key' | 'Rubric';

interface FileItem {
  id: string;
  name: string;
  type: ItemType;
  access: Access;
  excludedFromRetrieval?: boolean;
}

const ACCESS_OPTIONS: Access[] = ['Students', 'Bot only', 'Hidden'];

const ACCESS_COLORS: Record<Access, string> = {
  Students: 'var(--acc)',
  'Bot only': '#e08800',
  Hidden: 'var(--text3)',
};

const ITEM_TYPES: ItemType[] = [
  'Lecture notes', 'Reading', 'Problem set', 'Homework', 'Worksheet', 'Answer key', 'Rubric',
];

const prereqs = [
  { id: 'p1', label: '1. Introduction to limits', checked: true },
  { id: 'p2', label: '2. Derivatives — definition', checked: true },
  { id: 'p3', label: '3. Derivative rules', checked: false },
  { id: 'p4', label: '4. Chain rule', checked: false },
];

const initialFiles: FileItem[] = [
  { id: 'f1', name: 'Lecture Notes — Week 3.pdf', type: 'Lecture notes', access: 'Students' },
  { id: 'f2', name: 'Problem Set 1.pdf', type: 'Problem set', access: 'Students' },
  { id: 'f3', name: 'Rubric.pdf', type: 'Rubric', access: 'Bot only' },
  { id: 'f4', name: 'Answer Key.pdf', type: 'Answer key', access: 'Hidden', excludedFromRetrieval: true },
];

function AccessDropdown({
  value,
  onChange,
}: {
  value: Access;
  onChange: (v: Access) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen((o) => !o)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '4px 10px',
          borderRadius: 7,
          border: '1px solid var(--border2)',
          background: 'var(--surface)',
          color: ACCESS_COLORS[value],
          fontSize: 12.5,
          fontWeight: 500,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 4,
            background: 'var(--surface)',
            border: '1px solid var(--border2)',
            borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            overflow: 'hidden',
            zIndex: 100,
            minWidth: 130,
          }}
        >
          {ACCESS_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              style={{
                width: '100%',
                padding: '8px 12px',
                textAlign: 'left',
                background: opt === value ? 'var(--acc-muted)' : 'transparent',
                color: ACCESS_COLORS[opt],
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              {opt}
              {opt === value && <Check size={12} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function EditAssignment() {
  const [assignType, setAssignType] = useState<ItemType>('Problem set');
  const [typeOpen, setTypeOpen] = useState(false);
  const [prereqChecks, setPrereqChecks] = useState(
    Object.fromEntries(prereqs.map((p) => [p.id, p.checked]))
  );
  const [files, setFiles] = useState<FileItem[]>(initialFiles);
  const [topics, setTopics] = useState('calculus · derivatives · chain rule');

  function updateAccess(id: string, access: Access) {
    setFiles((fs) =>
      fs.map((f) =>
        f.id === id
          ? { ...f, access, excludedFromRetrieval: access === 'Hidden' && f.type === 'Answer key' }
          : f
      )
    );
  }

  return (
    <div
      style={{
        flex: 1,
        overflow: 'auto',
        background: 'var(--app-bg)',
        padding: '28px 32px',
      }}
    >
      <div style={{ maxWidth: 680, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>
          Edit Assignment
        </h2>

        {/* Details */}
        <section
          style={{
            background: 'var(--surface)',
            borderRadius: 14,
            border: '1px solid var(--border)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 18px',
              borderBottom: '1px solid var(--border)',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              color: 'var(--text3)',
            }}
          >
            Details
          </div>
          <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Type */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ fontSize: 13, color: 'var(--text2)', width: 80, flexShrink: 0 }}>Type</label>
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setTypeOpen((o) => !o)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    border: '1px solid var(--border2)',
                    borderRadius: 8,
                    background: 'var(--surface)',
                    color: 'var(--text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                  }}
                >
                  {assignType}
                  <ChevronDown size={13} color="var(--text3)" />
                </button>
                {typeOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: 4,
                      background: 'var(--surface)',
                      border: '1px solid var(--border2)',
                      borderRadius: 10,
                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                      overflow: 'hidden',
                      zIndex: 100,
                      minWidth: 160,
                    }}
                  >
                    {ITEM_TYPES.map((t) => (
                      <button
                        key={t}
                        onClick={() => {
                          setAssignType(t);
                          setTypeOpen(false);
                        }}
                        style={{
                          width: '100%',
                          padding: '8px 14px',
                          textAlign: 'left',
                          background: t === assignType ? 'var(--acc-muted)' : 'transparent',
                          color: t === assignType ? 'var(--acc)' : 'var(--text)',
                          fontSize: 13.5,
                          cursor: 'pointer',
                          border: 'none',
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Dates */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ fontSize: 13, color: 'var(--text2)', width: 80, flexShrink: 0 }}>Opens</label>
              <input
                type="date"
                defaultValue="2025-09-05"
                style={{
                  padding: '6px 10px',
                  border: '1px solid var(--border2)',
                  borderRadius: 8,
                  fontSize: 13.5,
                  color: 'var(--text)',
                  background: 'var(--surface)',
                  outline: 'none',
                }}
              />
              <label style={{ fontSize: 13, color: 'var(--text2)', marginLeft: 8 }}>Due</label>
              <input
                type="date"
                defaultValue="2025-09-12"
                style={{
                  padding: '6px 10px',
                  border: '1px solid var(--border2)',
                  borderRadius: 8,
                  fontSize: 13.5,
                  color: 'var(--text)',
                  background: 'var(--surface)',
                  outline: 'none',
                }}
              />
            </div>

            {/* Topics */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <label style={{ fontSize: 13, color: 'var(--text2)', width: 80, flexShrink: 0 }}>Topics</label>
              <input
                value={topics}
                onChange={(e) => setTopics(e.target.value)}
                placeholder="e.g. derivatives · chain rule"
                style={{
                  flex: 1,
                  padding: '6px 12px',
                  border: '1px solid var(--border2)',
                  borderRadius: 8,
                  fontSize: 13.5,
                  color: 'var(--text)',
                  background: 'var(--surface)',
                  outline: 'none',
                }}
              />
            </div>
          </div>
        </section>

        {/* Prerequisites */}
        <section
          style={{
            background: 'var(--surface)',
            borderRadius: 14,
            border: '1px solid var(--border)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 18px',
              borderBottom: '1px solid var(--border)',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              color: 'var(--text3)',
            }}
          >
            Prerequisites
          </div>
          <div style={{ padding: '10px 18px 14px', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <p style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 8 }}>
              Students must complete these lessons before this assignment unlocks.
            </p>
            {prereqs.map((p) => (
              <label
                key={p.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '6px 0',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={prereqChecks[p.id]}
                  onChange={(e) =>
                    setPrereqChecks((c) => ({ ...c, [p.id]: e.target.checked }))
                  }
                  style={{ accentColor: 'var(--acc)', width: 15, height: 15, cursor: 'pointer' }}
                />
                <span style={{ fontSize: 13.5, color: 'var(--text)' }}>{p.label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Files & Access */}
        <section
          style={{
            background: 'var(--surface)',
            borderRadius: 14,
            border: '1px solid var(--border)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 18px',
              borderBottom: '1px solid var(--border)',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.07em',
              textTransform: 'uppercase',
              color: 'var(--text3)',
            }}
          >
            Files &amp; Access
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {files.map((file, i) => (
              <div
                key={file.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '12px 18px',
                  borderBottom: i < files.length - 1 ? '1px solid var(--border)' : 'none',
                }}
              >
                <FileText size={16} color="var(--text3)" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      color: 'var(--text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {file.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text3)', display: 'flex', gap: 8, alignItems: 'center' }}>
                    {file.type}
                    {file.excludedFromRetrieval && (
                      <span
                        style={{
                          fontSize: 11,
                          background: '#ffeaea',
                          color: '#cc3333',
                          padding: '1px 6px',
                          borderRadius: 4,
                          fontWeight: 500,
                        }}
                      >
                        excluded from AI
                      </span>
                    )}
                  </div>
                </div>
                <AccessDropdown value={file.access} onChange={(v) => updateAccess(file.id, v)} />
              </div>
            ))}
          </div>
          <div style={{ padding: '12px 18px', borderTop: '1px solid var(--border)' }}>
            <button
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px dashed var(--border2)',
                background: 'transparent',
                color: 'var(--text2)',
                fontSize: 13.5,
                cursor: 'pointer',
              }}
            >
              <Upload size={14} />
              Upload file
            </button>
          </div>
        </section>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button
            style={{
              padding: '8px 18px',
              borderRadius: 9,
              border: '1px solid var(--border2)',
              background: 'transparent',
              color: 'var(--text2)',
              fontSize: 13.5,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            style={{
              padding: '8px 18px',
              borderRadius: 9,
              border: 'none',
              background: 'var(--acc)',
              color: 'white',
              fontSize: 13.5,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}
