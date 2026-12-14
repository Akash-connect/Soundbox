import type { CSSProperties } from 'react';
import type { UpiAutopayAppId } from '../data/landingData';

/**
 * Custom BOL PAISA emblem combining an acoustic resonance ring with the Rupee mark.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id="bolpaisaLogoGrad"
          x1="4"
          y1="4"
          x2="60"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6D28D9" />
          <stop offset="55%" stopColor="#5F259F" />
          <stop offset="100%" stopColor="#3E1470" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#bolpaisaLogoGrad)" />
      {/* Acoustic arc rings */}
      <path
        d="M44 21.5a15 15 0 0 1 0 21"
        stroke="#DDD6FE"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M50 16a22.5 22.5 0 0 1 0 32"
        stroke="#A78BFA"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.78"
      />
      {/* Clean Rupee Glyph */}
      <path
        d="M17 20h17M17 27.5h17M20 20c5.2 0 8.5 2.7 8.5 7.5 0 4.8-3.3 7.8-8.5 7.8h-2.5L31 46"
        stroke="#FFFFFF"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const APP_STYLES: Record<UpiAutopayAppId, { bg: string; fg: string; label: string }> = {
  paytm: { bg: '#E6F8FE', fg: '#0095D9', label: 'Ptm' },
  phonepe: { bg: '#F4EEFC', fg: '#5F259F', label: 'पे' },
  gpay: { bg: '#EBF3FE', fg: '#1A73E8', label: 'G' },
  upi: { bg: '#ECFDF5', fg: '#0E9F6E', label: '₹' },
};

export function UpiMiniBadge({
  id,
  size = 24,
}: {
  id: UpiAutopayAppId;
  size?: number;
}) {
  const token = APP_STYLES[id] || APP_STYLES.upi;
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.3),
    backgroundColor: token.bg,
    color: token.fg,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 800,
    fontSize: Math.max(10, Math.round(size * 0.42)),
    flexShrink: 0,
  };
  return <span style={style}>{token.label}</span>;
}

export function GooglePlayIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        d="M3.61 1.814L13.793 12 3.61 22.186a1.75 1.75 0 0 1-.46-.186 1.76 1.76 0 0 1-.88-1.52V3.52c0-.64.34-1.21.88-1.52.14-.08.3-.14.46-.186z"
        fill="#00D2FF"
      />
      <path
        d="M17.213 8.58L13.793 12 3.61 1.814c.39-.1.81-.04 1.18.17l12.423 6.596z"
        fill="#00F076"
      />
      <path
        d="M17.213 15.42L4.79 22.016a1.76 1.76 0 0 1-1.18.17L13.793 12l3.42 3.42z"
        fill="#F63449"
      />
      <path
        d="M21.02 10.67c.98.55.98 2.11 0 2.66l-3.807 2.09L13.793 12l3.42-3.42 3.807 2.09z"
        fill="#FFC900"
      />
    </svg>
  );
}

export function AppleStoreIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}
