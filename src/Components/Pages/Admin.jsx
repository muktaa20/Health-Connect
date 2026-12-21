import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { Plus, Pencil, Trash2, XCircle, CalendarOff, Upload, Check, X } from "lucide-react";
import Avatar from "../Common/Avatar";
import { nameError, phoneError, feeError, firstError } from "../../validation";
import { API_URL } from "../../config";
import { Loading, Empty, LoadError } from "../Common/States";
import Leaves from "../Common/Leaves";
import PaymentActions from "../Common/PaymentActions";
import AdminDashboard from "../Common/AdminDashboard";
import Stars from "../Common/Stars";
import "./Admin.css";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const BLANK_DOCTOR = {
  name: "",
  speciality: "",
  degree: "",
  experience: "",
  fees: 500,
  phone: "",
  image: "",
  about: "",
  address: { line1: "" },
  availability: { days: [1, 2, 3, 4, 5], start: "10:00", end: "17:00", slot_minutes: 30 },
  offers_video: true,
};

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

const Admin = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState("dashboard");
  const [stats, setStats] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [applications, setApplications] = useState([]);
  const [audit, setAudit] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [allowed, setAllowed] = useState(null); // null while checking
  const [ready, setReady] = useState(false); // every list has loaded once
  const [failed, setFailed] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [messages, setMessages] = useState([]);
  const [editing, setEditing] = useState(null); // doctor being added/edited
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [apptFilter, setApptFilter] = useState("upcoming");
  const [leaveFor, setLeaveFor] = useState(null); // doctor whose leave is being managed

  // Calls an admin route; returns the JSON body, or null after showing the error.
  const api = useCallback(
    async (path, options = {}) => {
      const res = await fetch(`${API_URL}${path}`, { headers: authHeaders(), ...options });
      if (res.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("username");
        localStorage.removeItem("photo");
        navigate("/signin");
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403) setAllowed(false);
        else toast.error(data.detail || "Something went wrong.");
        return null;
      }
      return data;
    },
    [navigate]
  );

  const loadAll = useCallback(async () => {
    setFailed(false);
    const [d, a, m, s, r, ap, au] = await Promise.all([
      api("/admin/doctors"),
      api("/admin/appointments"),
      api("/admin/messages"),
      api("/admin/stats"),
      api("/admin/reviews"),
      api("/admin/applications"),
      api("/admin/audit"),
    ]);
    if (s) setStats(s);
    if (r) setReviews(r);
    if (ap) setApplications(ap);
    if (au) setAudit(au);
    if (d) setDoctors(d);
    if (a) setAppointments(a);
    if (m) setMessages(m);
    if (d && a && m && s && r && ap && au) setReady(true);
    else setFailed(true);
  }, [api]);

  useEffect(() => {
    if (!localStorage.getItem("token")) return navigate("/signin");
    api("/auth/me").then((me) => {
      if (!me) return setFailed(true);
      setAllowed(me.is_admin);
      if (me.is_admin) return loadAll();
    }).catch(() => setFailed(true));
    fetch(`${API_URL}/doctors/department`)
      .then((r) => r.json())
      .then((d) => setDepartments(d.departments || []))
      .catch(() => {});
  }, [api, loadAll, navigate]);

  const saveDoctor = async (e) => {
    e.preventDefault();
    setFormError("");
    const av = editing.availability || {};
    const problem = firstError(
      nameError(editing.name),
      !editing.speciality ? "Department is required." : "",
      feeError(editing.fees),
      phoneError(editing.phone),
      editing.image && !/^(https?:\/\/|\/doctor-photos\/)/.test(editing.image) ? "Image must be a web address starting with http." : "",
      !(av.days || []).length ? "Choose at least one working day." : "",
      !av.start || !av.end || av.start >= av.end ? "Working hours need a start time before the end time." : ""
    );
    if (problem) return setFormError(problem);
    setSaving(true);
    const isNew = !editing.id;
    const res = await fetch(`${API_URL}/admin/doctors${isNew ? "" : `/${editing.id}`}`, {
      method: isNew ? "POST" : "PUT",
      headers: authHeaders(),
      body: JSON.stringify(editing),
    }).catch(() => null);
    setSaving(false);
    if (!res) return setFormError("Server not responding.");
    const data = await res.json();
    if (!res.ok) return setFormError(data.detail || "Could not save.");
    // Link or unlink the doctor's login if the email changed.
    const original = doctors.find((d) => d.id === data.id)?.account_email || "";
    const wanted = (editing.account_email || "").trim().toLowerCase();
    if (wanted !== original) {
      const link = await fetch(`${API_URL}/admin/doctors/${data.id}/account`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ email: wanted }),
      }).catch(() => null);
      const linkData = await link?.json().catch(() => ({}));
      if (!link?.ok) {
        loadAll();
        setEditing({ ...editing, id: data.id });
        return setFormError(`Doctor saved, but the login couldn't be linked: ${linkData?.detail || "server error"}`);
      }
    }
    toast.success(isNew ? "Doctor added" : "Doctor updated");
    setEditing(null);
    loadAll();
  };

  const removeDoctor = async (d) => {
    const upcoming = appointments.filter(
      (a) => a.doctor_id === d.id && a.status === "booked" && new Date(`${a.date}T${a.time}`) > new Date()
    ).length;
    const warn = upcoming ? `\n\nTheir ${upcoming} upcoming appointment(s) will be cancelled and patients emailed.` : "";
    if (!window.confirm(`Remove ${d.name}? Patients will no longer see them.${warn}`)) return;
    const data = await api(`/admin/doctors/${d.id}`, { method: "DELETE" });
    if (data) {
      toast.success(data.message);
      loadAll();
    }
  };

  const restoreDoctor = async (d) => {
    const data = await api(`/admin/doctors/${d.id}`, { method: "PUT", body: JSON.stringify({ ...d, active: true }) });
    if (data) {
      toast.success(`${d.name} restored`);
      loadAll();
    }
  };

  const cancelAppointment = async (a) => {
    if (!window.confirm(`Cancel ${a.patient?.name || "this patient"}'s appointment on ${a.date_time}? They'll be emailed${a.payment?.method === "online" && a.payment.status === "paid" ? " and fully refunded" : ""}.`)) return;
    if (await api(`/admin/appointments/${a.id}/cancel`, { method: "POST" })) {
      toast.success("Appointment cancelled");
      loadAll();
    }
  };

  const uploadPhoto = async (file) => {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return setFormError("Photos can be up to 3 MB.");
    const doctorId = editing.id;
    setUploading(true);
    setFormError("");
    const fd = new FormData();
    fd.append("photo", file);
    const res = await fetch(`${API_URL}/admin/doctors/${doctorId}/photo`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      body: fd,
    }).catch(() => null);
    setUploading(false);
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok) return setFormError(data?.detail || "Could not upload the photo.");
    // The form may have been closed, or opened for another doctor, while this uploaded.
    setEditing((e) => (e?.id === doctorId ? { ...e, image: data.image } : e));
    toast.success("Photo updated");
    loadAll();
  };

  const decideApplication = async (a, decision) => {
    let note = "";
    if (decision === "reject") {
      note = window.prompt(`Reason for rejecting ${a.name} (sent to them):`, "");
      if (note === null) return;
    } else if (!window.confirm(`Approve ${a.name} as a ${a.speciality} doctor? Their profile goes live straight away.`)) return;
    const data = await api(`/admin/applications/${a.id}/${decision}`, { method: "POST", body: JSON.stringify({ note }) });
    if (data) {
      toast.success(decision === "approve" ? "Approved. The doctor's profile is live." : "Application rejected");
      loadAll();
    }
  };

  const removeReview = async (r) => {
    if (!window.confirm(`Remove ${r.patient_name || "this patient"}'s review of ${r.doctor_name}?`)) return;
    if (await api(`/admin/reviews/${r.id}`, { method: "DELETE" })) {
      toast.success("Review removed");
      loadAll();
    }
  };

  if (allowed === null) return failed ? <LoadError page /> : <Loading page label="Opening clinic admin…" />;
  if (!allowed)
    return (
      <div className="admin__denied">
        <h2 className="subsection-title">Admins only</h2>
        <p className="admin__denied-text">Your account doesn't have access to this page.</p>
      </div>
    );

  const set = (field, value) => setEditing((d) => ({ ...d, [field]: value }));
  const setAv = (field, value) => setEditing((d) => ({ ...d, availability: { ...d.availability, [field]: value } }));
  const input = "admin__input";
  const view = ready ? tab : ""; // tabs stay empty until everything has loaded
  const now = new Date();
  const shownAppointments = appointments.filter((a) => {
    const future = new Date(`${a.date}T${a.time}`) > now;
    if (apptFilter === "upcoming") return a.status === "booked" && future;
    if (apptFilter === "cancelled") return a.status === "cancelled";
    return true;
  });

  return (
    <div className="admin__page">
      <ToastContainer />
      <div className="admin__header">
        <div>
          <h1 className="page-title">Clinic admin</h1>
          <p className="admin__date">
            {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
            {applications.some((a) => a.status === "pending") && (
              <>
                {" · "}
                <button onClick={() => setTab("applications")} className="admin__applications-link">
                  {applications.filter((a) => a.status === "pending").length === 1 ? "1 application" : `${applications.filter((a) => a.status === "pending").length} applications`} waiting
                </button>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="admin__layout">
      <nav aria-label="Admin sections" className="admin__tabs">
        {[
          ["dashboard", "Overview", null],
          ["appointments", "Appointments", appointments.length],
          ["doctors", "Doctors", doctors.filter((d) => d.active !== false).length],
          ["applications", "Applications", applications.filter((a) => a.status === "pending").length || null],
          ["messages", "Messages", messages.length],
          ["reviews", "Reviews", reviews.length],
          ["activity", "Activity log", null],
        ].map(([key, label, count]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            aria-current={tab === key ? "page" : undefined}
            className={`admin__tab ${
              tab === key
                ? "admin__tab--active"
                : "admin__tab--inactive"
            }`}
          >
            {label}
            {count != null && <span className={`admin__tab-count ${key === "applications" ? "admin__tab-count--waiting" : "text-faint"}`}>{count}</span>}
          </button>
        ))}
      </nav>
      <main className="admin__content">

      <h2 className="admin__heading">
        {{ dashboard: "Overview", appointments: "Appointments", doctors: "Doctors", applications: "Doctor applications", messages: "Messages", reviews: "Reviews", activity: "Activity log" }[tab]}
      </h2>
      {!ready && (failed ? <LoadError onRetry={() => loadAll().catch(() => setFailed(true))} /> : <Loading label="Loading the clinic's records…" />)}
      {view === "dashboard" && <AdminDashboard stats={stats} />}

      {view === "applications" && (
        <div className="admin__list">
          {applications.length === 0 && <Empty title="No doctor applications yet" />}
          {applications.map((a) => (
            <div key={a.id} className="card">
              <div className="admin__card-header">
                <div className="admin__content">
                  <div className="item-title">{a.name}</div>
                  <div className="small-soft">{a.speciality} · {a.degree}{a.experience && ` · ${a.experience}`} · ₹{a.fees}</div>
                </div>
                <span className={`admin__application-status ${
                  a.status === "pending" ? "admin__application-status--waiting" : "text-muted"
                }`}>{a.status === "pending" ? "Waiting for review" : a.status}</span>
              </div>
              <dl className="admin__application-details">
                <div><dt className="admin__application-term">Registration no.: </dt><dd className="admin__application-value-strong">{a.registration_no}</dd></div>
                <div><dt className="admin__application-term">Phone: </dt><dd className="admin__application-value">{a.phone}</dd></div>
                <div className="admin__application-value-long"><dt className="admin__application-term">Email: </dt><dd className="admin__application-value">{a.email}</dd></div>
                {a.clinic_address && <div><dt className="admin__application-term">Clinic: </dt><dd className="admin__application-value">{a.clinic_address}</dd></div>}
              </dl>
              {a.about && <p className="admin__application-about">{a.about}</p>}
              {a.admin_note && <p className="admin__application-note">Note: {a.admin_note}</p>}
              <p className="admin__application-date">Applied {new Date(a.created_at).toLocaleString()}</p>
              {a.status === "pending" && (
                <div className="admin__application-actions">
                  <p className="admin__application-tip">Check the registration number with the State Medical Council / NMC before approving.</p>
                  <button onClick={() => decideApplication(a, "reject")} className="admin__reject-button">
                    <X size={14} /> Reject
                  </button>
                  <button onClick={() => decideApplication(a, "approve")} className="admin__approve-button">
                    <Check size={14} /> Approve
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {view === "activity" && (
        <div className="admin__log">
          {audit.length === 0 ? (
            <Empty title="No admin actions yet" />
          ) : (
            <ul className="admin__log-list">
              {audit.map((e) => (
                <li key={e.id} className="admin__log-entry">
                  <span className="admin__log-time">{new Date(e.created_at).toLocaleString()}</span>
                  <span className="admin__log-action">
                    <span className="item-name">{e.action}</span>
                    {e.target && <span className="text-body">: {e.target}</span>}
                    {e.details && <span className="admin__log-details">{e.details}</span>}
                    <span className="admin__log-admin">by {e.admin_email}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="admin__log-footer">Showing the latest 300 actions.</p>
        </div>
      )}

      {view === "reviews" && (
        <div className="admin__list">
          {reviews.length === 0 && <Empty title="No reviews yet" />}
          {reviews.map((r) => (
            <div key={r.id} className="admin__review">
              <div className="admin__review-body">
                <div className="admin__review-header">
                  <Avatar size="sm" name={r.patient_name} photo={r.patient_photo} />
                  <Stars value={r.rating} />
                  <span className="small-soft">
                    {r.patient_name || "Patient"} → <span className="item-name">{r.doctor_name}</span>
                  </span>
                </div>
                {r.comment && <p className="admin__review-comment">{r.comment}</p>}
                <p className="admin__review-date">{new Date(r.updated_at || r.created_at).toLocaleString()}</p>
              </div>
              <button
                onClick={() => removeReview(r)}
                className="admin__review-remove-button"
              >
                <Trash2 size={14} /> Remove
              </button>
            </div>
          ))}
        </div>
      )}

      {view === "doctors" && (
        <>
          <div className="admin__add-doctor-row">
            <button
              onClick={() => {
                setFormError("");
                setEditing({ ...BLANK_DOCTOR, speciality: departments[0]?.title || "" });
              }}
              className="admin__add-doctor-button"
            >
              <Plus size={18} /> Add doctor
            </button>
          </div>
          {/* Phones: one card per doctor */}
          <div className="admin__mobile-cards">
            {doctors.map((d) => (
              <div key={d.id} className={`card ${d.active === false ? "admin__doctor--removed" : ""}`}>
                <div className="admin__doctor-card-header">
                  <img src={d.image} alt="" className="admin__doctor-card-photo" />
                  <div className="admin__review-body">
                    <div className="item-name-truncated">{d.name}</div>
                    <div className="small-muted">{d.speciality} · ₹{d.fees}</div>
                  </div>
                </div>
                <div className="admin__doctor-card-details">
                  {d.active === false
                    ? "Removed"
                    : d.availability
                    ? `${d.availability.days.map((n) => WEEKDAYS[n]).join(", ")} · ${d.availability.start}–${d.availability.end}`
                    : "Hours not set"}
                </div>
                <div className="admin__doctor-card-actions">
                  {d.active === false ? (
                    <button onClick={() => restoreDoctor(d)} className="admin__doctor-card-restore">
                      Restore
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => {
                          setFormError("");
                          setEditing(JSON.parse(JSON.stringify({ ...BLANK_DOCTOR, ...d })));
                        }}
                        className="admin__card-edit-button"
                      >
                        <Pencil size={14} /> Edit
                      </button>
                      <button onClick={() => setLeaveFor(d)} className="admin__card-edit-button">
                        <CalendarOff size={14} /> Leave
                      </button>
                      <button onClick={() => removeDoctor(d)} className="admin__card-remove-button">
                        <Trash2 size={14} /> Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="admin__table-wrap">
            <table className="admin__table">
              <thead className="admin__table-head">
                <tr>
                  <th className="admin__table-cell">Doctor</th>
                  <th className="admin__table-cell">Department</th>
                  <th className="admin__table-cell">Fee</th>
                  <th className="admin__table-cell">Hours</th>
                  <th className="admin__table-cell"></th>
                </tr>
              </thead>
              <tbody>
                {doctors.map((d) => (
                  <tr key={d.id} className={`admin__table-row ${d.active === false ? "admin__doctor--removed" : ""}`}>
                    <td className="admin__table-doctor-cell">
                      <img src={d.image} alt="" className="admin__table-doctor-photo" />
                      <div>
                        <div className="item-name">{d.name}</div>
                        <div className="text-muted">{d.active === false ? "Removed" : d.phone}</div>
                      </div>
                    </td>
                    <td className="admin__table-cell">{d.speciality}</td>
                    <td className="admin__table-cell">₹{d.fees}</td>
                    <td className="admin__table-cell">
                      {d.availability
                        ? `${d.availability.days.map((n) => WEEKDAYS[n]).join(", ")} · ${d.availability.start}–${d.availability.end}`
                        : "Not set"}
                    </td>
                    <td className="admin__table-actions-cell">
                      {d.active === false ? (
                        <button onClick={() => restoreDoctor(d)} className="admin__table-restore-button">
                          Restore
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => {
                              setFormError("");
                              setEditing(JSON.parse(JSON.stringify({ ...BLANK_DOCTOR, ...d })));
                            }}
                            className="admin__table-edit-button"
                            title="Edit"
                          >
                            <Pencil size={16} />
                          </button>
                          <button onClick={() => setLeaveFor(d)} className="admin__table-edit-button" title="Leave & holidays">
                            <CalendarOff size={16} />
                          </button>
                          <button onClick={() => removeDoctor(d)} className="admin__table-remove-button" title="Remove">
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === "appointments" && (
        <>
          <div className="admin__filters">
            {["upcoming", "cancelled", "all"].map((f) => (
              <button
                key={f}
                onClick={() => setApptFilter(f)}
                className={`admin__filter ${apptFilter === f ? "admin__filter--active" : "admin__filter--inactive"}`}
              >
                {f}
              </button>
            ))}
          </div>
          {/* Phones: one card per appointment */}
          <div className="admin__mobile-cards">
            {shownAppointments.length === 0 && <p className="admin__appointments-empty">No appointments.</p>}
            {shownAppointments.map((a) => {
              const future = new Date(`${a.date}T${a.time}`) > now;
              return (
                <div key={a.id} className="card">
                  <div className="admin__appointment-header">
                    <div className="item-name">{a.date_time}</div>
                    <span className="admin__appointment-status">{a.status === "booked" && !future ? "past" : a.status}</span>
                  </div>
                  <div className="admin__appointment-detail">{a.doctor?.name}</div>
                  <div className="admin__appointment-patient">
                    <Avatar size="sm" name={a.patient?.name} photo={a.patient?.photo} />
                    <span>{a.patient?.name || "Deleted account"} {a.patient?.email && `· ${a.patient.email}`}</span>
                  </div>
                  <div className="admin__appointment-payment">
                    <PaymentActions appointment={a} basePath="/admin" canRefund onChange={loadAll} />
                  </div>
                  {a.status === "booked" && future && (
                    <div className="admin__appointment-actions">
                      <button onClick={() => cancelAppointment(a)} className="admin__card-remove-button">
                        <XCircle size={14} /> Cancel
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="admin__table-wrap">
            <table className="admin__table">
              <thead className="admin__table-head">
                <tr>
                  <th className="admin__table-cell">When</th>
                  <th className="admin__table-cell">Patient</th>
                  <th className="admin__table-cell">Doctor</th>
                  <th className="admin__table-cell">Status</th>
                  <th className="admin__table-cell">Payment</th>
                  <th className="admin__table-cell"></th>
                </tr>
              </thead>
              <tbody>
                {shownAppointments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="admin__table-empty-cell">
                      No appointments.
                    </td>
                  </tr>
                )}
                {shownAppointments.map((a) => {
                  const future = new Date(`${a.date}T${a.time}`) > now;
                  return (
                    <tr key={a.id} className="admin__table-row">
                      <td className="admin__table-date-cell">{a.date_time}</td>
                      <td className="admin__table-cell">
                        <div className="admin__table-patient">
                          <Avatar size="sm" name={a.patient?.name} photo={a.patient?.photo} />
                          <div className="admin__content">
                            <div className="text-strong">{a.patient?.name || "Deleted account"}</div>
                            <div className="text-muted">{a.patient?.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="admin__table-cell">{a.doctor?.name}</td>
                      <td className="admin__table-status-cell">{a.status === "booked" && !future ? "past" : a.status}</td>
                      <td className="admin__table-cell">
                        <PaymentActions appointment={a} basePath="/admin" canRefund onChange={loadAll} />
                      </td>
                      <td className="admin__table-cancel-cell">
                        {a.status === "booked" && future && (
                          <button onClick={() => cancelAppointment(a)} className="admin__table-cancel-button">
                            <XCircle size={16} /> Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === "messages" && (
        <div className="admin__messages">
          {messages.length === 0 && <Empty title="No messages yet" />}
          {messages.map((m) => (
            <div key={m.id} className="card">
              <div className="admin__message-header">
                <div className="admin__message-sender">
                  <span className="item-title">{m.subject || "(no subject)"}</span>
                  <span className="text-muted"> · {m.name}</span>
                </div>
                <span className="small-muted">{new Date(m.created_at).toLocaleString("en-IN")}</span>
              </div>
              <div className="admin__appointment-detail">
                <a href={`mailto:${m.email}`} className="admin__table-restore-button">
                  {m.email}
                </a>
                {m.phone && ` · ${m.phone}`}
              </div>
              <p className="admin__message-text">{m.message}</p>
            </div>
          ))}
        </div>
      )}

      </main>
      </div>

      {leaveFor && (
        <div className="modal-overlay">
          <div className="admin__leave-dialog">
            <div className="admin__leave-dialog-header">
              <h3 className="panel-subtitle">Leave · {leaveFor.name}</h3>
              <button onClick={() => { setLeaveFor(null); loadAll(); }} className="admin__leave-dialog-close">
                Close
              </button>
            </div>
            <Leaves basePath={`/admin/doctors/${leaveFor.id}/leaves`} />
          </div>
        </div>
      )}

      {editing && (
        <div className="modal-overlay">
          <form onSubmit={saveDoctor} className="admin__doctor-form">
            <h3 className="admin__doctor-form-heading">{editing.id ? "Edit doctor" : "Add doctor"}</h3>
            {formError && <p className="admin__doctor-form-error">{formError}</p>}
            <div className="admin__doctor-form-grid">
              <label>
                <span className="small-soft">Name *</span>
                <input className={input} required value={editing.name} onChange={(e) => set("name", e.target.value)} placeholder="Dr. Full Name" />
              </label>
              <label>
                <span className="small-soft">Department *</span>
                <select className={input} required value={editing.speciality} onChange={(e) => set("speciality", e.target.value)}>
                  {departments.map((d) => (
                    <option key={d.title}>{d.title}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="small-soft">Degree</span>
                <input className={input} value={editing.degree} onChange={(e) => set("degree", e.target.value)} placeholder="MBBS, MD" />
              </label>
              <label>
                <span className="small-soft">Experience</span>
                <input className={input} value={editing.experience} onChange={(e) => set("experience", e.target.value)} placeholder="10 Years" />
              </label>
              <label>
                <span className="small-soft">Fee *</span>
                <input className={input} type="number" min="0" max="100000" step="1" required value={editing.fees} onChange={(e) => set("fees", e.target.value)} />
              </label>
              <label>
                <span className="small-soft">Clinic phone</span>
                <input className={input} type="tel" inputMode="tel" maxLength={20} value={editing.phone} onChange={(e) => set("phone", e.target.value)} />
              </label>
              <label className="admin__doctor-form-wide">
                <span className="small-soft">Clinic address</span>
                <input
                  className={input}
                  value={editing.address?.line1 || ""}
                  onChange={(e) => set("address", { line1: e.target.value })}
                />
              </label>
              <div className="admin__doctor-form-wide">
                <span className="small-soft">Photo</span>
                <div className="admin__photo-row">
                  {editing.image && <img src={editing.image} alt="" className="admin__photo-preview" />}
                  {editing.id ? (
                    <label className={`admin__photo-upload ${uploading ? "admin__photo-upload--busy" : ""}`}>
                      <Upload size={16} /> {uploading ? "Uploading..." : "Upload photo"}
                      <input type="file" accept="image/jpeg,image/png" className="admin__photo-file-input" onChange={(e) => uploadPhoto(e.target.files[0])} />
                    </label>
                  ) : (
                    <span className="tiny-muted">Save the doctor first, then upload a photo.</span>
                  )}
                  <input className={`${input} admin__content`} value={editing.image} onChange={(e) => set("image", e.target.value)} placeholder="or paste a photo link (https://...)" aria-label="Photo link" />
                </div>
                <p className="admin__form-hint">JPG or PNG, up to 3 MB. Leave empty to show initials.</p>
              </div>
              <label className="admin__doctor-form-wide">
                <span className="small-soft">About</span>
                <textarea className={input} rows={3} value={editing.about} onChange={(e) => set("about", e.target.value)} />
              </label>
            </div>

            <h4 className="admin__hours-heading">Working hours</h4>
            <div className="admin__day-choices">
              {WEEKDAYS.map((label, n) => {
                const on = editing.availability.days.includes(n);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() =>
                      setAv("days", on ? editing.availability.days.filter((x) => x !== n) : [...editing.availability.days, n].sort())
                    }
                    className={`admin__day-choice ${on ? "admin__day-choice--on" : "admin__day-choice--off"}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="admin__hours-grid">
              <label>
                <span className="small-soft">Start</span>
                <input className={input} type="time" required value={editing.availability.start} onChange={(e) => setAv("start", e.target.value)} />
              </label>
              <label>
                <span className="small-soft">End</span>
                <input className={input} type="time" required value={editing.availability.end} onChange={(e) => setAv("end", e.target.value)} />
              </label>
              <label>
                <span className="small-soft">Slot length</span>
                <select className={input} value={editing.availability.slot_minutes} onChange={(e) => setAv("slot_minutes", Number(e.target.value))}>
                  {[15, 20, 30, 45, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="admin__hours-hint">Changing hours doesn't move appointments that are already booked.</p>
            <label className="admin__video-option">
              <input
                type="checkbox"
                checked={editing.offers_video !== false}
                onChange={(e) => set("offers_video", e.target.checked)}
                className="admin__video-checkbox"
              />
              <span className="admin__video-label">Offers video consultations</span>
            </label>

            <h4 className="admin__login-heading">Doctor Portal login</h4>
            <input
              className={input}
              type="email"
              value={editing.account_email || ""}
              onChange={(e) => set("account_email", e.target.value)}
              placeholder="Email the doctor signed up with (leave empty for none)"
            />
            <p className="admin__form-hint">The doctor signs up and verifies this email first, then gets a Doctor Portal link in their menu.</p>

            <div className="modal-actions">
              <button type="button" onClick={() => setEditing(null)} className="button-cancel">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="button-save">
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default Admin;
