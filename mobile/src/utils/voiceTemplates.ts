import type { VoiceLanguageCode } from '../types/soundbox';

export interface VoiceLanguageOption {
  code: VoiceLanguageCode;
  label: string;
  nativeLabel: string;
  samplePreview: string;
}

export type VoiceGender = 'female' | 'male' | 'unknown';

export interface VoiceModelPreset {
  id: string;
  name: string;
  gender: 'female' | 'male';
  variantIndex: number;
  badge: string;
  tagline: string;
  rate: number;
  pitch: number;
  fallbackPitch: number;
}

export interface DeviceVoiceOption {
  identifier: string;
  displayName: string;
  subtitle: string;
  language: string;
  gender: VoiceGender;
  isOffline: boolean;
}

export const DEFAULT_VOICE_MODEL_ID = 'female_voice';

export const VOICE_MODELS: VoiceModelPreset[] = [
  {
    id: 'female_voice',
    name: 'Female Voice',
    gender: 'female',
    variantIndex: 0,
    badge: 'Female',
    tagline: 'Female voice',
    rate: 0.96,
    pitch: 1.0,
    fallbackPitch: 1.02,
  },
  {
    id: 'male_voice',
    name: 'Male Voice',
    gender: 'male',
    variantIndex: 0,
    badge: 'Male',
    tagline: 'Male voice',
    rate: 0.96,
    pitch: 0.96,
    fallbackPitch: 0.74,
  },
];

const LEGACY_VOICE_MODEL_MAP: Record<string, string> = {
  classic: 'female_voice',
  diya_classic: 'female_voice',
  diya_female: 'female_voice',
  ananya_bright: 'female_voice',
  warm_female: 'female_voice',
  meera_warm: 'female_voice',
  meera_soft: 'female_voice',
  kavya_calm: 'female_voice',
  priya_fast: 'female_voice',
  aarav_classic: 'male_voice',
  aarav_male: 'male_voice',
  arjun_crisp: 'male_voice',
  deep_male: 'male_voice',
  kabir_deep: 'male_voice',
  vikram_bold: 'male_voice',
  market_loud: 'male_voice',
  rush_fast: 'male_voice',
  rohan_fast: 'male_voice',
};

export function getVoiceModelById(profileId?: string): VoiceModelPreset {
  const clean = (profileId || '').trim();
  const mappedId = LEGACY_VOICE_MODEL_MAP[clean] || clean || DEFAULT_VOICE_MODEL_ID;
  return (
    VOICE_MODELS.find((m) => m.id === mappedId) ||
    VOICE_MODELS[0]
  );
}
export interface RawTtsVoiceInput {
  identifier: string;
  name?: string;
  language: string;
  quality?: string;
  isNetworkRequired?: boolean;
  features?: string[];
}

const EXPLICIT_FEMALE_WORDS = new Set(['female', 'woman', 'girl']);
const EXPLICIT_MALE_WORDS = new Set(['male', 'man', 'boy']);

const FEMALE_TOKENS = new Set([
  'ahp',
  'cxx',
  'ena',
  'enc',
  'hia',
  'hic',
  'hid',
  'taf',
  'tef',
  'bnf',
  'mrf',
  'guf',
  'knf',
  'mlf',
  'paf',
  'orf',
  'lekha',
  'vani',
  'isha',
  'sangeeta',
  'neerja',
  'swara',
  'sapna',
  'kavya',
  'pallavi',
  'shruti',
  'dhwani',
  'tanisha',
  'tanishaa',
  'aarti',
  'aditi',
  'raveena',
  'kajal',
  'aarohi',
  'sobhana',
  'vaani',
]);

const MALE_TOKENS = new Set([
  'end',
  'ene',
  'hie',
  'tag',
  'tem',
  'bnm',
  'mrm',
  'gum',
  'knm',
  'mlm',
  'pam',
  'orm',
  'rishi',
  'prabhat',
  'madhur',
  'manohar',
  'niranjan',
  'valluvar',
  'mohan',
  'gagan',
  'bashkar',
  'bhaskar',
  'ojas',
  'midhun',
]);

const FEMALE_SYSTEM_NAMES = [
  'Anjali',
  'Neha',
  'Shreya',
  'Pooja',
  'Ritu',
  'Sanya',
  'Nandini',
  'Kiran',
];

const MALE_SYSTEM_NAMES = [
  'Siddharth',
  'Dev',
  'Karan',
  'Amit',
  'Raj',
  'Vivek',
  'Manish',
  'Harsh',
];

export function inferSystemVoiceGender(
  voice: Pick<RawTtsVoiceInput, 'identifier' | 'name' | 'features'>
): VoiceGender {
  const features = (voice.features || []).map((f) => String(f).toLowerCase());
  const rawCombined = `${voice.identifier || ''} ${voice.name || ''}`.toLowerCase();
  const tokens = rawCombined.split(/[-_#.\s:()]+/).filter(Boolean);

  if (
    features.some((f) => f.includes('female')) ||
    tokens.some((t) => EXPLICIT_FEMALE_WORDS.has(t) || t.startsWith('smtf'))
  ) {
    return 'female';
  }
  if (
    features.some((f) => !f.includes('female') && f.includes('male')) ||
    tokens.some((t) => EXPLICIT_MALE_WORDS.has(t) || t.startsWith('smtm'))
  ) {
    return 'male';
  }
  if (tokens.some((t) => FEMALE_TOKENS.has(t))) {
    return 'female';
  }
  if (tokens.some((t) => MALE_TOKENS.has(t))) {
    return 'male';
  }
  return 'unknown';
}

export function getVoiceActorBaseKey(identifier: string): string {
  const lower = String(identifier || '').trim().toLowerCase();
  if (!lower) return '';
  return lower.replace(/(?:[-_](?:local|network))+$/i, '');
}

export function resolveTtsLocaleTag(language: VoiceLanguageCode | string): string {
  const clean = String(language || '').trim();
  return clean || 'en-IN';
}

export function filterAndFormatDeviceVoices(
  voices: RawTtsVoiceInput[],
  selectedLanguage: VoiceLanguageCode
): DeviceVoiceOption[] {
  const effectiveLang = resolveTtsLocaleTag(selectedLanguage);
  const [baseLang, region = ''] = effectiveLang.toLowerCase().split('-');
  const matching = voices.filter((v) => {
    const featuresLower = (v.features || []).map((f) => String(f).toLowerCase());
    if (
      featuresLower.includes('notinstalled') ||
      featuresLower.includes('not_installed')
    ) {
      return false;
    }
    const vLang = (v.language || '').toLowerCase();
    return (
      vLang === effectiveLang.toLowerCase() ||
      vLang.startsWith(`${baseLang}-`) ||
      vLang === baseLang
    );
  });

  const sorted = [...matching].sort((a, b) => {
    const aOffline =
      a.isNetworkRequired === false ||
      (a.isNetworkRequired !== true && !a.identifier.toLowerCase().includes('network'))
        ? 1
        : 0;
    const bOffline =
      b.isNetworkRequired === false ||
      (b.isNetworkRequired !== true && !b.identifier.toLowerCase().includes('network'))
        ? 1
        : 0;
    if (aOffline !== bOffline) return bOffline - aOffline;

    const aExact = a.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
    const bExact = b.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    const aHd = a.quality === 'Enhanced' ? 1 : 0;
    const bHd = b.quality === 'Enhanced' ? 1 : 0;
    if (aHd !== bHd) return bHd - aHd;
    return a.identifier.localeCompare(b.identifier);
  });

  // Deduplicate -local / -network twins for the same speaker actor (offline preferred via sort order)
  const deduped: RawTtsVoiceInput[] = [];
  const seenActors = new Set<string>();
  for (const v of sorted) {
    const actorKey = getVoiceActorBaseKey(v.identifier) || v.identifier.toLowerCase();
    if (!seenActors.has(actorKey)) {
      seenActors.add(actorKey);
      deduped.push(v);
    }
  }

  let femaleIdx = 0;
  let maleIdx = 0;
  let unknownIdx = 0;

  return deduped.slice(0, 10).map((v) => {
    const idLower = v.identifier.toLowerCase();
    const isOffline =
      v.isNetworkRequired === false ||
      (v.isNetworkRequired !== true && !idLower.includes('network'));
    const gender = inferSystemVoiceGender(v);

    const rawName = (v.name || '').trim();
    const looksCryptic =
      !rawName ||
      rawName.includes('-x-') ||
      rawName.includes('#') ||
      rawName === v.identifier ||
      rawName.length > 22;

    let displayName = rawName;
    if (looksCryptic) {
      if (gender === 'female') {
        displayName = `${FEMALE_SYSTEM_NAMES[femaleIdx % FEMALE_SYSTEM_NAMES.length]} (Female)`;
        femaleIdx += 1;
      } else if (gender === 'male') {
        displayName = `${MALE_SYSTEM_NAMES[maleIdx % MALE_SYSTEM_NAMES.length]} (Male)`;
        maleIdx += 1;
      } else {
        unknownIdx += 1;
        displayName = `System Voice ${unknownIdx}`;
      }
    } else if (gender === 'female' && !/\bfemale\b/i.test(rawName)) {
      displayName = `${rawName} (Female)`;
    } else if (gender === 'male' && !/\bmale\b/i.test(rawName)) {
      displayName = `${rawName} (Male)`;
    }

    const genderLabel =
      gender === 'female'
        ? 'Female'
        : gender === 'male'
          ? 'Male'
          : 'System';

    return {
      identifier: v.identifier,
      displayName,
      subtitle: genderLabel,
      language: v.language,
      gender,
      isOffline,
    };
  });
}

export const VOICE_LANGUAGES: VoiceLanguageOption[] = [
  {
    code: 'en-IN',
    label: 'English (India)',
    nativeLabel: 'English',
    samplePreview: 'Received 500 rupees',
  },
  {
    code: 'hi-IN',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    samplePreview: '500 रुपये प्राप्त हुए',
  },
  {
    code: 'mr-IN',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    samplePreview: '500 रुपये प्राप्त झाले',
  },
  {
    code: 'ta-IN',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    samplePreview: '500 ரூபாய் பெறப்பட்டது',
  },
  {
    code: 'te-IN',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    samplePreview: '500 రూపాయలు వచ్చాయి',
  },
  {
    code: 'kn-IN',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    samplePreview: '500 ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
  },
  {
    code: 'bn-IN',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    samplePreview: '500 টাকা পাওয়া গেছে',
  },
  {
    code: 'gu-IN',
    label: 'Gujarati',
    nativeLabel: 'ગુજરાતી',
    samplePreview: '500 રૂપિયા મળ્યા છે',
  },
  {
    code: 'ml-IN',
    label: 'Malayalam',
    nativeLabel: 'മലയാളം',
    samplePreview: '500 രൂപ ലഭിച്ചു',
  },
  {
    code: 'pa-IN',
    label: 'Punjabi',
    nativeLabel: 'ਪੰਜਾਬੀ',
    samplePreview: '500 ਰੁਪਏ ਪ੍ਰਾਪਤ ਹੋਏ',
  },
  {
    code: 'or-IN',
    label: 'Odia',
    nativeLabel: 'ଓଡ଼ିଆ',
    samplePreview: '500 ଟଙ୍କା ମିଳିଛି',
  },
];

const PLACEHOLDER_PAYERS = new Set([
  'customer',
  'upi customer',
  'upi user',
  'unknown',
  'someone',
  'payer',
  'sender',
  'n/a',
  'na',
]);

function formatSpokenPayerName(raw?: string): string | null {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  if (PLACEHOLDER_PAYERS.has(clean.toLowerCase())) return null;
  if (/^[A-Z0-9\s.'-]+$/.test(clean) && /[A-Z]{2,}/.test(clean)) {
    return clean
      .toLowerCase()
      .split(' ')
      .filter(Boolean)
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  }
  return clean;
}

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
  const spokenPayer = announcePayerName ? formatSpokenPayerName(payerName) : null;

  switch (language) {
    case 'hi-IN':
      return `${announceAppName ? `${appPrefix} पर ` : ''}${amountText} रुपये प्राप्त हुए${
        spokenPayer ? `, ${spokenPayer} से` : ''
      }`;
    case 'mr-IN':
      return `${announceAppName ? `${appPrefix} वर ` : ''}${amountText} रुपये प्राप्त झाले${
        spokenPayer ? `, ${spokenPayer} कडून` : ''
      }`;
    case 'ta-IN':
      return `${announceAppName ? `${appPrefix} மூலம் ` : ''}${amountText} ரூபாய் பெறப்பட்டது${
        spokenPayer ? `, அனுப்பியவர் ${spokenPayer}` : ''
      }`;
    case 'te-IN':
      return `${announceAppName ? `${appPrefix} ద్వారా ` : ''}${amountText} రూపాయలు వచ్చాయి${
        spokenPayer ? `, పంపినవారు ${spokenPayer}` : ''
      }`;
    case 'kn-IN':
      return `${announceAppName ? `${appPrefix} ಮೂಲಕ ` : ''}${amountText} ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ${
        spokenPayer ? `, ಕಳುಹಿಸಿದವರು ${spokenPayer}` : ''
      }`;
    case 'bn-IN':
      return `${announceAppName ? `${appPrefix}-তে ` : ''}${amountText} টাকা পাওয়া গেছে${
        spokenPayer ? `, ${spokenPayer} থেকে` : ''
      }`;
    case 'gu-IN':
      return `${announceAppName ? `${appPrefix} પર ` : ''}${amountText} રૂપિયા મળ્યા છે${
        spokenPayer ? `, ${spokenPayer} તરફથી` : ''
      }`;
    case 'ml-IN':
      return `${announceAppName ? `${appPrefix} വഴി ` : ''}${amountText} രൂപ ലഭിച്ചു${
        spokenPayer ? `, അയച്ചത് ${spokenPayer}` : ''
      }`;
    case 'pa-IN':
      return `${announceAppName ? `${appPrefix} ਰਾਹੀਂ ` : ''}${amountText} ਰੁਪਏ ਪ੍ਰਾਪਤ ਹੋਏ${
        spokenPayer ? `, ${spokenPayer} ਵੱਲੋਂ` : ''
      }`;
    case 'or-IN':
      return `${announceAppName ? `${appPrefix} ଦ୍ୱାରା ` : ''}${amountText} ଟଙ୍କା ମିଳିଛି${
        spokenPayer ? `, ${spokenPayer} ଙ୍କ ଠାରୁ` : ''
      }`;
    case 'en-IN':
    default: {
      const unitPart = hasPaise ? amountText : `${amountText} rupees`;
      const appPart = announceAppName ? ` on ${appPrefix}` : '';
      const payerSuffix = spokenPayer ? ` from ${spokenPayer}` : '';
      return `Received ${unitPart}${appPart}${payerSuffix}`;
    }
  }
}
