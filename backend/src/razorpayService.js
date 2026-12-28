import crypto from 'node:crypto';

export const RAZORPAY_PLAN_CATALOG = {
  monthly: {
    key: 'monthly',
    name: 'BOL PAISA Monthly Pro',
    description: 'BOL PAISA Pocket Soundbox Monthly Pro subscription',
    period: 'monthly',
    interval: 1,
    amountPaise: 7900,
    amountRupees: 79,
    totalCount: 120,
    durationDays: 30,
  },
  quarterly: {
    key: 'quarterly',
    name: 'BOL PAISA Quarterly Saver',
    description: 'BOL PAISA Pocket Soundbox Quarterly Saver subscription',
    period: 'monthly',
    interval: 3,
    amountPaise: 19900,
    amountRupees: 199,
    totalCount: 40,
    durationDays: 90,
  },
  annual: {
    key: 'annual',
    name: 'BOL PAISA Annual Pro',
    description: 'BOL PAISA Pocket Soundbox Annual Pro subscription',
    period: 'yearly',
    interval: 1,
    amountPaise: 59900,
    amountRupees: 599,
    totalCount: 10,
    durationDays: 365,
  },
};

export function normalizePlanKey(planId) {
  if (planId === 'quarterly' || planId === 'annual') return planId;
  return 'monthly';
}

export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpaySubscriptionSignature({
  paymentId,
  subscriptionId,
  signature,
  keySecret,
}) {
  if (!paymentId || !subscriptionId || !signature || !keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${paymentId}|${subscriptionId}`)
    .digest('hex');
  return safeEqualHex(expected, signature);
}

export function verifyRazorpayOrderSignature({
  orderId,
  paymentId,
  signature,
  keySecret,
}) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeEqualHex(expected, signature);
}

export class RazorpayBillingClient {
  constructor({
    keyId = '',
    keySecret = '',
    planIds = {},
    fetchImpl = globalThis.fetch,
    apiBaseUrl = 'https://api.razorpay.com/v1',
  } = {}) {
    this.keyId = String(keyId || '').trim();
    this.keySecret = String(keySecret || '').trim();
    this.fetch = fetchImpl;
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
    this.planCache = {
      ...(planIds?.monthly ? { monthly: String(planIds.monthly).trim() } : {}),
      ...(planIds?.quarterly ? { quarterly: String(planIds.quarterly).trim() } : {}),
      ...(planIds?.annual ? { annual: String(planIds.annual).trim() } : {}),
    };
  }

  isConfigured() {
    return Boolean(this.keyId && this.keySecret);
  }

  _authHeader() {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`;
  }

  async _request(path, { method = 'GET', body } = {}) {
    if (!this.isConfigured()) {
      const err = new Error(
        'Razorpay API keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the backend.'
      );
      err.statusCode = 503;
      err.code = 'RAZORPAY_NOT_CONFIGURED';
      throw err;
    }

    const res = await this.fetch(`${this.apiBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: this._authHeader(),
        'Content-Type': 'application/json',
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        data?.error?.description ||
        data?.error?.reason ||
        data?.message ||
        `Razorpay API error (${res.status})`;
      const err = new Error(msg);
      err.statusCode = res.status >= 400 && res.status < 500 ? 400 : 502;
      throw err;
    }
    return data;
  }

  async ensurePlanId(planKey) {
    const key = normalizePlanKey(planKey);
    if (this.planCache[key]) {
      return this.planCache[key];
    }

    const spec = RAZORPAY_PLAN_CATALOG[key];
    try {
      const existing = await this._request('/plans?count=50');
      const items = Array.isArray(existing?.items) ? existing.items : [];
      const match = items.find(
        (p) =>
          p?.notes?.bolpaisa_plan === key &&
          Number(p?.item?.amount) === spec.amountPaise &&
          p?.period === spec.period &&
          Number(p?.interval) === spec.interval
      );
      if (match?.id) {
        this.planCache[key] = match.id;
        return match.id;
      }
    } catch {
      // Fall back to creating plan directly
    }

    const created = await this._request('/plans', {
      method: 'POST',
      body: {
        period: spec.period,
        interval: spec.interval,
        item: {
          name: spec.name,
          amount: spec.amountPaise,
          currency: 'INR',
          description: spec.description,
        },
        notes: {
          bolpaisa_plan: key,
        },
      },
    });

    this.planCache[key] = created.id;
    return created.id;
  }

  async createSubscription({
    planKey,
    startWithTrial = false,
    merchantId,
    preferredMethod = 'any',
    preferredUpiApp = 'paytm',
  }) {
    const key = normalizePlanKey(planKey);
    const spec = RAZORPAY_PLAN_CATALOG[key];
    const razorpayPlanId = await this.ensurePlanId(key);
    const startAtSec = startWithTrial
      ? Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60
      : undefined;

    const payload = {
      plan_id: razorpayPlanId,
      total_count: spec.totalCount,
      quantity: 1,
      customer_notify: 1,
      ...(startAtSec ? { start_at: startAtSec } : {}),
      notes: {
        merchantId: String(merchantId),
        planKey: key,
        bolpaisa_billing: 'autopay',
        preferredMethod: String(preferredMethod || 'any'),
        preferredUpiApp: String(preferredUpiApp || 'paytm'),
      },
    };

    const sub = await this._request('/subscriptions', {
      method: 'POST',
      body: payload,
    });

    return {
      keyId: this.keyId,
      mode: 'autopay',
      planKey: key,
      razorpayPlanId,
      subscriptionId: sub.id,
      shortUrl: sub.short_url || null,
      status: sub.status || 'created',
      amountPaise: spec.amountPaise,
      amountRupees: spec.amountRupees,
      startAt: startAtSec ? new Date(startAtSec * 1000).toISOString() : null,
    };
  }

  async createOneTimeOrder({
    planKey,
    amountRupees,
    merchantId,
    preferredMethod = 'any',
    preferredUpiApp = 'paytm',
    creditApplied = 0,
  }) {
    const key = normalizePlanKey(planKey);
    const spec = RAZORPAY_PLAN_CATALOG[key];
    const finalRupees =
      Number.isFinite(Number(amountRupees)) && Number(amountRupees) > 0
        ? Math.round(Number(amountRupees))
        : spec.amountRupees;
    const amountPaise = Math.max(100, finalRupees * 100);

    const receipt = `bp_${String(merchantId).slice(0, 12)}_${Date.now().toString().slice(-8)}`;
    const order = await this._request('/orders', {
      method: 'POST',
      body: {
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          merchantId: String(merchantId),
          planKey: key,
          bolpaisa_billing: 'manual',
          preferredMethod: String(preferredMethod || 'any'),
          preferredUpiApp: String(preferredUpiApp || 'paytm'),
          creditApplied: String(Math.max(0, Number(creditApplied) || 0)),
        },
      },
    });

    return {
      keyId: this.keyId,
      mode: 'manual',
      planKey: key,
      orderId: order.id,
      amountPaise: order.amount || amountPaise,
      amountRupees: Math.round((order.amount || amountPaise) / 100),
      currency: order.currency || 'INR',
    };
  }

  async pauseSubscription(subscriptionId) {
    return this._request(`/subscriptions/${encodeURIComponent(subscriptionId)}/pause`, {
      method: 'POST',
      body: { pause_at: 'now' },
    });
  }

  async resumeSubscription(subscriptionId) {
    return this._request(`/subscriptions/${encodeURIComponent(subscriptionId)}/resume`, {
      method: 'POST',
      body: { resume_at: 'now' },
    });
  }

  async cancelSubscription(subscriptionId, cancelAtCycleEnd = true) {
    return this._request(`/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
      method: 'POST',
      body: { cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 },
    });
  }

  async fetchSubscription(subscriptionId) {
    return this._request(`/subscriptions/${encodeURIComponent(subscriptionId)}`);
  }
}
