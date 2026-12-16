'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { BrandMark } from '@/components/Icons';

interface AdminLoginCardProps {
  onSuccess: () => void;
}

export function AdminLoginCard({ onSuccess }: AdminLoginCardProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Enter your admin passcode');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Invalid passcode');
        return;
      }
      onSuccess();
    } catch {
      setError('Network error verifying session');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="adm-login-page">
      <div className="adm-login-card">
        <div className="adm-login-head">
          <BrandMark size={34} />
          <div>
            <div className="adm-brand-title">BOL PAISA ADMIN</div>
            <div className="adm-brand-sub">MERCHANT &amp; SUBSCRIPTION OPS</div>
          </div>
        </div>

        <h1 className="adm-login-title">Sign in to console</h1>
        <p className="adm-login-sub">
          Inspect live merchant subscriptions, Razorpay mandates, and counter
          devices.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="adm-login-field">
            <label htmlFor="admin-passcode" className="adm-login-label">
              ADMIN PASSCODE
            </label>
            <div className="adm-login-input-wrap">
              <input
                id="admin-passcode"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter admin passcode"
                autoFocus
                className="adm-login-input"
              />
              <button
                type="button"
                className="adm-login-eye"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide passcode' : 'Show passcode'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error ? <p className="adm-login-err">{error}</p> : null}

          <button
            type="submit"
            disabled={submitting}
            className="btn btn-primary btn-lg"
            style={{ width: '100%', gap: 8 }}
          >
            <Lock size={15} />
            {submitting ? 'Verifying...' : 'Open Admin Console'}
          </button>
        </form>

        <div style={{ marginTop: 18, textAlign: 'center' }}>
          <Link href="/" className="adm-foot-link">
            ← Back to BOL PAISA Landing Page
          </Link>
        </div>
      </div>
    </div>
  );
}
