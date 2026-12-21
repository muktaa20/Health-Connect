import { Resend } from "resend";
import { buildIcs } from "./ics.js";

const apiKey = process.env.RESEND_API_KEY;
const from = process.env.MAIL_FROM || "Health Connect <onboarding@resend.dev>";
const resend = apiKey ? new Resend(apiKey) : null;

export const emailEnabled = Boolean(resend);

// Sends one email through Resend. Without RESEND_API_KEY it prints `fallback`
// to the server output instead, so the project runs without a Resend account.
async function sendMail({ to, subject, text, html, fallback, attachments }) {
  if (!resend) {
    console.log(`[mail] RESEND_API_KEY not set. ${fallback}`);
    return;
  }
  const { error } = await resend.emails.send({ from, to, subject, text, html, attachments });
  if (error) throw new Error(error.message || "Resend failed to send the email");
}

function codeEmail({ email, name, code, subject, intro, ignoreLine, label }) {
  return sendMail({
    to: email,
    subject,
    text: `Hi ${name},\n\n${intro} ${code}.\nIt expires in 10 minutes.\n\n${ignoreLine}`,
    html: `<p>Hi ${escapeHtml(name)},</p>
<p>${intro}</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>
<p>It expires in 10 minutes. ${ignoreLine}</p>`,
    fallback: `${label} code for ${email}: ${code}`,
  });
}

export function sendVerificationCode(email, name, code) {
  return codeEmail({
    email,
    name,
    code,
    subject: "Your Health Connect verification code",
    intro: "Your Health Connect verification code is",
    ignoreLine: "If you didn't sign up, you can ignore this email.",
    label: "Verification",
  });
}

export function sendPasswordResetCode(email, name, code) {
  return codeEmail({
    email,
    name,
    code,
    subject: "Reset your Health Connect password",
    intro: "Your Health Connect password reset code is",
    ignoreLine: "If you didn't ask to reset your password, you can ignore this email. Your password won't change.",
    label: "Password reset",
  });
}

const APPOINTMENT_COPY = {
  booked: { subject: "Appointment confirmed", line: "Your appointment is confirmed." },
  rescheduled: { subject: "Appointment rescheduled", line: "Your appointment has been moved to a new time." },
  cancelled: { subject: "Appointment cancelled", line: "Your appointment has been cancelled." },
  reminder_day: { subject: "Reminder: appointment tomorrow", line: "This is a reminder that you have an appointment tomorrow." },
  reminder_hour: { subject: "Reminder: appointment in 1 hour", line: "Your appointment starts in about an hour." },
};

// kind: "booked" | "rescheduled" | "cancelled"
export function sendAppointmentEmail(kind, user, appt, doctor) {
  const { subject, line } = APPOINTMENT_COPY[kind];
  const rows = [
    ...(appt.for_member ? [["Patient", `${appt.for_member.name} (${appt.for_member.relation})`]] : []),
    ["Doctor", `${doctor.name} (${doctor.speciality?.title ?? doctor.speciality})`],
    ["When", appt.date_time],
    appt.mode === "video"
      ? ["Where", `Video call. Join from My Appointments, or open ${appt.video_url}`]
      : ["Where", doctor.address?.line1 || "-"],
    ["Clinic phone", doctor.phone || "-"],
  ];
  const footer =
    kind === "cancelled"
      ? "You can book a new appointment any time on Health Connect."
      : "Need to change it? Open My Appointments on Health Connect to reschedule or cancel.";
  return sendMail({
    to: user.email,
    subject: `${subject}: ${doctor.name}, ${appt.date_time}`,
    text: `Hi ${user.name},\n\n${line}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${footer}`,
    html: `<p>Hi ${escapeHtml(user.name)},</p>
<p>${line}</p>
<table cellpadding="4">${rows.map(([k, v]) => `<tr><td><b>${k}</b></td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>
<p>${footer}</p>`,
    fallback: `Appointment ${kind} email for ${user.email}: ${doctor.name}, ${appt.date_time}`,
    // A calendar invite, so the visit lands in (or is removed from) the patient's calendar.
    attachments: ["booked", "rescheduled", "cancelled"].includes(kind)
      ? [{ filename: "appointment.ics", content: Buffer.from(buildIcs(appt, doctor)).toString("base64") }]
      : undefined,
  });
}

// Forwards a contact-form message to CONTACT_INBOX. Replying to the email goes to the sender.
// Without CONTACT_INBOX the message is only saved in the database.
export async function sendContactMessage(m) {
  const inbox = process.env.CONTACT_INBOX;
  if (!inbox) return;
  const rows = [
    ["Name", m.name],
    ["Email", m.email],
    ["Phone", m.phone || "-"],
    ["Subject", m.subject || "-"],
  ];
  if (!resend) {
    console.log(`[mail] RESEND_API_KEY not set. Contact message from ${m.email}: ${m.subject || "(no subject)"}`);
    return;
  }
  const { error } = await resend.emails.send({
    from,
    to: inbox,
    replyTo: m.email,
    subject: `Contact form: ${m.subject || "New message"} (from ${m.name})`,
    text: `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${m.message}`,
    html: `<table>${rows.map(([k, v]) => `<tr><td><b>${k}</b></td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>
<p style="white-space:pre-wrap">${escapeHtml(m.message)}</p>`,
  });
  if (error) throw new Error(error.message || "Resend failed to send the email");
}

// A short message with an optional link back into the site, e.g. "a slot opened up".
export function sendNotice(user, subject, body) {
  return sendMail({
    to: user.email,
    subject,
    text: `Hi ${user.name},\n\n${body}\n\nHealth Connect`,
    html: `<p>Hi ${escapeHtml(user.name)},</p><p>${escapeHtml(body).replace(/\n/g, "<br>")}</p><p>Health Connect</p>`,
    fallback: `Notice for ${user.email}: ${subject}`,
  });
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export { sendMail };
