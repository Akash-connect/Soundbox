'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { APP_STORE_URL, PLAY_STORE_URL } from '../data/landingData';
import { AppleStoreIcon, BrandMark, GooglePlayIcon } from './Icons';

interface FooterProps {
  onStartTrial: () => void;
}

export function Footer({ onStartTrial }: FooterProps) {
  return (
    <footer className="colophon-footer">
      <div className="container colophon-top-cta">
        <div>
          <span className="colophon-kicker">READY AT YOUR COUNTER</span>
          <h2 className="colophon-heading">
            Hear every rupee aloud in 30 seconds.
          </h2>
          <p className="colophon-sub">
            Start at ₹0 today. Pair your existing shop QR and sync every cashier
            phone with zero hardware rentals.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartTrial}
          className="btn btn-primary btn-lg"
        >
          <span>Start 1-Day Trial at ₹0</span>
          <ArrowRight size={17} />
        </button>
      </div>

      <div className="container colophon-grid">
        <div className="colophon-brand">
          <div className="brand-lockup">
            <BrandMark size={30} />
            <div className="brand-text-col">
              <span className="brand-wordmark light">BOL PAISA</span>
              <span className="brand-sub dark">ACOUSTIC UPI LEDGER</span>
            </div>
          </div>
          <p className="colophon-desc">
            Zero-hardware UPI voice payment alerts &amp; synchronized shop
            accounting for Indian merchants.
          </p>
          <div className="store-badges-row" aria-label="Download mobile apps">
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="store-badge"
            >
              <GooglePlayIcon size={20} />
              <div className="store-badge-copy">
                <span className="store-badge-kicker">GET IT ON</span>
                <span className="store-badge-name">Google Play</span>
              </div>
            </a>
            <a
              href={APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="store-badge"
            >
              <AppleStoreIcon size={20} />
              <div className="store-badge-copy">
                <span className="store-badge-kicker">Download on the</span>
                <span className="store-badge-name">App Store</span>
              </div>
            </a>
          </div>
        </div>

        <div className="colophon-col">
          <h4>PRODUCT</h4>
          <a href="#console">Acoustic Console</a>
          <a href="#architecture">Counter Architecture</a>
          <a href="#voice-lab">Regional Voice Lab</a>
          <a href="#ledger">Live Shop Ledger</a>
          <a href="#pricing">Pricing Plans</a>
          <Link href="/admin">Admin Console</Link>
        </div>

        <div className="colophon-col">
          <h4>LANGUAGES</h4>
          <span>English (India) &amp; Hindi</span>
          <span>Marathi &amp; Gujarati</span>
          <span>Tamil &amp; Telugu</span>
          <span>Kannada &amp; Bengali</span>
        </div>

        <div className="colophon-col">
          <h4>LEGAL &amp; SUPPORT</h4>
          <Link href="/privacy-policy">Privacy Policy</Link>
          <Link href="/delete-account">Account Deletion</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/refund-policy">Refund Policy</Link>
          <Link href="/contact">Contact &amp; Support</Link>
        </div>
      </div>

      <div className="container colophon-bottom">
        <span>© {new Date().getFullYear()} BOL PAISA. Engineered for Indian counters.</span>
        <div className="colophon-bottom-links">
          <Link href="/privacy-policy" className="colophon-legal-link">
            Privacy Policy
          </Link>
          <span>•</span>
          <Link href="/delete-account" className="colophon-legal-link">
            Delete Account
          </Link>
          <span>•</span>
          <Link href="/terms" className="colophon-legal-link">
            Terms
          </Link>
          <span>•</span>
          <Link href="/refund-policy" className="colophon-legal-link">
            Refunds
          </Link>
          <span>•</span>
          <Link href="/contact" className="colophon-legal-link">
            Contact
          </Link>
        </div>
      </div>
    </footer>
  );
}
