import type { VoiceLanguageCode } from '../data/landingData';

let activeAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!activeAudioCtx) {
    activeAudioCtx = new AudioCtor();
  }
  if (activeAudioCtx.state === 'suspended') {
    void activeAudioCtx.resume().catch(() => {});
  }
  return activeAudioCtx;
}

/**
 * Plays a short crisp two-note UPI soundbox chime via Web Audio API.
 * Safe no-op when audio playback is blocked or unsupported.
 */
export function playPaymentChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [
      { freq: 880, start: 0, dur: 0.12 },
      { freq: 1174.66, start: 0.11, dur: 0.18 },
    ];

    notes.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + start);

      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.14, now + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    });
  } catch {
    // Ignore autoplay / audio context restrictions gracefully
  }
}

export function stopSpeechPreview(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore speech synthesis errors
  }
}

export function speakUpiAlert(params: {
  text: string;
  language: VoiceLanguageCode;
  rate: number;
  pitch: number;
  onEnd?: () => void;
}): () => void {
  const { text, language, rate, pitch, onEnd } = params;
  playPaymentChime();

  let timerId: number | undefined;
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (timerId !== undefined) window.clearTimeout(timerId);
    onEnd?.();
  };

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const baseLang = language.split('-')[0].toLowerCase();
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(baseLang)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
        voices[0];

      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }
      utterance.lang = language;
      utterance.rate = Math.min(1.5, Math.max(0.7, rate));
      utterance.pitch = Math.min(1.5, Math.max(0.7, pitch));
      utterance.onend = finish;
      utterance.onerror = finish;

      window.speechSynthesis.speak(utterance);
      // Guard timeout if browser speechSynthesis never fires onend
      timerId = window.setTimeout(finish, 3600);
      return () => {
        stopSpeechPreview();
        finish();
      };
    } catch {
      // Fall back to timed visual state below
    }
  }

  timerId = window.setTimeout(finish, 1800);
  return finish;
}
