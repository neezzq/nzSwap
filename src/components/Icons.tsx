import type { SVGProps } from 'react';
import type { Market } from '../../shared/types.ts';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 20, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconSliders = (p: P) => (
  <Svg {...p}>
    <path d="M4 8h10M18 8h2M4 16h2M10 16h10" />
    <circle cx="16" cy="8" r="2" />
    <circle cx="8" cy="16" r="2" />
  </Svg>
);
export const IconSearch = (p: P) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Svg>
);
export const IconCopy = (p: P) => (
  <Svg {...p}>
    <rect x="8" y="8" width="12" height="12" rx="3" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Svg>
);
export const IconChevron = (p: P) => (
  <Svg {...p}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);
export const IconChevronRight = (p: P) => (
  <Svg {...p}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);
export const IconSort = (p: P) => (
  <Svg {...p}>
    <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
  </Svg>
);
export const IconArrowUp = (p: P) => (
  <Svg {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Svg>
);
export const IconGrid = (p: P) => (
  <Svg {...p} fill="currentColor" stroke="none">
    {[4, 10, 16].flatMap((y) => [4, 10, 16].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" rx="1" />))}
  </Svg>
);
export const IconList = (p: P) => (
  <Svg {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);
export const IconGear = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Svg>
);
export const IconClose = (p: P) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </Svg>
);
export const IconTag = (p: P) => (
  <Svg {...p}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </Svg>
);
export const IconDollar = (p: P) => (
  <Svg {...p}>
    <path d="M12 3v18M16.5 7.5c-.8-1.2-2.4-2-4.5-2-2.5 0-4 1.3-4 3s1.5 2.5 4 3 4 1.4 4 3.2-1.6 3.3-4 3.3c-2.2 0-3.9-.9-4.6-2.3" />
  </Svg>
);
export const IconCoins = (p: P) => (
  <Svg {...p}>
    <ellipse cx="12" cy="6" rx="7" ry="3" />
    <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
  </Svg>
);
export const IconHammer = (p: P) => (
  <Svg {...p}>
    <path d="m14 7 3-3 4 4-3 3M14 7l-9.5 9.5a1.4 1.4 0 0 0 0 2l1 1a1.4 1.4 0 0 0 2 0L17 10M14 7l3 3" />
  </Svg>
);
export const IconFlame = (p: P) => (
  <Svg {...p}>
    <path d="M12 21c-3.9 0-7-2.7-7-6.5 0-3.4 2.4-5.4 3.6-7.5.5 1.5 1.4 2.6 2.4 3 0-3 1.5-5.7 4-7 .2 3 1.7 4.6 3 6.3 1 1.3 1 2.7 1 4.2C19 18.3 15.9 21 12 21z" />
  </Svg>
);
export const IconHalf = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4v16a8 8 0 0 0 0-16z" fill="currentColor" />
  </Svg>
);
export const IconComment = (p: P) => (
  <Svg {...p}>
    <path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.4A8 8 0 1 1 21 12z" />
  </Svg>
);
export const IconMoon = (p: P) => (
  <Svg {...p}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
  </Svg>
);
export const IconSun = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Svg>
);
export const IconLayers = (p: P) => (
  <Svg {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M4 16V6a2 2 0 0 1 2-2h10" />
  </Svg>
);
export const IconStar = (p: P) => (
  <Svg {...p}>
    <path d="m12 3 2.8 5.6 6.2.9-4.5 4.4 1 6.1L12 17.1 6.5 20l1-6.1L3 9.5l6.2-.9z" />
  </Svg>
);
export const IconLink = (p: P) => (
  <Svg {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);
export const IconUser = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Svg>
);
export const IconGlobe = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" />
  </Svg>
);
export const IconPause = (p: P) => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M10 9v6M14 9v6" />
  </Svg>
);
export const IconUpgrade = (p: P) => (
  <Svg {...p} fill="currentColor" stroke="none">
    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.5 5 5h-3.2V17h-3.6v-5.5H7z" />
  </Svg>
);
export const IconExternal = (p: P) => (
  <Svg {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}>
    <path d="m5 12 5 5 9-10" />
  </Svg>
);

/** TON mark (simplified). */
export const TonIcon = ({ size = 14, ...rest }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
    <path
      d="M5.6 4h12.8c1.6 0 2.6 1.8 1.8 3.2l-7.3 12.6a1 1 0 0 1-1.8 0L3.8 7.2C3 5.8 4 4 5.6 4zm5.3 2.3H6c-.3 0-.5.4-.4.7l5.3 9.2zm2.2 0v9.9l5.3-9.2c.2-.3 0-.7-.4-.7z"
      fill="currentColor"
    />
  </svg>
);

export const UsdtIcon = ({ size = 16, ...rest }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
    <circle cx="12" cy="12" r="11" fill="#26a17b" />
    <path d="M13.2 10.6V8.9h3.6V6.6H7.2v2.3h3.6v1.7c-2.9.1-5.1.7-5.1 1.4s2.2 1.3 5.1 1.4v5h2.4v-5c2.9-.1 5-.7 5-1.4s-2.1-1.3-5-1.4zm0 2.4c-.1 0-.5 0-1.2 0-.6 0-1 0-1.2 0-2.6-.1-4.5-.5-4.5-1s1.9-.9 4.5-1v1.8h2.4V12c2.6.1 4.5.5 4.5 1s-1.9.9-4.5 1z" fill="#fff" />
  </svg>
);

export const StarIcon = ({ size = 16, ...rest }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
    <path d="m12 2 3 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.1l-6.2 3.5 1.4-6.8-5.1-4.7 6.9-.8z" fill="#f5b70a" />
  </svg>
);

/** mark: the letters on the badge, when the label's first letter is taken. */
const MARKET_STYLE: Record<Market, { bg: string; fg: string; label: string; mark?: string }> = {
  telegram: { bg: '#2aabee', fg: '#fff', label: 'Telegram' },
  portals: { bg: '#15171c', fg: '#e8e8e8', label: 'Portals' },
  tonnel: { bg: '#1e2a12', fg: '#c6e36b', label: 'Tonnel' },
  getgems: { bg: '#2f63ff', fg: '#fff', label: 'Getgems' },
  mrkt: { bg: '#ffd21f', fg: '#111', label: 'MRKT' },
  marketapp: { bg: '#7b5cff', fg: '#fff', label: 'MarketApp', mark: 'MA' },
  fragment: { bg: '#1c93e3', fg: '#fff', label: 'Fragment' },
};

export const marketLabel = (m: Market) => MARKET_STYLE[m].label;

/** Small round marketplace badge (a letter mark, not the brand logo). */
export function MarketIcon({ market, size = 18 }: { market: Market; size?: number }) {
  const s = MARKET_STYLE[market];
  if (market === 'telegram') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label={s.label}>
        <circle cx="12" cy="12" r="12" fill={s.bg} />
        <path d="m5.5 11.7 11-4.3c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.2-4.7c.2-.2 0-.3-.3-.1L8.3 13l-2.8-.9c-.6-.2-.6-.6 0-.4z" fill="#fff" />
      </svg>
    );
  }
  return (
    <span
      className="market-icon"
      style={{ width: size, height: size, background: s.bg, color: s.fg, fontSize: size * (s.mark ? 0.4 : 0.55) }}
      aria-label={s.label}
      title={s.label}
    >
      {s.mark ?? s.label[0]}
    </span>
  );
}
