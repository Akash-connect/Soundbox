import React, { useEffect, useState } from 'react';
import { Image, NativeModules, Platform } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { getInstalledPaymentApps } from '@/src/services/androidNotificationListener';

export const UPI_APP_PACKAGES: Record<string, string> = {
  gpay: 'com.google.android.apps.nbu.paisa.user',
  phonepe: 'com.phonepe.app',
  paytm: 'net.one97.paytm',
  bhim: 'in.org.npci.upiapp',
};

const AUTOPAY_PACKAGE_CANDIDATES: Record<string, string[]> = {
  gpay: [
    'com.google.android.apps.nbu.paisa.user',
    'com.google.android.apps.nbu.paisa.merchant',
  ],
  phonepe: ['com.phonepe.app', 'com.phonepe.app.business'],
  paytm: ['net.one97.paytm', 'com.paytm.business'],
  bhim: ['in.org.npci.upiapp'],
};

const TRANSACTION_APP_PACKAGE_CANDIDATES: Record<string, string[]> = {
  phonepe: ['com.phonepe.app.business', 'com.phonepe.app'],
  'phonepe business': ['com.phonepe.app.business', 'com.phonepe.app'],
  'google pay': [
    'com.google.android.apps.nbu.paisa.user',
    'com.google.android.apps.nbu.paisa.merchant',
  ],
  gpay: [
    'com.google.android.apps.nbu.paisa.user',
    'com.google.android.apps.nbu.paisa.merchant',
  ],
  'google pay for business': [
    'com.google.android.apps.nbu.paisa.merchant',
    'com.google.android.apps.nbu.paisa.user',
  ],
  paytm: ['com.paytm.business', 'net.one97.paytm'],
  'paytm for business': ['com.paytm.business', 'net.one97.paytm'],
  bhim: ['in.org.npci.upiapp'],
  'bhim upi': ['in.org.npci.upiapp'],
  bharatpe: ['com.bharatpe.merchant', 'com.bharatpe.app', 'com.postpe.app'],
  'bharatpe merchant': ['com.bharatpe.merchant', 'com.bharatpe.app'],
  'amazon pay': [
    'in.amazon.mShop.android.shopping',
    'com.amazon.mShop.android.shopping',
  ],
  cred: ['com.dreamplug.androidapp'],
  'cred upi': ['com.dreamplug.androidapp'],
  'whatsapp pay': ['com.whatsapp'],
  navi: ['com.naviapp'],
  'navi upi': ['com.naviapp'],
  'super.money': ['money.super.payments'],
  'flipkart upi': ['com.flipkart.android'],
  moneyview: ['com.whizdm.moneyview.loans'],
  fampay: ['com.fampay.in'],
  mobikwik: ['com.mobikwik_new'],
  'airtel pay': ['com.myairtelapp'],
  'airtel thanks': ['com.myairtelapp'],
  jiopay: ['com.jio.myjio'],
  freecharge: ['com.freecharge.android'],
  'icici upi': ['com.csam.icici.bank.imobile'],
  'icici bank': ['com.csam.icici.bank.imobile'],
  'hdfc upi': ['com.snapwork.hdfc', 'com.hdfcbank.payzapp'],
  'hdfc bank': ['com.snapwork.hdfc', 'com.hdfcbank.payzapp'],
  'sbi upi': ['com.sbi.lotusintouch', 'com.sbi.upi'],
  sbi: ['com.sbi.lotusintouch', 'com.sbi.upi'],
  'axis upi': ['com.axis.mobile'],
  'axis bank': ['com.axis.mobile'],
  'kotak upi': [
    'com.kotak.bank.mobile',
    'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
    'com.msf.kbank.mobile',
  ],
  'kotak bank': [
    'com.kotak.bank.mobile',
    'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
    'com.msf.kbank.mobile',
  ],
  kotak811: [
    'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
    'com.kotak.bank.mobile',
  ],
  'bank sms': [
    'com.google.android.apps.messaging',
    'com.samsung.android.messaging',
    'com.android.mms',
    'com.android.messaging',
    'com.oplus.mms',
    'com.coloros.mms',
    'com.oneplus.mms',
    'com.miui.mms',
    'com.vivo.mms',
  ],
};

const ALL_PROBE_PACKAGES = Array.from(
  new Set([
    ...Object.values(UPI_APP_PACKAGES),
    ...Object.values(TRANSACTION_APP_PACKAGE_CANDIDATES).flat(),
  ])
);

let cachedSystemAppIcons: Record<string, string> | null = null;
let cachedSystemAppLabels: Record<string, string> = {};
let pendingSystemAppIconsPromise: Promise<Record<string, string>> | null = null;

async function fetchInstalledIcons(): Promise<Record<string, string>> {
  if (Platform.OS !== 'android') {
    cachedSystemAppIcons = {};
    return {};
  }

  const byPackage: Record<string, string> = {};
  const byLabel: Record<string, string> = {};

  // 1. Use getInstalledPaymentApps first (present in both EAS prebuild plugin & local native module)
  try {
    const installed = await getInstalledPaymentApps();
    for (const app of installed) {
      if (app.packageName && app.iconDataUri) {
        byPackage[app.packageName] = app.iconDataUri;
      }
      if (app.label && app.iconDataUri) {
        const labelKey = app.label.trim().toLowerCase();
        if (labelKey && !byLabel[labelKey]) {
          byLabel[labelKey] = app.iconDataUri;
        }
      }
    }
  } catch {
    // Continue to package probe fallback
  }

  // 2. Probe any remaining bank/payment packages not already fetched
  const missingPackages = ALL_PROBE_PACKAGES.filter((pkg) => !byPackage[pkg]);
  const mod = NativeModules.UpiNotificationModule;
  if (missingPackages.length > 0 && mod?.getInstalledAppIcons) {
    try {
      const extraIcons = await mod.getInstalledAppIcons(missingPackages);
      if (extraIcons && typeof extraIcons === 'object') {
        for (const [pkg, uri] of Object.entries(extraIcons)) {
          if (typeof uri === 'string' && uri.length > 0) {
            byPackage[pkg] = uri;
          }
        }
      }
    } catch {
      // Ignore native probe errors; SVG/badge fallback handles remaining apps
    }
  }

  cachedSystemAppLabels = byLabel;
  if (Object.keys(byPackage).length > 0 || Object.keys(byLabel).length > 0) {
    cachedSystemAppIcons = byPackage;
  } else {
    pendingSystemAppIconsPromise = null;
  }
  return byPackage;
}

function loadInstalledAppIconsOnce(): Promise<Record<string, string>> {
  if (cachedSystemAppIcons) {
    return Promise.resolve(cachedSystemAppIcons);
  }
  if (pendingSystemAppIconsPromise) {
    return pendingSystemAppIconsPromise;
  }
  const promise = fetchInstalledIcons();
  pendingSystemAppIconsPromise = promise;
  return promise;
}

export function useInstalledUpiAppIcons(): Record<string, string> {
  const [icons, setIcons] = useState<Record<string, string>>(
    () => cachedSystemAppIcons || {}
  );

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    if (cachedSystemAppIcons) {
      setIcons(cachedSystemAppIcons);
      return;
    }
    let cancelled = false;
    loadInstalledAppIconsOnce().then((loaded) => {
      if (!cancelled) {
        setIcons(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return icons;
}

export function getUpiAppPackage(id: string): string | undefined {
  return UPI_APP_PACKAGES[id];
}

/** Resolve an installed Android app icon URI for AutoPay selector tiles (personal or business variant). */
export function resolveInstalledAutoPayIconUri(
  systemAppIcons: Record<string, string>,
  id: string
): string | undefined {
  const candidates = AUTOPAY_PACKAGE_CANDIDATES[id];
  if (candidates) {
    for (const pkg of candidates) {
      if (systemAppIcons[pkg]) return systemAppIcons[pkg];
    }
  }
  const directPkg = UPI_APP_PACKAGES[id];
  return directPkg ? systemAppIcons[directPkg] : undefined;
}

/** Resolve an installed Android app icon URI for a transaction's payment app name. */
export function resolveTransactionAppIconUri(
  systemAppIcons: Record<string, string>,
  appName: string
): string | undefined {
  const key = (appName || '').trim().toLowerCase();
  if (!key) return undefined;

  const candidates = TRANSACTION_APP_PACKAGE_CANDIDATES[key];
  if (candidates) {
    for (const pkg of candidates) {
      if (systemAppIcons[pkg]) return systemAppIcons[pkg];
    }
  }

  if (cachedSystemAppLabels[key]) {
    return cachedSystemAppLabels[key];
  }

  if (key.length >= 4) {
    for (const [label, uri] of Object.entries(cachedSystemAppLabels)) {
      if (label.includes(key) || key.includes(label)) {
        return uri;
      }
    }
  }

  return undefined;
}

/** Map a transaction app display name to a UpiAppIcon id, or null for bank/generic fallback badges. */
export function resolvePaymentAppIconId(appName: string): string | null {
  const normalized = (appName || '').trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes('phonepe')) return 'phonepe';
  if (normalized.includes('google pay') || normalized === 'gpay') return 'gpay';
  if (normalized.includes('paytm')) return 'paytm';
  if (normalized.includes('bhim')) return 'bhim';
  if (normalized === 'upi') return 'upi';
  return null;
}

export const UpiAppIcon: React.FC<{
  id: string;
  size?: number;
  systemIconUri?: string;
}> = ({ id, size = 24, systemIconUri }) => {
  if (systemIconUri) {
    return (
      <Image
        source={{ uri: systemIconUri }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        resizeMode="cover"
      />
    );
  }

  switch (id) {
    case 'gpay':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle
            cx="12"
            cy="12"
            r="11"
            fill="#FFFFFF"
            stroke="#E5E7EB"
            strokeWidth="1"
          />
          <Path
            d="M17.64 12.2c0-.4-.04-.8-.1-1.18H12v2.24h3.16a2.7 2.7 0 0 1-1.17 1.77v1.47h1.9c1.11-1.02 1.75-2.53 1.75-4.3z"
            fill="#4285F4"
          />
          <Path
            d="M12 18c1.59 0 2.92-.53 3.89-1.43l-1.9-1.47c-.53.35-1.2.56-1.99.56-1.53 0-2.83-1.03-3.29-2.42H6.75v1.52A5.99 5.99 0 0 0 12 18z"
            fill="#34A853"
          />
          <Path
            d="M8.71 13.24a3.6 3.6 0 0 1 0-2.48V9.24H6.75a6 6 0 0 0 0 5.52l1.96-1.52z"
            fill="#FBBC05"
          />
          <Path
            d="M12 8.34c.86 0 1.64.3 2.25.88l1.69-1.69C14.91 6.57 13.59 6 12 6a5.99 5.99 0 0 0-5.25 3.24l1.96 1.52c.46-1.39 1.76-2.42 3.29-2.42z"
            fill="#EA4335"
          />
        </Svg>
      );

    case 'phonepe':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle
            cx="12"
            cy="12"
            r="11"
            fill="#5F259F"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="0.75"
          />
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="12"
            fontWeight="bold"
          >
            पे
          </SvgText>
        </Svg>
      );

    case 'paytm':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle
            cx="12"
            cy="12"
            r="11"
            fill="#FFFFFF"
            stroke="#E5E7EB"
            strokeWidth="1"
          />
          <SvgText
            x="7.6"
            y="14.5"
            textAnchor="middle"
            fill="#002970"
            fontSize="7.5"
            fontWeight="bold"
          >
            Pay
          </SvgText>
          <SvgText
            x="16.4"
            y="14.5"
            textAnchor="middle"
            fill="#00BAF2"
            fontSize="7.5"
            fontWeight="bold"
          >
            tm
          </SvgText>
        </Svg>
      );

    case 'bhim':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle
            cx="12"
            cy="12"
            r="11"
            fill="#FFFFFF"
            stroke="#E5E7EB"
            strokeWidth="1"
          />
          <G>
            <Path d="M8.5 6.5l5.5 5.5-5.5 5.5V6.5z" fill="#F97316" />
            <Path
              d="M11.5 6.5l5.5 5.5-5.5 5.5v-3l2.5-2.5-2.5-2.5v-3z"
              fill="#16A34A"
            />
          </G>
        </Svg>
      );

    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle
            cx="12"
            cy="12"
            r="11"
            fill="#0E9F6E"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="0.75"
          />
          <SvgText
            x="12"
            y="16"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="12"
            fontWeight="bold"
          >
            ₹
          </SvgText>
        </Svg>
      );
  }
};
