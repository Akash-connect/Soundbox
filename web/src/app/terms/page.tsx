import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/LegalShell';
import { SUPPORT_EMAIL } from '@/data/landingData';

export const metadata: Metadata = {
  title: 'Terms of Service — BOL PAISA',
  description:
    'Terms of Service for BOL PAISA (in.bolpaisa.app): 1-day ₹0 trial, Razorpay recurring subscriptions, counter syncing, acceptable use, and liability.',
};

const EFFECTIVE_DATE = 'December 14, 2026';

export default function TermsPage() {
  return (
    <LegalShell
      activePage="terms"
      kicker="MERCHANT SERVICE AGREEMENT"
      title="Terms of Service"
      meta={
        <>
          Application: <strong>BOL PAISA</strong> (<code>in.bolpaisa.app</code>) · Effective
          Date: <strong>{EFFECTIVE_DATE}</strong>
        </>
      }
      intro="These Terms of Service govern your use of the BOL PAISA mobile application, web console, and related synchronization services. By creating a shop account, linking a UPI QR code, or pairing a cashier device, you agree to these terms."
    >
      <section className="legal-section">
        <h2>1. Service Overview &amp; Merchant Responsibility</h2>
        <p>
          BOL PAISA converts incoming UPI payment notifications and paired counter messages into
          spoken audio alerts and an operational ledger. BOL PAISA is a notification-relay and
          counter-utility app—it is not a bank, payment aggregator, or UPI PSP. Merchants remain
          solely responsible for verifying actual settlement in their bank or merchant PSP app
          before releasing high-value goods.
        </p>
      </section>

      <section className="legal-section">
        <h2>2. Account Registration &amp; Multi-Cashier Access</h2>
        <ul>
          <li>
            You must provide accurate shop contact information and only pair UPI VPAs or
            QR codes that belong to your business or that you are authorized to monitor.
          </li>
          <li>
            Shop owners are responsible for safeguarding their Shop Admin credentials, Owner
            PIN, and 6-character pairing code, and for promptly revoking lost or former
            cashier phones via <strong>Settings</strong>.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>3. 1-Day Trial &amp; Paid Subscriptions</h2>
        <ul>
          <li>
            New merchant accounts begin with a <strong>1-day ₹0 trial</strong>. Once the
            24-hour trial ends, continued access to voice alerts and cashier sync requires an
            active paid plan: Monthly Pro (₹79/month), Quarterly Saver (₹199/3 months), or
            Annual Pro (₹599/year).
          </li>
          <li>
            Subscriptions and UPI AutoPay mandates are billed via Razorpay. Unless cancelled in
            advance, recurring plans automatically renew at the end of each billing cycle.
            See our <Link href="/refund-policy">Cancellation &amp; Refund Policy</Link> for
            details.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>4. Acceptable Use</h2>
        <p>
          You agree not to reverse-engineer the app or backend APIs, spoof fake payment
          notifications, bypass subscription/trial enforcement, or interfere with other
          merchants&apos; WebSocket channels. Violations may result in immediate account
          suspension or device revocation.
        </p>
      </section>

      <section className="legal-section">
        <h2>5. Availability &amp; Limitation of Liability</h2>
        <p>
          Android OS battery optimization, DND rules, third-party notification formats, or
          mobile network interruptions can delay notifications beyond our control. To the
          maximum extent permitted by applicable Indian law, BOL PAISA is provided &ldquo;as
          is&rdquo; and our aggregate liability for any claim shall not exceed the subscription
          fees paid by you during the preceding 3 months.
        </p>
      </section>

      <section className="legal-section">
        <h2>6. Governing Law &amp; Contact</h2>
        <p>
          These Terms are governed by the laws of India. For questions regarding these Terms,
          contact <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or visit our{' '}
          <Link href="/contact">Contact &amp; Support page</Link>.
        </p>
      </section>
    </LegalShell>
  );
}
