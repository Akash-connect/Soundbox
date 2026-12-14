import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/LegalShell';
import { PLAY_STORE_URL, SUPPORT_EMAIL } from '@/data/landingData';

export const metadata: Metadata = {
  title: 'Contact & Support — BOL PAISA',
  description:
    'Official merchant support, Google Play developer contact, billing assistance, and account deletion resources for BOL PAISA (in.bolpaisa.app).',
};

export default function ContactPage() {
  return (
    <LegalShell
      activePage="contact"
      kicker="DEVELOPER & MERCHANT SUPPORT"
      title="Contact &amp; Support"
      meta={
        <>
          Application: <strong>BOL PAISA</strong> (<code>in.bolpaisa.app</code>) · Region:{' '}
          <strong>India</strong>
        </>
      }
      intro="Need help setting up Android Notification Access, pairing cashier counter phones, resolving a Razorpay AutoPay debit, or submitting a data deletion request? Reach our support desk below."
    >
      <section className="legal-section">
        <h2>1. Official Developer Contact</h2>
        <div className="legal-contact-grid">
          <div className="legal-contact-item">
            <span className="legal-contact-label">SUPPORT EMAIL</span>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="legal-contact-val">
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div className="legal-contact-item">
            <span className="legal-contact-label">SUPPORT HOURS</span>
            <span className="legal-contact-val">Mon – Sat, 10:00 AM – 7:00 PM IST</span>
          </div>
          <div className="legal-contact-item">
            <span className="legal-contact-label">ANDROID PACKAGE ID</span>
            <code className="legal-contact-val">in.bolpaisa.app</code>
          </div>
          <div className="legal-contact-item">
            <span className="legal-contact-label">GOOGLE PLAY LISTING</span>
            <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">
              View on Google Play
            </a>
          </div>
        </div>
      </section>

      <section className="legal-section">
        <h2>2. Quick Troubleshooting Resources</h2>
        <ul>
          <li>
            <strong>Voice alerts paused after APK install (Android 13+):</strong> Open Android{' '}
            <strong>App Info → ⋮ menu → Allow restricted settings</strong>, then enable{' '}
            <strong>Notification Access</strong> for BOL PAISA.
          </li>
          <li>
            <strong>Pair a Cashier counter phone:</strong> Open BOL PAISA on the cashier phone,
            choose Cashier Login, enter the cashier&apos;s 10-digit mobile number and the
            shop&apos;s 6-character pairing code from Owner Settings.
          </li>
          <li>
            <strong>Data safety &amp; account removal:</strong> Submit a permanent removal request
            via <Link href="/delete-account">Account &amp; Data Deletion</Link>.
          </li>
          <li>
            <strong>Subscription &amp; legal policies:</strong> Review our{' '}
            <Link href="/privacy-policy">Privacy Policy</Link>,{' '}
            <Link href="/terms">Terms of Service</Link>, and{' '}
            <Link href="/refund-policy">Cancellation &amp; Refund Policy</Link>.
          </li>
        </ul>
      </section>
    </LegalShell>
  );
}
