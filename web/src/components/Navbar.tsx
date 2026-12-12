'use client';

import { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BrandMark } from './Icons';

interface NavbarProps {
  onStartTrial: () => void;
}

const NAV_LINKS = [
  { href: '#console', label: 'Console' },
  { href: '#architecture', label: 'Architecture' },
  { href: '#voice-lab', label: 'Voice Lab' },
  { href: '#ledger', label: 'Ledger' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faqs', label: 'FAQs' },
];

export function Navbar({ onStartTrial }: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="site-header">
      {/* Editorial System Status Strip */}
      <div className="ticker-strip">
        <div className="container ticker-inner">
          <div className="ticker-items">
            <span>BOL PAISA OS</span>
            <span className="ticker-sep">/</span>
            <span>ZERO HARDWARE COST</span>
            <span className="ticker-sep">/</span>
            <span>30+ UPI APPS &amp; BANK SMS</span>
            <span className="ticker-sep">/</span>
            <span>8 REGIONAL VOICES</span>
          </div>
          <div className="ticker-status">
            <span className="status-pulse" />
            <span>COUNTER SYNC: OPERATIONAL</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Row */}
      <div className="nav-bar">
        <div className="container nav-inner">
          <a href="#console" className="brand-lockup">
            <BrandMark size={34} />
            <div className="brand-text-col">
              <span className="brand-wordmark">BOL PAISA</span>
              <span className="brand-sub">ACOUSTIC UPI LEDGER</span>
            </div>
          </a>

          <nav className="nav-links" aria-label="Primary navigation">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="nav-link">
                {link.label}
              </a>
            ))}
          </nav>

          <div className="nav-actions">
            <button
              type="button"
              onClick={onStartTrial}
              className="btn btn-ink btn-sm"
            >
              <span>Start ₹0 Trial</span>
              <ArrowRight size={14} />
            </button>

            <button
              type="button"
              className="nav-mobile-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </div>
        </div>
      </div>

      {menuOpen ? (
        <div className="mobile-drawer">
          <div className="container mobile-drawer-inner">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="mobile-drawer-link"
                onClick={() => setMenuOpen(false)}
              >
                {link.label}
              </a>
            ))}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartTrial();
              }}
              className="btn btn-primary btn-md"
              style={{ marginTop: 8, width: '100%' }}
            >
              <span>Start 1-Day Trial at ₹0</span>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}
