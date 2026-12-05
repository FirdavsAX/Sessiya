// Small icons of the question screen. Figma's exported files could not be
// downloaded (403), so these are drawn to the same size and colours.
const base = { fill: 'none', 'aria-hidden': true } as const;

export const Radio = ({ checked }: { checked: boolean }) =>
  checked ? (
    <svg {...base} width="18" height="18" viewBox="0 0 18 18">
      <path d="M3.5 9.5l3.5 3.5 7.5-8" stroke="#97480c" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg {...base} width="18" height="18" viewBox="0 0 18 18">
      <circle cx="9" cy="9" r="7.35" stroke="#bdbdb8" strokeWidth="1.3" />
    </svg>
  );

export const Check = ({ color = '#fff', size = 12 }: { color?: string; size?: number }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 12 12">
    <path d="M2.5 6.5l2.5 2.5 4.5-5.5" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Grid = () => (
  <svg {...base} width="14" height="14" viewBox="0 0 14 14" stroke="#686868" strokeWidth="1.2">
    <rect x="1.5" y="1.5" width="4" height="4" rx="1" />
    <rect x="8.5" y="1.5" width="4" height="4" rx="1" />
    <rect x="1.5" y="8.5" width="4" height="4" rx="1" />
    <rect x="8.5" y="8.5" width="4" height="4" rx="1" />
  </svg>
);

export const Up = () => (
  <svg {...base} width="14" height="14" viewBox="0 0 14 14">
    <path d="M3 8.5L7 4.5l4 4" stroke="#686868" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Warn = () => (
  <svg {...base} width="16" height="16" viewBox="0 0 16 16" stroke="#97480c" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 2L1.8 13h12.4L8 2z" />
    <path d="M8 6.5v3M8 11.4v.1" />
  </svg>
);

export const Close = ({ color = '#686868', size = 20 }: { color?: string; size?: number }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 20 20">
    <path d="M5 5l10 10M15 5L5 15" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const Clock = ({ color = '#686868', size = 16 }: { color?: string; size?: number }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 16 16" stroke={color} strokeWidth="1.3" strokeLinecap="round">
    <circle cx="8" cy="8" r="6.2" />
    <path d="M8 4.6V8l2.2 1.4" />
  </svg>
);
