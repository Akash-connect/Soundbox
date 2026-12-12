'use client';

import { useState } from 'react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import {
  AUTOPAY_APPS,
  PRICING_PLANS,
  type PlanId,
  type UpiAutopayAppId,
  formatINR,
} from '../data/landingData';
import { UpiMiniBadge } from './Icons';

interface PricingSectionProps {
  selectedAutopayApp: UpiAutopayAppId;
  onChangeAutopayApp: (appId: UpiAutopayAppId) => void;
  onSelectPlan: (planId: PlanId) => void;
}

export function PricingSection({
  selectedAutopayApp,
  onChangeAutopayApp,
  onSelectPlan,
}: PricingSectionProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const activeApp =
    AUTOPAY_APPS.find((a) => a.id === selectedAutopayApp) || AUTOPAY_APPS[0];

  return (
    <section id="pricing" className="section">
      <div className="container">
        <div className="pricing-top-split">
          <div>
            <span className="mono-kicker">05 // RADICAL PRICING CLARITY</span>
            <h2 className="section-heading">
              ₹0 today. One honest rate per shop.
            </h2>
            <p className="section-lead">
              Every plan begins with a 24-hour free trial and includes multi-cashier
              counter sync, all 8 voices, and UPI AutoPay flexibility.
            </p>
          </div>

          {/* Clean single AutoPay via payment app dropdown */}
          <div className="autopay-control">
            <div className="autopay-copy">
              <span className="autopay-title">AutoPay via</span>
              <span className="autopay-sub">₹0 today • ₹79/mo starting rate</span>
            </div>

            <div className="autopay-dropdown-wrap">
              <button
                type="button"
                className="autopay-trigger"
                onClick={() => setDropdownOpen((prev) => !prev)}
                aria-expanded={dropdownOpen}
                aria-haspopup="listbox"
              >
                <UpiMiniBadge id={activeApp.id} size={22} />
                <span>{activeApp.label}</span>
                <ChevronDown size={15} />
              </button>

              {dropdownOpen ? (
                <div className="autopay-menu" role="listbox" aria-label="AutoPay via">
                  {AUTOPAY_APPS.map((app) => {
                    const active = app.id === selectedAutopayApp;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`autopay-menu-item ${active ? 'is-selected' : ''}`}
                        onClick={() => {
                          onChangeAutopayApp(app.id);
                          setDropdownOpen(false);
                        }}
                      >
                        <UpiMiniBadge id={app.id} size={24} />
                        <div className="autopay-menu-copy">
                          <span className="autopay-menu-label">{app.label}</span>
                          <span className="autopay-menu-sub">{app.subtitle}</span>
                        </div>
                        {active ? <Check size={14} className="icon-purple" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="plans-grid">
          {PRICING_PLANS.map((plan) => (
            <article
              key={plan.id}
              className={`plan-card ${plan.featured ? 'is-featured' : ''}`}
            >
              <div className="plan-card-head">
                <div className="plan-title-row">
                  <h3 className="plan-title">{plan.name}</h3>
                  {plan.badge ? (
                    <span className={`plan-badge ${plan.featured ? 'is-plum' : ''}`}>
                      {plan.badge}
                    </span>
                  ) : null}
                </div>
                <p className="plan-sub">{plan.subtitle}</p>

                <div className="plan-price-block">
                  <span className="plan-amount">{formatINR(plan.price)}</span>
                  <span className="plan-period">{plan.period}</span>
                </div>
                <div className="plan-effective">{plan.effectiveNote}</div>
              </div>

              <ul className="plan-features">
                {plan.features.map((f) => (
                  <li key={f}>
                    <Check size={14} className="icon-mint" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <div className="plan-footer">
                <button
                  type="button"
                  onClick={() => onSelectPlan(plan.id)}
                  className={`btn btn-lg plan-btn ${
                    plan.featured ? 'btn-primary' : 'btn-ink'
                  }`}
                >
                  <span>Start 1-Day Trial at ₹0</span>
                  <ArrowRight size={15} />
                </button>
                <div className="plan-trial-caption">{plan.trialLabel}</div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
