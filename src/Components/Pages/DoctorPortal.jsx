import React, { useCallback, useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { CalendarHeart, Video, MapPin, FileText, Check, UserX, Phone, Mail, Pill } from "lucide-react";
import Avatar from "../Common/Avatar";
import { API_URL } from "../../config";
import { Loading, Empty, LoadError } from "../Common/States";
import Stars from "../Common/Stars";
import Leaves from "../Common/Leaves";
import PrescriptionEditor from "../Common/PrescriptionEditor";
import PaymentActions from "../Common/PaymentActions";
import "./DoctorPortal.css";

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

const age = (dob) => {
  if (!dob) return "";
  const d = new Date(dob);
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) years--;
  return `${years} yrs`;
};

const STATUS_LABEL = { booked: "Booked", completed: "Completed", no_show: "No-show" };
const STATUS_STYLE = {
  booked: "doctor-portal__status--booked",
  completed: "doctor-portal__status--completed",
  no_show: "doctor-portal__status--no-show",
};

const DoctorPortal = () => {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [allowed, setAllowed] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to try loading the list again
  const [range, setRange] = useState("today");
  const [list, setList] = useState(null);
  const [notes, setNotes] = useState({}); // appointment id -> draft notes
  const [busy, setBusy] = useState(null);
  const [writingRx, setWritingRx] = useState(null); // appointment whose prescription is open

  const api = useCallback(
    async (path, options = {}) => {
      const res = await fetch(`${API_URL}${path}`, { headers: authHeaders(), ...options }).catch(() => null);
      if (!res) {
        toast.error("Server not responding.");
        return null;
      }
      if (res.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("username");
        localStorage.removeItem("photo");
        navigate("/signin");
        return null;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) {
        setAllowed(false);
        return null;
      }
      if (!res.ok) {
        toast.error(data.detail || "Something went wrong.");
        return null;
      }
      return data;
    },
    [navigate]
  );

  useEffect(() => {
    if (!localStorage.getItem("token")) return navigate("/signin");
    api("/doctor/me").then((d) => {
      if (d) {
        setMe(d);
        setAllowed(true);
      } else setFailed(true);
    });
  }, [api, navigate]);

  useEffect(() => {
    if (!allowed) return;
    let current = true; // ignore a slow answer for a tab that was left
    setList(null);
    setFailed(false);
    api(`/doctor/appointments?range=${range}`).then((data) => {
      if (!current) return;
      if (!data) return setFailed(true);
      setList(data);
      setNotes(Object.fromEntries(data.map((a) => [a.id, a.notes || ""])));
    });
    return () => {
      current = false;
    };
  }, [allowed, range, api, attempt]);

  const update = async (a, body, msg) => {
    setBusy(a.id);
    const data = await api(`/doctor/appointments/${a.id}`, { method: "PATCH", body: JSON.stringify(body) });
    setBusy(null);
    if (data) {
      setList((l) => l.map((x) => (x.id === a.id ? data : x)));
      toast.success(msg);
    }
  };

  const openRecord = async (rec) => {
    const tab = window.open("", "_blank");
    try {
      const res = await fetch(`${API_URL}/records/${rec.id}/file`, { headers: authHeaders() });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      tab?.close();
      toast.error("Could not open this file.");
    }
  };

  if (allowed === null) return failed ? <LoadError page /> : <Loading page label="Opening your portal…" />;
  if (!allowed)
    return (
      <div className="doctor-portal__denied">
        <h2 className="panel-title">Doctors only</h2>
        <p className="doctor-portal__denied-text">This account isn't linked to a doctor. Ask an admin to link it.</p>
      </div>
    );

  const now = Date.now();

  return (
    <div className="doctor-portal__page">
      <ToastContainer />
      <div className="doctor-portal__header">
        <img src={me.image} alt="" className="doctor-portal__photo" />
        <div className="doctor-portal__header-text">
          <h2 className="doctor-portal__title">{me.name}</h2>
          <p className="text-muted">
            {me.speciality}
            {me.rating != null && (
              <span className="doctor-portal__rating">
                <Stars value={me.rating} size={14} /> {me.rating} ({me.review_count})
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="doctor-portal__tabs">
        {[
          ["today", "Today"],
          ["upcoming", "Upcoming"],
          ["past", "Past"],
          ["leave", "Leave & holidays"],
        ].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setRange(key)}
            className={`doctor-portal__tab ${
              range === key ? "doctor-portal__tab--active" : "doctor-portal__tab--inactive"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {range === "leave" ? (
        <Leaves basePath="/doctor/leaves" />
      ) : failed ? (
        <LoadError title="We couldn't load your appointments" onRetry={() => setAttempt((n) => n + 1)} />
      ) : list === null ? (
        <Loading label="Fetching your appointments…" />
      ) : list.length === 0 ? (
        <Empty icon={CalendarHeart} title={range === "today" ? "No appointments today" : range === "upcoming" ? "No upcoming appointments" : "No past appointments"} />
      ) : (
        <div className="doctor-portal__appointments">
          {list.map((a) => {
            const start = new Date(`${a.date}T${a.time}`).getTime();
            const started = start <= now;
            const videoOpen = a.mode === "video" && now >= start - 10 * 60 * 1000 && now <= start + 60 * 60 * 1000;
            const draft = notes[a.id] ?? "";
            return (
              <div key={a.id} className="doctor-portal__appointment">
                <div className="doctor-portal__appointment-header">
                  <div>
                    <div className="item-title">{a.date_time}</div>
                    <div className="doctor-portal__visit-type">
                      {a.mode === "video" ? (
                        <>
                          <Video size={14} className="doctor-portal__video-icon" /> Video visit
                        </>
                      ) : (
                        <>
                          <MapPin size={14} /> In clinic
                        </>
                      )}
                    </div>
                  </div>
                  <span className={`doctor-portal__status ${STATUS_STYLE[a.status]}`}>
                    {STATUS_LABEL[a.status] || a.status}
                  </span>
                </div>

                <div className="doctor-portal__patient">
                  <Avatar name={a.for_member?.name || a.patient?.name} photo={a.for_member ? "" : a.patient?.photo} />
                  <div className="doctor-portal__patient-details">
                  {a.for_member && (
                    <div className="doctor-portal__patient-name">
                      {a.for_member.name}
                      <span className="doctor-portal__patient-meta">
                        {[a.for_member.relation, a.for_member.gender && a.for_member.gender[0].toUpperCase() + a.for_member.gender.slice(1), age(a.for_member.dob)]
                          .filter(Boolean)
                          .map((x) => ` · ${x}`)
                          .join("")}
                      </span>
                    </div>
                  )}
                  <div className={a.for_member ? "text-muted" : "doctor-portal__patient-name"}>
                    {a.for_member && "Booked by "}
                    {a.patient?.name || "Deleted account"}
                    {a.patient && !a.for_member && (
                      <span className="doctor-portal__patient-meta">
                        {[a.patient.gender && a.patient.gender[0].toUpperCase() + a.patient.gender.slice(1), age(a.patient.dob)]
                          .filter(Boolean)
                          .map((x) => ` · ${x}`)
                          .join("")}
                      </span>
                    )}
                  </div>
                  </div>
                  {a.patient && (
                    <div className="doctor-portal__patient-contact">
                      {a.patient.phone && (
                        <a href={`tel:${a.patient.phone.replace(/\s/g, "")}`} className="doctor-portal__phone-link">
                          <Phone size={13} /> {a.patient.phone}
                        </a>
                      )}
                      <a href={`mailto:${a.patient.email}`} className="doctor-portal__email-link">
                        <Mail size={13} /> {a.patient.email}
                      </a>
                    </div>
                  )}
                  {a.payment && a.payment.method !== "free" && (
                    <div className="doctor-portal__payment">
                      <PaymentActions
                        appointment={a}
                        basePath="/doctor"
                        onChange={(updated) => setList((l) => l.map((x) => (x.id === updated.id ? updated : x)))}
                      />
                    </div>
                  )}
                </div>

                {a.records.length > 0 && (
                  <div className="doctor-portal__records">
                    <div className="doctor-portal__records-heading">Shared records</div>
                    <div className="doctor-portal__records-list">
                      {a.records.map((rec) => (
                        <button
                          key={rec.id}
                          onClick={() => openRecord(rec)}
                          className="doctor-portal__record-button"
                        >
                          <FileText size={14} className="doctor-portal__record-icon" />
                          <span className="doctor-portal__record-title">{rec.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <textarea
                  rows={2}
                  maxLength={2000}
                  value={draft}
                  onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
                  placeholder="Visit notes (the patient can see these)"
                  className="doctor-portal__notes"
                />

                <div className="doctor-portal__actions">
                  {videoOpen && a.video_url && (
                    <a href={a.video_url} target="_blank" rel="noopener noreferrer" className="doctor-portal__join-video-call-link">
                      <Video size={14} /> Join video call
                    </a>
                  )}
                  {a.prescription && (
                    <Link to={`/prescription/${a.id}`} className="doctor-portal__view-prescription-link">
                      <FileText size={14} /> View prescription
                    </Link>
                  )}
                  {started && a.status !== "no_show" && (
                    <button
                      onClick={() => setWritingRx(a)}
                      className="doctor-portal__edit-prescription-button"
                    >
                      <Pill size={14} /> {a.prescription ? "Edit prescription" : "Write prescription"}
                    </button>
                  )}
                  {draft !== (a.notes || "") && (
                    <button
                      disabled={busy === a.id}
                      onClick={() => update(a, { notes: draft }, "Notes saved")}
                      className="doctor-portal__save-notes-button"
                    >
                      Save notes
                    </button>
                  )}
                  {started && a.status === "booked" && (
                    <>
                      <button
                        disabled={busy === a.id}
                        onClick={() => update(a, { status: "completed", notes: draft }, "Marked completed")}
                        className="doctor-portal__completed-button"
                      >
                        <Check size={14} /> Completed
                      </button>
                      <button
                        disabled={busy === a.id}
                        onClick={() => update(a, { status: "no_show" }, "Marked no-show")}
                        className="doctor-portal__no-show-button"
                      >
                        <UserX size={14} /> No-show
                      </button>
                    </>
                  )}
                  {a.status !== "booked" && (
                    <button
                      disabled={busy === a.id}
                      onClick={() => update(a, { status: "booked" }, "Status reset")}
                      className="doctor-portal__undo-button"
                    >
                      Undo
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {writingRx && (
        <PrescriptionEditor
          appointment={writingRx}
          onClose={() => setWritingRx(null)}
          onSaved={(updated) => {
            setList((l) => l.map((x) => (x.id === updated.id ? updated : x)));
            setWritingRx(null);
            toast.success("Prescription saved. The patient has been notified.");
          }}
        />
      )}
    </div>
  );
};

export default DoctorPortal;
