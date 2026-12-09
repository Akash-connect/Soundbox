import * as Speech from 'expo-speech';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';
import { SoundboxSettings, PaymentTransaction } from '../types/soundbox';
import { buildAnnouncementText } from '../utils/voiceTemplates';
import {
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
  voiceIdentifier?: string;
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
      void speakViaNativeAndroid({
        text: item.text,
        fallbackEnglishText: item.fallbackEnglishText,
        languageTag: item.language,
        rate: item.rate,
        pitch: item.pitch,
        playChime: item.playChime,
      });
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

    this.enqueueAnnouncement({
      text,
      fallbackEnglishText,
      language: settings.language,
      rate: settings.speechRate,
      pitch: settings.speechPitch,
      playChime: settings.playChime,
      voiceIdentifier: settings.voiceIdentifier,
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
          volume: 1.0,
          ...(item.voiceIdentifier ? { voice: item.voiceIdentifier } : {}),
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
