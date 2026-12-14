'use client';

import React, { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { SUPPORT_EMAIL } from '@/data/landingData';

type DeletionScope = 'full_account' | 'transactions_only';

export function DeleteAccountForm() {
  const [phone, setPhone] = useState('');
  const [vpa, setVpa] = useState('');
  const [scope, setScope] = useState<DeletionScope>('full_account');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Enter your registered 10-digit Indian mobile number.');
      return;
    }
    if (vpa.trim() && !vpa.trim().includes('@')) {
      setError('Enter a valid Shop UPI ID (VPA) or leave the field blank.');
      return;
    }
    if (!confirmed) {
      setError('Confirm that you understand deleted shop records cannot be restored.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/deletion-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: cleanPhone,
          vpa: vpa.trim() || undefined,
          scope,
          reason: reason.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        requestId?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not submit deletion request.');
        return;
      }
      setTicketId(data.requestId || 'DEL-LOGGED');
    } catch {
      setError('Network error submitting request. Use the support email option below.');
    } finally {
      setSubmitting(false);
    }
  };

  if (ticketId) {
    return (
      <div className="legal-form-success">
        <div className="legal-form-success-head">
          <CheckCircle2 size={20} color="#0e9f6e" />
          <strong>Deletion Request Recorded ({ticketId})</strong>
        </div>
        <p>
          Your {scope === 'full_account' ? 'full account & ledger deletion' : 'transaction & push token deletion'}{' '}
          request for <strong>+91 {phone}</strong> has been logged. After ownership
          verification, data removal is completed permanently within 7 business days.
        </p>
        <p style={{ marginTop: 8 }}>
          Need urgent escalation? Email{' '}
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
              `Account Deletion Request ${ticketId} (+91${phone})`
            )}`}
          >
            {SUPPORT_EMAIL}
          </a>{' '}
          with your reference ID.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="legal-form">
      <div className="legal-field-row">
        <div className="legal-field">
          <label htmlFor="del-phone" className="legal-label">
            REGISTERED SHOP MOBILE NUMBER *
          </label>
          <div className="legal-input-wrap">
            <span className="legal-prefix">+91</span>
            <input
              id="del-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                if (error) setError(null);
              }}
              placeholder="10-digit mobile number"
              className="legal-input"
            />
          </div>
        </div>

        <div className="legal-field">
          <label htmlFor="del-vpa" className="legal-label">
            SHOP UPI ID / VPA (OPTIONAL)
          </label>
          <input
            id="del-vpa"
            type="text"
            value={vpa}
            onChange={(e) => {
              setVpa(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. myshop@okaxis"
            className="legal-input-box"
          />
        </div>
      </div>

      <div className="legal-field">
        <label htmlFor="del-scope" className="legal-label">
          DELETION SCOPE
        </label>
        <select
          id="del-scope"
          value={scope}
          onChange={(e) => setScope(e.target.value as DeletionScope)}
          className="legal-input-box"
        >
          <option value="full_account">
            Delete complete merchant account, all devices &amp; transaction history
          </option>
          <option value="transactions_only">
            Delete synced transaction ledger &amp; FCM push tokens only (keep account)
          </option>
        </select>
      </div>

      <div className="legal-field">
        <label htmlFor="del-reason" className="legal-label">
          REASON OR NOTES (OPTIONAL)
        </label>
        <input
          id="del-reason"
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Optional note for our support team"
          className="legal-input-box"
        />
      </div>

      <label className="legal-checkbox-row">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            if (error) setError(null);
          }}
        />
        <span>
          I confirm I am the Shop Admin/device owner and understand permanent deletion
          cannot be undone.
        </span>
      </label>

      {error ? <p className="legal-form-err">{error}</p> : null}

      <button type="submit" disabled={submitting} className="btn btn-primary btn-md">
        {submitting ? 'Submitting Request...' : 'Submit Data Deletion Request'}
      </button>
    </form>
  );
}
