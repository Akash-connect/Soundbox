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
