'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, LogOut, Menu, RefreshCw, Search } from 'lucide-react';
import { BrandMark } from '@/components/Icons';
import { AdminLoginCard } from './AdminLoginCard';
import { MerchantDrawer } from './MerchantDrawer';
import type {
  AdminDashboardSnapshot,
  AdminPlanId,
  AdminSubscriptionStatus,
} from '@/lib/adminData';

type AdminView = 'overview' | 'merchants' | 'devices';
type StatusFilter = 'all' | AdminSubscriptionStatus;

interface AdminShellProps {
  initialAuthenticated: boolean;
  initialSnapshot: AdminDashboardSnapshot | null;
  initialError?: string | null;
}

const VIEW_LABELS: Record<AdminView, string> = {
  overview: 'Overview',
  merchants: 'Shops & Plans',
  devices: 'Devices',
};

const PLAN_LABELS: Record<AdminPlanId, string> = {
  none: 'No Plan',
  trial: '1-Day Trial',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
};

const STATUS_LABELS: Record<AdminSubscriptionStatus, string> = {
  none: 'No Plan',
  active: 'Active',
  trial: 'Trial',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

function formatCurrency(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatDateShort(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatBillingMode(mode: string | null): string {
  if (mode === 'autopay') return 'AutoPay';
  if (mode === 'one_time') return 'Prepaid';
  if (mode) return mode;
  return '—';
}

function formatPlanWithAmount(planId: AdminPlanId, maxAmount: number): string {
  const base = PLAN_LABELS[planId];
  if (planId === 'monthly' || planId === 'quarterly' || planId === 'annual') {
    return maxAmount > 0 ? `${base} (${formatCurrency(maxAmount)})` : base;
  }
  return base;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  return `"${raw.replace(/"/g, '""')}"`;
}

export function AdminShell({
  initialAuthenticated,
  initialSnapshot,
  initialError = null,
}: AdminShellProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [snapshot, setSnapshot] = useState<AdminDashboardSnapshot | null>(initialSnapshot);
  const [activeView, setActiveView] = useState<AdminView>('overview');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedMerchantId, setSelectedMerchantId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(initialError);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const refreshOverview = useCallback(async () => {
    setRefreshing(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthenticated(false);
        setSnapshot(null);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as AdminDashboardSnapshot & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not load database telemetry.');
      }
      setSnapshot(data);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to refresh telemetry.');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authenticated, sidebarOpen]);

  const handleLoginSuccess = async () => {
    setAuthenticated(true);
    await refreshOverview();
  };

  const handleSignOut = async () => {
    await fetch('/api/admin/auth', { method: 'DELETE' });
    setAuthenticated(false);
    setSnapshot(null);
    setSelectedMerchantId(null);
    setErrorBanner(null);
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setRevokingDeviceId(deviceId);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/devices/${encodeURIComponent(deviceId)}/revoke`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not revoke device.');
      }
      await refreshOverview();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not revoke device.');
    } finally {
      setRevokingDeviceId(null);
    }
  };

  const normalizedSearch = search.trim().toLowerCase();

  const filteredMerchants = useMemo(() => {
    const rows = snapshot?.merchants ?? [];
    return rows.filter((row) => {
      if (activeView === 'merchants' && statusFilter !== 'all' && row.subscription.status !== statusFilter) {
        return false;
      }
      if (!normalizedSearch) return true;
      return (
        row.businessName.toLowerCase().includes(normalizedSearch) ||
        row.merchantId.toLowerCase().includes(normalizedSearch) ||
        (row.ownerPhone ?? '').toLowerCase().includes(normalizedSearch) ||
        row.vpa.toLowerCase().includes(normalizedSearch) ||
        (row.subscription.gatewaySubscriptionId ?? '').toLowerCase().includes(normalizedSearch)
      );
    });
  }, [snapshot?.merchants, activeView, statusFilter, normalizedSearch]);

  const filteredDevices = useMemo(() => {
    const rows = snapshot?.devices ?? [];
    if (!normalizedSearch) return rows;
    return rows.filter(
      (d) =>
        d.businessName.toLowerCase().includes(normalizedSearch) ||
        d.deviceName.toLowerCase().includes(normalizedSearch) ||
        d.role.toLowerCase().includes(normalizedSearch) ||
        (d.cashierPhone ?? '').toLowerCase().includes(normalizedSearch) ||
        d.merchantId.toLowerCase().includes(normalizedSearch),
    );
  }, [snapshot?.devices, normalizedSearch]);

  const handleExportCsv = () => {
    if (!snapshot) return;
    const headers = [
      'Merchant ID',
      'Shop Name',
      'Owner Phone',
      'VPA',
      'Language',
      'Plan',
      'Status',
      'Billing Mode',
      'Mandate Status',
      'Cycle End',
      'Cashiers',
      'Devices',
      'UPI Tx Count',
      'UPI Volume (INR)',
      'Subscription LTV (INR)',
      'Joined At',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredMerchants.map((m) =>
        [
          m.merchantId,
          m.businessName,
          m.ownerPhone ?? '',
          m.vpa,
          m.language,
          m.subscription.planId,
          m.subscription.status,
          m.subscription.billingMode ?? '',
          m.subscription.mandateStatus ?? '',
          m.subscription.currentPeriodEnd ?? m.subscription.trialEndsAt ?? '',
          m.cashierCount,
          m.deviceCount,
          m.txCount,
          m.txVolume,
          m.subscription.ltvAmount,
          m.createdAt,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolpaisa-merchants-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!authenticated) {
    return <AdminLoginCard onSuccess={handleLoginSuccess} />;
  }

  const overview = snapshot?.overview;

  return (
    <div className="adm-shell">
      <aside className={`adm-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div>
          <div className="adm-brand">
            <BrandMark size={30} />
            <div>
              <div className="adm-brand-title">BOL PAISA</div>
              <div className="adm-brand-sub">ADMIN CONSOLE</div>
            </div>
          </div>

          <nav className="adm-nav" aria-label="Admin sections">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'merchants', label: 'Shops & Plans', count: overview?.totalMerchants },
                { id: 'devices', label: 'Devices', count: overview?.totalDevices },
              ] as Array<{ id: AdminView; label: string; count?: number }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`adm-nav-item ${activeView === item.id ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveView(item.id);
                  setSidebarOpen(false);
                }}
              >
                <span>{item.label}</span>
                {item.count !== undefined ? <span className="adm-nav-count">{item.count}</span> : null}
              </button>
            ))}
          </nav>
        </div>
      </aside>

      <div className="adm-main">
        <header className="adm-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="adm-mobile-menu-btn"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label="Toggle navigation"
            >
              <Menu size={16} />
            </button>
            <div className="adm-breadcrumb">
              <span>Console</span>
              <span>/</span>
              <strong>{VIEW_LABELS[activeView]}</strong>
            </div>
          </div>

          <div className="adm-toolbar-right">
            <label className="adm-search-box" aria-label="Search admin data">
              <Search size={14} color="#787189" />
              <input
                ref={searchInputRef}
                className="adm-search-input"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Shop, phone, VPA, UTR..."
              />
              <span className="adm-kbd">⌘K</span>
            </label>

            <button type="button" className="adm-btn-ghost" onClick={handleExportCsv} disabled={!snapshot}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>

            <button type="button" className="adm-btn-ghost" onClick={refreshOverview} disabled={refreshing}>
              <RefreshCw size={14} />
              <span>{refreshing ? 'Syncing' : 'Refresh'}</span>
            </button>

            <button type="button" className="adm-btn-ghost" onClick={handleSignOut}>
              <LogOut size={14} />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        <main className="adm-content">
          {errorBanner ? <div className="adm-login-err">{errorBanner}</div> : null}

          {!snapshot || !overview ? (
            <div className="adm-table-panel">
              <div className="adm-empty">
                {errorBanner
                  ? 'Unable to load live PostgreSQL records. Verify DATABASE_URL and click Refresh.'
                  : 'Loading live PostgreSQL telemetry...'}
              </div>
            </div>
          ) : null}

          {snapshot && overview && activeView === 'overview' ? (
            <>
              <section className="adm-kpi-grid" aria-label="Key SaaS metrics">
                <div className="adm-kpi-cell">
                  <span className="adm-kpi-label">Monthly Recurring Revenue</span>
                  <span className="adm-kpi-value">{formatCurrency(overview.mrr)}</span>
                  <span className="adm-kpi-sub">
                    ARR {formatCurrency(overview.arr)} · Paid {formatCurrency(overview.totalSubscriptionRevenue)}
                  </span>
                </div>
                <div className="adm-kpi-cell">
                  <span className="adm-kpi-label">Active Paid Shops</span>
                  <span className="adm-kpi-value">{overview.activePaidCount}</span>
                  <span className="adm-kpi-sub">of {overview.totalMerchants} total shops</span>
                </div>
                <div className="adm-kpi-cell">
                  <span className="adm-kpi-label">Trial Funnel</span>
                  <span className="adm-kpi-value">{overview.trialCount}</span>
                  <span className="adm-kpi-sub is-positive">
                    {overview.trialConversionRate}% paid conversion · {overview.expiredCount} expired
                  </span>
                </div>
                <div className="adm-kpi-cell">
                  <span className="adm-kpi-label">UPI Processed Volume</span>
                  <span className="adm-kpi-value">{formatCurrency(overview.allTimeUpiVolume)}</span>
                  <span className="adm-kpi-sub">
                    Today {formatCurrency(overview.todayUpiVolume)} ({overview.todayUpiCount} tx) · {overview.allTimeUpiCount} all-time
                  </span>
                </div>
              </section>

              <section className="adm-split-cards">
                <div className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">Subscription Plan Mix</h2>
                    <span className="adm-card-meta">MRR WEIGHTED</span>
                  </div>
                  <div className="adm-dist-list">
                    {overview.planBreakdown.map((tier) => (
                      <div key={tier.planId}>
                        <div className="adm-dist-top">
                          <span>{tier.label}</span>
                          <span className="adm-dist-num">
                            {tier.count} shops · {formatCurrency(tier.mrrShare)}/mo
                          </span>
                        </div>
                        <div className="adm-dist-track">
                          <div className="adm-dist-fill" style={{ width: `${Math.max(tier.pct, tier.count > 0 ? 4 : 0)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">UPI Channel Volume Share</h2>
                    <span className="adm-card-meta">{overview.activeCashiers} CASHIERS · {overview.totalDevices} ACTIVE DEVICES</span>
                  </div>
                  <div className="adm-dist-list">
                    {overview.appVolumeBreakdown.length === 0 ? (
                      <div className="adm-empty" style={{ padding: '16px 0' }}>
                        No UPI alerts captured yet.
                      </div>
                    ) : (
                      overview.appVolumeBreakdown.map((app) => (
                        <div key={app.appName}>
                          <div className="adm-dist-top">
                            <span>{app.appName}</span>
                            <span className="adm-dist-num">
                              {formatCurrency(app.volume)} · {app.pct}%
                            </span>
                          </div>
                          <div className="adm-dist-track">
                            <div
                              className="adm-dist-fill is-mint"
                              style={{ width: `${Math.max(app.pct, app.volume > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>

              <section className="adm-table-panel">
                <div className="adm-table-toolbar">
                  <h2 className="adm-card-title">Recent Shops &amp; Subscriptions</h2>
                  <button
                    type="button"
                    className="adm-btn-ghost"
                    onClick={() => setActiveView('merchants')}
                  >
                    View all {overview.totalMerchants}
                  </button>
                </div>
                <div className="adm-table-scroll">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>Shop</th>
                        <th>Owner / VPA</th>
                        <th>Plan &amp; Billing</th>
                        <th>Cycle End</th>
                        <th>Counters / UPI</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMerchants.slice(0, 8).map((m) => (
                        <tr
                          key={m.merchantId}
                          className="adm-row-clickable"
                          onClick={() => setSelectedMerchantId(m.merchantId)}
                        >
                          <td>
                            <div className="adm-primary-cell">{m.businessName}</div>
                            <div className="adm-sub-cell">{m.merchantId}</div>
                          </td>
                          <td>
                            <div className="adm-mono-cell">{m.ownerPhone || '—'}</div>
                            <div className="adm-sub-cell">{m.vpa || '—'}</div>
                          </td>
                          <td>
                            <div className="adm-primary-cell" style={{ fontWeight: 600 }}>
                              {formatPlanWithAmount(m.subscription.planId, m.subscription.maxAmount)}
                            </div>
                            <div className="adm-sub-cell">
                              {formatBillingMode(m.subscription.billingMode)}
                              {m.subscription.mandateStatus
                                ? ` · ${m.subscription.mandateStatus}`
                                : ''}
                            </div>
                          </td>
                          <td className="adm-mono-cell">
                            {formatDateShort(m.subscription.currentPeriodEnd ?? m.subscription.trialEndsAt)}
                          </td>
                          <td>
                            <div className="adm-mono-cell">{formatCurrency(m.txVolume)}</div>
                            <div className="adm-sub-cell">
                              {m.deviceCount} dev · {m.cashierCount} cashier
                            </div>
                          </td>
                          <td>
                            <span className={`adm-pill ${m.subscription.status}`}>
                              {STATUS_LABELS[m.subscription.status]}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {filteredMerchants.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="adm-empty">
                            No merchants found in PostgreSQL matching the current search.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}

          {snapshot && overview && activeView === 'merchants' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <div className="adm-filter-pills" role="tablist" aria-label="Subscription status filter">
                  {(
                    [
                      { id: 'all', label: `All (${overview.totalMerchants})` },
                      { id: 'active', label: `Active (${overview.activePaidCount})` },
                      { id: 'trial', label: `Trial (${overview.trialCount})` },
                      { id: 'expired', label: `Expired (${overview.expiredCount})` },
                      { id: 'cancelled', label: `Cancelled (${overview.cancelledCount})` },
                      ...(overview.noPlanCount > 0
                        ? [{ id: 'none' as const, label: `No Plan (${overview.noPlanCount})` }]
                        : []),
                    ] as Array<{ id: StatusFilter; label: string }>
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      className={`adm-filter-pill ${statusFilter === pill.id ? 'is-active' : ''}`}
                      onClick={() => setStatusFilter(pill.id)}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <span className="adm-card-meta">
                  SHOWING {filteredMerchants.length} SHOPS · CLICK ROW TO MANAGE
                </span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Shop</th>
                      <th>Owner / VPA</th>
                      <th>Plan &amp; Mandate</th>
                      <th>Cycle / Trial End</th>
                      <th>UPI &amp; LTV</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMerchants.map((m) => (
                      <tr
                        key={m.merchantId}
                        className="adm-row-clickable"
                        onClick={() => setSelectedMerchantId(m.merchantId)}
                      >
                        <td>
                          <div className="adm-primary-cell">{m.businessName}</div>
                          <div className="adm-sub-cell">
                            {m.merchantId}
                            {m.pairingCode ? ` · Pair ${m.pairingCode}` : ''}
                          </div>
                        </td>
                        <td>
                          <div className="adm-mono-cell">{m.ownerPhone || '—'}</div>
                          <div className="adm-sub-cell">{m.vpa || '—'}</div>
                        </td>
                        <td>
                          <div className="adm-primary-cell" style={{ fontWeight: 600 }}>
                            {formatPlanWithAmount(m.subscription.planId, m.subscription.maxAmount)}
                          </div>
                          <div className="adm-sub-cell">
                            {formatBillingMode(m.subscription.billingMode)}
                            {m.subscription.gatewaySubscriptionId
                              ? ` · ${m.subscription.gatewaySubscriptionId}`
                              : ''}
                          </div>
                        </td>
                        <td className="adm-mono-cell">
                          {formatDateShort(m.subscription.currentPeriodEnd ?? m.subscription.trialEndsAt)}
                        </td>
                        <td>
                          <div className="adm-mono-cell">
                            {formatCurrency(m.txVolume)} ({m.txCount} tx)
                          </div>
                          <div className="adm-sub-cell">
                            LTV {formatCurrency(m.subscription.ltvAmount)} · {m.deviceCount} devices
                          </div>
                        </td>
                        <td>
                          <span className={`adm-pill ${m.subscription.status}`}>
                            {STATUS_LABELS[m.subscription.status]}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredMerchants.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="adm-empty">
                          No shops match your filter criteria.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {snapshot && overview && activeView === 'devices' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <h2 className="adm-card-title">Connected App Devices</h2>
                <span className="adm-card-meta">
                  {filteredDevices.length} ACTIVE CONNECTED DEVICES
                </span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Shop</th>
                      <th>Device Name</th>
                      <th>Role</th>
                      <th>Cashier Phone</th>
                      <th>Last Seen</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDevices.map((d) => (
                      <tr key={d.deviceId}>
                        <td
                          className="adm-row-clickable"
                          onClick={() => setSelectedMerchantId(d.merchantId)}
                        >
                          <div className="adm-primary-cell">{d.businessName}</div>
                          <div className="adm-sub-cell">{d.merchantId}</div>
                        </td>
                        <td>{d.deviceName}</td>
                        <td className="adm-mono-cell">{d.role}</td>
                        <td className="adm-mono-cell">{d.cashierPhone || '—'}</td>
                        <td className="adm-mono-cell">{formatDateTime(d.lastSeenAt)}</td>
                        <td>
                          <span className={`adm-pill ${d.revoked ? 'revoked' : 'active'}`}>
                            {d.revoked ? 'Revoked' : 'Active'}
                          </span>
                        </td>
                        <td>
                          {!d.revoked ? (
                            <button
                              type="button"
                              className="adm-revoke-btn"
                              disabled={revokingDeviceId === d.deviceId}
                              onClick={() => handleRevokeDevice(d.deviceId)}
                            >
                              {revokingDeviceId === d.deviceId ? 'Revoking...' : 'Revoke'}
                            </button>
                          ) : (
                            <span className="adm-sub-cell">Disabled</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredDevices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="adm-empty">
                          No devices match your search query.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </main>
      </div>

      <MerchantDrawer
        merchantId={selectedMerchantId}
        onClose={() => setSelectedMerchantId(null)}
        onMutated={refreshOverview}
      />
    </div>
  );
}
