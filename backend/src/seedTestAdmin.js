import 'dotenv/config';
import { PostgresSoundboxStore } from './pgStore.js';
import { hashPin, verifyPin } from './auth.js';
import { normalizeMobileNumber, normalizeVpa } from './qrHelpers.js';

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  console.error('DATABASE_URL is required in backend/.env');
  process.exit(1);
}

const rawPhone = process.env.TEST_ADMIN_PHONE?.trim() || '9999000011';
const password = process.env.TEST_ADMIN_PASSWORD?.trim() || 'Review@2026';
const businessName = process.env.TEST_ADMIN_NAME?.trim() || 'BOL PAISA Review Store';
const vpa = process.env.TEST_ADMIN_VPA?.trim() || 'playreview@okaxis';

const normalizedPhone = normalizeMobileNumber(rawPhone);
if (!normalizedPhone) {
  console.error('Invalid Indian mobile number:', rawPhone);
  process.exit(1);
}

const store = new PostgresSoundboxStore(databaseUrl);

try {
  await store.migrate();

  const passwordHash = hashPin(password);
  let merchant = await store.findMerchantByPhone(normalizedPhone);
  if (!merchant) {
    merchant = await store.findMerchantByVpa(normalizeVpa(vpa));
  }

  if (!merchant) {
    merchant = await store.registerAdminAccount({
      name: businessName,
      phone: normalizedPhone,
      passwordHash,
      language: 'en-IN',
      vpa,
    });
  } else {
    await store.pool.query(
      `UPDATE merchants
       SET business_name = $2,
           vpa = $3,
           owner_phone = $4,
           owner_password_hash = $5,
           language = 'en-IN',
           updated_at = NOW()
       WHERE merchant_id = $1`,
      [merchant.merchantId, businessName, vpa, normalizedPhone, passwordHash]
    );
    merchant = await store.getOrCreateMerchant(merchant.merchantId);
  }

  const now = new Date();
  const nextYear = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

  await store.upsertMerchantSubscription(merchant.merchantId, {
    planId: 'annual',
    status: 'active',
    billingMode: 'autopay',
    preferredMethod: 'upi',
    autopayAppId: 'paytm',
    mandateStatus: 'active',
    maxAmount: 599,
    trialStartedAt: now.toISOString(),
    trialEndsAt: now.toISOString(),
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: nextYear.toISOString(),
    autoRenew: false,
    cancelledAt: null,
  });

  // Seed initial sample ledger receipts cleanly if this review store has none yet
  const existingTx = await store.getTransactions(merchant.merchantId, { limit: 1 });
  if (existingTx.transactions.length === 0) {
    const samples = [
      {
        merchantId: merchant.merchantId,
        amount: 250,
        payerName: 'Rohan Sharma',
        appName: 'Google Pay',
        source: 'android-listener',
        utr: 'REV431900101',
        createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      },
      {
        merchantId: merchant.merchantId,
        amount: 120,
        payerName: 'Priya Verma',
        appName: 'PhonePe',
        source: 'android-listener',
        utr: 'REV431900102',
        createdAt: new Date(now.getTime() - 12 * 60 * 1000).toISOString(),
      },
    ];
    for (const tx of samples) {
      await store.addTransaction(tx);
    }
  }

  const authRec = await store.getMerchantAuthRecord(merchant.merchantId);
  const passwordOk = verifyPin(password, authRec?.owner_password_hash);

  console.log(
    JSON.stringify(
      {
        seeded: true,
        merchantId: merchant.merchantId,
        businessName: merchant.businessName,
        vpa: merchant.vpa,
        pairingCode: merchant.pairingCode,
        mobileTenDigit: normalizedPhone.replace(/^\+91/, ''),
        mobileFull: normalizedPhone,
        passwordVerified: passwordOk,
        subscriptionStatus: 'active',
        subscriptionValidUntil: nextYear.toISOString(),
      },
      null,
      2
    )
  );
} finally {
  await store.close();
}
