import * as Speech from 'expo-speech';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';
import { SoundboxSettings, PaymentTransaction } from '../types/soundbox';
import {
  RawTtsVoiceInput,
  buildAnnouncementText,
  getVoiceActorBaseKey,
  getVoiceModelById,
  inferSystemVoiceGender,
  resolveTtsLocaleTag,
} from '../utils/voiceTemplates';
import {
  getAvailableNativeTtsVoices,
  hasNativeVoiceProfileSupport,
  isNativeSpeechAvailable,
  playChimeViaNativeAndroid,
  speakViaNativeAndroid,
  stopNativeAndroidSpeech,
  syncVoiceNameToNative,
} from './androidNotificationListener';

const chimeAsset = require('../../assets/sounds/chime.wav');

interface QueuedAnnouncement {
  text: string;
  fallbackEnglishText: string;
  language: string;
  rate: number;
  pitch: number;
  playChime: boolean;
  voiceIdentifier?: string;
  voiceGender?: 'female' | 'male';
  voiceVariantIndex?: number;
  fallbackPitch?: number;
}

export interface AudioPlaybackState {
  isSpeaking: boolean;
  queuedCount: number;
}

type AudioStateListener = (state: AudioPlaybackState) => void;

class SoundboxAudioEngine {
  private queue: QueuedAnnouncement[] = [];
  private isSpeaking = false;
  private chimePlayer: AudioPlayer | null = null;
  private audioInitialized = false;
  private listeners = new Set<AudioStateListener>();
  private cachedSystemVoices: RawTtsVoiceInput[] | null = null;

  setCachedSystemVoices(voices: RawTtsVoiceInput[]) {
    this.cachedSystemVoices = voices;
  }

  async preloadVoices(): Promise<void> {
    try {
      await this.ensureVoicesLoaded();
    } catch {
      // Ignore preload errors
    }
  }

  async resolveVoiceModelForLanguage(
    language: string,
    gender: 'female' | 'male',
    pitch: number,
    fallbackPitch: number,
    variantIndex = 0
  ): Promise<{ voice?: string; pitch: number }> {
    return this.resolveExpoSpeechVoice({
      text: '',
      fallbackEnglishText: '',
      language,
      rate: 1,
      pitch,
      playChime: false,
      voiceGender: gender,
      voiceVariantIndex: variantIndex,
      fallbackPitch,
    });
  }

  subscribe(listener: AudioStateListener): () => void {
    this.listeners.add(listener);
    listener({ isSpeaking: this.isSpeaking, queuedCount: this.queue.length });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState() {
    const snapshot: AudioPlaybackState = {
      isSpeaking: this.isSpeaking,
      queuedCount: this.queue.length,
    };
    for (const cb of this.listeners) {
      cb(snapshot);
    }
  }

  async ensureAudioMode() {
    if (this.audioInitialized) return;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'duckOthers',
      });
      this.audioInitialized = true;
    } catch {
      // Ignore on unsupported web environments
    }
  }

  async playChimeOnly() {
    if (Platform.OS === 'web') return;
    if (isNativeSpeechAvailable()) {
      const ok = await playChimeViaNativeAndroid();
      if (ok) return;
    }
    try {
      await this.ensureAudioMode();
      if (!this.chimePlayer) {
        this.chimePlayer = createAudioPlayer(chimeAsset);
      } else {
        await this.chimePlayer.seekTo(0);
      }
      this.chimePlayer.volume = 1.0;
      this.chimePlayer.play();
      await new Promise((resolve) => setTimeout(resolve, 480));
    } catch {
      // Continue straight to TTS if chime playback fails
    }
  }

  enqueueAnnouncement(item: QueuedAnnouncement) {
    if (isNativeSpeechAvailable()) {
      if (hasNativeVoiceProfileSupport()) {
        void speakViaNativeAndroid({
          text: item.text,
          fallbackEnglishText: item.fallbackEnglishText,
          languageTag: item.language,
          rate: item.rate,
          pitch: item.pitch,
          playChime: item.playChime,
        });
      } else {
        void (async () => {
          const { voice, pitch } = await this.resolveExpoSpeechVoice(item);
          if (!item.voiceIdentifier) {
            await syncVoiceNameToNative(voice || '');
          }
          await speakViaNativeAndroid({
            text: item.text,
            fallbackEnglishText: item.fallbackEnglishText,
            languageTag: item.language,
            rate: item.rate,
            pitch,
            playChime: item.playChime,
          });
        })();
      }
      return;
    }

    this.queue.push(item);
    this.emitState();
    if (!this.isSpeaking) {
      void this.drainQueue();
    }
  }

  announceTransaction(
    tx: Pick<PaymentTransaction, 'amount' | 'appName' | 'payerName'>,
    settings: Pick<
      SoundboxSettings,
      | 'isSoundboxActive'
      | 'playChime'
      | 'language'
      | 'speechRate'
      | 'speechPitch'
      | 'voiceProfileId'
      | 'voiceIdentifier'
      | 'announceAppName'
      | 'announcePayerName'
    >,
    force = false
  ) {
    if (!force && !settings.isSoundboxActive) return '';

    const text = buildAnnouncementText({
      amount: tx.amount,
      appName: tx.appName,
      payerName: tx.payerName,
      language: settings.language,
      announceAppName: settings.announceAppName,
      announcePayerName: settings.announcePayerName,
    });

    const fallbackEnglishText = buildAnnouncementText({
      amount: tx.amount,
      appName: tx.appName,
      payerName: tx.payerName,
      language: 'en-IN',
      announceAppName: settings.announceAppName,
      announcePayerName: settings.announcePayerName,
    });

    const activeModel = getVoiceModelById(settings.voiceProfileId);

    this.enqueueAnnouncement({
      text,
      fallbackEnglishText,
      language: settings.language,
      rate: settings.speechRate,
      pitch: settings.speechPitch,
      playChime: settings.playChime,
      voiceIdentifier: '',
      voiceGender: activeModel.gender,
      voiceVariantIndex: activeModel.variantIndex,
      fallbackPitch: activeModel.fallbackPitch,
    });

    return text;
  }

  private async drainQueue() {
    this.isSpeaking = true;
    this.emitState();
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        this.emitState();
        if (next.playChime) {
          await this.playChimeOnly();
        }
        await this.speakOnce(next);
      }
    } finally {
      this.isSpeaking = false;
      this.emitState();
    }
  }

  private async ensureVoicesLoaded(): Promise<RawTtsVoiceInput[]> {
    if (this.cachedSystemVoices && this.cachedSystemVoices.length > 0) {
      return this.cachedSystemVoices;
    }
    const nativeVoices = await getAvailableNativeTtsVoices();
    if (nativeVoices && nativeVoices.length > 0) {
      this.cachedSystemVoices = nativeVoices;
      return nativeVoices;
    }
    const loaded = await Speech.getAvailableVoicesAsync();
    this.cachedSystemVoices = loaded || [];
    return this.cachedSystemVoices;
  }

  private async resolveExpoSpeechVoice(
    item: QueuedAnnouncement
  ): Promise<{ voice?: string; pitch: number }> {
    if (item.voiceIdentifier) {
      return { voice: item.voiceIdentifier, pitch: item.pitch };
    }
    if (!item.voiceGender) {
      return { pitch: item.pitch };
    }

    try {
      const voices = await this.ensureVoicesLoaded();
      const targetLang = resolveTtsLocaleTag(item.language).toLowerCase();
      const [baseLang, region = ''] = targetLang.split('-');
      const isOffline = (v: RawTtsVoiceInput) =>
        v.isNetworkRequired === false ||
        (v.isNetworkRequired !== true && !v.identifier.toLowerCase().includes('network'));

      const candidates = voices
        .filter((v) => {
          const features = (v.features || []).map((f) => String(f).toLowerCase());
          if (features.includes('notinstalled') || features.includes('not_installed')) {
            return false;
          }
          const vLang = (v.language || '').toLowerCase();
          return vLang === targetLang || vLang.startsWith(`${baseLang}-`) || vLang === baseLang;
        })
        .sort((a, b) => {
          const aExact = a.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
          const bExact = b.language.toLowerCase() === `${baseLang}-${region}` ? 1 : 0;
          if (aExact !== bExact) return bExact - aExact;
          const aOff = isOffline(a) ? 1 : 0;
          const bOff = isOffline(b) ? 1 : 0;
          if (aOff !== bOff) return bOff - aOff;
          return a.identifier.localeCompare(b.identifier);
        });

      const distinctActors: RawTtsVoiceInput[] = [];
      const seenActors = new Set<string>();
      for (const v of candidates) {
        const key = getVoiceActorBaseKey(v.identifier) || v.identifier.toLowerCase();
        if (!seenActors.has(key)) {
          seenActors.add(key);
          distinctActors.push(v);
        }
      }

      const variantIndex = Math.max(0, Math.floor(item.voiceVariantIndex || 0));
      const sameGenderPool = distinctActors.filter(
        (v) => inferSystemVoiceGender(v) === item.voiceGender
      );
      if (sameGenderPool.length > 0) {
        const chosen = sameGenderPool[variantIndex % sameGenderPool.length];
        return {
          voice: chosen.identifier,
          pitch: sameGenderPool.length > 1 ? 1.0 : item.pitch,
        };
      }

      const oppositeGender = item.voiceGender === 'male' ? 'female' : 'male';
      const fallbackPool = distinctActors.filter(
        (v) => inferSystemVoiceGender(v) !== oppositeGender
      );
      const effectiveFallback = fallbackPool.length > 0 ? fallbackPool : distinctActors;
      const offsetIdx =
        item.voiceGender === 'male' && effectiveFallback.length > 1
          ? variantIndex + effectiveFallback.length - 1
          : variantIndex;
      const baseVoice =
        effectiveFallback.length > 0
          ? effectiveFallback[offsetIdx % effectiveFallback.length]
          : undefined;
      const baseFallback =
        typeof item.fallbackPitch === 'number' && item.fallbackPitch > 0
          ? item.fallbackPitch
          : item.pitch;
      const resolvedPitch =
        item.voiceGender === 'female' &&
        baseVoice &&
        inferSystemVoiceGender(baseVoice) === 'male'
          ? Math.max(baseFallback, 1.28)
          : item.voiceGender === 'female' && effectiveFallback.length > 1
            ? 1.0
            : baseFallback;

      return {
        ...(baseVoice ? { voice: baseVoice.identifier } : {}),
        pitch: resolvedPitch,
      };
    } catch {
      return {
        pitch:
          typeof item.fallbackPitch === 'number' && item.fallbackPitch > 0
            ? item.fallbackPitch
            : item.pitch,
      };
    }
  }

  private speakOnce(item: QueuedAnnouncement): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      // Safety guard: never allow JS queue to deadlock if expo-speech callback drops
      const timer = setTimeout(done, 10000);
      void this.resolveExpoSpeechVoice(item)
        .then(({ voice, pitch }) => {
          if (settled) return;
          Speech.speak(item.text, {
            language: resolveTtsLocaleTag(item.language),
            rate: item.rate,
            pitch,
            volume: 1.0,
            ...(voice ? { voice } : {}),
            onDone: done,
            onError: done,
            onStopped: done,
          });
        })
        .catch(() => {
          done();
        });
    });
  }

  stopAll() {
    this.queue = [];
    this.isSpeaking = false;
    this.emitState();
    if (isNativeSpeechAvailable()) {
      void stopNativeAndroidSpeech();
    }
    try {
      Speech.stop();
    } catch {
      // Ignore
    }
  }
}

export const soundboxAudio = new SoundboxAudioEngine();
