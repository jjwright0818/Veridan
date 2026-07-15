'use client';

import { useRef, useState } from 'react';
import { CloudUpload, FileText, Info, X } from 'lucide-react';

interface UploadModalProps {
  onClose: () => void;
  onUpload: (files: File[]) => void;
  multiple?: boolean;
}

export default function UploadModal({ onClose, onUpload, multiple = true }: UploadModalProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const arr = Array.from(list);
    if (!multiple) {
      onUpload(arr.slice(0, 1));
      onClose();
      return;
    }
    setFiles((prev) => [...prev, ...arr]);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  }

  function triggerPicker() {
    if (inputRef.current) {
      inputRef.current.value = '';
      inputRef.current.click();
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 500,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 18,
          width: 520,
          maxHeight: '85vh',
          boxShadow: '0 12px 40px rgba(0,0,0,0.18)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid rgba(0,0,0,0.07)',
          }}
        >
          <span style={{ fontWeight: 600, fontSize: 15, color: '#111' }}>Upload course material</span>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#aaa', padding: 4, lineHeight: 0, borderRadius: 6 }}
          >
            <X size={17} />
          </button>
        </div>

        {/* Drop zone */}
        <div style={{ padding: '20px 20px 0' }}>
          <div
            onDrop={handleDrop}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            style={{
              border: `2px dashed ${dragging ? 'var(--acc)' : 'rgba(91,78,245,0.3)'}`,
              borderRadius: 12,
              background: dragging ? 'rgba(91,78,245,0.04)' : 'rgba(91,78,245,0.015)',
              padding: '38px 32px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
              transition: 'all 0.12s',
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: 'rgba(91,78,245,0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CloudUpload size={26} color="var(--acc)" strokeWidth={1.75} />
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontWeight: 600, fontSize: 15, color: '#111', marginBottom: 5 }}>
                Drag files here to upload
              </div>
              <div style={{ fontSize: 13, color: '#999', lineHeight: 1.55 }}>
                PDF, Word, PowerPoint, .txt, or .md files. We&apos;ll help you map them
                <br />
                into sections and estimate access — review before it goes live.
              </div>
            </div>
            <button
              onClick={triggerPicker}
              style={{
                marginTop: 4,
                padding: '8px 22px',
                background: 'var(--acc)',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                fontSize: 13.5,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Browse files
            </button>
          </div>

          <input
            ref={inputRef}
            type="file"
            multiple={multiple}
            style={{ display: 'none' }}
            onChange={(e) => addFiles(e.target.files)}
            accept=".pdf,.docx,.pptx,.txt,.md"
          />
        </div>

        {/* Selected files — capped and scrollable so the footer (and its
            Upload button) stays visible no matter how many files are
            queued, instead of growing the modal past the viewport. */}
        {files.length > 0 && (
          <div
            style={{
              padding: '14px 20px 0',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              maxHeight: 240,
              overflowY: 'auto',
            }}
          >
            {files.map((f, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '8px 12px',
                  background: '#f5f5f7',
                  borderRadius: 8,
                }}
              >
                <FileText size={14} color="var(--acc)" />
                <span
                  style={{
                    flex: 1,
                    fontSize: 13,
                    color: '#333',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {f.name}
                </span>
                <button
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#bbb', padding: 2, lineHeight: 0 }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#aaa', fontSize: 12.5, maxWidth: 300 }}>
            <Info size={13} style={{ flexShrink: 0 }} />
            Processed by an AI model to extract content. Students never see the
            file itself unless you set it to Students access.
          </div>
          {files.length > 0 && (
            <button
              onClick={() => { onUpload(files); onClose(); }}
              style={{
                padding: '8px 20px',
                background: 'var(--acc)',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                fontSize: 13.5,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Upload {files.length} file{files.length !== 1 ? 's' : ''}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
