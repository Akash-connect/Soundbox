import type { VoiceLanguageCode } from '../types/soundbox';

export interface VoiceLanguageOption {
  code: VoiceLanguageCode;
  label: string;
  nativeLabel: string;
  samplePreview: string;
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
  announceThankYou?: boolean;
  thankYouMessage?: string;
}): string {
  const {
    amount,
    appName = 'UPI',
    payerName = '',
    language,
    announceAppName = true,
    announcePayerName = false,
    announceThankYou = false,
    thankYouMessage = '',
  } = params;

  const rounded = Math.round(amount * 100) / 100;
  const hasPaise = Math.round((rounded - Math.floor(rounded)) * 100) > 0;
  const amountText = formatAmountSpoken(rounded, language);

  const appPrefix = announceAppName && appName ? appName : 'UPI';
  const payerSuffix =
    announcePayerName && payerName && payerName !== 'Customer'
      ? ` from ${payerName}`
      : '';

  let base: string;
  switch (language) {
    case 'hi-IN':
      base = `${announceAppName ? `${appPrefix} पर ` : ''}${amountText} रुपये प्राप्त हुए${
        announcePayerName && payerName && payerName !== 'Customer'
          ? `, ${payerName} से`
          : ''
      }`;
      break;
    case 'mr-IN':
      base = `${announceAppName ? `${appPrefix} वर ` : ''}${amountText} रुपये प्राप्त झाले`;
      break;
    case 'ta-IN':
      base = `${announceAppName ? `${appPrefix} மூலம் ` : ''}${amountText} ரூபாய் பெறப்பட்டது`;
      break;
    case 'te-IN':
      base = `${announceAppName ? `${appPrefix} ద్వారా ` : ''}${amountText} రూపాయలు వచ్చాయి`;
      break;
    case 'kn-IN':
      base = `${announceAppName ? `${appPrefix} ಮೂಲಕ ` : ''}${amountText} ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ`;
      break;
    case 'bn-IN':
      base = `${announceAppName ? `${appPrefix}-তে ` : ''}${amountText} টাকা পাওয়া গেছে`;
      break;
    case 'gu-IN':
      base = `${announceAppName ? `${appPrefix} પર ` : ''}${amountText} રૂપિયા મળ્યા છે`;
      break;
    case 'en-IN':
    default: {
      const unitPart = hasPaise ? amountText : `${amountText} rupees`;
      const appPart = announceAppName ? ` on ${appPrefix}` : '';
      base = `Received ${unitPart}${appPart}${payerSuffix}`;
      break;
    }
  }

  const cleanThankYou = announceThankYou ? String(thankYouMessage || '').trim() : '';
  return cleanThankYou ? `${base}. ${cleanThankYou}` : base;
}
