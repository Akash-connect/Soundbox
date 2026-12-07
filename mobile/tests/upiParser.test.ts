import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseUpiNotification,
  buildUpiQrUri,
  parseUpiQrUri,
} from '../src/utils/upiParser.ts';
import { buildAnnouncementText } from '../src/utils/voiceTemplates.ts';

test('parses PhonePe Business credit notification with commas and UTR', () => {
  const parsed = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'Payment Received',
    body: 'Received Rs. 1,250.50 from Priya Nair via UPI. UTR 412398765432',
  });
  assert.equal(parsed.isPaymentCredit, true);
  assert.equal(parsed.amount, 1250.5);
  assert.equal(parsed.payerName, 'Priya Nair');
  assert.equal(parsed.appName, 'PhonePe');
  assert.equal(parsed.utr, '412398765432');
});

test('parses Google Pay credit notification', () => {
  const parsed = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Rahul Sharma paid you ₹500',
    body: 'Credited to your bank account',
  });
  assert.equal(parsed.isPaymentCredit, true);
  assert.equal(parsed.amount, 500);
  assert.equal(parsed.payerName, 'Rahul Sharma');
  assert.equal(parsed.appName, 'Google Pay');
});

test('ignores outgoing debit and failed notifications', () => {
  const debit = parseUpiNotification({
    packageName: 'com.phonepe.app',
    title: 'Paid ₹200 to Swiggy',
    body: 'Debited from HDFC Bank',
  });
  assert.equal(debit.isPaymentCredit, false);

  const failed = parseUpiNotification({
    packageName: 'net.one97.paytm',
    title: 'Payment of ₹100 failed',
    body: 'Declined by bank',
  });
  assert.equal(failed.isPaymentCredit, false);
});

test('parses Indian Bank SMS credit notification and ignores OTP SMS', () => {
  const bankSms = parseUpiNotification({
    packageName: 'com.google.android.apps.messaging',
    title: 'HDFC Bank',
    body: 'Your A/c XX4812 is credited with INR 750.00 on 04-12-26 via UPI/CR/433912345678',
  });
  assert.equal(bankSms.isPaymentCredit, true);
  assert.equal(bankSms.amount, 750);
  assert.equal(bankSms.appName, 'Bank SMS');
  assert.equal(bankSms.utr, '433912345678');

  const otpSms = parseUpiNotification({
    packageName: 'com.google.android.apps.messaging',
    title: 'HDFC Bank',
    body: '458912 is your OTP for transaction of Rs. 500. Do not share.',
  });
  assert.equal(otpSms.isPaymentCredit, false);
});

test('supports universal UPI apps (CRED, Amazon Pay, WhatsApp Pay) and rejects chat messages', () => {
  const cred = parseUpiNotification({
    packageName: 'com.dreamplug.androidapp',
    title: 'CRED UPI',
    body: 'Received ₹450 from Aman Verma via UPI. UTR 500123456789',
  });
  assert.equal(cred.isPaymentCredit, true);
  assert.equal(cred.appName, 'CRED');
  assert.equal(cred.amount, 450);

  const amazon = parseUpiNotification({
    packageName: 'in.amazon.mShop.android.shopping',
    title: 'Amazon Pay',
    body: 'Riya Kapoor paid you Rs. 199 via UPI',
  });
  assert.equal(amazon.isPaymentCredit, true);
  assert.equal(amazon.appName, 'Amazon Pay');

  const chat = parseUpiNotification({
    packageName: 'com.whatsapp',
    title: 'Amit',
    body: 'Hey, I received your photo and sent the file!',
  });
  assert.equal(chat.isPaymentCredit, false);
});

test('imports existing universal upi://pay QR links', () => {
  const imported = parseUpiQrUri(
    'upi://pay?pa=annapurna@okhdfcbank&pn=Annapurna%20Mart&mc=5411&cu=INR'
  );
  assert.ok(imported);
  assert.equal(imported.vpa, 'annapurna@okhdfcbank');
  assert.equal(imported.businessName, 'Annapurna Mart');
});

test('builds valid NPCI UPI QR string', () => {
  const uri = buildUpiQrUri({
    vpa: 'lakshmistore@ybl',
    businessName: 'Sri Lakshmi Store',
    merchantCode: '5411',
    amount: 250,
  });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=lakshmistore%40ybl'));
  assert.ok(uri.includes('pn=Sri%20Lakshmi%20Store'));
  assert.ok(uri.includes('am=250.00'));
  assert.ok(uri.includes('cu=INR'));

  const preserved = buildUpiQrUri({
    vpa: 'realshop@okaxis',
    businessName: 'Real Shop',
    rawQrUri: 'upi://pay?pa=realshop@okaxis&pn=Real%20Shop&mode=02&orgid=159002&sign=ABC+123==',
  });
  assert.equal(
    preserved,
    'upi://pay?pa=realshop@okaxis&pn=Real%20Shop&mode=02&orgid=159002&sign=ABC+123=='
  );

  const preservedWithAmt = buildUpiQrUri({
    vpa: 'realshop@okaxis',
    businessName: 'Real Shop',
    rawQrUri: 'upi://pay?pa=realshop@okaxis&pn=Real%20Shop&mode=02&orgid=159002&sign=ABC',
    amount: 99,
  });
  assert.ok(preservedWithAmt.includes('mode=02'));
  assert.ok(preservedWithAmt.includes('orgid=159002'));
  assert.ok(preservedWithAmt.includes('am=99.00'));
});

test('parses additional real Indian UPI & Bank SMS formats and rejects credit card debits', () => {
  const sentToYou = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Google Pay',
    body: 'Rahul Sharma sent ₹100 to you',
  });
  assert.equal(sentToYou.isPaymentCredit, true);
  assert.equal(sentToYou.amount, 100);

  const directPaid = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Google Pay',
    body: 'Akash Jadhav paid ₹75',
  });
  assert.equal(directPaid.isPaymentCredit, true);
  assert.equal(directPaid.amount, 75);

  const youGot = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'You got ₹50!',
    body: 'Priya Sharma',
  });
  assert.equal(youGot.isPaymentCredit, true);
  assert.equal(youGot.amount, 50);

  const businessShort = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'New payment ₹320.00',
    body: 'Paytm UPI • Quick checkout',
  });
  assert.equal(businessShort.isPaymentCredit, true);
  assert.equal(businessShort.amount, 320);

  const hindiDevanagari = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'PhonePe Business',
    body: '₹200 प्राप्त हुए',
  });
  assert.equal(hindiDevanagari.isPaymentCredit, true);
  assert.equal(hindiDevanagari.amount, 200);

  const paymentOfFrom = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'PhonePe Business',
    body: 'Payment of ₹250 from Priya Nair',
  });
  assert.equal(paymentOfFrom.isPaymentCredit, true);
  assert.equal(paymentOfFrom.amount, 250);
  assert.equal(paymentOfFrom.payerName, 'Priya Nair');

  const shortKnownUpi = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.merchant',
    title: '₹150.00',
    body: 'From Amit Verma',
  });
  assert.equal(shortKnownUpi.isPaymentCredit, true);
  assert.equal(shortKnownUpi.amount, 150);

  const bankAcctSms = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'VK-SBIUPI',
    body: 'Dear UPI user Acct X1234 credited by INR. 100.0 on date 04Dec26 Refno 633912345678',
  });
  assert.equal(bankAcctSms.isPaymentCredit, true);
  assert.equal(bankAcctSms.appName, 'Bank SMS');
  assert.equal(bankAcctSms.amount, 100);
  assert.equal(bankAcctSms.utr, '633912345678');

  const creditCardDebit = parseUpiNotification({
    packageName: 'com.google.android.apps.messaging',
    title: 'HDFC Bank',
    body: 'Your HDFC Credit Card XX1234 is debited for INR 500.00 at Amazon.',
  });
  assert.equal(creditCardDebit.isPaymentCredit, false);
});

test('builds localized English and Hindi soundbox announcements', () => {
  const en = buildAnnouncementText({
    amount: 500,
    appName: 'PhonePe',
    language: 'en-IN',
    announceAppName: true,
  });
  assert.equal(en, 'Received 500 rupees on PhonePe');

  const enPaise = buildAnnouncementText({
    amount: 125.5,
    appName: 'Google Pay',
    language: 'en-IN',
    announceAppName: true,
  });
  assert.equal(enPaise, 'Received 125 rupees and 50 paise on Google Pay');

  const hi = buildAnnouncementText({
    amount: 500,
    appName: 'PhonePe',
    language: 'hi-IN',
    announceAppName: true,
  });
  assert.equal(hi, 'PhonePe पर 500 रुपये प्राप्त हुए');
});
