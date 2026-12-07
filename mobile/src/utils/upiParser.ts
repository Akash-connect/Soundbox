export interface ParsedUpiNotification {
  isPaymentCredit: boolean;
  amount: number;
  payerName: string;
  payerVpa: string;
  appName: string;
  utr: string;
  rawText: string;
  reason?: string;
}

export interface WatchedUpiApp {
  packageName: string;
  label: string;
  defaultEnabled: boolean;
}

export const WATCHED_UPI_APPS: WatchedUpiApp[] = [
  { packageName: 'com.phonepe.app.business', label: 'PhonePe Business', defaultEnabled: true },
  { packageName: 'com.phonepe.app', label: 'PhonePe', defaultEnabled: true },
  { packageName: 'com.google.android.apps.nbu.paisa.user', label: 'Google Pay', defaultEnabled: true },
  { packageName: 'com.google.android.apps.nbu.paisa.merchant', label: 'Google Pay for Business', defaultEnabled: true },
  { packageName: 'net.one97.paytm', label: 'Paytm', defaultEnabled: true },
  { packageName: 'com.paytm.business', label: 'Paytm for Business', defaultEnabled: true },
  { packageName: 'in.org.npci.upiapp', label: 'BHIM UPI', defaultEnabled: true },
  { packageName: 'com.bharatpe.app', label: 'BharatPe', defaultEnabled: true },
  { packageName: 'com.bharatpe.merchant', label: 'BharatPe Merchant', defaultEnabled: true },
  { packageName: 'in.amazon.mShop.android.shopping', label: 'Amazon Pay', defaultEnabled: true },
  { packageName: 'com.amazon.mShop.android.shopping', label: 'Amazon Pay (Global)', defaultEnabled: true },
  { packageName: 'com.dreamplug.androidapp', label: 'CRED UPI', defaultEnabled: true },
  { packageName: 'com.whatsapp', label: 'WhatsApp Pay', defaultEnabled: true },
  { packageName: 'com.naviapp', label: 'Navi UPI', defaultEnabled: true },
  { packageName: 'money.super.payments', label: 'super.money', defaultEnabled: true },
  { packageName: 'com.fampay.in', label: 'FamPay', defaultEnabled: true },
  { packageName: 'com.mobikwik_new', label: 'MobiKwik', defaultEnabled: true },
  { packageName: 'com.myairtelapp', label: 'Airtel Thanks', defaultEnabled: true },
  { packageName: 'com.jio.myjio', label: 'JioPay', defaultEnabled: true },
  { packageName: 'com.csam.icici.bank.imobile', label: 'ICICI iMobile', defaultEnabled: true },
  { packageName: 'com.snapwork.hdfc', label: 'HDFC MobileBanking', defaultEnabled: true },
  { packageName: 'com.sbi.lotusintouch', label: 'SBI YONO', defaultEnabled: true },
  { packageName: 'com.axis.mobile', label: 'Axis Mobile', defaultEnabled: true },
  { packageName: 'com.msf.kbank.mobile', label: 'Kotak811', defaultEnabled: true },
  { packageName: 'com.google.android.apps.messaging', label: 'Bank SMS (Google Messages)', defaultEnabled: true },
  { packageName: 'com.samsung.android.messaging', label: 'Bank SMS (Samsung)', defaultEnabled: true },
  { packageName: 'com.android.mms', label: 'Bank SMS (System)', defaultEnabled: true },
  { packageName: 'com.oplus.mms', label: 'Bank SMS (Realme/OnePlus/Oppo)', defaultEnabled: true },
  { packageName: 'com.coloros.mms', label: 'Bank SMS (ColorOS)', defaultEnabled: true },
  { packageName: 'com.miui.mms', label: 'Bank SMS (Xiaomi)', defaultEnabled: true },
];

const KNOWN_UPI_PACKAGES = new Set([
  'com.phonepe.app.business',
  'com.phonepe.app',
  'com.google.android.apps.nbu.paisa.user',
  'com.google.android.apps.nbu.paisa.merchant',
  'net.one97.paytm',
  'com.paytm.business',
  'in.org.npci.upiapp',
  'in.amazon.mShop.android.shopping',
  'com.amazon.mShop.android.shopping',
  'com.dreamplug.androidapp',
  'com.bharatpe.app',
  'com.bharatpe.merchant',
  'com.postpe.app',
  'com.naviapp',
  'money.super.payments',
  'com.fampay.in',
  'com.mobikwik_new',
  'com.myairtelapp',
  'com.jio.myjio',
  'com.freecharge.android',
]);

const MERCHANT_BUSINESS_PACKAGES = new Set([
  'com.phonepe.app.business',
  'com.paytm.business',
  'com.google.android.apps.nbu.paisa.merchant',
  'com.bharatpe.app',
  'com.bharatpe.merchant',
  'com.postpe.app',
]);

const PACKAGE_TO_APP: Record<string, string> = {
  'com.phonepe.app.business': 'PhonePe',
  'com.phonepe.app': 'PhonePe',
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'com.google.android.apps.nbu.paisa.merchant': 'Google Pay',
  'net.one97.paytm': 'Paytm',
  'com.paytm.business': 'Paytm',
  'in.org.npci.upiapp': 'BHIM',
  'com.bharatpe.app': 'BharatPe',
  'com.bharatpe.merchant': 'BharatPe',
  'com.postpe.app': 'BharatPe',
  'in.amazon.mShop.android.shopping': 'Amazon Pay',
  'com.amazon.mShop.android.shopping': 'Amazon Pay',
  'com.dreamplug.androidapp': 'CRED',
  'com.whatsapp': 'WhatsApp Pay',
  'com.naviapp': 'Navi',
  'money.super.payments': 'super.money',
  'com.fampay.in': 'FamPay',
  'com.mobikwik_new': 'MobiKwik',
  'com.myairtelapp': 'Airtel Pay',
  'com.jio.myjio': 'JioPay',
  'com.freecharge.android': 'Freecharge',
  'com.csam.icici.bank.imobile': 'ICICI UPI',
  'com.snapwork.hdfc': 'HDFC UPI',
  'com.hdfcbank.payzapp': 'HDFC UPI',
  'com.sbi.lotusintouch': 'SBI UPI',
  'com.sbi.upi': 'SBI UPI',
  'com.axis.mobile': 'Axis UPI',
  'com.msf.kbank.mobile': 'Kotak UPI',
  'sms.bank': 'Bank SMS',
  'com.google.android.apps.messaging': 'Bank SMS',
  'com.samsung.android.messaging': 'Bank SMS',
  'com.android.mms': 'Bank SMS',
  'com.oplus.mms': 'Bank SMS',
  'com.coloros.mms': 'Bank SMS',
  'com.oneplus.mms': 'Bank SMS',
  'com.miui.mms': 'Bank SMS',
  'com.vivo.mms': 'Bank SMS',
};

const CREDIT_KEYWORDS =
  /\b(received|recieved|credited|deposited|added|paid you|sent you|paid by|money received|payment received|settled|prapt|upi\/cr|cr\s+alert|you got)\b|(?!\s*card)\bcredit\s+alert\b|\b(?:sent|paid)\s+(?:₹|rs\.?|inr\.?)?\s*[\d,]+(?:\.\d{1,2})?\s+to\s+(?:you|your\s+(?:bank|account|a\/?c|wallet|upi))\b|\bpayment\s+of\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s+(?:from|by)\b|\bgot\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?|(?:प्राप्त|जमा|मिले|मिळाले)/i;

const CURRENCY_OR_UPI_SIGNAL = /(₹|rs\.?|inr\.?|\bupi\b|\ba\/?c\b|\bacct?\b|\baccount\b|\butr\b|\bvpa\b|\bimps\b|\bneft\b|रुपये)/i;

const DEBIT_OR_NON_CREDIT_KEYWORDS =
  /\b(debited|paid to|sent to|you paid|you sent|transfer to|failed|declined|unsuccessful|pending|requested|requesting|collect request|mandate|autopay reminder|otp|one time password|verification code|refunded to customer|settlement initiated|settled to your bank)\b|\b(?:paid|sent)\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s+to\s+(?!you\b|your\s+(?:bank|account|a\/?c|wallet|upi)\b)/i;

export function inferAppName(packageName?: string, text?: string): string {
  if (packageName && PACKAGE_TO_APP[packageName]) {
    return PACKAGE_TO_APP[packageName];
  }
  const combined = `${packageName || ''} ${text || ''}`.toLowerCase();
  if (combined.includes('phonepe')) return 'PhonePe';
  if (combined.includes('gpay') || combined.includes('google pay')) return 'Google Pay';
  if (combined.includes('paytm')) return 'Paytm';
  if (combined.includes('bharatpe')) return 'BharatPe';
  if (combined.includes('bhim')) return 'BHIM';
  if (combined.includes('amazon')) return 'Amazon Pay';
  if (combined.includes('cred')) return 'CRED';
  if (combined.includes('whatsapp')) return 'WhatsApp Pay';
  if (combined.includes('navi')) return 'Navi';
  if (combined.includes('super.money') || combined.includes('supermoney')) return 'super.money';
  if (combined.includes('mobikwik')) return 'MobiKwik';
  if (combined.includes('airtel')) return 'Airtel Pay';
  if (combined.includes('a/c') || combined.includes('acct') || combined.includes('account')) return 'Bank SMS';
  return 'UPI';
}

export function parseUpiNotification(input: {
  packageName?: string;
  title?: string;
  body?: string;
}): ParsedUpiNotification {
  const title = (input.title || '').trim();
  const body = (input.body || '').trim();
  const rawParts = [title, body].filter(Boolean);
  const rawText = rawParts.length === 2 && rawParts[0] === rawParts[1] ? rawParts[0] : rawParts.join(' - ');
  const appName = inferAppName(input.packageName, rawText);

  if (!rawText) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Empty notification text',
    };
  }

  const hasDebit = DEBIT_OR_NON_CREDIT_KEYWORDS.test(rawText);
  const hasCredit = CREDIT_KEYWORDS.test(rawText);

  if (hasDebit && !hasCredit) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Debit, request, or failed transaction ignored',
    };
  }

  const knownUpiShortFormat =
    Boolean(input.packageName && KNOWN_UPI_PACKAGES.has(input.packageName)) &&
    !hasDebit &&
    /(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?/i.test(rawText) &&
    (MERCHANT_BUSINESS_PACKAGES.has(input.packageName!) ||
      /\b(?:from|by)\s+[A-Za-z0-9]/i.test(rawText) ||
      /\b[A-Za-z]{2,}\s+(?:has\s+)?paid\s+(?:₹|rs\.?|inr\.?)/i.test(rawText));

  if (!hasCredit && !knownUpiShortFormat) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'No incoming payment credit keyword detected',
    };
  }

  // Require currency/UPI/bank signal so normal chat messages ("received your photo") are ignored in Universal Mode
  if (!CURRENCY_OR_UPI_SIGNAL.test(rawText)) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Missing currency or UPI/bank identifier',
    };
  }

  const amountPatterns = [
    /(?:₹|rs\.?|inr\.?)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:received|recieved|credited with|credited by|credited for|credited amt|credited|paid you|sent you|paid by|deposited|added)\s*[:\s]*(?:₹|rs\.?|inr\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i,
  ];

  let amount = 0;
  for (const regex of amountPatterns) {
    const match = rawText.match(regex);
    if (match?.[1]) {
      const parsed = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amount = Math.round(parsed * 100) / 100;
        break;
      }
    }
  }

  if (amount <= 0) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Could not extract positive INR amount',
    };
  }

  const vpaMatch = rawText.match(/\b([a-zA-Z0-9._-]+@[a-zA-Z]{2,})\b/);
  const payerVpa = vpaMatch ? vpaMatch[1] : '';

  let payerName = 'Customer';
  const fromMatch = rawText.match(
    /\b(?:from|by)\s+([A-Za-z][A-Za-z\s.]{1,35}?)(?=\s+(?:via|on|using|utr|ref|upi|for|to|at)\b|[.,!]|$)/i
  );
  const paidYouMatch = rawText.match(
    /^([A-Za-z][A-Za-z\s.]{1,35}?)\s+(?:has\s+)?(?:paid|sent)\s+(?:you|₹|rs\.?|inr)/i
  );

  if (fromMatch?.[1]) {
    payerName = fromMatch[1].trim();
  } else if (paidYouMatch?.[1]) {
    payerName = paidYouMatch[1].trim();
  } else if (payerVpa) {
    payerName = payerVpa.split('@')[0];
  }

  const utrMatch = rawText.match(
    /\b(?:utr|ref(?:\s*no)?|refno|txn(?:\s*id)?|upi\s*ref|upi\/cr)[:.\s#/-]*([A-Za-z0-9]{8,24})\b/i
  );
  const utr = utrMatch ? utrMatch[1] : `NTF${Date.now().toString().slice(-10)}`;

  return {
    isPaymentCredit: true,
    amount,
    payerName,
    payerVpa,
    appName,
    utr,
    rawText,
  };
}

function encodeUpiParams(entries: Array<[string, string]>): string {
  return entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

export function buildUpiQrUri(params: {
  vpa: string;
  businessName: string;
  merchantCode?: string;
  amount?: number;
  note?: string;
  rawQrUri?: string;
}): string {
  const baseRaw = params.rawQrUri?.trim();
  if (baseRaw && /^upi:\/\/pay\?/i.test(baseRaw)) {
    const queryIdx = baseRaw.indexOf('?');
    const existingPairs = parseRawQueryPairs(baseRaw.slice(queryIdx + 1));
    const hasPa = existingPairs.some(([k, v]) => k.toLowerCase() === 'pa' && v.toLowerCase() === params.vpa.trim().toLowerCase());
    if (hasPa) {
      if (!(params.amount && params.amount > 0) && !params.note?.trim()) {
        return baseRaw;
      }
      const filtered = existingPairs.filter(([k]) => {
        const lower = k.toLowerCase();
        return lower !== 'am' && (params.note?.trim() ? lower !== 'tn' : true);
      });
      if (params.amount && params.amount > 0) {
        filtered.push(['am', params.amount.toFixed(2)]);
      }
      if (params.note?.trim()) {
        filtered.push(['tn', params.note.trim()]);
      }
      return `upi://pay?${encodeUpiParams(filtered)}`;
    }
  }

  const pairs: Array<[string, string]> = [
    ['pa', params.vpa.trim()],
    ['pn', params.businessName.trim() || 'Merchant'],
  ];
  if (params.merchantCode?.trim()) {
    pairs.push(['mc', params.merchantCode.trim()]);
  }
  if (params.amount && params.amount > 0) {
    pairs.push(['am', params.amount.toFixed(2)]);
  }
  if (params.note?.trim()) {
    pairs.push(['tn', params.note.trim()]);
  }
  pairs.push(['cu', 'INR']);
  return `upi://pay?${encodeUpiParams(pairs)}`;
}

function parseRawQueryPairs(queryStr: string): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const part of queryStr.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const rawKey = part.slice(0, eqIdx);
    const rawVal = part.slice(eqIdx + 1);
    try {
      pairs.push([
        decodeURIComponent(rawKey.replace(/\+/g, ' ')),
        decodeURIComponent(rawVal.replace(/\+/g, ' ')),
      ]);
    } catch {
      pairs.push([rawKey, rawVal]);
    }
  }
  return pairs;
}

export function parseUpiQrUri(uri: string): {
  vpa: string;
  businessName?: string;
  merchantCode?: string;
  rawQrUri?: string;
} | null {
  const trimmed = String(uri || '').trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay')) return null;
  const queryIdx = trimmed.indexOf('?');
  if (queryIdx === -1) return null;
  const pairs = parseRawQueryPairs(trimmed.slice(queryIdx + 1));
  const map = new Map<string, string>();
  for (const [k, v] of pairs) {
    map.set(k.toLowerCase(), v.trim());
  }
  const pa = map.get('pa');
  if (!pa || !pa.includes('@')) return null;
  return {
    vpa: pa,
    businessName: map.get('pn') || undefined,
    merchantCode: map.get('mc') || undefined,
    rawQrUri: trimmed,
  };
}
