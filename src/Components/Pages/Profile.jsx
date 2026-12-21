import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast, ToastContainer } from "react-toastify";
import { Camera, User, Mail, Phone, Calendar, MapPin, Pencil, KeyRound, ShieldCheck, Download, Trash2 } from "lucide-react";
import { API_URL } from "../../config";
import { Loading, LoadError } from "../Common/States";
import FamilyMembers from "../Common/FamilyMembers";
import { downloadMyDataPdf } from "../Common/pdf";
import { nameError, phoneError, pastDateError, passwordError, firstError, today, PASSWORD_HINT } from "../../validation";
import "./Profile.css";

const EMPTY = { name: "", phone: "", gender: "", dob: "", address: "" };

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});

const Profile = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" });
  const [pwError, setPwError] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePw, setDeletePw] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef(null);

  // Lets the navbar avatar follow the new photo straight away.
  const sharePhoto = (url) => {
    if (url) localStorage.setItem("photo", url);
    else localStorage.removeItem("photo");
    window.dispatchEvent(new Event("profile-photo"));
  };

  const uploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png)$/.test(file.type)) return toast.error("Choose a JPG or PNG photo.");
    if (file.size > 3 * 1024 * 1024) return toast.error("Photos can be up to 3 MB.");
    setPhotoBusy(true);
    const body = new FormData();
    body.append("photo", file);
    const res = await fetch(`${API_URL}/auth/me/photo`, {
      method: "POST",
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      body,
    }).catch(() => null);
    setPhotoBusy(false);
    if (res?.status === 401) return handleUnauthorized();
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok) return toast.error(data?.detail || "Could not upload the photo.");
    setUser(data);
    sharePhoto(data.photo);
    toast.success("Photo updated");
  };

  const removePhoto = async () => {
    if (!window.confirm("Remove your profile photo?")) return;
    setPhotoBusy(true);
    const res = await fetch(`${API_URL}/auth/me/photo`, { method: "DELETE", headers: authHeaders() }).catch(() => null);
    setPhotoBusy(false);
    if (res?.status === 401) return handleUnauthorized();
    if (!res?.ok) return toast.error("Could not remove the photo.");
    setUser(await res.json());
    sharePhoto("");
  };

  // format: "pdf" to read, or "json" for other software. Both hold the same data.
  const exportData = async (format) => {
    const res = await fetch(`${API_URL}/auth/me/export`, { headers: authHeaders() }).catch(() => null);
    if (res?.status === 401) return handleUnauthorized();
    if (!res?.ok) return toast.error("Could not download your data.");
    if (format === "pdf") {
      try {
        await downloadMyDataPdf(await res.json());
      } catch {
        toast.error("Could not create the PDF. Please try again.");
      }
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `health-connect-data-${user.username}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deleteAccount = async (e) => {
    e.preventDefault();
    setDeleteError("");
    if (!window.confirm("Delete your account permanently? Your appointments, reviews and medical records will be erased. This can't be undone.")) return;
    const res = await fetch(`${API_URL}/auth/me`, {
      method: "DELETE",
      headers: authHeaders(),
      body: JSON.stringify({ password: deletePw }),
    }).catch(() => null);
    if (!res) return setDeleteError("Server not responding.");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setDeleteError(data.detail || "Could not delete the account.");
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("photo");
    window.dispatchEvent(new Event("storage"));
    if (data.refund_delayed) window.alert(data.message);
    navigate("/");
  };

  // Expired token or deleted account: clear it and send the user to sign in.
  const handleUnauthorized = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("photo");
    toast.error("Please log in again.");
    navigate("/signin");
  };

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      navigate("/signin");
      return;
    }
    fetch(`${API_URL}/auth/me`, { headers: authHeaders() })
      .then(async (res) => {
        if (res.status === 401) return handleUnauthorized();
        if (!res.ok) throw new Error();
        const data = await res.json();
        setUser(data);
        setForm({ ...EMPTY, ...data });
        sharePhoto(data.photo);
      })
      .catch(() => setError("We couldn't load your profile"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSave = async (e) => {
    e.preventDefault();
    setError("");
    const problem = firstError(nameError(form.name, "Full name"), phoneError(form.phone), pastDateError(form.dob));
    if (problem) return setError(problem);
    setSaving(true);
    try {
      const { name, phone, gender, dob, address } = form;
      const res = await fetch(`${API_URL}/auth/me`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ name, phone, gender, dob, address }),
      });
      if (res.status === 401) return handleUnauthorized();
      const data = await res.json();
      if (!res.ok) return setError(data.detail || "Could not save your profile.");
      setUser(data);
      setForm({ ...EMPTY, ...data });
      setEditing(false);
      toast.success("Profile updated");
    } catch {
      setError("Server not responding. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setForm({ ...EMPTY, ...user });
    setError("");
    setEditing(false);
  };

  const handlePassword = async (e) => {
    e.preventDefault();
    setPwError("");
    if (!pw.current_password) return setPwError("Enter your current password.");
    if (passwordError(pw.new_password)) return setPwError(passwordError(pw.new_password));
    if (pw.new_password !== pw.confirm) return setPwError("New passwords do not match.");
    if (pw.new_password === pw.current_password) return setPwError("Choose a new password that's different from the current one.");
    setPwSaving(true);
    try {
      const res = await fetch(`${API_URL}/auth/me/password`, {
        method: "PUT",
        headers: authHeaders(),
        body: JSON.stringify({ current_password: pw.current_password, new_password: pw.new_password }),
      });
      if (res.status === 401) return handleUnauthorized();
      const data = await res.json();
      if (!res.ok) return setPwError(data.detail || "Could not change your password.");
      if (data.access_token) localStorage.setItem("token", data.access_token);
      setPw({ current_password: "", new_password: "", confirm: "" });
      toast.success("Password changed");
    } catch {
      setPwError("Server not responding. Please try again.");
    } finally {
      setPwSaving(false);
    }
  };

  if (!user) {
    return error ? <LoadError page title={error} /> : <Loading page label="Opening your profile…" />;
  }

  const input =
    "profile__input";
  const genderLabel = { male: "Male", female: "Female", other: "Other" }[user.gender];
  const dobLabel = user.dob
    ? new Date(user.dob).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })
    : "";

  return (
    <div className="page-narrow">
      <ToastContainer />
      <h1 className="profile__title">My profile</h1>

      <div className="profile__box">
        <div className="profile__header">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={photoBusy}
            className="profile__photo-button"
            aria-label={user.photo ? "Change profile photo" : "Add profile photo"}
          >
            {user.photo ? (
              <img src={user.photo} alt="" className="profile__photo" />
            ) : (
              <span className="profile__photo-initial">
                {user.name.charAt(0).toUpperCase()}
              </span>
            )}
            <span className={`profile__photo-overlay ${photoBusy ? "profile__photo-overlay--busy" : "profile__photo-overlay--idle"}`}>
              {photoBusy ? <span className="profile__photo-saving">Saving…</span> : <Camera size={20} />}
            </span>
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png" className="profile__file-input" onChange={uploadPhoto} />
          <div className="profile__header-text">
            <h2 className="profile__name">{user.name}</h2>
            <p className="text-muted">@{user.username}</p>
            <div className="profile__photo-actions">
              <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="profile__change-photo-button">
                {user.photo ? "Change photo" : "Add photo"}
              </button>
              {user.photo && (
                <button type="button" disabled={photoBusy} onClick={removePhoto} className="profile__remove-photo-button">
                  Remove
                </button>
              )}
            </div>
          </div>
          {!editing && (
            <button
              onClick={() => setEditing(true)}
              className="profile__edit-button"
            >
              <Pencil size={16} /> Edit details
            </button>
          )}
        </div>

        {error && <p className="profile__error">{error}</p>}

        {editing ? (
          <form onSubmit={handleSave} className="profile__form">
            <label className="profile__wide">
              <span className="small-soft">Full name</span>
              <input name="name" value={form.name} onChange={onChange} className={input} required />
            </label>
            <label>
              <span className="small-soft">Phone</span>
              <input name="phone" type="tel" inputMode="tel" maxLength={20} value={form.phone} onChange={onChange} className={input} placeholder="+91 98765 43210" />
            </label>
            <label>
              <span className="small-soft">Gender</span>
              <select name="gender" value={form.gender} onChange={onChange} className={input}>
                <option value="">Prefer not to say</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label>
              <span className="small-soft">Date of birth</span>
              <input
                name="dob"
                type="date"
                value={form.dob}
                min="1900-01-01"
                max={today()}
                onChange={onChange}
                className={input}
              />
            </label>
            <label className="profile__wide">
              <span className="small-soft">Address</span>
              <textarea name="address" rows={2} value={form.address} onChange={onChange} className={input} />
            </label>
            <p className="profile__form-hint">Username and email can't be changed.</p>
            <div className="profile__form-actions">
              <button type="button" onClick={handleCancel} className="button-cancel">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="button-accent"
              >
                {saving ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        ) : (
          <dl className="profile__details">
            <Field icon={Mail} label="Email" value={user.email} />
            <Field icon={Phone} label="Phone" value={user.phone} />
            <Field icon={User} label="Gender" value={genderLabel} />
            <Field icon={Calendar} label="Date of birth" value={dobLabel} />
            <div className="profile__wide">
              <Field icon={MapPin} label="Address" value={user.address} />
            </div>
          </dl>
        )}
      </div>

      <FamilyMembers family={user.family || []} onChange={(family) => setUser((u) => ({ ...u, family }))} />

      <form onSubmit={handlePassword} className="panel">
        <h3 className="profile__password-heading">
          <KeyRound className="text-accent" size={20} /> Change password
        </h3>
        {pwError && <p className="profile__error">{pwError}</p>}
        <div className="profile__password-grid">
          <input
            type="password"
            placeholder="Current password"
            autoComplete="current-password"
            value={pw.current_password}
            onChange={(e) => setPw({ ...pw, current_password: e.target.value })}
            className={input}
            required
          />
          <input
            type="password"
            placeholder="New password (8+ characters)"
            autoComplete="new-password"
            value={pw.new_password}
            onChange={(e) => setPw({ ...pw, new_password: e.target.value })}
            className={input}
            minLength={8}
            maxLength={72}
            title={PASSWORD_HINT}
            required
          />
          <input
            type="password"
            placeholder="Confirm new password"
            autoComplete="new-password"
            value={pw.confirm}
            onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
            className={input}
            required
          />
        </div>
        <div className="profile__password-actions">
          <button
            type="submit"
            disabled={pwSaving}
            className="button-accent"
          >
            {pwSaving ? "Updating..." : "Update password"}
          </button>
        </div>
      </form>

      <div className="panel">
        <h3 className="profile__data-heading">
          <ShieldCheck className="text-accent" size={20} /> Your data
        </h3>
        <p className="profile__data-text">Download a copy of your profile, appointments, prescriptions and messages, or delete your account. Files you uploaded can be downloaded from <Link to="/records" className="link-plain">Medical records</Link>.</p>
        <div className="profile__data-actions">
          <button
            onClick={() => exportData("pdf")}
            className="profile__download-data-button"
          >
            <Download size={16} /> Download my data (PDF)
          </button>
          <button onClick={() => exportData("json")} className="profile__download-data-button" title="The same data, in a format other software can read">
            <Download size={16} /> JSON
          </button>
          {!deleting && (
            <button
              onClick={() => setDeleting(true)}
              className="profile__delete-account-button"
            >
              <Trash2 size={16} /> Delete my account
            </button>
          )}
        </div>
        {deleting && (
          <form onSubmit={deleteAccount} className="profile__delete-form">
            <p className="profile__delete-warning">
              This permanently erases your profile, appointments, reviews and medical records. Enter your password to confirm.
            </p>
            {deleteError && <p className="profile__delete-error">{deleteError}</p>}
            <div className="profile__data-actions">
              <input
                type="password"
                placeholder="Password"
                autoComplete="current-password"
                value={deletePw}
                onChange={(e) => setDeletePw(e.target.value)}
                className={`${input} profile__delete-password`}
                required
              />
              <button type="submit" className="profile__delete-forever-button">
                Delete forever
              </button>
              <button type="button" onClick={() => { setDeleting(false); setDeletePw(""); setDeleteError(""); }} className="button-outline">
                Keep my account
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

// eslint-disable-next-line no-unused-vars
const Field = ({ icon: Icon, label, value }) => (
  <div className="profile__detail">
    <Icon className="profile__detail-icon" size={18} />
    <div className="profile__detail-text">
      <dt className="small-muted">{label}</dt>
      <dd className="profile__detail-value">{value || <span className="text-faint">Not added</span>}</dd>
    </div>
  </div>
);

export default Profile;
