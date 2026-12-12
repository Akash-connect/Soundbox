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
import { TrialModal } from '@/components/TrialModal';
import type { PlanId, UpiAutopayAppId } from '@/data/landingData';

export function LandingPage() {
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>('annual');
  const [selectedAutopayApp, setSelectedAutopayApp] =
    useState<UpiAutopayAppId>('paytm');

  const handleOpenTrial = (planId: PlanId = 'annual') => {
    setSelectedPlanId(planId);
    setTrialModalOpen(true);
  };

  return (
    <div className="app-shell">
      <Navbar onStartTrial={() => handleOpenTrial('annual')} />

      <main>
        <HeroSection onStartTrial={() => handleOpenTrial('annual')} />
        <ArchitectureSection />
        <VoiceLabSection />
        <LedgerSection />
        <PricingSection
          selectedAutopayApp={selectedAutopayApp}
          onChangeAutopayApp={setSelectedAutopayApp}
          onSelectPlan={handleOpenTrial}
        />
        <FaqSection />
      </main>

      <Footer onStartTrial={() => handleOpenTrial('annual')} />

      <TrialModal
        open={trialModalOpen}
        initialPlanId={selectedPlanId}
        initialAutopayApp={selectedAutopayApp}
        onClose={() => setTrialModalOpen(false)}
      />
    </div>
  );
}
