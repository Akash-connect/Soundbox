'use client';

import { ArrowRight } from 'lucide-react';
import { BrandMark } from './Icons';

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
        </div>

        <div className="colophon-col">
          <h4>PRODUCT</h4>
          <a href="#console">Acoustic Console</a>
          <a href="#architecture">Counter Architecture</a>
          <a href="#voice-lab">Regional Voice Lab</a>
          <a href="#ledger">Live Shop Ledger</a>
          <a href="#pricing">Pricing Plans</a>
        </div>

        <div className="colophon-col">
          <h4>LANGUAGES</h4>
          <span>English (India) &amp; Hindi</span>
          <span>Marathi &amp; Gujarati</span>
          <span>Tamil &amp; Telugu</span>
          <span>Kannada &amp; Bengali</span>
        </div>

        <div className="colophon-col">
          <h4>SECURITY POSTURE</h4>
          <span>Read-only local notification parse</span>
          <span>Zero bank password or UPI PIN</span>
          <span>UTR-locked deduplication</span>
          <span>Razorpay AutoPay • 1-tap cancel</span>
        </div>
      </div>

      <div className="container colophon-bottom">
        <span>© {new Date().getFullYear()} BOL PAISA. Engineered for Indian counters.</span>
        <span>
          Compatible with PhonePe, Google Pay, Paytm, BHIM, BharatQR &amp; 30+ apps.
        </span>
      </div>
    </footer>
  );
}
