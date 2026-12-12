import React from 'react';

export const VelocityLogo: React.FC<{ collapsed?: boolean }> = ({ collapsed = false }) => (
  <div className="flex items-center gap-2.5 select-none group">
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 transition-transform duration-200 group-hover:-rotate-3 group-hover:scale-105"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="9"
        fill="#18181b"
        stroke="var(--border-strong)"
        strokeWidth="1.5"
      />
      {/* Back precision fold */}
      <path
        d="M16.2 22.5L24 9.5"
        stroke="var(--accent)"
        strokeWidth="3.1"
        strokeLinecap="round"
      />
      {/* Forward crisp geometric V stroke */}
      <path
        d="M8 9.5L14.5 22.5L20 12.8"
        stroke="#ffffff"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Accent spark node */}
      <circle cx="24" cy="9.5" r="2.1" fill="#38bdf8" />
    </svg>
    {!collapsed && (
      <div className="flex items-center gap-1.5 leading-none">
        <span
          style={{ color: 'var(--text-main)' }}
          className="text-[17px] font-black tracking-[-0.04em]"
        >
          Velocity
        </span>
        <span
          style={{
            backgroundColor: 'var(--bg-muted)',
            color: 'var(--text-muted)',
            borderColor: 'var(--border-app)',
          }}
          className="hidden sm:inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider"
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
          Studio
        </span>
      </div>
    )}
  </div>
);
