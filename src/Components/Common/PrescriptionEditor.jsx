import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { API_URL } from "../../config";
import { futureDateError, firstError, today } from "../../validation";
import "./PrescriptionEditor.css";

const BLANK_MED = { name: "", dosage: "", frequency: "", duration: "", instructions: "" };
const FREQUENCIES = ["Once a day", "Twice a day", "Three times a day", "Every 6 hours", "At bedtime", "When needed"];

// Window where a doctor writes or edits the prescription for one appointment.
// Calls onSaved(updatedAppointment) after saving.
const PrescriptionEditor = ({ appointment, onClose, onSaved }) => {
  const existing = appointment.prescription;
  const [form, setForm] = useState({
    diagnosis: existing?.diagnosis || "",
    medicines: existing?.medicines?.length ? existing.medicines : [{ ...BLANK_MED }],
    advice: existing?.advice || "",
    follow_up: existing?.follow_up || "",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const patientName = appointment.for_member?.name || appointment.patient?.name || "Patient";

  const setMed = (i, field, value) =>
    setForm((f) => ({ ...f, medicines: f.medicines.map((m, j) => (j === i ? { ...m, [field]: value } : m)) }));

  const save = async (e) => {
    e.preventDefault();
    setError("");
    const problem = firstError(
      // A date already on the prescription may have passed since; it can stay as it is.
      form.follow_up === existing?.follow_up ? "" : futureDateError(form.follow_up, "Follow-up date"),
      !form.medicines.some((m) => String(m.name || "").trim()) && !String(form.advice || "").trim()
        ? "Add at least one medicine or some advice." : ""
    );
    if (problem) return setError(problem);
    setSaving(true);
    const res = await fetch(`${API_URL}/doctor/appointments/${appointment.id}/prescription`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
      body: JSON.stringify(form),
    }).catch(() => null);
    setSaving(false);
    if (!res) return setError("Server not responding.");
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.detail || "Could not save the prescription.");
    onSaved(data);
  };

  const input = "prescription-editor__input";

  return (
    <div className="prescription-editor__overlay">
      <form onSubmit={save} className="prescription-editor__form">
        <h3 className="panel-subtitle">Prescription for {patientName}</h3>
        <p className="prescription-editor__visit">{appointment.date_time}</p>
        {error && <p className="form-error">{error}</p>}

        <label className="prescription-editor__label" htmlFor="rx-diagnosis">Diagnosis</label>
        <input id="rx-diagnosis" className={input} maxLength={300} value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} placeholder="e.g. Viral fever" />

        <div className="prescription-editor__medicines-heading">Medicines</div>
        <div className="prescription-editor__medicines">
          {form.medicines.map((m, i) => (
            <div key={i} className="prescription-editor__medicine">
              <div className="prescription-editor__medicine-grid">
                <input className={`${input} prescription-editor__medicine-name`} placeholder="Medicine name" aria-label="Medicine name" value={m.name} onChange={(e) => setMed(i, "name", e.target.value)} />
                <input className={input} placeholder="Dosage (e.g. 500 mg)" aria-label="Dosage" value={m.dosage} onChange={(e) => setMed(i, "dosage", e.target.value)} />
                <input className={input} list="rx-frequencies" placeholder="How often" aria-label="How often" value={m.frequency} onChange={(e) => setMed(i, "frequency", e.target.value)} />
                <input className={input} placeholder="For how long (e.g. 5 days)" aria-label="Duration" value={m.duration} onChange={(e) => setMed(i, "duration", e.target.value)} />
                <input className={input} placeholder="Instructions (e.g. after food)" aria-label="Instructions" value={m.instructions} onChange={(e) => setMed(i, "instructions", e.target.value)} />
              </div>
              {form.medicines.length > 1 && (
                <button type="button" onClick={() => setForm((f) => ({ ...f, medicines: f.medicines.filter((_, j) => j !== i) }))} className="prescription-editor__medicine-button">
                  <Trash2 size={14} /> Remove
                </button>
              )}
            </div>
          ))}
        </div>
        <datalist id="rx-frequencies">
          {FREQUENCIES.map((f) => <option key={f} value={f} />)}
        </datalist>
        {form.medicines.length < 20 && (
          <button type="button" onClick={() => setForm((f) => ({ ...f, medicines: [...f.medicines, { ...BLANK_MED }] }))} className="prescription-editor__medicine-button">
            <Plus size={14} /> Add medicine
          </button>
        )}

        <label className="prescription-editor__label-spaced" htmlFor="rx-advice">Advice</label>
        <textarea id="rx-advice" rows={3} maxLength={2000} className={input} value={form.advice} onChange={(e) => setForm({ ...form, advice: e.target.value })} placeholder="Rest, diet, tests to get done..." />

        <label className="prescription-editor__label-spaced" htmlFor="rx-follow">Follow-up date (optional)</label>
        <input id="rx-follow" type="date" min={existing?.follow_up && existing.follow_up < today() ? existing.follow_up : today()} className={`${input} prescription-editor__follow-up`} value={form.follow_up} onChange={(e) => setForm({ ...form, follow_up: e.target.value })} />

        <div className="prescription-editor__actions">
          <button type="button" onClick={onClose} className="prescription-editor__cancel-button">Cancel</button>
          <button type="submit" disabled={saving} className="button-accent">
            {saving ? "Saving..." : existing ? "Update prescription" : "Save & send to patient"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default PrescriptionEditor;
