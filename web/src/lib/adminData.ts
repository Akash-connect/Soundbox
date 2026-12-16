import { Pool } from 'pg';

export type AdminPlanId = 'none' | 'trial' | 'monthly' | 'quarterly' | 'annual';
export type AdminSubscriptionStatus = 'none' | 'trial' | 'active' | 'cancelled' | 'expired';

export interface AdminSubscriptionSummary {
  planId: AdminPlanId;
  status: AdminSubscriptionStatus;
  billingMode: string | null;
  preferredMethod: string | null;
  autopayAppId: string | null;
  mandateStatus: string | null;
  gatewaySubscriptionId: string | null;
  gatewayPaymentId: string | null;
  maxAmount: number;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  autoRenew: boolean;
  cancelledAt: string | null;
  ltvAmount: number;
  invoiceCount: number;
}

export interface AdminMerchantRow {
  merchantId: string;
  businessName: string;
  ownerPhone: string | null;
  vpa: string;
  language: string;
  pairingCode: string;
  createdAt: string;
  subscription: AdminSubscriptionSummary;
  deviceCount: number;
  cashierCount: number;
}

export interface AdminInvoiceRow {
  id: string;
  merchantId: string;
  businessName?: string;
  title: string;
  planId: string;
  amount: number;
  creditApplied: number;
  status: string;
  paymentMethod: string;
  externalPaymentId: string | null;
  createdAt: string;
}

export interface AdminDeletionRequestRow {
  id: string;
  phone: string;
  vpa: string | null;
  scope: string;
  reason: string | null;
  status: string;
  createdAt: string;
}

export interface AdminAuditLogRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface AdminDeviceRow {
  deviceId: string;
  merchantId: string;
  businessName: string;
  deviceName: string;
  role: string;
  cashierPhone: string | null;
  revoked: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface AdminOverviewMetrics {
  dataSource: 'postgres';
  mrr: number;
  arr: number;
  totalSubscriptionRevenue: number;
  totalMerchants: number;
  activePaidCount: number;
  trialCount: number;
  expiredCount: number;
  cancelledCount: number;
  noPlanCount: number;
  trialConversionRate: number;
  totalDevices: number;
  totalDevicesRegistered: number;
  activeCashiers: number;
  expiringSoonCount: number;
  failedMandatesCount: number;
  pendingDeletionCount: number;
  planBreakdown: Array<{
    planId: AdminPlanId;
    label: string;
    count: number;
    mrrShare: number;
    pct: number;
  }>;
}

export interface AdminDashboardSnapshot {
  overview: AdminOverviewMetrics;
  merchants: AdminMerchantRow[];
  devices: AdminDeviceRow[];
  recentInvoices: AdminInvoiceRow[];
  deletionRequests: AdminDeletionRequestRow[];
  auditLogs: AdminAuditLogRow[];
  fetchedAt: string;
}

export interface AdminMerchantDetail {
  merchant: AdminMerchantRow;
  invoices: AdminInvoiceRow[];
  devices: AdminDeviceRow[];
}

const EXCLUDED_DEMO_MERCHANT_ID = 'demo-merchant';

const PLAN_PRICES: Record<
  Exclude<AdminPlanId, 'none' | 'trial'>,
  { amount: number; days: number; months: number; name: string }
> = {
  monthly: { amount: 79, days: 30, months: 1, name: 'Monthly Pro' },
  quarterly: { amount: 199, days: 90, months: 3, name: 'Quarterly Saver' },
  annual: { amount: 599, days: 365, months: 12, name: 'Annual Pro' },
};

let globalPool: Pool | null = null;

function requirePool(): Pool {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('DATABASE_URL is not configured in web/.env.local or server environment.');
  }
  if (!globalPool) {
    globalPool = new Pool({
      connectionString: url,
      max: 5,
      ssl: url.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    });
  }
  return globalPool;
}

async function hasDeviceInstallationColumn(pool: Pool): Promise<boolean> {
  const res = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'devices'
         AND column_name = 'installation_id'
     ) AS has_col`
  );
  return Boolean(res.rows[0]?.has_col);
}

function buildDeviceDedupKeySql(hasInstallCol: boolean): string {
  if (hasInstallCol) {
    return `COALESCE(
      NULLIF(TRIM(d.installation_id), ''),
      NULLIF(LOWER(TRIM(d.cashier_phone)), ''),
      LOWER(TRIM(d.device_name))
    )`;
  }
  return `COALESCE(
    NULLIF(LOWER(TRIM(d.cashier_phone)), ''),
    LOWER(TRIM(d.device_name))
  )`;
}

function buildDedupActiveDevicesCte(hasInstallCol: boolean, merchantFilter = ''): string {
  const dedupExpr = buildDeviceDedupKeySql(hasInstallCol);
  return `
    dedup_active_devices AS (
      SELECT DISTINCT ON (d.merchant_id, d.role, ${dedupExpr})
        d.device_id,
        d.merchant_id,
        d.device_name,
        d.role,
        d.cashier_phone,
        d.revoked,
        d.last_seen_at,
        d.created_at
      FROM devices d
      INNER JOIN merchants m ON m.merchant_id = d.merchant_id
      WHERE d.revoked = FALSE
        AND d.merchant_id <> '${EXCLUDED_DEMO_MERCHANT_ID}'
        ${merchantFilter}
      ORDER BY
        d.merchant_id,
        d.role,
        ${dedupExpr},
        d.last_seen_at DESC,
        d.created_at DESC
    )
  `;
}

function normalizePlanId(plan: string | null | undefined, hasSub: boolean): AdminPlanId {
  if (!hasSub) return 'none';
  if (plan === 'monthly' || plan === 'quarterly' || plan === 'annual' || plan === 'trial') {
    return plan;
  }
  return 'trial';
}

function resolveEffectiveStatus(row: {
  has_subscription: boolean;
  status?: string | null;
  trial_ends_at?: string | Date | null;
  current_period_end?: string | Date | null;
}): AdminSubscriptionStatus {
  if (!row.has_subscription || !row.status) return 'none';
  const rawStatus = row.status;
  if (rawStatus === 'expired') return 'expired';

  const endIso =
    rawStatus === 'trial'
      ? row.trial_ends_at || row.current_period_end
      : row.current_period_end;
  if (endIso) {
    const endMs = new Date(endIso).getTime();
    if (Number.isFinite(endMs) && Date.now() >= endMs) {
      return 'expired';
    }
  }
  if (rawStatus === 'active' || rawStatus === 'cancelled' || rawStatus === 'trial') {
    return rawStatus;
  }
  return 'none';
}

function mapMerchantRow(r: Record<string, unknown>): AdminMerchantRow {
  const hasSubscription = Boolean(r.has_subscription);
  const planId = normalizePlanId(r.plan_id as string | null | undefined, hasSubscription);
  const effectiveStatus = resolveEffectiveStatus({
    has_subscription: hasSubscription,
    status: r.status as string | null | undefined,
    trial_ends_at: r.trial_ends_at as string | Date | null | undefined,
    current_period_end: r.current_period_end as string | Date | null | undefined,
  });

  return {
    merchantId: String(r.merchant_id),
    businessName: String(r.business_name || r.merchant_id),
    ownerPhone: r.owner_phone ? String(r.owner_phone) : null,
    vpa: r.vpa ? String(r.vpa) : '',
    language: r.language ? String(r.language) : '—',
    pairingCode: r.pairing_code ? String(r.pairing_code) : '',
    createdAt: new Date(r.created_at as string | Date).toISOString(),
    subscription: {
      planId,
      status: effectiveStatus,
      billingMode: r.billing_mode ? String(r.billing_mode) : null,
      preferredMethod: r.preferred_method ? String(r.preferred_method) : null,
      autopayAppId: r.autopay_app_id ? String(r.autopay_app_id) : null,
      mandateStatus: r.mandate_status ? String(r.mandate_status) : null,
      gatewaySubscriptionId: r.gateway_subscription_id
        ? String(r.gateway_subscription_id)
        : null,
      gatewayPaymentId: r.gateway_payment_id ? String(r.gateway_payment_id) : null,
      maxAmount:
        r.max_amount !== null && r.max_amount !== undefined ? Number(r.max_amount) : 0,
      trialStartedAt: r.trial_started_at
        ? new Date(r.trial_started_at as string | Date).toISOString()
        : null,
      trialEndsAt: r.trial_ends_at
        ? new Date(r.trial_ends_at as string | Date).toISOString()
        : null,
      currentPeriodStart: r.current_period_start
        ? new Date(r.current_period_start as string | Date).toISOString()
        : null,
      currentPeriodEnd: r.current_period_end
        ? new Date(r.current_period_end as string | Date).toISOString()
        : null,
      autoRenew: Boolean(r.auto_renew),
      cancelledAt: r.cancelled_at
        ? new Date(r.cancelled_at as string | Date).toISOString()
        : null,
      ltvAmount: Number(r.ltv_amount || 0),
      invoiceCount: Number(r.invoice_count || 0),
    },
    deviceCount: Number(r.device_count || 0),
    cashierCount: Number(r.cashier_count || 0),
  };
}

function buildMerchantSelectSql(hasInstallCol: boolean, whereClause = ''): string {
  const dedupCte = buildDedupActiveDevicesCte(hasInstallCol);
  return `
    WITH ${dedupCte}
    SELECT
      m.merchant_id,
      m.business_name,
      m.owner_phone,
      m.vpa,
      m.language,
      m.pairing_code,
      m.created_at,
      (ms.merchant_id IS NOT NULL) AS has_subscription,
      ms.plan_id,
      ms.status,
      ms.billing_mode,
      ms.preferred_method,
      ms.autopay_app_id,
      ms.mandate_status,
      ms.gateway_subscription_id,
      ms.gateway_payment_id,
      ms.max_amount,
      ms.trial_started_at,
      ms.trial_ends_at,
      ms.current_period_start,
      ms.current_period_end,
      ms.auto_renew,
      ms.cancelled_at,
      COALESCE(inv.ltv_amount, 0) AS ltv_amount,
      COALESCE(inv.invoice_count, 0) AS invoice_count,
      COALESCE(dev.device_count, 0) AS device_count,
      COALESCE(dev.cashier_count, 0) AS cashier_count
    FROM merchants m
    LEFT JOIN merchant_subscriptions ms ON ms.merchant_id = m.merchant_id
    LEFT JOIN (
      SELECT merchant_id,
             SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END) AS ltv_amount,
             COUNT(*) AS invoice_count
      FROM subscription_invoices
      GROUP BY merchant_id
    ) inv ON inv.merchant_id = m.merchant_id
    LEFT JOIN (
      SELECT merchant_id,
             COUNT(*) AS device_count,
             COUNT(*) FILTER (WHERE role = 'cashier') AS cashier_count
      FROM dedup_active_devices
      GROUP BY merchant_id
    ) dev ON dev.merchant_id = m.merchant_id
    WHERE m.merchant_id <> '${EXCLUDED_DEMO_MERCHANT_ID}'
    ${whereClause}
  `;
}

export async function getAdminDashboardSnapshot(): Promise<AdminDashboardSnapshot> {
  const pool = requirePool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS account_deletion_requests (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      vpa TEXT,
      scope TEXT NOT NULL,
      reason TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  const hasInstallCol = await hasDeviceInstallationColumn(pool);
  const dedupCte = buildDedupActiveDevicesCte(hasInstallCol);

  const [
    merchantsRes,
    devicesRes,
    deviceAggRes,
    invAggRes,
    recentInvRes,
    delReqRes,
    auditRes,
  ] = await Promise.all([
    pool.query(`${buildMerchantSelectSql(hasInstallCol)} ORDER BY m.created_at DESC`),
    pool.query(`
      WITH ${dedupCte}
      SELECT
        d.device_id,
        d.merchant_id,
        COALESCE(m.business_name, d.merchant_id) AS business_name,
        d.device_name,
        d.role,
        d.cashier_phone,
        d.revoked,
        d.last_seen_at,
        d.created_at
      FROM dedup_active_devices d
      LEFT JOIN merchants m ON m.merchant_id = d.merchant_id
      ORDER BY d.last_seen_at DESC, d.created_at DESC
      LIMIT 250
    `),
    pool.query(`
      WITH ${dedupCte}
      SELECT
        COUNT(*) AS total_registered,
        COUNT(*) AS active_devices,
        COUNT(*) FILTER (WHERE role = 'cashier') AS active_cashiers
      FROM dedup_active_devices
    `),
    pool.query(
      `SELECT COALESCE(SUM(CASE WHEN status = 'PAID' THEN amount ELSE 0 END), 0) AS total_rev
       FROM subscription_invoices
       WHERE merchant_id <> $1`,
      [EXCLUDED_DEMO_MERCHANT_ID]
    ),
    pool.query(
      `SELECT i.*, COALESCE(m.business_name, i.merchant_id) AS business_name
       FROM subscription_invoices i
       LEFT JOIN merchants m ON m.merchant_id = i.merchant_id
       WHERE i.merchant_id <> $1
       ORDER BY i.created_at DESC
       LIMIT 250`,
      [EXCLUDED_DEMO_MERCHANT_ID]
    ),
    pool.query(
      `SELECT id, phone, vpa, scope, reason, status, created_at
       FROM account_deletion_requests
       ORDER BY created_at DESC
       LIMIT 100`
    ),
    pool.query(
      `SELECT id, action, target_type, target_id, summary, created_at
       FROM admin_audit_logs
       ORDER BY created_at DESC
       LIMIT 150`
    ),
  ]);

  const merchants: AdminMerchantRow[] = merchantsRes.rows.map((r) =>
    mapMerchantRow(r as Record<string, unknown>)
  );

  const devices: AdminDeviceRow[] = devicesRes.rows.map((d) => ({
    deviceId: String(d.device_id),
    merchantId: String(d.merchant_id),
    businessName: String(d.business_name || d.merchant_id),
    deviceName: String(d.device_name || d.device_id),
    role: String(d.role || 'cashier'),
    cashierPhone: d.cashier_phone ? String(d.cashier_phone) : null,
    revoked: Boolean(d.revoked),
    lastSeenAt: new Date(d.last_seen_at).toISOString(),
    createdAt: new Date(d.created_at).toISOString(),
  }));

  const totalMerchants = merchants.length;
  let activePaidCount = 0;
  let trialCount = 0;
  let expiredCount = 0;
  let cancelledCount = 0;
  let noPlanCount = 0;
  let mrr = 0;

  const planCounts: Record<AdminPlanId, { count: number; mrrShare: number }> = {
    annual: { count: 0, mrrShare: 0 },
    quarterly: { count: 0, mrrShare: 0 },
    monthly: { count: 0, mrrShare: 0 },
    trial: { count: 0, mrrShare: 0 },
    none: { count: 0, mrrShare: 0 },
  };

  for (const m of merchants) {
    const st = m.subscription.status;
    const pid = m.subscription.planId;
    if (st === 'active') activePaidCount += 1;
    else if (st === 'trial') trialCount += 1;
    else if (st === 'cancelled') cancelledCount += 1;
    else if (st === 'expired') expiredCount += 1;
    else noPlanCount += 1;

    if ((st === 'active' || st === 'cancelled') && pid !== 'trial' && pid !== 'none') {
      const meta = PLAN_PRICES[pid];
      const baseAmount = m.subscription.maxAmount > 0 ? m.subscription.maxAmount : meta.amount;
      const monthlyShare = Math.round(baseAmount / meta.months);
      mrr += monthlyShare;
      planCounts[pid].count += 1;
      planCounts[pid].mrrShare += monthlyShare;
    } else if (st === 'trial') {
      planCounts.trial.count += 1;
    } else if (st === 'none') {
      planCounts.none.count += 1;
    }
  }

  const paidOrCancelled = activePaidCount + cancelledCount;
  const trialConversionRate =
    totalMerchants > 0 ? Math.round((paidOrCancelled / totalMerchants) * 100) : 0;

  const totalDevicesRegistered = Number(deviceAggRes.rows[0]?.total_registered || 0);
  const totalDevices = Number(deviceAggRes.rows[0]?.active_devices || 0);
  const activeCashiers = Number(deviceAggRes.rows[0]?.active_cashiers || 0);
  const totalSubscriptionRevenue = Number(invAggRes.rows[0]?.total_rev || 0);

  const nowMs = Date.now();
  const soonWindowMs = 48 * 60 * 60 * 1000;
  let expiringSoonCount = 0;
  let failedMandatesCount = 0;
  for (const m of merchants) {
    if (m.subscription.status === 'trial' || m.subscription.status === 'active') {
      const endIso = m.subscription.currentPeriodEnd ?? m.subscription.trialEndsAt;
      if (endIso) {
        const diff = new Date(endIso).getTime() - nowMs;
        if (diff > 0 && diff <= soonWindowMs) {
          expiringSoonCount += 1;
        }
      }
    }
    const ms = (m.subscription.mandateStatus || '').toLowerCase();
    if (
      m.subscription.planId !== 'none' &&
      m.subscription.status !== 'cancelled' &&
      ['failed', 'halted', 'paused', 'cancelled'].includes(ms)
    ) {
      failedMandatesCount += 1;
    }
  }

  const recentInvoices: AdminInvoiceRow[] = recentInvRes.rows.map((inv) => ({
    id: String(inv.id),
    merchantId: String(inv.merchant_id),
    businessName: String(inv.business_name || inv.merchant_id),
    title: String(inv.title || '—'),
    planId: String(inv.plan_id || '—'),
    amount: Number(inv.amount || 0),
    creditApplied: Number(inv.credit_applied || 0),
    status: String(inv.status || '—'),
    paymentMethod: String(inv.payment_method || '—'),
    externalPaymentId: inv.external_payment_id ? String(inv.external_payment_id) : null,
    createdAt: new Date(inv.created_at).toISOString(),
  }));

  const deletionRequests: AdminDeletionRequestRow[] = delReqRes.rows.map((r) => ({
    id: String(r.id),
    phone: String(r.phone),
    vpa: r.vpa ? String(r.vpa) : null,
    scope: String(r.scope || 'full_account'),
    reason: r.reason ? String(r.reason) : null,
    status: String(r.status || 'PENDING'),
    createdAt: new Date(r.created_at).toISOString(),
  }));

  const pendingDeletionCount = deletionRequests.filter((r) => r.status === 'PENDING').length;

  const auditLogs: AdminAuditLogRow[] = auditRes.rows.map((a) => ({
    id: String(a.id),
    action: String(a.action),
    targetType: String(a.target_type),
    targetId: String(a.target_id),
    summary: String(a.summary),
    createdAt: new Date(a.created_at).toISOString(),
  }));

  const breakdownSpecs: Array<{ planId: AdminPlanId; label: string }> = [
    { planId: 'annual', label: 'Annual Pro' },
    { planId: 'quarterly', label: 'Quarterly Saver' },
    { planId: 'monthly', label: 'Monthly Pro' },
    { planId: 'trial', label: '1-Day Trial' },
    ...(planCounts.none.count > 0
      ? [{ planId: 'none' as const, label: 'No Plan Assigned' }]
      : []),
  ];

  const planBreakdown: AdminOverviewMetrics['planBreakdown'] = breakdownSpecs.map((item) => {
    const stat = planCounts[item.planId];
    return {
      planId: item.planId,
      label: item.label,
      count: stat.count,
      mrrShare: stat.mrrShare,
      pct: totalMerchants > 0 ? Math.round((stat.count / totalMerchants) * 100) : 0,
    };
  });

  return {
    overview: {
      dataSource: 'postgres',
      mrr,
      arr: mrr * 12,
      totalSubscriptionRevenue,
      totalMerchants,
      activePaidCount,
      trialCount,
      expiredCount,
      cancelledCount,
      noPlanCount,
      trialConversionRate,
      totalDevices,
      totalDevicesRegistered,
      activeCashiers,
      expiringSoonCount,
      failedMandatesCount,
      pendingDeletionCount,
      planBreakdown,
    },
    merchants,
    devices,
    recentInvoices,
    deletionRequests,
    auditLogs,
    fetchedAt: new Date().toISOString(),
  };
}

export async function getAdminMerchantDetail(
  merchantId: string
): Promise<AdminMerchantDetail | null> {
  if (merchantId === EXCLUDED_DEMO_MERCHANT_ID) return null;
  const pool = requirePool();
  const hasInstallCol = await hasDeviceInstallationColumn(pool);
  const merchantDedupCte = buildDedupActiveDevicesCte(hasInstallCol, 'AND d.merchant_id = $1');

  const [merchantRes, invRes, devRes] = await Promise.all([
    pool.query(
      `${buildMerchantSelectSql(hasInstallCol, 'AND m.merchant_id = $1')} LIMIT 1`,
      [merchantId]
    ),
    pool.query(
      `SELECT * FROM subscription_invoices WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [merchantId]
    ),
    pool.query(
      `WITH ${merchantDedupCte}
       SELECT d.*, m.business_name
       FROM dedup_active_devices d
       LEFT JOIN merchants m ON m.merchant_id = d.merchant_id
       ORDER BY d.last_seen_at DESC, d.created_at DESC`,
      [merchantId]
    ),
  ]);

  if (!merchantRes.rows[0]) return null;
  const merchant = mapMerchantRow(merchantRes.rows[0] as Record<string, unknown>);

  return {
    merchant,
    invoices: invRes.rows.map((inv) => ({
      id: String(inv.id),
      merchantId: String(inv.merchant_id),
      title: String(inv.title || '—'),
      planId: String(inv.plan_id || '—'),
      amount: Number(inv.amount || 0),
      creditApplied: Number(inv.credit_applied || 0),
      status: String(inv.status || '—'),
      paymentMethod: String(inv.payment_method || '—'),
      externalPaymentId: inv.external_payment_id ? String(inv.external_payment_id) : null,
      createdAt: new Date(inv.created_at).toISOString(),
    })),
    devices: devRes.rows.map((d) => ({
      deviceId: String(d.device_id),
      merchantId: String(d.merchant_id),
      businessName: String(d.business_name || merchant.businessName),
      deviceName: String(d.device_name || d.device_id),
      role: String(d.role || 'cashier'),
      cashierPhone: d.cashier_phone ? String(d.cashier_phone) : null,
      revoked: Boolean(d.revoked),
      lastSeenAt: new Date(d.last_seen_at).toISOString(),
      createdAt: new Date(d.created_at).toISOString(),
    })),
  };
}

export async function performMerchantAdminAction(input: {
  merchantId: string;
  action: 'extend_trial' | 'activate_plan' | 'cancel_subscription' | 'expire_now';
  planId?: 'monthly' | 'quarterly' | 'annual';
}): Promise<void> {
  const pool = requirePool();
  const now = new Date();

  if (input.action === 'extend_trial') {
    const nextEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    await pool.query(
      `INSERT INTO merchant_subscriptions (
         merchant_id, plan_id, status, billing_mode, preferred_method, autopay_app_id,
         gateway, mandate_status, max_amount, trial_started_at, trial_ends_at,
         current_period_start, current_period_end, auto_renew, updated_at
       ) VALUES ($1, 'trial', 'trial', 'autopay', 'any', 'paytm', 'razorpay', 'pending', 79, $2, $3, $2, $3, TRUE, NOW())
       ON CONFLICT (merchant_id) DO UPDATE SET
         plan_id = 'trial',
         status = 'trial',
         trial_ends_at = GREATEST(merchant_subscriptions.trial_ends_at, $2::timestamptz) + INTERVAL '1 day',
         current_period_end = GREATEST(merchant_subscriptions.current_period_end, $2::timestamptz) + INTERVAL '1 day',
         cancelled_at = NULL,
         updated_at = NOW()`,
      [input.merchantId, now.toISOString(), nextEnd.toISOString()]
    );
    return;
  }

  if (input.action === 'activate_plan') {
    const planKey = input.planId || 'monthly';
    const meta = PLAN_PRICES[planKey];
    const endDate = new Date(now.getTime() + meta.days * 24 * 60 * 60 * 1000);

    await pool.query(
      `INSERT INTO merchant_subscriptions (
         merchant_id, plan_id, status, billing_mode, preferred_method, autopay_app_id,
         gateway, mandate_status, max_amount, current_period_start, current_period_end,
         auto_renew, cancelled_at, updated_at
       ) VALUES ($1, $2, 'active', 'autopay', 'any', 'paytm', 'razorpay', 'active', $3, $4, $5, TRUE, NULL, NOW())
       ON CONFLICT (merchant_id) DO UPDATE SET
         plan_id = $2,
         status = 'active',
         mandate_status = 'active',
         max_amount = $3,
         current_period_start = $4,
         current_period_end = $5,
         auto_renew = TRUE,
         cancelled_at = NULL,
         updated_at = NOW()`,
      [input.merchantId, planKey, meta.amount, now.toISOString(), endDate.toISOString()]
    );

    const invId = `inv_adm_${Date.now()}`;
    await pool.query(
      `INSERT INTO subscription_invoices (id, merchant_id, title, plan_id, amount, status, payment_method)
       VALUES ($1, $2, $3, $4, $5, 'PAID', 'Admin Grant')`,
      [invId, input.merchantId, `${meta.name} (Admin Activated)`, planKey, meta.amount]
    );
    return;
  }

  if (input.action === 'cancel_subscription') {
    await pool.query(
      `UPDATE merchant_subscriptions
       SET status = 'cancelled',
           auto_renew = FALSE,
           mandate_status = 'cancelled',
           cancelled_at = NOW(),
           updated_at = NOW()
       WHERE merchant_id = $1`,
      [input.merchantId]
    );
    return;
  }

  if (input.action === 'expire_now') {
    await pool.query(
      `INSERT INTO merchant_subscriptions (
         merchant_id, plan_id, status, current_period_end, auto_renew, updated_at
       ) VALUES ($1, 'trial', 'expired', NOW(), FALSE, NOW())
       ON CONFLICT (merchant_id) DO UPDATE SET
         status = 'expired',
         auto_renew = FALSE,
         current_period_end = NOW(),
         updated_at = NOW()`,
      [input.merchantId]
    );
  }

  await recordAdminAudit(
    pool,
    input.action,
    'merchant',
    input.merchantId,
    input.planId ? `${input.action} (${input.planId})` : input.action
  );
}

async function recordAdminAudit(
  pool: Pool,
  action: string,
  targetType: string,
  targetId: string,
  summary: string
): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const id = `AUD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  await pool.query(
    `INSERT INTO admin_audit_logs (id, action, target_type, target_id, summary) VALUES ($1, $2, $3, $4, $5)`,
    [id, action, targetType, targetId, summary]
  );
}

export async function restoreDeviceAdminAction(deviceId: string): Promise<void> {
  const pool = requirePool();
  await pool.query(`UPDATE devices SET revoked = FALSE WHERE device_id = $1`, [deviceId]);
  await recordAdminAudit(pool, 'restore_device', 'device', deviceId, `Restored device ${deviceId}`);
}

export async function updateDeletionRequestStatusAction(
  requestId: string,
  status: 'PROCESSED' | 'DISMISSED'
): Promise<void> {
  const pool = requirePool();
  await pool.query(`UPDATE account_deletion_requests SET status = $2 WHERE id = $1`, [
    requestId,
    status,
  ]);
  await recordAdminAudit(
    pool,
    status === 'PROCESSED' ? 'process_deletion' : 'dismiss_deletion',
    'deletion_request',
    requestId,
    `Marked deletion request ${requestId} as ${status}`
  );
}

export async function revokeDeviceAdminAction(deviceId: string): Promise<void> {
  const pool = requirePool();
  const hasInstallCol = await hasDeviceInstallationColumn(pool);

  const infoRes = await pool.query(
    hasInstallCol
      ? `SELECT device_id, merchant_id, role, cashier_phone, device_name, installation_id
         FROM devices WHERE device_id = $1 LIMIT 1`
      : `SELECT device_id, merchant_id, role, cashier_phone, device_name
         FROM devices WHERE device_id = $1 LIMIT 1`,
    [deviceId]
  );

  const row = infoRes.rows[0];
  if (!row) {
    await pool.query(`UPDATE devices SET revoked = TRUE WHERE device_id = $1`, [deviceId]);
    return;
  }

  if (hasInstallCol && row.installation_id) {
    await pool.query(
      `UPDATE devices
       SET revoked = TRUE
       WHERE merchant_id = $1
         AND (device_id = $2 OR installation_id = $3)`,
      [row.merchant_id, deviceId, row.installation_id]
    );
    return;
  }

  await pool.query(
    `UPDATE devices
     SET revoked = TRUE
     WHERE merchant_id = $1
       AND role = $2
       AND (
         device_id = $3
         OR (
           ${hasInstallCol ? 'installation_id IS NULL AND ' : ''}
           COALESCE(NULLIF(LOWER(TRIM(cashier_phone)), ''), LOWER(TRIM(device_name)))
           = COALESCE(NULLIF(LOWER(TRIM($4::text)), ''), LOWER(TRIM($5::text)))
         )
       )`,
    [row.merchant_id, row.role, deviceId, row.cashier_phone ?? null, row.device_name ?? '']
  );
  await recordAdminAudit(pool, 'revoke_device', 'device', deviceId, `Revoked device ${deviceId} (${row.merchant_id})`);
}
