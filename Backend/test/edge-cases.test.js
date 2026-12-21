// Tests for situations that need a prepared database: visits about to start, holds that have
// run out, doctors whose slot length changed. Starts its own server, as api.test.js does, on a
// computer clock set to UTC, the way most hosts run.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hc-edge-"));
const DB_FILE = path.join(tmp, "db.json");
const PORT = 8900 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const start = Date.now();
const iso = (ms) => new Date(ms).toISOString();
let server;

// A moment as the clinic's own date and time, whatever this computer's timezone is.
const clinic = (ms) => {
  const text = new Date(ms).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" });
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
};
const inDays = (n) => clinic(start + n * DAY).date;

const hash = bcrypt.hashSync("secret123", 4);
const USERS = ["admin", "doc", "late", "early", "unpaid", "refund", "leaver", "waiter", "queue", "slots", "other", "reminded"];
const userId = (name) => 1000 + USERS.indexOf(name);
const doctor = (id, more = {}) => ({
  id, name: `Dr. Test ${id}`, speciality: "Cardiology", degree: "MD", experience: "9 Years", fees: 500, image: "", about: "",
  phone: "", address: { line1: "Clinic" }, active: true,
  availability: { days: [0, 1, 2, 3, 4, 5, 6], start: "09:00", end: "17:00", slot_minutes: 30 }, ...more,
});
let nextId = 5000;
const visit = (user, doctor_id, when, more = {}) => ({
  id: ++nextId, user_id: userId(user), doctor_id, ...when, date_time: `${when.date} | ${when.time}`, mode: "in_person", status: "booked",
  payment: { method: "clinic", amount: 50000, currency: "INR", status: "unpaid" }, created_at: iso(start - 3 * DAY), ...more,
});
const paidOnline = (payment_id) => ({ method: "online", amount: 50000, currency: "INR", status: "paid", payment_id, order_id: `order_${payment_id}`, paid_at: iso(start - DAY) });
const oldRefund = (payment_id, refund) =>
  visit("other", 901, { date: inDays(7), time: "09:00" }, {
    status: "cancelled",
    payment: { ...paidOnline(payment_id), refunds: [{ id: null, amount: 50000, reason: "Cancelled by the patient", created_at: iso(start - DAY), ...refund }] },
  });

const visits = {
  lateMove: visit("late", 901, clinic(start + 2 * HOUR), { payment: paidOnline("pay_late") }),
  earlyMove: visit("early", 901, { date: inDays(5), time: "09:00" }, { payment: paidOnline("pay_early") }),
  expired: visit("unpaid", 901, { date: inDays(5), time: "10:00" }, {
    hold_expires_at: iso(start - MIN), payment: { method: "online", amount: 50000, currency: "INR", status: "pending", order_id: "order_expired" },
  }),
  refund: visit("refund", 901, { date: inDays(5), time: "11:00" }, { payment: paidOnline("pay_failonce_cancel") }),
  leaverPaid: visit("leaver", 902, { date: inDays(6), time: "09:00" }, { payment: paidOnline("pay_failonce_leaver"), for_member: { id: 1, name: "Private Child" }, notes: "private" }),
  leaverPending: visit("leaver", 902, { date: inDays(6), time: "10:00" }, {
    hold_expires_at: iso(start + HOUR), payment: { method: "online", amount: 50000, currency: "INR", status: "pending", order_id: "order_leaver" },
  }),
  longVisit: visit("other", 903, { date: inDays(4), time: "10:00" }, { slot_minutes: 60 }), // booked when visits were an hour long
  // Refunds left over from before the server started, for its automatic check.
  owed: oldRefund("pay_owed", { status: "failed" }),
  lostAnswer: oldRefund("pay_known_lost", { status: "failed" }), // the refund worked, but the reply never arrived
  onItsWay: oldRefund("pay_known_way", { id: "rfnd_known", status: "pending" }),
  unreachable: oldRefund("pay_unreachable_1", { status: "failed" }),
  adminTried: oldRefund("pay_admin", { status: "failed", by_admin: true }),
  stopped: oldRefund("pay_stopped", { status: "pending" }), // the server stopped before sending it
  past: visit("other", 901, clinic(start - 10 * DAY), { prescription: { diagnosis: "", medicines: [], advice: "Rest", follow_up: inDays(-3), issued_at: iso(start - 10 * DAY), updated_at: iso(start - 10 * DAY) } }),
  justBooked: visit("reminded", 902, clinic(start + 30 * MIN), { created_at: iso(start - 5 * MIN) }),
  bookedLongAgo: visit("reminded", 901, clinic(start + 45 * MIN)),
};

async function api(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  try {
    return { status: res.status, data: JSON.parse(text) };
  } catch {
    return { status: res.status, data: text };
  }
}
const tokens = {};
const as = (name) =>
  (tokens[name] ??= api("POST", "/auth/login", { body: { username: name, password: "secret123" } }).then((r) => {
    assert.equal(r.status, 200, JSON.stringify(r.data));
    return r.data.access_token;
  }));
const bell = async (name) => (await api("GET", "/notifications", { token: await as(name) })).data.items;
const saved = () => JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
const webhook = (event, entity) => {
  const body = JSON.stringify({ event, payload: entity });
  const signature = crypto.createHmac("sha256", "fake-test-secret").update(body).digest("hex");
  return fetch(`${BASE}/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": signature }, body });
};
// Waits for something the server does by itself shortly after starting.
async function eventually(check, what) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.fail(`never happened: ${what}`);
}

before(async () => {
  fs.writeFileSync(DB_FILE, JSON.stringify({
    users: USERS.map((name) => ({ id: userId(name), name: `Test ${name}`, username: name, email: `${name}@example.com`, password: hash, verified: true, ...(name === "doc" && { doctor_id: 902 }) })),
    doctors: [doctor(901), doctor(902), doctor(903), doctor(904, { fees: 7777 })], // the test gateway can't create orders for ₹7777
    appointments: Object.values(visits),
    waitlist: [
      { id: 1, user_id: userId("waiter"), doctor_id: 902, date: inDays(6), created_at: iso(start) },
      { id: 2, user_id: userId("queue"), doctor_id: 904, date: inDays(3), created_at: iso(start) },
    ],
  }));
  server = spawn(process.execPath, ["server.js"], {
    cwd: backendDir,
    env: {
      ...process.env, TZ: "UTC", CLINIC_TIMEZONE: "", PORT: String(PORT), DB_FILE, UPLOAD_DIR: path.join(tmp, "uploads"),
      NODE_ENV: "test", PAYMENTS_FAKE: "1", JWT_SECRET: "test-secret-that-is-long-enough-for-testing", ADMIN_EMAILS: "admin@example.com",
      // Empty, so nothing real in .env is used.
      MONGODB_URI: "", RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "", RESEND_API_KEY: "", CONTACT_INBOX: "", ANTHROPIC_API_KEY: "",
      REFUND_FULL_HOURS: "4", LATE_CANCEL_REFUND_PERCENT: "0",
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 300; i++) {
    try {
      await fetch(BASE);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("server didn't start");
});
after(async () => {
  const closed = new Promise((r) => server.once("exit", r));
  server.kill();
  await closed;
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("visit times are the clinic's, even on a UTC server; a cancelled invite replaces a moved one", async () => {
  const token = await as("early");
  const id = visits.earlyMove.id;
  const invite = async () => (await fetch(`${BASE}/appointments/${id}/calendar.ics`, { headers: { Authorization: `Bearer ${token}` } })).text();
  assert.match(await invite(), new RegExp(`DTSTART:${inDays(5).replaceAll("-", "")}T033000Z`)); // 09:00 in India
  assert.equal((await api("PUT", `/appointments/${id}`, { token, body: { date: inDays(7), time: "09:30" } })).status, 200);
  const sequence = (text) => Number(text.match(/SEQUENCE:(\d+)/)[1]);
  const moved = sequence(await invite());
  await new Promise((r) => setTimeout(r, 1100));
  const cancelled = await api("POST", `/appointments/${id}/cancel`, { token });
  assert.equal(cancelled.data.payment.status, "refunded", "moved well ahead, so still a full refund");
  assert.ok(sequence(await invite()) > moved);
});

test("moving a visit at the last minute doesn't bring back the full refund", async () => {
  const token = await as("late");
  const moved = await api("PUT", `/appointments/${visits.lateMove.id}`, { token, body: { date: inDays(8), time: "09:00" } });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  assert.equal(moved.data.late_change, true);
  const cancelled = await api("POST", `/appointments/${visits.lateMove.id}/cancel`, { token });
  assert.equal(cancelled.data.payment.status, "paid");
  assert.ok(!cancelled.data.payment.refunds);
});

test("a visit booked as an hour blocks the half-hour slots inside it", async () => {
  const token = await as("slots");
  const day = (await api("GET", "/doctors/903/slots", { token })).data.find((d) => d.date === inDays(4));
  const open = Object.fromEntries(day.slots.map((s) => [s.time, s.available]));
  assert.deepEqual([open["09:30"], open["10:00"], open["10:30"], open["11:00"]], [true, false, false, true]);
  const book = (doctor_id, time, who = token) => api("POST", "/appointments", { token: who, body: { doctor_id, date: inDays(4), time } });
  assert.equal((await book(903, "10:30")).status, 409);
  assert.equal((await book(901, "10:30", await as("other"))).status, 409, "the patient is still in the first visit");
  const ok = await book(903, "11:00");
  assert.equal(ok.status, 201);
  assert.equal(ok.data.slot_minutes, 30);
});

test("paying after the hold ran out: not booked, and the money goes back", async () => {
  const token = await as("unpaid");
  const get = async () => (await api("GET", "/appointments", { token })).data[0];
  await eventually(async () => (await get()).status === "cancelled", "the unpaid booking is released");
  const razorpay_signature = crypto.createHmac("sha256", "fake-test-secret").update("order_expired|pay_x").digest("hex");
  const paid = await api("POST", "/payments/verify", { token, body: { appointment_id: visits.expired.id, razorpay_order_id: "order_expired", razorpay_payment_id: "pay_x", razorpay_signature } });
  assert.equal(paid.status, 200);
  assert.equal(paid.data.status, "cancelled");
  assert.equal((await get()).payment.status, "refunded");
});

test("a failed refund tells the admin and the patient, and can be retried", async () => {
  const admin = await as("admin");
  const id = visits.refund.id;
  const cancelled = await api("POST", `/appointments/${id}/cancel`, { token: await as("refund") });
  assert.equal(cancelled.data.payment.status, "paid");
  assert.equal(cancelled.data.payment.refunds[0].status, "failed");
  assert.ok((await bell("admin")).some((n) => n.title === "Refund failed"));
  assert.ok((await bell("refund")).some((n) => n.title === "Refund delayed"));
  const retry = await api("POST", `/admin/appointments/${id}/refund`, { token: admin, body: {} });
  assert.equal(retry.data.payment.status, "refunded", JSON.stringify(retry.data));

  // Razorpay can also accept a refund and report later that it failed.
  const delayed = async () => (await bell("refund")).filter((n) => n.title === "Refund delayed").length;
  const refund = { refund: { entity: { id: retry.data.payment.refunds[1].id } } };
  const before = await delayed();
  await webhook("refund.failed", refund);
  await webhook("refund.failed", refund); // repeats are ignored
  assert.equal(await delayed(), before + 1);
});

test("refunds are checked and retried by the server, and never sent twice", async () => {
  const payment = (v) => saved().appointments.find((a) => a.id === v.id).payment;
  await eventually(() => payment(visits.stopped).status === "refunded", "the last refund is retried");
  const owed = payment(visits.owed);
  assert.deepEqual([owed.status, owed.refunds.length, owed.refunds[0].status], ["refunded", 1, "processed"]);
  assert.equal(owed.refunds[0].error, undefined);
  // Razorpay already had these, so its refund is recorded and no new one is sent.
  for (const v of [visits.lostAnswer, visits.onItsWay]) {
    const p = payment(v);
    assert.deepEqual([p.status, p.refunds.length, p.refunds[0].id, p.refunds[0].status], ["refunded", 1, "rfnd_known", "processed"]);
  }
  // Without Razorpay's list nothing is sent, and an admin's own refund is left to the admin.
  for (const v of [visits.unreachable, visits.adminTried]) {
    const p = payment(v);
    assert.deepEqual([p.status, p.refunds.length, p.refunds[0].status], ["paid", 1, "failed"]);
  }
});

test("deleting an account frees its slots and never loses a payment", async () => {
  const gone = await api("DELETE", "/auth/me", { token: await as("leaver"), body: { password: "secret123" } });
  assert.equal(gone.status, 200, JSON.stringify(gone.data));
  assert.equal(gone.data.refund_delayed, true);
  assert.ok((await bell("doc")).some((n) => n.title === "Booking cancelled"));
  assert.ok((await bell("waiter")).some((n) => n.title === "A slot opened up"));

  const kept = saved().appointments.filter((a) => [visits.leaverPaid.id, visits.leaverPending.id].includes(a.id));
  assert.equal(kept.length, 2);
  assert.doesNotMatch(JSON.stringify(kept), /private/i);
  assert.ok(kept.every((a) => a.user_id === null && a.status === "cancelled"));
  const retry = await api("POST", `/admin/appointments/${visits.leaverPaid.id}/refund`, { token: await as("admin"), body: {} });
  assert.equal(retry.data.payment.status, "refunded");

  // They had also just paid for the other one: that money is returned too.
  await webhook("payment.captured", { payment: { entity: { id: "pay_after_leaving", order_id: "order_leaver" } } });
  await eventually(() => saved().appointments.find((a) => a.id === visits.leaverPending.id).payment.status === "refunded", "the late payment is refunded");
});

test("a payment that can't start doesn't cost a place on the waitlist", async () => {
  const token = await as("queue");
  const book = (pay) => api("POST", "/appointments", { token, body: { doctor_id: 904, date: inDays(3), time: "09:00", pay } });
  const waiting = async () => (await api("GET", "/waitlist", { token })).data.length;
  assert.equal((await book("online")).status, 502);
  assert.equal(await waiting(), 1);
  assert.equal((await book("clinic")).status, 201);
  assert.equal(await waiting(), 0);
});

test("the hour reminder is skipped for a visit booked within that hour", async () => {
  const reminders = async () => (await bell("reminded")).filter((n) => n.title === "Appointment in 1 hour");
  await eventually(async () => (await reminders()).length > 0, "the first reminders");
  const sent = await reminders();
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /Dr\. Test 901/);
});

test("a prescription can be edited after its follow-up date has passed", async () => {
  // "other" saw doctor 901; link that doctor's login first.
  await api("PUT", "/admin/doctors/901/account", { token: await as("admin"), body: { email: "slots@example.com" } });
  const put = async (follow_up) =>
    (await api("PUT", `/doctor/appointments/${visits.past.id}/prescription`, { token: await as("slots"), body: { advice: "Rest and water", follow_up } })).status;
  assert.equal(await put(inDays(-3)), 200);
  assert.equal(await put(inDays(-2)), 400);
});

test("signing up twice at once leaves one account; curly apostrophes are fine in names", async () => {
  const body = { name: "Asha D’Souza", username: "same_name", password: "secret123" };
  const both = await Promise.all(["one@example.com", "two@example.com"].map((email) => api("POST", "/auth/signup", { body: { ...body, email } })));
  assert.ok(both.some((r) => r.status === 201), JSON.stringify(both));
  assert.equal(saved().users.filter((u) => u.username === "same_name").length, 1);
});

test("a missing photo isn't remembered by browsers", async () => {
  for (const kind of ["doctors", "users"]) {
    const res = await fetch(`${BASE}/uploads/${kind}/missing.jpg`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
});
