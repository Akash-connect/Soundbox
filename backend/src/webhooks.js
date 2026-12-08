import crypto from 'node:crypto';
import { deriveQrMerchantId } from './qrHelpers.js';

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyRazorpaySignature(rawBody, signature, secret) {
  if (!secret) return true;
  if (!signature || !rawBody) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  return safeEqualHex(expected, signature);
}

export function parseRazorpayWebhook(payload) {
  const event = payload?.event || '';
  const supported = new Set(['payment.captured', 'qr_code.credited']);
  if (!supported.has(event)) {
    return { ignored: true, reason: `Unsupported event: ${event}` };
  }

  const payment = payload?.payload?.payment?.entity;
  const qr = payload?.payload?.qr_code?.entity;

  const amountPaise = payment?.amount ?? qr?.payments_amount_received ?? 0;
  const amount = Number(amountPaise) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ignored: true, reason: 'Invalid or zero payment amount' };
  }

  const vpa = payment?.vpa || payment?.upi?.vpa || '';
  const receiverVpa = qr?.upi?.vpa || payment?.notes?.receiverVpa || '';
  const merchantId =
    payment?.notes?.merchantId ||
    qr?.notes?.merchantId ||
    (receiverVpa ? deriveQrMerchantId(receiverVpa) : '');

  if (!merchantId) {
    return { ignored: true, reason: 'Missing merchantId or receiver VPA' };
  }

  return {
    ignored: false,
    transaction: {
      merchantId,
      amount,
      currency: payment?.currency || 'INR',
      payerName: payment?.notes?.payerName || (vpa ? vpa.split('@')[0] : 'UPI Customer'),
      payerVpa: vpa,
      appName: inferUpiAppFromVpa(vpa),
      source: 'razorpay-webhook',
      utr: payment?.acquirer_data?.rrn || payment?.acquirer_data?.upi_transaction_id || '',
      externalId: payment?.id || qr?.id || '',
    },
  };
}

export function verifyPhonePeChecksum(base64Response, xVerifyHeader, saltKey, saltIndex = '1') {
  if (!saltKey) return true;
  if (!base64Response || !xVerifyHeader) return false;
  const digest = crypto
    .createHash('sha256')
    .update(`${base64Response}${saltKey}`)
    .digest('hex');
  const expected = `${digest}###${saltIndex}`;
  return safeEqualHex(expected, xVerifyHeader);
}

export function parsePhonePeWebhook(body) {
  let decoded = body;
  if (typeof body?.response === 'string') {
    const jsonText = Buffer.from(body.response, 'base64').toString('utf8');
    decoded = JSON.parse(jsonText);
  }

  const state = decoded?.data?.state || decoded?.code || '';
  if (state !== 'COMPLETED' && state !== 'PAYMENT_SUCCESS') {
    return { ignored: true, reason: `Non-success PhonePe state: ${state}` };
  }

  const amountPaise = decoded?.data?.amount ?? 0;
  const amount = Number(amountPaise) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ignored: true, reason: 'Invalid PhonePe amount' };
  }

  const merchantId =
    decoded?.data?.merchantId ||
    (decoded?.data?.receiverVpa ? deriveQrMerchantId(decoded.data.receiverVpa) : '');
  if (!merchantId) {
    return { ignored: true, reason: 'Missing merchantId in PhonePe webhook' };
  }

  return {
    ignored: false,
    transaction: {
      merchantId,
      amount,
      currency: 'INR',
      payerName: decoded?.data?.paymentInstrument?.utr ? 'PhonePe Customer' : 'Customer',
      payerVpa: decoded?.data?.paymentInstrument?.vpa || '',
      appName: 'PhonePe',
      source: 'phonepe-webhook',
      utr: decoded?.data?.paymentInstrument?.utr || decoded?.data?.transactionId || '',
      externalId: decoded?.data?.merchantTransactionId || decoded?.data?.transactionId || '',
    },
  };
}

export function parseGenericWebhook(body) {
  const status = String(body?.status || 'SUCCESS').toUpperCase();
  if (status !== 'SUCCESS' && status !== 'CAPTURED' && status !== 'COMPLETED') {
    return { ignored: true, reason: `Ignored status: ${status}` };
  }

  const amount = Number(body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ignored: true, reason: 'Invalid amount' };
  }

  const merchantId =
    body?.merchantId ||
    (body?.receiverVpa ? deriveQrMerchantId(body.receiverVpa) : '');
  if (!merchantId) {
    return { ignored: true, reason: 'Missing merchantId in webhook' };
  }

  return {
    ignored: false,
    transaction: {
      merchantId,
      amount,
      currency: body?.currency || 'INR',
      payerName: body?.payerName || 'Customer',
      payerVpa: body?.payerVpa || '',
      appName: body?.appName || inferUpiAppFromVpa(body?.payerVpa || '') || 'UPI',
      source: body?.source || 'generic-webhook',
      utr: body?.utr || '',
      externalId: body?.externalId || body?.transactionId || '',
    },
  };
}

export function inferUpiAppFromVpa(vpa) {
  const lower = String(vpa || '').toLowerCase();
  if (lower.includes('@ybl') || lower.includes('@ibl') || lower.includes('@axl')) {
    return 'PhonePe';
  }
  if (lower.includes('@ok')) {
    return 'Google Pay';
  }
  if (lower.includes('@paytm') || lower.includes('@ptyes') || lower.includes('@ptaxis') || lower.includes('@pthdfc') || lower.includes('@ptsbi')) {
    return 'Paytm';
  }
  if (lower.includes('@upi')) {
    return 'BHIM';
  }
  if (lower.includes('@apl') || lower.includes('@rapl') || lower.includes('@amazonpay')) {
    return 'Amazon Pay';
  }
  if (lower.includes('@yescred') || lower.includes('@cred')) {
    return 'CRED';
  }
  if (lower.includes('@waicici') || lower.includes('@wahdfcbank') || lower.includes('@wasbi')) {
    return 'WhatsApp Pay';
  }
  if (lower.includes('@naviaxis') || lower.includes('@navi')) {
    return 'Navi';
  }
  if (lower.includes('@superyes')) {
    return 'super.money';
  }
  if (lower.includes('@ikwik') || lower.includes('@mbk')) {
    return 'MobiKwik';
  }
  if (lower.includes('@airtel')) {
    return 'Airtel Pay';
  }
  if (lower.includes('@jio')) {
    return 'JioPay';
  }
  if (lower.includes('@fkaxis')) {
    return 'Flipkart UPI';
  }
  return 'UPI';
}
