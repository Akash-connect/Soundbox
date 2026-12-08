import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { QrScannerView } from '@/src/components/QrScannerModal';
import { VoiceLanguageCode } from '@/src/types/soundbox';
import { BUSINESS_CATEGORIES } from '@/src/utils/onboardingState';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import { ONBOARDING_PALETTE, onboardingStyles } from './onboardingTheme';

export function BusinessProfileStep() {
  const {
    merchant,
    saveMerchantProfile,
    advanceOnboardingStep,
    showToast,
  } = useSoundbox();

  const [businessName, setBusinessName] = useState(
    merchant.businessName && merchant.businessName !== 'Soundbox Shop'
      ? merchant.businessName
      : ''
  );
  const [businessCategory, setBusinessCategory] = useState(
    merchant.businessCategory || BUSINESS_CATEGORIES[0]
  );
  const [ownerName, setOwnerName] = useState(merchant.ownerName || '');
  const [businessAddress, setBusinessAddress] = useState(merchant.businessAddress || '');
  const [optionalVpa, setOptionalVpa] = useState(merchant.vpa || '');
  const [optionalRawQrUri, setOptionalRawQrUri] = useState(merchant.rawQrUri);
  const [showQrOption, setShowQrOption] = useState(Boolean(merchant.vpa));
  const [showScanner, setShowScanner] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleContinue = async (skipOptionalFields = false) => {
    const cleanName = businessName.trim();
    if (!cleanName) {
      setErrorMsg('Please enter your business / shop name');
      return;
    }

    const cleanVpa = optionalVpa.trim();
    if (cleanVpa && !cleanVpa.includes('@')) {
      setErrorMsg('Enter a valid UPI ID (example: shop@ybl) or leave blank');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      await saveMerchantProfile({
        businessName: cleanName,
        businessCategory: skipOptionalFields ? '' : businessCategory.trim(),
        ownerName: skipOptionalFields ? '' : ownerName.trim(),
        businessAddress: skipOptionalFields ? '' : businessAddress.trim(),
        ...(cleanVpa.includes('@')
          ? { vpa: cleanVpa, rawQrUri: optionalRawQrUri }
          : {}),
        onboardingStep: 'LANGUAGE_SELECTION',
      });
      await advanceOnboardingStep('BUSINESS_PROFILE', 'LANGUAGE_SELECTION');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save business profile. Saved locally.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Tell us about your business</Text>
        <Text style={onboardingStyles.subtitle}>
          This helps personalize your Soundbox dashboard and synced counter devices. Only your shop name is required.
        </Text>

        {errorMsg ? (
          <View style={onboardingStyles.errorBanner}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={18}
              color={ONBOARDING_PALETTE.danger}
            />
            <Text style={onboardingStyles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        <View style={onboardingStyles.card}>
          <Text style={onboardingStyles.fieldLabel}>Business / Shop Name *</Text>
          <TextInput
            value={businessName}
            onChangeText={(txt) => {
              setErrorMsg(null);
              setBusinessName(txt);
            }}
            placeholder="e.g. Sharma Kirana Store"
            placeholderTextColor={ONBOARDING_PALETTE.textMuted}
            style={[onboardingStyles.input, { marginBottom: 14 }]}
          />

          <Text style={onboardingStyles.fieldLabel}>Business Category</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginBottom: 14 }}
          >
            <View style={styles.chipRow}>
              {BUSINESS_CATEGORIES.map((cat) => {
                const active = businessCategory === cat;
                return (
                  <Pressable
                    key={cat}
                    onPress={() => setBusinessCategory(cat)}
                    style={[styles.categoryChip, active && styles.categoryChipActive]}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        active && { color: '#FFFFFF' },
                      ]}
                    >
                      {cat}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <Text style={onboardingStyles.fieldLabel}>Owner Name (Optional)</Text>
          <TextInput
            value={ownerName}
            onChangeText={setOwnerName}
            placeholder="Proprietor / manager name"
            placeholderTextColor={ONBOARDING_PALETTE.textMuted}
            style={[onboardingStyles.input, { marginBottom: 14 }]}
          />

          <Text style={onboardingStyles.fieldLabel}>Business Address (Optional)</Text>
          <TextInput
            value={businessAddress}
            onChangeText={setBusinessAddress}
            placeholder="Shop no., market, city"
            placeholderTextColor={ONBOARDING_PALETTE.textMuted}
            style={onboardingStyles.input}
          />
        </View>

        <View style={onboardingStyles.card}>
          <Pressable
            onPress={() => setShowQrOption((v) => !v)}
            style={styles.qrHeaderRow}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.qrSectionTitle}>
                Link Shop UPI QR (Optional)
              </Text>
              <Text style={styles.qrSectionSub}>
                Optional: scan your PhonePe, GPay, Paytm or Bank QR for QR standee display
              </Text>
            </View>
            <MaterialCommunityIcons
              name={showQrOption ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={ONBOARDING_PALETTE.textSecondary}
            />
          </Pressable>

          {showQrOption ? (
            <View style={{ marginTop: 12 }}>
              <Pressable
                onPress={() => setShowScanner(true)}
                style={styles.scanQrBtn}
              >
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={18}
                  color={ONBOARDING_PALETTE.emerald}
                />
                <Text style={styles.scanQrBtnText}>Scan Shop QR Sticker</Text>
              </Pressable>
              <TextInput
                value={optionalVpa}
                onChangeText={(txt) => {
                  setOptionalVpa(txt);
                  setOptionalRawQrUri(undefined);
                }}
                autoCapitalize="none"
                placeholder="Shop UPI ID (example: store@ybl)"
                placeholderTextColor={ONBOARDING_PALETTE.textMuted}
                style={[onboardingStyles.input, { marginTop: 10 }]}
              />
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.footerBtns}>
        <Pressable
          disabled={submitting}
          onPress={() => void handleContinue(false)}
          style={({ pressed }) => [
            onboardingStyles.primaryButton,
            submitting && { opacity: 0.7 },
            pressed && { opacity: 0.9 },
          ]}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={onboardingStyles.primaryButtonText}>Continue</Text>
          )}
        </Pressable>

        <Pressable
          disabled={submitting}
          onPress={() => void handleContinue(true)}
          style={{ alignSelf: 'center', paddingVertical: 8 }}
        >
          <Text style={styles.skipOptionalText}>Skip optional details</Text>
        </Pressable>
      </View>

      <Modal
        visible={showScanner}
        animationType="slide"
        onRequestClose={() => setShowScanner(false)}
      >
        <QrScannerView
          active={showScanner}
          onClose={() => setShowScanner(false)}
          onScannedUpi={(res) => {
            setOptionalVpa(res.vpa);
            setOptionalRawQrUri(res.rawQrUri);
            if (res.businessName && !businessName.trim()) {
              setBusinessName(res.businessName);
            }
            showToast(`Scanned ${res.vpa}`, 'success');
          }}
        />
      </Modal>
    </View>
  );
}

export function LanguageSelectionStep() {
  const {
    settings,
    updateSettings,
    saveMerchantProfile,
    advanceOnboardingStep,
    testSampleAnnouncement,
  } = useSoundbox();

  const [selectedLang, setSelectedLang] = useState<VoiceLanguageCode>(settings.language);
  const [saving, setSaving] = useState(false);

  const handlePickLanguage = async (code: VoiceLanguageCode) => {
    setSelectedLang(code);
    await updateSettings({ language: code });
    setTimeout(() => testSampleAnnouncement(), 80);
  };

  const handleContinue = async () => {
    setSaving(true);
    try {
      await updateSettings({ language: selectedLang });
      await saveMerchantProfile({
        language: selectedLang,
        onboardingStep: 'NOTIFICATION_PERMISSION',
      });
      await advanceOnboardingStep('LANGUAGE_SELECTION', 'NOTIFICATION_PERMISSION');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Select voice language</Text>
        <Text style={onboardingStyles.subtitle}>
          Tap a language to hear how incoming UPI payment announcements will sound at your counter.
        </Text>

        <View style={styles.langList}>
          {VOICE_LANGUAGES.map((lang) => {
            const active = selectedLang === lang.code;
            return (
              <Pressable
                key={lang.code}
                onPress={() => void handlePickLanguage(lang.code)}
                style={[
                  styles.langRowCard,
                  active && styles.langRowCardActive,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.langTitleRow}>
                    <Text style={styles.langLabel}>{lang.label}</Text>
                    <Text style={styles.langNative}> • {lang.nativeLabel}</Text>
                  </View>
                  <Text style={styles.langSample}>&ldquo;{lang.samplePreview}&rdquo;</Text>
                </View>

                <View
                  style={[
                    styles.playSampleBadge,
                    active && { backgroundColor: ONBOARDING_PALETTE.emerald },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={active ? 'volume-high' : 'play'}
                    size={16}
                    color={active ? '#FFFFFF' : ONBOARDING_PALETTE.navy}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Pressable
        disabled={saving}
        onPress={() => void handleContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          { marginTop: 12 },
          pressed && { opacity: 0.9 },
        ]}
      >
        {saving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={onboardingStyles.primaryButtonText}>Save &amp; Continue</Text>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  categoryChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
  },
  categoryChipActive: {
    backgroundColor: ONBOARDING_PALETTE.navy,
    borderColor: ONBOARDING_PALETTE.navy,
  },
  categoryChipText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.textSecondary,
  },
  qrHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  qrSectionTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.text,
  },
  qrSectionSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textMuted,
    marginTop: 2,
  },
  scanQrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.emeraldBorder,
    borderRadius: 12,
    paddingVertical: 11,
  },
  scanQrBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.emerald,
  },
  footerBtns: {
    gap: 6,
  },
  skipOptionalText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.textMuted,
  },
  langList: {
    gap: 10,
  },
  langRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: ONBOARDING_PALETTE.surface,
    borderRadius: 16,
    padding: 15,
    borderWidth: 1.5,
    borderColor: ONBOARDING_PALETTE.border,
  },
  langRowCardActive: {
    borderColor: ONBOARDING_PALETTE.emerald,
    backgroundColor: ONBOARDING_PALETTE.emeraldSoft,
  },
  langTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  langLabel: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  langNative: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.textSecondary,
  },
  langSample: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textSecondary,
    marginTop: 4,
  },
  playSampleBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
