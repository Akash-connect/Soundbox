'use client';

import { useState } from 'react';
import { MERCHANT_ENVIRONMENTS, MERCHANT_FAQS } from '../data/landingData';

export function FaqSection() {
  const [openIdx, setOpenIdx] = useState<number>(0);

  return (
    <section id="faqs" className="section section-surface">
      <div className="container">
        {/* Clean Shop Environments Typographic Strip (No tacky emojis) */}
        <div className="environments-block">
          <div className="environments-label">DEPLOYED ACROSS INDIAN RETAIL</div>
          <div className="environments-grid">
            {MERCHANT_ENVIRONMENTS.map((env) => (
              <div key={env.name} className="env-cell">
                <span className="env-name">{env.name}</span>
                <span className="env-metric">{env.metric}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="faq-split-layout">
          <div>
            <span className="mono-kicker">06 // COMMON QUESTIONS</span>
            <h2 className="section-heading">
              Clear answers before you install.
            </h2>
            <p className="section-lead">
              Everything merchants verify before replacing their rented soundbox
              with BOL PAISA.
            </p>
          </div>

          <div className="faq-editorial-list">
            {MERCHANT_FAQS.map((item, idx) => {
              const isOpen = openIdx === idx;
              return (
                <div
                  key={item.num}
                  className={`faq-row ${isOpen ? 'is-open' : ''}`}
                >
                  <button
                    type="button"
                    className="faq-btn"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIdx(isOpen ? -1 : idx)}
                  >
                    <span className="faq-num">{item.num}</span>
                    <span className="faq-q">{item.question}</span>
                    <span className="faq-plus" aria-hidden="true">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen ? (
                    <div className="faq-ans">
                      <p>{item.answer}</p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
