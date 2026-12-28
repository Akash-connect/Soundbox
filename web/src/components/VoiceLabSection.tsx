'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, Square, Sliders } from 'lucide-react';
import {
  VOICE_LANGUAGES,
  VOICE_MODELS,
  type VoiceLanguageCode,
  buildAnnouncementText,
  resolveTtsLocaleTag,
} from '../data/landingData';
import { speakUpiAlert, stopSpeechPreview } from '../utils/soundPreview';

const AMOUNTS = [100, 500, 1250];

export function VoiceLabSection() {
  const [selectedLang, setSelectedLang] = useState<VoiceLanguageCode>('hi-IN');
  const [modelId, setModelId] = useState<string>('classic');
  const [amount, setAmount] = useState<number>(500);
  const [announceApp, setAnnounceApp] = useState<boolean>(true);
  const [announcePayer, setAnnouncePayer] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopRef.current?.();
      stopSpeechPreview();
    };
  }, []);

  const currentLang =
    VOICE_LANGUAGES.find((l) => l.code === selectedLang) || VOICE_LANGUAGES[0];
  const currentModel =
    VOICE_MODELS.find((m) => m.id === modelId) || VOICE_MODELS[0];

  const spokenPhrase = buildAnnouncementText({
    amount,
    appName: 'PhonePe',
    payerName: 'Ramesh',
    language: selectedLang,
    announceAppName: announceApp,
    announcePayerName: announcePayer,
  });

  const togglePlay = () => {
    if (speaking) {
      stopRef.current?.();
      stopSpeechPreview();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    stopRef.current = speakUpiAlert({
      text: spokenPhrase,
      language: resolveTtsLocaleTag(selectedLang) as VoiceLanguageCode,
      rate: currentModel.rate,
      pitch: currentModel.pitch,
      onEnd: () => setSpeaking(false),
    });
  };

  return (
    <section id="voice-lab" className="section">
      <div className="container">
        <div className="editorial-section-head">
          <div>
            <span className="mono-kicker">03 // VERNACULAR VOICE LAB</span>
            <h2 className="section-heading">
              Tune speed, pitch, and script for your shop counter.
            </h2>
          </div>
          <p className="section-lead">
            Pick any of the 11 Indian languages built into BOL PAISA and test
            pacing from brisk Express Counter to slow Market Clarity.
          </p>
        </div>

        <div className="voice-lab-grid">
          {/* Left: Language & Voice Speed Matrix */}
          <div className="voice-controls-panel">
            <div>
              <div className="control-header">11 SUPPORTED SCRIPTS</div>
              <div className="script-grid">
                {VOICE_LANGUAGES.map((lang) => {
                  const active = lang.code === selectedLang;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => {
                        stopSpeechPreview();
                        setSpeaking(false);
                        setSelectedLang(lang.code);
                      }}
                      className={`script-tile ${active ? 'is-active' : ''}`}
                    >
                      <span className="script-native">{lang.nativeLabel}</span>
                      <span className="script-code">
                        {lang.shortCode} • {lang.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="control-header">
                <Sliders size={13} />
                <span>5 BUILT-IN COUNTER VOICE PROFILES</span>
              </div>
              <div className="voice-preset-list">
                {VOICE_MODELS.map((m) => {
                  const active = m.id === modelId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        stopSpeechPreview();
                        setSpeaking(false);
                        setModelId(m.id);
                      }}
                      className={`preset-item ${active ? 'is-active' : ''}`}
                    >
                      <div>
                        <div className="preset-name">{m.name}</div>
                        <div className="preset-sub">{m.tagline}</div>
                      </div>
                      <span className="preset-badge">{m.badge}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Tactile Speech Monitor Card */}
          <div className="voice-monitor-card">
            <div className="monitor-top">
              <span className="monitor-pill">
                {currentLang.label} ({currentLang.shortCode})
              </span>
              <span className="monitor-specs">
                RATE {currentModel.rate.toFixed(2)}x • PITCH{' '}
                {currentModel.pitch.toFixed(2)}
              </span>
            </div>

            <div className="monitor-options-row">
              <div className="amount-chips">
                {AMOUNTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setAmount(a)}
                    className={`mini-chip ${amount === a ? 'is-active' : ''}`}
                  >
                    ₹{a}
                  </button>
                ))}
              </div>

              <label className="app-toggle">
                <input
                  type="checkbox"
                  checked={announceApp}
                  onChange={(e) => setAnnounceApp(e.target.checked)}
                />
                <span>Speak UPI app name</span>
              </label>

              <label className="app-toggle">
                <input
                  type="checkbox"
                  checked={announcePayer}
                  onChange={(e) => setAnnouncePayer(e.target.checked)}
                />
                <span>Speak payer name</span>
              </label>
            </div>

            <div className="monitor-quote-paper">
              <span className="paper-caption">GENERATED AUDIO SCRIPT</span>
              <p className="paper-phrase">“{spokenPhrase}”</p>
            </div>

            <button
              type="button"
              onClick={togglePlay}
              className="btn btn-primary btn-lg monitor-play-btn"
            >
              {speaking ? <Square size={15} /> : <Play size={16} />}
              <span>
                {speaking
                  ? 'Stop Voice Preview'
                  : `Play ${currentModel.name} Sample`}
              </span>
            </button>

            <p className="monitor-footnote">
              Offline Android TTS voices work automatically even during Wi-Fi
              or mobile network hiccups.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
