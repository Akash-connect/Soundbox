import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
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
  const [permission, requestPermission] = useCameraPermissions();
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (active) {
      setLocked(false);
    }
  }, [active]);

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (locked || !active) return;
    const parsed = parseUpiQrUri(data);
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

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Scan Existing Shop QR</Text>
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close QR scanner"
          accessibilityRole="button"
          style={styles.closeBtn}
        >
          <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      {Platform.OS === 'web' ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons name="camera-off" size={44} color="#94A3B8" />
          <Text style={styles.permTitle}>Camera Scanner on Mobile Only</Text>
          <Text style={styles.permSub}>
            Paste your upi://pay link or UPI ID directly, or scan on Android/iOS.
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
            Point your camera at any PhonePe, GPay, Paytm, BharatPe, or Bank UPI QR sticker to import it automatically.
          </Text>
          <Pressable
            onPress={() => void requestPermission()}
            style={[styles.permBtn, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.permBtnText}>Allow Camera</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.cameraWrap}>
          {active ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
          ) : null}
          <View style={styles.reticleOverlay}>
            <View style={styles.reticleFrame} />
            <Text style={styles.scanHint}>
              Align any PhonePe, GPay, Paytm, BharatPe, or Bank UPI QR inside the frame
            </Text>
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
      <QrScannerView active={visible} onClose={onClose} onScannedUpi={onScannedUpi} />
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
});
