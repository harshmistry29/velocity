import React from 'react';

export const VelocityLogo: React.FC<{ collapsed?: boolean }> = ({ collapsed = false }) => (
  <div className="flex items-center gap-2.5 select-none group">
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 transition-transform duration-200 group-hover:scale-105"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="vel-bg" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e1e24" />
          <stop offset="100%" stopColor="#0d0d10" />
        </linearGradient>
        <linearGradient id="vel-wing" x1="7" y1="7" x2="25" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id="vel-streak" x1="14" y1="7" x2="26" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="8"
        fill="url(#vel-bg)"
        stroke="var(--border-strong)"
        strokeWidth="1.5"
      />
      {/* Speed streak */}
      <path
        d="M17.5 8.5H24.5L19.5 16.5H14.5L17.5 8.5Z"
        fill="url(#vel-streak)"
        opacity="0.92"
      />
      {/* Primary V chevron */}
      <path
        d="M7.5 8.5L14.2 23.5L23.5 8.5"
        stroke="url(#vel-wing)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
    {!collapsed && (
      <div className="leading-none">
        <div className="flex items-center gap-1.5">
          <span
            style={{ color: 'var(--text-main)' }}
            className="text-[16px] font-black tracking-[-0.04em] uppercase"
          >
            Velocity
          </span>
          <span
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
            className="rounded px-1 py-0.5 font-mono text-[8.5px] font-black uppercase tracking-wider"
          >
            Studio
          </span>
        </div>
        <span
          style={{ color: 'var(--text-muted)' }}
          className="mt-0.5 block font-mono text-[10px] font-semibold"
        >
          90+ local tools
        </span>
      </div>
    )}
  </div>
);
