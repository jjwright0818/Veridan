'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckSquare,
  Check,
  ClipboardList,
  FileText,
  FolderOpen,
  GripVertical,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { TeacherItem, TeacherSection } from '@/lib/materials';
import {
  updateSection,
  deleteSection,
  createSection,
  updateMaterial,
  deleteMaterial,
  approveMaterial,
  approveAllMaterials,
} from '@/lib/materials';
import { useClickOutside } from '@/lib/useClickOutside';
import TypeDropdown from './TypeDropdown';
import DatePill from './DatePill';
import AccessDropdown from './AccessDropdown';
import PrereqEditor from './PrereqEditor';

// ─── Item type icon ───────────────────────────────────────────────────────────
function ItemIcon({ type }: { type: string }) {
  const t = type.toLowerCase();
  const Icon =
    t.includes('lecture') || t.includes('reading')
      ? FileText
      : t.includes('problem') || t.includes('homework') || t.includes('worksheet')
      ? ClipboardList
      : CheckSquare;
  return (
    <div
      style={{
        width: 38,
        height: 38,
        borderRadius: 10,
        background: 'rgba(91,78,245,0.1)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <Icon size={17} color="var(--acc)" strokeWidth={1.75} />
    </div>
  );
}

// ─── Item row ─────────────────────────────────────────────────────────────────
function ItemRow({
  item,
  onUpdate,
  onApprove,
  customTypes,
  onAddType,
  editHref,
  confirmingDelete,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: {
  item: TeacherItem;
  onUpdate: (patch: Partial<TeacherItem>) => void;
  onApprove: () => void;
  customTypes: string[];
  onAddType: (t: string) => void;
  editHref: string;
  confirmingDelete: boolean;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  const confirmRef = useRef<HTMLDivElement>(null);
  useClickOutside(confirmRef, onCancelDelete, confirmingDelete);
  const unreviewed = item.reviewedAt === null;

  return (
    <div
      style={{
        borderTop: '1px solid rgba(0,0,0,0.06)',
        padding: '12px 16px',
        display: 'flex',
        gap: 11,
        alignItems: 'flex-start',
        background: unreviewed ? 'rgba(180,131,9,0.04)' : undefined,
      }}
    >
      <ItemIcon type={item.type} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
            <span
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: '#111',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {item.name}
            </span>
            {unreviewed && (
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: '#fffbeb',
                  color: '#b45309',
                  flexShrink: 0,
                }}
              >
                <Sparkles size={10} strokeWidth={2} />
                AI estimate
              </span>
            )}
            {item.flaggedLineCount > 0 && (
              <Link
                href={`${editHref}#review`}
                title="Some lines had low OCR confidence — jump to review them"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: '#fef2f2',
                  color: '#b91c1c',
                  flexShrink: 0,
                  textDecoration: 'none',
                }}
              >
                <AlertTriangle size={10} strokeWidth={2} />
                {item.flaggedLineCount} line{item.flaggedLineCount === 1 ? '' : 's'} to check
              </Link>
            )}
          </div>

          {confirmingDelete ? (
            <div ref={confirmRef} style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 12 }}>
              <span style={{ fontSize: 12, color: '#333' }}>Delete this item?</span>
              <button
                onClick={onCancelDelete}
                style={{ padding: '4px 10px', border: '1px solid rgba(0,0,0,0.14)', borderRadius: 6, fontSize: 12, background: '#fff', cursor: 'pointer', color: '#555' }}
              >
                Cancel
              </button>
              <button
                onClick={onConfirmDelete}
                style={{ padding: '4px 10px', border: 'none', borderRadius: 6, fontSize: 12, background: '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 500 }}
              >
                Delete
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, marginLeft: 12 }}>
              {unreviewed && (
                <button
                  onClick={onApprove}
                  title="Approve — confirms the AI's estimates as-is"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '3px 9px',
                    border: '1px solid rgba(22,163,74,0.3)',
                    borderRadius: 6,
                    background: '#f0fdf4',
                    color: '#16a34a',
                    fontSize: 12,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  <Check size={12} strokeWidth={2.5} />
                  Approve
                </button>
              )}
              <Link
                href={editHref}
                style={{
                  fontSize: 12,
                  color: '#bbb',
                  textDecoration: 'none',
                  userSelect: 'none',
                }}
              >
                Edit ›
              </Link>
              <button
                onClick={onRequestDelete}
                title="Delete item"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ccc', padding: 2, lineHeight: 0 }}
              >
                <Trash2 size={13} strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <TypeDropdown
            value={item.type}
            onChange={(v) => onUpdate({ type: v })}
            customTypes={customTypes}
            onAddType={onAddType}
          />
          <DatePill
            label="Due"
            value={item.dueDate}
            onChange={(v) => onUpdate({ dueDate: v })}
            nullLabel="No due date"
            nullActionLabel="Clear due date"
          />
          <AccessDropdown
            value={item.access}
            onChange={(v) => onUpdate({ access: v })}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Section card ─────────────────────────────────────────────────────────────
function SectionCard({
  section,
  allSections,
  courseId,
  refresh,
  onAddItem,
  customTypes,
  onAddType,
}: {
  section: TeacherSection;
  allSections: TeacherSection[];
  courseId: string;
  refresh: () => Promise<void>;
  onAddItem: () => void;
  customTypes: string[];
  onAddType: (t: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(section.title);
  const confirmDeleteRef = useRef<HTMLDivElement>(null);
  useClickOutside(confirmDeleteRef, () => setConfirmDelete(false), confirmDelete);

  async function commitTitle() {
    const t = titleDraft.trim() || section.title;
    setTitleDraft(t);
    setEditingTitle(false);
    if (t !== section.title) {
      await updateSection(section.id, { title: t });
      await refresh();
    }
  }

  async function updateItem(itemId: string, patch: Partial<TeacherItem>) {
    const item = section.items.find((it) => it.id === itemId);
    if (!item) return;
    const merged = { ...item, ...patch };
    await updateMaterial(itemId, {
      name: merged.name,
      type: merged.type,
      access: merged.access,
      dueDate: merged.dueDate,
      opensDate: merged.opensDate,
      closesDate: merged.closesDate,
    });
    await refresh();
  }

  async function approveItem(itemId: string) {
    await approveMaterial(itemId);
    await refresh();
  }

  async function deleteItem(itemId: string) {
    setConfirmDeleteItemId(null);
    await deleteMaterial(itemId);
    await refresh();
  }

  async function handleDeleteSection() {
    await deleteSection(section.id);
    await refresh();
  }

  async function handleTaughtDateChange(v: string | null) {
    await updateSection(section.id, { taughtDate: v });
    await refresh();
  }

  async function handlePrerequisitesChange(p: string[]) {
    await updateSection(section.id, { prerequisites: p });
    await refresh();
  }

  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid rgba(0,0,0,0.09)',
        borderRadius: 14,
        boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
      }}
    >
      {/* Header */}
      {confirmDelete ? (
        <div
          ref={confirmDeleteRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '13px 16px',
            background: '#fff8f8',
            borderRadius: '14px 14px 0 0',
          }}
        >
          <Trash2 size={14} color="#dc2626" />
          <span style={{ fontSize: 13.5, color: '#333', flex: 1 }}>
            Delete <strong>&quot;{section.title}&quot;</strong>? This cannot be undone.
          </span>
          <button
            onClick={() => setConfirmDelete(false)}
            style={{ padding: '5px 12px', border: '1px solid rgba(0,0,0,0.14)', borderRadius: 6, fontSize: 12.5, background: '#fff', cursor: 'pointer', color: '#555' }}
          >
            Cancel
          </button>
          <button
            onClick={handleDeleteSection}
            style={{ padding: '5px 12px', border: 'none', borderRadius: 6, fontSize: 12.5, background: '#dc2626', color: '#fff', cursor: 'pointer', fontWeight: 500 }}
          >
            Delete
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 16px' }}>
          <GripVertical size={16} color="#ccc" strokeWidth={1.75} style={{ flexShrink: 0, cursor: 'grab' }} />

          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') { setTitleDraft(section.title); setEditingTitle(false); }
              }}
              style={{
                flex: 1,
                fontSize: 15,
                fontWeight: 600,
                color: '#111',
                border: 'none',
                borderBottom: '2px solid var(--acc)',
                outline: 'none',
                padding: '1px 2px',
                background: 'transparent',
              }}
            />
          ) : (
            <span
              onClick={() => { setTitleDraft(section.title); setEditingTitle(true); }}
              style={{ fontSize: 15, fontWeight: 600, color: '#111', flex: 1, cursor: 'text' }}
            >
              {section.title}
            </span>
          )}

          <span style={{ fontSize: 12, color: '#ccc', flexShrink: 0 }}>
            {section.items.length} item{section.items.length !== 1 ? 's' : ''}
          </span>

          <DatePill
            label="Taught"
            value={section.taughtDate}
            onChange={handleTaughtDateChange}
            nullLabel="Not yet taught"
            nullActionLabel="Clear taught date"
          />

          <button
            onClick={onAddItem}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 11px',
              border: '1px solid rgba(0,0,0,0.14)',
              borderRadius: 7,
              background: '#fff',
              fontSize: 12.5,
              color: '#555',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Plus size={12} strokeWidth={2.5} />
            Add item
          </button>

          <button
            onClick={() => setConfirmDelete(true)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ccc', padding: 4, lineHeight: 0, borderRadius: 5, flexShrink: 0 }}
            title="Delete section"
          >
            <Trash2 size={15} strokeWidth={1.75} />
          </button>
        </div>
      )}

      <PrereqEditor
        sectionId={section.id}
        prerequisites={section.prerequisites}
        allSections={allSections}
        onChange={handlePrerequisitesChange}
      />

      {section.items.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          onUpdate={(patch) => updateItem(item.id, patch)}
          onApprove={() => approveItem(item.id)}
          customTypes={customTypes}
          onAddType={onAddType}
          editHref={`/teacher/${courseId}/item/${section.id}/${item.id}`}
          confirmingDelete={confirmDeleteItemId === item.id}
          onRequestDelete={() => setConfirmDeleteItemId(item.id)}
          onCancelDelete={() => setConfirmDeleteItemId(null)}
          onConfirmDelete={() => deleteItem(item.id)}
        />
      ))}
    </div>
  );
}

// ─── Empty state ──────────────────────────────────────────────────────────────
function EmptyState({
  onUpload,
  onAddSection,
  uploading,
}: {
  onUpload: () => void;
  onAddSection: () => void;
  uploading: boolean;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        flex: 1,
        gap: 14,
        padding: '80px 32px',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          width: 64,
          height: 64,
          borderRadius: 18,
          background: 'rgba(91,78,245,0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <FolderOpen size={30} color="var(--acc)" strokeWidth={1.5} />
      </div>
      <div>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#111', marginBottom: 6 }}>
          Build your course
        </div>
        <div style={{ fontSize: 14, color: '#aaa', maxWidth: 300, lineHeight: 1.6, margin: '0 auto' }}>
          Upload your first file or add a section to get started.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button
          onClick={onUpload}
          disabled={uploading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            padding: '9px 18px',
            background: uploading ? 'rgba(91,78,245,0.6)' : 'var(--acc)',
            color: '#fff',
            border: 'none',
            borderRadius: 9,
            fontSize: 13.5,
            fontWeight: 500,
            cursor: uploading ? 'default' : 'pointer',
          }}
        >
          {uploading ? (
            <>
              <Loader2 size={14} strokeWidth={2} className="spin" />
              Processing…
            </>
          ) : (
            <>
              <Upload size={14} strokeWidth={2} />
              Upload course material
            </>
          )}
        </button>
        <button
          onClick={onAddSection}
          disabled={uploading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            padding: '9px 18px',
            background: 'none',
            color: '#999',
            border: 'none',
            fontSize: 13,
            cursor: uploading ? 'default' : 'pointer',
            opacity: uploading ? 0.5 : 1,
            textDecoration: 'underline',
            textUnderlineOffset: 3,
          }}
        >
          or create an empty section
        </button>
      </div>
    </div>
  );
}

// ─── Default export ───────────────────────────────────────────────────────────
export default function AssignmentsTab({
  sections,
  refresh,
  customTypes,
  onSetCustomTypes,
  onAddItem,
  onOpenGlobalUpload,
  uploading,
  courseId,
}: {
  sections: TeacherSection[];
  refresh: () => Promise<void>;
  customTypes: string[];
  onSetCustomTypes: (t: string[]) => void;
  onAddItem: (sectionId: string) => void;
  onOpenGlobalUpload: () => void;
  uploading: boolean;
  courseId: string;
}) {
  const [approvingAll, setApprovingAll] = useState(false);

  async function addSection() {
    await createSection(courseId, 'New section');
    await refresh();
  }

  function addCustomType(t: string) {
    if (!customTypes.includes(t)) onSetCustomTypes([...customTypes, t]);
  }

  async function handleApproveAll() {
    setApprovingAll(true);
    await approveAllMaterials(courseId);
    await refresh();
    setApprovingAll(false);
  }

  if (sections.length === 0) {
    return <EmptyState onUpload={onOpenGlobalUpload} onAddSection={addSection} uploading={uploading} />;
  }

  const unreviewedCount = sections.reduce(
    (n, s) => n + s.items.filter((i) => i.reviewedAt === null).length,
    0
  );

  return (
    <div style={{ padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {unreviewedCount > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            background: '#fffbeb',
            border: '1px solid rgba(180,83,9,0.2)',
            borderRadius: 12,
          }}
        >
          <Sparkles size={15} color="#b45309" strokeWidth={2} />
          <span style={{ fontSize: 13.5, color: '#92400e', flex: 1 }}>
            {unreviewedCount} new file{unreviewedCount !== 1 ? 's' : ''} need review — AI-estimated
            fields aren&apos;t available to the tutor until approved.
          </span>
          <button
            onClick={handleApproveAll}
            disabled={approvingAll}
            style={{
              padding: '7px 14px',
              border: 'none',
              borderRadius: 8,
              fontSize: 13,
              fontWeight: 600,
              background: approvingAll ? 'rgba(180,83,9,0.4)' : '#b45309',
              color: '#fff',
              cursor: approvingAll ? 'default' : 'pointer',
            }}
          >
            {approvingAll ? 'Approving…' : 'Approve all'}
          </button>
        </div>
      )}

      {sections.map((section) => (
        <SectionCard
          key={section.id}
          section={section}
          allSections={sections}
          courseId={courseId}
          refresh={refresh}
          onAddItem={() => onAddItem(section.id)}
          customTypes={customTypes}
          onAddType={addCustomType}
        />
      ))}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          padding: '13px',
          border: '2px dashed rgba(0,0,0,0.11)',
          borderRadius: 12,
        }}
      >
        <button
          onClick={onOpenGlobalUpload}
          disabled={uploading}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 7,
            background: 'transparent',
            border: 'none',
            cursor: uploading ? 'default' : 'pointer',
            color: '#bbb',
            fontSize: 13.5,
          }}
        >
          <Upload size={14} strokeWidth={2.5} />
          Upload course material
        </button>
        <button
          onClick={addSection}
          disabled={uploading}
          style={{
            background: 'none',
            border: 'none',
            cursor: uploading ? 'default' : 'pointer',
            color: '#ccc',
            fontSize: 12,
            textDecoration: 'underline',
            textUnderlineOffset: 3,
          }}
        >
          or create an empty section
        </button>
      </div>
    </div>
  );
}
