import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/LegalShell';
import { SUPPORT_EMAIL } from '@/data/landingData';

export const metadata: Metadata = {
  title: 'Privacy Policy — BOL PAISA',
  description:
    'Google Play Console & User Privacy Policy for BOL PAISA (in.bolpaisa.app): notification parsing, UPI ledger sync, Razorpay AutoPay, permissions, and data deletion.',
};

const EFFECTIVE_DATE = 'December 14, 2026';

export default function PrivacyPolicyPage() {
  return (
    <LegalShell
      activePage="privacy-policy"
      kicker="GOOGLE PLAY CONSOLE PRIVACY DISCLOSURE"
      title="Privacy Policy"
      meta={
        <>
          Application: <strong>BOL PAISA</strong> (<code>in.bolpaisa.app</code>) · Effective
          Date: <strong>{EFFECTIVE_DATE}</strong>
        </>
      }
      intro="BOL PAISA (“we”, “our”, or “us”) provides a pocket UPI voice soundbox and multi-cashier counter ledger for Indian merchants. This Privacy Policy explains what information the BOL PAISA mobile app and web services access, why sensitive Android permissions are requested, and how you control or delete your data."
    >
      <section className="legal-section">
        <h2>1. Information We Collect</h2>
        <ul>
          <li>
            <strong>Merchant &amp; Counter Account Details:</strong> Shop name, merchant UPI ID
            (VPA), owner 10-digit mobile number, cashier 10-digit mobile number (when pairing a
            counter phone), 6-character pairing code, and preferred voice announcement language.
          </li>
          <li>
            <strong>Payment Alert Metadata:</strong> When Soundbox alerts are active, we process
            incoming payment credit attributes—amount, sender label, UPI app source (e.g.,
            PhonePe, Google Pay, Paytm, BHIM), UTR/reference ID (for deduplication), and
            timestamp—to speak payments aloud and display your shop ledger across authorized
            counter phones.
          </li>
          <li>
            <strong>Device &amp; Sync Identifiers:</strong> Device model name, installation ID,
            role (<code>owner</code> or <code>cashier</code>), and Firebase Cloud Messaging
            (FCM) push token solely to deliver real-time payment alerts and let shop owners
            revoke lost or old counter phones.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>2. Android Permissions &amp; Sensitive Data Usage</h2>
        <p>
          BOL PAISA requests only the permissions required to operate counter voice announcements
          reliably:
        </p>
        <ul>
          <li>
            <strong>Notification Access (<code>NotificationListenerService</code>):</strong>{' '}
            Used exclusively in read-only mode to detect incoming UPI payment credit
            notifications from payment apps. Personal chats, emails, OTP codes, and
            non-payment notifications are ignored locally on your device and are never uploaded
            or stored.
          </li>
          <li>
            <strong>SMS Access (Optional Bank SMS Backup):</strong> Only if explicitly enabled
            by the shop owner as a fallback when Android hides notification text on locked
            screens. Used solely to parse credit confirmation alerts from banks; personal
            messages and contacts are never accessed or collected.
          </li>
          <li>
            <strong>Camera &amp; Photo Library:</strong> Used strictly when you scan or select
            your own shop UPI QR code image to configure your receiving VPA.
          </li>
          <li>
            <strong>Audio, Media Playback &amp; Foreground Service:</strong> Used to speak
            payment amounts aloud at counter volume and keep voice playback active while your
            phone screen is off. BOL PAISA does not record microphone audio or upload voice
            recordings.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>3. What We Never Collect</h2>
        <p>
          BOL PAISA never asks for or stores bank login usernames, internet banking passwords,
          UPI PINs, debit/credit card details, or Aadhaar/PAN KYC documents.
        </p>
      </section>

      <section className="legal-section">
        <h2>4. Payments, Webhooks &amp; Third-Party Services</h2>
        <ul>
          <li>
            <strong>Razorpay Subscription Billing:</strong> App subscriptions and UPI AutoPay
            mandates are processed by Razorpay under PCI-DSS security standards. BOL PAISA
            stores only subscription plan status, mandate status, and Razorpay
            subscription/invoice reference IDs.
          </li>
          <li>
            <strong>Cloud Messaging &amp; Real-Time Sync:</strong> Google Firebase Cloud
            Messaging (FCM) and encrypted HTTPS/WebSocket channels are used strictly to route
            counter alerts to your paired devices.
          </li>
          <li>
            <strong>No Sale of Data &amp; No Advertising SDKs:</strong> We do not sell, rent,
            or share merchant, cashier, or transaction data with third-party ad networks, data
            brokers, or credit-scoring agencies.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>5. Data Security, Retention &amp; Deletion Rights</h2>
        <p>
          All communication between the mobile app and backend servers uses TLS/HTTPS
          encryption, device-scoped JWT tokens, and owner-controlled device revocation.
        </p>
        <p>
          We retain merchant, device, and ledger records only while your account remains active.
          You can revoke any linked device directly in mobile <strong>Settings</strong>, sign
          out to wipe local app storage, or request permanent account/data deletion using our{' '}
          <Link href="/delete-account">Account &amp; Data Deletion page</Link> or by emailing{' '}
          <a href={`mailto:${SUPPORT_EMAIL}?subject=BOL%20PAISA%20Data%20Deletion%20Request`}>
            {SUPPORT_EMAIL}
          </a>
          . Verified deletion requests are completed within 7 business days.
        </p>
      </section>

      <section className="legal-section">
        <h2>6. Children&apos;s Privacy</h2>
        <p>
          BOL PAISA is designed strictly for commercial shop counters and business merchants. It
          is not directed at children under 13 (or under the applicable age of consent in your
          jurisdiction), and we do not knowingly collect data from minors.
        </p>
      </section>

      <section className="legal-section">
        <h2>7. Changes to This Policy &amp; Contact</h2>
        <p>
          We may update this Privacy Policy as features or regulatory requirements evolve.
          Updates take effect when published on this page with a revised effective date. For
          privacy questions, compliance verification, or data deletion requests, contact{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or visit our{' '}
          <Link href="/contact">Contact &amp; Support page</Link>.
        </p>
      </section>
    </LegalShell>
  );
}
