'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { ANALYTIC_TABS, formatINR } from '../data/landingData';

export function LedgerSection() {
  const [tabId, setTabId] = useState<'today' | 'week' | 'month'>('today');

  const active =
    ANALYTIC_TABS.find((t) => t.id === tabId) || ANALYTIC_TABS[0];

  return (
    <section id="ledger" className="section section-surface">
      <div className="container ledger-split-grid">
        {/* Left: Cashier Single-Flow + Real-Time Bookkeeping Copy */}
        <div className="ledger-copy-col">
          <span className="mono-kicker">04 // REAL-TIME SHOP LEDGER</span>
          <h2 className="section-heading">
            Every rupee counted, every cashier synchronized.
          </h2>
          <p className="section-lead">
            Hardware speakers forget payments the second the battery dies. BOL
            PAISA logs every credit into a clean, exportable dashboard synced
            across Admin and Cashier counters.
          </p>

          {/* Signature Cashier Single-Flow Preview Box */}
          <div className="cashier-preview-box">
            <div className="cashier-preview-header">
              <span>SINGLE-FLOW CASHIER LOGIN</span>
              <span className="synced-pill">
                <Check size={12} /> WebSocket Live
              </span>
            </div>
            <div className="cashier-preview-fields">
              <div className="c-field">
                <span className="c-label">YOUR MOBILE NUMBER</span>
                <div className="c-val">🇮🇳 +91 99887 76655</div>
              </div>
              <div className="c-field">
                <span className="c-label">6-CHAR SHOP PAIRING CODE</span>
                <div className="c-val mono">aj1234</div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Interactive Analytics Console */}
        <div className="analytics-console">
          <div className="analytics-top">
            <div className="analytics-tabs" role="tablist">
              {ANALYTIC_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={t.id === tabId}
                  onClick={() => setTabId(t.id)}
                  className={`a-tab ${t.id === tabId ? 'is-active' : ''}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="analytics-delta">{active.deltaLabel}</span>
          </div>

          <div className="analytics-total-block">
            <span className="analytics-sublabel">COLLECTED TOTAL</span>
            <div className="analytics-amount">{formatINR(active.headlineAmount)}</div>
            <span className="analytics-count">{active.txCountLabel}</span>
          </div>

          {/* Minimal Tactile Bar Chart */}
          <div className="mini-bar-chart" aria-label="Collection distribution">
            {active.bars.map((bar) => (
              <div key={bar.label} className="bar-col">
                <div className="bar-track">
                  <div
                    className="bar-fill"
                    style={{ height: `${bar.pct}%` }}
                  />
                </div>
                <span className="bar-label">{bar.label}</span>
              </div>
            ))}
          </div>

          {/* Channel Share Breakdown */}
          <div className="share-list">
            {active.appShares.map((s) => (
              <div key={s.app} className="share-row">
                <div className="share-meta">
                  <span className="share-app">{s.app}</span>
                  <span className="share-amt">
                    {s.amount} ({s.pct}%)
                  </span>
                </div>
                <div className="share-track">
                  <div
                    className="share-fill"
                    style={{ width: `${s.pct}%`, backgroundColor: s.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
