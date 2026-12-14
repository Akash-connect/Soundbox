import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandMark } from './Icons';

export type LegalPageId =
  | 'privacy-policy'
  | 'delete-account'
  | 'terms'
  | 'refund-policy'
  | 'contact';

const LEGAL_NAV: Array<{ id: LegalPageId; href: string; label: string }> = [
  { id: 'privacy-policy', href: '/privacy-policy', label: 'Privacy Policy' },
  { id: 'delete-account', href: '/delete-account', label: 'Account Deletion' },
  { id: 'terms', href: '/terms', label: 'Terms of Service' },
  { id: 'refund-policy', href: '/refund-policy', label: 'Refund Policy' },
  { id: 'contact', href: '/contact', label: 'Contact & Support' },
];

interface LegalShellProps {
  activePage: LegalPageId;
  kicker: string;
  title: string;
  meta: React.ReactNode;
  intro: string;
  children: React.ReactNode;
}

export function LegalShell({
  activePage,
  kicker,
  title,
  meta,
  intro,
  children,
}: LegalShellProps) {
  return (
    <div className="legal-page">
      <header className="legal-topbar">
        <div className="container legal-topbar-inner">
          <Link href="/" className="brand-lockup">
            <BrandMark size={30} />
            <div className="brand-text-col">
              <span className="brand-wordmark">BOL PAISA</span>
              <span className="brand-sub">TRUST &amp; PLAY COMPLIANCE</span>
            </div>
          </Link>

          <Link href="/" className="btn btn-outline btn-sm">
            <ArrowLeft size={14} />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="container legal-main">
        <nav className="legal-nav-pills" aria-label="Compliance & legal pages">
          {LEGAL_NAV.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              className={`legal-nav-pill ${activePage === item.id ? 'is-active' : ''}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <article className="legal-card">
          <div className="legal-header">
            <div className="legal-kicker">
              <ShieldCheck size={14} />
              <span>{kicker}</span>
            </div>
            <h1 className="legal-title">{title}</h1>
            <div className="legal-meta">{meta}</div>
            <p className="legal-intro">{intro}</p>
          </div>

          {children}
        </article>
      </main>
    </div>
  );
}
