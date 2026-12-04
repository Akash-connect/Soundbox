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
  { packageName: 'net.one97.paytm', label: 'Paytm', defaultEnabled: true },
  { packageName: 'com.paytm.business', label: 'Paytm for Business', defaultEnabled: true },
  { packageName: 'in.org.npci.upiapp', label: 'BHIM UPI', defaultEnabled: true },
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
];

const PACKAGE_TO_APP: Record<string, string> = {
  'com.phonepe.app.business': 'PhonePe',
  'com.phonepe.app': 'PhonePe',
  'com.google.android.apps.nbu.paisa.user': 'Google Pay',
  'net.one97.paytm': 'Paytm',
  'com.paytm.business': 'Paytm',
  'in.org.npci.upiapp': 'BHIM',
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
  'com.csam.icici.bank.imobile': 'ICICI UPI',
  'com.snapwork.hdfc': 'HDFC UPI',
  'com.sbi.lotusintouch': 'SBI UPI',
  'com.axis.mobile': 'Axis UPI',
  'com.msf.kbank.mobile': 'Kotak UPI',
  'com.google.android.apps.messaging': 'Bank SMS',
  'com.samsung.android.messaging': 'Bank SMS',
};

const CREDIT_KEYWORDS =
  /\b(received|recieved|credited|credit|paid you|sent you|money received|payment received|settled|prapt|upi\/cr)\b/i;

const CURRENCY_OR_UPI_SIGNAL = /(₹|rs\.?|inr|\bupi\b|\ba\/c\b|\butr\b|\bvpa\b)/i;

const DEBIT_OR_NON_CREDIT_KEYWORDS =
  /\b(debited|paid to|sent to|you paid|you sent|failed|declined|pending|requested|requesting|collect request|mandate|autopay reminder|otp|one time password)\b/i;

export function inferAppName(packageName?: string, text?: string): string {
  if (packageName && PACKAGE_TO_APP[packageName]) {
    return PACKAGE_TO_APP[packageName];
  }
  const combined = `${packageName || ''} ${text || ''}`.toLowerCase();
  if (combined.includes('phonepe')) return 'PhonePe';
  if (combined.includes('gpay') || combined.includes('google pay')) return 'Google Pay';
  if (combined.includes('paytm')) return 'Paytm';
  if (combined.includes('bhim')) return 'BHIM';
  if (combined.includes('amazon')) return 'Amazon Pay';
  if (combined.includes('cred')) return 'CRED';
  if (combined.includes('whatsapp')) return 'WhatsApp Pay';
  if (combined.includes('navi')) return 'Navi';
  if (combined.includes('super.money') || combined.includes('supermoney')) return 'super.money';
  if (combined.includes('mobikwik')) return 'MobiKwik';
  if (combined.includes('airtel')) return 'Airtel Pay';
  if (combined.includes('a/c') || combined.includes('acct')) return 'Bank SMS';
  return 'UPI';
}

export function parseUpiNotification(input: {
  packageName?: string;
  title?: string;
  body?: string;
}): ParsedUpiNotification {
  const title = (input.title || '').trim();
  const body = (input.body || '').trim();
  const rawText = [title, body].filter(Boolean).join(' - ');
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

  if (DEBIT_OR_NON_CREDIT_KEYWORDS.test(rawText) && !CREDIT_KEYWORDS.test(rawText)) {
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

  if (!CREDIT_KEYWORDS.test(rawText)) {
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
    /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:received|recieved|credited|credited with|credited by|paid you|sent you)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i,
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
    /^([A-Za-z][A-Za-z\s.]{1,35}?)\s+(?:has\s+)?(?:paid|sent)\s+you\b/i
  );

  if (fromMatch?.[1]) {
    payerName = fromMatch[1].trim();
  } else if (paidYouMatch?.[1]) {
    payerName = paidYouMatch[1].trim();
  } else if (payerVpa) {
    payerName = payerVpa.split('@')[0];
  }

  const utrMatch = rawText.match(
    /\b(?:utr|ref(?:\s*no)?|txn(?:\s*id)?|upi\s*ref|upi\/cr)[:.\s#/-]*([A-Za-z0-9]{8,24})\b/i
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

export function buildUpiQrUri(params: {
  vpa: string;
  businessName: string;
  merchantCode?: string;
  amount?: number;
  note?: string;
}): string {
  const query = new URLSearchParams();
  query.set('pa', params.vpa.trim());
  query.set('pn', params.businessName.trim() || 'Merchant');
  if (params.merchantCode?.trim()) {
    query.set('mc', params.merchantCode.trim());
  }
  if (params.amount && params.amount > 0) {
    query.set('am', params.amount.toFixed(2));
  }
  if (params.note?.trim()) {
    query.set('tn', params.note.trim());
  }
  query.set('cu', 'INR');
  return `upi://pay?${query.toString()}`;
}

export function parseUpiQrUri(uri: string): {
  vpa: string;
  businessName?: string;
  merchantCode?: string;
} | null {
  const trimmed = String(uri || '').trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay')) return null;
  const queryIdx = trimmed.indexOf('?');
  if (queryIdx === -1) return null;
  const params = new URLSearchParams(trimmed.slice(queryIdx + 1));
  const pa = params.get('pa')?.trim();
  if (!pa || !pa.includes('@')) return null;
  return {
    vpa: pa,
    businessName: params.get('pn')?.trim() || undefined,
    merchantCode: params.get('mc')?.trim() || undefined,
  };
}
