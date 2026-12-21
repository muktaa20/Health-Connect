import { API_URL } from "../../config";
import { Loading, Empty, LoadError } from "../Common/States";
import { Phone, CalendarHeart, CalendarClock, Star, Video, CalendarPlus, FileText, CreditCard, Download } from "lucide-react";
import { downloadPrescriptionPdf, downloadReceiptPdf } from "../Common/pdf";
import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import SlotPicker from "../Common/SlotPicker";
import Stars from "../Common/Stars";
import { payForAppointment, paymentToast, failedRefund, formatPaise } from "../Common/razorpay";
import "./Appointments.css";

// What the patient sees about paying for a visit.
const PaymentInfo = ({ a }) => {
  const p = a.payment;
  if (!p || p.method === "free") return null;
  // Split the refunds up, so each amount is only ever described one way.
  const sum = (test) => (p.refunds || []).filter(test).reduce((total, r) => total + r.amount, 0);
  const returned = sum((r) => r.status === "processed");
  const onItsWay = sum((r) => r.status !== "processed" && r.status !== "failed");
  const delayed = Math.min(failedRefund(p)?.amount || 0, p.amount - returned - onItsWay);
  let text, style;
  if (["paid", "refunded", "partially_refunded"].includes(p.status)) [text, style] = [`Paid ${formatPaise(p.amount)} ${p.method === "online" ? "online" : "at the clinic"}`, "appointments__payment--paid"];
  else if (p.status === "pending") [text, style] = [`Payment of ${formatPaise(p.amount)} needed to confirm`, "appointments__payment--waiting"];
  else if (p.status === "unpaid") [text, style] = [`${formatPaise(p.amount)} to pay at the clinic`, "text-soft"];
  else if (p.status === "expired") [text, style] = ["Payment not completed in time", "text-muted"];
  else if (p.status === "cancelled") [text, style] = ["No payment taken", "text-muted"];
  else [text, style] = [`${formatPaise(p.amount)} · ${p.status}`, "text-soft"];
  return (
    <div className="appointments__payment">
      <p className={style}>{text}</p>
      {returned > 0 && <p className="text-body">{formatPaise(returned)} refunded</p>}
      {onItsWay > 0 && <p className="text-body">{formatPaise(onItsWay)} refund on its way (5–7 working days)</p>}
      {delayed > 0 && (
        <p className="appointments__payment--waiting">{formatPaise(delayed)} refund delayed. The clinic has been told and will send it again. You don't need to do anything.</p>
      )}
    </div>
  );
};

// The refund a patient would get for cancelling now, in words, for the confirm box.
const refundNote = (a, policy) => {
  const p = a.payment;
  if (!p || p.method !== "online" || p.status !== "paid") return "";
  const hoursLeft = (new Date(`${a.date}T${a.time}`) - Date.now()) / 3600000;
  const hours = policy?.full_refund_hours ?? 4;
  const full = hoursLeft >= hours && !a.late_change;
  const pct = full ? 100 : policy?.late_refund_percent ?? 0;
  if (pct === 100) return `\n\nYou'll get a full refund of ${formatPaise(p.amount)}.`;
  const why = a.late_change ? `You moved this visit less than ${hours} hours before it was due` : `It's less than ${hours} hours away`;
  if (pct > 0) return `\n\n${why}, so you'll get ${pct}% back (${formatPaise((p.amount * pct) / 100)}).`;
  return `\n\n${why}, so the ${formatPaise(p.amount)} you paid won't be refunded.`;
};

// Shown before moving a paid visit at the last minute, because it changes what cancelling later gives back.
const lateMoveNote = (a, policy) => {
  const hours = policy?.full_refund_hours ?? 4;
  const pct = policy?.late_refund_percent ?? 0;
  if (a.payment?.method !== "online" || a.payment.status !== "paid" || pct === 100) return "";
  if (!a.late_change && (new Date(`${a.date}T${a.time}`) - Date.now()) / 3600000 >= hours) return "";
  return `This visit was less than ${hours} hours away. You can still move it, but if you cancel afterwards ${pct > 0 ? `you'll get ${pct}% back` : "it won't be refunded"}.`;
};

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

// Upcoming = booked and in the future. Past = booked but the time has gone.
function statusOf(a) {
  if (a.status === "cancelled") return "cancelled";
  if (a.status === "completed") return "completed";
  if (a.status === "no_show") return "missed";
  if (a.date && new Date(`${a.date}T${a.time}`) < new Date()) return "past";
  return "upcoming";
}

// The video room opens 10 minutes before the visit and stays open 30 minutes after it starts.
function canJoinVideo(a) {
  if (a.mode !== "video" || a.status !== "booked" || !a.video_url) return false;
  const start = new Date(`${a.date}T${a.time}`).getTime();
  const now = Date.now();
  return now >= start - 10 * 60 * 1000 && now <= start + 30 * 60 * 1000;
}

const STATUS_LABEL = { upcoming: "Booked", past: "Past", cancelled: "Cancelled", completed: "Completed", missed: "Missed" };
const STATUS_TEXT = {
  upcoming: "appointments__status--upcoming",
  past: "text-muted",
  cancelled: "text-brand",
  completed: "text-muted",
  missed: "text-muted",
};

// The tabs, which statuses each one shows, and what it says when it's empty.
const TABS = [
  { key: "upcoming", label: "Upcoming", statuses: ["upcoming"], empty: "Nothing booked" },
  { key: "past", label: "Past", statuses: ["past", "completed"], empty: "No past visits yet" },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"], empty: "No cancelled visits" },
  { key: "missed", label: "Missed", statuses: ["missed"], empty: "No missed visits" },
  { key: "all", label: "All", statuses: Object.keys(STATUS_LABEL), empty: "No appointments yet" },
];

const Appointments = () => {
  const [params, setParams] = useSearchParams(); // ?tab= keeps the tab after a refresh or going back
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [appointments, setAppointments] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [rescheduling, setRescheduling] = useState(null); // appointment being moved
  const [newSlot, setNewSlot] = useState(null); // { date, time }
  const [slotsVersion, setSlotsVersion] = useState(0);
  const [reviewing, setReviewing] = useState(null); // appointment being rated
  const [reviewForm, setReviewForm] = useState({ rating: 0, comment: "" });
  const [, setTick] = useState(0);
  const [waitlist, setWaitlist] = useState([]);
  const [policy, setPolicy] = useState(null);

  useEffect(() => {
    fetch(`${API_URL}/payments/config`)
      .then((r) => r.json())
      .then(setPolicy)
      .catch(() => {});
  }, []);

  const handlePay = async (a) => {
    setBusyId(a.id);
    try {
      const paid = await payForAppointment(a.id);
      if (paid) {
        replace(paid);
        paymentToast(toast, paid);
      }
    } catch (e) {
      toast.error(e.message || "Couldn't start the payment. Please try again.");
    } finally {
      setBusyId(null);
    }
  };

  // Re-check once a minute, so "Join video call" appears without reloading the page.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const logOutStale = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("photo");
    navigate("/signin");
  };

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      navigate("/signin");
      return;
    }
    fetch(`${API_URL}/appointments`, { headers: authHeaders() })
      .then(async (res) => {
        if (res.status === 401) return logOutStale();
        if (!res.ok) throw new Error();
        const data = await res.json();
        setAppointments(Array.isArray(data) ? data : []);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
    fetch(`${API_URL}/waitlist`, { headers: authHeaders() })
      .then((res) => (res.ok ? res.json() : []))
      .then(setWaitlist)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const replace = (updated) =>
    setAppointments((list) => list.map((a) => (a.id === updated.id ? updated : a)));

  // Sends a change to the backend and updates the list. Returns true on success.
  const send = async (url, options, successMsg) => {
    try {
      const res = await fetch(url, { headers: authHeaders(), ...options });
      if (res.status === 401) {
        logOutStale();
        return false;
      }
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Something went wrong. Please try again.");
        return false;
      }
      replace(data);
      toast.success(successMsg);
      return true;
    } catch {
      toast.error("Server not responding. Please try again.");
      return false;
    }
  };

  const handleCancel = async (a) => {
    if (!window.confirm(`Cancel your appointment with ${a.doctor?.name || "this doctor"} on ${a.date_time}?${refundNote(a, policy)}`)) return;
    setBusyId(a.id);
    await send(`${API_URL}/appointments/${a.id}/cancel`, { method: "POST" }, "Appointment cancelled");
    setBusyId(null);
  };

  const handleReschedule = async () => {
    if (!newSlot) return;
    setBusyId(rescheduling.id);
    const ok = await send(
      `${API_URL}/appointments/${rescheduling.id}`,
      { method: "PUT", body: JSON.stringify(newSlot) },
      "Appointment rescheduled"
    );
    setBusyId(null);
    if (ok) {
      setRescheduling(null);
      setNewSlot(null);
    } else {
      // The slot may have just been taken: reload availability.
      setNewSlot(null);
      setSlotsVersion((v) => v + 1);
    }
  };

  // Downloads a calendar invite (.ics), which opens in Google Calendar, Outlook or Apple Calendar.
  const addToCalendar = async (a) => {
    const res = await fetch(`${API_URL}/appointments/${a.id}/calendar.ics`, { headers: authHeaders() }).catch(() => null);
    if (!res?.ok) return toast.error("Could not create the calendar invite.");
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `appointment-${a.date}.ics`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const leaveWaitlist = async (w) => {
    const res = await fetch(`${API_URL}/waitlist/${w.id}`, { method: "DELETE", headers: authHeaders() }).catch(() => null);
    if (!res?.ok) return toast.error("Could not leave the waitlist.");
    setWaitlist((list) => list.filter((x) => x.id !== w.id));
    toast.success("Removed from the waitlist");
  };

  const openReview = (a) => {
    setReviewing(a);
    setReviewForm({ rating: a.review?.rating || 0, comment: a.review?.comment || "" });
  };

  const handleReview = async (e) => {
    e.preventDefault();
    if (!reviewForm.rating) return toast.error("Choose a star rating.");
    setBusyId(reviewing.id);
    const ok = await send(
      `${API_URL}/appointments/${reviewing.id}/review`,
      { method: "POST", body: JSON.stringify(reviewForm) },
      "Thanks for your review!"
    );
    setBusyId(null);
    if (ok) setReviewing(null);
  };

  const downloadPrescription = async (a) => {
    try {
      const res = await fetch(`${API_URL}/prescriptions/${a.id}`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
      if (!res.ok) throw new Error();
      await downloadPrescriptionPdf(await res.json(), a.id);
    } catch {
      toast.error("Could not download the prescription.");
    }
  };

  // A receipt carries the patient's full name; the username is only a fallback.
  const downloadReceipt = async (a) => {
    try {
      const me = await fetch(`${API_URL}/auth/me`, { headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      await downloadReceiptPdf(a, me?.name || localStorage.getItem("username") || "Patient");
    } catch {
      toast.error("Could not create the receipt.");
    }
  };

  if (loading) return <Loading page label="Fetching your appointments…" />;
  if (failed) return <LoadError page title="We couldn't load your appointments" message="Your bookings are safe. Check your connection and try again." />;

  const tab = TABS.find((t) => t.key === params.get("tab")) || TABS[0];
  const inTab = (t) => appointments.filter((a) => t.statuses.includes(statusOf(a)));
  // Upcoming visits come first, soonest at the top; then the rest, newest first.
  const shown = inTab(tab).sort((x, y) => {
    const [xUp, yUp] = [statusOf(x) === "upcoming", statusOf(y) === "upcoming"];
    if (xUp !== yUp) return xUp ? -1 : 1;
    const order = `${x.date}${x.time}`.localeCompare(`${y.date}${y.time}`);
    return xUp ? order : -order;
  });

  const btn = "appointments__button";
  const primary = "appointments__button-primary";

  const row = (appointment) => {
    const status = statusOf(appointment);
    const busy = busyId === appointment.id;
    const d = new Date(`${appointment.date}T${appointment.time}`);
    return (
      <li key={appointment.id} className="appointments__appointment">
        <div className={`appointments__date ${status === "upcoming" ? "" : "appointments__date--dimmed"}`}>
          <div className="appointments__date-month">{d.toLocaleDateString("en-IN", { month: "short" })}</div>
          <div className="appointments__date-day">{d.getDate()}</div>
          <div className="tiny-muted">{d.toLocaleDateString("en-IN", { weekday: "short" })}</div>
        </div>

        <div className="appointments__appointment-body">
          <div className="appointments__appointment-header">
            <h3 className="card-title">{appointment.doctor?.name || "Doctor unavailable"}</h3>
            <span className={`appointments__status ${STATUS_TEXT[status]}`}>{STATUS_LABEL[status]}</span>
          </div>
          <p className="appointments__appointment-time">
            {d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
            {" · "}
            {appointment.doctor?.speciality?.title ?? appointment.doctor?.speciality}
            {" · "}
            {appointment.mode === "video" ? "Video call" : appointment.doctor?.address?.line1 || "At the clinic"}
          </p>
          {appointment.for_member && (
            <p className="appointments__appointment-patient">
              For {appointment.for_member.name} ({appointment.for_member.relation})
            </p>
          )}
          <PaymentInfo a={appointment} />
          {status === "upcoming" && appointment.payment?.status === "pending" && appointment.hold_expires_at && (
            <p className="appointments__hold-notice">
              Slot held until {new Date(appointment.hold_expires_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}. Pay before then to keep it.
            </p>
          )}
          {appointment.cancel_reason && status === "cancelled" && <p className="appointments__appointment-note">{appointment.cancel_reason}</p>}
          {appointment.notes && (
            <div className="appointments__doctor-notes">
              <div className="item-title">Doctor's notes</div>
              <p className="appointments__doctor-notes-text">{appointment.notes}</p>
            </div>
          )}

          <div className="appointments__appointment-actions">
            {status === "upcoming" && appointment.payment?.status === "pending" && (
              <button disabled={busy} onClick={() => handlePay(appointment)} className={primary}>
                <CreditCard size={15} /> Pay {formatPaise(appointment.payment.amount)}
              </button>
            )}
            {canJoinVideo(appointment) && (
              <a href={appointment.video_url} target="_blank" rel="noopener noreferrer" className={primary}>
                <Video size={15} /> Join video call
              </a>
            )}
            {appointment.prescription && (
              <Link to={`/prescription/${appointment.id}`} className={primary}>
                <FileText size={15} /> Prescription
              </Link>
            )}
            {appointment.prescription && (
              <button onClick={() => downloadPrescription(appointment)} className={btn}>
                <Download size={15} /> Prescription PDF
              </button>
            )}
            {["paid", "refunded", "partially_refunded"].includes(appointment.payment?.status) && (
              <button
                onClick={() => downloadReceipt(appointment)}
                className={btn}
              >
                <Download size={15} /> Receipt PDF
              </button>
            )}
            {status === "upcoming" && (
              <>
                <button disabled={busy} onClick={() => { setRescheduling(appointment); setNewSlot(null); }} className={btn}>
                  <CalendarClock size={15} /> Reschedule
                </button>
                <button onClick={() => addToCalendar(appointment)} className={btn}>
                  <CalendarPlus size={15} /> Add to calendar
                </button>
                {appointment.doctor?.phone && appointment.mode !== "video" && (
                  <a href={`tel:${appointment.doctor.phone.replace(/\s/g, "")}`} className={btn}>
                    <Phone size={15} /> Call clinic
                  </a>
                )}
                <button disabled={busy} onClick={() => handleCancel(appointment)} className="appointments__cancel-button">
                  {busy ? "Cancelling…" : "Cancel"}
                </button>
              </>
            )}
            {(status === "past" || status === "completed") && (
              <button onClick={() => openReview(appointment)} className={btn}>
                {appointment.review ? (
                  <>
                    <Stars value={appointment.review.rating} size={13} /> Edit review
                  </>
                ) : (
                  <>
                    <Star size={15} /> Rate this visit
                  </>
                )}
              </button>
            )}
          </div>
          {status === "upcoming" && appointment.mode === "video" && !canJoinVideo(appointment) && (
            <p className="appointments__video-hint">The call link appears here 10 minutes before the start.</p>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="page-narrow">
      <ToastContainer />
      <div className="appointments__header">
        <h1 className="page-title">My appointments</h1>
        <Link to="/doctors" className="appointments__book-link">
          Book a visit
        </Link>
      </div>

      {waitlist.length > 0 && (
        <section className="appointments__section">
          <h2 className="subsection-title">Waiting for a slot</h2>
          <p className="appointments__appointment-note">We'll email you as soon as a time opens on these days.</p>
          <ul className="appointments__waitlist">
            {waitlist.map((w) => (
              <li key={w.id} className="appointments__waitlist-item">
                <span className="text-strong">
                  <Link to={`/appointment/${w.doctor_id}`} className="appointments__waitlist-doctor-link">
                    {w.doctor?.name || "Doctor"}
                  </Link>
                  <span className="text-muted">
                    {" · "}
                    {new Date(`${w.date}T00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
                  </span>
                </span>
                <button onClick={() => leaveWaitlist(w)} className="appointments__waitlist-leave-button">
                  Leave waitlist
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="appointments__section">
        <div className="appointments__tabs" role="group" aria-label="Filter appointments">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={t.key === tab.key}
              onClick={() => setParams(t.key === TABS[0].key ? {} : { tab: t.key }, { replace: true })}
              className={`appointments__tab ${t.key === tab.key ? "appointments__tab--active" : ""}`}
            >
              {t.label} <span className="appointments__tab-count">{inTab(t).length}</span>
            </button>
          ))}
        </div>
        {shown.length ? (
          <ul>{shown.map(row)}</ul>
        ) : (
          <Empty icon={CalendarHeart} title={tab.empty}>
            {["upcoming", "all"].includes(tab.key) && (
              <Link to="/doctors" className="link-plain">
                Find a doctor
              </Link>
            )}
          </Empty>
        )}
      </section>

      {reviewing && (
        <div className="modal-overlay">
          <form onSubmit={handleReview} className="appointments__review-form">
            <h3 className="appointments__dialog-heading">Rate your visit</h3>
            <p className="appointments__dialog-doctor">
              {reviewing.doctor?.name} · {reviewing.date_time}
            </p>
            <Stars value={reviewForm.rating} onChange={(rating) => setReviewForm({ ...reviewForm, rating })} size={30} />
            <textarea
              rows={4}
              maxLength={1000}
              value={reviewForm.comment}
              onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
              placeholder="How was your visit? (optional)"
              className="appointments__review-comment"
            />
            <p className="appointments__review-hint">Shown publicly with your first name only.</p>
            <div className="appointments__review-actions">
              <button type="button" onClick={() => setReviewing(null)} className="appointments__dialog-button">
                Close
              </button>
              <button
                type="submit"
                disabled={busyId === reviewing.id}
                className="button-save"
              >
                {busyId === reviewing.id ? "Saving..." : "Submit review"}
              </button>
            </div>
          </form>
        </div>
      )}

      {rescheduling && (
        <div className="modal-overlay">
          <div className="appointments__reschedule-dialog">
            <h3 className="appointments__dialog-heading">Reschedule appointment</h3>
            <p className="appointments__dialog-doctor">
              {rescheduling.doctor?.name} · currently {rescheduling.date_time}
            </p>
            {lateMoveNote(rescheduling, policy) && <p className="appointments__reschedule-notice">{lateMoveNote(rescheduling, policy)}</p>}
            <SlotPicker
              doctorId={rescheduling.doctor_id}
              value={newSlot}
              onChange={setNewSlot}
              exclude={{ date: rescheduling.date, time: rescheduling.time }}
              refreshKey={slotsVersion}
            />
            <div className="modal-actions">
              <button onClick={() => setRescheduling(null)} className="appointments__dialog-button">
                Close
              </button>
              <button
                onClick={handleReschedule}
                disabled={!newSlot || busyId === rescheduling.id}
                className="button-save"
              >
                {busyId === rescheduling.id ? "Saving..." : "Confirm new time"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Appointments;
