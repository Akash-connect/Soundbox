'use client';

import { useState } from 'react';
import { Lock, Radio, Users, Volume2, Check, Minus } from 'lucide-react';
import { BENCHMARK_ROWS, formatINR } from '../data/landingData';

const HARDWARE_SETUP = 249;
const HARDWARE_MONTHLY = 147;
const BOL_PAISA_YEARLY = 599;

export function ArchitectureSection() {
  const [desks, setDesks] = useState<number>(2);

  const physicalYearCost = desks * (HARDWARE_SETUP + HARDWARE_MONTHLY * 12);
  const annualSavings = Math.max(0, physicalYearCost - BOL_PAISA_YEARLY);

  return (
    <section id="architecture" className="section section-surface">
      <div className="container">
        <div className="editorial-section-head">
          <div>
            <span className="mono-kicker">02 // COUNTER ARCHITECTURE</span>
            <h2 className="section-heading">
              Engineered for noisy Indian counters, not quiet desks.
            </h2>
          </div>
          <p className="section-lead">
            Physical soundboxes lock you into single-app rentals and brittle eSIMs.
            BOL PAISA turns phones you already own into a synchronized acoustic ledger.
          </p>
        </div>

        {/* Asymmetric Editorial Bento Grid */}
        <div className="editorial-bento">
          {/* Cell A: Dark Plum Wide Feature */}
          <article className="bento-cell bento-wide bento-plum">
            <div className="bento-meta-row">
              <span className="bento-index">SYS.A</span>
              <span className="bento-tag-dark">ANTI-FRAUD CORE</span>
            </div>
            <h3 className="bento-title-light">
              Stops fake payment screenshots with UTR-locked announcement.
            </h3>
            <p className="bento-desc-light">
              BOL PAISA parses PhonePe, GPay, Paytm, BHIM &amp; Bank SMS
              credits directly from incoming notifications, extracts the 12-digit
              UTR reference, and collapses companion duplicates—so every credit is
              verified aloud before your customer steps away.
            </p>
            <div className="bento-terminal-strip">
              <span>DEDUP_RULE: SAME_AMOUNT + SAME_VPA + UTR_MATCH</span>
              <span className="mint-text">0 DOUBLE ALERTS</span>
            </div>
          </article>

          {/* Cell B: Metric / Lock Screen Survival */}
          <article className="bento-cell bento-lavender">
            <div className="bento-meta-row">
              <span className="bento-index">SYS.B</span>
              <Lock size={16} className="icon-purple" />
            </div>
            <div className="bento-big-stat">24×7</div>
            <h3 className="bento-title">Lock-Screen Background Audio</h3>
            <p className="bento-desc">
              Persistent Android Foreground Service listens cleanly even when
              the phone display sleeps or another app is open.
            </p>
          </article>

          {/* Cell C: Multi-Cashier Sync */}
          <article className="bento-cell bento-mint">
            <div className="bento-meta-row">
              <span className="bento-index">SYS.C</span>
              <Users size={16} className="icon-mint" />
            </div>
            <h3 className="bento-title">One QR. Unlimited Cashiers.</h3>
            <p className="bento-desc">
              Cashiers pair with their own 10-digit mobile number and your
              6-character shop code—zero bank passwords exposed.
            </p>
            <div className="bento-code-line">
              <span>+91 98•••10</span>
              <span>+</span>
              <span className="mono-badge">aj1234</span>
            </div>
          </article>

          {/* Cell D: Volume & Speaker Boost */}
          <article className="bento-cell bento-wide bento-paper">
            <div className="bento-paper-flex">
              <div>
                <div className="bento-meta-row">
                  <span className="bento-index">SYS.D</span>
                  <span className="bento-tag-light">ACOUSTIC OUTPUT</span>
                </div>
                <h3 className="bento-title">
                  Auto-Max Counter Volume &amp; Bluetooth Speaker Ready
                </h3>
                <p className="bento-desc">
                  Automatically raises media volume during billing hours and pairs
                  instantly with any wired or wireless shop speaker when market
                  traffic peaks.
                </p>
              </div>
              <div className="bento-icon-stack">
                <div className="icon-square">
                  <Volume2 size={20} className="icon-purple" />
                </div>
                <div className="icon-square">
                  <Radio size={20} className="icon-mint" />
                </div>
              </div>
            </div>
          </article>
        </div>

        {/* Interactive Counter Savings Calculator + Hardware Benchmark Ledger */}
        <div className="savings-benchmark-wrap">
          <div className="savings-calc-panel">
            <div className="calc-head">
              <div>
                <span className="mono-kicker">SAVINGS SIMULATOR</span>
                <h3 className="calc-heading">
                  Compare against {desks} rented hardware{' '}
                  {desks === 1 ? 'box' : 'boxes'}
                </h3>
              </div>
              <span className="calc-desk-badge">{desks} Counters</span>
            </div>

            <input
              type="range"
              min={1}
              max={8}
              value={desks}
              onChange={(e) => setDesks(Number(e.target.value))}
              aria-label="Number of shop counters"
              className="desk-slider"
            />
            <div className="slider-scale">
              <span>1 Counter</span>
              <span>4 Counters</span>
              <span>8 Counters</span>
            </div>

            <div className="calc-numbers-grid">
              <div>
                <span className="calc-num-label">RENTED BOXES (YEAR 1)</span>
                <div className="calc-num-old">{formatINR(physicalYearCost)}</div>
              </div>
              <div>
                <span className="calc-num-label">BOL PAISA ANNUAL PRO</span>
                <div className="calc-num-bol">{formatINR(BOL_PAISA_YEARLY)}</div>
              </div>
              <div>
                <span className="calc-num-label">YEAR-1 SAVINGS</span>
                <div className="calc-num-save">{formatINR(annualSavings)}</div>
              </div>
            </div>
          </div>

          <div className="ledger-table-card">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Benchmark</th>
                  <th className="col-bol">BOL PAISA</th>
                  <th>Physical Box</th>
                </tr>
              </thead>
              <tbody>
                {BENCHMARK_ROWS.map((row) => (
                  <tr key={row.label}>
                    <td className="row-label">{row.label}</td>
                    <td className="col-bol row-good">
                      <Check size={14} className="icon-mint" />
                      <span>{row.bolPaisa}</span>
                    </td>
                    <td className="row-other">
                      <Minus size={14} />
                      <span>{row.hardware}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
