import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily, ThemePalette } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { soundboxAudio } from '@/src/services/soundboxAudio';
import { VOICE_LANGUAGES } from '@/src/utils/voiceTemplates';
import { ThemePreference, VoiceLanguageCode } from '@/src/types/soundbox';
import { SettingsSheetModal, sharedStyles } from './SettingsShared';

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  desc: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
}> = [
  {
    value: 'system',
    label: 'System Default',
    desc: 'Follow device light/dark mode automatically',
    icon: 'theme-light-dark',
  },
  {
    value: 'light',
    label: 'Light',
    desc: 'Clean neutral daylight appearance',
    icon: 'white-balance-sunny',
  },
  {
    value: 'dark',
    label: 'Dark',
    desc: 'Low-glare dark appearance',
    icon: 'weather-night',
  },
];

export function ThemePickerSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { theme, settings, updateSettings, showToast } = useSoundbox();

  return (
    <SettingsSheetModal
      visible={visible}
      theme={theme}
      title="Theme"
      onClose={onClose}
    >
      <View style={{ gap: 8 }}>
        {THEME_OPTIONS.map((opt) => {
          const active = settings.themePreference === opt.value;
          return (
            <Pressable
              key={opt.value}
              onPress={async () => {
                await updateSettings({ themePreference: opt.value });
                showToast(`Theme set to ${opt.label}`, 'success');
                onClose();
              }}
              style={[
                styles.optionCard,
                {
                  backgroundColor: active ? theme.primaryLight : theme.background,
                  borderColor: active ? theme.primaryAccent : theme.hairline,
                },
              ]}
            >
              <View style={[styles.optionIcon, { backgroundColor: theme.surface }]}>
                <MaterialCommunityIcons
                  name={opt.icon}
                  size={20}
                  color={theme.primaryAccent}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.optionTitle, { color: theme.text }]}>
                  {opt.label}
                </Text>
                <Text style={[sharedStyles.toggleSub, { color: theme.textMuted }]}>
                  {opt.desc}
                </Text>
              </View>
              {active ? (
                <MaterialCommunityIcons
                  name="check-circle"
                  size={20}
                  color={theme.primaryAccent}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </SettingsSheetModal>
  );
}

export function SpeakerLanguageSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const {
    theme,
    settings,
    updateSettings,
    saveMerchantProfile,
    testSampleAnnouncement,
  } = useSoundbox();

  const handleLanguagePick = async (code: VoiceLanguageCode) => {
    await updateSettings({ language: code });
    if (settings.deviceRole === 'owner') {
      await saveMerchantProfile({ language: code }).catch(() => {});
    }
    setTimeout(() => testSampleAnnouncement(), 80);
  };

  const activeLang =
    VOICE_LANGUAGES.find((l) => l.code === settings.language) || VOICE_LANGUAGES[0];

  return (
    <SettingsSheetModal
      visible={visible}
      theme={theme}
      title="Speaker Language"
      onClose={onClose}
    >
      <View
        style={[
          styles.tableContainer,
          { borderColor: theme.hairline, backgroundColor: theme.surface },
        ]}
      >
        <View
          style={[
            styles.tableHeaderRow,
            {
              backgroundColor: theme.background,
              borderBottomColor: theme.hairline,
            },
          ]}
        >
          <Text style={[styles.tableHeaderCell, { flex: 1.2, color: theme.textMuted }]}>
            Language
          </Text>
          <Text style={[styles.tableHeaderCell, { flex: 1, color: theme.textMuted }]}>
            Script
          </Text>
          <Text
            style={[
              styles.tableHeaderCell,
              { width: 74, textAlign: 'right', color: theme.textMuted },
            ]}
          >
            Status
          </Text>
        </View>

        {VOICE_LANGUAGES.map((lang, idx) => {
          const active = settings.language === lang.code;
          const isLast = idx === VOICE_LANGUAGES.length - 1;
          return (
            <Pressable
              key={lang.code}
              onPress={() => void handleLanguagePick(lang.code)}
              style={({ pressed }) => [
                styles.tableRow,
                !isLast && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.hairline,
                },
                active && { backgroundColor: theme.primaryLight },
                pressed && !active && { backgroundColor: theme.surfaceAlt },
              ]}
            >
              <Text
                style={[
                  styles.tableCellPrimary,
                  { flex: 1.2, color: active ? theme.primaryAccent : theme.text },
                ]}
                numberOfLines={1}
              >
                {lang.label.replace(' (India)', '')}
              </Text>
              <Text
                style={[
                  styles.tableCellScript,
                  { flex: 1, color: theme.textSecondary },
                ]}
                numberOfLines={1}
              >
                {lang.nativeLabel}
              </Text>
              <View style={styles.tableStatusCol}>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor: active ? theme.primary : theme.background,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      { color: active ? '#FFFFFF' : theme.textMuted },
                    ]}
                  >
                    {active ? 'Active' : 'Select'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        onPress={testSampleAnnouncement}
        style={[
          styles.sampleCard,
          { backgroundColor: theme.background, borderColor: theme.hairline },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[styles.sampleLabel, { color: theme.textMuted }]}>
            SAMPLE ANNOUNCEMENT ({activeLang.nativeLabel})
          </Text>
          <Text style={[styles.samplePhrase, { color: theme.text }]}>
            &ldquo;{activeLang.samplePreview}&rdquo;
          </Text>
        </View>
        <View style={[styles.sampleIconBtn, { backgroundColor: theme.primaryLight }]}>
          <MaterialCommunityIcons
            name="volume-high"
            size={18}
            color={theme.primaryAccent}
          />
        </View>
      </Pressable>
    </SettingsSheetModal>
  );
}

export function TestSoundboxSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const {
    theme,
    settings,
    androidListenerStatus,
    mediaVolumePercent,
    testSampleAnnouncement,
    speakReadyTestPhrase,
    openAndroidNotificationSettings,
    openTtsVoiceInstall,
    showToast,
  } = useSoundbox();

  const [checking, setChecking] = useState(false);
  const [ttsReady, setTtsReady] = useState<boolean | null>(null);
  const [langAvail, setLangAvail] = useState(true);
  const [ttsEngine, setTtsEngine] = useState('');
  const [playedOk, setPlayedOk] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setPlayedOk(false);
    setChecking(true);
    void soundboxAudio
      .checkTtsReadiness(settings.language)
      .then((res) => {
        if (!cancelled) {
          setTtsReady(res.ready);
          setLangAvail(res.languageAvailable);
          setTtsEngine(res.defaultEngine || '');
        }
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, settings.language]);

  const handlePlaySample = async () => {
    setChecking(true);
    try {
      const readiness = await soundboxAudio.checkTtsReadiness(settings.language);
      setTtsReady(readiness.ready);
      setLangAvail(readiness.languageAvailable);
      if (!readiness.ready) {
        showToast('System Text-to-Speech engine unavailable.', 'error');
        return;
      }
      testSampleAnnouncement();
      setPlayedOk(true);
    } finally {
      setChecking(false);
    }
  };

  const handlePlayReadyPhrase = async () => {
    setChecking(true);
    try {
      const ok = await speakReadyTestPhrase();
      setPlayedOk(ok);
      if (!ok) {
        showToast('Could not start TTS voice playback.', 'error');
      }
    } finally {
      setChecking(false);
    }
  };

  const listenerOk = Platform.OS !== 'android' || androidListenerStatus === 'authorized';

  return (
    <SettingsSheetModal
      visible={visible}
      theme={theme}
      title="Test Soundbox"
      onClose={onClose}
    >
      <View style={[styles.diagBox, { backgroundColor: theme.background }]}>
        <DiagRow
          theme={theme}
          label="System TTS Engine"
          ok={ttsReady === true}
          pending={ttsReady === null}
          value={
            ttsReady === null
              ? 'Checking...'
              : ttsReady
                ? langAvail
                  ? ttsEngine
                    ? 'Ready'
                    : 'Ready'
                  : 'English fallback'
                : 'Unavailable'
          }
        />
        <DiagRow
          theme={theme}
          label="Notification Access"
          ok={listenerOk}
          pending={false}
          value={
            Platform.OS === 'android'
              ? listenerOk
                ? 'Granted'
                : 'Missing'
              : 'Cloud Sync'
          }
        />
        <DiagRow
          theme={theme}
          label="Phone Media Volume"
          ok={mediaVolumePercent > 0}
          pending={false}
          value={`${mediaVolumePercent}%`}
          isLast
        />
      </View>

      {playedOk ? (
        <View style={[styles.statusBanner, { backgroundColor: theme.successLight }]}>
          <MaterialCommunityIcons name="check-circle" size={18} color={theme.success} />
          <Text style={[styles.statusBannerText, { color: theme.success }]}>
            Voice playback verified via system Text-to-Speech output.
          </Text>
        </View>
      ) : null}

      <View style={{ gap: 10, marginTop: 14 }}>
        <Pressable
          disabled={checking}
          onPress={() => void handlePlaySample()}
          style={[sharedStyles.fullPrimaryBtn, { backgroundColor: theme.primary }]}
        >
          {checking ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <MaterialCommunityIcons name="volume-high" size={18} color="#FFFFFF" />
              <Text style={sharedStyles.fullPrimaryBtnText}>
                Test Payment Voice Alert
              </Text>
            </>
          )}
        </Pressable>

        <Pressable
          disabled={checking}
          onPress={() => void handlePlayReadyPhrase()}
          style={[sharedStyles.secondaryBtn, { backgroundColor: theme.primaryLight }]}
        >
          <MaterialCommunityIcons
            name="account-voice"
            size={18}
            color={theme.primaryAccent}
          />
          <Text style={[sharedStyles.secondaryBtnText, { color: theme.primaryAccent }]}>
            Play &ldquo;Your Soundbox is ready.&rdquo;
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void openTtsVoiceInstall()}
          style={[sharedStyles.secondaryBtn, { backgroundColor: theme.background }]}
        >
          <MaterialCommunityIcons name="cog-outline" size={17} color={theme.textSecondary} />
          <Text style={[sharedStyles.secondaryBtnText, { color: theme.text }]}>
            Open System Text-to-Speech Output
          </Text>
        </Pressable>

        {!listenerOk ? (
          <Pressable
            onPress={() => void openAndroidNotificationSettings()}
            style={[sharedStyles.secondaryBtn, { backgroundColor: theme.warningLight }]}
          >
            <MaterialCommunityIcons
              name="bell-check-outline"
              size={18}
              color={theme.warning}
            />
            <Text style={[sharedStyles.secondaryBtnText, { color: theme.warning }]}>
              Grant Notification Access
            </Text>
          </Pressable>
        ) : null}
      </View>
    </SettingsSheetModal>
  );
}

function DiagRow({
  theme,
  label,
  value,
  ok,
  pending,
  isLast = false,
}: {
  theme: ThemePalette;
  label: string;
  value: string;
  ok: boolean;
  pending: boolean;
  isLast?: boolean;
}) {
  return (
    <View
      style={[
        styles.diagRow,
        !isLast && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.hairline,
        },
      ]}
    >
      <Text style={[styles.diagLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Text
        style={[
          styles.diagVal,
          {
            color: pending
              ? theme.textMuted
              : ok
                ? theme.success
                : theme.warning,
          },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    gap: 12,
  },
  optionIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTitle: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
  },
  tableContainer: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  tableHeaderCell: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  tableCellPrimary: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  tableCellScript: {
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  tableStatusCol: {
    width: 74,
    alignItems: 'flex-end',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  sampleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginTop: 12,
    gap: 12,
  },
  sampleLabel: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
    letterSpacing: 0.5,
  },
  samplePhrase: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    marginTop: 3,
  },
  sampleIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diagBox: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  diagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  diagLabel: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
  },
  diagVal: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 11,
    marginTop: 12,
    gap: 8,
  },
  statusBannerText: {
    flex: 1,
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
});
