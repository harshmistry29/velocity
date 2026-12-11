import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { useToast } from '../context/ToastContext';

export const CopyButton: React.FC<{
  text: string;
  label?: string;
  className?: string;
}> = ({ text, label = 'Copy', className = '' }) => {
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  const handleCopy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('Copied to clipboard');
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!text}
      style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }}
      className={`v-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold disabled:opacity-40 ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
};

export const PrimaryButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ReactNode }
> = ({ children, icon, className = '', ...props }) => (
  <button
    type="button"
    {...props}
    className={`v-btn-accent inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs disabled:opacity-40 ${className}`}
  >
    {icon ?? <Download className="h-3.5 w-3.5" />}
    {children}
  </button>
);

export const Panel: React.FC<{
  title?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, right, children, className = '' }) => (
  <div className={`v-card p-4 sm:p-5 ${className}`}>
    {(title || right) && (
      <div
        style={{ borderColor: 'var(--border-app)' }}
        className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5"
      >
        {title && (
          <h3
            style={{ color: 'var(--text-muted)' }}
            className="font-mono text-[11px] font-bold uppercase tracking-wider"
          >
            {title}
          </h3>
        )}
        {right}
      </div>
    )}
    {children}
  </div>
);

export const StatCard: React.FC<{ label: string; value: string | number; accent?: string }> = ({
  label,
  value,
  accent,
}) => (
  <div
    style={{
      backgroundColor: 'var(--bg-muted)',
      border: 'var(--border-w) solid var(--border-app)',
      borderRadius: 'var(--radius-btn)',
    }}
    className="p-3 text-left"
  >
    <div style={{ color: 'var(--text-muted)' }} className="text-[11px] font-semibold">
      {label}
    </div>
    <div className={`mt-1 font-mono text-xl font-black tabular-nums ${accent || ''}`}>
      {value}
    </div>
  </div>
);
