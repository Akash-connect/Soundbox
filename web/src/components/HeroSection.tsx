'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, Square, ShieldCheck, Radio } from 'lucide-react';
import {
  VOICE_LANGUAGES,
  type VoiceLanguageCode,
  buildAnnouncementText,
  formatINR,
} from '../data/landingData';
import { speakUpiAlert, stopSpeechPreview } from '../utils/soundPreview';

interface HeroSectionProps {
  onStartTrial: () => void;
}

interface ConsoleEntry {
  id: string;
  payer: string;
  app: string;
  amount: number;
  utr: string;
  time: string;
}

const CONSOLE_PRESETS = [
  { amount: 150, app: 'Paytm', label: 'Chai Counter ₹150' },
  { amount: 500, app: 'PhonePe', label: 'Kirana Bill ₹500' },
  { amount: 1250, app: 'Google Pay', label: 'Wholesale ₹1,250' },
];

const CONSOLE_LANGS: VoiceLanguageCode[] = ['hi-IN', 'en-IN', 'mr-IN', 'ta-IN'];

const INITIAL_ENTRIES: ConsoleEntry[] = [
  {
    id: 'c1',
    payer: 'Rajesh Kumar',
    app: 'PhonePe',
    amount: 500,
    utr: 'UTR 4319820142',
    time: '10:42 AM',
  },
  {
    id: 'c2',
    payer: 'Neha Pharma',
    app: 'Google Pay',
    amount: 250,
    utr: 'UTR 4319816509',
    time: '10:38 AM',
  },
  {
    id: 'c3',
    payer: 'Anil Traders',
    app: 'Paytm',
    amount: 1200,
    utr: 'UTR 4319809114',
    time: '10:25 AM',
  },
];

export function HeroSection({ onStartTrial }: HeroSectionProps) {
  const [lang, setLang] = useState<VoiceLanguageCode>('hi-IN');
  const [total, setTotal] = useState(4850);
  const [entries, setEntries] = useState<ConsoleEntry[]>(INITIAL_ENTRIES);
  const [speaking, setSpeaking] = useState(false);
  const [lastSpoken, setLastSpoken] = useState(
    buildAnnouncementText({ amount: 500, appName: 'PhonePe', language: 'hi-IN' })
  );
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopRef.current?.();
      stopSpeechPreview();
    };
  }, []);

  const triggerConsoleAlert = (amount: number, app: string, langOverride?: VoiceLanguageCode) => {
    const activeLang = langOverride ?? lang;
    if (langOverride) setLang(langOverride);
    stopRef.current?.();
    stopSpeechPreview();

    const phrase = buildAnnouncementText({
      amount,
      appName: app,
      language: activeLang,
      announceAppName: true,
    });

    setLastSpoken(phrase);
    setTotal((prev) => prev + amount);
    setEntries((prev) => [
      {
        id: String(Date.now()),
        payer: 'Walk-in Counter',
        app,
        amount,
        utr: `UTR ${Math.floor(4319800000 + Math.random() * 999999)}`,
        time: 'Just now',
      },
      ...prev.slice(0, 2),
    ]);
    setSpeaking(true);

    stopRef.current = speakUpiAlert({
      text: phrase,
      language: activeLang,
      rate: 0.96,
      pitch: 1.0,
      onEnd: () => setSpeaking(false),
    });
  };

  return (
    <section id="console" className="hero-editorial">
      <div className="container hero-editorial-grid">
        {/* Left Column: Editorial Thesis */}
        <div className="hero-left">
          <div className="mono-kicker">
            <span>SYS.01 // ZERO-HARDWARE SOUNDBOX</span>
          </div>

          <h1 className="hero-display-title">
            Your shop phone,{' '}
            <span className="hero-title-emphasis">speaking every rupee</span>{' '}
            aloud.
          </h1>

          <p className="hero-lead">
            Turn any Android counter phone into a loud, instant UPI voice
            soundbox across PhonePe, Google Pay, Paytm, BHIM &amp; 30+ apps—with
            live cashier sync and zero speaker rentals.
          </p>

          <div className="hero-cta-cluster">
            <button
              type="button"
              onClick={onStartTrial}
              className="btn btn-primary btn-lg"
            >
              <span>Start 1-Day Trial at ₹0</span>
              <ArrowRight size={17} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (speaking) {
                  stopRef.current?.();
                  stopSpeechPreview();
                  setSpeaking(false);
                } else {
                  triggerConsoleAlert(500, 'PhonePe');
                }
              }}
              className="btn btn-outline btn-lg"
            >
              {speaking ? <Square size={15} /> : <Play size={15} />}
              <span>{speaking ? 'Stop Console' : 'Speak ₹500 Now'}</span>
            </button>
          </div>

          <div className="hero-guarantee-bar">
            <ShieldCheck size={15} className="icon-mint" />
            <span>
              ₹0 today • ₹49–₹79/mo after trial • Zero KYC or bank password
            </span>
          </div>

          {/* Crisp Architectural Metric Ledger */}
          <dl className="hero-metric-ledger">
            <div className="ledger-metric-cell">
              <dt>HARDWARE FEE</dt>
              <dd>₹0</dd>
            </div>
            <div className="ledger-metric-cell">
              <dt>PLANS FROM</dt>
              <dd>₹49/mo</dd>
            </div>
            <div className="ledger-metric-cell">
              <dt>REGIONAL VOICES</dt>
              <dd>8 Scripts</dd>
            </div>
            <div className="ledger-metric-cell">
              <dt>COUNTER SYNC</dt>
              <dd>Live WS</dd>
            </div>
          </dl>
        </div>

        {/* Right Column: Tactile BOL PAISA Acoustic Console */}
        <div className="hero-right">
          <div className="console-chassis">
            {/* Upper Acoustic Chamber (Deep Brand Plum Ink) */}
            <div className="console-chamber">
              <div className="console-chamber-top">
                <span className="console-id">
                  <Radio size={13} className="icon-mint" />
                  <span>BOL PAISA • COUNTER 01</span>
                </span>
                <span className="console-code-chip">CODE: AJ1234</span>
              </div>

              {/* Acoustic Waveform Monitor */}
              <div className="console-wave-box">
                <div className="console-wave-meta">
                  <span className="wave-state">
                    {speaking ? 'SPEAKING LIVE PAYMENT' : 'LISTENING LOCAL NOTIFICATIONS'}
                  </span>
                  <span className="wave-latency">SYNC &lt; 180MS</span>
                </div>

                <div className={`console-eq ${speaking ? 'is-live' : ''}`} aria-hidden="true">
                  {Array.from({ length: 20 }).map((_, i) => (
                    <span
                      key={i}
                      style={{
                        animationDelay: `${(i % 7) * 0.09}s`,
                      }}
                    />
                  ))}
                </div>

                <div className="console-phrase-readout">“{lastSpoken}”</div>
              </div>

              {/* Quick Language Selector inside Console */}
              <div className="console-lang-row">
                {CONSOLE_LANGS.map((code) => {
                  const meta = VOICE_LANGUAGES.find((l) => l.code === code)!;
                  const active = lang === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => triggerConsoleAlert(500, 'PhonePe', code)}
                      className={`console-lang-btn ${active ? 'is-active' : ''}`}
                    >
                      <span>{meta.shortCode}</span>
                      <span>{meta.nativeLabel}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tactile Test Triggers */}
              <div className="console-trigger-row">
                {CONSOLE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => triggerConsoleAlert(preset.amount, preset.app)}
                    className="console-trigger-btn"
                  >
                    + ₹{preset.amount} {preset.app}
                  </button>
                ))}
              </div>
            </div>

            {/* Lower Paper Receipt Drawer */}
            <div className="console-receipt-drawer">
              <div className="drawer-summary-bar">
                <div>
                  <span className="drawer-label">VERIFIED COUNTER TOTAL</span>
                  <div className="drawer-total">{formatINR(total)}</div>
                </div>
                <span className="drawer-sync-chip">2 Cashiers Online</span>
              </div>

              <div className="drawer-log-list">
                {entries.map((item) => (
                  <div key={item.id} className="drawer-log-row">
                    <div className="drawer-log-main">
                      <span className="drawer-payer">{item.payer}</span>
                      <span className="drawer-meta">
                        {item.app} • {item.utr} • {item.time}
                      </span>
                    </div>
                    <span className="drawer-amt">+{formatINR(item.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
