import "./env.js"; // must stay first: loads .env and sets the clinic timezone
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db, save, flush } from "./db.js";
import { createStorage } from "./storage.js";
import { nameError, phoneError, emailError, passwordError, feeError, isRealDate } from "./validate.js";
import { gateway, REFUND_POLICY, PAYMENT_HOLD_MINUTES } from "./payments.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import {
  sendVerificationCode,
  sendPasswordResetCode,
  sendContactMessage,
  sendAppointmentEmail,
  sendNotice,
  emailEnabled,
} from "./mailer.js";
import { buildIcs } from "./ics.js";
import { assistantEnabled, looksLikeEmergency, EMERGENCY_ADVICE, suggestDoctor, Anthropic } from "./assistant.js";
import { guideTo } from "./guide.js";

const CODE_TTL_MS = 10 * 60 * 1000; // verification codes expire after 10 minutes

const PORT = process.env.PORT || 8000;
const IS_PROD = process.env.NODE_ENV === "production";
const DEV_SECRET = "dev-secret-change-me";
const JWT_SECRET = process.env.JWT_SECRET || DEV_SECRET;

// In production, refuse to start with settings that would make logins forgeable.
if (IS_PROD && (JWT_SECRET === DEV_SECRET || JWT_SECRET === "change-me" || JWT_SECRET.length < 32)) {
  console.error("JWT_SECRET must be set to a random string of at least 32 characters in production.");
  process.exit(1);
}

// CORS_ORIGIN: comma-separated frontend addresses allowed to call the API, e.g.
// https://healthconnect.example.com. Empty means any origin (fine for local development only).
const allowedOrigins = (process.env.CORS_ORIGIN || "").split(",").map((o) => o.trim()).filter(Boolean);
if (IS_PROD && allowedOrigins.length === 0) console.warn("Warning: CORS_ORIGIN is not set, so any website can call this API.");

const app = express();
app.disable("x-powered-by");
// Behind a hosting proxy (Render, Railway, Nginx...), this makes req.ip the visitor's real address.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : {}));
// Razorpay webhooks are verified against the exact bytes sent, so this route reads the raw body.
app.post("/payments/webhook", express.raw({ type: "*/*", limit: "100kb" }), (req, res) => handlePaymentWebhook(req, res));
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

// Simple in-memory rate limit: at most `max` requests per IP in `windowMs` for one route group.
function rateLimit(name, max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    if (process.env.NODE_ENV === "test") return next(); // the automated tests sign up many users
    const now = Date.now();
    const key = `${name}:${req.ip}`;
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      const wait = Math.ceil((windowMs - (now - recent[0])) / 60000);
      return res.status(429).json({ detail: `Too many attempts. Please try again in ${wait} minute${wait === 1 ? "" : "s"}.` });
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
const FIFTEEN_MIN = 15 * 60 * 1000;
app.use("/auth/login", rateLimit("login", 10, FIFTEEN_MIN));
app.use(["/auth/signup", "/auth/resend-verification", "/auth/forgot-password"], rateLimit("codes", 10, FIFTEEN_MIN));
app.use(["/auth/verify-email", "/auth/reset-password"], rateLimit("verify", 20, FIFTEEN_MIN));

// Ids from the clock, made unique even when several records are created in the same millisecond.
let lastId = 0;
const newId = () => (lastId = Math.max(Date.now(), lastId + 1));

// ---------- in-app notifications (the bell) ----------
const MAX_NOTIFICATIONS_PER_USER = 100;
function pushNotification(userId, title, body = "", link = "") {
  if (!userId) return;
  db.notifications.push({ id: newId(), user_id: userId, title, body, link, read: false, created_at: new Date().toISOString() });
  const mine = db.notifications.filter((n) => n.user_id === userId);
  if (mine.length > MAX_NOTIFICATIONS_PER_USER) {
    const drop = new Set(mine.slice(0, mine.length - MAX_NOTIFICATIONS_PER_USER).map((n) => n.id));
    db.notifications = db.notifications.filter((n) => !drop.has(n.id));
  }
}
// The account linked to a doctor (if any), for doctor-side notifications.
const doctorUserId = (doctorId) => db.users.find((u) => u.doctor_id === doctorId)?.id;

// ---------- admin activity log ----------
const MAX_AUDIT = 2000;
function logAdmin(req, action, target = "", details = "") {
  const admin = req.adminUser;
  db.audit.push({
    id: newId(),
    admin_id: admin?.id,
    admin_email: admin?.email || "",
    action,
    target,
    details,
    created_at: new Date().toISOString(),
  });
  if (db.audit.length > MAX_AUDIT) db.audit.splice(0, db.audit.length - MAX_AUDIT);
}

// ---------- auth ----------
function requireAuth(req, res, next) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) return res.status(401).json({ detail: "Not authenticated" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ detail: "Invalid or expired token" });
  }
}

// Emails and usernames are compared without regard to case.
const normEmail = (e) => String(e ?? "").trim().toLowerCase();
const sameUsername = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const findByEmail = (email) => db.users.find((u) => normEmail(u.email) === normEmail(email));
const USERNAME_RE = /^[a-zA-Z0-9_.]{3,30}$/;

app.post("/auth/signup", async (req, res) => {
  const name = String(req.body?.name ?? "").trim().slice(0, 100);
  const username = String(req.body?.username ?? "").trim();
  const email = normEmail(req.body?.email);
  const password = String(req.body?.password ?? "");
  if (!name || !username || !email || !password) return res.status(400).send("All fields are required.");
  if (nameError(req.body?.name)) return res.status(400).send(nameError(req.body?.name));
  if (!USERNAME_RE.test(username))
    return res.status(400).send("Username must be 3-30 characters: letters, numbers, dots or underscores.");
  if (emailError(email)) return res.status(400).send(emailError(email));
  if (passwordError(req.body?.password)) return res.status(400).send(passwordError(req.body?.password));

  const findClashes = () => db.users.filter((u) => sameUsername(u.username, username) || normEmail(u.email) === email);
  const taken = (list) =>
    list.some((u) => u.verified && sameUsername(u.username, username))
      ? "That username is already taken."
      : list.some((u) => u.verified && normEmail(u.email) === email)
        ? "An account with this email already exists. Try logging in."
        : "";
  const problem = taken(findClashes());
  if (problem) return res.status(409).send(problem);

  const code = newCode();
  const user = {
    id: newId(),
    name,
    username,
    email,
    password: await bcrypt.hash(password, 10),
    verified: false,
    verification_code: code,
    verification_expires: Date.now() + CODE_TTL_MS,
    verification_sent_at: Date.now(),
  };

  try {
    await sendVerificationCode(email, name, code);
  } catch (err) {
    console.error(`[signup] could not email ${email}:`, err.message);
    return res.status(502).send("Could not send the verification email. Please try again.");
  }
  // Someone else may have signed up with the same details while the email was sending, so look again.
  const clashes = findClashes();
  if (taken(clashes)) return res.status(409).send(taken(clashes));
  // Replace any earlier unverified sign-ups that used this username or email.
  db.users = db.users.filter((u) => !clashes.includes(u));
  db.users.push(user);
  save();
  res
    .status(201)
    .send(emailEnabled ? "Signup successful. Check your email for the verification code." : "Signup successful. Check the server console for your verification code.");
});

app.post("/auth/verify-email", (req, res) => {
  const { email, verification_code } = req.body || {};
  const user = findByEmail(email);
  if (!user || !user.verification_code) return res.status(400).send("Invalid verification code.");
  if (Date.now() > (user.verification_expires ?? Infinity) || (user.verification_attempts || 0) >= MAX_CODE_ATTEMPTS)
    return res.status(400).send("This code has expired. Click \"Resend code\" to get a new one.");
  if (user.verification_code !== String(verification_code ?? "").trim()) {
    user.verification_attempts = (user.verification_attempts || 0) + 1;
    save();
    return res.status(400).send("Invalid verification code.");
  }
  user.verified = true;
  delete user.verification_code;
  delete user.verification_expires;
  delete user.verification_attempts;
  delete user.verification_sent_at;
  save();
  res.json({ message: "Email verified" });
});

const RESEND_COOLDOWN_MS = 60 * 1000;

// Sends a fresh code to an account that signed up but hasn't verified yet.
app.post("/auth/resend-verification", async (req, res) => {
  const email = normEmail(req.body?.email);
  const user = findByEmail(email);
  if (!user) return res.status(404).send("No sign-up found for this email. Please sign up again.");
  if (user.verified) return res.status(400).send("This email is already verified. Please log in.");
  const wait = (user.verification_sent_at || 0) + RESEND_COOLDOWN_MS - Date.now();
  if (wait > 0) return res.status(429).send(`Please wait ${Math.ceil(wait / 1000)} seconds before requesting another code.`);
  const code = newCode();
  try {
    await sendVerificationCode(user.email, user.name, code);
  } catch (err) {
    console.error(`[resend-verification] could not email ${email}:`, err.message);
    return res.status(502).send("Could not send the verification email. Please try again.");
  }
  Object.assign(user, {
    verification_code: code,
    verification_expires: Date.now() + CODE_TTL_MS,
    verification_attempts: 0,
    verification_sent_at: Date.now(),
  });
  save();
  res.send("A new code has been sent.");
});

app.post("/auth/login", async (req, res) => {
  const { username, password } = req.body || {};
  // Accepts username or email, in any letter case. A verified account wins over an unverified one.
  const matches = db.users.filter((u) => sameUsername(u.username, username) || normEmail(u.email) === normEmail(username));
  const user = matches.find((u) => u.verified) || matches[0];
  if (!user || !(await bcrypt.compare(String(password ?? ""), user.password)))
    return res.status(401).json({ detail: "Invalid username or password." });
  if (!user.verified) return res.status(403).json({ detail: "Please verify your email first." });
  res.json({ access_token: issueToken(user), token_type: "bearer" });
});

// Tokens carry the user's token_version. Changing or resetting the password bumps
// it, which logs out every device that still holds an older token.
function issueToken(user) {
  return jwt.sign({ id: user.id, username: user.username, v: user.token_version || 0 }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

const MAX_CODE_ATTEMPTS = 5;
const newCode = () => String(crypto.randomInt(100000, 1000000));

// Always answers the same way, so this can't be used to find out who has an account.
app.post("/auth/forgot-password", async (req, res) => {
  const email = normEmail(req.body?.email);
  const reply = () =>
    res.json({ message: "If an account exists for that email, a reset code has been sent." });
  const user = db.users.find((u) => normEmail(u.email) === email && u.verified);
  if (!user) return reply();
  const code = newCode();
  try {
    await sendPasswordResetCode(user.email, user.name, code);
  } catch (err) {
    console.error(`[forgot-password] could not email ${email}:`, err.message);
    return res.status(502).json({ detail: "Could not send the reset email. Please try again." });
  }
  Object.assign(user, { reset_code: code, reset_expires: Date.now() + CODE_TTL_MS, reset_attempts: 0 });
  save();
  reply();
});

app.post("/auth/reset-password", async (req, res) => {
  const { email, code, new_password } = req.body || {};
  const user = db.users.find((u) => normEmail(u.email) === normEmail(email) && u.verified);
  const invalid = () => res.status(400).json({ detail: "Invalid or expired reset code." });
  if (!user?.reset_code) return invalid();
  if (Date.now() > user.reset_expires || user.reset_attempts >= MAX_CODE_ATTEMPTS) {
    delete user.reset_code;
    save();
    return res.status(400).json({ detail: "This reset code has expired. Please request a new one." });
  }
  if (user.reset_code !== String(code ?? "").trim()) {
    user.reset_attempts += 1;
    save();
    return invalid();
  }
  if (passwordError(new_password)) return res.status(400).json({ detail: passwordError(new_password) });
  user.password = await bcrypt.hash(new_password, 10);
  user.token_version = (user.token_version || 0) + 1;
  delete user.reset_code;
  delete user.reset_expires;
  delete user.reset_attempts;
  save();
  res.json({ message: "Password reset. You can now log in with your new password." });
});

// ---------- profile ----------
const PROFILE_FIELDS = ["name", "phone", "gender", "dob", "address"];

// True for a real calendar date (YYYY-MM-DD) that isn't in the future and is after 1900.
function validPastDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && y >= 1900 && dt <= new Date();
}

function publicUser(u) {
  const { id, name, username, email, phone = "", gender = "", dob = "", address = "" } = u;
  const doctor = u.doctor_id ? db.doctors.find((d) => d.id === u.doctor_id && d.active !== false) : null;
  return {
    id, name, username, email, phone, gender, dob, address,
    photo: u.photo || "",
    family: u.family || [],
    is_admin: isAdmin(u),
    doctor_id: doctor ? doctor.id : null,
  };
}

// Admins are the accounts whose email is listed in ADMIN_EMAILS (comma-separated).
function isAdmin(user) {
  const admins = (process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return Boolean(user?.verified && admins.includes(user.email.toLowerCase()));
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    const user = currentUser(req, res);
    if (!user) return;
    if (!isAdmin(user)) return res.status(403).json({ detail: "Admins only." });
    req.adminUser = user;
    next();
  });
}

function currentUser(req, res) {
  const user = db.users.find((u) => u.id === req.user.id);
  if (!user) {
    res.status(401).json({ detail: "Account no longer exists. Please log in again." });
    return null;
  }
  if ((req.user.v || 0) !== (user.token_version || 0)) {
    res.status(401).json({ detail: "Your password was changed. Please log in again." });
    return null;
  }
  return user;
}

app.get("/auth/me", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (user) res.json(publicUser(user));
});

app.put("/auth/me", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const body = req.body || {};
  if ("name" in body && nameError(body.name)) return res.status(400).json({ detail: nameError(body.name) });
  if (phoneError(body.phone)) return res.status(400).json({ detail: phoneError(body.phone) });
  if (body.address && String(body.address).trim().length > 300)
    return res.status(400).json({ detail: "Address can be up to 300 characters." });
  if (body.gender && !["male", "female", "other"].includes(body.gender))
    return res.status(400).json({ detail: "Invalid gender." });
  if (body.dob && !validPastDate(String(body.dob)))
    return res.status(400).json({ detail: "Enter a valid date of birth." });
  for (const f of PROFILE_FIELDS) if (f in body) user[f] = String(body[f] ?? "").trim().slice(0, 300);
  save();
  res.json(publicUser(user));
});

app.put("/auth/me/password", requireAuth, async (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const { current_password, new_password } = req.body || {};
  if (!(await bcrypt.compare(String(current_password ?? ""), user.password)))
    return res.status(400).json({ detail: "Current password is incorrect." });
  if (passwordError(new_password)) return res.status(400).json({ detail: passwordError(new_password) });
  if (await bcrypt.compare(new_password, user.password))
    return res.status(400).json({ detail: "Choose a new password that's different from the current one." });
  user.password = await bcrypt.hash(new_password, 10);
  user.token_version = (user.token_version || 0) + 1; // log out other devices
  save();
  // A fresh token keeps this device logged in.
  res.json({ message: "Password updated", access_token: issueToken(user), token_type: "bearer" });
});

// ---------- doctors ----------
// Doctors an admin removed are kept (old appointments still point to them) but hidden.
const activeDoctors = () => db.doctors.filter((d) => d.active !== false);

// Earliest open slot in the next 14 days, as { date, time }, or null.
function nextAvailable(doctor) {
  const now = new Date();
  for (let i = 0; i < 14; i++) {
    const date = toLocalDateString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
    const free = openSlotTimes(doctor, date, now)[0];
    if (free) return { date, time: free };
  }
  return null;
}

// What visitors who aren't logged in may see. Fees, free times, hours, addresses, phone
// numbers and reviews need an account. `locked` tells the page to offer a login.
const visitorDoctor = (d) => ({
  id: d.id, name: d.name, speciality: d.speciality, degree: d.degree, experience: d.experience, image: d.image,
  offers_video: d.offers_video !== false, active: d.active !== false, ...ratingOf(d.id), locked: true,
});

// Optional filters: q (name or department), dept, max_fee, available_within (days),
// sort = name | fee_asc | fee_desc | soonest | rating.
app.get("/doctors", (req, res) => {
  const visitor = !optionalUser(req);
  const { q = "", dept = "" } = req.query;
  // Filtering or sorting by a hidden detail would give it away, so visitors can't.
  const { max_fee, available_within } = visitor ? {} : req.query;
  const sort = visitor && !["name", "rating"].includes(req.query.sort) ? "" : req.query.sort || "";
  const needle = String(q).trim().toLowerCase();
  let list = activeDoctors().map((d) => ({ ...d, next_available: nextAvailable(d), ...ratingOf(d.id) }));
  if (needle)
    list = list.filter((d) => d.name.toLowerCase().includes(needle) || d.speciality.toLowerCase().includes(needle));
  if (dept) list = list.filter((d) => d.speciality.toLowerCase() === String(dept).toLowerCase());
  if (max_fee !== undefined && max_fee !== "") list = list.filter((d) => d.fees <= Number(max_fee));
  if (available_within) {
    const limit = new Date();
    limit.setDate(limit.getDate() + Number(available_within));
    list = list.filter((d) => d.next_available && toDate(d.next_available.date, d.next_available.time) <= limit);
  }
  const soon = (d) => (d.next_available ? `${d.next_available.date} ${d.next_available.time}` : "9999");
  const sorters = {
    name: (a, b) => a.name.localeCompare(b.name),
    fee_asc: (a, b) => a.fees - b.fees,
    fee_desc: (a, b) => b.fees - a.fees,
    soonest: (a, b) => soon(a).localeCompare(soon(b)),
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.review_count - a.review_count,
  };
  if (sorters[sort]) list.sort(sorters[sort]);
  res.json(visitor ? list.map(visitorDoctor) : list);
});

// Average star rating for a doctor; filled in by the reviews feature.
function ratingOf(doctorId) {
  const reviews = (db.reviews || []).filter((r) => r.doctor_id === doctorId);
  if (!reviews.length) return { rating: null, review_count: 0 };
  const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
  return { rating: Math.round(avg * 10) / 10, review_count: reviews.length };
}

app.get("/doctors/department", (req, res) => res.json({ departments: db.departments }));

app.get("/doctors/department/:dept", (req, res) => {
  const dept = req.params.dept.toLowerCase();
  const list = activeDoctors().filter((d) => d.speciality.toLowerCase() === dept);
  res.json(optionalUser(req) ? list : list.map(visitorDoctor));
});

// Open slots for the next `days` days (default 14), for the booking calendar.
// Each slot is available unless it's taken or already past.
app.get("/doctors/:id/slots", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const doctor = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!doctor) return res.status(404).json({ detail: "Doctor not found" });
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), MAX_DAYS_AHEAD);
  const now = new Date();
  const result = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const date = toLocalDateString(d);
    const open = new Set(openSlotTimes(doctor, date, now));
    const slots = doctorSlotTimes(doctor, date).map((time) => ({ time, available: open.has(time) }));
    result.push({ date, working: slots.length > 0, slots });
  }
  res.json(result);
});

app.get("/doctors/:id", (req, res) => {
  const doctor = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!doctor) return res.status(404).json({ detail: "Doctor not found" });
  res.json(optionalUser(req) ? { ...doctor, ...ratingOf(doctor.id) } : visitorDoctor(doctor));
});

// Newest first. Only the reviewer's first name is shown, for privacy.
app.get("/doctors/:id/reviews", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const list = db.reviews
    .filter((r) => r.doctor_id === Number(req.params.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ id, rating, comment, created_at, user_id }) => {
      const name = db.users.find((u) => u.id === user_id)?.name || "Patient";
      return { id, rating, comment, created_at, author: name.split(" ")[0] };
    });
  res.json({ ...ratingOf(Number(req.params.id)), reviews: list });
});

// ---------- appointments ----------
// Appointments store a local date ("2026-12-22") and time ("09:30"); date_time is the display text.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toDate(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min);
}

function displayDateTime(date, time) {
  const dt = toDate(date, time);
  const day = dt.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const clock = dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} | ${clock}`;
}

const MAX_DAYS_AHEAD = 30;
const CONFLICT_RE = /slot is already booked|already have another appointment/;

// Checks the requested date and time. Returns an error message, or null if it's fine.
// ignoreId skips the appointment being rescheduled, so it doesn't clash with itself.
function checkSlot(date, time, { doctor, userId, ignoreId } = {}) {
  if (!DATE_RE.test(date || "") || !TIME_RE.test(time || "")) return "Choose a valid date and time.";
  const dt = toDate(date, time);
  if (isNaN(dt) || toLocalDateString(dt) !== date) return "Choose a valid date and time.";
  if (dt <= new Date()) return "That time has already passed. Choose a future time.";
  const limit = new Date();
  limit.setDate(limit.getDate() + MAX_DAYS_AHEAD);
  if (dt > limit) return `Appointments can be booked up to ${MAX_DAYS_AHEAD} days ahead.`;
  if (!doctorSlotTimes(doctor, date).includes(time))
    return `${doctor.name} isn't available at that time. Choose one of the open slots.`;

  const active = db.appointments.filter(
    (a) => a.status === "booked" && a.id !== ignoreId && a.date === date && overlaps(a, time, doctor.availability.slot_minutes)
  );
  if (active.some((a) => a.doctor_id === doctor.id))
    return "This time slot is already booked. Please choose another time.";
  if (active.some((a) => a.user_id === userId))
    return "You already have another appointment at this time.";
  return null;
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); // "09:30" -> 570

// Each appointment keeps the length it was booked with, because a doctor's slot length can
// change later. True if the appointment shares any minute with a visit at `time`.
function overlaps(a, time, minutes) {
  const start = toMin(time);
  const booked = toMin(a.time);
  return booked < start + minutes && start < booked + (a.slot_minutes || 30);
}

// Start times still free on a date: not past, and not overlapping another booking.
function openSlotTimes(doctor, date, now = new Date()) {
  const booked = db.appointments.filter((a) => a.doctor_id === doctor.id && a.status === "booked" && a.date === date);
  return doctorSlotTimes(doctor, date).filter(
    (t) => toDate(date, t) > now && !booked.some((a) => overlaps(a, t, doctor.availability.slot_minutes))
  );
}

// All slot start times on a date from the doctor's working hours, e.g. ["09:00", "09:30", ...].
// A doctor without availability set has no slots.
function doctorSlotTimes(doctor, date) {
  const av = doctor?.availability;
  if (!av || doctor.active === false || !DATE_RE.test(date)) return [];
  if (onLeave(doctor.id, date)) return [];
  if (!av.days.includes(toDate(date, "00:00").getDay())) return [];
  const pad = (n) => String(n).padStart(2, "0");
  const times = [];
  for (let m = toMin(av.start); m + av.slot_minutes <= toMin(av.end); m += av.slot_minutes)
    times.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  return times;
}

function toLocalDateString(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function withDoctor(a) {
  const review = db.reviews.find((r) => r.appointment_id === a.id);
  return {
    ...a,
    doctor: db.doctors.find((d) => d.id === a.doctor_id) || null,
    review: review ? { rating: review.rating, comment: review.comment } : null,
  };
}

function findOwnAppointment(req, res) {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id) && a.user_id === req.user.id);
  if (!appt) res.status(404).json({ detail: "Appointment not found." });
  return appt;
}

app.get("/appointments", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const mine = db.appointments
    .filter((a) => a.user_id === req.user.id)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    .map(withDoctor);
  res.json(mine);
});

// Emails the patient about a change. The change is already saved, so a failed email is only logged.
// Also adds a bell notification for the patient, and for the doctor when a booking changes.
const BELL_COPY = {
  booked: "Appointment confirmed",
  rescheduled: "Appointment rescheduled",
  cancelled: "Appointment cancelled",
  reminder_day: "Appointment tomorrow",
  reminder_hour: "Appointment in 1 hour",
};
function notify(kind, user, appt, doctor) {
  sendAppointmentEmail(kind, user, appt, doctor).catch((err) =>
    console.error(`[appointments] could not send ${kind} email to ${user.email}:`, err.message)
  );
  const reason = appt.cancel_reason ? ` ${appt.cancel_reason}` : "";
  pushNotification(user.id, BELL_COPY[kind], `${doctor.name}, ${appt.date_time}.${kind === "cancelled" ? reason : ""}`, "/appointments");
  if (["booked", "rescheduled", "cancelled"].includes(kind)) {
    const patientName = appt.for_member?.name || user.name;
    const doctorTitle = { booked: "New booking", rescheduled: "Booking moved", cancelled: "Booking cancelled" }[kind];
    pushNotification(doctorUserId(doctor.id), doctorTitle, `${patientName}, ${appt.date_time}`, "/doctor-portal");
  }
}

// ---------- waitlist ----------
// When a slot frees up on a doctor's day, everyone waiting for that day is told
// (email + bell) and taken off the list; whoever books first gets it.
function slotFreed(doctor, date) {
  if (!doctor || !date || toDate(date, "23:59") < new Date()) return;
  const waiting = db.waitlist.filter((w) => w.doctor_id === doctor.id && w.date === date);
  if (!waiting.length) return;
  const nice = displayDateTime(date, "00:00").split(",").slice(0, 2).join(",");
  for (const w of waiting) {
    const user = db.users.find((u) => u.id === w.user_id);
    if (!user) continue;
    const body = `A slot just opened with ${doctor.name} on ${nice}. Book it soon. It goes to whoever books first.`;
    pushNotification(user.id, "A slot opened up", body, `/appointment/${doctor.id}`);
    sendNotice(user, `Slot available: ${doctor.name}`, body).catch((err) => console.error("[waitlist] email failed:", err.message));
  }
  const notified = new Set(waiting.map((w) => w.id));
  db.waitlist = db.waitlist.filter((w) => !notified.has(w.id));
}

app.get("/waitlist", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const today = toLocalDateString(new Date());
  res.json(
    db.waitlist
      .filter((w) => w.user_id === req.user.id && w.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((w) => {
        const d = db.doctors.find((x) => x.id === w.doctor_id);
        return { ...w, doctor: d ? { id: d.id, name: d.name, speciality: d.speciality, image: d.image } : null };
      })
  );
});

app.post("/waitlist", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const doctor = activeDoctors().find((d) => d.id === Number(req.body?.doctor_id));
  const date = String(req.body?.date || "");
  if (!doctor) return res.status(400).json({ detail: "Unknown doctor." });
  if (!DATE_RE.test(date) || date < toLocalDateString(new Date())) return res.status(400).json({ detail: "Choose a valid day." });
  const times = doctorSlotTimes(doctor, date);
  if (!times.length) return res.status(400).json({ detail: `${doctor.name} doesn't see patients that day.` });
  const now = new Date();
  if (openSlotTimes(doctor, date, now).length)
    return res.status(400).json({ detail: "There are still open slots that day. Book one instead." });
  if (db.waitlist.some((w) => w.user_id === user.id && w.doctor_id === doctor.id && w.date === date))
    return res.status(409).json({ detail: "You're already on the waitlist for that day." });
  const entry = { id: newId(), user_id: user.id, doctor_id: doctor.id, date, created_at: now.toISOString() };
  db.waitlist.push(entry);
  save();
  res.status(201).json(entry);
});

app.delete("/waitlist/:id", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const i = db.waitlist.findIndex((w) => w.id === Number(req.params.id) && w.user_id === req.user.id);
  if (i === -1) return res.status(404).json({ detail: "Not on that waitlist." });
  db.waitlist.splice(i, 1);
  save();
  res.json({ message: "Removed from the waitlist." });
});

// Calendar invite for one of your appointments.
app.get("/appointments/:id/calendar.ics", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const appt = findOwnAppointment(req, res);
  if (!appt) return;
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  if (!doctor || !appt.date) return res.status(400).json({ detail: "This appointment can't be added to a calendar." });
  res.type("text/calendar");
  res.setHeader("Content-Disposition", `attachment; filename="appointment-${appt.id}.ics"`);
  res.send(buildIcs(appt, doctor));
});

app.post("/appointments", requireAuth, async (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const { doctor_id, date, time } = req.body || {};
  const payOnline = req.body?.pay === "online";
  if (payOnline && !gateway) return res.status(400).json({ detail: "Online payment isn't available yet. Choose to pay at the clinic." });
  const mode = req.body?.mode === "video" ? "video" : "in_person";
  const doctor = db.doctors.find((d) => d.id === Number(doctor_id));
  if (!doctor || doctor.active === false) return res.status(400).json({ detail: "This doctor isn't taking bookings." });
  if (mode === "video" && doctor.offers_video === false)
    return res.status(400).json({ detail: `${doctor.name} only sees patients in the clinic.` });
  // Booking for a family member saved on the profile (member_id), or for yourself.
  let forMember;
  if (req.body?.member_id) {
    const m = (user.family || []).find((x) => x.id === Number(req.body.member_id));
    if (!m) return res.status(400).json({ detail: "That family member wasn't found. Add them on your profile first." });
    forMember = { id: m.id, name: m.name, relation: m.relation, dob: m.dob || "", gender: m.gender || "" };
  }
  const problem = checkSlot(date, time, { doctor, userId: req.user.id });
  if (problem) return res.status(CONFLICT_RE.test(problem) ? 409 : 400).json({ detail: problem });
  const appointment = {
    id: newId(),
    for_member: forMember,
    user_id: req.user.id,
    doctor_id: doctor.id,
    date,
    time,
    slot_minutes: doctor.availability.slot_minutes,
    date_time: displayDateTime(date, time),
    mode,
    // An unguessable Jitsi Meet room, shared only with the patient and the doctor.
    video_url: mode === "video" ? `https://meet.jit.si/HealthConnect-${crypto.randomUUID()}` : undefined,
    status: "booked",
    payment: newPayment(doctor, payOnline),
    created_at: new Date().toISOString(),
  };
  // An online booking holds the slot while the patient pays; unpaid holds expire.
  if (appointment.payment.status === "pending")
    appointment.hold_expires_at = new Date(Date.now() + PAYMENT_HOLD_MINUTES * 60000).toISOString();
  db.appointments.push(appointment); // reserve the slot before waiting on Razorpay
  const leaveWaitlist = () => {
    db.waitlist = db.waitlist.filter((w) => !(w.user_id === user.id && w.doctor_id === doctor.id && w.date === date));
  };
  if (appointment.payment.status !== "pending") {
    leaveWaitlist();
    save();
    notify("booked", user, appointment, doctor);
    return res.status(201).json(withDoctor(appointment));
  }
  try {
    const checkout = await checkoutFor(appointment, user, doctor);
    leaveWaitlist(); // only now: if the payment can't start, they keep their place
    save();
    res.status(201).json({ ...withDoctor(appointment), checkout });
  } catch (err) {
    db.appointments = db.appointments.filter((a) => a.id !== appointment.id);
    save();
    console.error("[payments] could not create order:", err?.error?.description || err.message);
    res.status(502).json({ detail: "Couldn't start the payment. Please try again, or choose to pay at the clinic." });
  }
});

// ---------- payments ----------
const paise = (rupees) => Math.round(Number(rupees || 0) * 100);
const rupees = (p) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function newPayment(doctor, online) {
  const amount = paise(doctor.fees);
  if (amount === 0) return { method: "free", amount: 0, currency: "INR", status: "paid" };
  return { method: online ? "online" : "clinic", amount, currency: "INR", status: online ? "pending" : "unpaid" };
}

const refundedTotal = (p) => (p.refunds || []).filter((r) => r.status !== "failed").reduce((sum, r) => sum + r.amount, 0);

// Creates (or reuses) the Razorpay order and returns what the browser's checkout needs.
async function checkoutFor(appt, user, doctor) {
  if (!appt.payment.order_id) {
    const order = await gateway.createOrder({
      amount: appt.payment.amount,
      receipt: `appt_${appt.id}`,
      notes: { appointment_id: String(appt.id) },
    });
    appt.payment.order_id = order.id;
  }
  return {
    key: gateway.keyId,
    order_id: appt.payment.order_id,
    amount: appt.payment.amount,
    currency: "INR",
    name: "Health Connect",
    description: `Appointment with ${doctor.name}, ${appt.date_time}`,
    prefill: { name: user.name, email: user.email, contact: user.phone || "" },
    hold_expires_at: appt.hold_expires_at,
    test_mode: gateway.testMode,
  };
}

// Called when Razorpay confirms a payment (checkout callback or webhook). Safe to call twice.
function markPaid(appt, paymentId) {
  const p = appt.payment;
  if (!p || p.status === "paid" || p.status === "refunded" || p.status === "partially_refunded") return;
  Object.assign(p, { status: "paid", payment_id: paymentId, paid_at: new Date().toISOString() });
  delete appt.hold_expires_at;
  const user = db.users.find((u) => u.id === appt.user_id);
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  if (appt.status === "cancelled") {
    // Paid after the hold expired (or after cancelling): give the money straight back.
    refundAppointment(appt, { percent: 100, reason: "Paid after the booking was cancelled" });
  } else if (user && doctor) notify("booked", user, appt, doctor);
  save();
}

// Works out a payment's status from its refunds.
function updateRefundStatus(p) {
  const done = refundedTotal(p);
  p.status = done >= p.amount ? "refunded" : done > 0 ? "partially_refunded" : "paid";
}

// Appointments with a refund request on its way to Razorpay right now.
const refunding = new Map(); // appointment id -> how many
async function sendRefund(appt, entry) {
  refunding.set(appt.id, (refunding.get(appt.id) || 0) + 1);
  Object.assign(entry, { status: "pending", tried_at: new Date().toISOString() });
  delete entry.error;
  save(); // so a crash while waiting leaves a trace to check
  try {
    const r = await gateway.refund(appt.payment.payment_id, entry.amount, { appointment_id: String(appt.id), reason: entry.reason.slice(0, 200) });
    Object.assign(entry, { id: r.id, status: r.status });
  } catch (err) {
    Object.assign(entry, { status: "failed", error: err?.error?.description || err.message });
    console.error(`[payments] refund failed for appointment ${appt.id}:`, entry.error);
  }
  const left = refunding.get(appt.id) - 1;
  if (left) refunding.set(appt.id, left);
  else refunding.delete(appt.id);
  updateRefundStatus(appt.payment);
  if (entry.status !== "failed")
    pushNotification(appt.user_id, "Refund started", `${rupees(entry.amount)} is on its way back to your account (usually 5-7 working days).`, "/appointments");
  save();
}

// Refunds part or all of an online payment through Razorpay. percent applies to the amount paid.
// byAdmin: a person is watching the result, so nobody needs a notification if it fails.
async function refundAppointment(appt, { percent = 100, amount, reason, byAdmin = false }) {
  const p = appt.payment;
  if (!gateway || !p || p.method !== "online" || !["paid", "partially_refunded"].includes(p.status)) return null;
  const left = p.amount - refundedTotal(p);
  const want = Math.min(left, amount ?? Math.round((p.amount * percent) / 100));
  if (want <= 0) return null;
  const entry = { id: null, amount: want, status: "pending", reason, created_at: new Date().toISOString(), ...(byAdmin && { by_admin: true }) };
  p.refunds = [...(p.refunds || []), entry];
  await sendRefund(appt, entry);
  if (entry.status === "failed" && !byAdmin) {
    refundFailed(appt, entry);
    save();
  }
  return entry;
}

// Tells every admin, so someone retries it, and the patient, so they aren't left guessing.
function refundFailed(appt, entry) {
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  for (const admin of db.users.filter(isAdmin))
    pushNotification(admin.id, "Refund failed", `${rupees(entry.amount)} for ${doctor?.name || "a doctor"}, ${appt.date_time}. We'll keep trying every hour. You can also retry it under Appointments, then All.`, "/admin");
  pushNotification(appt.user_id, "Refund delayed", `Your refund of ${rupees(entry.amount)} didn't go through yet. The clinic has been told and will send it again.`, "/appointments");
}

const REFUND_RETRY_GAP_MS = 10 * 60 * 1000; // leaves time for an earlier try to show up at Razorpay

// The refund still owed after a failure: the latest failed one, unless a later one went through.
// Refunds an admin sent by hand aren't repeated, because the admin saw the error and decides.
function owedRefund(p) {
  const refunds = p.refunds || [];
  const i = refunds.findLastIndex((r) => r.status === "failed" && !r.by_admin);
  return i === -1 || refunds.slice(i + 1).some((r) => r.status !== "failed") ? null : refunds[i];
}

// Compares one payment's refunds with Razorpay's own list, then retries a refund that's still owed.
// Nothing is sent unless the list could be read, so money already returned is never sent twice.
async function checkRefunds(appt) {
  const p = appt.payment;
  const actual = await gateway.listRefunds(p.payment_id);
  if (refunding.has(appt.id)) return; // one is being sent right now, so the list may already be out of date
  let changed = false;
  for (const r of actual) {
    let entry = p.refunds.find((x) => x.id === r.id);
    if (!entry) {
      // Razorpay has a refund we don't: a request whose answer was lost, or one made in its dashboard.
      entry = p.refunds.find((x) => !x.id && x.amount === r.amount);
      if (entry) Object.assign(entry, { id: r.id });
      else p.refunds.unshift((entry = { id: r.id, amount: r.amount, reason: "Refunded in Razorpay", created_at: new Date().toISOString() }));
      changed = true;
    }
    if (entry.status === r.status) continue;
    const newlyFailed = r.status === "failed" && entry.status === "pending";
    entry.status = r.status;
    if (r.status !== "failed") delete entry.error;
    if (newlyFailed) refundFailed(appt, entry);
    changed = true;
  }
  // Still waiting with no id and unknown to Razorpay: the server stopped before it was sent.
  for (const x of p.refunds)
    if (!x.id && x.status === "pending") {
      Object.assign(x, { status: "failed", error: "The refund didn't reach Razorpay." });
      changed = true;
    }
  if (changed) {
    updateRefundStatus(p);
    save();
  }
  const owed = owedRefund(p);
  if (!owed || Date.now() - new Date(owed.tried_at || owed.created_at).getTime() < REFUND_RETRY_GAP_MS) return;
  const amount = Math.min(owed.amount, p.amount - refundedTotal(p));
  if (amount <= 0) return;
  // A refund Razorpay itself failed keeps its record, and the new try gets its own.
  let entry = owed;
  if (owed.id) p.refunds.push((entry = { id: null, reason: owed.reason, created_at: new Date().toISOString() }));
  entry.amount = amount;
  await sendRefund(appt, entry); // a repeat failure is saved, but nobody is notified again
}

let checkingRefunds = false;
async function checkAllRefunds() {
  if (!gateway || checkingRefunds) return;
  checkingRefunds = true;
  try {
    for (const a of [...db.appointments]) {
      const p = a.payment;
      if (p?.method !== "online" || !p.payment_id || !p.refunds?.length || refunding.has(a.id)) continue;
      if (!p.refunds.some((r) => r.status === "pending") && !owedRefund(p)) continue;
      await checkRefunds(a).catch((err) => console.error(`[payments] could not check refunds for appointment ${a.id}:`, err?.error?.description || err.message));
    }
  } finally {
    checkingRefunds = false;
  }
}
setInterval(checkAllRefunds, 60 * 60 * 1000);
setTimeout(checkAllRefunds, 5000); // also right after a restart

// When a booking is cancelled: refund (online) or close out the unpaid payment.
// byClinic: the clinic cancelled (leave, doctor removed, admin), so always 100%.
function settleCancelledPayment(appt, { byClinic = false, reason } = {}) {
  const p = appt.payment;
  if (!p) return null;
  if (p.status === "pending" || p.status === "unpaid") {
    p.status = "cancelled";
    delete appt.hold_expires_at;
    return null;
  }
  let percent = 100;
  if (!byClinic) {
    const hoursBefore = (toDate(appt.date, appt.time) - Date.now()) / 3600000;
    // Moving a visit at the last minute counts as late too, or moving then cancelling would dodge the rule.
    percent = hoursBefore >= REFUND_POLICY.fullRefundHours && !appt.late_change ? 100 : REFUND_POLICY.lateRefundPercent;
  }
  return percent > 0 ? refundAppointment(appt, { percent, reason: reason || (byClinic ? "Cancelled by the clinic" : "Cancelled by the patient") }) : null;
}

app.get("/payments/config", (req, res) =>
  res.json({
    online: Boolean(gateway),
    test_mode: Boolean(gateway?.testMode),
    full_refund_hours: REFUND_POLICY.fullRefundHours,
    late_refund_percent: REFUND_POLICY.lateRefundPercent,
    hold_minutes: PAYMENT_HOLD_MINUTES,
  })
);

// Pay (or retry paying) for one of your online bookings that's still waiting for payment.
app.post("/appointments/:id/pay", requireAuth, async (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const appt = findOwnAppointment(req, res);
  if (!appt) return;
  if (!gateway) return res.status(400).json({ detail: "Online payment isn't available." });
  if (appt.status !== "booked" || appt.payment?.status !== "pending")
    return res.status(400).json({ detail: "This appointment doesn't need a payment." });
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  try {
    const checkout = await checkoutFor(appt, user, doctor);
    save();
    res.json(checkout);
  } catch (err) {
    console.error("[payments] could not create order:", err?.error?.description || err.message);
    res.status(502).json({ detail: "Couldn't start the payment. Please try again." });
  }
});

// The browser sends Razorpay's checkout result here; the signature proves it's genuine.
app.post("/payments/verify", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const { appointment_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  const appt = db.appointments.find((a) => a.id === Number(appointment_id) && a.user_id === req.user.id);
  if (!appt || !gateway) return res.status(404).json({ detail: "Appointment not found." });
  if (appt.payment?.order_id !== razorpay_order_id || !gateway.verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature))
    return res.status(400).json({ detail: "We couldn't confirm this payment. If money was taken, it will be refunded automatically." });
  markPaid(appt, razorpay_payment_id);
  res.json(withDoctor(appt));
});

// Razorpay calls this server-to-server, so payments are recorded even if the patient
// closes the browser right after paying. Set the same secret in the Razorpay dashboard.
function handlePaymentWebhook(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
  if (!gateway || !gateway.verifyWebhook(raw, req.get("x-razorpay-signature"))) return res.status(400).json({ detail: "Bad signature" });
  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return res.status(400).json({ detail: "Bad JSON" });
  }
  const pay = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;
  if ((event.event === "payment.captured" || event.event === "order.paid") && pay) {
    const appt = db.appointments.find((a) => a.payment?.order_id === pay.order_id);
    if (appt) markPaid(appt, pay.id);
  } else if ((event.event === "refund.processed" || event.event === "refund.failed") && refund) {
    for (const a of db.appointments) {
      const entry = (a.payment?.refunds || []).find((r) => r.id === refund.id);
      if (entry) {
        const wasFailed = entry.status === "failed";
        entry.status = event.event === "refund.processed" ? "processed" : "failed";
        if (entry.status === "failed" && !wasFailed) refundFailed(a, entry);
        updateRefundStatus(a.payment);
        save();
      }
    }
  }
  res.json({ ok: true }); // always 200 for events we don't use, so Razorpay doesn't retry them
}

// Frees slots held by online bookings that were never paid.
function expireUnpaidBookings(now = Date.now()) {
  let changed = false;
  for (const a of db.appointments) {
    if (a.status !== "booked" || a.payment?.status !== "pending" || !a.hold_expires_at) continue;
    if (new Date(a.hold_expires_at).getTime() > now) continue;
    Object.assign(a, { status: "cancelled", cancelled_at: new Date(now).toISOString(), cancel_reason: "Payment wasn't completed in time." });
    a.payment.status = "expired";
    delete a.hold_expires_at;
    pushNotification(a.user_id, "Booking released", `Payment wasn't completed for ${a.date_time}, so the slot was released. You can book again.`, `/appointment/${a.doctor_id}`);
    slotFreed(db.doctors.find((d) => d.id === a.doctor_id), a.date);
    changed = true;
  }
  if (changed) save();
}
setInterval(() => expireUnpaidBookings(), 60 * 1000);
setTimeout(() => expireUnpaidBookings(), 2000); // also right after a restart

// Reschedule: move a booked appointment to a new date and time.
app.put("/appointments/:id", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const appt = findOwnAppointment(req, res);
  if (!appt) return;
  if (appt.status !== "booked") return res.status(400).json({ detail: "Only booked appointments can be rescheduled." });
  if (appt.date && toDate(appt.date, appt.time) <= new Date())
    return res.status(400).json({ detail: "This appointment has already taken place." });
  const { date, time } = req.body || {};
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  if (!doctor) return res.status(400).json({ detail: "This doctor is no longer available." });
  const problem = checkSlot(date, time, { doctor, userId: req.user.id, ignoreId: appt.id });
  if (problem) return res.status(CONFLICT_RE.test(problem) ? 409 : 400).json({ detail: problem });
  const unchanged = appt.date === date && appt.time === time;
  const oldDate = appt.date;
  const hoursBefore = (toDate(appt.date, appt.time) - Date.now()) / HOUR_MS;
  const now = new Date().toISOString();
  Object.assign(appt, { date, time, date_time: displayDateTime(date, time), updated_at: now });
  if (!unchanged) {
    Object.assign(appt, { slot_minutes: doctor.availability.slot_minutes, rescheduled_at: now });
    if (appt.payment?.status === "paid" && hoursBefore < REFUND_POLICY.fullRefundHours) appt.late_change = true;
    resetReminders(appt);
    slotFreed(doctor, oldDate);
  }
  save();
  if (!unchanged) notify("rescheduled", user, appt, doctor);
  res.json(withDoctor(appt));
});

app.post("/appointments/:id/cancel", requireAuth, async (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const appt = findOwnAppointment(req, res);
  if (!appt) return;
  if (appt.status !== "booked") return res.status(400).json({ detail: "This appointment is already cancelled." });
  if (appt.date && toDate(appt.date, appt.time) <= new Date())
    return res.status(400).json({ detail: "This appointment has already taken place." });
  appt.status = "cancelled";
  appt.cancelled_at = new Date().toISOString();
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  const wasPending = appt.payment?.status === "pending";
  slotFreed(doctor, appt.date);
  const refund = settleCancelledPayment(appt);
  save();
  if (doctor && !wasPending) notify("cancelled", user, appt, doctor); // never confirmed, so no email
  await refund;
  res.json(withDoctor(appt));
});

// ---------- medical records ----------
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const RECORD_TYPES = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" };
const MAX_RECORD_MB = 10;
// Uploads are held in memory (10 MB max), checked, then handed to the file storage.
const storage = createStorage(UPLOAD_DIR);
console.log(`[files] storing uploads in ${storage.kind === "mongodb" ? "MongoDB (GridFS)" : UPLOAD_DIR}`);

// Streams a stored file to the response. Files saved on disk before MongoDB was
// switched on are still found there (and copied into MongoDB on first use).
// `cache` is only sent with the file itself, so browsers never remember a missing one.
async function sendStored(res, key, missing, cache) {
  const onMissing = () => {
    res.setHeader("Cache-Control", "no-store");
    missing();
  };
  let stream = await storage.get(key).catch(() => null);
  if (!stream && storage.kind === "mongodb") {
    const local = path.join(UPLOAD_DIR, key);
    if (fs.existsSync(local)) {
      storage.put(key, fs.readFileSync(local), res.getHeader("Content-Type")).catch(() => {});
      stream = fs.createReadStream(local);
    }
  }
  if (!stream) return onMissing();
  stream.on("error", () => (res.headersSent ? res.destroy() : onMissing()));
  if (cache) res.setHeader("Cache-Control", cache);
  stream.pipe(res);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RECORD_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    RECORD_TYPES[file.mimetype] ? cb(null, true) : cb(Object.assign(new Error("Only PDF, JPG or PNG files can be uploaded."), { status: 400 })),
});

// The patient, the doctor of the linked appointment, or an admin may open a record.
function canViewRecord(user, rec) {
  if (rec.user_id === user.id || isAdmin(user)) return true;
  if (!user.doctor_id || !rec.appointment_id) return false;
  return db.appointments.some((a) => a.id === rec.appointment_id && a.doctor_id === user.doctor_id);
}

const publicRecord = ({ stored_name, ...rec }) => rec; // never reveal where the file is stored

// Checks the first bytes of the file, since the browser-supplied type can be faked.
function hasRealSignature(buffer, mime) {
  const head = buffer.subarray(0, 8);
  if (mime === "application/pdf") return head.subarray(0, 5).toString() === "%PDF-";
  if (mime === "image/png") return head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/jpeg") return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return false;
}

app.get("/records", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  res.json(db.records.filter((r) => r.user_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(publicRecord));
});

app.post("/records", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  upload.single("file")(req, res, async (err) => {
    if (err) {
      const tooBig = err.code === "LIMIT_FILE_SIZE";
      return res.status(400).json({ detail: tooBig ? `Files can be up to ${MAX_RECORD_MB} MB.` : err.message });
    }
    if (!req.file) return res.status(400).json({ detail: "Choose a file to upload." });
    const discard = (status, detail) => res.status(status).json({ detail });
    if (!hasRealSignature(req.file.buffer, req.file.mimetype))
      return discard(400, "This file doesn't look like a real PDF, JPG or PNG.");
    const title = String(req.body.title || "").trim().slice(0, 120) || req.file.originalname.slice(0, 120);
    let appointmentId = null;
    if (req.body.appointment_id) {
      const appt = db.appointments.find((a) => a.id === Number(req.body.appointment_id) && a.user_id === user.id);
      if (!appt) return discard(400, "That appointment wasn't found.");
      appointmentId = appt.id;
    }
    // Random names: the original file name is kept only in the database.
    const key = `records/${crypto.randomUUID()}${RECORD_TYPES[req.file.mimetype]}`;
    try {
      await storage.put(key, req.file.buffer, req.file.mimetype);
    } catch (e) {
      console.error("[files] upload failed:", e.message);
      return discard(500, "Could not save the file. Please try again.");
    }
    const rec = {
      id: newId(),
      user_id: user.id,
      appointment_id: appointmentId,
      title,
      file_name: req.file.originalname.slice(0, 200),
      mime: req.file.mimetype,
      size: req.file.size,
      stored_name: key,
      created_at: new Date().toISOString(),
    };
    db.records.push(rec);
    save();
    res.status(201).json(publicRecord(rec));
  });
});

app.get("/records/:id/file", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const rec = db.records.find((r) => r.id === Number(req.params.id));
  if (!rec || !canViewRecord(user, rec)) return res.status(404).json({ detail: "Record not found." });
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.type(rec.mime);
  res.setHeader("Content-Disposition", `inline; filename="${rec.file_name.replace(/[^\w.\- ]/g, "_")}"`);
  sendStored(res, rec.stored_name, () => res.status(404).json({ detail: "File is missing." }));
});

// Attach a record to one of your appointments (or detach with appointment_id: null).
app.patch("/records/:id", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const rec = db.records.find((r) => r.id === Number(req.params.id) && r.user_id === user.id);
  if (!rec) return res.status(404).json({ detail: "Record not found." });
  const id = req.body?.appointment_id;
  if (id === null || id === "") rec.appointment_id = null;
  else {
    const appt = db.appointments.find((a) => a.id === Number(id) && a.user_id === user.id);
    if (!appt) return res.status(400).json({ detail: "That appointment wasn't found." });
    rec.appointment_id = appt.id;
  }
  save();
  res.json(publicRecord(rec));
});

app.delete("/records/:id", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const i = db.records.findIndex((r) => r.id === Number(req.params.id) && r.user_id === user.id);
  if (i === -1) return res.status(404).json({ detail: "Record not found." });
  const [rec] = db.records.splice(i, 1);
  save();
  storage.remove(rec.stored_name).catch(() => {});
  res.json({ message: "Record deleted." });
});

// ---------- doctor portal ----------
function requireDoctor(req, res, next) {
  requireAuth(req, res, () => {
    const user = currentUser(req, res);
    if (!user) return;
    const doctor = user.doctor_id && db.doctors.find((d) => d.id === user.doctor_id && d.active !== false);
    if (!doctor) return res.status(403).json({ detail: "Doctors only." });
    req.doctor = doctor;
    next();
  });
}

// What a doctor sees about an appointment: the patient's details and the records they shared.
function forDoctor(a) {
  const p = db.users.find((u) => u.id === a.user_id);
  return {
    ...a,
    patient: p ? { name: p.name, email: p.email, phone: p.phone || "", gender: p.gender || "", dob: p.dob || "", photo: p.photo || "" } : null,
    records: db.records
      .filter((r) => r.appointment_id === a.id)
      .map(({ id, title, mime, size, created_at }) => ({ id, title, mime, size, created_at })),
  };
}

app.get("/doctor/me", requireDoctor, (req, res) => res.json({ ...req.doctor, ...ratingOf(req.doctor.id) }));

// range: today | upcoming | past (default upcoming)
app.get("/doctor/appointments", requireDoctor, (req, res) => {
  const range = req.query.range || "upcoming";
  const now = new Date();
  const today = toLocalDateString(now);
  let list = db.appointments.filter((a) => a.doctor_id === req.doctor.id && a.date && a.status !== "cancelled");
  if (range === "today") list = list.filter((a) => a.date === today);
  else if (range === "past") list = list.filter((a) => toDate(a.date, a.time) <= now);
  else list = list.filter((a) => toDate(a.date, a.time) > now);
  const key = (a) => `${a.date} ${a.time}`;
  list.sort((a, b) => (range === "past" ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b))));
  res.json(list.map(forDoctor));
});

// Update a visit: status (completed | no_show, only once it has started) and/or notes.
// Notes are shown to the patient as the visit summary.
app.patch("/doctor/appointments/:id", requireDoctor, (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id) && a.doctor_id === req.doctor.id);
  if (!appt) return res.status(404).json({ detail: "Appointment not found." });
  if (appt.status === "cancelled") return res.status(400).json({ detail: "This appointment was cancelled." });
  const { status, notes } = req.body || {};
  if (status !== undefined) {
    if (!["completed", "no_show", "booked"].includes(status)) return res.status(400).json({ detail: "Unknown status." });
    if (status !== "booked" && toDate(appt.date, appt.time) > new Date())
      return res.status(400).json({ detail: "You can mark a visit once its time has started." });
    appt.status = status;
  }
  if (notes !== undefined) appt.notes = String(notes).trim().slice(0, 2000);
  appt.updated_at = new Date().toISOString();
  save();
  res.json(forDoctor(appt));
});

// ---------- leave & holidays ----------
const onLeave = (doctorId, date) => db.leaves.some((l) => l.doctor_id === doctorId && l.from <= date && date <= l.to);

function leavesFor(doctorId) {
  const today = toLocalDateString(new Date());
  return db.leaves.filter((l) => l.doctor_id === doctorId && l.to >= today).sort((a, b) => a.from.localeCompare(b.from));
}

// Adds leave for a doctor. Booked appointments in the range are cancelled and the patients emailed.
// With dry_run it only reports how many appointments would be cancelled.
function addLeave(doctor, body, res) {
  const from = String(body.from || "");
  const to = String(body.to || body.from || "");
  const valid = (s) => DATE_RE.test(s) && toLocalDateString(toDate(s, "00:00")) === s;
  if (!valid(from) || !valid(to)) return res.status(400).json({ detail: "Choose valid dates." });
  if (to < from) return res.status(400).json({ detail: "The end date can't be before the start date." });
  if (to < toLocalDateString(new Date())) return res.status(400).json({ detail: "Leave can't be entirely in the past." });
  const now = new Date();
  const affected = db.appointments.filter(
    (a) => a.doctor_id === doctor.id && a.status === "booked" && a.date >= from && a.date <= to && toDate(a.date, a.time) > now
  );
  if (body.dry_run) return res.json({ affected: affected.length });
  const leave = { id: newId(), doctor_id: doctor.id, from, to, reason: String(body.reason || "").trim().slice(0, 200), created_at: now.toISOString() };
  db.leaves.push(leave);
  for (const a of affected) {
    a.status = "cancelled";
    a.cancelled_at = now.toISOString();
    a.cancel_reason = "The doctor is unavailable on this date.";
    settleCancelledPayment(a, { byClinic: true });
    const patient = db.users.find((u) => u.id === a.user_id);
    if (patient) notify("cancelled", patient, a, doctor);
  }
  save();
  res.status(201).json({ leave, cancelled_appointments: affected.length });
}

function removeLeave(doctorId, id, res) {
  const i = db.leaves.findIndex((l) => l.id === Number(id) && l.doctor_id === doctorId);
  if (i === -1) return res.status(404).json({ detail: "Leave not found." });
  const [leave] = db.leaves.splice(i, 1);
  const doctor = db.doctors.find((d) => d.id === doctorId);
  for (const w of [...new Set(db.waitlist.filter((x) => x.doctor_id === doctorId && x.date >= leave.from && x.date <= leave.to).map((x) => x.date))])
    slotFreed(doctor, w);
  save();
  res.json({ message: "Leave removed. Those days are open for booking again." });
}

app.get("/doctor/leaves", requireDoctor, (req, res) => res.json(leavesFor(req.doctor.id)));
app.post("/doctor/leaves", requireDoctor, (req, res) => addLeave(req.doctor, req.body || {}, res));
app.delete("/doctor/leaves/:id", requireDoctor, (req, res) => removeLeave(req.doctor.id, req.params.id, res));

const adminDoctor = (req, res) => {
  const d = db.doctors.find((x) => x.id === Number(req.params.id));
  if (!d) res.status(404).json({ detail: "Doctor not found" });
  return d;
};
app.get("/admin/doctors/:id/leaves", requireAdmin, (req, res) => {
  const d = adminDoctor(req, res);
  if (d) res.json(leavesFor(d.id));
});
app.post("/admin/doctors/:id/leaves", requireAdmin, (req, res) => {
  const d = adminDoctor(req, res);
  if (!d) return;
  addLeave(d, req.body || {}, res);
  if (res.statusCode === 201) {
    logAdmin(req, "Added leave", d.name, `${req.body.from} to ${req.body.to || req.body.from}`);
    save();
  }
});
app.delete("/admin/doctors/:id/leaves/:leaveId", requireAdmin, (req, res) => {
  const d = adminDoctor(req, res);
  if (!d) return;
  removeLeave(d.id, req.params.leaveId, res);
  if (res.statusCode < 300) {
    logAdmin(req, "Removed leave", d.name);
    save();
  }
});

// ---------- privacy: export and delete my data ----------
app.get("/auth/me/export", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const mine = (list) => list.filter((x) => x.user_id === user.id);
  const withDoctorName = (x) => ({ ...x, doctor_name: db.doctors.find((d) => d.id === x.doctor_id)?.name || "" });
  const data = {
    exported_at: new Date().toISOString(),
    profile: publicUser(user),
    appointments: mine(db.appointments).map((a) => {
      const d = db.doctors.find((x) => x.id === a.doctor_id);
      return { ...a, doctor: d ? { name: d.name, speciality: d.speciality } : null };
    }),
    reviews: mine(db.reviews).map(withDoctorName),
    medical_records: mine(db.records).map(publicRecord),
    contact_messages: db.messages.filter((m) => normEmail(m.email) === normEmail(user.email)),
    notifications: mine(db.notifications),
    waitlist: mine(db.waitlist).map(withDoctorName),
    doctor_applications: mine(db.applications),
  };
  res.setHeader("Content-Disposition", `attachment; filename="health-connect-data-${user.username}.json"`);
  res.json(data);
});

// What's kept of an online booking after its patient deletes their account.
function paymentRecordOnly(a) {
  const { id, doctor_id, date, time, slot_minutes, date_time, mode, status, payment, created_at, cancelled_at } = a;
  // A booking made while the account was being deleted is cancelled too.
  const open = status === "booked" && toDate(date, time) > new Date();
  return { id, user_id: null, doctor_id, date, time, slot_minutes, date_time, mode, status: open ? "cancelled" : status, payment, created_at, cancelled_at };
}

// Deletes the account and everything tied to it. Needs the password, so a stolen
// (or forgotten, still-logged-in) session can't wipe an account.
app.delete("/auth/me", requireAuth, async (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  if (!(await bcrypt.compare(String(req.body?.password ?? ""), user.password)))
    return res.status(400).json({ detail: "Password is incorrect." });
  db.waitlist = db.waitlist.filter((w) => w.user_id !== user.id); // before their slots are offered to others
  // Upcoming visits are cancelled and refunded in full, and the doctor and waitlist are told.
  const upcoming = db.appointments.filter((a) => a.user_id === user.id && a.status === "booked" && a.date && toDate(a.date, a.time) > new Date());
  const refunds = [];
  for (const a of upcoming) {
    const confirmed = a.payment?.status !== "pending";
    Object.assign(a, { status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: "The patient closed their account." });
    if (confirmed) pushNotification(doctorUserId(a.doctor_id), "Booking cancelled", `${a.for_member?.name || user.name}, ${a.date_time}`, "/doctor-portal");
    slotFreed(db.doctors.find((d) => d.id === a.doctor_id), a.date);
    refunds.push(settleCancelledPayment(a, { byClinic: true, reason: "Account deleted" }));
  }
  save();
  const failedRefund = (await Promise.all(refunds)).some((r) => r?.status === "failed");
  for (const rec of db.records.filter((r) => r.user_id === user.id)) storage.remove(rec.stored_name).catch(() => {});
  if (ownUserPhoto(user.photo)) storage.remove(ownUserPhoto(user.photo)).catch(() => {});
  const keep = (list) => list.filter((x) => x.user_id !== user.id);
  db.records = keep(db.records);
  db.reviews = keep(db.reviews);
  // Online payments leave a record with nothing personal in it, so a refund that failed can be
  // retried, a late payment is still sent back, and the clinic's totals stay right.
  db.appointments = db.appointments.flatMap((a) => (a.user_id !== user.id ? [a] : a.payment?.order_id ? [paymentRecordOnly(a)] : []));
  db.messages = db.messages.filter((m) => normEmail(m.email) !== normEmail(user.email));
  db.notifications = keep(db.notifications);
  db.waitlist = keep(db.waitlist);
  db.applications = keep(db.applications);
  db.users = db.users.filter((u) => u.id !== user.id);
  save();
  res.json({
    message: failedRefund
      ? "Your account and data have been deleted. A refund didn't go through yet: the clinic has been told and will send it again to the card or UPI you paid with."
      : "Your account and data have been deleted.",
    refund_delayed: failedRefund,
  });
});

// ---------- reviews ----------
// A patient can review an appointment once it has taken place (and wasn't cancelled).
// Sending again updates their review.
app.post("/appointments/:id/review", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const appt = findOwnAppointment(req, res);
  if (!appt) return;
  if (!["booked", "completed"].includes(appt.status) || !appt.date || toDate(appt.date, appt.time) > new Date())
    return res.status(400).json({ detail: "You can review an appointment after it has taken place." });
  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return res.status(400).json({ detail: "Choose a rating from 1 to 5 stars." });
  const comment = String(req.body?.comment ?? "").trim().slice(0, 1000);
  let review = db.reviews.find((r) => r.appointment_id === appt.id);
  if (review) Object.assign(review, { rating, comment, updated_at: new Date().toISOString() });
  else {
    review = { id: newId(), appointment_id: appt.id, doctor_id: appt.doctor_id, user_id: user.id, rating, comment, created_at: new Date().toISOString() };
    db.reviews.push(review);
    pushNotification(doctorUserId(appt.doctor_id), "New review", `${"★".repeat(rating)} from ${user.name}`, "/doctor-portal");
  }
  save();
  res.json(withDoctor(appt));
});

// ---------- admin ----------
const WEEKDAY_NUMS = [0, 1, 2, 3, 4, 5, 6];

// Checks and cleans a doctor sent by the admin panel. Returns { doctor } or { error }.
function parseDoctor(body) {
  const s = (v, max = 300) => String(v ?? "").trim().slice(0, max);
  const d = {
    name: s(body.name, 100),
    speciality: s(body.speciality, 100),
    degree: s(body.degree, 100),
    experience: s(body.experience, 50),
    about: s(body.about, 2000),
    image: s(body.image, 500),
    phone: s(body.phone, 30),
    fees: Number(body.fees),
    address: { line1: s(body.address?.line1 ?? body.address, 300) },
    offers_video: body.offers_video !== false,
  };
  if (nameError(d.name)) return { error: nameError(d.name) };
  if (!d.speciality) return { error: "Department is required." };
  if (!db.departments.some((dep) => dep.title.toLowerCase() === d.speciality.toLowerCase()))
    return { error: "Choose one of the existing departments." };
  if (feeError(body.fees)) return { error: feeError(body.fees) };
  if (phoneError(d.phone)) return { error: phoneError(d.phone) };
  if (d.image && !/^(https?:\/\/|\/doctor-photos\/)/.test(d.image)) return { error: "Image must be a web address starting with http." };
  const av = body.availability || {};
  const days = [...new Set((av.days || []).map(Number))].filter((n) => WEEKDAY_NUMS.includes(n)).sort();
  const slot = Number(av.slot_minutes) || 30;
  if (!days.length) return { error: "Choose at least one working day." };
  if (!TIME_RE.test(av.start || "") || !TIME_RE.test(av.end || "") || av.start >= av.end)
    return { error: "Working hours need a start time before the end time." };
  if (![15, 20, 30, 45, 60].includes(slot)) return { error: "Slot length must be 15, 20, 30, 45 or 60 minutes." };
  d.availability = { days, start: av.start, end: av.end, slot_minutes: slot };
  if (!d.image) d.image = `https://ui-avatars.com/api/?size=300&background=efe7dc&color=872c25&font-size=0.36&name=${encodeURIComponent(d.name.replace(/^Dr\.?\s*/i, ""))}`;
  return { doctor: d };
}

// Each doctor row also says which account (if any) can log in to their Doctor Portal.
app.get("/admin/doctors", requireAdmin, (req, res) =>
  res.json(db.doctors.map((d) => ({ ...d, account_email: db.users.find((u) => u.doctor_id === d.id)?.email || "" })))
);

// Links a doctor to the account with this email (empty email unlinks).
// The person must have signed up and verified that email first.
app.put("/admin/doctors/:id/account", requireAdmin, (req, res) => {
  const doctor = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!doctor) return res.status(404).json({ detail: "Doctor not found" });
  const email = normEmail(req.body?.email);
  // Check the new account first, so a mistake never removes the login that works now.
  let user = null;
  if (email) {
    user = db.users.find((u) => normEmail(u.email) === email && u.verified);
    if (!user) return res.status(400).json({ detail: "No verified account uses that email. Ask the doctor to sign up first." });
    if (user.doctor_id && user.doctor_id !== doctor.id)
      return res.status(400).json({ detail: "That account is already linked to another doctor." });
  }
  for (const u of db.users) if (u.doctor_id === doctor.id) delete u.doctor_id;
  if (user) user.doctor_id = doctor.id;
  logAdmin(req, email ? "Linked doctor login" : "Removed doctor login", doctor.name, email);
  save();
  res.json({ message: email ? `${doctor.name} can now log in with ${email}.` : "Doctor login removed.", account_email: email });
});

app.post("/admin/doctors", requireAdmin, (req, res) => {
  const { doctor, error } = parseDoctor(req.body || {});
  if (error) return res.status(400).json({ detail: error });
  const id = Math.max(0, ...db.doctors.map((d) => d.id)) + 1;
  const created = { id, _id: String(id), ...doctor, active: true };
  db.doctors.push(created);
  logAdmin(req, "Added doctor", created.name);
  save();
  res.status(201).json(created);
});

app.put("/admin/doctors/:id", requireAdmin, (req, res) => {
  const existing = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!existing) return res.status(404).json({ detail: "Doctor not found" });
  const { doctor, error } = parseDoctor(req.body || {});
  if (error) return res.status(400).json({ detail: error });
  const restoring = existing.active === false && req.body.active !== false;
  Object.assign(existing, doctor, { active: req.body.active !== false });
  logAdmin(req, restoring ? "Restored doctor" : "Edited doctor", existing.name);
  save();
  res.json(existing);
});

// Hides the doctor from patients and cancels their upcoming appointments.
app.delete("/admin/doctors/:id", requireAdmin, (req, res) => {
  const doctor = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!doctor) return res.status(404).json({ detail: "Doctor not found" });
  doctor.active = false;
  const now = new Date();
  let cancelled = 0;
  db.waitlist = db.waitlist.filter((w) => w.doctor_id !== doctor.id);
  for (const a of db.appointments) {
    if (a.doctor_id === doctor.id && a.status === "booked" && toDate(a.date, a.time) > now) {
      a.status = "cancelled";
      a.cancelled_at = now.toISOString();
      settleCancelledPayment(a, { byClinic: true });
      cancelled++;
      const patient = db.users.find((u) => u.id === a.user_id);
      if (patient) notify("cancelled", patient, a, doctor);
    }
  }
  logAdmin(req, "Removed doctor", doctor.name, cancelled ? `${cancelled} upcoming appointment(s) cancelled` : "");
  save();
  res.json({ message: `${doctor.name} removed.`, cancelled_appointments: cancelled });
});

app.get("/admin/appointments", requireAdmin, (req, res) => {
  const list = [...db.appointments]
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))
    .map((a) => {
      const u = db.users.find((x) => x.id === a.user_id);
      return { ...withDoctor(a), patient: u ? { name: u.name, email: u.email, phone: u.phone || "", photo: u.photo || "" } : null };
    });
  res.json(list);
});

app.post("/admin/appointments/:id/cancel", requireAdmin, (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id));
  if (!appt) return res.status(404).json({ detail: "Appointment not found." });
  if (appt.status !== "booked") return res.status(400).json({ detail: "This appointment is already cancelled." });
  appt.status = "cancelled";
  appt.cancelled_at = new Date().toISOString();
  const patient = db.users.find((u) => u.id === appt.user_id);
  const doctor = db.doctors.find((d) => d.id === appt.doctor_id);
  slotFreed(doctor, appt.date);
  settleCancelledPayment(appt, { byClinic: true });
  logAdmin(req, "Cancelled appointment", `${patient?.name || "Patient"} with ${doctor?.name || "doctor"}`, appt.date_time);
  save();
  if (patient && doctor) notify("cancelled", patient, appt, doctor);
  res.json(withDoctor(appt));
});

// Refund an online payment by hand (full by default, or a rupee amount).
app.post("/admin/appointments/:id/refund", requireAdmin, async (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id));
  if (!appt) return res.status(404).json({ detail: "Appointment not found." });
  const p = appt.payment;
  if (!p || p.method !== "online" || !["paid", "partially_refunded"].includes(p.status))
    return res.status(400).json({ detail: "There's no online payment left to refund." });
  const amount = req.body?.amount != null && req.body.amount !== "" ? paise(req.body.amount) : undefined;
  if (amount !== undefined && !(amount > 0)) return res.status(400).json({ detail: "Enter an amount above ₹0." });
  const entry = await refundAppointment(appt, { amount, percent: 100, byAdmin: true, reason: String(req.body?.reason || "Refunded by admin").slice(0, 200) });
  if (!entry) return res.status(400).json({ detail: "Nothing left to refund." });
  if (entry.status === "failed") return res.status(502).json({ detail: `Razorpay refused the refund: ${entry.error}` });
  logAdmin(req, "Refunded payment", `Appointment ${appt.date_time}`, rupees(entry.amount));
  save();
  res.json(withDoctor(appt));
});

// Record a payment taken at the clinic (cash, UPI or card at the desk).
const CLINIC_METHODS = ["cash", "upi", "card"];
function markClinicPaid(appt, method, res) {
  if (!appt) return res.status(404).json({ detail: "Appointment not found." });
  const p = appt.payment;
  if (!p || p.method !== "clinic") return res.status(400).json({ detail: "This visit wasn't set to pay at the clinic." });
  if (!CLINIC_METHODS.includes(method)) return res.status(400).json({ detail: "Choose cash, UPI or card." });
  if (p.status === "paid") return res.status(400).json({ detail: "Already marked as paid." });
  Object.assign(p, { status: "paid", paid_at: new Date().toISOString(), clinic_method: method });
  save();
  return null;
}
app.post("/admin/appointments/:id/mark-paid", requireAdmin, (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id));
  if (markClinicPaid(appt, req.body?.method, res)) return;
  logAdmin(req, "Marked paid at clinic", `Appointment ${appt.date_time}`, `${rupees(appt.payment.amount)} by ${req.body.method}`);
  save();
  res.json(withDoctor(appt));
});
app.post("/doctor/appointments/:id/mark-paid", requireDoctor, (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id) && a.doctor_id === req.doctor.id);
  if (markClinicPaid(appt, req.body?.method, res)) return;
  res.json(forDoctor(appt));
});

app.get("/admin/messages", requireAdmin, (req, res) => res.json([...db.messages].reverse()));

// Numbers for the admin dashboard: bookings per day (14 days back, 14 ahead),
// status totals, visit mix, busiest doctors and ratings.
app.get("/admin/stats", requireAdmin, (req, res) => {
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = new Date();
  const days = [];
  for (let i = -14; i <= 14; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    days.push({ date: ymd(d), booked: 0, cancelled: 0 });
  }
  const byDate = Object.fromEntries(days.map((d) => [d.date, d]));
  const now = Date.now();
  const totals = { total: 0, upcoming: 0, completed: 0, cancelled: 0, no_show: 0, video: 0, in_person: 0 };
  // Money, in paise: collected (online + marked paid at the clinic) minus refunds.
  const money = { collected: 0, refunded: 0, online: 0, clinic: 0 };
  for (const a of db.appointments) {
    const p = a.payment;
    if (!p || !["paid", "refunded", "partially_refunded"].includes(p.status) || !p.amount) continue;
    money.collected += p.amount;
    money[p.method === "online" ? "online" : "clinic"] += p.amount;
    money.refunded += refundedTotal(p);
  }
  const perDoctor = {};
  for (const a of db.appointments) {
    totals.total++;
    if (a.status === "cancelled") totals.cancelled++;
    else if (a.status === "completed") totals.completed++;
    else if (a.status === "no_show") totals.no_show++;
    else if (a.date && new Date(`${a.date}T${a.time}`).getTime() > now) totals.upcoming++;
    if (a.status !== "cancelled") {
      totals[a.mode === "video" ? "video" : "in_person"]++;
      perDoctor[a.doctor_id] = (perDoctor[a.doctor_id] || 0) + 1;
    }
    const day = a.date && byDate[a.date];
    if (day) day[a.status === "cancelled" ? "cancelled" : "booked"]++;
  }
  const busiest = Object.entries(perDoctor)
    .map(([id, count]) => {
      const d = db.doctors.find((x) => x.id === Number(id));
      return { id: Number(id), name: d?.name || "Removed doctor", speciality: d?.speciality || "", count };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const ratings = db.reviews.map((r) => r.rating);
  res.json({
    totals,
    days,
    today: ymd(today),
    busiest,
    money: { ...money, net: money.collected - money.refunded },
    patients: db.users.filter((u) => u.verified !== false).length,
    doctors: db.doctors.filter((d) => d.active !== false).length,
    reviews: { count: ratings.length, average: ratings.length ? +(ratings.reduce((s, r) => s + r, 0) / ratings.length).toFixed(1) : null },
  });
});

// Recent reviews, newest first, so an admin can moderate them.
app.get("/admin/reviews", requireAdmin, (req, res) =>
  res.json(
    [...db.reviews].reverse().map((r) => ({
      ...r,
      doctor_name: db.doctors.find((d) => d.id === r.doctor_id)?.name || "",
      patient_name: db.users.find((u) => u.id === r.user_id)?.name || "",
      patient_photo: db.users.find((u) => u.id === r.user_id)?.photo || "",
    }))
  )
);

// Lets an admin remove an abusive or fake review.
app.delete("/admin/reviews/:id", requireAdmin, (req, res) => {
  const i = db.reviews.findIndex((r) => r.id === Number(req.params.id));
  if (i === -1) return res.status(404).json({ detail: "Review not found." });
  const [review] = db.reviews.splice(i, 1);
  const doctor = db.doctors.find((d) => d.id === review.doctor_id);
  logAdmin(req, "Removed review", doctor?.name || "", `${review.rating}★: ${review.comment.slice(0, 80)}`);
  save();
  res.json({ message: "Review removed." });
});

app.get("/admin/audit", requireAdmin, (req, res) => res.json([...db.audit].reverse().slice(0, 300)));

// ---------- doctor photos ----------
// Photos are public (they're shown on the doctor's page), so they're served as static files.
app.get("/uploads/doctors/:name", (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(jpg|png)$/.test(name)) return res.status(404).end();
  res.type(name.endsWith(".png") ? "image/png" : "image/jpeg");
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Names are unique and never reused, so browsers can keep them.
  sendStored(res, `doctors/${name}`, () => res.status(404).end(), "public, max-age=604800, immutable");
});
const PHOTO_TYPES = { "image/jpeg": ".jpg", "image/png": ".png" };
const MAX_PHOTO_MB = 3;
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    PHOTO_TYPES[file.mimetype] ? cb(null, true) : cb(Object.assign(new Error("Photos must be JPG or PNG."), { status: 400 })),
});
const ownPhotoFile = (url) => {
  const m = String(url || "").match(/\/uploads\/doctors\/([\w-]+\.(?:jpg|png))$/);
  return m ? `doctors/${m[1]}` : null;
};

app.post("/admin/doctors/:id/photo", requireAdmin, (req, res) => {
  const doctor = db.doctors.find((d) => d.id === Number(req.params.id));
  if (!doctor) return res.status(404).json({ detail: "Doctor not found" });
  photoUpload.single("photo")(req, res, async (err) => {
    if (err) return res.status(400).json({ detail: err.code === "LIMIT_FILE_SIZE" ? `Photos can be up to ${MAX_PHOTO_MB} MB.` : err.message });
    if (!req.file) return res.status(400).json({ detail: "Choose a photo." });
    if (!hasRealSignature(req.file.buffer, req.file.mimetype))
      return res.status(400).json({ detail: "This file doesn't look like a real JPG or PNG." });
    const name = crypto.randomUUID() + PHOTO_TYPES[req.file.mimetype];
    try {
      await storage.put(`doctors/${name}`, req.file.buffer, req.file.mimetype);
    } catch (e) {
      console.error("[files] photo upload failed:", e.message);
      return res.status(500).json({ detail: "Could not save the photo. Please try again." });
    }
    const old = ownPhotoFile(doctor.image);
    if (old) storage.remove(old).catch(() => {});
    doctor.image = `${req.protocol}://${req.get("host")}/uploads/doctors/${name}`;
    logAdmin(req, "Changed doctor photo", doctor.name);
    save();
    res.json(doctor);
  });
});

// ---------- patient profile photos ----------
// Served by an unguessable random name, like doctor photos, so <img> tags can load them.
app.get("/uploads/users/:name", (req, res) => {
  const name = req.params.name;
  if (!/^[\w-]+\.(jpg|png)$/.test(name)) return res.status(404).end();
  res.type(name.endsWith(".png") ? "image/png" : "image/jpeg");
  res.setHeader("X-Content-Type-Options", "nosniff");
  sendStored(res, `users/${name}`, () => res.status(404).end(), "private, max-age=604800, immutable");
});
function ownUserPhoto(url) {
  const m = String(url || "").match(/\/uploads\/users\/([\w-]+\.(?:jpg|png))$/);
  return m ? `users/${m[1]}` : null;
}

app.post("/auth/me/photo", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  photoUpload.single("photo")(req, res, async (err) => {
    if (err) return res.status(400).json({ detail: err.code === "LIMIT_FILE_SIZE" ? `Photos can be up to ${MAX_PHOTO_MB} MB.` : err.message });
    if (!req.file) return res.status(400).json({ detail: "Choose a photo." });
    if (!hasRealSignature(req.file.buffer, req.file.mimetype))
      return res.status(400).json({ detail: "This file doesn't look like a real JPG or PNG." });
    const name = crypto.randomUUID() + PHOTO_TYPES[req.file.mimetype];
    try {
      await storage.put(`users/${name}`, req.file.buffer, req.file.mimetype);
    } catch (e) {
      console.error("[files] profile photo upload failed:", e.message);
      return res.status(500).json({ detail: "Could not save the photo. Please try again." });
    }
    const old = ownUserPhoto(user.photo);
    if (old) storage.remove(old).catch(() => {});
    user.photo = `${req.protocol}://${req.get("host")}/uploads/users/${name}`;
    save();
    res.json(publicUser(user));
  });
});

app.delete("/auth/me/photo", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const old = ownUserPhoto(user.photo);
  if (old) storage.remove(old).catch(() => {});
  user.photo = "";
  save();
  res.json(publicUser(user));
});

// ---------- doctors apply to join ----------
function parseApplication(body) {
  const s = (v, max = 300) => String(v ?? "").trim().slice(0, max);
  const a = {
    name: s(body.name, 100),
    speciality: s(body.speciality, 100),
    degree: s(body.degree, 100),
    experience: s(body.experience, 50),
    registration_no: s(body.registration_no, 50),
    fees: Number(body.fees),
    phone: s(body.phone, 30),
    clinic_address: s(body.clinic_address, 300),
    about: s(body.about, 2000),
  };
  if (!a.name || !a.speciality || !a.degree || !a.registration_no || !a.phone)
    return { error: "Name, department, degree, medical registration number and phone are required." };
  if (nameError(a.name)) return { error: nameError(a.name) };
  if (!db.departments.some((d) => d.title.toLowerCase() === a.speciality.toLowerCase()))
    return { error: "Choose one of the departments." };
  if (!/^[A-Za-z0-9/.\- ]{3,50}$/.test(a.registration_no))
    return { error: "Registration number can only contain letters, numbers, spaces, / . and -." };
  if (phoneError(a.phone, { required: true })) return { error: phoneError(a.phone, { required: true }) };
  if (feeError(body.fees)) return { error: feeError(body.fees) };
  return { application: a };
}

app.get("/doctor-applications/mine", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  res.json(db.applications.filter((a) => a.user_id === req.user.id).reverse());
});

app.post("/doctor-applications", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  if (user.doctor_id) return res.status(400).json({ detail: "Your account is already a doctor account." });
  if (db.applications.some((a) => a.user_id === user.id && a.status === "pending"))
    return res.status(409).json({ detail: "You already have an application waiting for review." });
  const { application, error } = parseApplication(req.body || {});
  if (error) return res.status(400).json({ detail: error });
  const created = { id: newId(), user_id: user.id, email: user.email, ...application, status: "pending", created_at: new Date().toISOString() };
  db.applications.push(created);
  for (const admin of db.users.filter(isAdmin))
    pushNotification(admin.id, "New doctor application", `${created.name}, ${created.speciality}`, "/admin");
  save();
  res.status(201).json(created);
});

app.get("/admin/applications", requireAdmin, (req, res) => res.json([...db.applications].reverse()));

app.post("/admin/applications/:id/:decision", requireAdmin, (req, res) => {
  const app_ = db.applications.find((a) => a.id === Number(req.params.id));
  if (!app_) return res.status(404).json({ detail: "Application not found." });
  if (app_.status !== "pending") return res.status(400).json({ detail: `This application was already ${app_.status}.` });
  const user = db.users.find((u) => u.id === app_.user_id);
  const note = String(req.body?.note || "").trim().slice(0, 500);
  if (req.params.decision === "approve") {
    if (!user) return res.status(400).json({ detail: "The applicant's account no longer exists." });
    if (user.doctor_id) return res.status(400).json({ detail: "That account is already linked to a doctor." });
    const id = Math.max(0, ...db.doctors.map((d) => d.id)) + 1;
    const doctor = {
      id,
      _id: String(id),
      name: /^dr\.?\s/i.test(app_.name) ? app_.name : `Dr. ${app_.name}`,
      speciality: db.departments.find((d) => d.title.toLowerCase() === app_.speciality.toLowerCase()).title,
      degree: app_.degree,
      experience: app_.experience,
      about: app_.about,
      phone: app_.phone,
      fees: app_.fees,
      address: { line1: app_.clinic_address },
      registration_no: app_.registration_no,
      image: `https://ui-avatars.com/api/?size=300&background=efe7dc&color=872c25&font-size=0.36&name=${encodeURIComponent(app_.name.replace(/^Dr\.?\s*/i, ""))}`,
      availability: { days: [1, 2, 3, 4, 5], start: "10:00", end: "17:00", slot_minutes: 30 },
      offers_video: true,
      active: true,
    };
    db.doctors.push(doctor);
    user.doctor_id = doctor.id;
    Object.assign(app_, { status: "approved", doctor_id: doctor.id });
    pushNotification(user.id, "You're approved as a doctor", "Open the Doctor Portal to set your hours and see bookings.", "/doctor-portal");
    sendNotice(user, "Your Health Connect doctor application was approved",
      `Welcome aboard! Your profile is live. Open the Doctor Portal to see your bookings. An admin can adjust your working hours and photo.${note ? `\n\nNote from the admin: ${note}` : ""}`
    ).catch((err) => console.error("[applications] email failed:", err.message));
  } else if (req.params.decision === "reject") {
    app_.status = "rejected";
    if (user) {
      pushNotification(user.id, "Doctor application not approved", note || "You can apply again with updated details.", "/join-as-doctor");
      sendNotice(user, "Your Health Connect doctor application",
        `Thank you for applying. We couldn't approve your application this time.${note ? `\n\nReason: ${note}` : ""}\n\nYou're welcome to apply again.`
      ).catch((err) => console.error("[applications] email failed:", err.message));
    }
  } else return res.status(404).json({ detail: "Unknown action." });
  Object.assign(app_, { admin_note: note, decided_at: new Date().toISOString() });
  logAdmin(req, app_.status === "approved" ? "Approved doctor application" : "Rejected doctor application", app_.name, note);
  save();
  res.json(app_);
});

// ---------- family members ----------
const RELATIONS = ["Spouse", "Child", "Parent", "Sibling", "Grandparent", "Other"];
const MAX_FAMILY = 10;
function parseMember(body) {
  const name = String(body.name ?? "").trim().slice(0, 100);
  const relation = String(body.relation ?? "");
  const dob = String(body.dob ?? "");
  const gender = ["male", "female", "other", ""].includes(body.gender ?? "") ? body.gender ?? "" : "";
  if (nameError(name)) return { error: nameError(name) };
  if (!RELATIONS.includes(relation)) return { error: "Choose how they're related to you." };
  if (dob && !validPastDate(dob)) return { error: "Enter a valid date of birth." };
  return { member: { name, relation, dob, gender } };
}

app.post("/auth/me/family", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  user.family ||= [];
  if (user.family.length >= MAX_FAMILY) return res.status(400).json({ detail: `You can add up to ${MAX_FAMILY} family members.` });
  const { member, error } = parseMember(req.body || {});
  if (error) return res.status(400).json({ detail: error });
  user.family.push({ id: newId(), ...member });
  save();
  res.status(201).json(user.family);
});

app.put("/auth/me/family/:id", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const m = (user.family || []).find((x) => x.id === Number(req.params.id));
  if (!m) return res.status(404).json({ detail: "Family member not found." });
  const { member, error } = parseMember(req.body || {});
  if (error) return res.status(400).json({ detail: error });
  Object.assign(m, member);
  save();
  res.json(user.family);
});

app.delete("/auth/me/family/:id", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const before = (user.family || []).length;
  user.family = (user.family || []).filter((x) => x.id !== Number(req.params.id));
  if (user.family.length === before) return res.status(404).json({ detail: "Family member not found." });
  save(); // past appointments keep their copy of the name
  res.json(user.family);
});

// ---------- prescriptions ----------
// The doctor writes one after the visit has started; the patient sees and prints it.
// savedFollowUp: the date already on it, which may have passed by the time it's edited.
function parsePrescription(body, savedFollowUp) {
  const s = (v, max) => String(v ?? "").trim().slice(0, max);
  const medicines = (Array.isArray(body.medicines) ? body.medicines : [])
    .map((m) => ({ name: s(m?.name, 100), dosage: s(m?.dosage, 60), frequency: s(m?.frequency, 60), duration: s(m?.duration, 60), instructions: s(m?.instructions, 200) }))
    .filter((m) => m.name)
    .slice(0, 20);
  const advice = s(body.advice, 2000);
  const diagnosis = s(body.diagnosis, 300);
  const follow_up = s(body.follow_up, 10);
  if (follow_up && !isRealDate(follow_up)) return { error: "Choose a valid follow-up date." };
  if (follow_up && follow_up !== savedFollowUp && follow_up < toLocalDateString(new Date())) return { error: "The follow-up date can't be in the past." };
  if (!medicines.length && !advice) return { error: "Add at least one medicine or some advice." };
  return { prescription: { diagnosis, medicines, advice, follow_up } };
}

app.put("/doctor/appointments/:id/prescription", requireDoctor, (req, res) => {
  const appt = db.appointments.find((a) => a.id === Number(req.params.id) && a.doctor_id === req.doctor.id);
  if (!appt) return res.status(404).json({ detail: "Appointment not found." });
  if (appt.status === "cancelled") return res.status(400).json({ detail: "This appointment was cancelled." });
  if (toDate(appt.date, appt.time) > new Date())
    return res.status(400).json({ detail: "You can write a prescription once the visit has started." });
  const { prescription, error } = parsePrescription(req.body || {}, appt.prescription?.follow_up);
  if (error) return res.status(400).json({ detail: error });
  const isNew = !appt.prescription;
  appt.prescription = { ...prescription, issued_at: appt.prescription?.issued_at || new Date().toISOString(), updated_at: new Date().toISOString() };
  const patient = db.users.find((u) => u.id === appt.user_id);
  if (patient) {
    const forWho = appt.for_member ? ` for ${appt.for_member.name}` : "";
    pushNotification(patient.id, isNew ? "New prescription" : "Prescription updated", `${req.doctor.name}${forWho}, visit on ${appt.date_time}`, `/prescription/${appt.id}`);
    if (isNew)
      sendNotice(patient, `Your prescription from ${req.doctor.name}`,
        `${req.doctor.name} has written a prescription${forWho} for your visit on ${appt.date_time}. Open My Appointments on Health Connect to view or print it.`
      ).catch((err) => console.error("[prescription] email failed:", err.message));
  }
  save();
  res.json(forDoctor(appt));
});

// The patient, the doctor, or an admin can open a prescription.
app.get("/prescriptions/:appointmentId", requireAuth, (req, res) => {
  const user = currentUser(req, res);
  if (!user) return;
  const appt = db.appointments.find((a) => a.id === Number(req.params.appointmentId));
  const allowed = appt && (appt.user_id === user.id || appt.doctor_id === user.doctor_id || isAdmin(user));
  if (!allowed || !appt.prescription) return res.status(404).json({ detail: "Prescription not found." });
  const d = db.doctors.find((x) => x.id === appt.doctor_id);
  const p = db.users.find((u) => u.id === appt.user_id);
  const patient = appt.for_member
    ? { name: appt.for_member.name, gender: appt.for_member.gender, dob: appt.for_member.dob }
    : { name: p?.name || "", gender: p?.gender || "", dob: p?.dob || "" };
  res.json({
    id: appt.id,
    date_time: appt.date_time,
    mode: appt.mode,
    prescription: appt.prescription,
    patient,
    doctor: d ? { name: d.name, speciality: d.speciality, degree: d.degree, phone: d.phone, address: d.address, registration_no: d.registration_no || "" } : null,
  });
});

// ---------- notifications ----------
app.get("/notifications", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const mine = db.notifications.filter((n) => n.user_id === req.user.id);
  // The bell shows the latest 30; the notifications page asks for all (?all=1, up to 100 are kept).
  res.json({ unread: mine.filter((n) => !n.read).length, total: mine.length, items: (req.query.all ? mine : mine.slice(-30)).reverse() });
});

// Clear one notification.
app.delete("/notifications/:id", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const before = db.notifications.length;
  db.notifications = db.notifications.filter((n) => !(n.user_id === req.user.id && n.id === Number(req.params.id)));
  if (db.notifications.length === before) return res.status(404).json({ detail: "Notification not found." });
  save();
  res.json({ ok: true });
});

// Clear all of mine.
app.delete("/notifications", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  db.notifications = db.notifications.filter((n) => n.user_id !== req.user.id);
  save();
  res.json({ ok: true });
});

app.post("/notifications/read", requireAuth, (req, res) => {
  if (!currentUser(req, res)) return;
  const id = req.body?.id ? Number(req.body.id) : null; // one, or all when no id
  let changed = false;
  for (const n of db.notifications)
    if (n.user_id === req.user.id && !n.read && (id === null || n.id === id)) n.read = changed = true;
  if (changed) save();
  res.json({ ok: true });
});

// ---------- "find the right doctor" assistant (Claude) ----------
const ASSISTANT_LIMIT = 20; // requests per user per hour
const assistantHits = new Map();
const MAX_ASSISTANT_TURNS = 8;

app.get("/assistant/status", (req, res) => res.json({ enabled: assistantEnabled }));

// The logged-in user, or null for visitors (and for expired logins).
function optionalUser(req) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) return null;
  try {
    const claims = jwt.verify(token, JWT_SECRET);
    const user = db.users.find((u) => u.id === claims.id);
    return user && (claims.v || 0) === (user.token_version || 0) ? user : null;
  } catch {
    return null;
  }
}

// Anyone can ask. Logged-in users get the AI when it's set up; everyone else, and
// anyone the AI can't answer right now, gets the built-in guide (guide.js).
app.post("/assistant", rateLimit("assistant", 60, FIFTEEN_MIN), async (req, res) => {
  const raw = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages = raw
    .slice(-MAX_ASSISTANT_TURNS)
    .map((m) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: String(m?.content ?? "").trim().slice(0, 1000) }))
    .filter((m) => m.content);
  while (messages[0]?.role === "assistant") messages.shift(); // a long chat can be cut mid-exchange
  if (messages.at(-1)?.role !== "user") return res.status(400).json({ detail: "Tell me how you're feeling." });

  // Red flags get an answer straight away, without waiting for (or depending on) the AI.
  // Everything the patient has said counts, not only the last message.
  if (raw.some((m) => m?.role !== "assistant" && looksLikeEmergency(m?.content ?? "")))
    return res.json({ urgency: "emergency", department: null, doctors: [], summary: "", advice: EMERGENCY_ADVICE, follow_up_question: null, source: "rules" });

  const user = optionalUser(req);
  const card = (d) => user ? ({
    id: d.id, name: d.name, speciality: d.speciality, degree: d.degree, fees: d.fees, image: d.image,
    offers_video: d.offers_video !== false, next_available: nextAvailable(d), ...ratingOf(d.id),
  }) : visitorDoctor(d);
  const answerFromGuide = () => {
    const result = guideTo(messages.filter((m) => m.role === "user").map((m) => m.content), db.departments);
    const soon = (d) => (d.next_available ? `${d.next_available.date} ${d.next_available.time}` : "9999");
    const doctors = activeDoctors()
      .filter((d) => d.speciality === result.department)
      .map((d) => ({ d, when: soon({ next_available: nextAvailable(d) }) }))
      .sort((a, b) => a.when.localeCompare(b.when))
      .slice(0, 3)
      .map(({ d }) => card(d));
    res.json({ ...result, doctors, source: "guide" });
  };

  if (!assistantEnabled || !user) return answerFromGuide();
  const now = Date.now();
  const recent = (assistantHits.get(user.id) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (recent.length >= ASSISTANT_LIMIT) return answerFromGuide();
  assistantHits.set(user.id, [...recent, now]);

  try {
    const result = await suggestDoctor({ messages, departments: db.departments, doctors: activeDoctors() });
    if (!result) return res.status(422).json({ detail: "I couldn't help with that. Please browse doctors by department." });
    const doctors = result.doctor_ids.map((id) => activeDoctors().find((d) => d.id === id)).filter(Boolean).map(card);
    delete result.doctor_ids; // the page gets the doctors themselves
    res.json({ ...result, doctors, source: "ai" });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error("[assistant] invalid Anthropic credentials");
    else console.error("[assistant] failed:", err.message);
    answerFromGuide();
  }
});

// ---------- contact form ----------
const contactHits = new Map(); // ip -> recent send times, to limit spam
const CONTACT_LIMIT = 5; // messages per IP
const CONTACT_WINDOW_MS = 10 * 60 * 1000; // per 10 minutes

app.post("/contact", async (req, res) => {
  const clean = (v, max) => String(v ?? "").trim().slice(0, max);
  const msg = {
    name: clean(req.body?.name, 100),
    email: clean(req.body?.email, 200),
    phone: clean(req.body?.phone, 30),
    subject: clean(req.body?.subject, 200),
    message: clean(req.body?.message, 5000),
  };
  if (!msg.name || !msg.email || !msg.message)
    return res.status(400).json({ detail: "Name, email and message are required." });
  if (nameError(msg.name)) return res.status(400).json({ detail: nameError(msg.name) });
  if (emailError(msg.email)) return res.status(400).json({ detail: emailError(msg.email) });
  if (phoneError(msg.phone)) return res.status(400).json({ detail: phoneError(msg.phone) });
  if (msg.message.length < 10) return res.status(400).json({ detail: "Message should be at least 10 characters." });

  const now = Date.now();
  const recent = (contactHits.get(req.ip) || []).filter((t) => now - t < CONTACT_WINDOW_MS);
  if (recent.length >= CONTACT_LIMIT)
    return res.status(429).json({ detail: "Too many messages. Please try again in a few minutes." });
  contactHits.set(req.ip, [...recent, now]);

  const saved = { id: newId(), ...msg, created_at: new Date(now).toISOString() };
  db.messages.push(saved);
  save();
  // The message is already saved, so a failed email doesn't fail the request.
  sendContactMessage(saved).catch((err) => console.error("[contact] could not forward message:", err.message));
  res.status(201).json({ message: "Thanks! Your message has been sent. We'll get back to you soon." });
});

app.get("/", (req, res) => res.json({ status: "ok" }));

// Return JSON errors (e.g. malformed request bodies) instead of HTML stack traces.
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ detail: status >= 500 ? "Internal server error" : err.message });
});

// ---------- reminders ----------
const HOUR_MS = 60 * 60 * 1000;
const REMINDERS = [
  { kind: "reminder_day", flag: "reminded_day", before: 24 * HOUR_MS },
  { kind: "reminder_hour", flag: "reminded_hour", before: HOUR_MS },
];

// Emails a reminder 24 hours and 1 hour before each upcoming appointment, once each.
// A reminder whose moment had already passed at booking time is skipped, not sent late.
function sendDueReminders(now = new Date()) {
  let sent = 0;
  let changed = false;
  for (const a of db.appointments) {
    if (a.status !== "booked" || !a.date || a.payment?.status === "pending") continue;
    const start = toDate(a.date, a.time);
    if (start <= now) continue;
    const hourDue = start - now <= HOUR_MS;
    for (const { kind, flag, before } of REMINDERS) {
      if (a[flag] || start - now > before) continue;
      a[flag] = true;
      changed = true;
      // Skip a reminder whose moment had passed when the visit was booked or moved, and the
      // day-before one if it's already within the hour (e.g. the server was down).
      const bookedLate = new Date(a.rescheduled_at || a.created_at || 0) > new Date(start - before);
      if (bookedLate || (kind === "reminder_day" && hourDue)) continue;
      const user = db.users.find((u) => u.id === a.user_id);
      const doctor = db.doctors.find((d) => d.id === a.doctor_id);
      if (user && doctor) {
        notify(kind, user, a, doctor);
        sent++;
      }
    }
  }
  if (changed) save();
  return sent;
}

// Rescheduling makes both reminders due again for the new time.
function resetReminders(appt) {
  delete appt.reminded_day;
  delete appt.reminded_hour;
}

// Older generated avatars used random colours; switch them to the clinic palette.
{
  let changed = false;
  for (const d of db.doctors) {
    if (d.image?.includes("background=random")) {
      d.image = d.image.replace("background=random", "background=efe7dc&color=872c25&font-size=0.36");
      changed = true;
    }
  }
  // Bookings made before visit lengths were saved get the doctor's current length.
  for (const a of db.appointments) {
    if (a.slot_minutes || a.status !== "booked") continue;
    a.slot_minutes = db.doctors.find((d) => d.id === a.doctor_id)?.availability?.slot_minutes || 30;
    changed = true;
  }
  if (changed) save();
}

app.listen(PORT, (err) => {
  // Express passes start-up errors here. Stop, or a second copy would keep running unseen and overwrite saved data.
  if (err) {
    console.error(err.code === "EADDRINUSE" ? `Port ${PORT} is already in use. Another backend is still running: stop it, then start again.` : err.message);
    process.exit(1);
  }
  console.log(`Health Connect API running on http://localhost:${PORT}`);
});
setInterval(() => sendDueReminders(), 5 * 60 * 1000);
setTimeout(() => sendDueReminders(), 5000);

// On shutdown, finish any database writes still in flight.
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await flush();
    process.exit(0);
  });
