import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { TtsVoiceInfo } from '@/src/services/androidNotificationListener';
import { soundboxAudio } from '@/src/services/soundboxAudio';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import { ONBOARDING_PALETTE, onboardingStyles } from './onboardingTheme';

const SPEED_OPTIONS = [
  { label: '0.75x Slow', value: 0.75 },
  { label: '0.95x Normal', value: 0.95 },
  { label: '1.15x Fast', value: 1.15 },
  { label: '1.35x Crisp', value: 1.35 },
];

const VOLUME_OPTIONS = [
  { label: '40%', value: 0.4 },
  { label: '65%', value: 0.65 },
  { label: '85%', value: 0.85 },
  { label: '100%', value: 1.0 },
];

export function AudioConfigurationStep() {
  const {
    settings,
    merchant,
    updateSettings,
    saveMerchantProfile,
    goToOnboardingStep,
    advanceOnboardingStep,
    testSampleAnnouncement,
  } = useSoundbox();

  const [voices, setVoices] = useState<TtsVoiceInfo[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingVoices(true);
    void soundboxAudio
      .checkTtsReadiness(settings.language)
      .then((res) => {
        if (!cancelled) setVoices(res.voices || []);
      })
      .finally(() => {
        if (!cancelled) setLoadingVoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.language]);

  const currentLangLabel =
    VOICE_LANGUAGES.find((l) => l.code === settings.language)?.label || settings.language;

  const handleSaveAndContinue = async () => {
    setSaving(true);
    try {
      if (merchant.merchantId && !merchant.merchantId.startsWith('local_')) {
        await saveMerchantProfile({
          language: settings.language,
          onboardingStep: 'SOUND_TEST',
          audioPrefs: {
            speechRate: settings.speechRate,
            speechPitch: settings.speechPitch,
            announcementVolume: settings.announcementVolume,
            playChime: settings.playChime,
            repeatAnnouncement: settings.repeatAnnouncement,
            announceAppName: settings.announceAppName,
            announcePayerName: settings.announcePayerName,
            announceThankYou: settings.announceThankYou,
            thankYouMessage: settings.thankYouMessage,
            voiceName: settings.voiceName,
          },
        });
      }
      await advanceOnboardingStep('AUDIO_CONFIGURATION', 'SOUND_TEST');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Audio preferences</Text>
        <Text style={onboardingStyles.subtitle}>
          Customize how Soundbox announces payments through your speaker. Soundbox respects your phone&apos;s system volume controls.
        </Text>

        {/* Language Quick Summary */}
        <View style={onboardingStyles.card}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={onboardingStyles.fieldLabel}>Announcement Language</Text>
              <Text style={styles.valueStrong}>{currentLangLabel}</Text>
            </View>
            <Pressable
              onPress={() => void goToOnboardingStep('LANGUAGE_SELECTION')}
              style={styles.changeBtn}
            >
              <Text style={styles.changeBtnText}>Change</Text>
            </Pressable>
          </View>
        </View>

        {/* Voice Selection */}
        <View style={onboardingStyles.card}>
          <Text style={onboardingStyles.fieldLabel}>Voice Selection</Text>
          {loadingVoices ? (
            <Text style={styles.helperText}>Detecting available TTS voices...</Text>
          ) : voices.length === 0 ? (
            <Text style={styles.helperText}>
              Using default system voice for {currentLangLabel}.
            </Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.chipRow}>
                <Pressable
                  onPress={() => void updateSettings({ voiceName: '' })}
                  style={[styles.chip, !settings.voiceName && styles.chipActive]}
                >
                  <Text style={[styles.chipText, !settings.voiceName && { color: '#FFFFFF' }]}>
                    System Default
                  </Text>
                </Pressable>
                {voices.slice(0, 6).map((v, idx) => {
                  const active = settings.voiceName === v.name;
                  return (
                    <Pressable
                      key={v.name}
                      onPress={() => void updateSettings({ voiceName: v.name })}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && { color: '#FFFFFF' }]}>
                        Voice {idx + 1} ({v.locale})
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          )}

          <Text style={[onboardingStyles.fieldLabel, { marginTop: 16 }]}>Speech Speed</Text>
          <View style={styles.chipRowWrap}>
            {SPEED_OPTIONS.map((opt) => {
              const active = Math.abs(settings.speechRate - opt.value) < 0.05;
              return (
                <Pressable
                  key={opt.label}
                  onPress={() => void updateSettings({ speechRate: opt.value })}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && { color: '#FFFFFF' }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[onboardingStyles.fieldLabel, { marginTop: 16 }]}>
            App Announcement Level
          </Text>
          <View style={styles.chipRowWrap}>
            {VOLUME_OPTIONS.map((opt) => {
              const active = Math.abs((settings.announcementVolume ?? 1.0) - opt.value) < 0.08;
              return (
                <Pressable
                  key={opt.label}
                  onPress={() => void updateSettings({ announcementVolume: opt.value })}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && { color: '#FFFFFF' }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.helperText, { marginTop: 8 }]}>
            Controls in-app playback gain without overriding your phone&apos;s system media volume slider.
          </Text>
        </View>

        {/* Repeat + Sound Effects */}
        <View style={onboardingStyles.card}>
          <View style={[styles.switchRow, styles.switchDivider]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Repeat Announcement</Text>
              <Text style={styles.helperText}>
                Speak each payment alert twice at noisy counters
              </Text>
            </View>
            <Switch
              value={Boolean(settings.repeatAnnouncement)}
              onValueChange={(v) => void updateSettings({ repeatAnnouncement: v })}
              trackColor={{ false: '#CBD5E1', true: ONBOARDING_PALETTE.emerald }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Sound Effects (Bell Chime)</Text>
              <Text style={styles.helperText}>
                Play a crisp payment chime before the voice announcement
              </Text>
            </View>
            <Switch
              value={settings.playChime}
              onValueChange={(v) => void updateSettings({ playChime: v })}
              trackColor={{ false: '#CBD5E1', true: ONBOARDING_PALETTE.emerald }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        <Pressable
          onPress={testSampleAnnouncement}
          style={[onboardingStyles.secondaryButton, { marginBottom: 14 }]}
        >
          <MaterialCommunityIcons
            name="volume-high"
            size={18}
            color={ONBOARDING_PALETTE.navy}
          />
          <Text style={onboardingStyles.secondaryButtonText}>Preview Voice Announcement</Text>
        </Pressable>
      </View>

      <Pressable
        disabled={saving}
        onPress={() => void handleSaveAndContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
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

export function SoundTestStep() {
  const {
    settings,
    androidListenerStatus,
    onboardingState,
    speakReadyTestPhrase,
    refreshAndroidDiagnostics,
    openAndroidNotificationSettings,
    openTtsVoiceInstall,
    advanceOnboardingStep,
    updateOnboardingDraft,
  } = useSoundbox();

  const [testing, setTesting] = useState(false);
  const [ttsReady, setTtsReady] = useState<boolean | null>(null);
  const [langOk, setLangOk] = useState<boolean | null>(null);
  const [playbackOk, setPlaybackOk] = useState<boolean>(onboardingState.soundTestPassed);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runDiagnosticsAndTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    try {
      await refreshAndroidDiagnostics();
      const tts = await soundboxAudio.checkTtsReadiness(settings.language);
      setTtsReady(tts.ready);
      setLangOk(tts.languageAvailable);

      if (!tts.ready) {
        setPlaybackOk(false);
        await updateOnboardingDraft({ soundTestPassed: false });
        setErrorMsg('Text-to-Speech engine is unavailable. Install or enable Speech Services on your device.');
        return;
      }

      const spoke = await speakReadyTestPhrase();
      if (!spoke) {
        setPlaybackOk(false);
        await updateOnboardingDraft({ soundTestPassed: false });
        setErrorMsg('Audio playback could not start. Check device audio output and retry.');
        return;
      }

      setPlaybackOk(true);
      await updateOnboardingDraft({ soundTestPassed: true, audioTested: true });
    } catch (err: any) {
      setPlaybackOk(false);
      setErrorMsg(err?.message || 'Soundbox audio test failed. Please retry.');
    } finally {
      setTesting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void soundboxAudio.checkTtsReadiness(settings.language).then((res) => {
      if (!cancelled) {
        setTtsReady(res.ready);
        setLangOk(res.languageAvailable);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.language]);

  const listenerGranted = androidListenerStatus === 'authorized';

  const handleContinue = async () => {
    if (!playbackOk) {
      setErrorMsg('Run "Test Soundbox" and verify audio playback before finishing.');
      return;
    }
    await advanceOnboardingStep('SOUND_TEST', 'COMPLETED', { soundTestPassed: true });
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <Text style={onboardingStyles.title}>Let&apos;s test your Soundbox!</Text>
        <Text style={onboardingStyles.subtitle}>
          Tap the test button below to hear &ldquo;Your Soundbox is ready.&rdquo; and verify your device checks without simulating any payment transaction.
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

        {playbackOk ? (
          <View style={onboardingStyles.successBanner}>
            <MaterialCommunityIcons
              name="check-circle"
              size={20}
              color={ONBOARDING_PALETTE.emerald}
            />
            <Text style={onboardingStyles.successText}>
              Audio check passed! Announcement: &ldquo;Your Soundbox is ready.&rdquo;
            </Text>
          </View>
        ) : null}

        <View style={onboardingStyles.card}>
          <DiagnosticCheckRow
            label="TTS Voice Engine"
            ok={ttsReady === true}
            pending={ttsReady === null}
            statusText={
              ttsReady === null
                ? 'Checking...'
                : ttsReady
                  ? langOk
                    ? 'Ready (Voice pack active)'
                    : 'Ready (English fallback active)'
                  : 'Unavailable'
            }
          />
          <DiagnosticCheckRow
            label="Notification Access Permission"
            ok={listenerGranted}
            pending={false}
            statusText={
              Platform.OS === 'android'
                ? listenerGranted
                  ? 'Granted'
                  : 'Disabled — enable to auto-read UPI alerts'
                : 'Not required on Web / iOS'
            }
          />
          <DiagnosticCheckRow
            label="Soundbox Audio Playback"
            ok={playbackOk}
            pending={false}
            statusText={playbackOk ? 'Verified ("Your Soundbox is ready.")' : 'Tap Test Soundbox below'}
            isLast
          />
        </View>

        <View style={{ gap: 10 }}>
          <Pressable
            disabled={testing}
            onPress={() => void runDiagnosticsAndTest()}
            style={({ pressed }) => [
              onboardingStyles.secondaryButton,
              {
                borderColor: ONBOARDING_PALETTE.navy,
                backgroundColor: ONBOARDING_PALETTE.surface,
              },
              pressed && { opacity: 0.85 },
            ]}
          >
            {testing ? (
              <ActivityIndicator color={ONBOARDING_PALETTE.navy} size="small" />
            ) : (
              <MaterialCommunityIcons
                name={playbackOk ? 'refresh' : 'volume-high'}
                size={19}
                color={ONBOARDING_PALETTE.navy}
              />
            )}
            <Text style={onboardingStyles.secondaryButtonText}>
              {playbackOk ? 'Retry Soundbox Test' : 'Test Soundbox'}
            </Text>
          </Pressable>

          {Platform.OS === 'android' && !listenerGranted ? (
            <Pressable
              onPress={() => void openAndroidNotificationSettings()}
              style={onboardingStyles.secondaryButton}
            >
              <Text style={onboardingStyles.secondaryButtonText}>
                Open Notification Access Settings
              </Text>
            </Pressable>
          ) : null}

          {ttsReady === false && Platform.OS === 'android' ? (
            <Pressable
              onPress={() => void openTtsVoiceInstall()}
              style={onboardingStyles.secondaryButton}
            >
              <Text style={onboardingStyles.secondaryButtonText}>Install TTS Voice Data</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Pressable
        disabled={!playbackOk}
        onPress={() => void handleContinue()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          !playbackOk && { opacity: 0.45 },
          pressed && playbackOk && { opacity: 0.9 },
        ]}
      >
        <Text style={onboardingStyles.primaryButtonText}>Continue</Text>
      </Pressable>
    </View>
  );
}

function DiagnosticCheckRow({
  label,
  ok,
  pending,
  statusText,
  isLast = false,
}: {
  label: string;
  ok: boolean;
  pending: boolean;
  statusText: string;
  isLast?: boolean;
}) {
  return (
    <View style={[styles.diagRow, !isLast && styles.switchDivider]}>
      <MaterialCommunityIcons
        name={pending ? 'clock-outline' : ok ? 'check-circle' : 'alert-circle-outline'}
        size={20}
        color={
          pending
            ? ONBOARDING_PALETTE.textMuted
            : ok
              ? ONBOARDING_PALETTE.emerald
              : ONBOARDING_PALETTE.amber
        }
      />
      <View style={{ flex: 1 }}>
        <Text style={styles.switchTitle}>{label}</Text>
        <Text
          style={[
            styles.helperText,
            ok && { color: ONBOARDING_PALETTE.emerald, fontFamily: FontFamily.semiBold },
          ]}
        >
          {statusText}
        </Text>
      </View>
    </View>
  );
}

export function OnboardingCompletedStep() {
  const {
    merchant,
    settings,
    androidListenerStatus,
    completeOnboardingFlow,
  } = useSoundbox();

  const [finishing, setFinishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const langLabel =
    VOICE_LANGUAGES.find((l) => l.code === settings.language)?.label || settings.language;

  const permLabel =
    Platform.OS === 'android'
      ? androidListenerStatus === 'authorized'
        ? 'Enabled (Listening Ready)'
        : 'Not Enabled Yet'
      : 'Cloud Sync Active';

  const audioSummary = `${Math.round((settings.announcementVolume ?? 1) * 100)}% vol • ${settings.speechRate}x speed${
    settings.playChime ? ' • Chime On' : ''
  }${settings.repeatAnnouncement ? ' • 2x Repeat' : ''}`;

  const handleFinish = async () => {
    setErrorMsg(null);
    setFinishing(true);
    try {
      await completeOnboardingFlow();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to finish setup. Check mandatory steps.');
    } finally {
      setFinishing(false);
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between' }}>
      <View>
        <View style={styles.readyBadge}>
          <MaterialCommunityIcons name="check" size={28} color="#FFFFFF" />
        </View>

        <Text style={onboardingStyles.title}>Your Soundbox is Ready!</Text>
        <Text style={onboardingStyles.subtitle}>
          Your shop account is configured and synced. You can adjust any setting or add a Shop UPI QR anytime from the dashboard.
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
          <SummaryItem
            label="Business Name"
            value={merchant.businessName || 'My Shop'}
          />
          <SummaryItem label="Selected Language" value={langLabel} />
          <SummaryItem
            label="Notification Permission"
            value={permLabel}
            highlight={androidListenerStatus === 'authorized'}
          />
          <SummaryItem
            label="Audio Configuration"
            value={audioSummary}
            highlight
            isLast
          />
        </View>
      </View>

      <Pressable
        disabled={finishing}
        onPress={() => void handleFinish()}
        style={({ pressed }) => [
          onboardingStyles.primaryButton,
          { backgroundColor: ONBOARDING_PALETTE.emerald },
          finishing && { opacity: 0.7 },
          pressed && { opacity: 0.9 },
        ]}
      >
        {finishing ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Text style={onboardingStyles.primaryButtonText}>Go to Dashboard</Text>
            <MaterialCommunityIcons name="arrow-right" size={18} color="#FFFFFF" />
          </>
        )}
      </Pressable>
    </View>
  );
}

function SummaryItem({
  label,
  value,
  highlight = false,
  isLast = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  isLast?: boolean;
}) {
  return (
    <View style={[styles.summaryRow, !isLast && styles.switchDivider]}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text
        style={[
          styles.summaryValue,
          highlight && { color: ONBOARDING_PALETTE.emerald },
        ]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  valueStrong: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  changeBtn: {
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  changeBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
  helperText: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    color: ONBOARDING_PALETTE.textMuted,
    lineHeight: 17,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  chipRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: ONBOARDING_PALETTE.surfaceMuted,
    borderWidth: 1,
    borderColor: ONBOARDING_PALETTE.border,
  },
  chipActive: {
    backgroundColor: ONBOARDING_PALETTE.navy,
    borderColor: ONBOARDING_PALETTE.navy,
  },
  chipText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
    color: ONBOARDING_PALETTE.textSecondary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  switchDivider: {
    borderBottomWidth: 1,
    borderBottomColor: ONBOARDING_PALETTE.border,
    paddingBottom: 12,
    marginBottom: 8,
  },
  switchTitle: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.text,
  },
  diagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  readyBadge: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: ONBOARDING_PALETTE.emerald,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  summaryRow: {
    paddingVertical: 10,
  },
  summaryLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 3,
  },
  summaryValue: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: ONBOARDING_PALETTE.navy,
  },
});
