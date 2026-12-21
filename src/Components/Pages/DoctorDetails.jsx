import { API_URL, authHeader } from "../../config";
import LoginPrompt from "../Common/LoginPrompt";
import { Loading, LoadError } from "../Common/States";
import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import SlotPicker from "../Common/SlotPicker";
import NotFound from "./NotFound";
import Stars from "../Common/Stars";
import { payWithRazorpay, paymentToast } from "../Common/razorpay";
import "./DoctorDetails.css";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const to12h = (t) => {
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

// A new key per doctor starts the page fresh, so a time or error from the last doctor never carries over.
const DoctorDetails = () => {
  const { id } = useParams();
  return <DoctorPage key={id} id={id} />;
};

const DoctorPage = ({ id }) => {
  const [doctor, setDoctor] = useState(null);
  const navigate = useNavigate();
  const [selectedSlot, setSelectedSlot] = useState(null); // { date, time }
  const [booking, setBooking] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [slotsVersion, setSlotsVersion] = useState(0); // bump to reload open slots
  const [reviews, setReviews] = useState(null);
  const [mode, setMode] = useState("in_person"); // or "video"
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [family, setFamily] = useState([]); // the logged-in user's saved family members
  const [memberId, setMemberId] = useState(""); // "" = booking for myself
  const [waitlisted, setWaitlisted] = useState([]); // dates this user is waiting on
  const [payConfig, setPayConfig] = useState(null);
  const [pay, setPay] = useState("clinic"); // "online" or "clinic"

  useEffect(() => {
    fetch(`${API_URL}/payments/config`)
      .then((r) => r.json())
      .then((c) => {
        setPayConfig(c);
        if (c.online) setPay("online");
      })
      .catch(() => {});
  }, []);

  // Family members and existing waitlist entries, if logged in.
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    fetch(`${API_URL}/auth/me`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((me) => me && setFamily(me.family || []))
      .catch(() => {});
    fetch(`${API_URL}/waitlist`, { headers })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setWaitlisted(list.filter((w) => w.doctor_id === Number(id)).map((w) => w.date)))
      .catch(() => {});
  }, [id]);

  const joinWaitlist = async (date) => {
    const token = localStorage.getItem("token");
    if (!token) {
      toast.error("Please log in to join the waitlist.");
      return navigate("/signin");
    }
    const res = await fetch(`${API_URL}/waitlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ doctor_id: Number(id), date }),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok && res?.status !== 409) return toast.error(data?.detail || "Could not join the waitlist.");
    setWaitlisted((w) => [...w, date]);
    toast.success("You're on the waitlist. We'll email you if a slot opens.");
  };

  useEffect(() => {
    const requestOptions = {
      method: "GET",
      headers: authHeader(),
      redirect: "follow",
    };

    fetch(
      `${API_URL}/doctors/${id}`,
      requestOptions
    )
      .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
      .then((data) => setDoctor(data))
      .catch((status) => setLoadError(status === 404 ? "This doctor could not be found" : "failed"));
    fetch(`${API_URL}/doctors/${id}/reviews`, { headers: authHeader() })
      .then((res) => (res.ok ? res.json() : null))
      .then(setReviews)
      .catch(() => {});
  }, [id]);

  const handleBooking = async () => {
    const token = localStorage.getItem("token");

    if (!token) {
      toast.error("Please login to make an appointment", {
        position: "top-right",
        autoClose: 3000,
      });
      navigate("/signin");
      return;
    }

    setBooking(true);
    try {
      const res = await fetch(`${API_URL}/appointments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ doctor_id: Number(id), ...selectedSlot, mode, member_id: memberId || undefined, pay: payConfig?.online ? pay : "clinic" }),
      });
      const result = await res.json();
      if (res.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("username");
        localStorage.removeItem("photo");
        toast.error("Please log in again.");
        setTimeout(() => navigate("/signin"), 1500);
        return;
      }
      if (!res.ok) {
        toast.error(result.detail || "Failed to book appointment. Please try again.");
        if (res.status === 409 || res.status === 400) {
          // Someone may have taken the slot meanwhile: show fresh availability.
          setSelectedSlot(null);
          setSlotsVersion((v) => v + 1);
        }
        return;
      }
      setSelectedSlot(null);
      if (result.checkout) {
        // The slot is held for a few minutes while the patient pays.
        try {
          const paid = await payWithRazorpay(result.checkout, result.id);
          if (paid) paymentToast(toast, paid);
          else toast.info("Payment not finished. You can pay from My Appointments before the hold runs out.", { autoClose: 4000 });
        } catch (e) {
          toast.error(e.message || "We couldn't confirm the payment. Check My Appointments.");
        }
        setTimeout(() => navigate("/appointments"), 2000);
        return;
      }
      toast.success("Appointment successfully booked!", { position: "top-right", autoClose: 2000 });
      setTimeout(() => navigate("/appointments"), 2000);
    } catch (error) {
      console.error("Error booking appointment:", error);
      toast.error("Server not responding. Please try again.");
    } finally {
      setBooking(false);
    }
  };

  if (loadError === "failed") return <LoadError page title="We couldn't load this doctor" />;
  if (loadError) return <NotFound title={loadError}>They may have left the clinic, or the link may be mistyped.</NotFound>;
  if (doctor?.active === false) return <NotFound title="This doctor is no longer taking appointments">You can book with another doctor instead.</NotFound>;
  if (doctor?.locked) return <VisitorView doctor={doctor} />;
  if (!doctor) return <Loading page label="Opening the doctor's page…" />;

  return (
    <div className="page-narrow">
      <div>
        <div className="doctor-details__header">
          <img src={doctor.image} alt="" className="doctor-details__photo" />
          <div className="doctor-details__header-text">
            <h1 className="doctor-details__title">{doctor.name}</h1>
            <p className="doctor-details__subtitle">
              {doctor.speciality?.title ?? doctor.speciality} · {doctor.degree}
              {doctor.experience && <> · {doctor.experience} experience</>}
            </p>
            {doctor.rating != null && (
              <a href="#reviews" className="doctor-details__rating-link">
                <Stars value={doctor.rating} size={14} />
                {doctor.rating} · {doctor.review_count} review{doctor.review_count === 1 ? "" : "s"}
              </a>
            )}
          </div>
        </div>

        <dl className="doctor-details__facts">
          <div className="doctor-details__fact">
            <dt className="text-muted">Fee</dt>
            <dd className="doctor-details__fee">₹{doctor.fees}</dd>
          </div>
          <div className="doctor-details__fact">
            <dt className="text-muted">Where</dt>
            <dd className="doctor-details__fact-value">{doctor.address?.line1 || "At the clinic"}</dd>
          </div>
          {doctor.availability && (
            <div className="doctor-details__hours">
              <dt className="text-muted">Hours</dt>
              <dd className="doctor-details__fact-value">
                {doctor.availability.days.map((d) => WEEKDAYS[d]).join(", ")} · {to12h(doctor.availability.start)}–{to12h(doctor.availability.end)}
              </dd>
            </div>
          )}
        </dl>

        {doctor.about && <p className="doctor-details__about">{doctor.about}</p>}

        {doctor.offers_video !== false && (
          <div className="doctor-details__section">
            <h2 className="doctor-details__section-heading">How would you like to be seen?</h2>
            <div className="doctor-details__visit-types" role="radiogroup" aria-label="Visit type">
              {[
                ["in_person", "In clinic", doctor.address?.line1 || "Visit the clinic"],
                ["video", "Video call", "From your phone or computer"],
              ].map(([value, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  onClick={() => setMode(value)}
                  className={`doctor-details__choice ${
                    mode === value ? "doctor-details__visit-type--selected" : "doctor-details__visit-type--unselected"
                  }`}
                >
                  <div className="item-name">{label}</div>
                  <div className="doctor-details__choice-hint">{hint}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="doctor-details__section">
          <h3 className="doctor-details__time-heading">
            Choose a time
          </h3>
          {doctor.availability && (
            <p className="doctor-details__time-hint">
              Available {doctor.availability.days.map((d) => WEEKDAYS[d]).join(", ")} ·{" "}
              {to12h(doctor.availability.start)} – {to12h(doctor.availability.end)}
            </p>
          )}
          <div className="doctor-details__slots">
            <SlotPicker
              doctorId={id}
              value={selectedSlot}
              onChange={setSelectedSlot}
              refreshKey={slotsVersion}
              renderFullDay={(date) =>
                waitlisted.includes(date) ? (
                  <p className="doctor-details__waitlist-joined">✓ You're on the waitlist for this day. We'll email you if a slot opens.</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => joinWaitlist(date)}
                    className="doctor-details__waitlist-button"
                  >
                    Join the waitlist for this day
                  </button>
                )
              }
            />
          </div>
        </div>

        {family.length > 0 && (
          <div className="doctor-details__patient">
            <label htmlFor="booking-for" className="doctor-details__patient-label">
              Who is this appointment for?
            </label>
            <select
              id="booking-for"
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="field-input"
            >
              <option value="">Myself</option>
              {family.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.relation})
                </option>
              ))}
            </select>
          </div>
        )}

        {payConfig?.online && Number(doctor.fees) > 0 && (
          <div className="doctor-details__payment">
            <h2 className="doctor-details__section-heading">Payment</h2>
            <div className="doctor-details__payment-choices" role="radiogroup" aria-label="Payment">
              {[
                ["online", "Pay online now", "UPI, card or net banking"],
                ["clinic", "Pay at the clinic", mode === "video" ? "Before the video call" : "Cash, card or UPI"],
              ].map(([value, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={pay === value}
                  onClick={() => setPay(value)}
                  className={`doctor-details__choice ${pay === value ? "doctor-details__payment-choice--selected" : "doctor-details__payment-choice--unselected"}`}
                >
                  <div className="item-name">{label}</div>
                  <div className="doctor-details__choice-hint">{hint}</div>
                </button>
              ))}
            </div>
            {pay === "online" && (
              <p className="doctor-details__cancel-policy">
                Cancel {payConfig.full_refund_hours}+ hours before for a full refund
                {payConfig.late_refund_percent > 0 ? `, or ${payConfig.late_refund_percent}% after that` : ", no refund after that"}. If the clinic cancels, you get everything back.
                {payConfig.test_mode && " (Test mode: no real money is charged.)"}
              </p>
            )}
          </div>
        )}

        {/* Booking summary: sticks to the bottom of the screen on phones so it's always in reach. */}
        <div className="doctor-details__booking-bar">
          <p className="doctor-details__booking-summary" aria-live="polite">
            {selectedSlot ? (
              <>
                <strong className="doctor-details__booking-time">
                  {new Date(`${selectedSlot.date}T${selectedSlot.time}`).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </strong>
                {" · "}
                {mode === "video" ? "Video call" : "In clinic"} · ₹{doctor.fees}
              </>
            ) : (
              "Pick a date and time to continue."
            )}
          </p>
          <button
            className="doctor-details__book-button"
            onClick={handleBooking}
            disabled={!selectedSlot || booking}
          >
            {booking ? "Booking..." : payConfig?.online && pay === "online" && Number(doctor.fees) > 0 ? `Book and pay ₹${doctor.fees}` : "Book an appointment"}
          </button>
        </div>

        <section id="reviews" className="doctor-details__reviews">
          <h2 className="doctor-details__reviews-heading">Patient reviews</h2>
          {!reviews || reviews.reviews.length === 0 ? (
            <p className="doctor-details__reviews-empty">No reviews yet. Patients can review a visit after it takes place.</p>
          ) : (
            <>
              <div className="doctor-details__reviews-rating">
                <Stars value={reviews.rating} size={16} />
                <span>
                  {reviews.rating} out of 5 · {reviews.review_count} review{reviews.review_count === 1 ? "" : "s"}
                </span>
              </div>
              <ul className="doctor-details__reviews-list">
                {(showAllReviews ? reviews.reviews : reviews.reviews.slice(0, 3)).map((r) => (
                  <li key={r.id} className="doctor-details__review">
                    <div className="doctor-details__review-header">
                      <Stars value={r.rating} size={14} />
                      <span className="item-name">{r.author}</span>
                      <span className="tiny-faint">
                        {new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                    </div>
                    {r.comment && <p className="doctor-details__review-comment">{r.comment}</p>}
                  </li>
                ))}
              </ul>
              {reviews.reviews.length > 3 && (
                <button onClick={() => setShowAllReviews(!showAllReviews)} className="doctor-details__reviews-toggle">
                  {showAllReviews ? "Show fewer" : `Show all ${reviews.reviews.length} reviews`}
                </button>
              )}
            </>
          )}
        </section>
      </div>
      <ToastContainer />
    </div>
  );
};

// What visitors see: who the doctor is, and how to see the rest.
const VisitorView = ({ doctor }) => (
  <main className="doctor-details__page">
    <div className="doctor-details__header">
      <img src={doctor.image} alt="" className="doctor-details__visitor-photo" />
      <div className="doctor-details__header-text">
        <h1 className="doctor-details__visitor-title">{doctor.name}</h1>
        <p className="doctor-details__subtitle">
          {doctor.speciality} · {doctor.degree}
          {doctor.experience && <> · {doctor.experience} experience</>}
        </p>
        <p className="doctor-details__subtitle">{doctor.offers_video ? "Clinic and video visits" : "Clinic visits only"}</p>
        {doctor.rating != null && (
          <p className="doctor-details__visitor-rating">
            <Stars value={doctor.rating} size={14} /> {doctor.rating} · {doctor.review_count} review{doctor.review_count === 1 ? "" : "s"}
          </p>
        )}
      </div>
    </div>
    <LoginPrompt title={`Book with ${doctor.name}`} className="doctor-details__login-prompt">Log in or sign up free to see the fee, free times, clinic address and patient reviews.</LoginPrompt>
  </main>
);

export default DoctorDetails;

