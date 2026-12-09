import type { VoiceLanguageCode } from '../types/soundbox';

export interface VoiceLanguageOption {
  code: VoiceLanguageCode;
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

export interface DeviceVoiceOption {
  identifier: string;
  displayName: string;
  subtitle: string;
  language: string;
  isOffline: boolean;
}

export const VOICE_MODELS: VoiceModelPreset[] = [
  {
    id: 'classic',
    name: 'Classic Soundbox',
    badge: 'Balanced',
    tagline: 'Crisp default shop counter voice',
    rate: 0.96,
    pitch: 1.0,
  },
  {
    id: 'warm_female',
    name: 'Soft Bright',
    badge: 'Warm',
    tagline: 'Higher-pitch clear & polite delivery',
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
    badge: 'Fast',
    tagline: 'Brisk quick announcement for rush hours',
    rate: 1.16,
    pitch: 1.04,
  },
  {
    id: 'market_loud',
    name: 'Market Clarity',
    badge: 'Slow',
    tagline: 'Slower clear pacing for busy shops',
    rate: 0.82,
    pitch: 1.08,
  },
];

export function filterAndFormatDeviceVoices(
  voices: Array<{
    identifier: string;
    name?: string;
    language: string;
    quality?: string;
  }>,
  selectedLanguage: VoiceLanguageCode
): DeviceVoiceOption[] {
  const [baseLang, region = ''] = selectedLanguage.toLowerCase().split('-');
  const matching = voices.filter((v) => {
    const vLang = (v.language || '').toLowerCase();
    return vLang === selectedLanguage.toLowerCase() || vLang.startsWith(`${baseLang}-`) || vLang === baseLang;
  });

  // Prioritize exact locale match (e.g., en-IN / hi-IN) then offline/local voices
  const sorted = [...matching].sort((a, b) => {
    const aExact = a.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
    const bExact = b.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    const aLocal = a.identifier.toLowerCase().includes('local') ? 1 : 0;
    const bLocal = b.identifier.toLowerCase().includes('local') ? 1 : 0;
    return bLocal - aLocal;
  });

  const FRIENDLY_VOICE_NAMES = [
    'Aarav',
    'Diya',
    'Kabir',
    'Meera',
    'Rohan',
    'Ananya',
    'Vikram',
    'Priya',
  ];

  return sorted.slice(0, 8).map((v, idx) => {
    const idLower = v.identifier.toLowerCase();
    const isNetwork = idLower.includes('network');
    const isOffline = !isNetwork;
    const rawName = (v.name || '').trim();
    const looksCryptic =
      !rawName ||
      rawName.includes('-x-') ||
      rawName === v.identifier ||
      rawName.length > 26;

    const displayName = looksCryptic
      ? FRIENDLY_VOICE_NAMES[idx % FRIENDLY_VOICE_NAMES.length]
      : rawName;

    const qualityLabel = v.quality === 'Enhanced' ? 'HD' : 'Standard';
    const modeLabel = isOffline ? 'Offline Free' : 'Network Voice';

    return {
      identifier: v.identifier,
      displayName,
      subtitle: `${modeLabel} • ${qualityLabel}`,
      language: v.language,
      isOffline,
    };
  });
}

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  {
    code: 'en-IN',
    label: 'English (India)',
    nativeLabel: 'English',
    samplePreview: 'Received 500 rupees on PhonePe',
  },
  {
    code: 'hi-IN',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    samplePreview: 'फ़ोनपे पर 500 रुपये प्राप्त हुए',
  },
  {
    code: 'mr-IN',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    samplePreview: 'फोनपे वर 500 रुपये प्राप्त झाले',
  },
  {
    code: 'ta-IN',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    samplePreview: 'ஃபோன்பே மூலம் 500 ரூபாய் பெறப்பட்டது',
  },
  {
    code: 'te-IN',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    samplePreview: 'ఫోన్‌పే ద్వారా 500 రూపాయలు వచ్చాయి',
  },
  {
    code: 'kn-IN',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    samplePreview: 'ಫೋನ್‌ಪೇ ಮೂಲಕ 500 ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
  },
  {
    code: 'bn-IN',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    samplePreview: 'ফোনপে-তে 500 টাকা পাওয়া গেছে',
  },
  {
    code: 'gu-IN',
    label: 'Gujarati',
    nativeLabel: 'ગુજરાતી',
    samplePreview: 'ફોનપે પર 500 રૂપિયા મળ્યા છે',
  },
];

function formatAmountSpoken(amount: number, lang: VoiceLanguageCode): string {
  const rounded = Math.round(amount * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  if (paise === 0) {
    return String(rupees);
  }
  if (lang === 'en-IN') {
    return `${rupees} rupees and ${paise} paise`;
  }
  return `${rupees}.${String(paise).padStart(2, '0')}`;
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
    appName = 'UPI',
    payerName = '',
    language,
    announceAppName = true,
    announcePayerName = false,
  } = params;

  const rounded = Math.round(amount * 100) / 100;
  const hasPaise = Math.round((rounded - Math.floor(rounded)) * 100) > 0;
  const amountText = formatAmountSpoken(rounded, language);

  const appPrefix = announceAppName && appName ? appName : 'UPI';
  const payerSuffix =
    announcePayerName && payerName && payerName !== 'Customer'
      ? ` from ${payerName}`
      : '';

  switch (language) {
    case 'hi-IN':
      return `${announceAppName ? `${appPrefix} पर ` : ''}${amountText} रुपये प्राप्त हुए${
        announcePayerName && payerName && payerName !== 'Customer'
          ? `, ${payerName} से`
          : ''
      }`;
    case 'mr-IN':
      return `${announceAppName ? `${appPrefix} वर ` : ''}${amountText} रुपये प्राप्त झाले`;
    case 'ta-IN':
      return `${announceAppName ? `${appPrefix} மூலம் ` : ''}${amountText} ரூபாய் பெறப்பட்டது`;
    case 'te-IN':
      return `${announceAppName ? `${appPrefix} ద్వారా ` : ''}${amountText} రూపాయలు వచ్చాయి`;
    case 'kn-IN':
      return `${announceAppName ? `${appPrefix} ಮೂಲಕ ` : ''}${amountText} ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ`;
    case 'bn-IN':
      return `${announceAppName ? `${appPrefix}-তে ` : ''}${amountText} টাকা পাওয়া গেছে`;
    case 'gu-IN':
      return `${announceAppName ? `${appPrefix} પર ` : ''}${amountText} રૂપિયા મળ્યા છે`;
    case 'en-IN':
    default: {
      const unitPart = hasPaise ? amountText : `${amountText} rupees`;
      const appPart = announceAppName ? ` on ${appPrefix}` : '';
      return `Received ${unitPart}${appPart}${payerSuffix}`;
    }
  }
}
