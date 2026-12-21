import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { FileText, FolderOpen, Image as ImageIcon, Upload, Trash2, ExternalLink } from "lucide-react";
import { API_URL } from "../../config";
import { Loading, Empty, LoadError } from "../Common/States";
import "./Records.css";

const MAX_MB = 10;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem("token")}` });
const sizeLabel = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

const Records = () => {
  const navigate = useNavigate();
  const fileInput = useRef(null);
  const [records, setRecords] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [apptId, setApptId] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  const logOutStale = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("photo");
    navigate("/signin");
  };

  useEffect(() => {
    if (!localStorage.getItem("token")) return navigate("/signin");
    setFailed(false);
    fetch(`${API_URL}/records`, { headers: authHeader() })
      .then(async (res) => {
        if (res.status === 401) return logOutStale();
        if (!res.ok) throw new Error();
        setRecords(await res.json());
      })
      .catch(() => setFailed(true));
    fetch(`${API_URL}/appointments`, { headers: authHeader() })
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => setAppointments(list))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // New files can be shared with visits still to come (or not yet closed by the doctor). A file
  // that's already shared always lists its own visit, so it can be seen and unshared.
  const shareable = appointments.filter((a) => a.status === "booked");
  const optionsFor = (rec) => appointments.filter((a) => a.status === "booked" || a.id === rec.appointment_id);

  const apptLabel = (id) => {
    const a = appointments.find((x) => x.id === id);
    return a ? `${a.doctor?.name} · ${a.date_time}` : "";
  };

  const pickFile = (f) => {
    setError("");
    if (!f) return setFile(null);
    if (f.size > MAX_MB * 1024 * 1024) return setError(`Files can be up to ${MAX_MB} MB.`);
    if (!/\.(pdf|jpe?g|png)$/i.test(f.name)) return setError("Only PDF, JPG or PNG files can be uploaded.");
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) return setError("Choose a file to upload.");
    setUploading(true);
    setError("");
    const body = new FormData();
    body.append("file", file);
    body.append("title", title);
    if (apptId) body.append("appointment_id", apptId);
    try {
      const res = await fetch(`${API_URL}/records`, { method: "POST", headers: authHeader(), body });
      if (res.status === 401) return logOutStale();
      const data = await res.json();
      if (!res.ok) return setError(data.detail || "Upload failed.");
      setRecords((r) => [data, ...(r || [])]);
      setFile(null);
      setTitle("");
      setApptId("");
      if (fileInput.current) fileInput.current.value = "";
      toast.success("Uploaded");
    } catch {
      setError("Server not responding. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  // Files need the login token, so fetch them and open a temporary local copy.
  const openRecord = async (rec) => {
    const tab = window.open("", "_blank");
    try {
      const res = await fetch(`${API_URL}/records/${rec.id}/file`, { headers: authHeader() });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      tab?.close();
      toast.error("Could not open this file.");
    }
  };

  const attach = async (rec, value) => {
    const res = await fetch(`${API_URL}/records/${rec.id}`, {
      method: "PATCH",
      headers: { ...authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify({ appointment_id: value ? Number(value) : null }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) return toast.error(data?.detail || "Could not update.");
    setRecords((list) => list.map((r) => (r.id === rec.id ? data : r)));
    toast.success(value ? "Shared with the doctor for that visit" : "No longer shared");
  };

  const remove = async (rec) => {
    if (!window.confirm(`Delete "${rec.title}"? This can't be undone.`)) return;
    const res = await fetch(`${API_URL}/records/${rec.id}`, { method: "DELETE", headers: authHeader() }).catch(() => null);
    if (!res?.ok) return toast.error("Could not delete.");
    setRecords((list) => list.filter((r) => r.id !== rec.id));
  };

  const input = "field-input-white";

  return (
    <div className="page-narrow">
      <ToastContainer />
      <h1 className="records__title">My records</h1>
      <p className="records__intro">
        Keep reports and prescriptions in one place. Attach one to an appointment to share it with that doctor.
      </p>

      <form onSubmit={handleUpload} className="records__upload-form">
        <label
          className="records__drop-area"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            pickFile(e.dataTransfer.files[0]);
          }}
        >
          <Upload className="records__upload-icon" />
          <span className="records__file-name">{file ? `${file.name} (${sizeLabel(file.size)})` : "Tap to choose a file, or drop it here"}</span>
          <span className="records__file-hint">PDF, JPG or PNG · up to {MAX_MB} MB</span>
          <input ref={fileInput} type="file" accept={ACCEPT} className="records__file-input" onChange={(e) => pickFile(e.target.files[0])} />
        </label>
        <div className="records__upload-grid">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Title, e.g. Blood test Dec 2026" className={input} />
          <select value={apptId} onChange={(e) => setApptId(e.target.value)} className={input} aria-label="Share with appointment">
            <option value="">Don't share with a doctor</option>
            {shareable.map((a) => (
              <option key={a.id} value={a.id}>
                Share with {a.doctor?.name} · {a.date_time}
              </option>
            ))}
          </select>
        </div>
        {error && <p className="records__error">{error}</p>}
        <div className="records__upload-actions">
          <button type="submit" disabled={uploading || !file} className="records__upload-button">
            {uploading ? "Uploading..." : "Upload"}
          </button>
        </div>
      </form>

      {failed ? (
        <LoadError title="We couldn't load your records" onRetry={() => setAttempt((n) => n + 1)} />
      ) : records === null ? (
        <Loading label="Fetching your records…" />
      ) : records.length === 0 ? (
        <Empty icon={FolderOpen} title="No records yet">Upload a report or prescription above to keep it here.</Empty>
      ) : (
        <ul className="records__list">
          {records.map((rec) => (
            <li key={rec.id} className="records__record">
              <div className="records__record-main">
                {rec.mime === "application/pdf" ? <FileText className="records__file-icon" /> : <ImageIcon className="records__image-icon" />}
                <div className="records__record-details">
                  <div className="item-name-truncated">{rec.title}</div>
                  <div className="tiny-muted">
                    {sizeLabel(rec.size)} · {new Date(rec.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                    {rec.appointment_id && apptLabel(rec.appointment_id) && <> · Shared: {apptLabel(rec.appointment_id)}</>}
                  </div>
                </div>
              </div>
              <div className="records__record-actions">
                <select
                  value={rec.appointment_id || ""}
                  onChange={(e) => attach(rec, e.target.value)}
                  className="records__share-select"
                  aria-label="Share with appointment"
                >
                  <option value="">Not shared</option>
                  {optionsFor(rec).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.doctor?.name} · {a.date_time}
                    </option>
                  ))}
                </select>
                <button onClick={() => openRecord(rec)} className="records__open-button">
                  <ExternalLink size={14} /> Open
                </button>
                <button onClick={() => remove(rec)} className="button-delete-icon" aria-label="Delete">
                  <Trash2 size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default Records;
