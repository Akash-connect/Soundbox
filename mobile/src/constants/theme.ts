export interface ThemePalette {
  isDark: boolean;
  primary: string;
  primaryDark: string;
  primaryAccent: string;
  primaryLight: string;
  primaryMuted: string;
  background: string;
  surface: string;
  surfaceAlt: string;
  hairline: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  success: string;
  successLight: string;
  warning: string;
  warningLight: string;
  danger: string;
  dangerLight: string;
}

export const LightColors: ThemePalette = {
  isDark: false,
  primary: '#5F259F',
  primaryDark: '#3E1470',
  primaryAccent: '#5F259F',
  primaryLight: '#F4EEFC',
  primaryMuted: '#EBE0FA',
  background: '#F7F8FA',
  surface: '#FFFFFF',
  surfaceAlt: '#F3F4F8',
  hairline: '#ECEEF3',
  border: '#E5E7EF',
  text: '#111827',
  textSecondary: '#5B6270',
  textMuted: '#8D95A5',
  success: '#0E9F6E',
  successLight: '#ECFDF5',
  warning: '#D97706',
  warningLight: '#FEF3C7',
  danger: '#DC2626',
  dangerLight: '#FEF2F2',
};

export const DarkColors: ThemePalette = {
  isDark: true,
  primary: '#5F259F',
  primaryDark: '#3E1470',
  primaryAccent: '#A78BFA',
  primaryLight: '#221536',
  primaryMuted: '#332052',
  background: '#0B0F14',
  surface: '#141A22',
  surfaceAlt: '#1D2530',
  hairline: '#232C38',
  border: '#2B3544',
  text: '#F3F6F8',
  textSecondary: '#B3BDC9',
  textMuted: '#788494',
  success: '#10B981',
  successLight: '#0F2E24',
  warning: '#F59E0B',
  warningLight: '#2E220D',
  danger: '#F87171',
  dangerLight: '#33171A',
};

export const BrandColors = LightColors;

export function getThemePalette(isDark: boolean): ThemePalette {
  return isDark ? DarkColors : LightColors;
}

export const FontFamily = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semiBold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extraBold: 'PlusJakartaSans_800ExtraBold',
};

export const tabularNumsStyle = {
  fontVariant: ['tabular-nums' as const],
};

export const cardShadowStyle = {
  shadowColor: '#0F172A',
  shadowOpacity: 0.04,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 3 },
  elevation: 2,
};

export const AppBrandMeta: Record<
  string,
  { color: string; bg: string; short: string }
> = {
  PhonePe: { color: '#5F259F', bg: '#F4EEFC', short: 'Pe' },
  'PhonePe Business': { color: '#5F259F', bg: '#F4EEFC', short: 'PB' },
  'Google Pay': { color: '#1A73E8', bg: '#EBF3FE', short: 'GPay' },
  Paytm: { color: '#00A9E0', bg: '#E6F8FE', short: 'Ptm' },
  BHIM: { color: '#EA580C', bg: '#FFF1E6', short: 'BHIM' },
  'Amazon Pay': { color: '#B45309', bg: '#FEF3C7', short: 'Amz' },
  CRED: { color: '#111827', bg: '#E5E7EB', short: 'CRED' },
  'WhatsApp Pay': { color: '#15803D', bg: '#DCFCE7', short: 'WA' },
  Navi: { color: '#4338CA', bg: '#EEF2FF', short: 'Navi' },
  'super.money': { color: '#0F766E', bg: '#CCFBF1', short: 'Supr' },
  'Bank SMS': { color: '#374151', bg: '#E5E7EB', short: 'SMS' },
  'Kotak UPI': { color: '#ED1C24', bg: '#FEE2E2', short: 'Kotak' },
  'Kotak Bank': { color: '#ED1C24', bg: '#FEE2E2', short: 'Kotak' },
  'HDFC UPI': { color: '#004C8F', bg: '#E0F2FE', short: 'HDFC' },
  'HDFC Bank': { color: '#004C8F', bg: '#E0F2FE', short: 'HDFC' },
  'ICICI UPI': { color: '#F37E20', bg: '#FFEDD5', short: 'ICICI' },
  'ICICI Bank': { color: '#F37E20', bg: '#FFEDD5', short: 'ICICI' },
  'SBI UPI': { color: '#1D4ED8', bg: '#DBEAFE', short: 'SBI' },
  SBI: { color: '#1D4ED8', bg: '#DBEAFE', short: 'SBI' },
  'Axis UPI': { color: '#97144D', bg: '#FCE7F3', short: 'Axis' },
  'Axis Bank': { color: '#97144D', bg: '#FCE7F3', short: 'Axis' },
  UPI: { color: '#0F766E', bg: '#CCFBF1', short: 'UPI' },
};

export function getAppBrand(appName: string) {
  return (
    AppBrandMeta[appName] || {
      color: '#5F259F',
      bg: '#F4EEFC',
      short: (appName || 'UPI').slice(0, 4).toUpperCase(),
    }
  );
}

export function formatINR(amount: number): string {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}
