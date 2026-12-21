// End-to-end API tests. Each run starts the real server on a spare port with a
// throwaway database and uploads folder, and with email turned off.
// Run with:  npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hc-test-"));
const DB_FILE = path.join(tmp, "db.json");
const PORT = 8300 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = "admin@example.com";
// Only a database named for testing is ever used; MONGODB_URI (the real one) is ignored.
const TEST_MONGODB_URI = process.env.TEST_MONGODB_URI || "";
const TEST_MONGODB_DB = process.env.TEST_MONGODB_DB || "health_connect_test";
let server;

async function api(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

// Reads the saved users from whichever store the server uses (MongoDB or the file).
// MongoDB saves happen just after the response, so retry briefly.
let mongoClient; // one shared connection for the whole run
async function savedUsers() {
  if (!TEST_MONGODB_URI) return JSON.parse(fs.readFileSync(DB_FILE, "utf8")).users;
  if (!mongoClient) {
    const { MongoClient } = await import("mongodb");
    mongoClient = await MongoClient.connect(TEST_MONGODB_URI);
  }
  return mongoClient.db(TEST_MONGODB_DB).collection("users").find().toArray();
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

let userCount = 0;
// Signs up, verifies (reading the code from the test database) and logs in.
async function makeUser(email) {
  const username = `user_${++userCount}_${Date.now() % 100000}`;
  email ??= `${username}@example.com`;
  const signup = await api("POST", "/auth/signup", { body: { name: "Test User", username, email, password: "secret123" } });
  assert.ok(signup.status < 300, `signup failed: ${JSON.stringify(signup.data)}`);
  let code;
  for (let i = 0; i < 20 && !code; i++) {
    code = (await savedUsers()).find((u) => u.email === email)?.verification_code;
    if (!code) await pause(100);
  }
  assert.equal((await api("POST", "/auth/verify-email", { body: { email, verification_code: code } })).status, 200);
  const login = await api("POST", "/auth/login", { body: { username, password: "secret123" } });
  assert.equal(login.status, 200);
  return { username, email, token: login.data.access_token };
}

// Doctor pages as a logged-in patient sees them; visitors get far less.
let viewer;
async function browse(url) {
  viewer ??= makeUser();
  return api("GET", url, { token: (await viewer).token });
}

async function firstOpenSlot(doctorId, skip = 0) {
  const { data: days } = await browse(`/doctors/${doctorId}/slots`);
  const open = days.flatMap((d) => d.slots.filter((s) => s.available).map((s) => ({ date: d.date, time: s.time })));
  return open[skip];
}

before(async () => {
  server = spawn(process.execPath, ["server.js"], {
    cwd: backendDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_FILE,
      UPLOAD_DIR: path.join(tmp, "uploads"),
      NODE_ENV: "test",
      JWT_SECRET: "test-secret-that-is-long-enough-for-testing",
      RESEND_API_KEY: "", // set but empty, so dotenv can't load the real key
      ADMIN_EMAILS: ADMIN,
      CONTACT_INBOX: "",
      MONGODB_URI: TEST_MONGODB_URI,
      MONGODB_DB: TEST_MONGODB_DB,
      RAZORPAY_KEY_ID: "", // or real refunds could be made with the keys in .env
      RAZORPAY_KEY_SECRET: "",
      RAZORPAY_WEBHOOK_SECRET: "",
      PAYMENTS_FAKE: "1", // a stand-in Razorpay that only works in tests
      ANTHROPIC_API_KEY: "", // the assistant stays off; its rule-based emergency check still runs
    },
    stdio: "pipe",
  });
  for (let i = 0; i < 300; i++) { // up to 30 s: connecting to MongoDB can be slow
    try {
      await fetch(`${BASE}/doctors`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("server did not start");
});

after(async () => {
  await mongoClient?.close();
  server?.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("sign-up validation rejects bad input", async () => {
  const bad = [
    { name: "A", username: "ab", email: "a@b.co", password: "secret123" },
    { name: "A", username: "abc", email: "not-an-email", password: "secret123" },
    { name: "A", username: "abc", email: "a@b.co", password: "123" },
    { name: "Asha Patil", username: "abc", email: "a@b.co", password: "lettersonly" },
    { name: "Asha Patil", username: "abc", email: "a@b.co", password: "x1".repeat(40) },
    { name: "12345", username: "abc", email: "a@b.co", password: "secret123" },
  ];
  for (const body of bad) assert.equal((await api("POST", "/auth/signup", { body })).status, 400);
});

test("unverified accounts can't log in; wrong passwords are refused", async () => {
  await api("POST", "/auth/signup", { body: { name: "Nina Rao", username: "unverified1", email: "unv@example.com", password: "secret123" } });
  assert.equal((await api("POST", "/auth/login", { body: { username: "unverified1", password: "secret123" } })).status, 403);
  const u = await makeUser();
  assert.equal((await api("POST", "/auth/login", { body: { username: u.username, password: "wrong!!" } })).status, 401);
  // Login is case-insensitive on username and email.
  assert.equal((await api("POST", "/auth/login", { body: { username: u.email.toUpperCase(), password: "secret123" } })).status, 200);
});

test("protected routes need a valid token", async () => {
  assert.equal((await api("GET", "/auth/me")).status, 401);
  assert.equal((await api("GET", "/appointments", { token: "garbage" })).status, 401);
});

test("doctor search and filters", async () => {
  const all = (await browse("/doctors")).data;
  assert.ok(all.length > 0);
  const cheap = (await browse("/doctors?max_fee=500")).data;
  assert.ok(cheap.every((d) => d.fees <= 500));
  const sorted = (await browse("/doctors?sort=fee_desc")).data.map((d) => d.fees);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a));
  const q = all[0].name.split(" ").pop();
  assert.ok((await browse(`/doctors?q=${encodeURIComponent(q)}`)).data.some((d) => d.id === all[0].id));
});

test("booking: double-booking is blocked, reschedule and cancel work", async () => {
  const a = await makeUser();
  const b = await makeUser();
  const doctor = (await browse("/doctors")).data.find((d) => d.offers_video !== false);
  const slot = await firstOpenSlot(doctor.id);
  const booked = await api("POST", "/appointments", { token: a.token, body: { doctor_id: doctor.id, ...slot, mode: "video" } });
  assert.ok(booked.status < 300, JSON.stringify(booked.data));
  assert.match(booked.data.video_url, /^https:\/\/meet\.jit\.si\//);

  const clash = await api("POST", "/appointments", { token: b.token, body: { doctor_id: doctor.id, ...slot } });
  assert.equal(clash.status, 409);

  // Someone else can't touch this appointment.
  assert.notEqual((await api("POST", `/appointments/${booked.data.id}/cancel`, { token: b.token })).status, 200);

  const next = await firstOpenSlot(doctor.id);
  const moved = await api("PUT", `/appointments/${booked.data.id}`, { token: a.token, body: next });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  // The old slot is free again, so B can now take it.
  assert.ok((await api("POST", "/appointments", { token: b.token, body: { doctor_id: doctor.id, ...slot } })).status < 300);

  assert.equal((await api("POST", `/appointments/${booked.data.id}/cancel`, { token: a.token })).status, 200);
  const mine = (await api("GET", "/appointments", { token: a.token })).data;
  assert.equal(mine.find((x) => x.id === booked.data.id).status, "cancelled");
});

test("bookings in the past or outside working hours are refused", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[0];
  const past = await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, date: "2020-01-01", time: "10:00" } });
  assert.equal(past.status, 400);
  const slot = await firstOpenSlot(doctor.id);
  const night = await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, date: slot.date, time: "03:00" } });
  assert.equal(night.status, 400);
});

test("reviews only after the visit", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[0];
  const appt = (await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id)) } })).data;
  const early = await api("POST", `/appointments/${appt.id}/review`, { token: u.token, body: { rating: 5 } });
  assert.equal(early.status, 400);
});

test("admin routes are admin-only, and the dashboard adds up", async () => {
  const normal = await makeUser();
  assert.equal((await api("GET", "/admin/stats", { token: normal.token })).status, 403);
  const admin = await makeUser(ADMIN);
  const { status, data } = await api("GET", "/admin/stats", { token: admin.token });
  assert.equal(status, 200);
  assert.equal(data.days.length, 29);
  assert.ok(data.days.some((d) => d.date === data.today));
  const t = data.totals;
  assert.ok(t.total >= 3);
  assert.ok(t.cancelled >= 1);
  assert.equal(t.video + t.in_person, t.total - t.cancelled);
  assert.ok(data.busiest.length > 0 && data.busiest[0].count >= data.busiest.at(-1).count);
  assert.equal((await api("GET", "/admin/reviews", { token: admin.token })).status, 200);
});

test("contact form validates and saves", async () => {
  assert.equal((await api("POST", "/contact", { body: { name: "x", email: "bad", message: "hi" } })).status, 400);
  assert.equal((await api("POST", "/contact", { body: { name: "Asha Patil", email: "x@example.com", phone: "12ab", message: "Please call me back." } })).status, 400);
  assert.equal((await api("POST", "/contact", { body: { name: "Asha Patil", email: "x@example.com", message: "hi" } })).status, 400);
  assert.ok((await api("POST", "/contact", { body: { name: "Asha Patil", email: "x@example.com", message: "Please call me back about my visit." } })).status < 300);
});

test("privacy: export my data, then delete my account", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[0];
  const slot = await firstOpenSlot(doctor.id);
  await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...slot } });

  const exp = await api("GET", "/auth/me/export", { token: u.token });
  assert.equal(exp.status, 200);
  assert.equal(exp.data.profile.email, u.email);
  assert.equal(exp.data.appointments.length, 1);
  for (const list of ["reviews", "medical_records", "contact_messages", "notifications", "waitlist", "doctor_applications"])
    assert.ok(Array.isArray(exp.data[list]), list); // the PDF copy reads all of these
  assert.ok(!("password" in exp.data.profile));

  assert.equal((await api("DELETE", "/auth/me", { token: u.token, body: { password: "nope" } })).status, 400);
  assert.equal((await api("DELETE", "/auth/me", { token: u.token, body: { password: "secret123" } })).status, 200);
  assert.equal((await api("GET", "/auth/me", { token: u.token })).status, 401);
  assert.equal((await api("POST", "/auth/login", { body: { username: u.username, password: "secret123" } })).status, 401);
  // Their slot is free again.
  const days = (await browse(`/doctors/${doctor.id}/slots`)).data;
  assert.ok(days.find((d) => d.date === slot.date).slots.find((s) => s.time === slot.time).available);
  await pause(300);
  assert.ok(!(await savedUsers()).some((x) => x.email === u.email));
});

// ---------- new features ----------
async function fullDay(doctor, userToken) {
  // Books every open slot on the doctor's first working day, so it's fully booked.
  const { data: days } = await browse(`/doctors/${doctor.id}/slots`);
  const day = days.find((d) => d.slots.some((s) => s.available) && d.slots.filter((s) => s.available).length <= 20);
  const ids = [];
  for (const s of day.slots.filter((x) => x.available)) {
    const booker = await makeUser();
    const r = await api("POST", "/appointments", { token: booker.token, body: { doctor_id: doctor.id, date: day.date, time: s.time } });
    assert.ok(r.status < 300, JSON.stringify(r.data));
    ids.push({ id: r.data.id, token: booker.token });
  }
  return { date: day.date, bookings: ids, userToken };
}

test("family members: add, validate, book for them", async () => {
  const u = await makeUser();
  assert.equal((await api("POST", "/auth/me/family", { token: u.token, body: { name: "", relation: "Child" } })).status, 400);
  assert.equal((await api("POST", "/auth/me/family", { token: u.token, body: { name: "Kid", relation: "Pet" } })).status, 400);
  const fam = await api("POST", "/auth/me/family", { token: u.token, body: { name: "Riya", relation: "Child", dob: "2015-04-02", gender: "female" } });
  assert.equal(fam.status, 201);
  const member = fam.data[0];
  assert.equal((await api("GET", "/auth/me", { token: u.token })).data.family.length, 1);
  const doctor = (await browse("/doctors")).data[0];
  const slot = await firstOpenSlot(doctor.id);
  const other = await makeUser();
  assert.equal((await api("POST", "/appointments", { token: other.token, body: { doctor_id: doctor.id, ...slot, member_id: member.id } })).status, 400);
  const appt = await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...slot, member_id: member.id } });
  assert.ok(appt.status < 300);
  assert.equal(appt.data.for_member.name, "Riya");
  const renamed = await api("PUT", `/auth/me/family/${member.id}`, { token: u.token, body: { name: "Riya S", relation: "Child" } });
  assert.equal(renamed.data[0].name, "Riya S");
  assert.equal((await api("DELETE", `/auth/me/family/${member.id}`, { token: u.token })).data.length, 0);
  // The appointment keeps its copy of the name.
  const mine = (await api("GET", "/appointments", { token: u.token })).data;
  assert.equal(mine[0].for_member.name, "Riya");
});

test("calendar invite downloads for your own appointment only", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[1];
  const appt = (await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id)) } })).data;
  const res = await fetch(`${BASE}/appointments/${appt.id}/calendar.ics`, { headers: { Authorization: `Bearer ${u.token}` } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/calendar/);
  const ics = await res.text();
  assert.match(ics, /BEGIN:VCALENDAR[\s\S]*DTSTART:\d{8}T\d{6}Z[\s\S]*END:VCALENDAR/);
  assert.match(ics, new RegExp(`UID:appointment-${appt.id}@`));
  const other = await makeUser();
  assert.equal((await api("GET", `/appointments/${appt.id}/calendar.ics`, { token: other.token })).status, 404);
});

test("waitlist: only for full days, notified when a slot frees up", async () => {
  const doctor = (await browse("/doctors")).data.find((d) => d.availability.slot_minutes >= 30) || (await browse("/doctors")).data[2];
  const waiter = await makeUser();
  const open = await firstOpenSlot(doctor.id);
  assert.equal((await api("POST", "/waitlist", { token: waiter.token, body: { doctor_id: doctor.id, date: open.date } })).status, 400);
  const { date, bookings } = await fullDay(doctor);
  const joined = await api("POST", "/waitlist", { token: waiter.token, body: { doctor_id: doctor.id, date } });
  assert.equal(joined.status, 201, JSON.stringify(joined.data));
  assert.equal((await api("POST", "/waitlist", { token: waiter.token, body: { doctor_id: doctor.id, date } })).status, 409);
  assert.equal((await api("GET", "/waitlist", { token: waiter.token })).data.length, 1);
  // Someone cancels: the waiter gets a bell notification and leaves the list.
  assert.ok((await api("POST", `/appointments/${bookings[0].id}/cancel`, { token: bookings[0].token })).status < 300);
  const bell = (await api("GET", "/notifications", { token: waiter.token })).data;
  assert.ok(bell.items.some((n) => n.title === "A slot opened up"));
  assert.equal((await api("GET", "/waitlist", { token: waiter.token })).data.length, 0);
});

test("notifications: booking creates one; mark read", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[0];
  await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id)) } });
  let bell = (await api("GET", "/notifications", { token: u.token })).data;
  assert.ok(bell.unread >= 1);
  assert.equal(bell.items[0].title, "Appointment confirmed");
  await api("POST", "/notifications/read", { token: u.token, body: {} });
  bell = (await api("GET", "/notifications", { token: u.token })).data;
  assert.equal(bell.unread, 0);
});

test("doctor applications, prescriptions guard, photo upload and the activity log", async () => {
  const admin = (await api("POST", "/auth/login", { body: { username: ADMIN, password: "secret123" } })).data.access_token;
  const applicant = await makeUser();
  const bad = await api("POST", "/doctor-applications", { token: applicant.token, body: { name: "X" } });
  assert.equal(bad.status, 400);
  const form = { name: "Asha Rao", speciality: "Cardiology", degree: "MBBS, MD", registration_no: "MCI-12345", phone: "9999999999", fees: 700, experience: "8 Years" };
  const applied = await api("POST", "/doctor-applications", { token: applicant.token, body: form });
  assert.equal(applied.status, 201, JSON.stringify(applied.data));
  assert.equal((await api("POST", "/doctor-applications", { token: applicant.token, body: form })).status, 409);
  assert.equal((await api("GET", "/admin/applications", { token: applicant.token })).status, 403);
  const approved = await api("POST", `/admin/applications/${applied.data.id}/approve`, { token: admin, body: { note: "Welcome" } });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const me = (await api("GET", "/auth/me", { token: applicant.token })).data;
  assert.equal(me.doctor_id, approved.data.doctor_id);
  const doc = (await browse(`/doctors/${me.doctor_id}`)).data;
  assert.equal(doc.name, "Dr. Asha Rao");
  assert.equal((await api("POST", `/admin/applications/${applied.data.id}/reject`, { token: admin })).status, 400);

  // Prescriptions: not before the visit, and only by that doctor.
  const patient = await makeUser();
  const appt = (await api("POST", "/appointments", { token: patient.token, body: { doctor_id: me.doctor_id, ...(await firstOpenSlot(me.doctor_id)) } })).data;
  const rx = { medicines: [{ name: "Paracetamol", dosage: "500 mg", frequency: "Twice a day", duration: "3 days" }] };
  assert.equal((await api("PUT", `/doctor/appointments/${appt.id}/prescription`, { token: applicant.token, body: rx })).status, 400);
  assert.equal((await api("PUT", `/doctor/appointments/${appt.id}/prescription`, { token: patient.token, body: rx })).status, 403);
  assert.equal((await api("GET", `/prescriptions/${appt.id}`, { token: patient.token })).status, 404);

  // Photo: real PNG accepted, fake rejected.
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000a49444154789c6300010000050001" + "0d0a2db40000000049454e44ae426082", "hex");
  const upload = async (bytes, type) => {
    const fd = new FormData();
    fd.append("photo", new Blob([bytes], { type }), "p.png");
    const r = await fetch(`${BASE}/admin/doctors/${me.doctor_id}/photo`, { method: "POST", headers: { Authorization: `Bearer ${admin}` }, body: fd });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await upload(Buffer.from("<html>"), "image/png")).status, 400);
  const up = await upload(png, "image/png");
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const served = await fetch(up.data.image);
  assert.equal(served.status, 200);

  const log = (await api("GET", "/admin/audit", { token: admin })).data;
  assert.ok(log.some((e) => e.action === "Approved doctor application" && e.admin_email === ADMIN));
  assert.ok(log.some((e) => e.action === "Changed doctor photo"));
  assert.equal((await api("GET", "/admin/audit", { token: patient.token })).status, 403);
});

test("notifications: clear one, clear all, view all", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data[0];
  for (const skip of [0, 1]) await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id, skip)) } });
  let bell = (await api("GET", "/notifications?all=1", { token: u.token })).data;
  assert.equal(bell.items.length, 2);
  assert.equal((await api("DELETE", `/notifications/${bell.items[0].id}`, { token: u.token })).status, 200);
  const other = await makeUser();
  assert.equal((await api("DELETE", `/notifications/${bell.items[1].id}`, { token: other.token })).status, 404);
  assert.equal((await api("GET", "/notifications", { token: u.token })).data.items.length, 1);
  assert.equal((await api("DELETE", "/notifications", { token: u.token })).status, 200);
  bell = (await api("GET", "/notifications", { token: u.token })).data;
  assert.equal(bell.items.length + bell.unread, 0);
});

test("medical records: stored, returned byte-for-byte, private, deletable", async () => {
  const u = await makeUser();
  const other = await makeUser();
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(3000, 65), Buffer.from("\n%%EOF")]);
  const send = async (bytes, type, name) => {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type }), name);
    fd.append("title", "Blood test");
    const r = await fetch(`${BASE}/records`, { method: "POST", headers: { Authorization: `Bearer ${u.token}` }, body: fd });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await send(Buffer.from("<script>"), "application/pdf", "fake.pdf")).status, 400);
  const up = await send(pdf, "application/pdf", "report.pdf");
  assert.equal(up.status, 201, JSON.stringify(up.data));
  assert.ok(!("stored_name" in up.data));
  const get = (token) => fetch(`${BASE}/records/${up.data.id}/file`, { headers: { Authorization: `Bearer ${token}` } });
  const mine = await get(u.token);
  assert.equal(mine.status, 200);
  assert.ok(Buffer.from(await mine.arrayBuffer()).equals(pdf));
  assert.equal((await get(other.token)).status, 404);
  assert.equal((await api("DELETE", `/records/${up.data.id}`, { token: u.token })).status, 200);
  assert.equal((await get(u.token)).status, 404);
});

// ---------- payments (stand-in gateway) ----------
const FAKE_SECRET = "fake-test-secret";
const sign = (payload) => crypto.createHmac("sha256", FAKE_SECRET).update(payload).digest("hex");

test("online payment: pay, verify signature, then refund on cancel", async () => {
  const u = await makeUser();
  const cfg = (await api("GET", "/payments/config")).data;
  assert.equal(cfg.online, true);
  const doctor = (await browse("/doctors")).data.find((d) => d.fees > 0);
  const slot = await firstOpenSlot(doctor.id, 2);
  const booked = await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...slot, pay: "online" } });
  assert.equal(booked.status, 201, JSON.stringify(booked.data));
  assert.equal(booked.data.payment.status, "pending");
  assert.equal(booked.data.payment.amount, doctor.fees * 100);
  const { checkout } = booked.data;
  assert.ok(checkout.order_id && checkout.key);
  // Not confirmed until paid.
  let bell = (await api("GET", "/notifications", { token: u.token })).data;
  assert.ok(!bell.items.some((n) => n.title === "Appointment confirmed"));

  const pid = "pay_test_123";
  const bad = await api("POST", "/payments/verify", { token: u.token, body: { appointment_id: booked.data.id, razorpay_order_id: checkout.order_id, razorpay_payment_id: pid, razorpay_signature: "nope" } });
  assert.equal(bad.status, 400);
  const ok = await api("POST", "/payments/verify", { token: u.token, body: { appointment_id: booked.data.id, razorpay_order_id: checkout.order_id, razorpay_payment_id: pid, razorpay_signature: sign(`${checkout.order_id}|${pid}`) } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.payment.status, "paid");
  bell = (await api("GET", "/notifications", { token: u.token })).data;
  assert.ok(bell.items.some((n) => n.title === "Appointment confirmed"));

  // Cancelling well ahead refunds in full.
  const cancelled = await api("POST", `/appointments/${booked.data.id}/cancel`, { token: u.token });
  assert.equal(cancelled.data.payment.status, "refunded");
  assert.equal(cancelled.data.payment.refunds[0].amount, doctor.fees * 100);
});

test("payment webhook: signed events mark paid; bad signatures rejected", async () => {
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data.find((d) => d.fees > 0);
  const booked = (await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id, 3)), pay: "online" } })).data;
  const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_hook_1", order_id: booked.checkout.order_id } } } });
  const post = (sig) => fetch(`${BASE}/payments/webhook`, { method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": sig }, body });
  assert.equal((await post("forged")).status, 400);
  assert.equal((await post(sign(body))).status, 200);
  const mine = (await api("GET", "/appointments", { token: u.token })).data.find((a) => a.id === booked.id);
  assert.equal(mine.payment.status, "paid");
  assert.equal(mine.payment.payment_id, "pay_hook_1");
});

test("pay at clinic, admin marks paid, partial refund, revenue on dashboard", async () => {
  const admin = (await api("POST", "/auth/login", { body: { username: ADMIN, password: "secret123" } })).data.access_token;
  const u = await makeUser();
  const doctor = (await browse("/doctors")).data.find((d) => d.fees > 0);
  const clinic = (await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id, 4)), pay: "clinic" } })).data;
  assert.equal(clinic.payment.status, "unpaid");
  assert.equal((await api("POST", `/admin/appointments/${clinic.id}/mark-paid`, { token: admin, body: { method: "bitcoin" } })).status, 400);
  const paid = await api("POST", `/admin/appointments/${clinic.id}/mark-paid`, { token: admin, body: { method: "upi" } });
  assert.equal(paid.data.payment.status, "paid");
  assert.equal((await api("POST", `/admin/appointments/${clinic.id}/refund`, { token: admin, body: {} })).status, 400); // clinic money isn't refunded online

  const online = (await api("POST", "/appointments", { token: u.token, body: { doctor_id: doctor.id, ...(await firstOpenSlot(doctor.id, 5)), pay: "online" } })).data;
  const pid = "pay_partial";
  await api("POST", "/payments/verify", { token: u.token, body: { appointment_id: online.id, razorpay_order_id: online.checkout.order_id, razorpay_payment_id: pid, razorpay_signature: sign(`${online.checkout.order_id}|${pid}`) } });
  const part = await api("POST", `/admin/appointments/${online.id}/refund`, { token: admin, body: { amount: 100, reason: "Goodwill" } });
  assert.equal(part.status, 200, JSON.stringify(part.data));
  assert.equal(part.data.payment.status, "partially_refunded");
  const stats = (await api("GET", "/admin/stats", { token: admin })).data;
  assert.ok(stats.money.collected >= doctor.fees * 200);
  assert.ok(stats.money.refunded >= 10000);
  assert.equal(stats.money.net, stats.money.collected - stats.money.refunded);
  assert.ok((await api("GET", "/admin/audit", { token: admin })).data.some((e) => e.action === "Refunded payment"));
});

test("assistant: emergencies and the built-in guide work without the AI or a login", async () => {
  const ask = async (...texts) =>
    (await api("POST", "/assistant", { body: { messages: texts.map((content) => ({ role: "user", content })) } })).data;
  assert.equal((await api("GET", "/assistant/status")).data.enabled, false);

  for (const text of ["My father has crushing chest pain", "there is pain in my chest", "sudden loss of vision", "she is having a fit", "I can’t breathe", "I am breathless", "breathing difficulty since morning", "difficulty in breathing"]) {
    const sos = await ask(text);
    assert.equal(sos.urgency, "emergency", text);
    assert.match(sos.advice, /112/);
    assert.equal(sos.doctors.length, 0);
  }

  // A later, milder message doesn't cancel the warning.
  assert.equal((await ask("I have chest pain", "It started this morning")).urgency, "emergency");
  assert.equal((await ask("I can’t sleep because of my knee")).urgency, "urgent");

  const cases = [
    ["Toothache on the left side when I drink cold water", "Dentistry"],
    ["Itchy red patches on my arms for two weeks", "General Physician"],
    ["Heartburn after dinner", "General Physician"],
    ["My blood pressure has been high", "Cardiology"],
    ["Headache with fever and cough", "General Physician"],
    ["Migraine twice a week", "Neurology"],
    ["Red, itchy eyes", "Ophthalmology"],
    ["I need a flu shot", "Vaccination"],
    ["something feels off", "General Physician"],
  ];
  for (const [text, dept] of cases) {
    const r = await ask(text);
    assert.equal(r.department, dept, text);
    assert.equal(r.source, "guide");
    assert.ok(r.doctors.length && r.doctors.every((d) => d.speciality === dept), text);
  }
  assert.equal((await ask("My baby has a fever")).urgency, "urgent");
  assert.equal((await ask("I need a flu shot")).urgency, "routine");
  assert.ok((await ask("something feels off")).follow_up_question);
  assert.equal((await ask("something feels off", "it's my tooth")).department, "Dentistry");
  assert.equal((await api("POST", "/assistant", { body: { messages: [] } })).status, 400);
  // An expired or broken login is treated as a visitor, not an error.
  assert.equal((await api("POST", "/assistant", { token: "bad", body: { messages: [{ role: "user", content: "cough" }] } })).status, 200);
});

test("doctor login: a failed link keeps the login that already works", async () => {
  const admin = (await api("POST", "/auth/login", { body: { username: ADMIN, password: "secret123" } })).data.access_token;
  const suffix = Date.now();
  const [first, second] = [`doc1_${suffix}@example.com`, `doc2_${suffix}@example.com`];
  const a = await makeUser(first);
  const b = await makeUser(second);
  const link = (id, email) => api("PUT", `/admin/doctors/${id}/account`, { token: admin, body: { email } });
  const portal = async (u) => (await api("GET", "/doctor/me", { token: u.token })).status;

  assert.equal((await link(3, first)).status, 200);
  assert.equal((await link(4, second)).status, 200);
  assert.equal((await link(3, "nobody@example.com")).status, 400); // no such account
  assert.equal(await portal(a), 200);
  assert.equal((await link(3, second)).status, 400); // already another doctor's login
  assert.equal(await portal(a), 200);
  assert.equal(await portal(b), 200);
  assert.equal((await link(4, "")).status, 200); // unlinking still works
  assert.equal(await portal(b), 403);
  assert.equal((await link(3, second)).status, 200); // and so does moving to a new account
  assert.equal(await portal(a), 403);
  assert.equal(await portal(b), 200);
});

test("visitors only see who the doctors are; the rest needs a login", async () => {
  const allowed = ["id", "name", "speciality", "degree", "experience", "image", "offers_video", "active", "rating", "review_count", "locked"];
  const onlyAllowed = (d) => assert.deepEqual(Object.keys(d).filter((k) => !allowed.includes(k)), []);
  const guest = async (url, token) => (await api("GET", url, { token })).data;

  const list = await guest("/doctors");
  assert.ok(list.length > 0);
  list.forEach(onlyAllowed);
  (await guest("/doctors/department/cardiology")).forEach(onlyAllowed);
  onlyAllowed(await guest(`/doctors/${list[0].id}`));
  onlyAllowed((await guest("/doctors", "expired-or-fake"))[0]); // a bad login counts as a visitor
  const help = await api("POST", "/assistant", { body: { messages: [{ role: "user", content: "toothache" }] } });
  assert.ok(help.data.doctors.length);
  help.data.doctors.forEach(onlyAllowed);

  // Hidden details can't be worked out by filtering or sorting either.
  const ids = (l) => l.map((d) => d.id);
  for (const q of ["max_fee=1", "available_within=0", "sort=fee_asc", "sort=soonest"]) assert.deepEqual(ids(await guest(`/doctors?${q}`)), ids(list), q);
  assert.ok((await guest("/doctors?dept=cardiology")).every((d) => d.speciality === "Cardiology"));

  for (const path of ["slots", "reviews"]) {
    assert.equal((await api("GET", `/doctors/${list[0].id}/${path}`)).status, 401);
    assert.equal((await browse(`/doctors/${list[0].id}/${path}`)).status, 200);
  }
  const full = (await browse(`/doctors/${list[0].id}`)).data;
  assert.ok(full.fees !== undefined && full.availability && !full.locked);
});

test("an old login can't change the waitlist after a password change; odd passwords are refused politely", async () => {
  const user = await makeUser();
  const changed = await api("PUT", "/auth/me/password", { token: user.token, body: { current_password: "secret123", new_password: "secret456" } });
  assert.equal(changed.status, 200);
  assert.equal((await api("DELETE", "/waitlist/1", { token: user.token })).status, 401);
  assert.equal((await api("DELETE", "/waitlist/1", { token: changed.data.access_token })).status, 404);
  assert.equal((await api("POST", "/auth/login", { body: { username: user.username, password: 12345678 } })).status, 401);
});
