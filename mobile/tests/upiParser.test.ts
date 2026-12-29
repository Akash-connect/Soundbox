import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseUpiNotification,
  buildUpiQrUri,
  parseUpiQrUri,
  inferQrProviderFromVpa,
  isNearDuplicatePayment,
  dedupeTransactionsList,
  matchPaymentToSavedQr,
  extractMentionedAccountLast4Set,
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
  assert.equal(bankSms.appName, 'HDFC Bank');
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

test('infers receiving UPI app provider from VPA handle and prefix', () => {
  const pp = inferQrProviderFromVpa('lakshmi@ybl');
  assert.equal(pp.label, 'PhonePe');
  assert.ok(pp.packages.includes('com.phonepe.app.business'));

  const gpayBiz = inferQrProviderFromVpa('shop@okbizaxis');
  assert.equal(gpayBiz.label, 'Google Pay for Business');
  assert.ok(gpayBiz.packages.includes('com.google.android.apps.nbu.paisa.merchant'));

  const paytmQr = inferQrProviderFromVpa('paytmqr28100505@ptys');
  assert.equal(paytmQr.label, 'Paytm Business');
  assert.ok(paytmQr.packages.includes('com.paytm.business'));

  const bharatPe = inferQrProviderFromVpa('bharatpe.90012345@yesbank');
  assert.equal(bharatPe.label, 'BharatPe');
  assert.ok(bharatPe.packages.includes('com.bharatpe.merchant'));
});

test('parses real Indian UPI QRs including EMVCo BharatQR TLV, HTTPS wrapper, and plain VPA', () => {
  // EMVCo TLV: tag 26 subtag 01 has myshop@okicici, tag 52 MCC 5411, tag 59 name Royal Store
  const subTag00 = '0010A000000524';
  const vpaStr = 'myshop@okicici';
  const subTag01 = `01${String(vpaStr.length).padStart(2, '0')}${vpaStr}`;
  const tag26Val = `${subTag00}${subTag01}`;
  const tag26 = `26${String(tag26Val.length).padStart(2, '0')}${tag26Val}`;
  const tag52 = '52045411';
  const name = 'Royal Store';
  const tag59 = `59${String(name.length).padStart(2, '0')}${name}`;
  const bharatQr = `000201010211${tag26}${tag52}${tag59}6304ABCD`;

  const parsedEmv = parseUpiQrUri(bharatQr);
  assert.ok(parsedEmv);
  assert.equal(parsedEmv.vpa, 'myshop@okicici');
  assert.equal(parsedEmv.businessName, 'Royal Store');
  assert.equal(parsedEmv.merchantCode, '5411');

  const wrappedHttps = parseUpiQrUri('https://example.com/pay?pa=cafe@ybl&pn=Cafe%20Hub&mc=5812');
  assert.ok(wrappedHttps);
  assert.equal(wrappedHttps.vpa, 'cafe@ybl');
  assert.equal(wrappedHttps.businessName, 'Cafe Hub');

  const plainVpa = parseUpiQrUri('9876543210@paytm');
  assert.ok(plainVpa);
  assert.equal(plainVpa.vpa, '9876543210@paytm');
});

test('deduplicates companion UPI push + Bank SMS notifications without collapsing distinct real payments', () => {
  const t0 = Date.now();
  const pushTx = {
    id: 'ntf_1',
    amount: 250,
    payerName: 'Rohan',
    appName: 'PhonePe',
    source: 'android-listener',
    utr: 'NTF1796725001',
    createdAt: new Date(t0).toISOString(),
  };
  const jsDupTx = {
    id: 'ntf_2',
    amount: 250,
    payerName: 'Rohan',
    appName: 'PhonePe',
    source: 'android-listener',
    utr: 'NTF1796725099',
    createdAt: new Date(t0 + 500).toISOString(),
  };
  const smsCompanionTx = {
    id: 'tx_sms_1',
    amount: 250,
    payerName: 'Customer',
    appName: 'Bank SMS',
    source: 'android-listener',
    utr: '612345678901',
    createdAt: new Date(t0 + 15_000).toISOString(),
  };

  assert.equal(isNearDuplicatePayment(pushTx, jsDupTx), true);
  assert.equal(isNearDuplicatePayment(pushTx, smsCompanionTx), true);

  // Two distinct ₹100 payments with distinct explicit UTRs must BOTH remain
  const real1 = {
    id: 'tx_r1',
    amount: 100,
    payerName: 'Customer',
    appName: 'PhonePe',
    source: 'android-listener',
    utr: '700000000001',
    createdAt: new Date(t0 + 20_000).toISOString(),
  };
  const real2 = {
    id: 'tx_r2',
    amount: 100,
    payerName: 'Customer',
    appName: 'PhonePe',
    source: 'android-listener',
    utr: '700000000002',
    createdAt: new Date(t0 + 24_000).toISOString(),
  };
  assert.equal(isNearDuplicatePayment(real1, real2), false);

  const deduped = dedupeTransactionsList([pushTx, jsDupTx, smsCompanionTx, real1, real2]);
  assert.equal(deduped.length, 3);
});

test('extracts real customer sender names across UPI notifications and Bank SMS formats', async () => {
  const { resolveSenderDisplayName } = await import('../src/utils/upiParser.ts');

  const gpayTitleApp = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.merchant',
    title: 'Google Pay',
    body: 'Rohan Kumar paid you ₹500',
  });
  assert.equal(gpayTitleApp.payerName, 'Rohan Kumar');

  const gpayTitleSender = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.user',
    title: 'Rahul Verma',
    body: 'Paid you ₹300.00',
  });
  assert.equal(gpayTitleSender.payerName, 'Rahul Verma');

  const phonePeParen = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'Money Received!',
    body: '₹250 received from RAJESH KUMAR (rajesh@ybl) | Txn ID: T123456789012',
  });
  assert.equal(phonePeParen.payerName, 'Rajesh Kumar');

  const paytmPaidByColon = parseUpiNotification({
    packageName: 'com.paytm.business',
    title: 'Paytm for Business',
    body: 'Payment of ₹450 received. Paid by: ANIL SHARMA',
  });
  assert.equal(paytmPaidByColon.payerName, 'Anil Sharma');

  const sbiByUpiFrom = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'VK-SBIUPI',
    body: 'Dear UPI user A/C X1234 credited by INR 100.0 on date 04Dec26 by UPI from KIRAN DESAI Refno 633912345678',
  });
  assert.equal(sbiByUpiFrom.payerName, 'Kiran Desai');

  const hdfcVpa = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'AD-HDFCBK',
    body: 'Credit Alert! Rs.500.00 credited to HDFC Bank A/c XX1234 on 09-12-26 from VPA suresh.gupta@okicici (UPI 634012345678)',
  });
  assert.equal(hdfcVpa.payerName, 'Suresh Gupta');

  const slashBankSms = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'AX-AXISBK',
    body: 'INR 750.00 credited to A/c XX5678 on 09-12-26. Info: UPI/P2M/634012345678/MEERA JOSHI/HDFC',
  });
  assert.equal(slashBankSms.payerName, 'Meera Joshi');

  const hindiDevanagari = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'PhonePe Business',
    body: 'फ़ोनपे पर दीपक शर्मा से ₹500 प्राप्त हुए',
  });
  assert.equal(hindiDevanagari.payerName, 'दीपक शर्मा');

  // Recovers real sender name for previously-ingested 'Customer' records using rawText / payerVpa
  assert.equal(
    resolveSenderDisplayName({
      payerName: 'Customer',
      rawText: 'Google Pay - Neha Patel paid you ₹200',
    }),
    'Neha Patel'
  );
  assert.equal(
    resolveSenderDisplayName({
      payerName: 'Customer',
      payerVpa: 'anita.verma@okaxis',
    }),
    'Anita Verma'
  );
});

test('strictly rejects promotional offers, cashback, loans, scratch cards, collect requests, and summaries', () => {
  const rejectedSamples = [
    // Merchant app business loans & promos (previously bypassed via MERCHANT_BUSINESS_PACKAGES)
    {
      packageName: 'com.paytm.business',
      title: 'Paytm for Business',
      body: 'Get instant business loan up to ₹5,00,000 at low interest rates!',
    },
    {
      packageName: 'com.phonepe.app.business',
      title: 'PhonePe Business',
      body: 'Upgrade to PhonePe Soundbox plan at just ₹1 today!',
    },
    {
      packageName: 'com.bharatpe.merchant',
      title: 'BharatPe',
      body: '₹12,450 settled to your bank account',
    },
    {
      packageName: 'com.phonepe.app.business',
      title: 'Daily Collection Summary',
      body: "Today's total collection: ₹8,500 received from 19 payments",
    },
    // Cashback, scratch cards, vouchers, rewards
    {
      packageName: 'net.one97.paytm',
      title: 'Paytm',
      body: 'Congratulations! You received ₹100 cashback offer on electricity bill',
    },
    {
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'You got a scratch card worth up to ₹1,000!',
      body: 'Tap to scratch & win reward',
    },
    {
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Google Pay',
      body: 'You got ₹50 cashback for paying Ramesh',
    },
    {
      packageName: 'com.dreamplug.androidapp',
      title: 'CRED',
      body: 'You received ₹250 cashback reward! Claim now',
    },
    {
      packageName: 'in.amazon.mShop.android.shopping',
      title: 'Amazon Pay',
      body: 'Save ₹500 on headphones from Boat today',
    },
    {
      packageName: 'in.amazon.mShop.android.shopping',
      title: 'Amazon Pay',
      body: 'Flat ₹200 cashback credited on your order!',
    },
    {
      packageName: 'com.flipkart.android',
      title: 'Flipkart',
      body: 'Order confirmed: Received order worth ₹1,999. Out for delivery',
    },
    // Collect requests & payment requests (even when phrased with "received")
    {
      packageName: 'com.phonepe.app',
      title: 'Collect Request Received',
      body: 'Collect request of ₹2,000 received from Unknown Caller. Tap to pay',
    },
    {
      packageName: 'com.google.android.apps.nbu.paisa.user',
      title: 'Google Pay',
      body: 'Rahul requested ₹500 from you',
    },
    // Failed / reversal / mandate / wallet self-load
    {
      packageName: 'net.one97.paytm',
      title: 'Paytm',
      body: 'Payment of ₹500 failed. If debited, ₹500 will be credited back in 3-5 working days.',
    },
    {
      packageName: 'com.phonepe.app',
      title: 'PhonePe',
      body: 'Autopay mandate added for ₹599 with Jio',
    },
    {
      packageName: 'net.one97.paytm',
      title: 'Paytm Wallet',
      body: '₹1,000 added to your Paytm Wallet from HDFC Bank',
    },
    // Promotional SMS, loan SMS, phishing URLs, credit card alerts
    {
      packageName: 'sms.bank',
      title: 'AX-HDFCBK-P',
      body: 'Rs. 1,000 bonus credited to your account today!',
    },
    {
      packageName: 'sms.bank',
      title: 'AD-HDFCBK',
      body: 'Pre-approved Personal Loan up to Rs. 5,00,000 credited in 10 seconds! Apply now: https://bit.ly/demo',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'HDFC Bank',
      body: 'HDFC Credit Card Alert: Rs. 500 reward points credited on statement',
    },
    // WhatsApp casual chat mentioning money
    {
      packageName: 'com.whatsapp',
      title: 'Amit',
      body: 'Bhai I received ₹500 from client just now',
    },
    // Hindi promo
    {
      packageName: 'com.phonepe.app',
      title: 'PhonePe',
      body: 'बधाई हो! ₹500 तक का कैशबैक ऑफर प्राप्त करें',
    },
  ];

  for (const sample of rejectedSamples) {
    const parsed = parseUpiNotification(sample);
    assert.equal(
      parsed.isPaymentCredit,
      false,
      `Expected false for non-credit sample (${sample.title} | ${sample.body}), got true (reason=${parsed.reason})`
    );
  }
});

test('preserves genuine customer credits and bank credit SMS even with remark/disclaimer variants', () => {
  const sbiWithQuestion = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'VK-SBIUPI',
    body: 'Dear UPI user, A/C *X9115 credited by 2500.0 on date 16Dec26 trf from rahul@ybl Refno 632145789612. If not u? call 1800111109.',
  });
  assert.equal(sbiWithQuestion.isPaymentCredit, true);
  assert.equal(sbiWithQuestion.amount, 2500);

  const bankDeposit = parseUpiNotification({
    packageName: 'sms.bank',
    title: 'AD-HDFCBK-S',
    body: 'INR 5,000.00 deposited in your HDFC Bank A/c XX1234 on 16-12-26. Avl Bal INR 30,000.00',
  });
  assert.equal(bankDeposit.isPaymentCredit, true);
  assert.equal(bankDeposit.amount, 5000);

  const rechargeShopPayment = parseUpiNotification({
    packageName: 'com.google.android.apps.nbu.paisa.merchant',
    title: 'Google Pay for Business',
    body: 'Suresh paid you ₹299',
  });
  assert.equal(rechargeShopPayment.isPaymentCredit, true);
  assert.equal(rechargeShopPayment.amount, 299);
});

test('routes admin notifications accurately across multiple Saved QRs for assigned cashiers', () => {
  const qrs = [
    {
      id: 'qr1',
      merchantId: 'm_counter1',
      vpa: 'shop1@ybl',
      businessName: 'Kirana Counter 1',
      branchNote: 'Counter 1',
    },
    {
      id: 'qr2',
      merchantId: 'm_counter2',
      vpa: 'shop2@ptyes',
      businessName: 'Bakery Desk',
      branchNote: 'Counter 2',
    },
    {
      id: 'qr3',
      merchantId: 'm_counter3',
      vpa: 'shop3@okicici',
      businessName: 'Cash Billing',
      branchNote: 'Counter 12',
    },
  ];

  // 1. Exact receiver VPA match (never confuses payerVpa with receiver VPA)
  const byReceiverVpa = matchPaymentToSavedQr(
    {
      packageName: 'com.phonepe.app.business',
      rawText: 'Received ₹250 from rahul@okaxis to shop2@ptyes',
      payerVpa: 'rahul@okaxis',
      appName: 'Google Pay',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byReceiverVpa?.merchantId, 'm_counter2');

  // 2. Branch Note / remark match (longest wins: "Counter 12" over "Counter 1")
  const byBranchNote = matchPaymentToSavedQr(
    {
      packageName: 'com.phonepe.app.business',
      rawText: 'Received ₹600 from customer@ybl Remarks: Counter 12 payment',
      payerVpa: 'customer@ybl',
      appName: 'PhonePe',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byBranchNote?.merchantId, 'm_counter3');

  // 3. Unique Business Name match
  const byBizName = matchPaymentToSavedQr(
    {
      packageName: 'com.phonepe.app.business',
      rawText: 'Received ₹150 at Bakery Desk from Aman',
      appName: 'PhonePe',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byBizName?.merchantId, 'm_counter2');

  // 4. Unique Receiver Business App / Handle match even when customer paid via another UPI app
  const byReceiverAppPkg = matchPaymentToSavedQr(
    {
      packageName: 'com.paytm.business',
      rawText: 'Received ₹350 from customer@okicici via UPI',
      payerVpa: 'customer@okicici',
      appName: 'Google Pay',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byReceiverAppPkg?.merchantId, 'm_counter2');

  // 5. Fallback to active QR when ambiguous
  const fallback = matchPaymentToSavedQr(
    {
      packageName: 'sms.bank',
      rawText: 'Your A/c XX1234 credited by INR 900.00',
      appName: 'Bank SMS',
    },
    qrs,
    qrs[0]
  );
  assert.equal(fallback?.merchantId, 'm_counter1');
});

test('prefers UPI app notification over companion Bank SMS even with differing Txn ID vs Refno and recognizes custom SMS apps', () => {
  const t0 = Date.now();
  const appParsed = parseUpiNotification({
    packageName: 'com.phonepe.app.business',
    title: 'PhonePe Business',
    body: '₹500.00 received from Rahul Sharma | Txn ID: T2612241135987654',
  });
  assert.equal(appParsed.isPaymentCredit, true);
  assert.equal(appParsed.utr, 'T2612241135987654');

  const smsParsed = parseUpiNotification({
    packageName: 'com.truecaller',
    title: 'HDFC Bank',
    body: 'Dear UPI user A/c X4812 credited INR 500.00 from rahul@ybl Ref. No. 635812345678',
  });
  assert.equal(smsParsed.isPaymentCredit, true);
  assert.equal(smsParsed.utr, '635812345678');

  const promoTruecallerSms = parseUpiNotification({
    packageName: 'com.truecaller',
    title: 'AX-HDFCBK-P',
    body: 'Rs. 1,000 bonus credited to your account today!',
  });
  assert.equal(promoTruecallerSms.isPaymentCredit, false);

  const appCandidate = {
    id: 'ntf_app',
    merchantId: 'm_1',
    amount: appParsed.amount,
    payerName: appParsed.payerName,
    appName: appParsed.appName,
    source: 'android-listener',
    utr: appParsed.utr,
    rawText: appParsed.rawText,
    packageName: 'com.phonepe.app.business',
    createdAt: new Date(t0).toISOString(),
  };

  // Delayed Bank SMS arriving 65s later still matches and prefers the app notification
  const delayedSmsCandidate = {
    id: 'ntf_sms',
    merchantId: 'm_1',
    amount: smsParsed.amount,
    payerName: smsParsed.payerName,
    appName: smsParsed.appName,
    source: 'android-listener',
    utr: smsParsed.utr,
    rawText: smsParsed.rawText,
    packageName: 'com.truecaller',
    createdAt: new Date(t0 + 65_000).toISOString(),
  };

  assert.equal(isNearDuplicatePayment(appCandidate, delayedSmsCandidate), true);
  const deduped = dedupeTransactionsList([delayedSmsCandidate, appCandidate]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'ntf_app');

  // Two distinct real PhonePe Business payments with different app Txn IDs must both remain
  const secondAppCandidate = {
    ...appCandidate,
    id: 'ntf_app_2',
    utr: 'T2612241135989999',
    rawText: 'PhonePe Business - ₹500.00 received from Rahul Sharma | Txn ID: T2612241135989999',
    createdAt: new Date(t0 + 4_000).toISOString(),
  };
  assert.equal(isNearDuplicatePayment(appCandidate, secondAppCandidate), false);
});

test('routes ambiguous multi-QR payments accurately via linked bank A/c last 4 and bound app package tags', () => {
  const qrs = [
    {
      id: 'qr_1',
      merchantId: 'm_branch_a',
      vpa: 'brancha@ybl',
      businessName: 'Gupta Mart',
      branchNote: 'Branch A',
      linkedAccountLast4: '4321',
      preferredPackages: ['com.phonepe.app.business'],
    },
    {
      id: 'qr_2',
      merchantId: 'm_branch_b',
      vpa: 'branchb@ibl',
      businessName: 'Gupta Mart',
      branchNote: 'Branch B',
      linkedAccountLast4: '9876',
      preferredPackages: ['com.paytm.business', 'sms.bank'],
    },
  ];

  // Extract account last-4 formats cleanly
  const extracted = extractMentionedAccountLast4Set(
    'Your A/c XX9876 is credited by INR 650.00 via UPI Ref 611122223333'
  );
  assert.equal(extracted.has('9876'), true);

  // Two PhonePe QRs (@ybl vs @ibl): Bank SMS mentions A/c XX9876 -> routes accurately to Branch B
  const byLast4 = matchPaymentToSavedQr(
    {
      packageName: 'com.google.android.apps.messaging',
      rawText: 'Your A/c XX9876 is credited by INR 650.00 via UPI Ref 611122223333',
      appName: 'HDFC Bank',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byLast4?.merchantId, 'm_branch_b');

  // Notification from PhonePe Business without branch name/VPA matches Branch A bound app package
  const byAppPkgA = matchPaymentToSavedQr(
    {
      packageName: 'com.phonepe.app.business',
      rawText: 'Received ₹200 from Amit',
      appName: 'PhonePe',
    },
    qrs,
    qrs[1]
  );
  assert.equal(byAppPkgA?.merchantId, 'm_branch_a');

  // Bank SMS without A/c last 4 routes to Branch B because 'sms.bank' is uniquely bound to Branch B
  const byBoundSms = matchPaymentToSavedQr(
    {
      packageName: 'com.google.android.apps.messaging',
      rawText: 'Dear UPI user, account credited by INR 150.00',
      appName: 'Bank SMS',
    },
    qrs,
    qrs[0]
  );
  assert.equal(byBoundSms?.merchantId, 'm_branch_b');

  // Unmatched generic notification falls back cleanly to active QR without dropping alert
  const fallback = matchPaymentToSavedQr(
    {
      packageName: 'com.dreamplug.androidapp',
      rawText: 'Received ₹120 on CRED UPI',
      appName: 'CRED',
    },
    qrs,
    qrs[0]
  );
  assert.equal(fallback?.merchantId, 'm_branch_a');
});

test('strictly rejects random SMS containing numbers/amounts like 1220 unless explicitly credited to user bank account', () => {
  const randomSmsFalsePositives = [
    {
      packageName: 'com.google.android.apps.messaging',
      title: '+919876543210',
      body: 'Bhai received Rs 1220 for items',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'Rahul',
      body: 'You got 1220 rs in total',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'VM-JIOINF',
      body: 'Recharge of Rs 1220 received successfully on your Jio number 9876543210',
    },
    {
      packageName: 'com.samsung.android.messaging',
      title: 'AD-AIRTEL',
      body: 'Payment of Rs. 1220 received towards your Airtel postpaid bill.',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'VK-DELHVR',
      body: 'Order 1220 received. Package worth Rs. 1220 will be delivered tomorrow.',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'AD-PAYTMB',
      body: 'Rs. 1220 credited to your Paytm Wallet successfully',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'AX-DREAM1',
      body: 'Congrats! Rs 1220 credited to your Dream11 account',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'AD-HDFCBK',
      body: 'Your HDFC Bank A/c XX1234 minimum balance requirement is Rs. 1220.00',
    },
    {
      packageName: 'com.google.android.apps.messaging',
      title: 'VK-HDFCBK',
      body: 'We received your KYC request for A/c XX1234 Ref 1220',
    },
    {
      packageName: 'com.truecaller',
      title: 'VM-ICICIB',
      body: 'We received 1220 queries on your UPI account today.',
    },
  ];

  for (const sms of randomSmsFalsePositives) {
    const parsed = parseUpiNotification(sms);
    assert.equal(
      parsed.isPaymentCredit,
      false,
      `Expected false for non-bank-credit SMS (${sms.title}: ${sms.body}), got true (amount=${parsed.amount}, reason=${parsed.reason})`
    );
  }

  // Real Indian Bank credit SMS with 1220 AND trailing Avl Bal must extract 1220 (never Avl Bal)
  const realSbiWithBal = parseUpiNotification({
    packageName: 'com.google.android.apps.messaging',
    title: 'VK-SBIUPI',
    body: 'Dear UPI user A/c X4321 credited by 1220.0 on date 29Dec26 Refno 635123456789. Avl Bal Rs 25,400.00',
  });
  assert.equal(realSbiWithBal.isPaymentCredit, true);
  assert.equal(realSbiWithBal.amount, 1220);

  const realHdfcCredit = parseUpiNotification({
    packageName: 'com.google.android.apps.messaging',
    title: 'AD-HDFCBK',
    body: 'Credit Alert! Rs. 1,220.00 credited to HDFC Bank A/c XX4321 on 29-12-26 from VPA amit@ybl (UPI Ref 635123456789). Avl Bal Rs. 45,670.00',
  });
  assert.equal(realHdfcCredit.isPaymentCredit, true);
  assert.equal(realHdfcCredit.amount, 1220);
  assert.equal(realHdfcCredit.payerName, 'Amit');
});

test('does not collapse consecutive same-amount cloud-synced cashier payments with distinct server IDs while still collapsing duplicate WS+FCM delivery of same payment', () => {
  const t0 = Date.UTC(2026, 11, 29, 10, 0, 0);
  const firstCustomer = {
    id: 'tx_srv_1001',
    merchantId: 'm_shop',
    amount: 100,
    payerName: 'Customer',
    appName: 'UPI',
    source: 'cloud-sync',
    utr: 'NTF0001001',
    createdAt: new Date(t0).toISOString(),
  };
  const secondCustomer = {
    id: 'tx_srv_1002',
    merchantId: 'm_shop',
    amount: 100,
    payerName: 'Customer',
    appName: 'UPI',
    source: 'fcm-push',
    utr: 'NTF0001002',
    createdAt: new Date(t0 + 2_000).toISOString(),
  };
  const duplicateSameTxViaFcm = {
    ...firstCustomer,
    source: 'fcm-push',
  };

  assert.equal(isNearDuplicatePayment(firstCustomer, secondCustomer), false);
  assert.equal(isNearDuplicatePayment(firstCustomer, duplicateSameTxViaFcm), true);
  assert.equal(dedupeTransactionsList([firstCustomer, duplicateSameTxViaFcm, secondCustomer]).length, 2);
});
