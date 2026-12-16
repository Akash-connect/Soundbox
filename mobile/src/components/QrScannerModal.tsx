import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CameraView,
  scanFromURLAsync,
  useCameraPermissions,
} from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { parseUpiQrUri } from '../utils/upiParser';
import { useSoundbox } from '../context/SoundboxContext';
import { FontFamily } from '../constants/theme';

export interface ScannedUpiResult {
  vpa: string;
  businessName?: string;
  merchantCode?: string;
  rawQrUri?: string;
}

export async function pickAndDecodeQrFromGallery(): Promise<{
  cancelled?: boolean;
  upi?: ScannedUpiResult;
  error?: string;
}> {
  if (Platform.OS === 'web') {
    return { error: 'Gallery QR scanning is available on Android/iOS.' };
  }
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    allowsEditing: false,
  });
  if (picked.canceled || !picked.assets?.length) {
    return { cancelled: true };
  }

  const assetUri = picked.assets[0]?.uri;
  if (!assetUri) {
    return { error: 'Could not open selected image.' };
  }

  const results = await scanFromURLAsync(assetUri, ['qr']).catch(() => []);
  if (!results || results.length === 0) {
    return { error: 'No QR code detected in this image. Try a clearer crop.' };
  }

  for (const item of results) {
    const raw = String(item?.data || '').trim();
    if (!raw) continue;
    const parsed = parseUpiQrUri(raw);
    if (parsed) return { upi: parsed };
  }

  return {
    error: 'Image does not contain a valid UPI QR code.',
  };
}

interface QrScannerViewProps {
  active?: boolean;
  onClose: () => void;
  onScannedUpi: (result: ScannedUpiResult) => void;
}

export function QrScannerView({
  active = true,
  onClose,
  onScannedUpi,
}: QrScannerViewProps) {
  const { theme, showToast } = useSoundbox();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [locked, setLocked] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [pickingGallery, setPickingGallery] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [manualVpa, setManualVpa] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  useEffect(() => {
    if (active) {
      setLocked(false);
      setManualMode(false);
      setManualVpa('');
      setManualError(null);
    } else {
      setTorchOn(false);
    }
  }, [active]);

  const handleManualSubmit = () => {
    const cleaned = manualVpa.trim().toLowerCase();
    const parsed = parseUpiQrUri(cleaned);
    if (!parsed) {
      setManualError('Enter a valid UPI ID (e.g. shop@okaxis or 9876543210@paytm)');
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onScannedUpi(parsed);
    onClose();
  };

  const handleDecodedPayload = (rawData: string) => {
    const parsed = parseUpiQrUri(rawData);
    if (!parsed) {
      setLocked(true);
      showToast('Not a valid UPI QR code. Try again.', 'error');
      setTimeout(() => setLocked(false), 1200);
      return;
    }
    setLocked(true);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {}
    );
    onScannedUpi(parsed);
    setTimeout(() => setLocked(false), 400);
    onClose();
  };

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (locked || !active) return;
    handleDecodedPayload(data);
  };

  const handlePickFromGallery = async () => {
    if (pickingGallery) return;
    setPickingGallery(true);
    try {
      const res = await pickAndDecodeQrFromGallery();
      if (res.cancelled) return;
      if (res.error) {
        showToast(res.error, 'error');
        return;
      }
      if (res.upi) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        onScannedUpi(res.upi);
        onClose();
      }
    } finally {
      setPickingGallery(false);
    }
  };

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top + 12, 20) },
        ]}
      >
        <Text style={styles.title}>Scan Existing Shop QR</Text>
        <View style={styles.headerActions}>
          {permission?.granted && Platform.OS !== 'web' ? (
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setTorchOn((t) => !t);
              }}
              accessibilityLabel={torchOn ? 'Turn off flashlight' : 'Turn on flashlight'}
              accessibilityRole="button"
              style={[
                styles.closeBtn,
                torchOn && { backgroundColor: '#F59E0B' },
              ]}
            >
              <MaterialCommunityIcons
                name={torchOn ? 'flashlight' : 'flashlight-off'}
                size={20}
                color="#FFFFFF"
              />
            </Pressable>
          ) : null}
          <Pressable
            onPress={onClose}
            accessibilityLabel="Close QR scanner"
            accessibilityRole="button"
            style={styles.closeBtn}
          >
            <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {manualMode ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons name="at" size={44} color={theme.primaryAccent} />
          <Text style={styles.permTitle}>Enter Shop UPI ID</Text>
          <Text style={styles.permSub}>
            Type or paste your UPI ID (VPA) to generate your counter QR without scanning.
          </Text>
          <TextInput
            value={manualVpa}
            onChangeText={(t) => {
              setManualVpa(t);
              if (manualError) setManualError(null);
            }}
            placeholder="e.g. myshop@okaxis"
            placeholderTextColor="#9CA3AF"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoFocus
            style={{
              width: '100%',
              height: 48,
              borderRadius: 12,
              backgroundColor: 'rgba(255,255,255,0.1)',
              borderWidth: 1,
              borderColor: manualError ? '#EF4444' : 'rgba(255,255,255,0.2)',
              color: '#FFFFFF',
              paddingHorizontal: 14,
              fontSize: 15,
              fontFamily: FontFamily.semiBold,
              marginTop: 6,
            }}
          />
          {manualError ? (
            <Text style={{ color: '#FCA5A5', fontSize: 12.5, textAlign: 'center' }}>
              {manualError}
            </Text>
          ) : null}
          <Pressable
            onPress={handleManualSubmit}
            style={[styles.permBtn, { backgroundColor: theme.primary, width: '100%', alignItems: 'center' }]}
          >
            <Text style={styles.permBtnText}>Save UPI ID</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setManualMode(false);
              setManualError(null);
            }}
            style={[styles.gallerySecondaryBtn, { marginTop: 4 }]}
          >
            <MaterialCommunityIcons name="qrcode-scan" size={18} color="#FFFFFF" />
            <Text style={styles.galleryBtnText}>Back to QR Scanner</Text>
          </Pressable>
        </View>
      ) : Platform.OS === 'web' ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons name="camera-off" size={44} color="#94A3B8" />
          <Text style={styles.permTitle}>Camera Scanner on Mobile Only</Text>
          <Text style={styles.permSub}>
            Enter your UPI ID directly, or scan on Android/iOS.
          </Text>
        </View>
      ) : !permission ? (
        <View style={styles.permissionBox} />
      ) : !permission.granted ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons
            name="qrcode-scan"
            size={48}
            color={theme.primaryAccent}
          />
          <Text style={styles.permTitle}>Camera Permission Needed</Text>
          <Text style={styles.permSub}>
            Point your camera at any PhonePe, GPay, Paytm, BharatPe, or Bank UPI QR sticker, or upload from Gallery.
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            style={[styles.permBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.permBtnText}>Allow Camera</Text>
          </Pressable>
          <Pressable
            disabled={pickingGallery}
            onPress={() => void handlePickFromGallery()}
            style={[styles.gallerySecondaryBtn, { marginTop: 12 }]}
          >
            <MaterialCommunityIcons name="image-outline" size={18} color="#FFFFFF" />
            <Text style={styles.galleryBtnText}>
              {pickingGallery ? 'Reading QR Image...' : 'Upload QR from Gallery'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.cameraWrap}>
          {active ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              enableTorch={torchOn}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
          ) : null}
          <View
            style={[
              styles.reticleOverlay,
              { paddingBottom: Math.max(insets.bottom + 20, 28) },
            ]}
          >
            <View style={{ flex: 1 }} />
            <View style={styles.reticleFrame} />
            <Text style={styles.scanHint}>
              Align any PhonePe, GPay, Paytm, BharatPe, or Bank UPI QR inside the frame
            </Text>
            <View style={{ flex: 1 }} />
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Pressable
                disabled={pickingGallery}
                onPress={() => void handlePickFromGallery()}
                style={styles.galleryFloatingBtn}
              >
                {pickingGallery ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <MaterialCommunityIcons name="image-outline" size={18} color="#FFFFFF" />
                )}
                <Text style={styles.galleryBtnText}>
                  {pickingGallery ? 'Scanning...' : 'Gallery'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setManualError(null);
                  setManualMode(true);
                }}
                style={styles.galleryFloatingBtn}
              >
                <MaterialCommunityIcons name="at" size={18} color="#FFFFFF" />
                <Text style={styles.galleryBtnText}>Enter UPI ID</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

interface QrScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScannedUpi: (result: ScannedUpiResult) => void;
}

export function QrScannerModal({
  visible,
  onClose,
  onScannedUpi,
}: QrScannerModalProps) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <QrScannerView
        active={visible}
        onClose={onClose}
        onScannedUpi={onScannedUpi}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0F14',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 16,
    paddingHorizontal: 20,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: FontFamily.bold,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: FontFamily.bold,
    marginTop: 14,
    textAlign: 'center',
  },
  permSub: {
    color: '#94A3B8',
    fontSize: 13,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  permBtn: {
    marginTop: 20,
    paddingHorizontal: 24,
    paddingVertical: 13,
    borderRadius: 14,
  },
  permBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  cameraWrap: {
    flex: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  reticleOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    padding: 24,
  },
  reticleFrame: {
    width: 240,
    height: 240,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#A78BFA',
    backgroundColor: 'transparent',
  },
  scanHint: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    textAlign: 'center',
    marginTop: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  galleryFloatingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
  },
  gallerySecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 14,
  },
  galleryBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FontFamily.bold,
  },
});
