import React, { useEffect, useState } from 'react';
import { Image, NativeModules, Platform } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

export const UPI_APP_PACKAGES: Record<string, string> = {
  gpay: 'com.google.android.apps.nbu.paisa.user',
  phonepe: 'com.phonepe.app',
  paytm: 'net.one97.paytm',
  bhim: 'in.org.npci.upiapp',
};

let cachedSystemAppIcons: Record<string, string> | null = null;
let pendingSystemAppIconsPromise: Promise<Record<string, string>> | null = null;

function loadInstalledAppIconsOnce(): Promise<Record<string, string>> {
  if (cachedSystemAppIcons) {
    return Promise.resolve(cachedSystemAppIcons);
  }
  if (pendingSystemAppIconsPromise) {
    return pendingSystemAppIconsPromise;
  }
  if (Platform.OS !== 'android') {
    cachedSystemAppIcons = {};
    return Promise.resolve({});
  }
  const mod = NativeModules.UpiNotificationModule;
  if (!mod?.getInstalledAppIcons) {
    return Promise.resolve({});
  }
  const promise: Promise<Record<string, string>> = mod
    .getInstalledAppIcons(Object.values(UPI_APP_PACKAGES))
    .then((icons: Record<string, string>) => {
      const normalized = icons && typeof icons === 'object' ? icons : {};
      cachedSystemAppIcons = normalized;
      return normalized;
    })
    .catch(() => ({}));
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
