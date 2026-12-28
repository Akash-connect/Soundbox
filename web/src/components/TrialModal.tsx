'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Smartphone, Users, X } from 'lucide-react';
import {
  AUTOPAY_APPS,
  PRICING_PLANS,
  type PlanId,
  type UpiAutopayAppId,
  formatINR,
} from '../data/landingData';
import { UpiMiniBadge } from './Icons';

interface TrialModalProps {
  open: boolean;
  initialPlanId: PlanId;
  initialAutopayApp: UpiAutopayAppId;
  onClose: () => void;
}

type SetupRole = 'admin' | 'cashier';

export function TrialModal({
  open,
  initialPlanId,
  initialAutopayApp,
  onClose,
}: TrialModalProps) {
  const [role, setRole] = useState<SetupRole>('admin');
  const [phone, setPhone] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [planId, setPlanId] = useState<PlanId>(initialPlanId);
  const [autopayApp, setAutopayApp] = useState<UpiAutopayAppId>(initialAutopayApp);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setPlanId(initialPlanId);
  }, [initialPlanId]);

  useEffect(() => {
    setAutopayApp(initialAutopayApp);
  }, [initialAutopayApp]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectedPlan =
    PRICING_PLANS.find((p) => p.id === planId) || PRICING_PLANS[1];
  const selectedApp =
    AUTOPAY_APPS.find((a) => a.id === autopayApp) || AUTOPAY_APPS[0];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Enter your valid 10-digit Indian mobile number.');
      return;
    }
    if (role === 'cashier' && pairingCode.trim().length !== 6) {
      setError('Enter the 6-character shop pairing code from your Admin.');
      return;
    }
    setError(null);
    setSubmitted(true);
  };

  const resetAndClose = () => {
    setSubmitted(false);
    setError(null);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-modal-title"
      onClick={resetAndClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <span className="modal-kicker">GET STARTED ON ANDROID</span>
            <h2 id="trial-modal-title" className="modal-title">
              {submitted ? 'Your counter invite is ready' : 'Start 7-Day Trial at ₹0'}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="modal-close-btn"
            aria-label="Close modal"
          >
            <X size={19} />
          </button>
        </div>

        {submitted ? (
          <div className="modal-success">
            <div className="modal-success-icon">
              <CheckCircle2 size={32} />
            </div>
            <h3>Setup details saved for +91 {phone}</h3>
            <p>
              {role === 'admin'
                ? `Plan queued: ${selectedPlan.name} (₹0 today, then ${formatINR(
                    selectedPlan.price
                  )} via ${selectedApp.label}). Open the BOL PAISA Android app to scan your shop QR and start announcing.`
                : `Cashier counter paired cleanly to code "${pairingCode.toLowerCase()}". Open the BOL PAISA app on your phone and enter this same mobile number + pairing code.`}
            </p>
            <button
              type="button"
              onClick={resetAndClose}
              className="btn btn-primary btn-lg modal-submit"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="modal-form">
            {/* Role Toggle */}
            <div className="modal-role-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={role === 'admin'}
                className={`modal-role-tab ${role === 'admin' ? 'is-active' : ''}`}
                onClick={() => {
                  setRole('admin');
                  setError(null);
                }}
              >
                <Smartphone size={15} />
                <span>Shop Admin</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={role === 'cashier'}
                className={`modal-role-tab ${role === 'cashier' ? 'is-active' : ''}`}
                onClick={() => {
                  setRole('cashier');
                  setError(null);
                }}
              >
                <Users size={15} />
                <span>Cashier Phone</span>
              </button>
            </div>

            {/* Mobile Number Input */}
            <div className="modal-field">
              <label htmlFor="modal-phone-input" className="modal-label">
                YOUR MOBILE NUMBER
              </label>
              <div className="modal-input-box">
                <span className="modal-prefix">🇮🇳 +91</span>
                <input
                  id="modal-phone-input"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                    if (error) setError(null);
                  }}
                  placeholder="Enter your mobile number"
                  className="modal-input"
                />
              </div>
            </div>

            {role === 'cashier' ? (
              <div className="modal-field">
                <label htmlFor="modal-code-input" className="modal-label">
                  6-CHARACTER SHOP PAIRING CODE
                </label>
                <div className="modal-input-box">
                  <input
                    id="modal-code-input"
                    type="text"
                    maxLength={6}
                    value={pairingCode}
                    onChange={(e) => {
                      setPairingCode(
                        e.target.value.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 6)
                      );
                      if (error) setError(null);
                    }}
                    placeholder="e.g. aj1234"
                    className="modal-input mono"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="modal-field">
                  <label htmlFor="modal-plan-select" className="modal-label">
                    PLAN AFTER 7-DAY ₹0 TRIAL
                  </label>
                  <select
                    id="modal-plan-select"
                    value={planId}
                    onChange={(e) => setPlanId(e.target.value as PlanId)}
                    className="modal-select"
                  >
                    {PRICING_PLANS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatINR(p.price)} {p.period}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Clean single AutoPay via payment app dropdown */}
                <div className="modal-field">
                  <label htmlFor="modal-autopay-select" className="modal-label">
                    AUTOPAY VIA
                  </label>
                  <div className="modal-select-wrap">
                    <UpiMiniBadge id={autopayApp} size={22} />
                    <select
                      id="modal-autopay-select"
                      value={autopayApp}
                      onChange={(e) =>
                        setAutopayApp(e.target.value as UpiAutopayAppId)
                      }
                      className="modal-select-bare"
                    >
                      {AUTOPAY_APPS.map((app) => (
                        <option key={app.id} value={app.id}>
                          {app.label} ({app.subtitle})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            {error ? <p className="modal-error">{error}</p> : null}

            <button type="submit" className="btn btn-primary btn-lg modal-submit">
              <span>
                {role === 'admin'
                  ? 'Continue to ₹0 Free Trial'
                  : 'Verify Cashier Pairing'}
              </span>
            </button>
            <p className="modal-footnote">
              ₹0 charged today. Cancel anytime from Settings before your 7-day trial
              ends.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
