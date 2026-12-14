import type { Metadata } from 'next';
import React from 'react';
import '@/styles/admin.css';

export const metadata: Metadata = {
  title: 'Admin Console — BOL PAISA',
  description: 'Merchant subscriptions, Razorpay AutoPay mandates, counter devices, and UPI telemetry.',
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
