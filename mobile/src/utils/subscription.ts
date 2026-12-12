import type {
  MandateStatus,
  PaymentMethodPreference,
  SubscriptionBillingMode,
  SubscriptionInvoice,
  SubscriptionPlanId,
  SubscriptionState,
  SubscriptionStatus,
  UpiAutopayAppId,
} from '../types/soundbox';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

export interface SubscriptionPlanMeta {
  id: SubscriptionPlanId;
  name: string;
  shortName: string;
  price: number;
  effectiveMonthlyPrice: number;
  durationDays: number;
  billingLabel: string;
  badge?: string;
  savingsPercent: number;
  annualSavingsVsMonthly: number;
  features: string[];
}

export const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, SubscriptionPlanMeta> = {
  trial: {
    id: 'trial',
    name: '1-Day Free Trial',
    shortName: 'Free Trial',
    price: 0,
    effectiveMonthlyPrice: 0,
    durationDays: 1,
    billingLabel: '₹0 today • 24h trial',
    savingsPercent: 0,
    annualSavingsVsMonthly: 0,
    features: [
      'Instant UPI voice alerts on your phone',
      'All 8 Indian languages & custom voices',
      'Multi-cashier real-time shop sync',
      'Zero setup charges • Cancel anytime',
    ],
  },
  monthly: {
    id: 'monthly',
    name: 'Monthly Pro',
    shortName: 'Monthly',
    price: 79,
    effectiveMonthlyPrice: 79,
    durationDays: 30,
    billingLabel: '₹79 / month',
    savingsPercent: 0,
    annualSavingsVsMonthly: 0,
    features: [
      'Unlimited UPI payment announcements',
      'All 8 regional languages & speed presets',
      'Multi-cashier live sync & test ring',
      'Full payment reports & CSV exports',
    ],
  },
  quarterly: {
    id: 'quarterly',
    name: 'Quarterly Saver',
    shortName: 'Quarterly',
    price: 199,
    effectiveMonthlyPrice: 66,
    durationDays: 90,
    billingLabel: '₹199 / 3 months',
    badge: 'SAVE 16%',
    savingsPercent: 16,
    annualSavingsVsMonthly: 152,
    features: [
      'Everything in Monthly Pro included',
      'Effective ₹66/month (save ₹38/quarter)',
      'Priority cloud payment sync backup',
      'Only 4 renewals per year',
    ],
  },
  annual: {
    id: 'annual',
    name: 'Annual Pro',
    shortName: 'Annual',
    price: 599,
    effectiveMonthlyPrice: 49,
    durationDays: 365,
    billingLabel: '₹599 / year',
    badge: 'BEST VALUE • 38% OFF',
    savingsPercent: 38,
    annualSavingsVsMonthly: 349,
    features: [
      'Everything in Monthly Pro included',
      'Lowest rate: ₹49/mo effective',
      'Saves ₹349/year (4+ months free)',
      '12-month price-lock protection',
    ],
  },
};

export const UPGRADE_PLAN_ORDER: Array<'monthly' | 'quarterly' | 'annual'> = [
  'monthly',
  'quarterly',
  'annual',
];

export interface UpiAutopayAppMeta {
  id: UpiAutopayAppId;
  label: string;
  shortLabel: string;
  subtitle: string;
  accentColor: string;
}

export const AUTOPAY_APPS: Record<UpiAutopayAppId, UpiAutopayAppMeta> = {
  paytm: {
    id: 'paytm',
    label: 'Paytm',
    shortLabel: 'Paytm AutoPay',
    subtitle: 'Instant UPI AutoPay mandate',
    accentColor: '#00BAF2',
  },
  phonepe: {
    id: 'phonepe',
    label: 'PhonePe',
    shortLabel: 'PhonePe AutoPay',
    subtitle: 'Recommended UPI AutoPay app',
    accentColor: '#5F259F',
  },
  gpay: {
    id: 'gpay',
    label: 'GPay',
    shortLabel: 'Google Pay AutoPay',
    subtitle: 'Google Pay UPI AutoPay',
    accentColor: '#1A73E8',
  },
  upi: {
    id: 'upi',
    label: 'Any UPI App',
    shortLabel: 'UPI AutoPay',
    subtitle: 'BHIM, Amazon Pay, Cred & others',
    accentColor: '#0E9F6E',
  },
};

export interface PaymentMethodMeta {
  id: PaymentMethodPreference;
  label: string;
  subtitle: string;
  icon: string;
}

export const PAYMENT_METHOD_OPTIONS: PaymentMethodMeta[] = [
  {
    id: 'any',
    label: 'Any Method',
    subtitle: 'UPI, Cards, NetBanking & Wallets',
    icon: 'credit-card-check-outline',
  },
  {
    id: 'upi',
    label: 'UPI',
    subtitle: 'PhonePe, GPay, Paytm, BHIM',
    icon: 'qrcode-scan',
  },
  {
    id: 'card',
    label: 'Card',
    subtitle: 'Credit / Debit Card',
    icon: 'credit-card-outline',
  },
  {
    id: 'netbanking',
    label: 'NetBanking',
    subtitle: 'Bank e-Mandate / NetBanking',
    icon: 'bank-outline',
  },
  {
    id: 'wallet',
    label: 'Wallets',
    subtitle: 'Paytm, PhonePe & supported wallets',
    icon: 'wallet-outline',
  },
];

export function normalizeBillingMode(mode?: string | null): SubscriptionBillingMode {
  return mode === 'manual' ? 'manual' : 'autopay';
}

export function normalizePreferredMethod(
  method?: string | null
): PaymentMethodPreference {
  if (
    method === 'upi' ||
    method === 'card' ||
    method === 'netbanking' ||
    method === 'wallet'
  ) {
    return method;
  }
  return 'any';
}

export interface TimelineMilestone {
  id: string;
  state: 'done' | 'current' | 'upcoming' | 'alert';
  tag: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  amountLabel?: string;
}

export interface UpgradeWindowGuidance {
  urgency: 'optimal' | 'soon' | 'urgent' | 'best_plan';
  badge: string;
  title: string;
  advice: string;
  recommendedPlanId: 'quarterly' | 'annual';
  monthlySavingsPercent: number;
  annualSavingsAmount: number;
}

export interface SubscriptionTimelineSnapshot {
  reconciledState: SubscriptionState;
  plan: SubscriptionPlanMeta;
  autopayApp: UpiAutopayAppMeta;
  billingMode: SubscriptionBillingMode;
  preferredMethod: PaymentMethodPreference;
  paymentMethodMeta: PaymentMethodMeta;
  mandateStatus: MandateStatus;
  status: SubscriptionStatus;
  statusLabel: string;
  statusTone: 'primary' | 'success' | 'warning' | 'danger';
  countdownHeadline: string;
  remainingShort: string;
  nextActionSummary: string;
  progressRatio: number;
  elapsedLabel: string;
  remainingLabel: string;
  startDateLabel: string;
  endDateLabel: string;
  upgradeWindow: UpgradeWindowGuidance;
  milestones: TimelineMilestone[];
}

export interface UpgradePreview {
  targetPlan: SubscriptionPlanMeta;
  basePrice: number;
  prorationCredit: number;
  payableToday: number;
  nextRenewalIso: string;
  nextRenewalLabel: string;
  isCurrentPlan: boolean;
  isDowngrade: boolean;
}

export function normalizeAutopayAppId(id?: string | null): UpiAutopayAppId {
  if (id === 'paytm' || id === 'phonepe' || id === 'gpay' || id === 'upi') {
    return id;
  }
  return 'paytm';
}

function parseMs(iso?: string | null, fallbackMs = Date.now()): number {
  if (!iso) return fallbackMs;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : fallbackMs;
}

function toValidDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatShortDate(value: string | number | Date): string {
  const date = toValidDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatCompactDate(value: string | number | Date): string {
  const date = toValidDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatDateTimeCompact(value: string | number | Date): string {
  const date = toValidDate(value);
  if (!date) return '—';
  const datePart = formatCompactDate(date);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${datePart}, ${timePart}`;
}

export function formatRemainingDuration(remainingMs: number): string {
  if (remainingMs <= 0) return 'Ended';
  if (remainingMs < HOUR_MS) {
    const mins = Math.max(1, Math.ceil(remainingMs / (60 * 1000)));
    return `${mins}m left`;
  }
  if (remainingMs < 48 * HOUR_MS) {
    const hours = Math.floor(remainingMs / HOUR_MS);
    const mins = Math.floor((remainingMs % HOUR_MS) / (60 * 1000));
    return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
  }
  const days = Math.ceil(remainingMs / DAY_MS);
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

export function buildDefaultSubscription(
  now: Date = new Date(),
  autopayAppId: UpiAutopayAppId = 'paytm',
  billingMode: SubscriptionBillingMode = 'autopay',
  preferredMethod: PaymentMethodPreference = 'any'
): SubscriptionState {
  const startMs = now.getTime();
  const endMs = startMs + DAY_MS;
  const appMeta = AUTOPAY_APPS[normalizeAutopayAppId(autopayAppId)];
  const cleanMode = normalizeBillingMode(billingMode);
  const cleanMethod = normalizePreferredMethod(preferredMethod);
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();

  return {
    planId: 'trial',
    status: 'trial',
    billingMode: cleanMode,
    preferredMethod: cleanMethod,
    autopayAppId: appMeta.id,
    gateway: 'razorpay',
    gatewaySubscriptionId: null,
    gatewayOrderId: null,
    gatewayPaymentId: null,
    mandateStatus: cleanMode === 'manual' ? 'manual' : 'pending',
    maxAmount: 79,
    trialStartedAt: startIso,
    trialEndsAt: endIso,
    currentPeriodStart: startIso,
    currentPeriodEnd: endIso,
    autoRenew: cleanMode === 'autopay',
    reminderEnabled: true,
    cancelledAt: null,
    invoices: [
      {
        id: `inv_trial_${startMs}`,
        date: startIso,
        title:
          cleanMode === 'autopay'
            ? '1-Day Free Trial Started (AutoPay Ready)'
            : '1-Day Free Trial Started (Manual Mode)',
        planId: 'trial',
        amount: 0,
        status: 'TRIAL',
        paymentMethod:
          cleanMethod === 'upi' || cleanMethod === 'any'
            ? appMeta.shortLabel
            : PAYMENT_METHOD_OPTIONS.find((m) => m.id === cleanMethod)?.label || 'Razorpay',
      },
    ],
  };
}

export function reconcileSubscriptionState(
  rawSub?: SubscriptionState | null,
  now: Date = new Date()
): SubscriptionState {
  if (!rawSub) {
    return buildDefaultSubscription(now);
  }

  const nowMs = now.getTime();
  const appId = normalizeAutopayAppId(rawSub.autopayAppId);
  const appMeta = AUTOPAY_APPS[appId];

  let next: SubscriptionState = {
    ...rawSub,
    autopayAppId: appId,
    invoices: Array.isArray(rawSub.invoices) ? rawSub.invoices : [],
  };
  let changed = false;

  // Trial expiry progression
  if (next.status === 'trial') {
    const trialEndMs = parseMs(next.trialEndsAt || next.currentPeriodEnd, nowMs + DAY_MS);
    if (nowMs >= trialEndMs) {
      changed = true;
      if (next.autoRenew) {
        const monthlyPlan = SUBSCRIPTION_PLANS.monthly;
        let cycleStartMs = trialEndMs;
        let cycleEndMs = cycleStartMs + monthlyPlan.durationDays * DAY_MS;
        let guard = 0;
        const addedInvoices: SubscriptionInvoice[] = [];

        while (nowMs >= cycleEndMs && guard < 24) {
          addedInvoices.push({
            id: `inv_auto_${cycleStartMs}`,
            date: new Date(cycleStartMs).toISOString(),
            title: `${monthlyPlan.name} Renewal`,
            planId: 'monthly',
            amount: monthlyPlan.price,
            status: 'PAID',
            paymentMethod: appMeta.shortLabel,
          });
          cycleStartMs = cycleEndMs;
          cycleEndMs = cycleStartMs + monthlyPlan.durationDays * DAY_MS;
          guard += 1;
        }

        addedInvoices.push({
          id: `inv_auto_${cycleStartMs}`,
          date: new Date(cycleStartMs).toISOString(),
          title: `${monthlyPlan.name} Activated`,
          planId: 'monthly',
          amount: monthlyPlan.price,
          status: 'PAID',
          paymentMethod: appMeta.shortLabel,
        });

        next = {
          ...next,
          planId: 'monthly',
          status: 'active',
          currentPeriodStart: new Date(cycleStartMs).toISOString(),
          currentPeriodEnd: new Date(cycleEndMs).toISOString(),
          invoices: [...addedInvoices.reverse(), ...next.invoices].slice(0, 20),
        };
      } else {
        next = {
          ...next,
          status: 'expired',
          currentPeriodEnd: new Date(trialEndMs).toISOString(),
        };
      }
    }
  }

  // Active paid cycle progression
  if (next.status === 'active') {
    const plan = SUBSCRIPTION_PLANS[next.planId] || SUBSCRIPTION_PLANS.monthly;
    let periodEndMs = parseMs(next.currentPeriodEnd, nowMs + plan.durationDays * DAY_MS);
    if (nowMs >= periodEndMs) {
      changed = true;
      if (next.autoRenew) {
        let cycleStartMs = periodEndMs;
        let cycleEndMs = cycleStartMs + plan.durationDays * DAY_MS;
        let guard = 0;
        const addedInvoices: SubscriptionInvoice[] = [];

        while (nowMs >= cycleEndMs && guard < 24) {
          addedInvoices.push({
            id: `inv_ren_${cycleStartMs}`,
            date: new Date(cycleStartMs).toISOString(),
            title: `${plan.name} Renewal`,
            planId: plan.id,
            amount: plan.price,
            status: 'PAID',
            paymentMethod: appMeta.shortLabel,
          });
          cycleStartMs = cycleEndMs;
          cycleEndMs = cycleStartMs + plan.durationDays * DAY_MS;
          guard += 1;
        }

        addedInvoices.push({
          id: `inv_ren_${cycleStartMs}`,
          date: new Date(cycleStartMs).toISOString(),
          title: `${plan.name} Renewal`,
          planId: plan.id,
          amount: plan.price,
          status: 'PAID',
          paymentMethod: appMeta.shortLabel,
        });

        next = {
          ...next,
          currentPeriodStart: new Date(cycleStartMs).toISOString(),
          currentPeriodEnd: new Date(cycleEndMs).toISOString(),
          invoices: [...addedInvoices.reverse(), ...next.invoices].slice(0, 20),
        };
      } else {
        next = {
          ...next,
          status: 'expired',
        };
      }
    }
  }

  // Cancelled plan reaching end of paid/trial access window
  if (next.status === 'cancelled') {
    const endMs = parseMs(next.currentPeriodEnd, nowMs);
    if (nowMs >= endMs) {
      changed = true;
      next = {
        ...next,
        status: 'expired',
        autoRenew: false,
      };
    }
  }

  return changed ? next : rawSub;
}

export function calculateUpgradePreview(
  rawSub: SubscriptionState | null | undefined,
  targetPlanId: 'monthly' | 'quarterly' | 'annual',
  now: Date = new Date()
): UpgradePreview {
  const sub = reconcileSubscriptionState(rawSub, now);
  const targetPlan = SUBSCRIPTION_PLANS[targetPlanId];
  const currentPlan = SUBSCRIPTION_PLANS[sub.planId] || SUBSCRIPTION_PLANS.monthly;
  const nowMs = now.getTime();
  const startMs = parseMs(sub.currentPeriodStart, nowMs);
  const endMs = parseMs(sub.currentPeriodEnd, nowMs);
  const totalMs = Math.max(1, endMs - startMs);
  const remainingMs = Math.max(0, endMs - nowMs);

  const isCurrentPlan =
    sub.status !== 'expired' && sub.planId === targetPlanId;

  const isDowngrade =
    sub.status === 'active' &&
    currentPlan.durationDays > targetPlan.durationDays;

  let prorationCredit = 0;
  if (
    (sub.status === 'active' || sub.status === 'cancelled') &&
    sub.planId !== 'trial' &&
    !isCurrentPlan &&
    targetPlan.durationDays > currentPlan.durationDays &&
    remainingMs > 0
  ) {
    const unusedFraction = Math.min(1, remainingMs / totalMs);
    prorationCredit = Math.floor(currentPlan.price * unusedFraction);
  }

  const payableToday = Math.max(0, targetPlan.price - prorationCredit);
  const nextRenewalMs = nowMs + targetPlan.durationDays * DAY_MS;

  return {
    targetPlan,
    basePrice: targetPlan.price,
    prorationCredit,
    payableToday,
    nextRenewalIso: new Date(nextRenewalMs).toISOString(),
    nextRenewalLabel: formatShortDate(nextRenewalMs),
    isCurrentPlan,
    isDowngrade,
  };
}

export function upgradeSubscriptionPlanState(
  rawSub: SubscriptionState | null | undefined,
  targetPlanId: 'monthly' | 'quarterly' | 'annual',
  now: Date = new Date()
): { subscription: SubscriptionState; preview: UpgradePreview } {
  const current = reconcileSubscriptionState(rawSub, now);
  const preview = calculateUpgradePreview(current, targetPlanId, now);
  const appMeta = AUTOPAY_APPS[normalizeAutopayAppId(current.autopayAppId)];
  const nowIso = now.toISOString();

  const invoice: SubscriptionInvoice = {
    id: `inv_upg_${now.getTime()}`,
    date: nowIso,
    title:
      current.status === 'trial'
        ? `Upgraded from Trial to ${preview.targetPlan.name}`
        : current.status === 'expired'
          ? `Reactivated ${preview.targetPlan.name}`
          : `Switched to ${preview.targetPlan.name}`,
    planId: targetPlanId,
    amount: preview.payableToday,
    ...(preview.prorationCredit > 0 ? { creditApplied: preview.prorationCredit } : {}),
    status: 'PAID',
    paymentMethod: appMeta.shortLabel,
  };

  const next: SubscriptionState = {
    ...current,
    planId: targetPlanId,
    status: 'active',
    currentPeriodStart: nowIso,
    currentPeriodEnd: preview.nextRenewalIso,
    autoRenew: true,
    cancelledAt: null,
    invoices: [invoice, ...current.invoices].slice(0, 20),
  };

  return { subscription: next, preview };
}

export function cancelSubscriptionAutopayState(
  rawSub: SubscriptionState | null | undefined,
  now: Date = new Date()
): SubscriptionState {
  const current = reconcileSubscriptionState(rawSub, now);
  if (current.status === 'expired') {
    return { ...current, autoRenew: false };
  }
  return {
    ...current,
    status: 'cancelled',
    autoRenew: false,
    cancelledAt: now.toISOString(),
  };
}

export function resumeSubscriptionAutopayState(
  rawSub: SubscriptionState | null | undefined,
  now: Date = new Date()
): SubscriptionState {
  const current = reconcileSubscriptionState(rawSub, now);
  if (current.status === 'expired') {
    // Expired plans require selecting/activating a plan rather than resuming an ended window
    return current;
  }
  const nextStatus: SubscriptionStatus =
    current.planId === 'trial' ? 'trial' : 'active';
  return {
    ...current,
    status: nextStatus,
    autoRenew: true,
    cancelledAt: null,
  };
}

export function changeSubscriptionAutopayAppState(
  rawSub: SubscriptionState | null | undefined,
  autopayAppId: UpiAutopayAppId,
  now: Date = new Date()
): SubscriptionState {
  const current = reconcileSubscriptionState(rawSub, now);
  return {
    ...current,
    autopayAppId: normalizeAutopayAppId(autopayAppId),
  };
}

export function toggleSubscriptionReminderState(
  rawSub: SubscriptionState | null | undefined,
  enabled: boolean,
  now: Date = new Date()
): SubscriptionState {
  const current = reconcileSubscriptionState(rawSub, now);
  return {
    ...current,
    reminderEnabled: enabled,
  };
}

export function setSubscriptionPreferencesState(
  rawSub: SubscriptionState | null | undefined,
  prefs: {
    billingMode?: SubscriptionBillingMode;
    preferredMethod?: PaymentMethodPreference;
    autopayAppId?: UpiAutopayAppId;
    reminderEnabled?: boolean;
  },
  now: Date = new Date()
): SubscriptionState {
  const current = reconcileSubscriptionState(rawSub, now);
  const nextMode =
    prefs.billingMode !== undefined
      ? normalizeBillingMode(prefs.billingMode)
      : normalizeBillingMode(current.billingMode);
  const nextMethod =
    prefs.preferredMethod !== undefined
      ? normalizePreferredMethod(prefs.preferredMethod)
      : normalizePreferredMethod(current.preferredMethod);
  const nextApp =
    prefs.autopayAppId !== undefined
      ? normalizeAutopayAppId(prefs.autopayAppId)
      : normalizeAutopayAppId(current.autopayAppId);

  return {
    ...current,
    billingMode: nextMode,
    preferredMethod: nextMethod,
    autopayAppId: nextApp,
    ...(prefs.reminderEnabled !== undefined
      ? { reminderEnabled: prefs.reminderEnabled }
      : {}),
    autoRenew:
      nextMode === 'manual'
        ? false
        : current.status === 'cancelled' || current.status === 'expired'
          ? false
          : true,
  };
}

export function getSubscriptionTimelineSnapshot(
  rawSub: SubscriptionState | null | undefined,
  now: Date = new Date()
): SubscriptionTimelineSnapshot {
  const sub = reconcileSubscriptionState(rawSub, now);
  const plan = SUBSCRIPTION_PLANS[sub.planId] || SUBSCRIPTION_PLANS.monthly;
  const autopayApp = AUTOPAY_APPS[normalizeAutopayAppId(sub.autopayAppId)];
  const billingMode = normalizeBillingMode(sub.billingMode);
  const preferredMethod = normalizePreferredMethod(sub.preferredMethod);
  const paymentMethodMeta =
    PAYMENT_METHOD_OPTIONS.find((m) => m.id === preferredMethod) ||
    PAYMENT_METHOD_OPTIONS[0];
  const mandateStatus: MandateStatus =
    sub.mandateStatus ||
    (billingMode === 'manual'
      ? 'manual'
      : sub.gatewaySubscriptionId && sub.status === 'active'
        ? 'active'
        : 'pending');

  const nowMs = now.getTime();
  const startMs = parseMs(sub.currentPeriodStart, nowMs);
  const endMs = parseMs(sub.currentPeriodEnd, nowMs + plan.durationDays * DAY_MS);
  const totalMs = Math.max(1, endMs - startMs);
  const elapsedMs = Math.min(totalMs, Math.max(0, nowMs - startMs));
  const remainingMs = Math.max(0, endMs - nowMs);
  const progressRatio =
    sub.status === 'expired' ? 1 : Math.min(1, Math.max(0, elapsedMs / totalMs));

  const remainingShort = formatRemainingDuration(remainingMs);
  const startDateLabel =
    sub.planId === 'trial' ? formatDateTimeCompact(startMs) : formatShortDate(startMs);
  const endDateLabel =
    sub.planId === 'trial' ? formatDateTimeCompact(endMs) : formatShortDate(endMs);
  const endShort =
    sub.planId === 'trial' ? formatDateTimeCompact(endMs) : formatCompactDate(endMs);

  let elapsedLabel = '';
  if (sub.status === 'expired') {
    elapsedLabel = 'Cycle ended';
  } else if (sub.planId === 'trial') {
    const hrsElapsed = Math.min(24, Math.max(1, Math.floor(elapsedMs / HOUR_MS) + 1));
    elapsedLabel = `Hour ${hrsElapsed} of 24`;
  } else {
    const daysElapsed = Math.min(
      plan.durationDays,
      Math.max(1, Math.floor(elapsedMs / DAY_MS) + 1)
    );
    elapsedLabel = `Day ${daysElapsed} of ${plan.durationDays}`;
  }

  let statusLabel = plan.name;
  let statusTone: SubscriptionTimelineSnapshot['statusTone'] = 'primary';
  let countdownHeadline = '';
  let nextActionSummary = '';

  if (sub.status === 'trial') {
    statusLabel = 'Free Trial Active';
    statusTone = remainingMs <= 6 * HOUR_MS ? 'warning' : 'primary';
    countdownHeadline = `${remainingShort} in free trial`;
    nextActionSummary = sub.autoRenew
      ? `Continues at ₹79/mo on ${endShort} via ${autopayApp.label}`
      : `Access ends ${endShort} • No auto-debit`;
  } else if (sub.status === 'active') {
    statusLabel = `${plan.name} Active`;
    statusTone =
      plan.id !== 'annual' && remainingMs <= 5 * DAY_MS ? 'warning' : 'success';
    countdownHeadline =
      sub.autoRenew ? `Renews in ${remainingShort.replace(' left', '')}` : `Ends in ${remainingShort.replace(' left', '')}`;
    nextActionSummary = sub.autoRenew
      ? `₹${plan.price} auto-debit on ${endShort} via ${autopayApp.label}`
      : `No further debits • Ends ${endShort}`;
  } else if (sub.status === 'cancelled') {
    statusLabel = 'Cancelled • Access Active';
    statusTone = 'warning';
    countdownHeadline = `Access ends in ${remainingShort.replace(' left', '')}`;
    nextActionSummary = `AutoPay stopped • Full Soundbox access until ${endShort}`;
  } else {
    statusLabel = 'Plan Expired';
    statusTone = 'danger';
    countdownHeadline = `Ended on ${formatCompactDate(endMs)}`;
    nextActionSummary = 'Upgrade now to restore uninterrupted voice alerts';
  }

  // Contextual "When to Upgrade" guidance
  let upgradeWindow: UpgradeWindowGuidance;
  if (sub.status === 'expired') {
    upgradeWindow = {
      urgency: 'urgent',
      badge: 'Action Needed',
      title: 'Upgrade now to resume Pro alerts',
      advice:
        'Your access window ended. Pick Monthly (₹79/mo) or lock Annual Pro (₹49/mo, Save 38%) for instant reactivation.',
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  } else if (sub.status === 'cancelled') {
    upgradeWindow = {
      urgency: 'soon',
      badge: `Before ${formatCompactDate(endMs)}`,
      title: `Switch or resume before ${endShort}`,
      advice: `Your Soundbox stays active until ${endShort}. Upgrade to Annual Pro (₹49/mo) or resume AutoPay before expiry so counter alerts never pause.`,
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  } else if (sub.status === 'trial') {
    const finalHours = remainingMs <= 6 * HOUR_MS;
    upgradeWindow = {
      urgency: finalHours ? 'urgent' : 'optimal',
      badge: finalHours ? 'Final Trial Hours' : 'Best Time to Upgrade',
      title: `Upgrade before ${endShort} to save 38%`,
      advice: `Your ₹0 trial moves to ₹79/month on ${endShort}. Switch to Annual Pro (₹49/mo) before then to skip the ₹79 monthly debit and save ₹349/year.`,
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  } else if (sub.planId === 'monthly') {
    const inRenewalWindow = remainingMs <= 5 * DAY_MS;
    upgradeWindow = {
      urgency: inRenewalWindow ? 'soon' : 'optimal',
      badge: inRenewalWindow ? 'Renewal Window Open' : 'Prorated Anytime',
      title: inRenewalWindow
        ? `Upgrade before ${endShort} ₹79 debit`
        : `Switch now or before ${endShort}`,
      advice: inRenewalWindow
        ? `Your next ₹79 charge is ${remainingShort}. Upgrading to Quarterly or Annual now deducts your remaining balance automatically.`
        : `Upgrade anytime mid-cycle — unused days from your ₹79 Monthly plan are automatically credited toward Annual Pro (₹49/mo).`,
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  } else if (sub.planId === 'quarterly') {
    upgradeWindow = {
      urgency: remainingMs <= 10 * DAY_MS ? 'soon' : 'optimal',
      badge: 'Step Up & Save',
      title: `Upgrade to Annual before ${endShort}`,
      advice:
        'Move from ₹66/mo to ₹49/mo with Annual Pro (Save 38% vs Monthly). Unused Quarterly balance is credited automatically today.',
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  } else {
    upgradeWindow = {
      urgency: 'best_plan',
      badge: 'Lowest Rate Active',
      title: 'You are on our best-value Annual plan',
      advice: `You save ₹349/year at ₹49/month with 12-month price lock. Next renewal check-in is 7 days before ${formatCompactDate(endMs)}.`,
      recommendedPlanId: 'annual',
      monthlySavingsPercent: 38,
      annualSavingsAmount: 349,
    };
  }

  // Visual chronological timeline milestones (Blinkist / Headspace pattern)
  const milestones: TimelineMilestone[] = [];
  if (sub.status === 'trial') {
    const reminderMs = Math.max(startMs + HOUR_MS, endMs - 4 * HOUR_MS);
    const inReminderWindow = nowMs >= reminderMs;
    milestones.push(
      {
        id: 'trial-started',
        state: 'done',
        tag: 'TODAY',
        title: '1-Day Free Trial Started',
        subtitle: 'Full Pocket Soundbox, 8 voice languages & cashier sync unlocked.',
        dateLabel: formatDateTimeCompact(startMs),
        amountLabel: '₹0 paid',
      },
      {
        id: 'trial-upgrade-window',
        state: inReminderWindow ? 'current' : 'upcoming',
        tag: inReminderWindow ? 'NOW • UPGRADE WINDOW' : 'REMINDER',
        title: 'Upgrade / Cancel Reminder Window',
        subtitle: sub.reminderEnabled
          ? 'Pre-billing check-in 4h before trial ends. Switch to Annual (₹49/mo) or cancel with zero charge.'
          : 'Reminders paused — review your plan before trial ends to avoid surprise debit.',
        dateLabel: formatDateTimeCompact(reminderMs),
        amountLabel: 'Save 38%',
      },
      {
        id: 'trial-ends',
        state: 'upcoming',
        tag: sub.autoRenew ? 'AUTO-DEBIT' : 'ENDS',
        title: sub.autoRenew ? 'Continues on Monthly Pro' : 'Trial Access Ends',
        subtitle: sub.autoRenew
          ? `Autopays ₹79/month via ${autopayApp.label} unless you switch plan or cancel.`
          : 'AutoPay disabled — upgrade anytime to restore uninterrupted voice alerts.',
        dateLabel: formatDateTimeCompact(endMs),
        amountLabel: sub.autoRenew ? '₹79/mo' : '₹0',
      },
      {
        id: 'annual-saver-tip',
        state: 'upcoming',
        tag: 'RECOMMENDED',
        title: 'Lock Annual Pro Anytime',
        subtitle: 'Pay ₹599/year (₹49/mo effective) and save ₹349 every year.',
        dateLabel: 'Before or after trial',
        amountLabel: '₹49/mo',
      }
    );
  } else if (sub.status === 'active') {
    const reminderDays = plan.id === 'annual' ? 7 : 3;
    const reminderMs = Math.max(startMs + DAY_MS, endMs - reminderDays * DAY_MS);
    const inReminderWindow = nowMs >= reminderMs;
    const latestInvoice = sub.invoices[0];
    const paidDisplay = latestInvoice ? `₹${latestInvoice.amount}` : `₹${plan.price}`;

    milestones.push(
      {
        id: 'cycle-started',
        state: 'done',
        tag: 'ACTIVE',
        title: `${plan.name} Activated`,
        subtitle: `Billing cycle started via ${autopayApp.shortLabel}.`,
        dateLabel: formatShortDate(startMs),
        amountLabel: `${paidDisplay} paid`,
      },
      {
        id: 'cycle-progress',
        state: inReminderWindow ? 'done' : 'current',
        tag: 'TODAY',
        title: `Active Cycle • ${elapsedLabel}`,
        subtitle:
          plan.id === 'annual'
            ? 'Best-value ₹49/mo price lock is active on your shop account.'
            : 'Mid-cycle upgrade deducts your unused balance automatically today.',
        dateLabel: formatCompactDate(nowMs),
        amountLabel: remainingShort,
      },
      {
        id: 'upgrade-reminder-window',
        state: inReminderWindow ? 'current' : 'upcoming',
        tag: plan.id === 'annual' ? 'REMINDER' : 'WHEN TO UPGRADE',
        title:
          plan.id === 'annual'
            ? `${reminderDays}-Day Renewal Reminder`
            : 'Best Window to Switch & Save',
        subtitle:
          plan.id === 'annual'
            ? 'Pre-renewal heads-up so you are always in control before auto-debit.'
            : `Switch before ${formatCompactDate(endMs)} to apply unused balance and skip your next ₹${plan.price} charge.`,
        dateLabel: formatShortDate(reminderMs),
        amountLabel: plan.id === 'annual' ? 'Price locked' : 'Save up to 38%',
      },
      {
        id: 'next-renewal',
        state: 'upcoming',
        tag: sub.autoRenew ? 'NEXT BILLING' : 'ACCESS ENDS',
        title: sub.autoRenew ? `${plan.shortName} Auto-Renewal` : 'Plan Access Ends',
        subtitle: sub.autoRenew
          ? `Scheduled auto-debit via ${autopayApp.label}. Cancel anytime in 1 tap.`
          : 'Auto-renew is paused — reactivate or switch plans anytime.',
        dateLabel: formatShortDate(endMs),
        amountLabel: sub.autoRenew ? `₹${plan.price}` : '₹0',
      }
    );
  } else if (sub.status === 'cancelled') {
    milestones.push(
      {
        id: 'cancelled-start',
        state: 'done',
        tag: 'STARTED',
        title: `${plan.name} Activated`,
        subtitle: 'Your shop enjoyed full Soundbox & cashier sync features.',
        dateLabel: formatShortDate(startMs),
      },
      {
        id: 'cancelled-autopay',
        state: 'done',
        tag: 'AUTOPAY OFF',
        title: 'Auto-Renewal Cancelled',
        subtitle: `Mandate on ${autopayApp.shortLabel} stopped. Zero future charges.`,
        dateLabel: sub.cancelledAt ? formatShortDate(sub.cancelledAt) : formatCompactDate(nowMs),
        amountLabel: '₹0 due',
      },
      {
        id: 'cancelled-access',
        state: 'current',
        tag: 'ACTIVE NOW',
        title: 'Access Continues Until Expiry',
        subtitle: 'Voice alerts, QR standee & reports keep working smoothly.',
        dateLabel: `Until ${endShort}`,
        amountLabel: remainingShort,
      },
      {
        id: 'cancelled-resume',
        state: 'upcoming',
        tag: 'WHEN TO UPGRADE',
        title: 'Resume or Switch to Annual Before Expiry',
        subtitle: 'Lock ₹49/mo Annual Pro or resume AutoPay before access ends.',
        dateLabel: `Before ${endShort}`,
        amountLabel: 'From ₹49/mo',
      }
    );
  } else {
    milestones.push(
      {
        id: 'expired-ended',
        state: 'alert',
        tag: 'ENDED',
        title: `${plan.name} Expired`,
        subtitle: 'No active auto-renewal mandate on this shop account.',
        dateLabel: formatShortDate(endMs),
      },
      {
        id: 'expired-upgrade',
        state: 'current',
        tag: 'UPGRADE NOW',
        title: 'Reactivate Pocket Soundbox',
        subtitle: `Instant activation via ${autopayApp.label}. Pick Monthly (₹79) or Annual (₹49/mo).`,
        dateLabel: 'Today',
        amountLabel: 'Save 38% Annual',
      }
    );
  }

  return {
    reconciledState: sub,
    plan,
    autopayApp,
    billingMode,
    preferredMethod,
    paymentMethodMeta,
    mandateStatus,
    status: sub.status,
    statusLabel,
    statusTone,
    countdownHeadline,
    remainingShort,
    nextActionSummary,
    progressRatio,
    elapsedLabel,
    remainingLabel: remainingShort,
    startDateLabel,
    endDateLabel,
    upgradeWindow,
    milestones,
  };
}
