'use client';

import { useState, useRef, useEffect } from 'react';
import {
  Plus,
  Sparkles,
  ArrowUp,
  ArrowLeft,
  ChevronDown,
  FileText,
  X,
  Upload,
  Library,
  Folder,
  ChevronRight,
  Info,
  Target,
} from 'lucide-react';
import type { Course } from '@/lib/courses';
import { api } from '@/lib/api';

export type ModelId = 'claude' | 'gpt4' | 'notes-only';

interface ModelDef {
  id: ModelId;
  label: string;
  sublabel?: string;
  info?: string;
}

const MODELS: ModelDef[] = [
  { id: 'claude', label: 'Claude', sublabel: 'Sonnet 5' },
  { id: 'gpt4', label: 'GPT-5.6', sublabel: 'Terra' },
  {
    id: 'notes-only',
    label: 'Notes only',
    info: 'Returns source passages from your teacher\'s materials without any LLM calls or AI-generated output.',
  },
];

interface StudentSection {
  id: string;
  title: string;
  taughtDate: string | null;
  materials: { id: string; name: string; type: string }[];
}

// Which specific files get sent to the model in full, and (separately)
// which section anchors RAG retrieval (Step 3.14) — a two-level picker:
// the section list, then drilling into one section's files. Setting a
// section as "main" lives inside that drilled-in view now (a control at
// the top of the file list), not as a per-row toggle in the outer
// section list — it reads better as something you do once you're
// looking at a section's own materials than as a stray button next to
// every row before you've even opened one.
function MaterialPanel({
  courseId,
  mainSectionId,
  attachedMaterialIds,
  onSetMainSection,
  onToggleMaterial,
  onClose,
}: {
  courseId: string;
  mainSectionId?: string;
  attachedMaterialIds: Set<string>;
  onSetMainSection: (section: { id: string; title: string } | null) => void;
  onToggleMaterial: (material: { id: string; name: string }) => void;
  onClose: () => void;
}) {
  const [sections, setSections] = useState<StudentSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<StudentSection | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<{ sections: StudentSection[] }>(`/api/classes/${courseId}/materials/student`).then(({ data }) => {
      if (!cancelled) {
        setSections(data?.sections ?? []);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 'calc(100% + 8px)',
        left: 0,
        width: 400,
        background: '#fff',
        border: '1px solid rgba(0,0,0,0.1)',
        borderRadius: 14,
        boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
        zIndex: 400,
        overflow: 'hidden',
      }}
    >
      {/* Sticky header — shows the panel title, or (drilled into a
          section) a back arrow + that section's own folder/title. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '14px 16px',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          gap: 10,
        }}
      >
        {activeSection ? (
          <>
            <button
              onClick={() => setActiveSection(null)}
              style={{ display: 'flex', color: '#888', background: 'none', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
            >
              <ArrowLeft size={17} />
            </button>
            <input
              type="checkbox"
              checked={mainSectionId === activeSection.id}
              onChange={() =>
                onSetMainSection(
                  mainSectionId === activeSection.id ? null : { id: activeSection.id, title: activeSection.title }
                )
              }
              title="Set as the main context section — where the tutor anchors retrieval from"
              style={{ flexShrink: 0, cursor: 'pointer' }}
            />
            <Folder size={16} color="#bbb" strokeWidth={1.5} style={{ flexShrink: 0 }} />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 14.5,
                fontWeight: 600,
                color: '#111',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeSection.title}
            </span>
          </>
        ) : (
          <>
            <Library size={16} color="#888" strokeWidth={1.75} style={{ flexShrink: 0 }} />
            <span style={{ flex: 1, fontSize: 14.5, fontWeight: 600, color: '#111', whiteSpace: 'nowrap' }}>
              Upload course material
            </span>
          </>
        )}
        <button
          onClick={onClose}
          style={{ display: 'flex', color: '#bbb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, flexShrink: 0 }}
        >
          <X size={16} />
        </button>
      </div>

      {activeSection ? (
        <div style={{ maxHeight: 360, overflowY: 'auto', padding: '8px 16px 12px' }}>
          {activeSection.materials.length === 0 ? (
            <div style={{ padding: '12px 0', fontSize: 13, color: '#bbb' }}>No material in this section yet.</div>
          ) : (
            activeSection.materials.map((m) => (
              <label
                key={m.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 4px',
                  fontSize: 13.5,
                  color: '#333',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={attachedMaterialIds.has(m.id)}
                  onChange={() => onToggleMaterial({ id: m.id, name: m.name })}
                  style={{ flexShrink: 0 }}
                />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {m.name}
                </span>
              </label>
            ))
          )}
        </div>
      ) : loading ? (
        <div style={{ padding: '20px 16px', fontSize: 13, color: '#bbb' }}>Loading…</div>
      ) : sections.length === 0 ? (
        <div style={{ padding: '20px 16px', fontSize: 13, color: '#bbb' }}>No material available yet.</div>
      ) : (
        <div style={{ maxHeight: 360, overflowY: 'auto' }}>
          {sections.map((sec) => (
            <div
              key={sec.id}
              onClick={() => setActiveSection(sec)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '12px 14px',
                cursor: 'pointer',
                borderBottom: '1px solid rgba(0,0,0,0.05)',
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'rgba(0,0,0,0.02)';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
              }}
            >
              <Folder size={17} color="#bbb" strokeWidth={1.5} style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#111', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {sec.title}
                </div>
                <div style={{ fontSize: 12, color: '#aaa' }}>
                  {sec.materials.length} material{sec.materials.length !== 1 ? 's' : ''}
                </div>
              </div>
              <ChevronRight size={16} color="#ccc" strokeWidth={2} style={{ flexShrink: 0 }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main composer ────────────────────────────────────────────────────────────

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSend: (message: string, model: ModelId, mainSectionId?: string, attachedMaterialIds?: string[], file?: File) => void;
  course: Course;
}

// Persisted across chats/sessions — a student shouldn't have to reselect
// their preferred model every time they open a new conversation. Client-
// side only (matches the existing accent-color preference in Settings),
// not tied to the account, so it's per-browser, not per-student.
const PREFERRED_MODEL_KEY = 'preferredChatModel';

function isModelId(value: string | null): value is ModelId {
  return value === 'claude' || value === 'gpt4' || value === 'notes-only';
}

// Passed straight to the model as native document/image input, not run
// through Mathpix — this is an ephemeral, one-off attachment, not
// course material, so paying for OCR on it isn't warranted. Kept small
// deliberately: this rides in the same request as everything else, not
// a separate upload pipeline with its own storage.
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

export default function Composer({ value, onChange, onSend, course }: ComposerProps) {
  const [modelOpen, setModelOpen] = useState(false);
  // Starts at the same default on server and client to avoid a hydration
  // mismatch — the real stored preference (if any) is applied right
  // after mount, in the effect below, not during initial render.
  const [selectedModel, setSelectedModel] = useState<ModelId>('claude');

  useEffect(() => {
    const stored = window.localStorage.getItem(PREFERRED_MODEL_KEY);
    if (isModelId(stored)) setSelectedModel(stored);
  }, []);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [materialPanelOpen, setMaterialPanelOpen] = useState(false);
  const [notesInfoVisible, setNotesInfoVisible] = useState(false);
  // Persists across the whole conversation (not reset per-send) — it's
  // the ongoing RAG anchor for this chat, not a one-off attachment. See
  // ChatPage.tsx's key={activeChat} on <Composer>, which remounts (and
  // so resets) this on "new chat" / switching to a different past chat.
  const [mainSection, setMainSection] = useState<{ id: string; title: string } | null>(null);
  // Specific files to send in full — per-message, cleared after send,
  // same as the ad hoc file upload below.
  const [attachedMaterials, setAttachedMaterials] = useState<{ id: string; name: string }[]>([]);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const model = MODELS.find((m) => m.id === selectedModel)!;

  // Close all menus on outside click
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setModelOpen(false);
        setPlusMenuOpen(false);
        setMaterialPanelOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function handleSend() {
    const text = value.trim();
    if (!text) return;
    // Belt-and-suspenders — selecting notes-only already clears any
    // attached file (below), but don't send one through regardless.
    const file = selectedModel === 'notes-only' ? undefined : (attachedFile ?? undefined);
    const materialIds = attachedMaterials.map((m) => m.id);
    onSend(text, selectedModel, mainSection?.id, materialIds.length > 0 ? materialIds : undefined, file);
    onChange('');
    // mainSection is deliberately NOT cleared — see its declaration above.
    setAttachedMaterials([]);
    setAttachedFile(null);
    setFileError(null);
  }

  function handleToggleMaterial(material: { id: string; name: string }) {
    setAttachedMaterials((prev) =>
      prev.some((m) => m.id === material.id) ? prev.filter((m) => m.id !== material.id) : [...prev, material]
    );
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleSelectModel(id: ModelId) {
    setSelectedModel(id);
    window.localStorage.setItem(PREFERRED_MODEL_KEY, id);
    setModelOpen(false);
    // Notes only has no model call to hand a file to — rather than
    // silently drop it at send time, clear it now and say why.
    if (id === 'notes-only' && attachedFile) {
      setAttachedFile(null);
      setFileError("Notes only can't use an attached file — it was removed.");
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    setPlusMenuOpen(false);
    if (!file) return;

    if (selectedModel === 'notes-only') {
      setFileError("Notes only mode can't use an uploaded file — switch models first.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError('That file is too large — attachments are limited to 1MB.');
      return;
    }
    if (!SUPPORTED_FILE_TYPES.has(file.type)) {
      setFileError('Unsupported file type — try a PDF, image, or text file.');
      return;
    }
    setFileError(null);
    setAttachedFile(file);
  }

  return (
    <div ref={wrapperRef} style={{ padding: '12px 24px 24px', flexShrink: 0 }}>
      {/* Composer box */}
      <div
        style={{
          background: '#fff',
          borderRadius: 16,
          border: '1px solid rgba(0,0,0,0.1)',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
        }}
      >
        {/* Main context section chip — persists across the conversation,
            not just this one message (see mainSection's declaration). */}
        {(mainSection || attachedMaterials.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 14px 0' }}>
            {mainSection && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'var(--acc-muted)',
                  color: 'var(--acc)',
                  borderRadius: 6,
                  padding: '3px 8px',
                  fontSize: 12.5,
                  fontWeight: 500,
                }}
              >
                <Target size={10} />
                Main: {mainSection.title}
                <button
                  onClick={() => setMainSection(null)}
                  style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--acc)', padding: 0 }}
                >
                  <X size={11} />
                </button>
              </div>
            )}
            {attachedMaterials.map((m) => (
              <div
                key={m.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'rgba(0,0,0,0.06)',
                  color: '#555',
                  borderRadius: 6,
                  padding: '3px 8px',
                  fontSize: 12.5,
                  fontWeight: 500,
                }}
              >
                {m.name}
                <button
                  onClick={() => setAttachedMaterials((prev) => prev.filter((x) => x.id !== m.id))}
                  style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: '#555', padding: 0 }}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Attached file chip — ephemeral, sent straight to the model
            as native document/image input for this one message only,
            never stored or resent on later turns. */}
        {attachedFile && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 14px 0' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                background: 'rgba(0,0,0,0.06)',
                color: '#555',
                borderRadius: 6,
                padding: '3px 8px',
                fontSize: 12.5,
                fontWeight: 500,
              }}
            >
              <FileText size={11} />
              {attachedFile.name}
              <button
                onClick={() => setAttachedFile(null)}
                style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: '#555', padding: 0 }}
              >
                <X size={11} />
              </button>
            </div>
          </div>
        )}

        {/* File attach error */}
        {fileError && (
          <div style={{ padding: '8px 14px 0', fontSize: 12.5, color: '#dc2626' }}>{fileError}</div>
        )}

        {/* Textarea */}
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => { setMaterialPanelOpen(false); setPlusMenuOpen(false); setModelOpen(false); }}
          placeholder={`Ask your tutor anything about ${course.code}…`}
          rows={2}
          style={{
            width: '100%',
            padding: '14px 16px 8px',
            background: 'transparent',
            border: 'none',
            outline: 'none',
            resize: 'none',
            fontSize: 14.5,
            color: '#111',
            lineHeight: 1.5,
            fontFamily: 'inherit',
            borderRadius: '16px 16px 0 0',
          }}
        />

        {/* Toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            padding: '6px 12px 12px',
            gap: 6,
          }}
        >
          {/* + button */}
          <div style={{ position: 'relative' }}>
            {/* Material panel — anchored to + button, floats up over the textarea */}
            {materialPanelOpen && (
              <MaterialPanel
                courseId={course.id}
                mainSectionId={mainSection?.id}
                attachedMaterialIds={new Set(attachedMaterials.map((m) => m.id))}
                onSetMainSection={setMainSection}
                onToggleMaterial={handleToggleMaterial}
                onClose={() => setMaterialPanelOpen(false)}
              />
            )}

            <button
              onClick={() => { setPlusMenuOpen((o) => !o); setModelOpen(false); setMaterialPanelOpen(false); }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                border: '1px solid rgba(0,0,0,0.13)',
                background: 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#666',
              }}
            >
              <Plus size={16} strokeWidth={2.5} />
            </button>

            {/* Plus popover */}
            {plusMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 6px)',
                  left: 0,
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.1)',
                  borderRadius: 12,
                  boxShadow: '0 6px 24px rgba(0,0,0,0.1)',
                  overflow: 'hidden',
                  zIndex: 300,
                  minWidth: 236,
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    padding: '12px 16px',
                    fontSize: 14,
                    color: '#111',
                    cursor: 'pointer',
                    borderBottom: '1px solid rgba(0,0,0,0.06)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Upload size={16} color="#666" strokeWidth={1.75} />
                  Upload a file
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.txt,.md,application/pdf,image/*,text/plain,text/markdown"
                    style={{ display: 'none' }}
                    onChange={handleFileSelect}
                  />
                </label>
                <button
                  onClick={() => { setMaterialPanelOpen(true); setPlusMenuOpen(false); }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    padding: '12px 16px',
                    fontSize: 14,
                    color: '#111',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Library size={16} color="#666" strokeWidth={1.75} />
                  Upload course material
                </button>
              </div>
            )}
          </div>

          {/* Model picker */}
          <div style={{ position: 'relative' }}>
            <button
              onClick={() => { setModelOpen((o) => !o); setPlusMenuOpen(false); setMaterialPanelOpen(false); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 9,
                border: '1px solid rgba(0,0,0,0.13)',
                background: 'transparent',
                color: '#444',
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {selectedModel === 'notes-only' ? (
                <FileText size={14} color="var(--acc)" />
              ) : (
                <Sparkles size={14} color="var(--acc)" />
              )}
              {selectedModel === 'notes-only'
                ? 'Notes only'
                : `${model.label} ${model.sublabel ?? ''}`.trim()}
              <ChevronDown size={13} color="#999" />
            </button>

            {/* Model dropdown */}
            {modelOpen && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 6px)',
                  left: 0,
                  background: '#fff',
                  border: '1px solid rgba(0,0,0,0.1)',
                  borderRadius: 12,
                  boxShadow: '0 8px 30px rgba(0,0,0,0.1)',
                  overflow: 'visible',
                  zIndex: 300,
                  minWidth: 220,
                }}
              >
                {MODELS.map((m, idx) => (
                  <button
                    key={m.id}
                    onClick={() => handleSelectModel(m.id)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 14px',
                      background: m.id === selectedModel ? 'var(--acc-muted)' : 'transparent',
                      border: 'none',
                      borderBottom: idx < MODELS.length - 1 ? '1px solid rgba(0,0,0,0.05)' : 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {m.id === 'notes-only' ? (
                      <FileText size={14} color={m.id === selectedModel ? 'var(--acc)' : '#888'} />
                    ) : (
                      <Sparkles size={14} color={m.id === selectedModel ? 'var(--acc)' : '#888'} />
                    )}
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 500,
                        color: m.id === selectedModel ? 'var(--acc)' : '#111',
                        flex: 1,
                      }}
                    >
                      {m.label}
                      {m.sublabel && (
                        <span style={{ fontWeight: 400, color: '#aaa', marginLeft: 5 }}>{m.sublabel}</span>
                      )}
                    </span>

                    {/* ⓘ tooltip for notes-only */}
                    {m.info && (
                      <div
                        style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
                        onMouseEnter={() => setNotesInfoVisible(true)}
                        onMouseLeave={() => setNotesInfoVisible(false)}
                      >
                        <Info size={14} color="#ccc" style={{ cursor: 'help' }} />
                        {notesInfoVisible && (
                          <div
                            style={{
                              position: 'absolute',
                              right: 'calc(100% + 8px)',
                              top: '50%',
                              transform: 'translateY(-50%)',
                              width: 240,
                              background: '#333',
                              color: '#fff',
                              borderRadius: 9,
                              padding: '9px 12px',
                              fontSize: 12.5,
                              lineHeight: 1.5,
                              zIndex: 500,
                              pointerEvents: 'none',
                              boxShadow: '0 4px 16px rgba(0,0,0,0.2)',
                            }}
                          >
                            {m.info}
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ flex: 1 }} />

          {/* Send */}
          <button
            onClick={handleSend}
            disabled={!value.trim()}
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              border: 'none',
              background: value.trim() ? 'var(--acc)' : 'rgba(0,0,0,0.12)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: value.trim() ? 'pointer' : 'default',
              flexShrink: 0,
              transition: 'background 0.12s',
            }}
          >
            <ArrowUp size={17} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </div>
  );
}
