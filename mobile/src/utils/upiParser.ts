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
  { packageName: 'com.flipkart.android', label: 'Flipkart UPI', defaultEnabled: true },
  { packageName: 'com.whizdm.moneyview.loans', label: 'Moneyview', defaultEnabled: true },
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
  'com.flipkart.android',
  'com.whizdm.moneyview.loans',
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
  'com.flipkart.android': 'Flipkart UPI',
  'com.whizdm.moneyview.loans': 'Moneyview',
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

export interface PaymentAppMonitorGroup {
  id: string;
  title: string;
  isDefault: boolean;
  packages: string[];
  badgeBg: string;
  badgeTextColor: string;
  badgeLabel: string;
}

export const MANAGE_PAYMENT_APP_GROUPS: PaymentAppMonitorGroup[] = [
  {
    id: 'amazon_pay',
    title: 'Amazon Pay UPI',
    isDefault: true,
    packages: ['in.amazon.mShop.android.shopping', 'com.amazon.mShop.android.shopping'],
    badgeBg: '#F6BA75',
    badgeTextColor: '#111827',
    badgeLabel: 'a',
  },
  {
    id: 'bhim',
    title: 'BHIM',
    isDefault: true,
    packages: ['in.org.npci.upiapp'],
    badgeBg: '#FFFFFF',
    badgeTextColor: '#F97316',
    badgeLabel: 'BHIM',
  },
  {
    id: 'gpay',
    title: 'GPay',
    isDefault: true,
    packages: ['com.google.android.apps.nbu.paisa.user', 'com.google.android.apps.nbu.paisa.merchant'],
    badgeBg: '#FFFFFF',
    badgeTextColor: '#1A73E8',
    badgeLabel: 'GPay',
  },
  {
    id: 'paytm',
    title: 'Paytm',
    isDefault: true,
    packages: ['net.one97.paytm', 'com.paytm.business'],
    badgeBg: '#002E6E',
    badgeTextColor: '#38BDF8',
    badgeLabel: 'Paytm',
  },
  {
    id: 'phonepe',
    title: 'PhonePe',
    isDefault: true,
    packages: ['com.phonepe.app', 'com.phonepe.app.business'],
    badgeBg: '#5F259F',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'पे',
  },
  {
    id: 'flipkart_upi',
    title: 'Flipkart UPI',
    isDefault: false,
    packages: ['com.flipkart.android', 'money.super.payments'],
    badgeBg: '#FFE500',
    badgeTextColor: '#1D4ED8',
    badgeLabel: 'f',
  },
  {
    id: 'moneyview',
    title: 'Moneyview',
    isDefault: false,
    packages: ['com.whizdm.moneyview.loans'],
    badgeBg: '#064E3B',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'M',
  },
  {
    id: 'bharatpe',
    title: 'BharatPe',
    isDefault: false,
    packages: ['com.bharatpe.app', 'com.bharatpe.merchant', 'com.postpe.app'],
    badgeBg: '#0EA5E9',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'BP',
  },
  {
    id: 'cred',
    title: 'CRED UPI',
    isDefault: false,
    packages: ['com.dreamplug.androidapp'],
    badgeBg: '#18181B',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'CRED',
  },
  {
    id: 'whatsapp_pay',
    title: 'WhatsApp Pay',
    isDefault: false,
    packages: ['com.whatsapp'],
    badgeBg: '#16A34A',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'WA',
  },
  {
    id: 'navi',
    title: 'Navi UPI',
    isDefault: false,
    packages: ['com.naviapp'],
    badgeBg: '#4338CA',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'Navi',
  },
  {
    id: 'bank_sms',
    title: 'Bank SMS Alerts',
    isDefault: true,
    packages: [
      'com.google.android.apps.messaging',
      'com.samsung.android.messaging',
      'com.android.mms',
      'com.oplus.mms',
      'com.coloros.mms',
      'com.oneplus.mms',
      'com.miui.mms',
      'com.vivo.mms',
    ],
    badgeBg: '#374151',
    badgeTextColor: '#FFFFFF',
    badgeLabel: 'SMS',
  },
];

const CREDIT_KEYWORDS =
  /\b(received|recieved|credited|paid\s+you|sent\s+you|paid\s+by|money\s+received|payment\s+received|new\s+payment|prapt|upi\/cr|cr\s+alert|you\s+got|credit\s+alert)\b|\bdeposited\s+(?:to|in|into)\s+(?:your\s+)?(?:[A-Za-z0-9&.\s]{0,30}?)?(?:bank|a\/?c|acct?|account)\b|\b(?:sent|paid)\s+(?:₹|rs\.?|inr\.?)?\s*[\d,]+(?:\.\d{1,2})?\s+to\s+(?:you|your\s+(?:bank|account|a\/?c|wallet|upi))\b|\bpayment\s+(?:of\s+)?(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s+(?:from|by)\b|\bgot\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?|(?:प्राप्त|जमा|मिले|मिळाले)/i;

const CURRENCY_OR_UPI_SIGNAL = /(₹|rs\.?|inr\.?|\bupi\b|\ba\/?c\b|\bacct?\b|\baccount\b|\butr\b|\bvpa\b|\bimps\b|\bneft\b|रुपये)/i;

// Unconditionally rejected debit, outgoing, collect-request, pending, failure, mandate, OTP, and own-settlement alerts.
const DEBIT_OR_NON_CREDIT_KEYWORDS =
  /\b(debited|withdrawn|deducted|spent|paid\s+to|sent\s+to|you\s+paid|you\s+sent|you\s+transferred|transfer(?:red)?\s+to|money\s+sent|payment\s+sent|sent\s+successfully|paid\s+successfully|payment\s+made|purchase\s+of|spent\s+(?:at|on)|auto-?debited|bill\s+paid|failed|declined|unsuccessful|rejected|cancelled|canceled|timed\s*out|expired|reversed|reversal|will\s+be\s+credited|to\s+be\s+credited|credit\s+pending|pending|in\s+progress|on\s+hold|awaiting|requested|requesting|collect\s+request|payment\s+request|pay\s+request|money\s+request|request\s+(?:of|for|from|received)|approve\s+(?:to\s+)?pay|approve\s+(?:the\s+)?(?:payment|request)|decline\s+request|enter\s+(?:your\s+)?upi\s+pin|tap\s+to\s+pay|click\s+(?:here\s+)?to\s+pay|pay\s+now|bill\s+(?:due|alert|reminder|payment)|payment\s+(?:due|reminder)|emi\s+(?:due|reminder|bounce)|overdue|outstanding\s+(?:due|amount)|min(?:imum)?\s+amt\s+due|total\s+amt\s+due|statement\s+(?:is\s+)?generated|mandate|autopay|auto-?pay|upi\s+lite\s+top-?up|wallet\s+load|added\s+to\s+(?:your\s+)?(?:wallet|upi\s+lite)|otp|one\s+time\s+password|verification\s+code|do\s+not\s+share|mpin|upi\s+pin|refunded\s+to\s+customer|settlement\s+initiated|settled\s+to\s+(?:your\s+)?bank|bank\s+settlement|payout\s+initiated|credit\s+card)\b|\b(?:paid|sent|transferred)\s+(?:₹|rs\.?|inr\.?)?\s*[\d,]+(?:\.\d{1,2})?\s+to\s+(?!you\b|your\s+(?:bank|account|a\/?c|wallet|upi)\b)|\b(?:send|pay)\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s+(?:via|using|on|and)\b|(?:डेबिट|काटे\s+गए|कट\s+गए|भेजे\s+गए|भुगतान\s+किया|अनुरोध|रिक्वेस्ट|विफल|असफल|अस्वीकृत|ओटीपी)/i;

// Unconditionally rejected promotional offers, cashback, scratch cards, rewards, loans, investments, order updates, chat text, summaries, and links.
const PROMO_OFFER_OR_SPAM_KEYWORDS =
  /\b(offer|offers|promo|promos|promotional|discount|discounts|flat\s+\d+%|flat\s+(?:₹|rs\.?|inr\.?)|up\s*to\s+(?:₹|rs\.?|inr\.?)|upto\s+(?:₹|rs\.?|inr\.?)|save\s+(?:up\s*to\s+|flat\s+|extra\s+)?(?:₹|rs\.?|inr\.?|\d+%)|worth\s+(?:up\s*to\s+)?(?:₹|rs\.?|inr\.?)|(?:\d+%|(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?)\s+off|off\s+on\b|flat\s+off|instant\s+off|coupon|coupons|voucher|vouchers|gift\s*card|e-?gift|promo\s*code|coupon\s*code|deal\s+of|deals|flash\s+sale|mega\s+sale|festive\s+sale|bonanza|jackpot|bumper|lucky\s+draw|giveaway|limited\s+(?:time|period|offer)|hurry|ending\s+soon|expires?\s+(?:today|soon|on|in)|last\s+chance|exclusive\s+offer|special\s+offer|t\s*&\s*c|t&c|terms\s*(?:and|&)\s*conditions?\s+apply|cashback|cash\s+back|scratch\s*card|scratch\s*(?:and|&)\s*win|reward|rewards|rewarded|bonus|supercoins?|cred\s+coins?|(?:reward|loyalty|paytm|cred|super|bonus)\s+(?:points|coins)|spin\s*(?:and|&|the)\s*(?:win|wheel)|win\s+(?:up\s*to\s+|upto\s+)?(?:₹|rs\.?|inr\.?|cashback|reward|rewards|prize|prizes|gold|voucher)|won\s+(?:₹|rs\.?|inr\.?|a\s+(?:scratch|cashback|reward|prize|voucher|gift|coupon))|unlock(?:ed)?\s+(?:a\s+|your\s+)?(?:₹|rs\.?|reward|scratch|cashback|offer|voucher|deal)|claim\s+(?:now|your|this|₹|rs\.?|reward|cashback|bonus|voucher|prize)|redeem|congratulations|congrats|refer\s*(?:and|&)?\s*earn|referral|invite\s+(?:friends|your\s+friends)|earn\s+(?:up\s*to\s+|upto\s+|flat\s+|extra\s+)?(?:₹|rs\.?|inr\.?|\d+%|cashback|reward|rewards|coins|points)|get\s+(?:flat|instant|up\s*to|upto|guaranteed|extra|free|your)?\s*(?:₹|rs\.?|inr\.?|\d+%)|get\s+(?:flat|instant|free|extra)?\s*(?:cashback|reward|rewards|loan|discount|voucher|vouchers|coupon|coins)|assured\s+(?:₹|rs\.?|cashback|reward|gift)|free\s+(?:voucher|coupon|gift|reward|cashback|delivery|soundbox|subscription|plan|pack|recharge|gold|loan)|pre-?approved|pre\s+approved|(?:personal|business|instant|home|gold|car|bike|education)\s+loan|loan\s+(?:of|up\s*to|upto|offer|offers|approved|sanctioned|disbursed|credited|eligibility|amount|emi)|loans|credit\s+limit|credit\s+line|credit\s+score|cibil|pay\s+later|postpaid|no-?cost\s+emi|emi\s+(?:starts|starting|plan|offer)|apply\s+now|zero\s+(?:processing\s+)?fee|processing\s+fee|interest\s+rate|per\s+annum|p\.a\.|mutual\s+fund|sip\s+(?:plan|installment|investment|amount|due|started|starting)|invest\s+(?:in\s+)?(?:mutual\s+fund|sip|digital\s+gold|stocks)|digital\s+gold|24k\s+gold|insurance|term\s+plan|health\s+cover|policy\s+premium|demat|ipo\b|fixed\s+deposit|complete\s+(?:your\s+)?kyc|kyc\s+(?:pending|update|required)|soundbox\s+(?:plan|rental|offer)|subscription\s+(?:plan|pack|renewal)|add\s+to\s+cart|added\s+to\s+(?:your\s+)?cart|wishlist|price\s+drop|back\s+in\s+stock|order\s+(?:placed|confirmed|shipped|dispatched|delivered|received)|out\s+for\s+delivery|shipment|tracking\s+id|booking\s+confirmed|bill\s+received|invoice\s+received|recharge\s+(?:now|pack|plan|offer|with)|(?:mobile|dth|fastag)\s+recharge\s+offer|validity|unlimited\s+calls|dream11|rummy|fantasy|poker|casino|betting|tournament|contest|prize\s+pool|daily\s+summary|weekly\s+summary|monthly\s+summary|today'?s\s+(?:collection|total|sales|earnings|summary)|yesterday'?s\s+(?:collection|total|sales|summary)|total\s+(?:collection|sales|earnings)\s+(?:for|today)|eod\s+report|business\s+report|shop\s+now|buy\s+now|order\s+now|book\s+now|grab\s+now|avail\s+now|play\s+now|join\s+now|know\s+more|tap\s+here|click\s+here|install\s+now|download\s+(?:now|the\s+app)|subscribe\s+now|upgrade\s+now|activate\s+now|(?:i|we|they)\s+(?:have\s+|had\s+|just\s+|already\s+)?received|(?:did\s+you|have\s+you)\s+receive|please\s+(?:send|pay|transfer))\b|(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s*(?:-|–|to)\s*(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?|https?:\/\/|www\.|\b(?:bit\.ly|goo\.gl|tinyurl\.com|amzn\.to|fkrt\.it)\/|(?:कैशबैक|ऑफर|इनाम|पुरस्कार|स्क्रैच\s+कार्ड|लोन|बोनस|वाउचर|छूट|जीते|जीतें|क्लेम\s+करें|रिचार्ज\s+ऑफर)/i;

const KNOWN_UPI_PAID_SHORT_REGEX =
  /\b(?!you\b|we\b|i\b|they\b|bill\b|emi\b|order\b|fee\b|tax\b|rent\b|amount\b|amt\b|already\b|just\b|also\b|now\b|pay\b|get\b)[A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF.'-]{1,25}(?:\s+[A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF.'-]{1,25}){0,3}\s+(?:has\s+)?paid\s+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?/i;

const KNOWN_UPI_FROM_SHORT_REGEX =
  /^(?:(?:phonepe(?:\s+for)?\s+business|phonepe|google\s+pay(?:\s+for\s+business)?|gpay|paytm(?:\s+for)?\s+business|paytm|bhim|bharatpe|amazon\s+pay|cred|whatsapp\s+pay)\s*[-:|–•]\s*)?(?:(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?\s*[-:|–•\s]+(?:from|by)\s+[A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF\s.'&-]{1,40}|(?:from|by)\s+[A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF\s.'&-]{1,40}\s*[-:|–•\s]+(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?)(?:\s*[|•].*)?$/i;

const PROMO_SMS_HEADER_REGEX = /^(?:[A-Z]{2}-)?[A-Z0-9]{2,12}-P$/i;

const STOP_SENDER_WORDS = new Set([
  'upi', 'vpa', 'you', 'your', 'customer', 'merchant', 'bank', 'payment', 'payments',
  'money', 'credit', 'credited', 'debit', 'debited', 'alert', 'info', 'account',
  'acct', 'a/c', 'wallet', 'rs', 'inr', 'rupees', 'rupee', 'utr', 'ref', 'refno',
  'txn', 'txnid', 'trf', 'transfer', 'imps', 'neft', 'rtgs', 'p2a', 'p2m', 'cr',
  'dr', 'na', 'null', 'none', 'phonepe', 'phonepe business', 'google pay',
  'google pay for business', 'gpay', 'paytm', 'paytm business', 'paytm for business',
  'bhim', 'bhim upi', 'bharatpe', 'amazon', 'amazon pay', 'cred', 'whatsapp',
  'whatsapp pay', 'navi', 'super.money', 'sbi', 'hdfc', 'hdfc bank', 'icici',
  'icici bank', 'axis', 'axis bank', 'kotak', 'bank sms', 'sms', 'unknown',
  'date', 'upi user', 'dear', 'dear customer', 'dear upi user', 'money received',
  'payment received', 'credit alert', 'transaction', 'received', 'sent', 'paid',
]);

function formatSenderDisplayName(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  if (
    (/^[A-Z0-9\s.'&-]+$/.test(collapsed) && /[A-Z]/.test(collapsed)) ||
    (/^[a-z\s.'&-]+$/.test(collapsed) && /[a-z]/.test(collapsed))
  ) {
    return collapsed
      .toLowerCase()
      .split(' ')
      .filter(Boolean)
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  return collapsed;
}

function cleanSenderCandidate(raw: string): string | null {
  let s = String(raw || '').trim();
  s = s.replace(/^[\s.,:;|\-_/()[\]]+|[\s.,:;|\-_/()[\]]+$/g, '');
  for (let i = 0; i < 3; i += 1) {
    const next = s
      .replace(/^(?:vpa|upi(?:\s+id)?|qr|a\/?c|acct?|account|transfer|trf|by|from)\b[:.\s/-]*/i, '')
      .trim();
    if (next === s) break;
    s = next;
  }
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 42) return null;
  if (!/[A-Za-z\u0900-\u0DFF]/.test(s)) return null;
  if (/^(?:₹|rs\.?|inr\.?|\d)/i.test(s)) return null;
  if (s.includes('@')) return null;
  if (STOP_SENDER_WORDS.has(s.toLowerCase())) return null;
  return formatSenderDisplayName(s);
}

function humanizeVpaHandle(vpa: string): string | null {
  const cleanVpa = String(vpa || '').trim();
  const atIdx = cleanVpa.indexOf('@');
  if (atIdx <= 0) return null;
  const local = cleanVpa.slice(0, atIdx);
  if (/^\d{10,12}$/.test(local)) {
    return local.slice(-10);
  }
  if (/^(?:paytmqr|bharatpe|yespay|q\d+|bp\.?\d+)/i.test(local)) {
    return null;
  }
  const spaced = local
    .replace(/[._-]+/g, ' ')
    .replace(/([A-Za-z])\d+$/g, '$1')
    .trim();
  return cleanSenderCandidate(spaced);
}

export function extractPayerName(
  title: string,
  body: string,
  rawText: string,
  payerVpa = ''
): string {
  const sources = [body, rawText].filter((s) => Boolean(s && s.trim()));
  const strippedRaw = rawText.replace(
    /^(?:phonepe business|phonepe|google pay for business|google pay|gpay|paytm for business|paytm business|paytm|bhim|bharatpe|amazon pay|cred|whatsapp pay|upi)\s*[-:|–]\s*/i,
    ''
  );

  // 1. Explicit labels (Sender:, Paid by:, Received from:, etc.)
  const labeledRe =
    /\b(?:sender|payer|paid\s*by|sent\s*by|received\s*from|credited\s*from|trf\s*from|transfer\s*from)\b\s*[:=\-]?\s*(?:vpa\s+|upi\s+)?([A-Za-z\u0900-\u0DFF][A-Za-z0-9\u0900-\u0DFF\s.'&-]{1,42}?)(?=\s+(?:via|on|using|utr|ref|refno|txn|upi|for|to|at|in|has|paid|sent|is|date)\b|[.,!|():;\n\r@#/-]|$)/gi;
  for (const src of [body, strippedRaw, rawText]) {
    if (!src) continue;
    for (const m of src.matchAll(labeledRe)) {
      const after = src.slice((m.index ?? 0) + m[0].length);
      if (/^[._-]?[a-zA-Z0-9._-]*@/.test(after)) continue;
      const cleaned = cleanSenderCandidate(m[1] || '');
      if (cleaned) return cleaned;
    }
  }

  // 2. "<Name> paid / sent (you) ₹amount"
  const paidYouRe =
    /(?:^|[|\n\r\-–]\s*)([A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF\s.']{1,36}?)\s+(?:has\s+)?(?:paid|sent)(?:\s+you)?\s+(?:₹|rs\.?|inr\.?)/gi;
  for (const src of [strippedRaw, body, title]) {
    if (!src) continue;
    for (const m of src.matchAll(paidYouRe)) {
      const cleaned = cleanSenderCandidate(m[1] || '');
      if (cleaned) return cleaned;
    }
  }

  // 3. Notification title is sender name while body is "Paid you ₹500" / "₹500.00" / "Sent ₹200"
  const cleanTitleRaw = (title || '').trim();
  const cleanBodyRaw = (body || '').trim();
  if (
    cleanTitleRaw &&
    cleanBodyRaw &&
    !/[₹\d@\-]|\b(?:received|credited|alert|payment|transaction|money|bank|sms|upi)\b/i.test(
      cleanTitleRaw
    ) &&
    !/^[A-Z0-9]{4,}$/.test(cleanTitleRaw) &&
    /^(?:paid|sent|received|money|payment|₹|rs\.?|inr\.?)/i.test(cleanBodyRaw)
  ) {
    const titleCandidate = cleanSenderCandidate(cleanTitleRaw);
    if (titleCandidate && titleCandidate.split(' ').length <= 4) {
      return titleCandidate;
    }
  }

  // 4. General "from <Name>" / "by <Name>" scanning all matches (skips "by UPI", VPA handles, etc.)
  const fromByRe =
    /\b(?:from|by)\s*[:=\-]?\s*(?:vpa\s+|upi\s+)?([A-Za-z\u0900-\u0DFF][A-Za-z\u0900-\u0DFF\s.'&-]{1,40}?)(?=\s+(?:via|on|using|utr|ref|refno|txn|upi|for|to|at|in|has|paid|sent|is|date)\b|[.,!|():;\n\r@#/-]|$)/gi;
  for (const src of sources) {
    for (const m of src.matchAll(fromByRe)) {
      const after = src.slice((m.index ?? 0) + m[0].length);
      if (/^[._-]?[a-zA-Z0-9._-]*@/.test(after)) continue;
      const cleaned = cleanSenderCandidate(m[1] || '');
      if (cleaned) return cleaned;
    }
  }

  // 5. Parenthesized name after VPA/from: e.g. "from vpa rahul@okicici (Rahul Sharma)"
  const parenNameMatch = rawText.match(
    /\b(?:from|by|vpa)\s+[^\n()]{2,45}?\(([A-Za-z][A-Za-z\s.'-]{1,35})\)/i
  );
  if (parenNameMatch?.[1]) {
    const cleaned = cleanSenderCandidate(parenNameMatch[1]);
    if (cleaned) return cleaned;
  }

  // 6. Bank SMS slash info chains: UPI/P2M/634012345678/MEERA JOSHI/HDFC
  const slashChains = rawText.match(/(?:UPI|IMPS|NEFT)\/(?:[^/\r\n|,;]+\/){1,4}[^/\r\n|,;]+/gi) || [];
  for (const chain of slashChains) {
    const parts = chain.split('/');
    for (const part of parts) {
      if (/^\d+$/.test(part.trim())) continue;
      const cleaned = cleanSenderCandidate(part);
      if (cleaned) return cleaned;
    }
  }

  // 7. Hindi Devanagari "<Name> से" (e.g. "फ़ोनपे पर दीपक शर्मा से ₹500 प्राप्त हुए")
  for (const src of sources) {
    const hindiAfterPostpos = src.match(
      /(?:पर|द्वारा|में)\s+([^\d₹,;:|()\n\r]{2,35}?)\s+से(?=\s|$|[.,!])/u
    );
    const hindiDirect = src.match(
      /^((?:[\u0900-\u097FA-Za-z]+\s+){0,2}[\u0900-\u097FA-Za-z]+)\s+से(?=\s|$|[.,!])/u
    );
    const hindiRaw = hindiAfterPostpos?.[1] || hindiDirect?.[1] || '';
    if (hindiRaw) {
      const cleaned = cleanSenderCandidate(hindiRaw);
      if (cleaned) return cleaned;
    }
  }

  // 8. Friendly name from VPA handle
  if (payerVpa) {
    const vpaHuman = humanizeVpaHandle(payerVpa);
    if (vpaHuman) return vpaHuman;
  }

  return 'Customer';
}

export function resolveSenderDisplayName(tx: {
  payerName?: string;
  payerVpa?: string;
  rawText?: string;
}): string {
  const existing = cleanSenderCandidate(tx.payerName || '');
  if (existing) return existing;

  if (tx.rawText) {
    const fromRaw = extractPayerName('', tx.rawText, tx.rawText, tx.payerVpa || '');
    if (fromRaw && fromRaw !== 'Customer') return fromRaw;
  }

  if (tx.payerVpa) {
    const fromVpa = humanizeVpaHandle(tx.payerVpa);
    if (fromVpa) return fromVpa;
  }

  return 'Customer';
}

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

  if (input.packageName && SMS_NOTIFICATION_PACKAGES.has(input.packageName) && title && PROMO_SMS_HEADER_REGEX.test(title)) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Promotional SMS header (-P) ignored',
    };
  }

  if (PROMO_OFFER_OR_SPAM_KEYWORDS.test(rawText)) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Promotional offer, cashback, loan, or non-payment notification ignored',
    };
  }

  if (DEBIT_OR_NON_CREDIT_KEYWORDS.test(rawText)) {
    return {
      isPaymentCredit: false,
      amount: 0,
      payerName: '',
      payerVpa: '',
      appName,
      utr: '',
      rawText,
      reason: 'Debit, request, OTP, settlement, or failed transaction ignored',
    };
  }

  const hasCredit = CREDIT_KEYWORDS.test(rawText);

  const knownUpiShortFormat =
    Boolean(input.packageName && KNOWN_UPI_PACKAGES.has(input.packageName)) &&
    /(?:₹|rs\.?|inr\.?)\s*[\d,]+(?:\.\d{1,2})?/i.test(rawText) &&
    (KNOWN_UPI_PAID_SHORT_REGEX.test(rawText) || KNOWN_UPI_FROM_SHORT_REGEX.test(rawText));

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
    /(?:received|recieved|credited with|credited by|credited for|credited amt|credited|paid you|sent you|paid by|deposited)\s*[:\s]*(?:₹|rs\.?|inr\.?)?\s*([\d,]+(?:\.\d{1,2})?)/i,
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
  const payerName = extractPayerName(title, body, rawText, payerVpa);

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

function parseEmvTlv(raw: string): Map<string, string> {
  const tags = new Map<string, string>();
  let idx = 0;
  while (idx + 4 <= raw.length) {
    const tag = raw.slice(idx, idx + 2);
    const lenStr = raw.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(lenStr)) break;
    const len = Number(lenStr);
    const start = idx + 4;
    if (start + len > raw.length) break;
    tags.set(tag, raw.slice(start, start + len));
    idx = start + len;
  }
  return tags;
}

export function parseUpiQrUri(uri: string): {
  vpa: string;
  businessName?: string;
  merchantCode?: string;
  rawQrUri?: string;
} | null {
  const trimmed = String(uri || '').trim();
  if (!trimmed) return null;

  // 1. Embedded upi://pay?... or generic URL containing pa=...
  const upiMatch = trimmed.match(/upi:\/\/pay\?[^\s"']+/i);
  const queryTarget = upiMatch ? upiMatch[0] : trimmed;
  const queryIdx = queryTarget.indexOf('?');
  if (queryIdx !== -1) {
    const pairs = parseRawQueryPairs(queryTarget.slice(queryIdx + 1));
    const map = new Map<string, string>();
    for (const [k, v] of pairs) {
      map.set(k.toLowerCase(), v.trim());
    }
    const nestedUrl = map.get('url') || map.get('link') || map.get('upi');
    if (nestedUrl && nestedUrl !== trimmed && /pa=/i.test(nestedUrl)) {
      const nestedParsed = parseUpiQrUri(nestedUrl);
      if (nestedParsed) return nestedParsed;
    }
    const pa = map.get('pa');
    if (pa && /^[a-z0-9._-]+@[a-z0-9.-]{2,}$/i.test(pa)) {
      const cleanUri = upiMatch ? upiMatch[0] : trimmed.toLowerCase().startsWith('upi://') ? trimmed : undefined;
      return {
        vpa: pa,
        businessName: map.get('pn') || undefined,
        merchantCode: map.get('mc') || undefined,
        rawQrUri: cleanUri,
      };
    }
  }

  // 2. EMVCo / BharatQR TLV payload (e.g., HDFC/SBI/BharatPe merchant stickers starting with 000201)
  if (trimmed.startsWith('000201')) {
    const topTags = parseEmvTlv(trimmed);
    let foundVpa = '';
    for (let t = 26; t <= 45; t += 1) {
      const val = topTags.get(String(t));
      if (!val) continue;
      const subTags = parseEmvTlv(val);
      for (const subVal of subTags.values()) {
        if (/^[a-z0-9._-]+@[a-z0-9.-]{2,}$/i.test(subVal.trim())) {
          foundVpa = subVal.trim();
          break;
        }
      }
      if (!foundVpa) {
        const inlineVpa = val.match(/[a-z0-9._-]+@[a-z0-9]{2,}/i);
        if (inlineVpa?.[0]) foundVpa = inlineVpa[0];
      }
      if (foundVpa) break;
    }
    if (foundVpa) {
      return {
        vpa: foundVpa,
        businessName: topTags.get('59')?.trim() || undefined,
        merchantCode: topTags.get('52')?.trim() || undefined,
      };
    }
  }

  // 3. Direct plain VPA (e.g. "merchant@ybl" or "upi:merchant@ybl")
  const plainMatch = trimmed.match(/^(?:upi:)?([a-z0-9._-]+@[a-z0-9]{2,})$/i);
  if (plainMatch?.[1]) {
    return { vpa: plainMatch[1] };
  }

  return null;
}

export const SMS_NOTIFICATION_PACKAGES = new Set([
  'sms.bank',
  'com.google.android.apps.messaging',
  'com.samsung.android.messaging',
  'com.android.mms',
  'com.oplus.mms',
  'com.coloros.mms',
  'com.oneplus.mms',
  'com.miui.mms',
  'com.vivo.mms',
  'com.android.messaging',
]);

export interface QrProviderGroup {
  id: string;
  label: string;
  packages: string[];
}

export const QR_PROVIDER_APP_GROUPS: QrProviderGroup[] = [
  { id: 'phonepe', label: 'PhonePe', packages: ['com.phonepe.app.business', 'com.phonepe.app'] },
  { id: 'phonepe_business', label: 'PhonePe Business only', packages: ['com.phonepe.app.business'] },
  {
    id: 'gpay',
    label: 'Google Pay',
    packages: ['com.google.android.apps.nbu.paisa.merchant', 'com.google.android.apps.nbu.paisa.user'],
  },
  { id: 'gpay_business', label: 'GPay Business only', packages: ['com.google.android.apps.nbu.paisa.merchant'] },
  { id: 'paytm', label: 'Paytm', packages: ['com.paytm.business', 'net.one97.paytm'] },
  { id: 'paytm_business', label: 'Paytm Business only', packages: ['com.paytm.business'] },
  { id: 'bharatpe', label: 'BharatPe', packages: ['com.bharatpe.merchant', 'com.bharatpe.app', 'com.postpe.app'] },
  { id: 'bhim', label: 'BHIM UPI', packages: ['in.org.npci.upiapp'] },
  {
    id: 'amazon',
    label: 'Amazon Pay',
    packages: ['in.amazon.mShop.android.shopping', 'com.amazon.mShop.android.shopping'],
  },
  { id: 'cred', label: 'CRED', packages: ['com.dreamplug.androidapp'] },
  { id: 'whatsapp', label: 'WhatsApp Pay', packages: ['com.whatsapp'] },
  { id: 'navi', label: 'Navi UPI', packages: ['com.naviapp'] },
  { id: 'supermoney', label: 'super.money', packages: ['money.super.payments'] },
  { id: 'mobikwik', label: 'MobiKwik', packages: ['com.mobikwik_new'] },
  { id: 'airtel', label: 'Airtel Pay', packages: ['com.myairtelapp'] },
  { id: 'jio', label: 'JioPay', packages: ['com.jio.myjio'] },
  { id: 'hdfc', label: 'HDFC', packages: ['com.snapwork.hdfc', 'com.hdfcbank.payzapp'] },
  { id: 'icici', label: 'ICICI iMobile', packages: ['com.csam.icici.bank.imobile'] },
  { id: 'sbi', label: 'SBI', packages: ['com.sbi.lotusintouch', 'com.sbi.upi'] },
  { id: 'axis', label: 'Axis', packages: ['com.axis.mobile'] },
  { id: 'kotak', label: 'Kotak811', packages: ['com.msf.kbank.mobile'] },
];

export interface QrProviderInference {
  label: string;
  handle: string;
  packages: string[];
  isBankHandle: boolean;
}

export function inferQrProviderFromVpa(vpa?: string): QrProviderInference {
  const clean = (vpa || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === clean.length - 1) {
    return { label: 'Not configured', handle: '', packages: [], isBankHandle: false };
  }
  const localPart = clean.slice(0, atIdx);
  const handle = clean.slice(atIdx + 1);

  if (localPart.startsWith('bharatpe') || localPart.startsWith('bp.') || ['bharatpe', 'postpe', 'fbpe'].includes(handle)) {
    return {
      label: 'BharatPe',
      handle,
      packages: ['com.bharatpe.merchant', 'com.bharatpe.app', 'com.postpe.app'],
      isBankHandle: false,
    };
  }
  if (
    localPart.startsWith('paytm') ||
    ['paytm', 'paytmqr', 'ptyes', 'ptaxis', 'pthdfc', 'ptsbi', 'ptys'].includes(handle)
  ) {
    const isMerchant = localPart.startsWith('paytmqr') || localPart.startsWith('paytm.');
    return {
      label: isMerchant ? 'Paytm Business' : 'Paytm',
      handle,
      packages: isMerchant ? ['com.paytm.business', 'net.one97.paytm'] : ['com.paytm.business', 'net.one97.paytm'],
      isBankHandle: false,
    };
  }
  if (['ybl', 'ibl', 'axl'].includes(handle)) {
    return {
      label: 'PhonePe',
      handle,
      packages: ['com.phonepe.app.business', 'com.phonepe.app'],
      isBankHandle: false,
    };
  }
  if (['okicici', 'okhdfcbank', 'okaxis', 'oksbi', 'okbizaxis'].includes(handle)) {
    return {
      label: handle === 'okbizaxis' ? 'Google Pay for Business' : 'Google Pay',
      handle,
      packages: ['com.google.android.apps.nbu.paisa.merchant', 'com.google.android.apps.nbu.paisa.user'],
      isBankHandle: false,
    };
  }
  if (handle === 'upi') {
    return { label: 'BHIM UPI', handle, packages: ['in.org.npci.upiapp'], isBankHandle: false };
  }
  if (['apl', 'rapl', 'yapl'].includes(handle)) {
    return {
      label: 'Amazon Pay',
      handle,
      packages: ['in.amazon.mShop.android.shopping', 'com.amazon.mShop.android.shopping'],
      isBankHandle: false,
    };
  }
  if (['cred', 'yescred'].includes(handle)) {
    return { label: 'CRED', handle, packages: ['com.dreamplug.androidapp'], isBankHandle: false };
  }
  if (['waaxis', 'wahdfcbank', 'waicici', 'wasbi'].includes(handle)) {
    return { label: 'WhatsApp Pay', handle, packages: ['com.whatsapp'], isBankHandle: false };
  }
  if (['navi', 'naviaxis'].includes(handle)) {
    return { label: 'Navi UPI', handle, packages: ['com.naviapp'], isBankHandle: false };
  }
  if (['superyes', 'supermoney'].includes(handle)) {
    return { label: 'super.money', handle, packages: ['money.super.payments'], isBankHandle: false };
  }
  if (['ikwik', 'mbk'].includes(handle)) {
    return { label: 'MobiKwik', handle, packages: ['com.mobikwik_new'], isBankHandle: false };
  }
  if (['airtel', 'airtelpaymentsbank', 'mairtel'].includes(handle)) {
    return { label: 'Airtel Pay', handle, packages: ['com.myairtelapp'], isBankHandle: false };
  }
  if (['jio', 'jiopay'].includes(handle)) {
    return { label: 'JioPay', handle, packages: ['com.jio.myjio'], isBankHandle: false };
  }
  if (handle === 'freecharge') {
    return { label: 'Freecharge', handle, packages: ['com.freecharge.android'], isBankHandle: false };
  }
  if (['fampay', 'fam'].includes(handle)) {
    return { label: 'FamPay', handle, packages: ['com.fampay.in'], isBankHandle: false };
  }
  if (['hdfcbank', 'pz', 'payzapp'].includes(handle)) {
    return {
      label: 'HDFC Bank',
      handle,
      packages: ['com.snapwork.hdfc', 'com.hdfcbank.payzapp'],
      isBankHandle: true,
    };
  }
  if (handle === 'icici') {
    return { label: 'ICICI Bank', handle, packages: ['com.csam.icici.bank.imobile'], isBankHandle: true };
  }
  if (['sbi', 'sbipay'].includes(handle)) {
    return { label: 'SBI', handle, packages: ['com.sbi.lotusintouch', 'com.sbi.upi'], isBankHandle: true };
  }
  if (['axisbank', 'axis'].includes(handle)) {
    return { label: 'Axis Bank', handle, packages: ['com.axis.mobile'], isBankHandle: true };
  }
  if (['kotak', 'kmbl', 'kotak811'].includes(handle)) {
    return { label: 'Kotak Bank', handle, packages: ['com.msf.kbank.mobile'], isBankHandle: true };
  }

  if (handle === 'cnrb') {
    return {
      label: 'Canara Bank',
      handle,
      packages: ['com.canarabank.mobility'],
      isBankHandle: true,
    };
  }
  if (handle === 'barodampay') {
    return {
      label: 'Bank of Baroda',
      handle,
      packages: ['com.bankofbaroda.upi', 'com.bankofbaroda.mconnect'],
      isBankHandle: true,
    };
  }
  if (['uboi', 'unionbank', 'unionbankofindia'].includes(handle)) {
    return {
      label: 'Union Bank',
      handle,
      packages: ['com.infrasoft.uboi'],
      isBankHandle: true,
    };
  }
  if (handle === 'pnb') {
    return {
      label: 'PNB',
      handle,
      packages: ['com.pnb.mobilebanking'],
      isBankHandle: true,
    };
  }
  if (handle === 'idbi') {
    return {
      label: 'IDBI Bank',
      handle,
      packages: ['com.idbi.goMobile'],
      isBankHandle: true,
    };
  }
  if (handle === 'idfcbank') {
    return {
      label: 'IDFC FIRST Bank',
      handle,
      packages: ['com.idfcfirstbank.optimus'],
      isBankHandle: true,
    };
  }
  if (handle === 'indus') {
    return {
      label: 'IndusInd Bank',
      handle,
      packages: ['com.mgs.induspsp', 'com.indusind.indie', 'com.fss.indus'],
      isBankHandle: true,
    };
  }
  if (['yesbank', 'yespay'].includes(handle)) {
    return {
      label: 'Yes Bank',
      handle,
      packages: ['com.YesBank'],
      isBankHandle: true,
    };
  }
  if (handle === 'rbl') {
    return {
      label: 'RBL Bank',
      handle,
      packages: ['com.rblbank.mobank'],
      isBankHandle: true,
    };
  }
  if (handle === 'federal') {
    return {
      label: 'Federal Bank',
      handle,
      packages: ['com.upi.federalbank.org.lotza'],
      isBankHandle: true,
    };
  }
  if (handle === 'aubank') {
    return {
      label: 'AU Bank',
      handle,
      packages: ['com.aubank.au0101'],
      isBankHandle: true,
    };
  }
  if (['centralbank', 'cboi'].includes(handle)) {
    return {
      label: 'Central Bank',
      handle,
      packages: ['com.infrasofttech.CentralBank'],
      isBankHandle: true,
    };
  }
  if (handle === 'jupiteraxis') {
    return {
      label: 'Jupiter',
      handle,
      packages: ['money.jupiter', 'com.axis.mobile'],
      isBankHandle: true,
    };
  }

  return {
    label: `@${handle}`,
    handle,
    packages: [],
    isBankHandle: true,
  };
}

export function extractAccountLast4Mentions(text: string): string[] {
  const results = new Set<string>();
  const clean = text || '';

  // Matches bank SMS patterns like: "A/c **4812", "Acct XX9104", "A/C XXXXX1234", "Account ending in 4812", "A/c no. 4812"
  const accountContextPattern =
    /\b(?:a\/?c|acct?|account)\s*(?:no\.?\s*)?(?:ending\s+(?:in\s+)?)?(?:[xX*#]+\s*)?([0-9]{4,18})\b|\b(?:ending\s+(?:in\s+)?)([0-9]{4})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = accountContextPattern.exec(clean)) !== null) {
    const digits = (match[1] || match[2] || '').trim();
    if (digits.length >= 4) {
      results.add(digits.slice(-4));
    }
  }

  // Matches standalone masked accounts like "XX4812", "**4812", "xxxx4812"
  const maskedPattern = /(?<![a-z0-9])[xX*#]{2,12}([0-9]{4})\b/g;
  while ((match = maskedPattern.exec(clean)) !== null) {
    if (match[1]) {
      results.add(match[1]);
    }
  }

  return Array.from(results);
}

export function extractExplicitReceiverVpa(text: string): string | null {
  const clean = (text || '').trim();
  if (!clean) return null;
  const pattern =
    /\b(?:credited\s+to\s+(?:vpa\s+|upi\s+id\s+)?|received\s+(?:on|in)\s+(?:vpa\s+|upi\s+id\s+|qr\s+)?|paid\s+to\s+(?:vpa\s+)?|to\s+your\s+(?:vpa|upi\s+id)\s+|receiver(?:\s+vpa)?\s*[:=-]\s*|receiver\s+id\s*[:=-]\s*|merchant\s+vpa\s*[:=-]\s*|qr\s+vpa\s*[:=-]\s*)([a-z0-9._-]+@[a-z0-9]{2,})/i;
  const match = clean.match(pattern);
  return match?.[1] ? match[1].toLowerCase() : null;
}

export interface AddedQrFilterInput {
  packageName?: string;
  rawText?: string;
  addedQrVpa?: string;
  allowedPackages?: string[];
  linkedAccountLast4?: string;
}

export interface AddedQrFilterResult {
  matched: boolean;
  reason?: string;
}

export function matchesAddedQrFilter(input: AddedQrFilterInput): AddedQrFilterResult {
  const pkg = (input.packageName || '').trim().toLowerCase();
  const rawText = (input.rawText || '').trim();
  const textLower = rawText.toLowerCase();
  const addedVpa = (input.addedQrVpa || '').trim().toLowerCase();
  const acct4 = (input.linkedAccountLast4 || '').replace(/\D/g, '').slice(-4);
  const customPackages = (input.allowedPackages || []).map((p) => p.trim().toLowerCase()).filter(Boolean);
  const inferred = inferQrProviderFromVpa(addedVpa);
  const effectivePackages = new Set(customPackages.length > 0 ? customPackages : inferred.packages);

  // If no added QR identity has been set yet, don't suppress valid payments.
  if (!addedVpa && acct4.length !== 4 && effectivePackages.size === 0) {
    return { matched: true };
  }

  // 1. Check explicit receiver VPA inside text (do NOT confuse payer VPAs after "by"/"from")
  const explicitReceiverVpa = extractExplicitReceiverVpa(rawText);
  if (explicitReceiverVpa && addedVpa) {
    if (explicitReceiverVpa !== addedVpa) {
      return { matched: false, reason: `Other receiver VPA (${explicitReceiverVpa})` };
    }
    return { matched: true };
  }

  // 2. If notification mentions the added VPA (not as sender after from/by), accept it
  const escapedVpa = addedVpa.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (
    addedVpa &&
    textLower.includes(addedVpa) &&
    !new RegExp(`\\b(?:from|by|payer)\\s+(?:upi[-:])?${escapedVpa}`, 'i').test(rawText)
  ) {
    return { matched: true };
  }

  const mentionedAccounts = extractAccountLast4Mentions(rawText);
  const isSmsSource = SMS_NOTIFICATION_PACKAGES.has(pkg);

  // 3. Bank SMS verification: must match linked bank A/c last 4 (if configured)
  if (isSmsSource) {
    if (acct4.length === 4) {
      if (mentionedAccounts.includes(acct4)) {
        return { matched: true };
      }
      if (mentionedAccounts.length > 0) {
        return {
          matched: false,
          reason: `Other bank A/c (**${mentionedAccounts[0]}) != **${acct4}`,
        };
      }
      return {
        matched: false,
        reason: `Bank SMS does not mention A/c **${acct4}`,
      };
    }

    // No linkedAccountLast4 set yet: Bank SMS cannot prove which QR/account was credited
    return {
      matched: false,
      reason: 'Bank SMS ignored until Linked Bank A/c last 4 digits are added for this QR',
    };
  }

  // 4. Non-SMS app push notifications: if the text mentions another bank A/c and acct4 is configured, reject
  if (acct4.length === 4 && mentionedAccounts.length > 0 && !mentionedAccounts.includes(acct4)) {
    return {
      matched: false,
      reason: `Other bank A/c (**${mentionedAccounts[0]}) != **${acct4}`,
    };
  }

  // 5. Match UPI app package against added QR's receiving app(s)
  if (effectivePackages.size > 0) {
    if (pkg && effectivePackages.has(pkg)) {
      return { matched: true };
    }
    const appLabel = PACKAGE_TO_APP[pkg] || pkg || 'Unknown app';
    return {
      matched: false,
      reason: `Other UPI app (${appLabel}; expecting ${inferred.label || 'Added QR app'})`,
    };
  }

  // If handle is custom bank VPA with unknown app packages, allow matching bank account SMS (handled above) or fail safely
  if (acct4.length === 4 && mentionedAccounts.includes(acct4)) {
    return { matched: true };
  }

  return {
    matched: false,
    reason: `Select receiving app or add Bank A/c last 4 for ${addedVpa || 'this QR'}`,
  };
}

export function isSyntheticTransactionUtr(utr?: string): boolean {
  const u = String(utr || '').trim().toUpperCase();
  if (!u) return true;
  return /^(NTF\d{8,}|FCM\d{8,}|UTR\d{10,}|SIM\d{6,}|LOC\d{6,})/.test(u);
}

export interface DedupCandidate {
  id?: string;
  amount: number;
  utr?: string;
  appName?: string;
  payerName?: string;
  source?: string;
  rawText?: string;
  createdAt?: string | number;
}

function isListenerSource(source?: string): boolean {
  const s = String(source || '').trim().toLowerCase();
  return s === 'android-listener' || s === 'fcm-push' || s === 'cloud-sync';
}

export function isNearDuplicatePayment(
  a: DedupCandidate,
  b: DedupCandidate,
  windowMs = 45_000
): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  const utrA = String(a.utr || '').trim();
  const utrB = String(b.utr || '').trim();
  if (utrA && utrB && utrA === utrB) return true;

  if (!isListenerSource(a.source) && !isListenerSource(b.source)) {
    return false;
  }

  const centsA = Math.round(Number(a.amount) * 100);
  const centsB = Math.round(Number(b.amount) * 100);
  if (!Number.isFinite(centsA) || !Number.isFinite(centsB) || centsA <= 0 || centsA !== centsB) {
    return false;
  }

  const msA = typeof a.createdAt === 'number' ? a.createdAt : a.createdAt ? new Date(a.createdAt).getTime() : NaN;
  const msB = typeof b.createdAt === 'number' ? b.createdAt : b.createdAt ? new Date(b.createdAt).getTime() : NaN;
  if (!Number.isFinite(msA) || !Number.isFinite(msB) || Math.abs(msA - msB) > windowMs) {
    return false;
  }

  const rawA = String(a.rawText || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const rawB = String(b.rawText || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (rawA && rawB && rawA === rawB) return true;

  const expA = !isSyntheticTransactionUtr(utrA);
  const expB = !isSyntheticTransactionUtr(utrB);
  if (expA && expB && utrA !== utrB) {
    return false;
  }

  const appA = String(a.appName || '').trim().toLowerCase();
  const appB = String(b.appName || '').trim().toLowerCase();
  const payerA = String(a.payerName || '').trim().toLowerCase();
  const payerB = String(b.payerName || '').trim().toLowerCase();
  const distinctNamedPayers =
    appA !== 'bank sms' &&
    appB !== 'bank sms' &&
    payerA.length > 0 &&
    payerB.length > 0 &&
    payerA !== 'customer' &&
    payerB !== 'customer' &&
    payerA !== payerB;

  return !distinctNamedPayers;
}

export function dedupeTransactionsList<T extends DedupCandidate>(items: T[]): T[] {
  const result: T[] = [];
  for (const item of items) {
    if (
      (item as any)?.source === 'simulator' ||
      (item as any)?.source === 'test-ring' ||
      (item as any)?.isTest
    ) {
      continue;
    }
    if (result.some((existing) => isNearDuplicatePayment(existing, item))) {
      continue;
    }
    result.push(item);
  }
  return result;
}
