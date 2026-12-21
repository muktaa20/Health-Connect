// Online payments and refunds through Razorpay (UPI, cards, net banking, wallets).
// Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to switch online payment on; without
// them patients can only pay at the clinic. Test-mode keys (rzp_test_...) take no real money.
import crypto from "node:crypto";
import Razorpay from "razorpay";

const KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";

// Signatures are compared in constant time so they can't be guessed byte by byte.
const hmacMatches = (secret, payload, signature) => {
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const refundStatus = (s) => (s === "processed" || s === "failed" ? s : "pending");

function razorpayGateway() {
  const rzp = new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
  // The account's balance in paise, or null if it can't be read.
  const accountBalance = async () => {
    try {
      const res = await fetch("https://api.razorpay.com/v1/balance", {
        headers: { Authorization: `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}` },
        signal: AbortSignal.timeout(5000),
      });
      const { balance } = await res.json();
      return res.ok && Number.isFinite(balance) ? balance : null;
    } catch {
      return null;
    }
  };
  return {
    name: "razorpay",
    keyId: KEY_ID,
    testMode: KEY_ID.startsWith("rzp_test_"),
    // amount is in paise (₹1 = 100 paise).
    async createOrder({ amount, receipt, notes }) {
      const order = await rzp.orders.create({ amount, currency: "INR", receipt, notes });
      return { id: order.id, amount: Number(order.amount), currency: order.currency };
    },
    // Proves the checkout result came from Razorpay and matches our order.
    verifyPayment(orderId, paymentId, signature) {
      return hmacMatches(KEY_SECRET, `${orderId}|${paymentId}`, signature);
    },
    async refund(paymentId, amount, notes) {
      let r;
      try {
        r = await rzp.payments.refund(paymentId, { amount, speed: "normal", notes });
      } catch (err) {
        // Refunds are paid from the Razorpay balance (payments minus fees). When it's too low,
        // Razorpay can answer only "invalid request sent", so look it up and say what's wrong.
        const balance = await accountBalance();
        if (balance !== null && balance < amount)
          throw new Error(`Not enough Razorpay balance: this refund needs ₹${amount / 100} but only ₹${balance / 100} is available. Add funds or wait for more payments, then retry.`);
        throw err;
      }
      return { id: r.id, status: refundStatus(r.status) };
    },
    // Every refund Razorpay has for a payment, including any whose answer never reached us.
    async listRefunds(paymentId) {
      const { items } = await rzp.payments.fetchMultipleRefund(paymentId, { count: 100 });
      return items.map((r) => ({ id: r.id, amount: Number(r.amount), status: refundStatus(r.status) }));
    },
    verifyWebhook(rawBody, signature) {
      return Boolean(WEBHOOK_SECRET) && hmacMatches(WEBHOOK_SECRET, rawBody, signature);
    },
  };
}

// A stand-in used only by the automated tests (NODE_ENV=test and PAYMENTS_FAKE=1),
// so payment flows can be tested without a Razorpay account. It can never run outside tests.
function fakeGateway() {
  const secret = "fake-test-secret";
  const failedOnce = new Set();
  const made = {}; // payment id -> refunds this gateway has accepted
  return {
    name: "fake",
    keyId: "rzp_test_fake",
    testMode: true,
    secret,
    async createOrder({ amount }) {
      if (amount === 777700) throw new Error("fake order failure"); // a ₹7777 fee lets tests see this fail
      return { id: `order_fake_${crypto.randomUUID().slice(0, 8)}`, amount, currency: "INR" };
    },
    verifyPayment(orderId, paymentId, signature) {
      return hmacMatches(secret, `${orderId}|${paymentId}`, signature);
    },
    // Payments named pay_failonce_... are refused the first time, so tests can check retries.
    async refund(paymentId, amount) {
      if (paymentId.startsWith("pay_failonce_") && !failedOnce.has(paymentId)) {
        failedOnce.add(paymentId);
        throw new Error("fake refund failure");
      }
      const refund = { id: `rfnd_fake_${crypto.randomUUID().slice(0, 8)}`, amount, status: "processed" };
      (made[paymentId] ||= []).push(refund);
      return { id: refund.id, status: refund.status };
    },
    // pay_known_...: ₹500 was already refunded as rfnd_known. pay_unreachable_...: the list can't be read.
    async listRefunds(paymentId) {
      if (paymentId.startsWith("pay_unreachable_")) throw new Error("fake list failure");
      const known = paymentId.startsWith("pay_known_") ? [{ id: "rfnd_known", amount: 50000, status: "processed" }] : [];
      return [...known, ...(made[paymentId] || [])];
    },
    verifyWebhook(rawBody, signature) {
      return hmacMatches(secret, rawBody, signature);
    },
  };
}

export const gateway =
  KEY_ID && KEY_SECRET
    ? razorpayGateway()
    : process.env.NODE_ENV === "test" && process.env.PAYMENTS_FAKE === "1"
    ? fakeGateway()
    : null;

// Refund rules for a patient's own cancellation. Cancellations by the clinic
// (doctor on leave, doctor removed, admin) are always refunded in full.
export const REFUND_POLICY = {
  fullRefundHours: Number(process.env.REFUND_FULL_HOURS ?? 4), // cancel at least this long before: 100%
  lateRefundPercent: Number(process.env.LATE_CANCEL_REFUND_PERCENT ?? 0), // closer than that
};
export const PAYMENT_HOLD_MINUTES = 15; // an unpaid online booking keeps the slot this long
