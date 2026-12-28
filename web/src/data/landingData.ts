export const PLAY_STORE_URL =
  process.env.NEXT_PUBLIC_PLAY_STORE_URL?.trim() ||
  'https://play.google.com/store/apps/details?id=in.bolpaisa.app';

export const APP_STORE_URL =
  process.env.NEXT_PUBLIC_APP_STORE_URL?.trim() ||
  'https://apps.apple.com/search?term=BOL%20PAISA';

export const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || 'support@bolpaisa.app';

export type VoiceLanguageCode =
  | 'en-IN'
  | 'hi-IN'
  | 'mr-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'bn-IN'
  | 'gu-IN'
  | 'ml-IN'
  | 'pa-IN'
  | 'or-IN';

export type UpiAutopayAppId = 'paytm' | 'phonepe' | 'gpay' | 'upi';

export type PlanId = 'monthly' | 'quarterly' | 'annual';

export interface VoiceLanguageOption {
  code: VoiceLanguageCode;
  shortCode: string;
  label: string;
  nativeLabel: string;
  samplePreview: string;
}

export interface VoiceModelPreset {
  id: string;
  name: string;
  badge: string;
  tagline: string;
  rate: number;
  pitch: number;
}

export interface AutoPayAppOption {
  id: UpiAutopayAppId;
  label: string;
  subtitle: string;
}

export interface PricingPlan {
  id: PlanId;
  name: string;
  badge?: string;
  subtitle: string;
  price: number;
  period: string;
  effectiveNote: string;
  trialLabel: string;
  featured?: boolean;
  features: string[];
}

export interface LedgerAnalyticsTab {
  id: 'today' | 'week' | 'month';
  label: string;
  headlineAmount: number;
  deltaLabel: string;
  txCountLabel: string;
  bars: Array<{ label: string; value: number; pct: number }>;
  appShares: Array<{ app: string; amount: string; pct: number; color: string }>;
}

export interface FaqItem {
  num: string;
  question: string;
  answer: string;
}

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  {
    code: 'hi-IN',
    shortCode: 'HI',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    samplePreview: '500 रुपये प्राप्त हुए',
  },
  {
    code: 'en-IN',
    shortCode: 'EN',
    label: 'English (IN)',
    nativeLabel: 'English',
    samplePreview: 'Received 500 rupees',
  },
  {
    code: 'mr-IN',
    shortCode: 'MR',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    samplePreview: '500 रुपये प्राप्त झाले',
  },
  {
    code: 'ta-IN',
    shortCode: 'TA',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    samplePreview: '500 ரூபாய் பெறப்பட்டது',
  },
  {
    code: 'te-IN',
    shortCode: 'TE',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    samplePreview: '500 రూపాయలు వచ్చాయి',
  },
  {
    code: 'kn-IN',
    shortCode: 'KN',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    samplePreview: '500 ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
  },
  {
    code: 'bn-IN',
    shortCode: 'BN',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    samplePreview: '500 টাকা পাওয়া গেছে',
  },
  {
    code: 'gu-IN',
    shortCode: 'GU',
    label: 'Gujarati',
    nativeLabel: 'ગુજરાતી',
    samplePreview: '500 રૂપિયા મળ્યા છે',
  },
  {
    code: 'ml-IN',
    shortCode: 'ML',
    label: 'Malayalam',
    nativeLabel: 'മലയാളം',
    samplePreview: '500 രൂപ ലഭിച്ചു',
  },
  {
    code: 'pa-IN',
    shortCode: 'PA',
    label: 'Punjabi',
    nativeLabel: 'ਪੰਜਾਬੀ',
    samplePreview: '500 ਰੁਪਏ ਪ੍ਰਾਪਤ ਹੋਏ',
  },
  {
    code: 'or-IN',
    shortCode: 'OR',
    label: 'Odia',
    nativeLabel: 'ଓଡ଼ିଆ',
    samplePreview: '500 ଟଙ୍କା ମିଳିଛି',
  },
];

export const VOICE_MODELS: VoiceModelPreset[] = [
  {
    id: 'classic',
    name: 'Classic Soundbox',
    badge: 'Balanced',
    tagline: 'Crisp default shop counter delivery',
    rate: 0.96,
    pitch: 1.0,
  },
  {
    id: 'warm_female',
    name: 'Soft Bright',
    badge: 'Warm',
    tagline: 'Higher-pitch polite retail clarity',
    rate: 0.98,
    pitch: 1.15,
  },
  {
    id: 'deep_male',
    name: 'Studio Deep',
    badge: 'Deep',
    tagline: 'Lower authoritative counter voice',
    rate: 0.94,
    pitch: 0.84,
  },
  {
    id: 'rush_fast',
    name: 'Express Counter',
    badge: '1.16x',
    tagline: 'Rapid-fire alerts during queue rush',
    rate: 1.16,
    pitch: 1.04,
  },
  {
    id: 'market_loud',
    name: 'Market Clarity',
    badge: '0.82x',
    tagline: 'Measured spacing for loud street markets',
    rate: 0.82,
    pitch: 1.08,
  },
];

export const AUTOPAY_APPS: AutoPayAppOption[] = [
  { id: 'paytm', label: 'Paytm', subtitle: 'Instant UPI AutoPay mandate' },
  { id: 'phonepe', label: 'PhonePe', subtitle: 'Recommended UPI AutoPay app' },
  { id: 'gpay', label: 'GPay', subtitle: 'Google Pay UPI AutoPay' },
  { id: 'upi', label: 'Any UPI App', subtitle: 'BHIM, Amazon Pay, CRED & others' },
];

export const PRICING_PLANS: PricingPlan[] = [
  {
    id: 'monthly',
    name: 'Monthly Pro',
    subtitle: 'Month-to-month flexibility for growing shops',
    price: 79,
    period: '/ month',
    effectiveNote: '₹2.63/day • Cancel anytime in 1 tap',
    trialLabel: '1-Day Free Trial • ₹0 today',
    features: [
      'Unlimited UPI counter voice alerts',
      'All 11 Indian languages & Male/Female voices',
      'Multi-cashier WebSocket sync',
      'Screen-off Android foreground survival',
    ],
  },
  {
    id: 'annual',
    name: 'Annual Pro',
    badge: '38% OFF • MOST CHOSEN',
    subtitle: 'Lowest per-month cost with 12-month price lock',
    price: 599,
    period: '/ year',
    effectiveNote: '₹49/mo effective • Saves ₹349 every year',
    trialLabel: '1-Day Free Trial • ₹0 today',
    featured: true,
    features: [
      'Everything in Monthly Pro included',
      'Lowest rate: ₹49/mo effective (4+ months free)',
      'Unlimited synced cashier counter phones',
      'Full payment reports & CSV export logs',
    ],
  },
  {
    id: 'quarterly',
    name: 'Quarterly Saver',
    badge: 'SAVE 16%',
    subtitle: 'Four simple renewals per year with full sync',
    price: 199,
    period: '/ 3 months',
    effectiveNote: '₹66/mo effective • Save ₹38/quarter',
    trialLabel: '1-Day Free Trial • ₹0 today',
    features: [
      'Everything in Monthly Pro included',
      'Fewer billing cycles (4x/year)',
      'Supports 30+ UPI apps & bank SMS alerts',
      'Switch plans or pause anytime',
    ],
  },
];

export const ANALYTIC_TABS: LedgerAnalyticsTab[] = [
  {
    id: 'today',
    label: 'Today',
    headlineAmount: 6840,
    deltaLabel: '+18% vs yesterday',
    txCountLabel: '24 verified UPI receipts',
    bars: [
      { label: '9a', value: 420, pct: 28 },
      { label: '11a', value: 1180, pct: 64 },
      { label: '1p', value: 1890, pct: 95 },
      { label: '3p', value: 940, pct: 52 },
      { label: '5p', value: 1520, pct: 78 },
      { label: '7p', value: 890, pct: 48 },
    ],
    appShares: [
      { app: 'PhonePe', amount: '₹3,120', pct: 46, color: '#5F259F' },
      { app: 'Google Pay', amount: '₹2,340', pct: 34, color: '#1A73E8' },
      { app: 'Paytm & BHIM', amount: '₹1,380', pct: 20, color: '#00A9E0' },
    ],
  },
  {
    id: 'week',
    label: '7 Days',
    headlineAmount: 44920,
    deltaLabel: '+12% vs last week',
    txCountLabel: '158 verified UPI receipts',
    bars: [
      { label: 'Mon', value: 5400, pct: 62 },
      { label: 'Tue', value: 4920, pct: 56 },
      { label: 'Wed', value: 6810, pct: 78 },
      { label: 'Thu', value: 7420, pct: 86 },
      { label: 'Fri', value: 8290, pct: 96 },
      { label: 'Sat', value: 6840, pct: 79 },
    ],
    appShares: [
      { app: 'PhonePe', amount: '₹21,560', pct: 48, color: '#5F259F' },
      { app: 'Google Pay', amount: '₹14,370', pct: 32, color: '#1A73E8' },
      { app: 'Paytm & BHIM', amount: '₹8,990', pct: 20, color: '#00A9E0' },
    ],
  },
  {
    id: 'month',
    label: '30 Days',
    headlineAmount: 189400,
    deltaLabel: 'UTR duplicate guard: 0 double counts',
    txCountLabel: '642 verified UPI receipts',
    bars: [
      { label: 'Wk 1', value: 42100, pct: 74 },
      { label: 'Wk 2', value: 46800, pct: 84 },
      { label: 'Wk 3', value: 51900, pct: 95 },
      { label: 'Wk 4', value: 48600, pct: 88 },
    ],
    appShares: [
      { app: 'PhonePe', amount: '₹87,120', pct: 46, color: '#5F259F' },
      { app: 'Google Pay', amount: '₹64,390', pct: 34, color: '#1A73E8' },
      { app: 'Paytm & BHIM', amount: '₹37,890', pct: 20, color: '#00A9E0' },
    ],
  },
];

export const MERCHANT_ENVIRONMENTS = [
  { name: 'Kirana & Supermarkets', metric: 'Peak checkout speed' },
  { name: 'Chai & Quick-Service Counters', metric: 'Hands-free audio' },
  { name: 'Pharmacies & Clinics', metric: 'UTR verification' },
  { name: 'Electronics & Showrooms', metric: 'High-ticket clarity' },
  { name: 'Restaurants & Bakeries', metric: 'Multi-cashier sync' },
  { name: 'Fleet & Service Desks', metric: 'Bluetooth boost' },
];

export const BENCHMARK_ROWS = [
  {
    label: 'Upfront hardware or SIM fee',
    bolPaisa: '₹0 (runs on your existing phone)',
    hardware: '₹199 – ₹299 per box',
  },
  {
    label: 'Monthly recurring cost',
    bolPaisa: '₹49 – ₹79 / mo total',
    hardware: '₹100 – ₹125 + GST per box',
  },
  {
    label: 'Additional cashier counters',
    bolPaisa: 'Included via 6-char pairing code',
    hardware: 'Separate rental + eSIM per desk',
  },
  {
    label: 'UPI ecosystem coverage',
    bolPaisa: 'PhonePe, GPay, Paytm, BHIM, 30+ apps',
    hardware: 'Typically locked to single app/QR',
  },
  {
    label: 'Visual ledger & UTR deduplication',
    bolPaisa: 'Real-time charts, payer names & CSV',
    hardware: 'Audio only — zero dashboard',
  },
];

export const MERCHANT_FAQS: FaqItem[] = [
  {
    num: '01',
    question: 'How does the ₹0 1-Day Trial work and what happens after 24 hours?',
    answer:
      'You start using every feature—all 8 languages, screen-off alerts, and cashier counter sync—at ₹0 today. After 24 hours, your selected plan continues at ₹79/month (or ₹49/month effective on Annual Pro). You can cancel in one tap inside Settings anytime before renewal.',
  },
  {
    num: '02',
    question: 'Does BOL PAISA require my bank login password, UPI PIN, or KYC?',
    answer:
      'No. BOL PAISA never asks for banking logins, PINs, or Aadhaar/PAN KYC. After you scan your existing shop QR code, it reads incoming UPI payment notifications locally on your phone with explicit Notification Access permission.',
  },
  {
    num: '03',
    question: 'How do Cashiers pair without seeing Owner settings or banking?',
    answer:
      'Cashiers stay completely isolated from Admin controls. In the BOL PAISA app, a Cashier simply enters their own 10-digit mobile number and your shop’s 6-character pairing code from Settings. Their phone announces live counter payments immediately over WebSocket.',
  },
  {
    num: '04',
    question: 'Will it announce payments twice if both PhonePe and Bank SMS fire?',
    answer:
      'No. BOL PAISA extracts the UTR transaction ID and collapses companion push notifications + Bank SMS credits automatically so every genuine customer payment speaks exactly once.',
  },
  {
    num: '05',
    question: 'Does it keep speaking if the counter phone screen turns off?',
    answer:
      'Yes. On Android, BOL PAISA runs a persistent foreground service with audio focus and optional auto-max counter volume, plus native Text-to-Speech fallback even when the app is minimized or the display sleeps.',
  },
];

export function resolveTtsLocaleTag(language: VoiceLanguageCode | string): string {
  return String(language || 'en-IN');
}

export function buildAnnouncementText(params: {
  amount: number;
  appName?: string;
  payerName?: string;
  language: VoiceLanguageCode;
  announceAppName?: boolean;
  announcePayerName?: boolean;
}): string {
  const {
    amount,
    appName = 'PhonePe',
    payerName = 'Ramesh',
    language,
    announceAppName = true,
    announcePayerName = false,
  } = params;
  const rupees = Math.round(amount);
  const appPrefix = announceAppName && appName ? appName : 'UPI';
  const cleanPayer = String(payerName || '').trim();
  const hasPayer = announcePayerName && cleanPayer && cleanPayer.toLowerCase() !== 'customer';

  switch (language) {
    case 'hi-IN':
      return `${announceAppName ? `${appPrefix} पर ` : ''}${rupees} रुपये प्राप्त हुए${
        hasPayer ? `, ${cleanPayer} से` : ''
      }`;
    case 'mr-IN':
      return `${announceAppName ? `${appPrefix} वर ` : ''}${rupees} रुपये प्राप्त झाले${
        hasPayer ? `, ${cleanPayer} कडून` : ''
      }`;
    case 'ta-IN':
      return `${announceAppName ? `${appPrefix} மூலம் ` : ''}${rupees} ரூபாய் பெறப்பட்டது${
        hasPayer ? `, அனுப்பியவர் ${cleanPayer}` : ''
      }`;
    case 'te-IN':
      return `${announceAppName ? `${appPrefix} ద్వారా ` : ''}${rupees} రూపాయలు వచ్చాయి${
        hasPayer ? `, పంపినవారు ${cleanPayer}` : ''
      }`;
    case 'kn-IN':
      return `${announceAppName ? `${appPrefix} ಮೂಲಕ ` : ''}${rupees} ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ${
        hasPayer ? `, ಕಳುಹಿಸಿದವರು ${cleanPayer}` : ''
      }`;
    case 'bn-IN':
      return `${announceAppName ? `${appPrefix}-তে ` : ''}${rupees} টাকা পাওয়া গেছে${
        hasPayer ? `, ${cleanPayer} থেকে` : ''
      }`;
    case 'gu-IN':
      return `${announceAppName ? `${appPrefix} પર ` : ''}${rupees} રૂપિયા મળ્યા છે${
        hasPayer ? `, ${cleanPayer} તરફથી` : ''
      }`;
    case 'ml-IN':
      return `${announceAppName ? `${appPrefix} വഴി ` : ''}${rupees} രൂപ ലഭിച്ചു${
        hasPayer ? `, അയച്ചത് ${cleanPayer}` : ''
      }`;
    case 'pa-IN':
      return `${announceAppName ? `${appPrefix} ਰਾਹੀਂ ` : ''}${rupees} ਰੁਪਏ ਪ੍ਰਾਪਤ ਹੋਏ${
        hasPayer ? `, ${cleanPayer} ਵੱਲੋਂ` : ''
      }`;
    case 'or-IN':
      return `${announceAppName ? `${appPrefix} ଦ୍ୱାରା ` : ''}${rupees} ଟଙ୍କା ମିଳିଛି${
        hasPayer ? `, ${cleanPayer} ଙ୍କ ଠାରୁ` : ''
      }`;
    case 'en-IN':
    default:
      return `Received ${rupees} rupees${announceAppName ? ` on ${appPrefix}` : ''}${
        hasPayer ? ` from ${cleanPayer}` : ''
      }`;
  }
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}
