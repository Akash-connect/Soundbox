import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { FontFamily, cardShadowStyle } from '@/src/constants/theme';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import {
  QR_PROVIDER_APP_GROUPS,
  inferQrProviderFromVpa,
  parseUpiQrUri,
} from '@/src/utils/upiParser';
import { QrPinRequiredError } from '@/src/services/soundboxApi';
import { QrScannerModal } from './QrScannerModal';
import { VoiceLanguageCode } from '@/src/types/soundbox';

export function OnboardingOverlay() {
  const {
    hydrated,
    theme,
    merchant,
    settings,
    androidListenerStatus,
    updateSettings,
    saveMerchantProfile,
    testSampleAnnouncement,
    openAndroidNotificationSettings,
    openAppInfoSettings,
    showToast,
  } = useSoundbox();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [shopName, setShopName] = useState(merchant.businessName);
  const [vpa, setVpa] = useState(merchant.vpa);
  const [merchantCode, setMerchantCode] = useState(merchant.merchantCode || '');
  const [rawQrUri, setRawQrUri] = useState<string | undefined>(merchant.rawQrUri);
  const [accountLast4, setAccountLast4] = useState(merchant.linkedAccountLast4 || '');
  const [allowedPackages, setAllowedPackages] = useState<string[] | undefined>(
    merchant.qrAllowedPackages
  );
  const [ownerPin, setOwnerPin] = useState('');
  const [pinRequiredMsg, setPinRequiredMsg] = useState<string | null>(null);
  const [importLink, setImportLink] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const inferredProvider = inferQrProviderFromVpa(vpa);

  if (!hydrated || settings.hasCompletedOnboarding) {
    return null;
  }

  const handleImport = () => {
    const parsed = parseUpiQrUri(importLink);
    if (!parsed) {
      showToast('Paste a valid upi://pay?pa=... link', 'error');
      return;
    }
    setVpa(parsed.vpa);
    if (parsed.businessName) setShopName(parsed.businessName);
    setMerchantCode(parsed.merchantCode || '');
    setRawQrUri(parsed.rawQrUri);
    setAllowedPackages(undefined);
    setImportLink('');
    showToast('Shop QR details imported', 'success');
  };

  const handleNextFromStep1 = async () => {
    if (!shopName.trim() || !vpa.includes('@')) {
      showToast('Enter shop name and valid UPI ID', 'error');
      return;
    }
    const cleanPin = ownerPin.trim();
    if (cleanPin.length > 0 && cleanPin.length < 4) {
      showToast('Owner PIN must be at least 4 digits', 'error');
      return;
    }
    try {
      setPinRequiredMsg(null);
      await saveMerchantProfile({
        businessName: shopName.trim(),
        vpa: vpa.trim(),
        merchantCode: merchantCode.trim(),
        rawQrUri,
        linkedAccountLast4: accountLast4.replace(/\D/g, '').slice(-4),
        qrAllowedPackages: allowedPackages,
        ownerPin: cleanPin || undefined,
      });
      setStep(2);
    } catch (err) {
      if (err instanceof QrPinRequiredError) {
        setPinRequiredMsg(
          err.businessName
            ? `QR "${vpa.trim()}" (${err.businessName}) is PIN-protected. Enter the Owner PIN to sync live alerts.`
            : err.message
        );
        showToast('Enter Owner PIN to link this QR', 'info');
      } else {
        setStep(2);
      }
    }
  };

  const handlePickLang = async (code: VoiceLanguageCode) => {
    await updateSettings({ language: code });
    await saveMerchantProfile({ language: code });
    setTimeout(() => testSampleAnnouncement(), 80);
  };

  const finishOnboarding = async () => {
    await updateSettings({
      hasCompletedOnboarding: true,
      universalListenAllApps: true,
      isSoundboxActive: true,
    });
  };

  return (
    <Modal visible animationType="fade" statusBarTranslucent>
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <View style={styles.topRow}>
          <View style={styles.dots}>
            {[1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.dot,
                  { backgroundColor: theme.border },
                  step === idx && { width: 22, backgroundColor: theme.primary },
                ]}
              />
            ))}
          </View>
          <Pressable onPress={() => void finishOnboarding()}>
            <Text style={[styles.skipText, { color: theme.primaryAccent }]}>
              Skip / Demo
            </Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          {step === 1 ? (
            <View>
              <View style={[styles.badge, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.badgeText, { color: theme.primaryAccent }]}>
                  STEP 1 OF 3
                </Text>
              </View>
              <Text style={[styles.title, { color: theme.text }]}>
                Set up your Universal UPI QR
              </Text>
              <Text style={[styles.sub, { color: theme.textSecondary }]}>
                Works with PhonePe, Google Pay, Paytm, BHIM, Amazon Pay, CRED & all bank UPI apps.
              </Text>

              <Pressable
                onPress={() => setShowScanner(true)}
                style={[styles.scanCta, { backgroundColor: theme.primaryLight }]}
              >
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={20}
                  color={theme.primaryAccent}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scanCtaTitle, { color: theme.primaryAccent }]}>
                    Scan Existing Shop QR Sticker
                  </Text>
                  <Text style={[styles.scanCtaSub, { color: theme.textSecondary }]}>
                    Point camera at any PhonePe, GPay, or Paytm standee
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={20}
                  color={theme.primaryAccent}
                />
              </Pressable>

              <View
                style={[
                  styles.card,
                  cardShadowStyle,
                  { backgroundColor: theme.surface },
                ]}
              >
                <Text style={[styles.label, { color: theme.textMuted }]}>
                  Shop / Business Name
                </Text>
                <TextInput
                  value={shopName}
                  onChangeText={setShopName}
                  placeholder="e.g. Sri Lakshmi Store"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    { backgroundColor: theme.background, color: theme.text },
                  ]}
                />

                <Text
                  style={[styles.label, { color: theme.textMuted, marginTop: 14 }]}
                >
                  Your UPI ID (VPA)
                </Text>
                <TextInput
                  value={vpa}
                  onChangeText={(val) => {
                    setVpa(val);
                    setRawQrUri(undefined);
                    setAllowedPackages(undefined);
                  }}
                  autoCapitalize="none"
                  placeholder="e.g. store@ybl / @okaxis / @paytm"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    { backgroundColor: theme.background, color: theme.text },
                  ]}
                />

                {vpa.includes('@') ? (
                  <View
                    style={[
                      styles.qrDetectBox,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="shield-check"
                      size={16}
                      color={theme.primaryAccent}
                    />
                    <Text
                      style={[
                        styles.qrDetectText,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      Only Added QR Mode:{' '}
                      {allowedPackages && allowedPackages.length > 0
                        ? QR_PROVIDER_APP_GROUPS.find(
                            (g) => g.packages.join(',') === allowedPackages.join(',')
                          )?.label || 'Custom App'
                        : inferredProvider.packages.length > 0
                          ? `Listening to ${inferredProvider.label}`
                          : `Select receiving app below for ${inferredProvider.label}`}
                    </Text>
                  </View>
                ) : null}

                <Text
                  style={[styles.label, { color: theme.textMuted, marginTop: 12 }]}
                >
                  Receiving App Override (Optional)
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 4 }}
                >
                  <View style={styles.chipRow}>
                    {QR_PROVIDER_APP_GROUPS.map((grp) => {
                      const active =
                        (allowedPackages &&
                          allowedPackages.join(',') === grp.packages.join(',')) ||
                        (!allowedPackages &&
                          inferredProvider.packages.join(',') ===
                            grp.packages.join(','));
                      return (
                        <Pressable
                          key={grp.id}
                          onPress={() => setAllowedPackages(grp.packages)}
                          style={[
                            styles.providerChip,
                            {
                              backgroundColor: active
                                ? theme.primary
                                : theme.background,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.providerChipText,
                              { color: active ? '#FFFFFF' : theme.textSecondary },
                            ]}
                          >
                            {grp.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>

                <Text
                  style={[styles.label, { color: theme.textMuted, marginTop: 12 }]}
                >
                  Linked Bank A/c Last 4 Digits (For Bank SMS Filtering)
                </Text>
                <TextInput
                  value={accountLast4}
                  onChangeText={(txt) =>
                    setAccountLast4(txt.replace(/\D/g, '').slice(0, 4))
                  }
                  keyboardType="number-pad"
                  maxLength={4}
                  placeholder="e.g. 4812 (ignores other bank accounts)"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    { backgroundColor: theme.background, color: theme.text },
                  ]}
                />

                {pinRequiredMsg ? (
                  <View
                    style={[
                      styles.qrDetectBox,
                      { backgroundColor: theme.dangerLight || theme.primaryLight },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="lock-alert-outline"
                      size={16}
                      color={theme.danger || theme.primaryAccent}
                    />
                    <Text
                      style={[
                        styles.qrDetectText,
                        { color: theme.danger || theme.primaryAccent },
                      ]}
                    >
                      {pinRequiredMsg}
                    </Text>
                  </View>
                ) : null}

                <Text
                  style={[styles.label, { color: theme.textMuted, marginTop: 12 }]}
                >
                  {pinRequiredMsg
                    ? 'Enter Owner PIN to Sync This QR'
                    : 'Multi-Device Sync PIN (Optional, 4-6 digits)'}
                </Text>
                <TextInput
                  value={ownerPin}
                  onChangeText={(txt) =>
                    setOwnerPin(txt.replace(/\D/g, '').slice(0, 6))
                  }
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={6}
                  placeholder="Protect QR channel when added on other phones"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.input,
                    { backgroundColor: theme.background, color: theme.text },
                  ]}
                />

                <Text
                  style={[styles.label, { color: theme.textMuted, marginTop: 14 }]}
                >
                  Or Paste UPI Link (Optional)
                </Text>
                <View style={styles.importRow}>
                  <TextInput
                    value={importLink}
                    onChangeText={setImportLink}
                    autoCapitalize="none"
                    placeholder="upi://pay?pa=..."
                    placeholderTextColor={theme.textMuted}
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: theme.background,
                        color: theme.text,
                      },
                    ]}
                  />
                  <Pressable
                    onPress={handleImport}
                    style={[
                      styles.importBtn,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <Text
                      style={[
                        styles.importBtnText,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      Import
                    </Text>
                  </Pressable>
                </View>
              </View>

              <Pressable
                onPress={() => void handleNextFromStep1()}
                style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={styles.primaryBtnText}>Continue</Text>
              </Pressable>
            </View>
          ) : null}

          {step === 2 ? (
            <View>
              <View style={[styles.badge, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.badgeText, { color: theme.primaryAccent }]}>
                  STEP 2 OF 3
                </Text>
              </View>
              <Text style={[styles.title, { color: theme.text }]}>
                Choose your Soundbox voice
              </Text>
              <Text style={[styles.sub, { color: theme.textSecondary }]}>
                Tap any language to hear a live ₹500 announcement preview.
              </Text>

              <View style={styles.langGrid}>
                {VOICE_LANGUAGES.map((lang) => {
                  const active = settings.language === lang.code;
                  return (
                    <Pressable
                      key={lang.code}
                      onPress={() => void handlePickLang(lang.code)}
                      style={[
                        styles.langCard,
                        cardShadowStyle,
                        { backgroundColor: theme.surface },
                        active && { backgroundColor: theme.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.langNative,
                          { color: active ? '#FFFFFF' : theme.text },
                        ]}
                      >
                        {lang.nativeLabel}
                      </Text>
                      <Text
                        style={[
                          styles.langSub,
                          {
                            color: active
                              ? 'rgba(255,255,255,0.85)'
                              : theme.textSecondary,
                          },
                        ]}
                      >
                        {lang.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.navRow}>
                <Pressable
                  onPress={() => setStep(1)}
                  style={[styles.backBtn, { backgroundColor: theme.surface }]}
                >
                  <Text style={[styles.backBtnText, { color: theme.textSecondary }]}>
                    Back
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setStep(3)}
                  style={[
                    styles.primaryBtn,
                    { flex: 1, backgroundColor: theme.primary },
                  ]}
                >
                  <Text style={styles.primaryBtnText}>Continue</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {step === 3 ? (
            <View>
              <View style={[styles.badge, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.badgeText, { color: theme.primaryAccent }]}>
                  STEP 3 OF 3
                </Text>
              </View>
              <Text style={[styles.title, { color: theme.text }]}>
                Universal payment alerts
              </Text>
              <Text style={[styles.sub, { color: theme.textSecondary }]}>
                Soundbox Pay supports every UPI app via on-device Android notification listening and real-time cloud webhooks.
              </Text>

              <View
                style={[
                  styles.card,
                  cardShadowStyle,
                  { backgroundColor: theme.surface },
                ]}
              >
                <View style={styles.featureRow}>
                  <MaterialCommunityIcons
                    name="check-decagram"
                    size={22}
                    color={theme.success}
                  />
                  <Text style={[styles.featureText, { color: theme.text }]}>
                    Universal Mode enabled: listens to PhonePe, GPay, Paytm, BHIM, Amazon Pay, CRED & Bank SMS
                  </Text>
                </View>
                <View style={styles.featureRow}>
                  <MaterialCommunityIcons
                    name="shield-lock-outline"
                    size={22}
                    color={theme.primaryAccent}
                  />
                  <Text style={[styles.featureText, { color: theme.text }]}>
                    Chats, OTPs, and outgoing debits are filtered out and never announced
                  </Text>
                </View>

                {androidListenerStatus === 'denied' ? (
                  <>
                    <Text style={[styles.restrictedNote, { color: theme.textSecondary }]}>
                      On APK installs (Android 13+), first open App Info → tap ⋮ (top right) → Allow restricted settings, then turn on Notification Access.
                    </Text>
                    <Pressable
                      onPress={() => void openAppInfoSettings()}
                      style={[
                        styles.permissionBtn,
                        { backgroundColor: theme.surfaceAlt },
                      ]}
                    >
                      <Text
                        style={[
                          styles.permissionBtnText,
                          { color: theme.text },
                        ]}
                      >
                        1. Unlock Restricted Settings (App Info)
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void openAndroidNotificationSettings()}
                      style={[
                        styles.permissionBtn,
                        { backgroundColor: theme.primaryLight },
                      ]}
                    >
                      <Text
                        style={[
                          styles.permissionBtnText,
                          { color: theme.primaryAccent },
                        ]}
                      >
                        2. Enable Android Notification Access
                      </Text>
                    </Pressable>
                  </>
                ) : null}
              </View>

              <View style={styles.navRow}>
                <Pressable
                  onPress={() => setStep(2)}
                  style={[styles.backBtn, { backgroundColor: theme.surface }]}
                >
                  <Text style={[styles.backBtnText, { color: theme.textSecondary }]}>
                    Back
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void finishOnboarding()}
                  style={[
                    styles.primaryBtn,
                    { flex: 1, backgroundColor: theme.primary },
                  ]}
                >
                  <Text style={styles.primaryBtnText}>Start Soundbox</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <QrScannerModal
          visible={showScanner}
          onClose={() => setShowScanner(false)}
          onScannedUpi={(result) => {
            setVpa(result.vpa);
            if (result.businessName) setShopName(result.businessName);
            setMerchantCode(result.merchantCode || '');
            setRawQrUri(result.rawQrUri);
            showToast(`Imported ${result.vpa}`, 'success');
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  dots: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 99,
  },
  skipText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 12,
  },
  badgeText: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 25,
    fontFamily: FontFamily.extraBold,
    lineHeight: 31,
  },
  sub: {
    fontSize: 14,
    fontFamily: FontFamily.regular,
    marginTop: 8,
    marginBottom: 16,
    lineHeight: 20,
  },
  scanCta: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    gap: 12,
  },
  scanCtaTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  scanCtaSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  card: {
    borderRadius: 20,
    padding: 18,
    marginBottom: 20,
  },
  label: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: FontFamily.medium,
  },
  importRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  importBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  importBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  langGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 22,
  },
  langCard: {
    width: '48%',
    borderRadius: 16,
    padding: 14,
  },
  langNative: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
  },
  langSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    marginTop: 3,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 14,
  },
  featureText: {
    flex: 1,
    fontSize: 13,
    fontFamily: FontFamily.medium,
    lineHeight: 19,
  },
  permissionBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  restrictedNote: {
    fontSize: 12,
    fontFamily: FontFamily.medium,
    lineHeight: 17,
    marginBottom: 4,
  },
  permissionBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  navRow: {
    flexDirection: 'row',
    gap: 10,
  },
  backBtn: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 14,
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
  },
  primaryBtn: {
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  qrDetectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    marginTop: 8,
  },
  qrDetectText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 4,
  },
  providerChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  providerChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
});
