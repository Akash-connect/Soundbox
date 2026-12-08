function escapeHtml(text) {
  return String(text || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderCheckoutHtml(merchant) {
  const businessName = escapeHtml(merchant.businessName);
  const vpa = escapeHtml(merchant.vpa);
  const merchantId = escapeHtml(merchant.merchantId);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Pay ${businessName}</title>
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; background: #f7f8fa; color: #151822; display: flex; justify-content: center; padding: 20px; }
    .card { width: 100%; max-width: 420px; background: #fff; border-radius: 24px; overflow: hidden; box-shadow: 0 14px 36px rgba(17, 24, 39, 0.08); }
    .header { background: linear-gradient(135deg, #5f259f, #7c3aed); color: #fff; padding: 24px 20px; }
    .badge { display: inline-block; background: rgba(255,255,255,0.2); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; margin-bottom: 10px; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    .vpa { margin: 0; font-size: 13px; opacity: 0.9; }
    .body { padding: 20px; }
    label { display: block; font-size: 11px; font-weight: 700; color: #6b7280; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; }
    .amount-wrap { display: flex; align-items: center; border: 1.5px solid #e5e7eb; border-radius: 14px; padding: 8px 14px; margin-bottom: 12px; }
    .rupee { font-size: 26px; font-weight: 800; color: #5f259f; margin-right: 8px; }
    input[type="number"], input[type="text"] { width: 100%; border: none; outline: none; font-size: 22px; font-weight: 700; color: #151822; background: transparent; }
    .text-input { border: 1.5px solid #e5e7eb; border-radius: 12px; padding: 10px 12px; font-size: 15px !important; font-weight: 500 !important; margin-bottom: 14px; }
    .chips { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
    .chip { border: 1px solid #e5e7eb; background: #f9fafb; color: #374151; border-radius: 999px; padding: 7px 14px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .apps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 18px; }
    .app-btn { border: 1.5px solid #e5e7eb; background: #fff; border-radius: 12px; padding: 10px 6px; font-weight: 700; font-size: 12px; cursor: pointer; color: #374151; }
    .app-btn.active { border-color: #5f259f; background: #f3ebff; color: #5f259f; }
    .pay-btn { width: 100%; border: none; border-radius: 14px; padding: 15px; background: #5f259f; color: #fff; font-size: 16px; font-weight: 700; cursor: pointer; }
    .pay-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .status { margin-top: 14px; padding: 12px; border-radius: 12px; font-size: 14px; display: none; }
    .status.ok { display: block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .status.err { display: block; background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="badge">UNIVERSAL UPI SOUNDBOX CHECKOUT</div>
      <h1>${businessName}</h1>
      <p class="vpa">UPI ID: ${vpa}</p>
    </div>
    <div class="body">
      <label for="amount">Amount (INR)</label>
      <div class="amount-wrap">
        <span class="rupee">₹</span>
        <input id="amount" type="number" min="1" step="0.01" value="100" />
      </div>
      <div class="chips">
        <button class="chip" type="button" onclick="setAmt(50)">₹50</button>
        <button class="chip" type="button" onclick="setAmt(100)">₹100</button>
        <button class="chip" type="button" onclick="setAmt(250)">₹250</button>
        <button class="chip" type="button" onclick="setAmt(500)">₹500</button>
        <button class="chip" type="button" onclick="setAmt(1250)">₹1,250</button>
      </div>

      <label for="payerName">Customer Name</label>
      <input id="payerName" class="text-input" type="text" placeholder="Enter customer name (optional)" />

      <label>Choose Any UPI App</label>
      <div class="apps">
        <button class="app-btn active" type="button" onclick="pickApp(this, 'PhonePe')">PhonePe</button>
        <button class="app-btn" type="button" onclick="pickApp(this, 'Google Pay')">Google Pay</button>
        <button class="app-btn" type="button" onclick="pickApp(this, 'Paytm')">Paytm</button>
        <button class="app-btn" type="button" onclick="pickApp(this, 'BHIM')">BHIM</button>
        <button class="app-btn" type="button" onclick="pickApp(this, 'Amazon Pay')">Amazon Pay</button>
        <button class="app-btn" type="button" onclick="pickApp(this, 'CRED')">CRED</button>
      </div>

      <button id="payBtn" class="pay-btn" type="button" onclick="submitPayment()">Pay Now &amp; Trigger Soundbox</button>
      <div id="status" class="status"></div>
    </div>
  </div>
  <script>
    let selectedApp = 'PhonePe';
    function setAmt(v) { document.getElementById('amount').value = v; }
    function pickApp(el, app) {
      selectedApp = app;
      document.querySelectorAll('.app-btn').forEach(b => b.classList.remove('active'));
      el.classList.add('active');
    }
    async function submitPayment() {
      const btn = document.getElementById('payBtn');
      const status = document.getElementById('status');
      const amount = Number(document.getElementById('amount').value);
      const payerName = document.getElementById('payerName').value.trim() || 'Customer';
      btn.disabled = true;
      status.className = 'status';
      try {
        const res = await fetch('/api/payments/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            merchantId: ${JSON.stringify(merchantId)},
            amount,
            payerName,
            appName: selectedApp
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Payment failed');
        status.textContent = 'Paid ₹' + data.transaction.amount + ' via ' + selectedApp + '. Soundbox notified (' + data.deliveredDevices + ' device(s)).';
        status.className = 'status ok';
      } catch (err) {
        status.textContent = err.message;
        status.className = 'status err';
      } finally {
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`;
}
