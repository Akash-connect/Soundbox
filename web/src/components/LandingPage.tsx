'use client';

import { useState } from 'react';
import { Navbar } from '@/components/Navbar';
import { HeroSection } from '@/components/HeroSection';
import { ArchitectureSection } from '@/components/ArchitectureSection';
import { VoiceLabSection } from '@/components/VoiceLabSection';
import { LedgerSection } from '@/components/LedgerSection';
import { PricingSection } from '@/components/PricingSection';
import { FaqSection } from '@/components/FaqSection';
import { Footer } from '@/components/Footer';
import { PLAY_STORE_URL, type UpiAutopayAppId } from '@/data/landingData';

export function LandingPage() {
  const [selectedAutopayApp, setSelectedAutopayApp] =
    useState<UpiAutopayAppId>('paytm');

  const handleStartTrial = () => {
    window.location.assign(PLAY_STORE_URL);
  };

  return (
    <div className="app-shell">
      <Navbar onStartTrial={handleStartTrial} />

      <main>
        <HeroSection onStartTrial={handleStartTrial} />
        <ArchitectureSection />
        <VoiceLabSection />
        <LedgerSection />
        <PricingSection
          selectedAutopayApp={selectedAutopayApp}
          onChangeAutopayApp={setSelectedAutopayApp}
          onSelectPlan={() => handleStartTrial()}
        />
        <FaqSection />
      </main>

      <Footer onStartTrial={handleStartTrial} />
    </div>
  );
}
