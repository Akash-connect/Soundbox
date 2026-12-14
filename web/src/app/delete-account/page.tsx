import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/LegalShell';
import { DeleteAccountForm } from '@/components/DeleteAccountForm';
import { SUPPORT_EMAIL } from '@/data/landingData';

export const metadata: Metadata = {
  title: 'Account & Data Deletion — BOL PAISA',
  description:
    'Request permanent deletion of your BOL PAISA (in.bolpaisa.app) merchant account, counter devices, FCM push tokens, and transaction history.',
};

export default function DeleteAccountPage() {
  return (
    <LegalShell
      activePage="delete-account"
      kicker="GOOGLE PLAY DATA SAFETY"
      title="Account &amp; Data Deletion"
      meta={
        <>
          Application: <strong>BOL PAISA</strong> (<code>in.bolpaisa.app</code>) · SLA:{' '}
          <strong>Within 7 business days</strong>
        </>
      }
      intro="Merchants using BOL PAISA can revoke paired counter devices directly inside the app or request permanent deletion of their merchant account and synced payment history using the verified form below—even if the app is no longer installed on your phone."
    >
      <section className="legal-section">
        <h2>1. What Data Is Deleted vs. Retained</h2>
        <ul>
          <li>
            <strong>Deleted upon Full Account Deletion:</strong> Merchant profile (business
            name, UPI VPA, owner mobile number, pairing code, password/PIN hash), all
            registered owner &amp; cashier device sessions, Firebase Cloud Messaging (FCM) push
            tokens, and synced UPI payment ledger entries.
          </li>
          <li>
            <strong>Deleted upon Ledger-Only Request:</strong> Synced transaction history and
            FCM push tokens are erased while preserving your active account and subscription
            access.
          </li>
          <li>
            <strong>Statutory / Payment Gateway Exceptions:</strong> Completed Razorpay payment
            and subscription invoice records required under Indian tax, GST, or banking audit
            regulations may be retained strictly for statutory compliance periods and are never
            used for marketing.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>2. Immediate Self-Service Actions Inside the App</h2>
        <ul>
          <li>
            <strong>Cancel AutoPay Subscription:</strong> Open <strong>Settings →
            Subscription &amp; Plans</strong> and cancel AutoPay before your renewal window.
          </li>
          <li>
            <strong>Disconnect Cashier Counter Phones:</strong> Open <strong>Settings →
            Connected Cashier Devices</strong> and tap <strong>Revoke</strong> to terminate
            access immediately.
          </li>
          <li>
            <strong>Clear Local App Data:</strong> Tap <strong>Sign Out</strong> in Settings or
            uninstall BOL PAISA from Android Settings.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>3. Submit Web Deletion Request</h2>
        <p style={{ marginBottom: 14 }}>
          Complete the form below to submit an account or data deletion request directly to our
          operations team without reinstalling the app:
        </p>
        <DeleteAccountForm />
      </section>

      <section className="legal-section">
        <h2>4. Email Alternative</h2>
        <p>
          You can also request permanent deletion by sending an email from your registered
          address to{' '}
          <a href={`mailto:${SUPPORT_EMAIL}?subject=Account%20Deletion%20-%20BOL%20PAISA`}>
            {SUPPORT_EMAIL}
          </a>{' '}
          mentioning your registered 10-digit mobile number and Shop UPI ID. Review our{' '}
          <Link href="/privacy-policy">Privacy Policy</Link> for full data practices.
        </p>
      </section>
    </LegalShell>
  );
}
