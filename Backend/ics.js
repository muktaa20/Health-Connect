// Builds a calendar invite (.ics) for an appointment. Google Calendar, Outlook and
// Apple Calendar all open these. A cancelled appointment produces a cancellation,
// which removes the event when the patient opens it.

const pad = (n) => String(n).padStart(2, "0");
// UTC timestamp in iCalendar form, e.g. 20261219T043000Z
const icsTime = (d) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
// Escapes text values (commas, semicolons, backslashes and new lines are special).
const esc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function buildIcs(appt, doctor) {
  const [y, m, d] = appt.date.split("-").map(Number);
  const [hh, mm] = appt.time.split(":").map(Number);
  const start = new Date(y, m - 1, d, hh, mm); // clinic time (env.js sets the timezone)
  const end = new Date(start.getTime() + (appt.slot_minutes || doctor.availability?.slot_minutes || 30) * 60000);
  const cancelled = appt.status === "cancelled";
  const times = [appt.created_at, appt.updated_at, appt.cancelled_at].filter(Boolean).map((t) => new Date(t).getTime());
  const lastChange = times.length ? Math.max(...times) : Date.now();
  const where = appt.mode === "video" ? appt.video_url : doctor.address?.line1 || "";
  const who = appt.for_member ? ` for ${appt.for_member.name}` : "";
  const description =
    appt.mode === "video"
      ? `Video consultation${who}. Join here: ${appt.video_url}`
      : `Clinic visit${who}. Clinic phone: ${doctor.phone || "-"}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Health Connect//Appointments//EN",
    `METHOD:${cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:appointment-${appt.id}@healthconnect`,
    // A higher sequence tells calendars this replaces an earlier version (moved or cancelled).
    `SEQUENCE:${Math.floor(lastChange / 1000)}`,
    `DTSTAMP:${icsTime(new Date())}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${esc(`Appointment with ${doctor.name}`)}`,
    `DESCRIPTION:${esc(description)}`,
    `LOCATION:${esc(where)}`,
    `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
    ...(cancelled ? [] : ["BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", "DESCRIPTION:Appointment in 1 hour", "END:VALARM"]),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}
