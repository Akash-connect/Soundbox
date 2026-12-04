import * as Speech from 'expo-speech';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { Platform } from 'react-native';
import { SoundboxSettings, PaymentTransaction } from '../types/soundbox';
import { buildAnnouncementText } from '../utils/voiceTemplates';

const chimeAsset = require('../../assets/sounds/chime.wav');

interface QueuedAnnouncement {
  text: string;
  language: string;
  rate: number;
  pitch: number;
  playChime: boolean;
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
    try {
      await this.ensureAudioMode();
      if (!this.chimePlayer) {
        this.chimePlayer = createAudioPlayer(chimeAsset);
      } else {
        await this.chimePlayer.seekTo(0);
      }
      this.chimePlayer.play();
      await new Promise((resolve) => setTimeout(resolve, 480));
    } catch {
      // Continue straight to TTS if chime playback fails
    }
  }

  enqueueAnnouncement(item: QueuedAnnouncement) {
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

    this.enqueueAnnouncement({
      text,
      language: settings.language,
      rate: settings.speechRate,
      pitch: settings.speechPitch,
      playChime: settings.playChime,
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
      Speech.speak(item.text, {
        language: item.language,
        rate: item.rate,
        pitch: item.pitch,
        onDone: () => resolve(),
        onError: () => resolve(),
        onStopped: () => resolve(),
      });
    });
  }

  stopAll() {
    this.queue = [];
    this.isSpeaking = false;
    this.emitState();
    try {
      Speech.stop();
    } catch {
      // Ignore
    }
  }
}

export const soundboxAudio = new SoundboxAudioEngine();
