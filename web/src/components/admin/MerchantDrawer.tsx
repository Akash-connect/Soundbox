'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AdminMerchantDetail } from '@/lib/adminData';

interface MerchantDrawerProps {
  merchantId: string | null;
  onClose: () => void;
  onMutated: () => Promise<void>;
}

function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function MerchantDrawer({
  merchantId,
  onClose,
  onMutated,
}: MerchantDrawerProps) {
  const [detail, setDetail] = useState<AdminMerchantDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'subscription' | 'invoices' | 'devices' | 'upi'>(
    'subscription'
  );

  useEffect(() => {
    if (!merchantId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTab('subscription');

    fetch(`/api/admin/merchants/${encodeURIComponent(merchantId)}`)
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Failed to load merchant detail');
        }
        return (await res.json()) as AdminMerchantDetail;
      })
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Load error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [merchantId]);

  useEffect(() => {
    if (!merchantId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [merchantId, onClose]);

  if (!merchantId) return null;

  const runAction = async (
    action: 'extend_trial' | 'activate_plan' | 'cancel_subscription' | 'expire_now',
    planId?: 'monthly' | 'quarterly' | 'annual'
  ) => {
    setBusyAction(planId ? `${action}_${planId}` : action);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/merchants/${encodeURIComponent(merchantId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, planId }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        detail?: AdminMerchantDetail;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Action failed');
      }
      if (data.detail) {
        setDetail(data.detail);
      }
      await onMutated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusyAction(`revoke_${deviceId}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/devices/${encodeURIComponent(deviceId)}/revoke`,
        { method: 'POST' }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not revoke device');
      }
      const reloadRes = await fetch(
        `/api/admin/merchants/${encodeURIComponent(merchantId)}`
      );
      if (reloadRes.ok) {
        setDetail((await reloadRes.json()) as AdminMerchantDetail);
      }
      await onMutated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Revoke failed');
    } finally {
      setBusyAction(null);
    }
  };

  const m = detail?.merchant;

  return (
    <div
      className="adm-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <aside className="adm-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="adm-drawer-head">
          <div>
            <div className="adm-drawer-title-row">
              <h2 className="adm-drawer-title">
                {m ? m.businessName : 'Loading shop...'}
              </h2>
              {m ? (
                <span className={`adm-pill ${m.subscription.status}`}>
                  {m.subscription.status === 'none'
                    ? 'NO PLAN'
                    : m.subscription.status.toUpperCase()}
                </span>
              ) : null}
            </div>
            <div className="adm-drawer-id">
              {m
                ? `${m.merchantId}${m.pairingCode ? ` • Code ${m.pairingCode}` : ''}`
                : merchantId}
            </div>
          </div>

          <button
            type="button"
            className="adm-drawer-close"
            onClick={onClose}
            aria-label="Close merchant detail drawer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="adm-drawer-body">
          {loading ? (
            <div className="adm-empty">Loading shop telemetry...</div>
          ) : error && !m ? (
            <div className="adm-empty" style={{ color: '#dc2626' }}>
              {error}
            </div>
          ) : m && detail ? (
            <>
              <div className="adm-drawer-metrics">
                <div className="adm-dm-cell">
                  <span className="adm-dm-label">PLAN</span>
                  <span className="adm-dm-val">
                    {m.subscription.planId === 'none'
                      ? 'NO PLAN'
                      : m.subscription.planId.toUpperCase()}
                  </span>
                </div>
                <div className="adm-dm-cell">
                  <span className="adm-dm-label">UPI VOLUME</span>
                  <span className="adm-dm-val">{formatINR(m.txVolume)}</span>
                </div>
                <div className="adm-dm-cell">
                  <span className="adm-dm-label">SUB LTV</span>
                  <span className="adm-dm-val">
                    {formatINR(m.subscription.ltvAmount)}
                  </span>
                </div>
              </div>

              <div className="adm-drawer-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'subscription'}
                  onClick={() => setTab('subscription')}
                  className={`adm-d-tab ${tab === 'subscription' ? 'is-active' : ''}`}
                >
                  Subscription
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'invoices'}
                  onClick={() => setTab('invoices')}
                  className={`adm-d-tab ${tab === 'invoices' ? 'is-active' : ''}`}
                >
                  Invoices ({detail.invoices.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'devices'}
                  onClick={() => setTab('devices')}
                  className={`adm-d-tab ${tab === 'devices' ? 'is-active' : ''}`}
                >
                  Devices ({detail.devices.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'upi'}
                  onClick={() => setTab('upi')}
                  className={`adm-d-tab ${tab === 'upi' ? 'is-active' : ''}`}
                >
                  UPI ({detail.transactions.length})
                </button>
              </div>

              {tab === 'subscription' ? (
                <div className="adm-kv-list">
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Owner Mobile</span>
                    <span className="adm-kv-val mono">
                      {m.ownerPhone || 'QR-linked only'}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Shop UPI VPA</span>
                    <span className="adm-kv-val mono">{m.vpa || '—'}</span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Billing / Method</span>
                    <span className="adm-kv-val">
                      {m.subscription.billingMode || '—'}
                      {m.subscription.preferredMethod ? ` • ${m.subscription.preferredMethod}` : ''}
                      {m.subscription.autopayAppId ? ` (${m.subscription.autopayAppId})` : ''}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Mandate Status</span>
                    <span className="adm-kv-val mono">
                      {m.subscription.mandateStatus || '—'}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Razorpay Sub ID</span>
                    <span className="adm-kv-val mono">
                      {m.subscription.gatewaySubscriptionId || '—'}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Razorpay Payment ID</span>
                    <span className="adm-kv-val mono">
                      {m.subscription.gatewayPaymentId || '—'}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Trial Window</span>
                    <span className="adm-kv-val">
                      {formatDate(m.subscription.trialStartedAt)} →{' '}
                      {formatDate(m.subscription.trialEndsAt)}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Current Period End</span>
                    <span className="adm-kv-val">
                      {formatDate(m.subscription.currentPeriodEnd)}
                    </span>
                  </div>
                  <div className="adm-kv-row">
                    <span className="adm-kv-key">Voice Language</span>
                    <span className="adm-kv-val mono">{m.language}</span>
                  </div>
                </div>
              ) : null}

              {tab === 'invoices' ? (
                detail.invoices.length === 0 ? (
                  <div className="adm-empty">No subscription invoices recorded yet.</div>
                ) : (
                  <div className="adm-drawer-list">
                    {detail.invoices.map((inv) => (
                      <div key={inv.id} className="adm-drawer-item">
                        <div>
                          <div className="adm-primary-cell">{inv.title}</div>
                          <div className="adm-sub-cell">
                            {inv.paymentMethod} • {formatDate(inv.createdAt)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className="adm-mono-cell">
                            {formatINR(inv.amount)}
                          </div>
                          <span className={`adm-pill ${inv.status.toLowerCase()}`}>
                            {inv.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : null}

              {tab === 'devices' ? (
                detail.devices.length === 0 ? (
                  <div className="adm-empty">No paired devices found.</div>
                ) : (
                  <div className="adm-drawer-list">
                    {detail.devices.map((dev) => (
                      <div key={dev.deviceId} className="adm-drawer-item">
                        <div>
                          <div className="adm-primary-cell">
                            {dev.deviceName}{' '}
                            <span style={{ color: '#787189', fontWeight: 500 }}>
                              ({dev.role})
                            </span>
                          </div>
                          <div className="adm-sub-cell">
                            {dev.cashierPhone ? `${dev.cashierPhone} • ` : ''}
                            Last seen {formatDate(dev.lastSeenAt)}
                          </div>
                        </div>
                        {dev.revoked ? (
                          <span className="adm-pill revoked">REVOKED</span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction === `revoke_${dev.deviceId}`}
                            onClick={() => void handleRevokeDevice(dev.deviceId)}
                            className="adm-revoke-btn"
                          >
                            {busyAction === `revoke_${dev.deviceId}`
                              ? 'Revoking...'
                              : 'Revoke'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : null}

              {tab === 'upi' ? (
                detail.transactions.length === 0 ? (
                  <div className="adm-empty">No UPI payments ingested yet.</div>
                ) : (
                  <div className="adm-drawer-list">
                    {detail.transactions.map((tx) => (
                      <div key={tx.id} className="adm-drawer-item">
                        <div>
                          <div className="adm-primary-cell">{tx.payerName}</div>
                          <div className="adm-sub-cell">
                            {tx.appName} • {tx.utr} • {formatDate(tx.createdAt)}
                          </div>
                        </div>
                        <div className="adm-mono-cell" style={{ color: '#0e9f6e' }}>
                          +{formatINR(tx.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : null}
            </>
          ) : null}

          {error && m ? (
            <div style={{ fontSize: 12.5, color: '#dc2626', fontWeight: 600 }}>
              {error}
            </div>
          ) : null}
        </div>

        {m ? (
          <div className="adm-drawer-foot">
            <div className="adm-dm-label">SUBSCRIPTION CONTROLS</div>
            <div className="adm-drawer-actions">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('extend_trial')}
                className="adm-action-btn"
              >
                +24h Trial
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('activate_plan', 'monthly')}
                className="adm-action-btn is-primary"
              >
                Activate Monthly (₹79)
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('activate_plan', 'annual')}
                className="adm-action-btn"
              >
                Activate Annual (₹599)
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void runAction('cancel_subscription')}
                className="adm-action-btn is-danger"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
