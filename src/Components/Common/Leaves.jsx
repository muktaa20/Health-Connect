import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Trash2, CalendarOff } from "lucide-react";
import { API_URL } from "../../config";
import { Loading, LoadError } from "./States";
import "./Leaves.css";

const authHeaders = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${localStorage.getItem("token")}`,
});
const today = () => new Date().toLocaleDateString("en-CA");
const fmt = (d) => new Date(`${d}T00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

// Lists upcoming leave and lets the user add or remove it.
// basePath: "/doctor/leaves" (doctor's own) or "/admin/doctors/:id/leaves".
const Leaves = ({ basePath }) => {
  const [leaves, setLeaves] = useState(null);
  const [form, setForm] = useState({ from: today(), to: today(), reason: "" });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  const call = async (path, options = {}) => {
    const res = await fetch(`${API_URL}${path}`, { headers: authHeaders(), ...options }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok) {
      toast.error(data?.detail || "Something went wrong.");
      return null;
    }
    return data;
  };

  useEffect(() => {
    setFailed(false);
    fetch(`${API_URL}${basePath}`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setLeaves)
      .catch(() => setFailed(true));
  }, [basePath, attempt]);

  const add = async (e) => {
    e.preventDefault();
    setSaving(true);
    const check = await call(basePath, { method: "POST", body: JSON.stringify({ ...form, dry_run: true }) });
    if (!check) return setSaving(false);
    if (
      check.affected > 0 &&
      !window.confirm(`${check.affected} booked appointment(s) fall on these dates. They will be cancelled and the patients emailed. Continue?`)
    )
      return setSaving(false);
    const data = await call(basePath, { method: "POST", body: JSON.stringify(form) });
    setSaving(false);
    if (!data) return;
    setLeaves((l) => [...(l || []), data.leave].sort((a, b) => a.from.localeCompare(b.from)));
    setForm({ from: today(), to: today(), reason: "" });
    toast.success(data.cancelled_appointments ? `Leave added. ${data.cancelled_appointments} appointment(s) cancelled.` : "Leave added");
  };

  const remove = async (leave) => {
    if (!window.confirm("Remove this leave? Those days will open for booking again.")) return;
    if (await call(`${basePath}/${leave.id}`, { method: "DELETE" })) setLeaves((l) => l.filter((x) => x.id !== leave.id));
  };

  const input = "field-input-white";

  return (
    <div>
      <form onSubmit={add} className="leaves__form">
        <label>
          <span className="small-soft">From</span>
          <input type="date" required min={today()} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value, to: form.to < e.target.value ? e.target.value : form.to })} className={input} />
        </label>
        <label>
          <span className="small-soft">To</span>
          <input type="date" required min={form.from} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} className={input} />
        </label>
        <label>
          <span className="small-soft">Reason (optional)</span>
          <input value={form.reason} maxLength={200} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Holiday, conference..." className={input} />
        </label>
        <button type="submit" disabled={saving} className="button-accent">
          {saving ? "Saving..." : "Add leave"}
        </button>
      </form>

      <div className="leaves__list">
        {failed ? (
          <LoadError onRetry={() => setAttempt((n) => n + 1)} />
        ) : leaves === null ? (
          <Loading label="Checking leave…" />
        ) : leaves.length === 0 ? (
          <p className="leaves__empty">No upcoming leave.</p>
        ) : (
          leaves.map((l) => (
            <div key={l.id} className="leaves__leave">
              <CalendarOff className="leaves__leave-icon" size={18} />
              <div className="leaves__leave-details">
                <div className="item-name">{l.from === l.to ? fmt(l.from) : `${fmt(l.from)} – ${fmt(l.to)}`}</div>
                {l.reason && <div className="leaves__leave-reason">{l.reason}</div>}
              </div>
              <button onClick={() => remove(l)} className="button-delete-icon" aria-label="Remove leave">
                <Trash2 size={16} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default Leaves;
