'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  ChevronRight,
  Download,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  Search,
  Smartphone,
  Store,
  Trash2,
} from 'lucide-react';
import { BrandMark } from '@/components/Icons';
import { AdminLoginCard } from './AdminLoginCard';
import { MerchantDrawer } from './MerchantDrawer';
import type {
  AdminDashboardSnapshot,
  AdminPlanId,
  AdminSubscriptionStatus,
} from '@/lib/adminData';

type AdminView = 'overview' | 'merchants' | 'billing' | 'devices' | 'deletions' | 'audit';
type StatusFilter = 'all' | 'expiring_soon' | 'failed_mandate' | AdminSubscriptionStatus;
type InvoiceFilter = 'all' | 'PAID' | 'PENDING' | 'FAILED';
type DeviceRoleFilter = 'all' | 'owner' | 'cashier';
type DeviceStatusFilter = 'all' | 'active' | 'revoked';
type DeletionFilter = 'all' | 'PENDING' | 'PROCESSED' | 'DISMISSED';

const PAGE_SIZE = 25;

interface AdminShellProps {
  initialAuthenticated: boolean;
  initialSnapshot: AdminDashboardSnapshot | null;
  initialError?: string | null;
}

const VIEW_LABELS: Record<AdminView, string> = {
  overview: 'Overview',
  merchants: 'Shops & Plans',
  billing: 'Billing & Invoices',
  devices: 'Devices',
  deletions: 'Deletion Requests',
  audit: 'Audit Log',
};

const VIEW_DESCRIPTIONS: Record<AdminView, string> = {
  overview: 'Live subscription revenue, trial conversion, and active counter fleet.',
  merchants: 'Inspect shop billing cycles, Razorpay mandates, and manage access.',
  billing: 'All Razorpay subscription invoices and payment statuses across shops.',
  devices: 'Owner and cashier soundbox terminals paired across shops.',
  deletions: 'Play Store account and data deletion requests submitted by merchants.',
  audit: 'History of manual subscription, device, and compliance actions.',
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
  const [invoiceFilter, setInvoiceFilter] = useState<InvoiceFilter>('all');
  const [deviceRoleFilter, setDeviceRoleFilter] = useState<DeviceRoleFilter>('all');
  const [deviceStatusFilter, setDeviceStatusFilter] = useState<DeviceStatusFilter>('all');
  const [deletionFilter, setDeletionFilter] = useState<DeletionFilter>('all');
  const [merchantSort, setMerchantSort] = useState<{ key: 'name' | 'cycle' | 'ltv'; dir: 'asc' | 'desc' }>({ key: 'cycle', dir: 'desc' });
  const [deviceSort, setDeviceSort] = useState<{ key: 'name' | 'lastSeen'; dir: 'asc' | 'desc' }>({ key: 'lastSeen', dir: 'desc' });
  const [invoiceSort, setInvoiceSort] = useState<{ key: 'amount' | 'date'; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedMerchantId, setSelectedMerchantId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null);
  const [updatingDeletionId, setUpdatingDeletionId] = useState<string | null>(null);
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

  const handleRestoreDevice = async (deviceId: string) => {
    setRevokingDeviceId(deviceId);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/devices/${encodeURIComponent(deviceId)}/restore`, {
        method: 'POST',
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not restore device.');
      }
      await refreshOverview();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not restore device.');
    } finally {
      setRevokingDeviceId(null);
    }
  };

  const handleDeletionAction = async (requestId: string, status: 'PROCESSED' | 'DISMISSED') => {
    setUpdatingDeletionId(requestId);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/deletion-requests/${encodeURIComponent(requestId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Could not update deletion request.');
      }
      await refreshOverview();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not update deletion request.');
    } finally {
      setUpdatingDeletionId(null);
    }
  };

  const normalizedSearch = search.trim().toLowerCase();

  useEffect(() => {
    setPage(1);
  }, [activeView, statusFilter, invoiceFilter, deviceRoleFilter, deviceStatusFilter, deletionFilter, normalizedSearch]);

  const filteredMerchants = useMemo(() => {
    const rows = snapshot?.merchants ?? [];
    const nowMs = Date.now();
    const soonMs = 48 * 60 * 60 * 1000;
    const list = rows.filter((row) => {
      if (activeView === 'merchants') {
        if (statusFilter === 'expiring_soon') {
          if (row.subscription.status !== 'trial' && row.subscription.status !== 'active') return false;
          const endIso = row.subscription.currentPeriodEnd ?? row.subscription.trialEndsAt;
          const diff = endIso ? new Date(endIso).getTime() - nowMs : -1;
          if (!(diff > 0 && diff <= soonMs)) return false;
        } else if (statusFilter === 'failed_mandate') {
          const ms = (row.subscription.mandateStatus || '').toLowerCase();
          if (
            row.subscription.planId === 'none' ||
            row.subscription.status === 'cancelled' ||
            !['failed', 'halted', 'paused', 'cancelled'].includes(ms)
          ) {
            return false;
          }
        } else if (statusFilter !== 'all' && row.subscription.status !== statusFilter) {
          return false;
        }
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
    return [...list].sort((a, b) => {
      const mul = merchantSort.dir === 'asc' ? 1 : -1;
      if (merchantSort.key === 'name') {
        return a.businessName.localeCompare(b.businessName) * mul;
      }
      if (merchantSort.key === 'ltv') {
        return (a.subscription.ltvAmount - b.subscription.ltvAmount) * mul;
      }
      const aEnd = new Date(a.subscription.currentPeriodEnd ?? a.subscription.trialEndsAt ?? 0).getTime();
      const bEnd = new Date(b.subscription.currentPeriodEnd ?? b.subscription.trialEndsAt ?? 0).getTime();
      return (aEnd - bEnd) * mul;
    });
  }, [snapshot?.merchants, activeView, statusFilter, normalizedSearch, merchantSort]);

  const filteredDevices = useMemo(() => {
    const rows = snapshot?.devices ?? [];
    const list = rows.filter((d) => {
      if (deviceRoleFilter !== 'all' && d.role !== deviceRoleFilter) return false;
      if (deviceStatusFilter === 'active' && d.revoked) return false;
      if (deviceStatusFilter === 'revoked' && !d.revoked) return false;
      if (!normalizedSearch) return true;
      return (
        d.businessName.toLowerCase().includes(normalizedSearch) ||
        d.deviceName.toLowerCase().includes(normalizedSearch) ||
        d.role.toLowerCase().includes(normalizedSearch) ||
        (d.cashierPhone ?? '').toLowerCase().includes(normalizedSearch) ||
        d.merchantId.toLowerCase().includes(normalizedSearch)
      );
    });
    return [...list].sort((a, b) => {
      const mul = deviceSort.dir === 'asc' ? 1 : -1;
      if (deviceSort.key === 'name') {
        return a.businessName.localeCompare(b.businessName) * mul;
      }
      return (new Date(a.lastSeenAt).getTime() - new Date(b.lastSeenAt).getTime()) * mul;
    });
  }, [snapshot?.devices, deviceRoleFilter, deviceStatusFilter, normalizedSearch, deviceSort]);

  const filteredInvoices = useMemo(() => {
    const rows = snapshot?.recentInvoices ?? [];
    const list = rows.filter((inv) => {
      if (invoiceFilter !== 'all' && inv.status.toUpperCase() !== invoiceFilter) return false;
      if (!normalizedSearch) return true;
      return (
        (inv.businessName ?? '').toLowerCase().includes(normalizedSearch) ||
        inv.merchantId.toLowerCase().includes(normalizedSearch) ||
        inv.title.toLowerCase().includes(normalizedSearch) ||
        (inv.externalPaymentId ?? '').toLowerCase().includes(normalizedSearch)
      );
    });
    return [...list].sort((a, b) => {
      const mul = invoiceSort.dir === 'asc' ? 1 : -1;
      if (invoiceSort.key === 'amount') {
        return (a.amount - b.amount) * mul;
      }
      return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * mul;
    });
  }, [snapshot?.recentInvoices, invoiceFilter, normalizedSearch, invoiceSort]);

  const filteredDeletions = useMemo(() => {
    const rows = snapshot?.deletionRequests ?? [];
    return rows.filter((r) => {
      if (deletionFilter !== 'all' && r.status !== deletionFilter) return false;
      if (!normalizedSearch) return true;
      return (
        r.id.toLowerCase().includes(normalizedSearch) ||
        r.phone.toLowerCase().includes(normalizedSearch) ||
        (r.vpa ?? '').toLowerCase().includes(normalizedSearch)
      );
    });
  }, [snapshot?.deletionRequests, deletionFilter, normalizedSearch]);

  const filteredAuditLogs = useMemo(() => {
    const rows = snapshot?.auditLogs ?? [];
    if (!normalizedSearch) return rows;
    return rows.filter(
      (a) =>
        a.action.toLowerCase().includes(normalizedSearch) ||
        a.targetId.toLowerCase().includes(normalizedSearch) ||
        a.summary.toLowerCase().includes(normalizedSearch)
    );
  }, [snapshot?.auditLogs, normalizedSearch]);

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
      <div
        className={`adm-sidebar-backdrop ${sidebarOpen ? 'is-open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />
      <aside className={`adm-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div>
          <div className="adm-brand">
            <BrandMark size={30} />
            <div>
              <div className="adm-brand-title">BOL PAISA</div>
              <div className="adm-brand-sub">ADMIN CONSOLE</div>
            </div>
          </div>

          <div className="adm-nav-section-label">Operations</div>
          <nav className="adm-nav" aria-label="Admin sections">
            {(
              [
                { id: 'overview', label: 'Overview', icon: LayoutDashboard },
                { id: 'merchants', label: 'Shops & Plans', icon: Store, count: overview?.totalMerchants },
                { id: 'billing', label: 'Billing', icon: Receipt, count: snapshot?.recentInvoices?.length },
                { id: 'devices', label: 'Devices', icon: Smartphone, count: overview?.totalDevices },
                { id: 'deletions', label: 'Deletions', icon: Trash2, count: overview?.pendingDeletionCount },
                { id: 'audit', label: 'Audit Log', icon: History },
              ] as Array<{ id: AdminView; label: string; icon: typeof LayoutDashboard; count?: number }>
            ).map((item) => {
              const NavIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`adm-nav-item ${activeView === item.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setActiveView(item.id);
                    setSidebarOpen(false);
                  }}
                >
                  <span className="adm-nav-left">
                    <NavIcon size={15} />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined ? <span className="adm-nav-count">{item.count}</span> : null}
                </button>
              );
            })}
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
                placeholder="Shop, phone, VPA..."
              />
            </label>

            <button type="button" className="adm-btn-ghost" onClick={handleExportCsv} disabled={!snapshot}>
              <Download size={14} />
              <span>Export CSV</span>
            </button>

            <button type="button" className="adm-btn-ghost" onClick={refreshOverview} disabled={refreshing}>
              <RefreshCw size={14} className={refreshing ? 'adm-spin' : undefined} />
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

          <div className="adm-page-head">
            <div>
              <h1 className="adm-page-title">{VIEW_LABELS[activeView]}</h1>
              <p className="adm-page-sub">{VIEW_DESCRIPTIONS[activeView]}</p>
            </div>
          </div>

          {!snapshot || !overview ? (
            errorBanner ? (
              <div className="adm-table-panel">
                <div className="adm-empty">
                  Unable to load live records. Verify DATABASE_URL and click Refresh.
                </div>
              </div>
            ) : (
              <>
                <div className="adm-skeleton-grid" aria-hidden="true">
                  <div className="adm-skeleton" style={{ height: 112 }} />
                  <div className="adm-skeleton" style={{ height: 112 }} />
                  <div className="adm-skeleton" style={{ height: 112 }} />
                  <div className="adm-skeleton" style={{ height: 112 }} />
                </div>
                <div className="adm-skeleton" style={{ height: 240 }} aria-hidden="true" />
              </>
            )
          ) : null}

          {snapshot && overview && activeView === 'overview' ? (
            <>
              {(overview.expiringSoonCount > 0 || overview.failedMandatesCount > 0 || overview.pendingDeletionCount > 0) ? (
                <div className="adm-alert-strip">
                  <span>Needs attention:</span>
                  {overview.expiringSoonCount > 0 ? (
                    <button
                      type="button"
                      className="adm-alert-chip"
                      onClick={() => {
                        setStatusFilter('expiring_soon');
                        setActiveView('merchants');
                      }}
                    >
                      {overview.expiringSoonCount} expiring within 48h
                    </button>
                  ) : null}
                  {overview.failedMandatesCount > 0 ? (
                    <button
                      type="button"
                      className="adm-alert-chip"
                      onClick={() => {
                        setStatusFilter('failed_mandate');
                        setActiveView('merchants');
                      }}
                    >
                      {overview.failedMandatesCount} mandate issues
                    </button>
                  ) : null}
                  {overview.pendingDeletionCount > 0 ? (
                    <button
                      type="button"
                      className="adm-alert-chip"
                      onClick={() => {
                        setDeletionFilter('PENDING');
                        setActiveView('deletions');
                      }}
                    >
                      {overview.pendingDeletionCount} pending deletions
                    </button>
                  ) : null}
                </div>
              ) : null}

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
                  <span className="adm-kpi-label">Counter Fleet</span>
                  <span className="adm-kpi-value">{overview.totalDevices}</span>
                  <span className="adm-kpi-sub">
                    {overview.activeCashiers} active cashiers paired
                  </span>
                </div>
              </section>

              <section className="adm-split-cards">
                <div className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">Subscription Plan Mix</h2>
                    <span className="adm-card-meta">MRR weighted</span>
                  </div>
                  <div className="adm-dist-list">
                    {overview.planBreakdown.map((tier) => (
                      <div key={tier.planId}>
                        <div className="adm-dist-top">
                          <span className="adm-dist-label">
                            <span
                              className={`adm-dist-dot ${
                                tier.planId === 'annual' ? 'is-mint' : tier.planId === 'trial' ? 'is-amber' : ''
                              }`}
                            />
                            <span>{tier.label}</span>
                          </span>
                          <span className="adm-dist-num">
                            {tier.count} shops · {formatCurrency(tier.mrrShare)}/mo
                          </span>
                        </div>
                        <div className="adm-dist-track">
                          <div
                            className={`adm-dist-fill ${
                              tier.planId === 'annual' ? 'is-mint' : tier.planId === 'trial' ? 'is-amber' : ''
                            }`}
                            style={{ width: `${Math.max(tier.pct, tier.count > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="adm-card">
                  <div className="adm-card-head">
                    <h2 className="adm-card-title">Subscription Status Breakdown</h2>
                    <span className="adm-card-meta">{overview.totalMerchants} total shops</span>
                  </div>
                  <div className="adm-dist-list">
                    {[
                      { label: 'Active Paid', count: overview.activePaidCount, colorClass: 'is-mint' },
                      { label: '1-Day Trial', count: overview.trialCount, colorClass: 'is-amber' },
                      { label: 'Expired', count: overview.expiredCount, colorClass: 'is-rose' },
                      { label: 'Cancelled', count: overview.cancelledCount, colorClass: 'is-slate' },
                    ].map((row) => {
                      const pct = overview.totalMerchants > 0 ? Math.round((row.count / overview.totalMerchants) * 100) : 0;
                      return (
                        <div key={row.label}>
                          <div className="adm-dist-top">
                            <span className="adm-dist-label">
                              <span className={`adm-dist-dot ${row.colorClass}`} />
                              <span>{row.label}</span>
                            </span>
                            <span className="adm-dist-num">
                              {row.count} shops · {pct}%
                            </span>
                          </div>
                          <div className="adm-dist-track">
                            <div
                              className={`adm-dist-fill ${row.colorClass}`}
                              style={{ width: `${Math.max(pct, row.count > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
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
                        <th>Counters</th>
                        <th>Status</th>
                        <th style={{ width: 28 }} aria-label="Details" />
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
                            <div className="adm-mono-cell">
                              {m.deviceCount} {m.deviceCount === 1 ? 'device' : 'devices'}
                            </div>
                            <div className="adm-sub-cell">
                              {m.cashierCount} {m.cashierCount === 1 ? 'cashier' : 'cashiers'}
                            </div>
                          </td>
                          <td>
                            <span className={`adm-pill ${m.subscription.status}`}>
                              {STATUS_LABELS[m.subscription.status]}
                            </span>
                          </td>
                          <td>
                            <ChevronRight size={15} className="adm-row-chevron" />
                          </td>
                        </tr>
                      ))}
                      {filteredMerchants.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="adm-empty">
                            No merchants found matching the current search.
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
                      ...(overview.expiringSoonCount > 0
                        ? [{ id: 'expiring_soon' as const, label: `Expiring 48h (${overview.expiringSoonCount})` }]
                        : []),
                      ...(overview.failedMandatesCount > 0
                        ? [{ id: 'failed_mandate' as const, label: `Mandate Issue (${overview.failedMandatesCount})` }]
                        : []),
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
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setMerchantSort((s) => ({
                              key: 'name',
                              dir: s.key === 'name' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Shop <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Owner / VPA</th>
                      <th>Plan &amp; Mandate</th>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setMerchantSort((s) => ({
                              key: 'cycle',
                              dir: s.key === 'cycle' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Cycle / Trial End <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setMerchantSort((s) => ({
                              key: 'ltv',
                              dir: s.key === 'ltv' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          LTV &amp; Devices <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Status</th>
                      <th style={{ width: 28 }} aria-label="Details" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMerchants.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((m) => (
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
                            {formatCurrency(m.subscription.ltvAmount)} LTV
                          </div>
                          <div className="adm-sub-cell">
                            {m.deviceCount} devices · {m.cashierCount} cashiers
                          </div>
                        </td>
                        <td>
                          <span className={`adm-pill ${m.subscription.status}`}>
                            {STATUS_LABELS[m.subscription.status]}
                          </span>
                        </td>
                        <td>
                          <ChevronRight size={15} className="adm-row-chevron" />
                        </td>
                      </tr>
                    ))}
                    {filteredMerchants.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="adm-empty">
                          No shops match your filter criteria.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              {filteredMerchants.length > PAGE_SIZE ? (
                <div className="adm-pagination">
                  <span>
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredMerchants.length)} of{' '}
                    {filteredMerchants.length}
                  </span>
                  <div className="adm-pagination-btns">
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page * PAGE_SIZE >= filteredMerchants.length}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {snapshot && overview && activeView === 'billing' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <div className="adm-filter-pills" role="tablist" aria-label="Invoice status filter">
                  {(['all', 'PAID', 'PENDING', 'FAILED'] as InvoiceFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`adm-filter-pill ${invoiceFilter === f ? 'is-active' : ''}`}
                      onClick={() => setInvoiceFilter(f)}
                    >
                      {f === 'all' ? `All (${snapshot.recentInvoices.length})` : f}
                    </button>
                  ))}
                </div>
                <span className="adm-card-meta">SHOWING {filteredInvoices.length} INVOICES</span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Shop</th>
                      <th>Invoice / Plan</th>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setInvoiceSort((s) => ({
                              key: 'amount',
                              dir: s.key === 'amount' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Amount <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Method</th>
                      <th>Razorpay Ref</th>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setInvoiceSort((s) => ({
                              key: 'date',
                              dir: s.key === 'date' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Date <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((inv) => (
                      <tr
                        key={inv.id}
                        className="adm-row-clickable"
                        onClick={() => setSelectedMerchantId(inv.merchantId)}
                      >
                        <td>
                          <div className="adm-primary-cell">{inv.businessName || inv.merchantId}</div>
                          <div className="adm-sub-cell">{inv.merchantId}</div>
                        </td>
                        <td>
                          <div className="adm-primary-cell" style={{ fontWeight: 600 }}>{inv.title}</div>
                          <div className="adm-sub-cell">{inv.planId}</div>
                        </td>
                        <td className="adm-mono-cell">{formatCurrency(inv.amount)}</td>
                        <td className="adm-mono-cell">{inv.paymentMethod}</td>
                        <td className="adm-mono-cell">{inv.externalPaymentId || '—'}</td>
                        <td className="adm-mono-cell">{formatDateTime(inv.createdAt)}</td>
                        <td>
                          <span className={`adm-pill ${inv.status.toLowerCase()}`}>{inv.status}</span>
                        </td>
                      </tr>
                    ))}
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="adm-empty">No invoices match your filter criteria.</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              {filteredInvoices.length > PAGE_SIZE ? (
                <div className="adm-pagination">
                  <span>
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredInvoices.length)} of{' '}
                    {filteredInvoices.length}
                  </span>
                  <div className="adm-pagination-btns">
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page * PAGE_SIZE >= filteredInvoices.length}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {snapshot && overview && activeView === 'devices' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <div className="adm-filter-pills" role="tablist" aria-label="Device filters">
                  {(['all', 'owner', 'cashier'] as DeviceRoleFilter[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={`adm-filter-pill ${deviceRoleFilter === r ? 'is-active' : ''}`}
                      onClick={() => setDeviceRoleFilter(r)}
                    >
                      {r === 'all' ? 'All Roles' : r === 'owner' ? 'Owner' : 'Cashier'}
                    </button>
                  ))}
                  {(['all', 'active', 'revoked'] as DeviceStatusFilter[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`adm-filter-pill ${deviceStatusFilter === st ? 'is-active' : ''}`}
                      onClick={() => setDeviceStatusFilter(st)}
                    >
                      {st === 'all' ? 'All Status' : st === 'active' ? 'Active' : 'Revoked'}
                    </button>
                  ))}
                </div>
                <span className="adm-card-meta">
                  {filteredDevices.length} DEVICES
                </span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setDeviceSort((s) => ({
                              key: 'name',
                              dir: s.key === 'name' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Shop <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Device Name</th>
                      <th>Role</th>
                      <th>Cashier Phone</th>
                      <th>
                        <button
                          type="button"
                          className="adm-sort-btn"
                          onClick={() =>
                            setDeviceSort((s) => ({
                              key: 'lastSeen',
                              dir: s.key === 'lastSeen' && s.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                        >
                          Last Seen <ArrowUpDown size={11} />
                        </button>
                      </th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDevices.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((d) => {
                      const ageMs = Date.now() - new Date(d.lastSeenAt).getTime();
                      const presence =
                        ageMs <= 15 * 60 * 1000 ? 'online' : ageMs <= 24 * 60 * 60 * 1000 ? 'idle' : 'offline';
                      return (
                        <tr key={d.deviceId}>
                          <td
                            className="adm-row-clickable"
                            onClick={() => setSelectedMerchantId(d.merchantId)}
                          >
                            <div className="adm-primary-cell">{d.businessName}</div>
                            <div className="adm-sub-cell">{d.merchantId}</div>
                          </td>
                          <td>{d.deviceName}</td>
                          <td>
                            <span className={`adm-role-badge ${d.role === 'owner' ? 'is-owner' : ''}`}>
                              {d.role}
                            </span>
                          </td>
                          <td className="adm-mono-cell">{d.cashierPhone || '—'}</td>
                          <td>
                            <div className="adm-mono-cell">{formatDateTime(d.lastSeenAt)}</div>
                            <div className="adm-presence">
                              <span
                                className={`adm-presence-dot ${
                                  presence === 'online' ? 'is-online' : presence === 'idle' ? 'is-idle' : ''
                                }`}
                              />
                              <span>{presence === 'online' ? 'Online' : presence === 'idle' ? 'Idle' : 'Offline'}</span>
                            </div>
                          </td>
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
                              <button
                                type="button"
                                className="adm-restore-btn"
                                disabled={revokingDeviceId === d.deviceId}
                                onClick={() => handleRestoreDevice(d.deviceId)}
                              >
                                {revokingDeviceId === d.deviceId ? 'Restoring...' : 'Restore'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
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
              {filteredDevices.length > PAGE_SIZE ? (
                <div className="adm-pagination">
                  <span>
                    Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredDevices.length)} of{' '}
                    {filteredDevices.length}
                  </span>
                  <div className="adm-pagination-btns">
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="adm-btn-ghost"
                      disabled={page * PAGE_SIZE >= filteredDevices.length}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {snapshot && overview && activeView === 'deletions' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <div className="adm-filter-pills" role="tablist" aria-label="Deletion status filter">
                  {(['all', 'PENDING', 'PROCESSED', 'DISMISSED'] as DeletionFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`adm-filter-pill ${deletionFilter === f ? 'is-active' : ''}`}
                      onClick={() => setDeletionFilter(f)}
                    >
                      {f === 'all' ? `All (${snapshot.deletionRequests.length})` : f}
                    </button>
                  ))}
                </div>
                <span className="adm-card-meta">PLAY STORE COMPLIANCE</span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Request ID</th>
                      <th>Phone / VPA</th>
                      <th>Scope</th>
                      <th>Reason</th>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDeletions.map((r) => (
                      <tr key={r.id}>
                        <td className="adm-mono-cell">{r.id}</td>
                        <td>
                          <div className="adm-mono-cell">{r.phone}</div>
                          <div className="adm-sub-cell">{r.vpa || '—'}</div>
                        </td>
                        <td className="adm-mono-cell">{r.scope}</td>
                        <td>{r.reason || '—'}</td>
                        <td className="adm-mono-cell">{formatDateTime(r.createdAt)}</td>
                        <td>
                          <span
                            className={`adm-pill ${
                              r.status === 'PENDING' ? 'trial' : r.status === 'PROCESSED' ? 'active' : 'cancelled'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td>
                          {r.status === 'PENDING' ? (
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="adm-restore-btn"
                                disabled={updatingDeletionId === r.id}
                                onClick={() => handleDeletionAction(r.id, 'PROCESSED')}
                              >
                                Process
                              </button>
                              <button
                                type="button"
                                className="adm-revoke-btn"
                                disabled={updatingDeletionId === r.id}
                                onClick={() => handleDeletionAction(r.id, 'DISMISSED')}
                              >
                                Dismiss
                              </button>
                            </div>
                          ) : (
                            <span className="adm-sub-cell">Closed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredDeletions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="adm-empty">No deletion requests found.</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {snapshot && overview && activeView === 'audit' ? (
            <section className="adm-table-panel">
              <div className="adm-table-toolbar">
                <h2 className="adm-card-title">Admin Audit Log</h2>
                <span className="adm-card-meta">{filteredAuditLogs.length} EVENTS</span>
              </div>
              <div className="adm-table-scroll">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Summary</th>
                      <th>Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditLogs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((a) => (
                      <tr key={a.id}>
                        <td className="adm-mono-cell">{a.action}</td>
                        <td>
                          <div className="adm-primary-cell">{a.targetId}</div>
                          <div className="adm-sub-cell">{a.targetType}</div>
                        </td>
                        <td>{a.summary}</td>
                        <td className="adm-mono-cell">{formatDateTime(a.createdAt)}</td>
                      </tr>
                    ))}
                    {filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="adm-empty">No admin actions recorded yet.</td>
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
