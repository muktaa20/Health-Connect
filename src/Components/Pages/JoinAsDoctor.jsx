import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Clock, CheckCircle2, XCircle, Stethoscope } from "lucide-react";
import { API_URL } from "../../config";
import { Loading, LoadError } from "../Common/States";
import { nameError, phoneError, feeError, firstError } from "../../validation";
import "./JoinAsDoctor.css";

const BLANK = { name: "", speciality: "", degree: "", experience: "", registration_no: "", fees: 500, phone: "", clinic_address: "", about: "" };

const authHeaders = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` });

// Doctors apply here; an admin approves or rejects the application in the Admin page.
const JoinAsDoctor = () => {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [failed, setFailed] = useState(false);
  const [applications, setApplications] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState(BLANK);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const loggedIn = Boolean(localStorage.getItem("token"));

  useEffect(() => {
    fetch(`${API_URL}/doctors/department`)
      .then((r) => r.json())
      .then((d) => setDepartments(d.departments || []))
      .catch(() => {});
    if (!loggedIn) return;
    fetch(`${API_URL}/auth/me`, { headers: authHeaders() })
      .then((r) => (r.status === 401 ? navigate("/signin") : r.ok ? r.json() : Promise.reject()))
      .then((u) => {
        if (!u) return;
        setMe(u);
        setForm((f) => ({ ...f, name: u.name || "", phone: u.phone || "" }));
      })
      .catch(() => setFailed(true));
    fetch(`${API_URL}/doctor-applications/mine`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setApplications)
      .catch(() => setFailed(true));
  }, [loggedIn, navigate]);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const problem = firstError(
      nameError(form.name, "Full name"),
      !form.speciality ? "Choose a department." : "",
      !String(form.degree).trim() ? "Degree is required." : "",
      !/^[A-Za-z0-9/.\- ]{3,50}$/.test(String(form.registration_no).trim())
        ? "Registration number can only contain letters, numbers, spaces, / . and -." : "",
      feeError(form.fees),
      phoneError(form.phone, { required: true })
    );
    if (problem) return setError(problem);
    setSending(true);
    const res = await fetch(`${API_URL}/doctor-applications`, { method: "POST", headers: authHeaders(), body: JSON.stringify(form) }).catch(() => null);
    setSending(false);
    if (!res) return setError("Server not responding.");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.detail || "Could not send your application.");
    setApplications((a) => [data, ...(a || [])]);
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const input = "field-input";
  const latest = applications?.[0];

  const intro = (
    <div className="join-as-doctor__header">
      <Stethoscope className="join-as-doctor__header-icon" size={36} />
      <h2 className="page-title-bold">Join Health Connect as a Doctor</h2>
      <p className="join-as-doctor__intro">
        Reach new patients, manage bookings online, offer video visits and write digital prescriptions.
      </p>
    </div>
  );

  if (!loggedIn)
    return (
      <div className="join-as-doctor__page">
        {intro}
        <div className="join-as-doctor__guest-box">
          <p className="join-as-doctor__guest-text">First create an account (or log in). Then come back here to apply.</p>
          <div className="join-as-doctor__guest-actions">
            <Link to="/signup" className="join-as-doctor__sign-up-link">Sign up</Link>
            <Link to="/signin" className="join-as-doctor__log-in-link">Log in</Link>
          </div>
        </div>
      </div>
    );

  if (failed) return <LoadError page />;
  if (!me || applications === null) return <Loading page />;

  if (me.doctor_id)
    return (
      <div className="join-as-doctor__status-page">
        <CheckCircle2 className="join-as-doctor__approved-icon" size={40} />
        <h2 className="panel-title">You're a Health Connect doctor</h2>
        <Link to="/doctor-portal" className="join-as-doctor__portal-link">Open Doctor Portal</Link>
      </div>
    );

  if (latest?.status === "pending")
    return (
      <div className="join-as-doctor__status-page">
        <Clock className="join-as-doctor__pending-icon" size={40} />
        <h2 className="panel-title">Application under review</h2>
        <p className="join-as-doctor__status-text">
          Thanks, {latest.name}. Our team checks your registration details and usually replies within 2 working days. You'll get an email and a notification.
        </p>
        <p className="join-as-doctor__status-date">Sent {new Date(latest.created_at).toLocaleDateString("en-IN")}</p>
      </div>
    );

  return (
    <div className="page-container-narrow">
      {intro}
      {latest?.status === "rejected" && (
        <div className="join-as-doctor__rejected">
          <XCircle size={18} className="join-as-doctor__rejected-icon" />
          <span>
            Your last application wasn't approved{latest.admin_note ? `: ${latest.admin_note}` : "."} You can update your details and apply again.
          </span>
        </div>
      )}
      <form onSubmit={submit} className="join-as-doctor__form">
        {error && <p className="join-as-doctor__error">{error}</p>}
        <div className="join-as-doctor__form-grid">
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Full name *</span>
            <input className={input} value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={100} />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Department *</span>
            <select className={input} value={form.speciality} onChange={(e) => set("speciality", e.target.value)} required>
              <option value="">Choose...</option>
              {departments.map((d) => <option key={d.title} value={d.title}>{d.title}</option>)}
            </select>
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Qualifications *</span>
            <input className={input} placeholder="e.g. MBBS, MD" value={form.degree} onChange={(e) => set("degree", e.target.value)} required maxLength={100} />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Medical registration number *</span>
            <input className={input} placeholder="State Medical Council / NMC number" value={form.registration_no} onChange={(e) => set("registration_no", e.target.value)} required maxLength={50} />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Experience</span>
            <input className={input} placeholder="e.g. 8 Years" value={form.experience} onChange={(e) => set("experience", e.target.value)} maxLength={50} />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Consultation fee (₹) *</span>
            <input type="number" min={0} max={100000} step={1} className={input} value={form.fees} onChange={(e) => set("fees", e.target.value)} required />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Phone *</span>
            <input type="tel" className={input} value={form.phone} onChange={(e) => set("phone", e.target.value)} required maxLength={30} />
          </label>
          <label className="join-as-doctor__field">
            <span className="join-as-doctor__label">Clinic address</span>
            <input className={input} value={form.clinic_address} onChange={(e) => set("clinic_address", e.target.value)} maxLength={300} />
          </label>
          <label className="join-as-doctor__field-wide">
            <span className="join-as-doctor__label">About you</span>
            <textarea rows={4} className={input} placeholder="Your experience and what you treat. Patients will see this." value={form.about} onChange={(e) => set("about", e.target.value)} maxLength={2000} />
          </label>
        </div>
        <p className="join-as-doctor__form-hint">
          We verify your registration number before approving. Your login email ({me.email}) becomes your Doctor Portal login.
        </p>
        <div className="join-as-doctor__form-actions">
          <button type="submit" disabled={sending} className="join-as-doctor__submit-button">
            {sending ? "Sending..." : "Send application"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default JoinAsDoctor;
