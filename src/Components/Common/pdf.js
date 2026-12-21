// Builds real PDF files in the browser for prescriptions and payment receipts.
// jsPDF is loaded on demand so it doesn't weigh down the first page load.
const BRICK = [163, 55, 46];
const INK = [33, 29, 25];
const MUTED = [110, 102, 92];
const RULE = [221, 214, 204];

const longDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";
const rupees = (paise) => `Rs ${(Number(paise || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
// jsPDF's built-in fonts only cover Latin-1, so swap the punctuation it can't draw.
const clean = (s) =>
  String(s ?? "")
    .replace(/₹/g, "Rs ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/·/g, "-");

// Hindi, Marathi and other scripts aren't in those fonts, and leaving words out of a prescription
// isn't safe. The browser can draw them, so such lines go into the PDF as sharp pictures.
const needsPicture = (s) => /[^\x20-\x7E\xA0-\xFF\n]/.test(s);
const SCALE = 4; // pixels per point
const canvasFont = (size, bold) => `${bold ? "bold " : ""}${size}px Helvetica, Arial, "Noto Sans Devanagari", "Nirmala UI", sans-serif`;
let ruler;
const widthOf = (s, size, bold) => {
  ruler ||= document.createElement("canvas").getContext("2d");
  ruler.font = canvasFont(size, bold);
  return ruler.measureText(s).width;
};

// Splits text into lines that fit, breaking between words (or inside one that's too long).
function wrapLines(doc, s, width, size, bold) {
  if (!needsPicture(s)) return doc.splitTextToSize(s, width);
  const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" }); // keeps joined letters together
  const lines = [];
  for (const paragraph of s.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const longer = line ? `${line} ${word}` : word;
      if (widthOf(longer, size, bold) <= width) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const { segment } of letters.segment(word)) {
        if (line && widthOf(line + segment, size, bold) > width) {
          lines.push(line);
          line = "";
        }
        line += segment;
      }
    }
    lines.push(line);
  }
  return lines;
}

// Draws lines with the first baseline at y, like doc.text, which it uses for plain Latin text.
function drawLines(doc, lines, x, y, { size, bold = false, color, align, lineHeight = size * 1.15 }) {
  lines.forEach((line, i) => {
    const base = y + i * lineHeight;
    if (!needsPicture(line)) return doc.text(line, x, base, { align });
    const w = Math.ceil(widthOf(line, size, bold)) + 2;
    const [up, h] = [size * 1.2, size * 1.7]; // room above and below for vowel signs
    const canvas = document.createElement("canvas");
    canvas.width = w * SCALE;
    canvas.height = Math.ceil(h * SCALE);
    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.font = canvasFont(size, bold);
    ctx.fillStyle = `rgb(${color.join(",")})`;
    ctx.fillText(line, 0, up);
    doc.addImage(canvas.toDataURL("image/png"), "PNG", align === "right" ? x - w : x, base - up, w, h);
  });
}

const TINT = [250, 246, 240];
const WHITE = [255, 255, 255];

// An A4 page with Health Connect's letterhead, and helpers that keep track of where the next
// thing goes. `at.y` is that position; `ensure` starts a new page when something won't fit.
async function newDoc(title, subtitle) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  const right = W - M;
  const colWidth = (W - 2 * M - 32) / 2;
  const col2 = M + colWidth + 32;
  const at = { y: 0 };

  const setFont = (size, bold) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
  };
  const wrap = (str, width, { size = 10.5, bold = false } = {}) => {
    setFont(size, bold);
    return wrapLines(doc, clean(str), width, size, bold);
  };
  // Writes text with its first baseline at `base` and returns the baseline after the last line.
  const put = (str, x, base, { size = 10.5, bold = false, color = INK, align, width = right - x } = {}) => {
    const lines = wrap(str, width, { size, bold });
    doc.setTextColor(...color);
    const lineHeight = size * 1.4;
    drawLines(doc, lines, x, base, { size, bold, color, align, lineHeight });
    return base + lines.length * lineHeight;
  };
  const label = (str, x, base, opts) => put(str, x, base, { size: 8.5, bold: true, color: MUTED, ...opts });
  const line = (color = RULE, weight = 0.75) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(weight);
    doc.line(M, at.y, right, at.y);
  };
  // Returns true if it had to start a new page.
  const ensure = (h) => {
    if (at.y + h <= H - 60) return false;
    doc.addPage();
    at.y = M + 12;
    return true;
  };
  // Long text, one line at a time, so it runs on to the next page instead of off this one.
  const flow = (str, { size = 10.5, color = INK } = {}) => {
    for (const l of wrap(str, right - M, { size })) {
      ensure(size * 1.5);
      setFont(size, false); // a new page can reset it
      doc.setTextColor(...color);
      drawLines(doc, [l], M, at.y, { size, color });
      at.y += size * 1.5;
    }
  };
  // A small label, a name in bold and muted details under it. Returns where it ends.
  const column = (x, heading, name, details) => {
    label(heading, x, at.y);
    let base = put(name, x, at.y + 19, { size: 12, bold: true, width: colWidth });
    for (const d of details.filter(Boolean)) base = put(d, x, base, { color: MUTED, width: colWidth });
    return base;
  };
  const footer = (note) => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      put(note, M, H - 28, { size: 8.5, color: MUTED, width: 420 });
      put(`Page ${i} of ${pages}`, right, H - 28, { size: 8.5, color: MUTED, align: "right", width: 80 });
    }
  };

  // Letterhead: a cross on a brick square, the clinic, and what this document is.
  doc.setFillColor(...BRICK);
  doc.rect(0, 0, W, 6, "F");
  doc.roundedRect(M, 42, 38, 38, 8, 8, "F");
  doc.setFillColor(...WHITE);
  doc.rect(M + 16, 51, 6, 20, "F");
  doc.rect(M + 9, 58, 20, 6, "F");
  put("Health Connect", M + 50, 59, { size: 17, bold: true });
  put("MG Road, Pune", M + 50, 75, { size: 10, color: MUTED });
  put(title, right, 59, { size: 13, bold: true, color: BRICK, align: "right", width: 220 });
  put(subtitle, right, 75, { size: 10, color: MUTED, align: "right", width: 220 });
  at.y = 106;

  return { doc, W, M, right, colWidth, col2, at, wrap, put, label, line, ensure, flow, column, footer };
}

const ageOf = (dob) => {
  if (!dob) return "";
  const d = new Date(dob);
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) a--;
  return `${a} yrs`;
};

export async function downloadPrescriptionPdf(rx, id) {
  const { prescription: p } = rx;
  const doctor = rx.doctor || {};
  const patient = rx.patient || {};
  const { doc, W, M, right, col2, at, wrap, put, label, line, ensure, flow, column, footer } = await newDoc("Prescription", `Issued ${longDate(p.issued_at)}`);

  // Who it's for and who wrote it.
  at.y = 124;
  const gender = patient.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : "";
  const left = column(M, "Patient", patient.name || "Patient", [
    [gender, ageOf(patient.dob)].filter(Boolean).join(", "),
    rx.date_time && `Visit: ${String(rx.date_time).replace(" | ", ", ")}${rx.mode === "video" ? " (video)" : ""}`,
  ]);
  const by = column(col2, "Prescribed by", doctor.name || "Doctor", [
    [doctor.degree, doctor.speciality].filter(Boolean).join(", "),
    doctor.registration_no && `Reg. no. ${doctor.registration_no}`,
    doctor.phone && `Phone ${doctor.phone}`,
  ]);
  at.y = Math.max(left, by) + 10;

  if (p.diagnosis) {
    const lines = wrap(p.diagnosis, W - 2 * M - 40, { size: 12, bold: true });
    const h = 42 + lines.length * 16.8;
    doc.setFillColor(...TINT);
    doc.roundedRect(M, at.y, W - 2 * M, h, 8, 8, "F");
    label("Diagnosis", M + 20, at.y + 23);
    put(p.diagnosis, M + 20, at.y + 42, { size: 12, bold: true, width: W - 2 * M - 40 });
    at.y += h;
  }
  at.y += 28;

  // One row per medicine: what to take, how often, for how long.
  if (p.medicines?.length) {
    const cols = [
      { x: M, width: 20 },
      { x: M + 22, width: 215 },
      { x: M + 252, width: 130 },
      { x: M + 397, width: right - M - 397 },
    ];
    const head = () => {
      ["", "Medicine", "How often", "How long"].forEach((t, i) => t && label(t, cols[i].x, at.y));
      at.y += 9;
      line(INK, 1);
    };
    ensure(80);
    head();
    p.medicines.forEach((m, i) => {
      const heightOf = (str, width, opts) => (str ? wrap(str, width, opts).length * (opts?.size || 10.5) * 1.4 : 0);
      const wide = right - cols[1].x;
      const nameHeight = heightOf(m.name, cols[1].width, { size: 11.5, bold: true }) + heightOf(m.dosage, cols[1].width);
      const top = Math.max(nameHeight, heightOf(m.frequency, cols[2].width), heightOf(m.duration, cols[3].width));
      if (ensure(top + heightOf(m.instructions, wide, { size: 10 }) + 24)) head(); // a row is never split
      const base = at.y + 21;
      put(`${i + 1}.`, cols[0].x, base, { color: MUTED });
      const afterName = put(m.name, cols[1].x, base, { size: 11.5, bold: true, width: cols[1].width });
      if (m.dosage) put(m.dosage, cols[1].x, afterName, { width: cols[1].width });
      put(m.frequency || "-", cols[2].x, base, { width: cols[2].width });
      put(m.duration || "-", cols[3].x, base, { width: cols[3].width });
      at.y = base + top;
      if (m.instructions) at.y = put(m.instructions, cols[1].x, at.y, { size: 10, color: MUTED, width: wide });
      line();
    });
    at.y += 30;
  }

  if (p.advice) {
    ensure(50);
    label("Advice", M, at.y);
    at.y += 18;
    flow(p.advice);
    at.y += 16;
  }
  if (p.follow_up) {
    ensure(50);
    label("Follow-up visit", M, at.y);
    put(longDate(`${p.follow_up}T00:00`), M, at.y + 18, { size: 12, bold: true });
  }

  footer("Electronically generated by Health Connect.");
  doc.save(`prescription-${id}.pdf`);
}

const BADGES = {
  paid: { label: "PAID", ink: [28, 101, 62], fill: [223, 240, 229] },
  partially_refunded: { label: "PART REFUNDED", ink: [138, 80, 12], fill: [252, 236, 210] },
  refunded: { label: "REFUNDED", ink: [138, 80, 12], fill: [252, 236, 210] },
};
const CLINIC_METHODS = { cash: "Cash", upi: "UPI", card: "Card" };

export async function downloadReceiptPdf(a, patientName) {
  const p = a.payment || {};
  const refunds = (p.refunds || []).filter((r) => r.status !== "failed");
  const net = (p.amount || 0) - refunds.reduce((s, r) => s + r.amount, 0);
  const receiptNo = `HC-${String(a.id).padStart(6, "0")}`;
  const { doc, W, M, right, colWidth, col2, at, put, label, line, ensure, column, footer } = await newDoc("Payment receipt", `No. ${receiptNo}`);

  // The amount and its status, readable at a glance.
  doc.setFillColor(...TINT);
  doc.roundedRect(M, at.y, W - 2 * M, 86, 8, 8, "F");
  label(refunds.length ? "Net amount paid" : "Amount paid", M + 20, at.y + 27);
  put(rupees(net), M + 20, at.y + 58, { size: 27, bold: true });
  const badge = BADGES[p.status] || BADGES.paid;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const badgeWidth = doc.getTextWidth(badge.label) + 22;
  doc.setFillColor(...badge.fill);
  doc.roundedRect(right - 20 - badgeWidth, at.y + 17, badgeWidth, 21, 10.5, 10.5, "F");
  put(badge.label, right - 20 - badgeWidth + 11, at.y + 31, { size: 9, bold: true, color: badge.ink });
  if (p.paid_at) put(`Paid on ${longDate(p.paid_at)}`, right - 20, at.y + 60, { size: 10, color: MUTED, align: "right", width: 220 });

  // Who paid, and for which visit.
  at.y += 118;
  const when = a.date ? new Date(`${a.date}T${a.time}`) : null;
  const billed = column(M, "Billed to", a.for_member?.name || patientName, [a.for_member && `Booked by ${patientName}`]);
  const visit = column(col2, "Appointment", a.doctor?.name || "Doctor", [
    a.doctor?.speciality?.title ?? a.doctor?.speciality,
    when && `${longDate(when)}, ${when.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`,
    a.mode === "video" ? "Video call" : a.doctor?.address?.line1 || "At the clinic",
    a.status === "cancelled" && "This visit was cancelled",
  ]);
  at.y = Math.max(billed, visit) + 18;

  // What was charged, then anything sent back.
  const row = (title, note, amount) => {
    ensure(50);
    const base = put(title, M, at.y + 22, { size: 11, width: 340 });
    put(amount, right, at.y + 22, { size: 11, align: "right", width: 140 });
    at.y = note ? put(note, M, base, { size: 9.5, color: MUTED, width: 340 }) : base;
    line();
  };
  label("Description", M, at.y);
  label("Amount", right, at.y, { align: "right", width: 140 });
  at.y += 9;
  line(INK, 1);
  row("Consultation fee", a.mode === "video" ? "Video consultation" : "Clinic visit", rupees(p.amount));
  for (const r of refunds)
    row("Refund", `${longDate(r.created_at || r.at)}${r.status && r.status !== "processed" ? ", on its way to your account" : ""}`, `- ${rupees(r.amount)}`);
  ensure(40);
  put(refunds.length ? "Net amount paid" : "Total paid", M, at.y + 26, { size: 12.5, bold: true, width: 300 });
  put(rupees(net), right, at.y + 26, { size: 12.5, bold: true, align: "right", width: 180 });
  at.y += 62;

  // How it was paid.
  const facts = [
    ["Payment method", p.method === "online" ? "Online (Razorpay)" : p.method === "free" ? "No charge" : ["At the clinic", CLINIC_METHODS[p.clinic_method]].filter(Boolean).join(", ")],
    ["Payment ID", p.payment_id],
  ].filter(([, value]) => value);
  ensure(50);
  facts.forEach(([title, value], i) => {
    const x = M + i * (colWidth + 32);
    label(title, x, at.y);
    put(value, x, at.y + 17, { width: colWidth });
  });

  footer("This is a computer-generated receipt and needs no signature.");
  doc.save(`receipt-${receiptNo}.pdf`);
}

const VISIT_STATUS = { cancelled: "Cancelled", completed: "Completed", no_show: "Missed" };
const PAYMENT_STATUS = { paid: "paid", unpaid: "to pay at the clinic", pending: "waiting for payment", refunded: "refunded", partially_refunded: "part refunded", cancelled: "not taken", expired: "not completed" };
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const byNewest = (list) => [...(list || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

// Everything from /auth/me/export as a document people can read. The JSON file has the same data for other software.
export async function downloadMyDataPdf(data) {
  const { doc, M, right, at, put, line, ensure, flow, footer } = await newDoc("Your data", `Created ${longDate(data.exported_at)}`);
  const u = data.profile;

  const section = (title, items, draw) => {
    ensure(90); // keeps a heading with what follows it
    at.y += 22;
    put(items ? `${title} (${items.length})` : title, M, at.y, { size: 13, bold: true, color: BRICK });
    at.y += 9;
    line(INK, 1);
    at.y += 20;
    if (!items) return draw();
    if (!items.length) flow("None", { color: MUTED });
    items.forEach(draw);
  };
  // One entry: a bold title with a short note on the right, then its details.
  const entry = (title, note, details = []) => {
    ensure(48);
    if (note) put(note, right, at.y, { size: 9.5, color: MUTED, align: "right", width: 130 });
    at.y = put(title, M, at.y, { size: 11, bold: true, width: right - M - 145 });
    for (const d of details.filter(Boolean)) flow(d, { size: 10, color: MUTED });
    at.y += 10;
  };

  at.y = 100;
  section("Profile", null, () => {
    [
      ["Name", u.name],
      ["Username", u.username],
      ["Email", u.email],
      ["Phone", u.phone],
      ["Gender", capital(u.gender)],
      ["Date of birth", u.dob && longDate(`${u.dob}T00:00`)],
      ["Address", u.address],
      ["Profile photo", u.photo ? "Saved" : ""],
    ].forEach(([name, value]) => {
      ensure(30);
      put(name, M, at.y, { color: MUTED, width: 110 });
      at.y = put(value || "Not added", M + 120, at.y, { color: value ? INK : MUTED }) + 3;
    });
  });

  section("Family members", u.family || [], (m) =>
    entry(m.name, m.relation, [[capital(m.gender), m.dob && `Born ${longDate(`${m.dob}T00:00`)}`].filter(Boolean).join(", ")])
  );

  const visits = [...data.appointments].sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
  section("Appointments", visits, (a) => {
    const p = a.payment;
    const rx = a.prescription;
    const when = new Date(`${a.date}T${a.time}`);
    entry(a.doctor?.name || "Doctor", VISIT_STATUS[a.status] || (when < new Date() ? "Past" : "Upcoming"), [
      `${longDate(when)}, ${when.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}, ${a.mode === "video" ? "video call" : "at the clinic"}${a.doctor?.speciality ? `, ${a.doctor.speciality}` : ""}`,
      a.for_member && `For ${a.for_member.name} (${a.for_member.relation})`,
      p && p.method !== "free" && `Fee: ${rupees(p.amount)}, ${PAYMENT_STATUS[p.status] || p.status}${p.payment_id ? ` (payment ID ${p.payment_id})` : ""}`,
      ...(p?.refunds || []).map((r) => `Refund: ${rupees(r.amount)}, ${{ processed: "completed", failed: "delayed" }[r.status] || "on its way"}`),
      a.cancel_reason && `Reason: ${a.cancel_reason}`,
      a.notes && `Doctor's notes: ${a.notes}`,
      rx?.diagnosis && `Diagnosis: ${rx.diagnosis}`,
      ...(rx?.medicines || []).map((m) => `Medicine: ${[m.name, m.dosage, m.frequency, m.duration, m.instructions].filter(Boolean).join(", ")}`),
      rx?.advice && `Advice: ${rx.advice}`,
      rx?.follow_up && `Follow-up: ${longDate(`${rx.follow_up}T00:00`)}`,
    ]);
  });

  section("Medical records", byNewest(data.medical_records), (r) =>
    entry(r.title, longDate(r.created_at), [`File: ${r.file_name}`])
  );
  if (data.medical_records.length) flow("The files themselves aren't in this copy. You can download them from Medical records on the website.", { size: 9.5, color: MUTED });

  section("Reviews", byNewest(data.reviews), (r) => entry(r.doctor_name || "Doctor", longDate(r.created_at), [`${r.rating} out of 5`, r.comment]));
  section("Waitlist", data.waitlist, (w) => entry(w.doctor_name || "Doctor", "", [`Waiting for ${longDate(`${w.date}T00:00`)}`]));
  section("Messages to the clinic", byNewest(data.contact_messages), (m) =>
    entry(m.subject || "Message", longDate(m.created_at), [`From ${[m.name, m.email, m.phone].filter(Boolean).join(", ")}`, m.message])
  );
  section("Doctor applications", byNewest(data.doctor_applications), (a) =>
    entry(a.name, capital(a.status), [
      [a.speciality, a.degree, a.experience].filter(Boolean).join(", "),
      `Registration no. ${a.registration_no}`,
      `Phone ${a.phone}, fee Rs ${a.fees}`,
      a.clinic_address,
      a.about,
      a.admin_note && `Note from the admin: ${a.admin_note}`,
    ])
  );
  section("Notifications", byNewest(data.notifications), (n) => entry(n.title, longDate(n.created_at), [n.body]));

  footer("Private: this file contains personal health details.");
  doc.save(`health-connect-data-${u.username}.pdf`);
}
