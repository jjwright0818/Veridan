'use client';

import { useState, useRef, useEffect } from 'react';
import {
  Plus,
  ArrowUp,
  ArrowLeft,
  FileText,
  X,
  Upload,
  Library,
  Folder,
  ChevronRight,
  Info,
  Target,
  Calculator,
  PenLine,
} from 'lucide-react';
import type { Course } from '@/lib/courses';
import FormulaKeyboard from './FormulaKeyboard';
import WritingCanvas from './WritingCanvas';
import { insertFormulaIntoComposer } from '@/lib/chat/formulaKeyboard';
import { createNoteId, type StrokeHistory } from '@/lib/chat/writingCanvas';
import {
  getCachedMaterials,
  loadMaterials,
  prefetchMaterials,
  subscribeMaterials,
  type StudentSection,
} from '@/lib/classMaterialsCache';

// Cost refactor Phase 2 — GPT dropped entirely as a chat provider
// (Claude is the only one left), so there's no real model *choice*
// anymore, just whether this message goes through the tutor or returns
// raw source passages. The picker collapsed to a toggle to match.
export type ModelId = 'claude' | 'notes-only';

const NOTES_ONLY_INFO =
  "Returns your teacher's own material word for word — no AI-written explanation, just the exact source passage.";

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
  // Sourced straight from the shared cache (src/lib/classMaterialsCache.ts)
  // so the panel renders instantly whenever Composer's prefetch-on-mount
  // effect (see the "Prefetch..." effect further down) already warmed
  // this course's entry — which, by the time a student actually clicks
  // through the + menu to get here, it very likely has. `loading` only
  // starts true when there's truly nothing cached yet for this course.
  const [sections, setSections] = useState<StudentSection[]>(() => getCachedMaterials(courseId) ?? []);
  const [loading, setLoading] = useState(() => getCachedMaterials(courseId) === undefined);
  const [activeSection, setActiveSection] = useState<StudentSection | null>(null);

  useEffect(() => {
    let cancelled = false;

    // Re-sync from the cache on courseId change (or first mount) — the
    // lazy useState initializers above only ever run once, so this
    // covers the panel being reused for a different course without a
    // full remount.
    const cached = getCachedMaterials(courseId);
    setSections(cached ?? []);
    setLoading(cached === undefined);

    // Picks up silent background refreshes (the cache's stale-but-served
    // path) that land while this panel happens to be open — updates the
    // list in place, never re-shows a loading state.
    const unsubscribe = subscribeMaterials(courseId, (fresh) => {
      if (!cancelled) setSections(fresh);
    });

    loadMaterials(courseId).then((fresh) => {
      if (!cancelled) {
        setSections(fresh);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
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

// A single handwritten note attached to the message-in-progress. Each
// one carries its own stroke history (so its thumbnail can reopen
// WritingCanvas pre-loaded for further editing, independent of any
// other note) plus its own object-URL preview — kept as an array,
// separate from the single-slot attachedFile below, since notes have a
// genuinely different lifecycle (individually re-editable, individually
// removable) that a single shared slot can't represent. `id` is stable
// across edits to a given note (only the file/history/previewUrl
// change), so a thumbnail click can always target the right entry.
interface NoteAttachment {
  id: string;
  file: File;
  history: StrokeHistory;
  previewUrl: string;
}

// ── Main composer ────────────────────────────────────────────────────────────

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSend: (
    message: string,
    model: ModelId,
    mainSectionId?: string,
    attachedMaterialIds?: string[],
    files?: File[],
    // Human-readable labels only (section title / material names / file
    // name) — for ChatPage to show above this turn in the thread so a
    // student can track what was in context. Not used for the actual
    // API call, which still goes by id/file.
    attachmentLabels?: string[]
  ) => void;
  course: Course;
}

// Persisted across chats/sessions — a student shouldn't have to reselect
// their preferred model every time they open a new conversation. Client-
// side only (matches the existing accent-color preference in Settings),
// not tied to the account, so it's per-browser, not per-student.
const PREFERRED_MODEL_KEY = 'preferredChatModel';

function isModelId(value: string | null): value is ModelId {
  return value === 'claude' || value === 'notes-only';
}

// Passed straight to the model as native document/image input, not run
// through Mathpix — this is an ephemeral, one-off attachment, not
// course material, so paying for OCR on it isn't warranted. Kept small
// deliberately: this rides in the same request as everything else, not
// a separate upload pipeline with its own storage.
// Roughly 7 lines at the composer's font size — enough room to see a
// real paragraph while typing before it switches to scrolling instead
// of continuing to grow.
const MAX_TEXTAREA_HEIGHT = 200;
// Matches the width ChatThread/WelcomeCards content is centered within
// — one consistent reading column for the whole chat, composer included,
// rather than a full-bleed input under a narrower message column.
const COMPOSER_MAX_WIDTH = 800;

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
  // Starts at the same default on server and client to avoid a hydration
  // mismatch — the real stored preference (if any) is applied right
  // after mount, in the effect below, not during initial render.
  const [selectedModel, setSelectedModel] = useState<ModelId>('claude');

  useEffect(() => {
    const stored = window.localStorage.getItem(PREFERRED_MODEL_KEY);
    if (isModelId(stored)) setSelectedModel(stored);
  }, []);

  // Warms the shared course-materials cache (src/lib/classMaterialsCache.ts)
  // as soon as course.id is known, rather than waiting for the + button
  // → "Upload course material" click that used to trigger MaterialPanel's
  // own fetch. Composer remounts on every chat switch (key={activeChat}
  // in ChatPage.tsx), so this fires again each time — but the cache
  // module treats that as a cheap no-op once an entry for this course is
  // already fresh, so it's only a real network call the first time a
  // given class is touched in this tab.
  useEffect(() => {
    prefetchMaterials(course.id);
  }, [course.id]);

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [materialPanelOpen, setMaterialPanelOpen] = useState(false);
  const [formulaPanelOpen, setFormulaPanelOpen] = useState(false);
  // Deliberately NOT included in the outside-click-closes-all-menus
  // effect below (unlike the lighter-weight panels above) — that effect
  // is scoped to menus that live entirely inside wrapperRef. WritingCanvas
  // now closes on its OWN outside click instead (an internal effect in
  // WritingCanvas.tsx, added per explicit direction — closing this way
  // is non-destructive, same as Cancel: nothing gets submitted, only
  // unsaved in-progress strokes since the last Done are lost). It's
  // also reset on textarea focus, same as the other panels, since
  // that's a deliberate action to start typing rather than an
  // incidental click.
  const [canvasOpen, setCanvasOpen] = useState(false);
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
  // Object URL for attachedFile's thumbnail preview — created/revoked
  // in the effect below rather than inline, since URL.createObjectURL
  // must be paired with a revoke or it leaks for the tab's lifetime.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // Independent handwritten notes attached to this message — see
  // NoteAttachment's declaration above for why this is its own array
  // rather than folded into attachedFile. Each entry owns its own
  // object-URL preview (created/revoked explicitly at the point each
  // note is added/edited/removed below, not via a createObjectURL
  // effect keyed on the whole array — that pattern only cleanly revokes
  // "the previous single value," not one entry out of a growing list).
  const [noteAttachments, setNoteAttachments] = useState<NoteAttachment[]>([]);
  // Which existing note (by id) WritingCanvas is currently reopened to
  // edit — null means "opening fresh," i.e. the toolbar's "write a
  // note" button, or no canvas open at all. Set by clicking a specific
  // note's thumbnail (openNoteForEdit below); cleared once that edit is
  // submitted or the canvas is closed/cancelled.
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  // Mirrors noteAttachments for the unmount-cleanup effect below, which
  // needs the *latest* list at unmount time — an effect with an empty
  // dependency array only ever sees the value from its first render.
  const noteAttachmentsRef = useRef<NoteAttachment[]>([]);
  useEffect(() => {
    noteAttachmentsRef.current = noteAttachments;
  }, [noteAttachments]);
  useEffect(() => {
    return () => {
      noteAttachmentsRef.current.forEach((n) => URL.revokeObjectURL(n.previewUrl));
    };
  }, []);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Where the textarea's cursor should land after a formula insertion
  // splices new text into `value` — a plain ref, not state, and read
  // in a separate effect below (not synchronously in the click
  // handler): `value` is a controlled prop owned by ChatPage, so
  // immediately after calling onChange() the DOM still reflects the
  // *previous* value until React commits the re-render.
  const pendingCursorRef = useRef<number | null>(null);

  // Grows with content up to a cap, then scrolls internally rather than
  // pushing the composer to dominate the screen on a long paste — height
  // is measured directly off the element (scrollHeight), not derived
  // from line-counting, so it stays correct across font sizes/wrapping.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, [value]);

  // Restores the textarea's cursor to right after an inserted formula,
  // once (and only once) the value commit above has actually landed in
  // the DOM. No-op on every ordinary keystroke, since pendingCursorRef
  // is only ever set by handleInsertFormula below.
  useEffect(() => {
    const el = textareaRef.current;
    if (el && pendingCursorRef.current !== null) {
      el.focus();
      el.setSelectionRange(pendingCursorRef.current, pendingCursorRef.current);
      pendingCursorRef.current = null;
    }
  }, [value]);

  // Close all menus on outside click. canvasOpen is deliberately NOT
  // included here — see its declaration above.
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
        setMaterialPanelOpen(false);
        setFormulaPanelOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Thumbnail preview for the attached-file chip — object URLs must be
  // explicitly revoked or they leak for the tab's lifetime, so this is
  // an effect (tied to attachedFile's identity), not an inline
  // createObjectURL call in the render body. Only image types get a
  // preview; PDF/text attachments keep the plain filename chip.
  useEffect(() => {
    if (!attachedFile || !attachedFile.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(attachedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [attachedFile]);

  function handleSend() {
    const text = value.trim();
    if (!text) return;
    // Belt-and-suspenders — selecting notes-only already clears any
    // attached file/notes (below), but don't send any through
    // regardless. Every attachment (the single uploaded file, if any,
    // plus every handwritten note) rides along together now.
    const files =
      selectedModel === 'notes-only'
        ? undefined
        : [...(attachedFile ? [attachedFile] : []), ...noteAttachments.map((n) => n.file)];
    const materialIds = attachedMaterials.map((m) => m.id);
    const noteLabels = noteAttachments.map((_, i) => (noteAttachments.length > 1 ? `Handwritten note ${i + 1}` : 'Handwritten note'));
    const attachmentLabels = [
      ...(mainSection ? [mainSection.title] : []),
      ...attachedMaterials.map((m) => m.name),
      ...(attachedFile ? [attachedFile.name] : []),
      ...(selectedModel === 'notes-only' ? [] : noteLabels),
    ];
    onSend(
      text,
      selectedModel,
      mainSection?.id,
      materialIds.length > 0 ? materialIds : undefined,
      files && files.length > 0 ? files : undefined,
      attachmentLabels.length > 0 ? attachmentLabels : undefined
    );
    onChange('');
    // mainSection is deliberately NOT cleared — see its declaration above.
    setAttachedMaterials([]);
    setAttachedFile(null);
    clearNoteAttachments();
    setFileError(null);
  }

  function handleToggleMaterial(material: { id: string; name: string }) {
    setAttachedMaterials((prev) =>
      prev.some((m) => m.id === material.id) ? prev.filter((m) => m.id !== material.id) : [...prev, material]
    );
  }

  // Wraps the formula keyboard's finished LaTeX as $...$ — the exact
  // delimiter convention the tutor model itself already uses, which
  // ChatMarkdown.tsx already renders via remark-math/rehype-katex — and
  // splices it into the plain-text composer value at the textarea's
  // current cursor (or appends at the end if it was never focused this
  // session). See pendingCursorRef's declaration above for why the
  // cursor restore itself happens in an effect, not here.
  function handleInsertFormula(latex: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const result = insertFormulaIntoComposer(value, start, end, latex);
    pendingCursorRef.current = result.cursor;
    onChange(result.value);
    setFormulaPanelOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleToggleNotesOnly() {
    const next: ModelId = selectedModel === 'notes-only' ? 'claude' : 'notes-only';
    setSelectedModel(next);
    window.localStorage.setItem(PREFERRED_MODEL_KEY, next);
    // Notes only has no model call to hand a file to — rather than
    // silently drop it at send time, clear it now and say why. Applies
    // to both the single uploaded-file slot and any drawn notes.
    if (next === 'notes-only' && (attachedFile || noteAttachments.length > 0)) {
      setAttachedFile(null);
      clearNoteAttachments();
      setFileError("Notes only can't use attached files or handwritten notes — they were removed.");
    }
  }

  // Revokes every note's object-URL preview before clearing the array —
  // pulled out as its own helper since it's needed both on send
  // (below) and when switching into notes-only mode (above), and
  // "clear the array without leaking the URLs" has to happen together
  // every time.
  function clearNoteAttachments() {
    setNoteAttachments((prev) => {
      prev.forEach((n) => URL.revokeObjectURL(n.previewUrl));
      return [];
    });
    setEditingNoteId(null);
  }

  // Used by the native file picker only now — canvas-generated notes
  // go through submitNewNote/updateNote below instead, since they have
  // their own array/lifecycle (see NoteAttachment's declaration above).
  // Single attachment slot (attachedFile) — calling this a second time
  // (e.g. picking a different file) REPLACES whatever was there, same
  // as before.
  function attachValidatedFile(file: File) {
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

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    setPlusMenuOpen(false);
    if (!file) return;
    attachValidatedFile(file);
  }

  // Same size/type/notes-only validation attachValidatedFile applies to
  // a picked file — a canvas-generated PNG isn't exempt just because it
  // came from drawing rather than a file picker.
  function validateNoteFile(file: File): boolean {
    if (selectedModel === 'notes-only') {
      setFileError("Notes only mode can't use handwritten notes — switch models first.");
      return false;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError('That note is too large — attachments are limited to 1MB.');
      return false;
    }
    if (!SUPPORTED_FILE_TYPES.has(file.type)) {
      setFileError('Unsupported note format.');
      return false;
    }
    setFileError(null);
    return true;
  }

  // Appends a brand-new note to the array — used when WritingCanvas was
  // opened fresh (editingNoteId null at submit time), never reusing or
  // overwriting an existing entry.
  function submitNewNote(file: File, history: StrokeHistory) {
    if (!validateNoteFile(file)) return;
    setNoteAttachments((prev) => [...prev, { id: createNoteId(), file, history, previewUrl: URL.createObjectURL(file) }]);
  }

  // Updates exactly the one note being edited, identified by id — every
  // other entry in the array is untouched, which is what keeps editing
  // note A from ever affecting note B.
  function updateNote(id: string, file: File, history: StrokeHistory) {
    if (!validateNoteFile(file)) return;
    setNoteAttachments((prev) =>
      prev.map((n) => {
        if (n.id !== id) return n;
        URL.revokeObjectURL(n.previewUrl);
        return { ...n, file, history, previewUrl: URL.createObjectURL(file) };
      })
    );
  }

  // WritingCanvas's "Done" handoff — routes to submitNewNote or
  // updateNote depending on whether the canvas was opened fresh (the
  // toolbar button) or reopened to edit a specific existing note
  // (clicking that note's thumbnail, via openNoteForEdit below).
  function handleCanvasSubmit(file: File, history: StrokeHistory) {
    setCanvasOpen(false);
    if (editingNoteId) {
      updateNote(editingNoteId, file, history);
    } else {
      submitNewNote(file, history);
    }
    setEditingNoteId(null);
  }

  // Reopens WritingCanvas pre-loaded with one specific note's own
  // history for editing — triggered by clicking that note's thumbnail.
  // Distinct from the toolbar's "write a note" button, which always
  // clears editingNoteId first so it never reuses another note's
  // history (see that button's onClick below).
  function openNoteForEdit(id: string) {
    setEditingNoteId(id);
    setCanvasOpen(true);
    setPlusMenuOpen(false);
    setMaterialPanelOpen(false);
    setFormulaPanelOpen(false);
  }

  function removeNote(id: string) {
    setNoteAttachments((prev) => {
      const target = prev.find((n) => n.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((n) => n.id !== id);
    });
    if (editingNoteId === id) {
      setEditingNoteId(null);
      setCanvasOpen(false);
    }
  }

  return (
    <div
      ref={wrapperRef}
      style={{ padding: '12px 24px 24px', flexShrink: 0, display: 'flex', justifyContent: 'center' }}
    >
      {/* Composer box — centered, capped width, not full-bleed */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: COMPOSER_MAX_WIDTH,
          background: '#fff',
          borderRadius: 16,
          border: '1px solid rgba(0,0,0,0.1)',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
        }}
      >
        {/* Formula keyboard — floats above the *whole* composer (unlike
            MaterialPanel, which only spans the + button's own dropdown
            width), positioned relative to this box rather than portaled
            to document.body so the outside-click contains() check in
            the effect above still sees it as part of wrapperRef. */}
        {formulaPanelOpen && (
          <FormulaKeyboard onInsert={handleInsertFormula} onClose={() => setFormulaPanelOpen(false)} />
        )}

        {/* Writing canvas — same floating-panel convention as the
            formula keyboard above. Conditionally rendered (not hidden
            via CSS) so it fully unmounts on close: no stale strokes or
            undo/redo state carry over the next time it's reopened —
            EXCEPT when editingNoteId is set (reopened via a specific
            note's thumbnail, openNoteForEdit above), in which case
            initialHistory deliberately restores THAT note's own
            history — never another note's. The toolbar's "write a
            note" button always clears editingNoteId first, so it never
            hits this branch. WritingCanvas itself now also closes on an
            outside click (its own internal effect) — a deliberate
            behavior change from the earlier "explicit Cancel/Done only"
            design; either way, closing without Done never saves
            anything, so there's nothing destructive about it beyond
            losing unsaved in-progress strokes, same risk Cancel always
            had. */}
        {canvasOpen && (
          <WritingCanvas
            onSubmit={handleCanvasSubmit}
            onClose={() => { setCanvasOpen(false); setEditingNoteId(null); }}
            initialHistory={editingNoteId ? noteAttachments.find((n) => n.id === editingNoteId)?.history : undefined}
          />
        )}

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

        {/* Attached file + handwritten note chips — ephemeral, sent
            straight to the model as native document/image input for
            this one message only, never stored or resent on later
            turns. The uploaded file (if any) and every drawn note each
            get their own thumbnail chip, side by side in one wrapping
            row; a plain photo/PDF/text upload has no stroke data to go
            back to, so it's preview-only, no click behavior — each
            note's thumbnail, by contrast, reopens WritingCanvas
            pre-loaded with THAT note's own history for editing
            (openNoteForEdit), independent of every other note. */}
        {(attachedFile || noteAttachments.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 14px 0' }}>
            {attachedFile && (
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  background: previewUrl ? 'transparent' : 'rgba(0,0,0,0.06)',
                  color: '#555',
                  borderRadius: 6,
                  padding: previewUrl ? 0 : '3px 8px',
                  fontSize: 12.5,
                  fontWeight: 500,
                }}
              >
                {previewUrl ? (
                  <div
                    title={attachedFile.name}
                    style={{
                      display: 'block',
                      padding: 0,
                      border: '1px solid rgba(0,0,0,0.12)',
                      borderRadius: 8,
                      overflow: 'hidden',
                      background: 'none',
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral local object URL, not a served asset Next's <Image> can optimize */}
                    <img src={previewUrl} alt={attachedFile.name} style={{ display: 'block', height: 56, width: 'auto' }} />
                  </div>
                ) : (
                  <>
                    <FileText size={11} />
                    {attachedFile.name}
                  </>
                )}
                <button
                  onClick={() => setAttachedFile(null)}
                  style={{
                    display: 'flex',
                    background: previewUrl ? 'rgba(0,0,0,0.55)' : 'none',
                    border: 'none',
                    borderRadius: previewUrl ? '50%' : 0,
                    cursor: 'pointer',
                    color: previewUrl ? '#fff' : '#555',
                    padding: previewUrl ? 3 : 0,
                    position: previewUrl ? 'absolute' : 'static',
                    top: previewUrl ? 4 : undefined,
                    right: previewUrl ? 4 : undefined,
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            )}
            {noteAttachments.map((note, i) => (
              <div key={note.id} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => openNoteForEdit(note.id)}
                  title={`Handwritten note${noteAttachments.length > 1 ? ` ${i + 1}` : ''} — click to edit`}
                  style={{
                    display: 'block',
                    padding: 0,
                    border: editingNoteId === note.id ? '1px solid var(--acc)' : '1px solid rgba(0,0,0,0.12)',
                    borderRadius: 8,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    background: 'none',
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral local object URL, not a served asset Next's <Image> can optimize */}
                  <img src={note.previewUrl} alt="Handwritten note" style={{ display: 'block', height: 56, width: 'auto' }} />
                </button>
                <button
                  onClick={() => removeNote(note.id)}
                  title="Remove note"
                  aria-label="Remove note"
                  style={{
                    display: 'flex',
                    background: 'rgba(0,0,0,0.55)',
                    border: 'none',
                    borderRadius: '50%',
                    cursor: 'pointer',
                    color: '#fff',
                    padding: 3,
                    position: 'absolute',
                    top: 4,
                    right: 4,
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* File attach error */}
        {fileError && (
          <div style={{ padding: '8px 14px 0', fontSize: 12.5, color: '#dc2626' }}>{fileError}</div>
        )}

        {/* Textarea — auto-grows with content up to MAX_TEXTAREA_HEIGHT
            (see the effect above), then scrolls internally */}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => { setMaterialPanelOpen(false); setPlusMenuOpen(false); setFormulaPanelOpen(false); setCanvasOpen(false); }}
          placeholder={`Ask your tutor anything about ${course.code}…`}
          rows={1}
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
            overflowWrap: 'break-word',
            wordBreak: 'break-word',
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
              onClick={() => { setPlusMenuOpen((o) => !o); setMaterialPanelOpen(false); setFormulaPanelOpen(false); setCanvasOpen(false); }}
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
                  onClick={() => { setMaterialPanelOpen(true); setPlusMenuOpen(false); setFormulaPanelOpen(false); setCanvasOpen(false); }}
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

          {/* Formula keyboard toggle — opens a dedicated entry panel
              above the composer (rendered from the outer composer box,
              not here — see formulaPanelOpen above) rather than
              changing the main textarea itself. */}
          <button
            onClick={() => { setFormulaPanelOpen((o) => !o); setPlusMenuOpen(false); setMaterialPanelOpen(false); setCanvasOpen(false); }}
            title="Formula keyboard"
            aria-label="Formula keyboard"
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              border: formulaPanelOpen ? '1px solid var(--acc)' : '1px solid rgba(0,0,0,0.13)',
              background: formulaPanelOpen ? 'var(--acc-muted)' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: formulaPanelOpen ? 'var(--acc)' : '#666',
            }}
          >
            <Calculator size={16} strokeWidth={2} />
          </button>

          {/* Write-a-note toggle — opens the drawing canvas above the
              composer (canvasOpen, rendered from the outer composer box
              alongside the formula keyboard above), same panel
              convention. Its Done handoff (handleCanvasSubmit) appends a
              new entry to noteAttachments (submitNewNote). Always opens
              a FRESH blank canvas — clears editingNoteId first, so
              initialHistory below is never set — distinct from clicking
              an existing note's own thumbnail (openNoteForEdit), which
              reopens WITH that note's history for editing. Without this
              split, a student who'd already drawn one note would have
              no way to start a second, different one from this button —
              it would always reopen the first (and, worse in the old
              single-slot model, saving it would have overwritten the
              first instead of adding a second). Toggles closed if the
              canvas (fresh OR mid-edit) is already open — same as
              before. */}
          <button
            onClick={() => {
              if (!canvasOpen) setEditingNoteId(null);
              setCanvasOpen((o) => !o);
              setPlusMenuOpen(false);
              setMaterialPanelOpen(false);
              setFormulaPanelOpen(false);
            }}
            title="Write a note"
            aria-label="Write a note"
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              border: canvasOpen ? '1px solid var(--acc)' : '1px solid rgba(0,0,0,0.13)',
              background: canvasOpen ? 'var(--acc-muted)' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: canvasOpen ? 'var(--acc)' : '#666',
            }}
          >
            <PenLine size={16} strokeWidth={2} />
          </button>

          {/* Notes-only toggle — replaces the old model picker now that
              Claude is the only chat provider (cost refactor Phase 2);
              this is a mode switch, not a choice between models. */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
              onClick={handleToggleNotesOnly}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 9,
                border: selectedModel === 'notes-only' ? '1px solid var(--acc)' : '1px solid rgba(0,0,0,0.13)',
                background: selectedModel === 'notes-only' ? 'var(--acc-muted)' : 'transparent',
                color: selectedModel === 'notes-only' ? 'var(--acc)' : '#444',
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <FileText size={14} color={selectedModel === 'notes-only' ? 'var(--acc)' : '#888'} />
              Notes only
            </button>
            <div
              style={{ position: 'relative', display: 'flex', alignItems: 'center', marginLeft: 4 }}
              onMouseEnter={() => setNotesInfoVisible(true)}
              onMouseLeave={() => setNotesInfoVisible(false)}
            >
              <Info size={14} color="#ccc" style={{ cursor: 'help' }} />
              {notesInfoVisible && (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 'calc(100% + 8px)',
                    left: 0,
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
                  {NOTES_ONLY_INFO}
                </div>
              )}
            </div>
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
