import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/LegalShell';
import { SUPPORT_EMAIL } from '@/data/landingData';

export const metadata: Metadata = {
  title: 'Cancellation & Refund Policy — BOL PAISA',
  description:
    'Subscription cancellation, 1-day ₹0 trial, UPI AutoPay mandate revocation, and Razorpay refund eligibility for BOL PAISA.',
};

const EFFECTIVE_DATE = 'December 14, 2026';

export default function RefundPolicyPage() {
  return (
    <LegalShell
      activePage="refund-policy"
      kicker="BILLING & RAZORPAY COMPLIANCE"
      title="Cancellation &amp; Refund Policy"
      meta={
        <>
          Application: <strong>BOL PAISA</strong> (<code>in.bolpaisa.app</code>) · Effective
          Date: <strong>{EFFECTIVE_DATE}</strong>
        </>
      }
      intro="BOL PAISA offers transparent subscription billing powered by Razorpay with no hardware rental lock-ins. This policy explains how trial periods, AutoPay cancellations, and refunds work."
    >
      <section className="legal-section">
        <h2>1. 1-Day ₹0 Trial</h2>
        <p>
          Every new merchant shop receives a 24-hour free trial at ₹0 before paid billing is
          required. If you choose not to upgrade or authorize AutoPay, your account transitions
          to an expired state without automatic surprise charges.
        </p>
      </section>

      <section className="legal-section">
        <h2>2. Cancelling Recurring AutoPay</h2>
        <ul>
          <li>
            You may cancel your recurring plan or pause your UPI AutoPay mandate in one tap at
            any time inside the BOL PAISA app under <strong>Settings → Subscription &amp;
            Plans</strong>, or directly inside your UPI app&apos;s AutoPay / Mandate section.
          </li>
          <li>
            When cancelled, you retain full paid access through the remainder of your current
            billing period, and no subsequent renewal debits will be attempted.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>3. Refund Eligibility &amp; Processing Timeline</h2>
        <ul>
          <li>
            <strong>Non-Refundable Active Cycles:</strong> Completed subscription charges
            (Monthly ₹79, Quarterly ₹199, or Annual ₹599) are generally non-refundable once the
            billing cycle has started.
          </li>
          <li>
            <strong>Eligible Refunds (Duplicate / Erroneous Charges):</strong> If you are billed
            twice for the same cycle, charged after a confirmed cancellation, or charged due to
            a verified technical billing failure, we will issue a full 100% refund of the
            erroneous amount.
          </li>
          <li>
            <strong>Refund Processing SLA:</strong> Approved refunds are initiated within{' '}
            <strong>5–7 business days</strong> back to your original UPI account, card, or bank
            source via Razorpay.
          </li>
        </ul>
      </section>

      <section className="legal-section">
        <h2>4. Request Billing Help</h2>
        <p>
          To report a duplicate debit or request refund review, email{' '}
          <a href={`mailto:${SUPPORT_EMAIL}?subject=Billing%20%2F%20Refund%20Support%20-%20BOL%20PAISA`}>
            {SUPPORT_EMAIL}
          </a>{' '}
          with your registered mobile number and Razorpay Payment/Subscription ID, or reach us via{' '}
          <Link href="/contact">Contact &amp; Support</Link>.
        </p>
      </section>
    </LegalShell>
  );
}
