import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';

interface DropzoneProps {
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export const Dropzone: React.FC<DropzoneProps> = ({
  accept,
  multiple = false,
  onFiles,
  title = 'Select file(s) or drop here',
  subtitle = 'Processed 100% locally in your browser — never uploaded',
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onFiles(multiple ? files : [files[0]]);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      style={{
        backgroundColor: dragging ? 'var(--bg-muted)' : 'var(--bg-card)',
        borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
        borderRadius: 'var(--radius-card)',
      }}
      className={`group cursor-pointer border-2 border-dashed transition-all ${
        compact ? 'px-4 py-4' : 'px-6 py-8'
      } flex flex-col sm:flex-row items-center justify-center gap-3.5 text-center sm:text-left`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />
      <div
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-fg)',
          border: 'var(--border-w) solid var(--border-strong)',
          boxShadow: 'var(--shadow-sm)',
        }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:-rotate-6 group-hover:scale-105"
      >
        <Upload className="h-4 w-4" />
      </div>
      <div>
        <p className="text-xs font-extrabold">{title}</p>
        <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-[11px]">
          {subtitle}
        </p>
      </div>
    </div>
  );
};
