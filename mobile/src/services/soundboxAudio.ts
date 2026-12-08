import * as Speech from 'expo-speech';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';
import { SoundboxSettings, PaymentTransaction } from '../types/soundbox';
import { buildAnnouncementText } from '../utils/voiceTemplates';
import {
  TtsStatusResult,
  TtsVoiceInfo,
  getNativeTtsStatusAndVoices,
  isNativeSpeechAvailable,
  playChimeViaNativeAndroid,
  speakViaNativeAndroid,
  stopNativeAndroidSpeech,
} from './androidNotificationListener';

const chimeAsset = require('../../assets/sounds/chime.wav');

interface QueuedAnnouncement {
  text: string;
  fallbackEnglishText: string;
  language: string;
  rate: number;
  pitch: number;
  playChime: boolean;
  volume: number;
  voiceName?: string;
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

  async checkTtsReadiness(languageTag: string): Promise<TtsStatusResult> {
    if (Platform.OS === 'android') {
      const nativeStatus = await getNativeTtsStatusAndVoices(languageTag);
      if (nativeStatus) {
        return nativeStatus;
      }
    }
    try {
      const voices = await Speech.getAvailableVoicesAsync();
      const langPrefix = languageTag.split('-')[0].toLowerCase();
      const matching: TtsVoiceInfo[] = voices
        .filter((v) => v.language?.toLowerCase().startsWith(langPrefix))
        .slice(0, 12)
        .map((v) => ({
          name: v.identifier || v.name,
          locale: v.language,
          networkRequired: v.quality !== Speech.VoiceQuality.Enhanced && false,
        }));
      return {
        ready: voices.length > 0 || Platform.OS !== 'web',
        languageAvailable: matching.length > 0 || langPrefix === 'en',
        defaultEngine: Platform.OS === 'web' ? 'Web Speech API' : 'System TTS',
        voices: matching,
      };
    } catch {
      return {
        ready: false,
        languageAvailable: false,
        defaultEngine: '',
        voices: [],
      };
    }
  }

  async playChimeOnly(volume = 1.0) {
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
      this.chimePlayer.volume = Math.min(1, Math.max(0.1, volume));
      this.chimePlayer.play();
      await new Promise((resolve) => setTimeout(resolve, 480));
    } catch {
      // Continue straight to TTS if chime playback fails
    }
  }

  enqueueAnnouncement(item: QueuedAnnouncement, repeatCount = 1) {
    const cleanRepeat = repeatCount >= 2 ? 2 : 1;
    const cleanVol = Math.min(1, Math.max(0.1, item.volume ?? 1.0));
    if (isNativeSpeechAvailable()) {
      void speakViaNativeAndroid({
        text: item.text,
        fallbackEnglishText: item.fallbackEnglishText,
        languageTag: item.language,
        rate: item.rate,
        pitch: item.pitch,
        playChime: item.playChime,
        announcementVolume: cleanVol,
        repeatCount: cleanRepeat,
        voiceName: item.voiceName || '',
      });
      return;
    }

    for (let i = 0; i < cleanRepeat; i += 1) {
      this.queue.push({
        ...item,
        playChime: item.playChime && i === 0,
        volume: cleanVol,
      });
    }
    this.emitState();
    if (!this.isSpeaking) {
      void this.drainQueue();
    }
  }

  async speakCustomPhrase(params: {
    text: string;
    fallbackEnglishText?: string;
    language: string;
    rate?: number;
    pitch?: number;
    playChime?: boolean;
    volume?: number;
    repeatAnnouncement?: boolean;
    voiceName?: string;
  }): Promise<boolean> {
    const cleanVol = Math.min(1, Math.max(0.1, params.volume ?? 1.0));
    const cleanRepeat = params.repeatAnnouncement ? 2 : 1;
    if (isNativeSpeechAvailable()) {
      return speakViaNativeAndroid({
        text: params.text,
        fallbackEnglishText: params.fallbackEnglishText || params.text,
        languageTag: params.language,
        rate: params.rate ?? 0.95,
        pitch: params.pitch ?? 1.0,
        playChime: params.playChime ?? true,
        announcementVolume: cleanVol,
        repeatCount: cleanRepeat,
        voiceName: params.voiceName || '',
      });
    }
    this.enqueueAnnouncement(
      {
        text: params.text,
        fallbackEnglishText: params.fallbackEnglishText || params.text,
        language: params.language,
        rate: params.rate ?? 0.95,
        pitch: params.pitch ?? 1.0,
        playChime: params.playChime ?? true,
        volume: cleanVol,
        voiceName: params.voiceName,
      },
      cleanRepeat
    );
    return true;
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
      | 'announceAppName'
      | 'announcePayerName'
    > & {
      announcementVolume?: number;
      repeatAnnouncement?: boolean;
      voiceName?: string;
      announceThankYou?: boolean;
      thankYouMessage?: string;
    },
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
      announceThankYou: settings.announceThankYou,
      thankYouMessage: settings.thankYouMessage,
    });

    const fallbackEnglishText = buildAnnouncementText({
      amount: tx.amount,
      appName: tx.appName,
      payerName: tx.payerName,
      language: 'en-IN',
      announceAppName: settings.announceAppName,
      announcePayerName: settings.announcePayerName,
      announceThankYou: settings.announceThankYou,
      thankYouMessage: settings.thankYouMessage,
    });

    this.enqueueAnnouncement(
      {
        text,
        fallbackEnglishText,
        language: settings.language,
        rate: settings.speechRate,
        pitch: settings.speechPitch,
        playChime: settings.playChime,
        volume: settings.announcementVolume ?? 1.0,
        voiceName: settings.voiceName,
      },
      settings.repeatAnnouncement ? 2 : 1
    );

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
          await this.playChimeOnly(next.volume);
        }
        await this.speakOnce(next);
      }
    } finally {
      this.isSpeaking = false;
      this.emitState();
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
      try {
        Speech.speak(item.text, {
          language: item.language,
          rate: item.rate,
          pitch: item.pitch,
          volume: item.volume,
          ...(item.voiceName ? { voice: item.voiceName } : {}),
          onDone: done,
          onError: done,
          onStopped: done,
        });
      } catch {
        done();
      }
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
