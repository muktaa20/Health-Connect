import React, { useState } from "react";
import { Users, Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { API_URL } from "../../config";
import { nameError, pastDateError, firstError, today } from "../../validation";
import "./FamilyMembers.css";

const RELATIONS = ["Spouse", "Child", "Parent", "Sibling", "Grandparent", "Other"];
const BLANK = { name: "", relation: "Child", dob: "", gender: "" };

const ageOf = (dob) => {
  if (!dob) return "";
  const d = new Date(dob);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y--;
  return `${y} yrs`;
};

// Family members the user can book appointments for. `family` comes from /auth/me;
// onChange(newList) is called after each save.
const FamilyMembers = ({ family, onChange }) => {
  const [editing, setEditing] = useState(null); // member being added (no id) or edited
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const call = async (path, method, body) => {
    const res = await fetch(`${API_URL}/auth/me/family${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
      body: body && JSON.stringify(body),
    }).catch(() => null);
    if (!res) return { error: "Server not responding." };
    const data = await res.json().catch(() => ({}));
    return res.ok ? { data } : { error: data.detail || "Something went wrong." };
  };

  const save = async (e) => {
    e.preventDefault();
    setError("");
    const problem = firstError(nameError(editing.name), !editing.relation ? "Choose how they're related to you." : "", pastDateError(editing.dob));
    if (problem) return setError(problem);
    setSaving(true);
    const { id, ...body } = editing;
    const { data, error } = await call(id ? `/${id}` : "", id ? "PUT" : "POST", body);
    setSaving(false);
    if (error) return setError(error);
    onChange(data);
    setEditing(null);
    toast.success(id ? "Family member updated" : "Family member added");
  };

  const remove = async (m) => {
    if (!window.confirm(`Remove ${m.name}? Their past appointments stay in your history.`)) return;
    const { data, error } = await call(`/${m.id}`, "DELETE");
    if (error) return toast.error(error);
    onChange(data);
  };

  const input = "field-input";

  return (
    <div className="panel">
      <div className="family-members__header">
        <h3 className="family-members__heading">
          <Users className="text-accent" size={20} /> Family members
        </h3>
        {!editing && family.length < 10 && (
          <button onClick={() => { setError(""); setEditing({ ...BLANK }); }} className="family-members__add-member-button">
            <Plus size={16} /> Add member
          </button>
        )}
      </div>
      <p className="family-members__intro">Add your family to book appointments for them from your account.</p>

      {family.length === 0 && !editing && <p className="family-members__empty">No family members added yet.</p>}
      <ul className="family-members__list">
        {family.map((m) => (
          <li key={m.id} className="family-members__member">
            <div className="family-members__member-details">
              <div className="item-name">{m.name}</div>
              <div className="small-muted">
                {[m.relation, m.gender && m.gender[0].toUpperCase() + m.gender.slice(1), ageOf(m.dob)].filter(Boolean).join(" · ")}
              </div>
            </div>
            <div className="family-members__member-actions">
              <button onClick={() => { setError(""); setEditing({ ...BLANK, ...m }); }} className="family-members__edit-button" aria-label={`Edit ${m.name}`}>
                <Pencil size={16} />
              </button>
              <button onClick={() => remove(m)} className="family-members__remove-button" aria-label={`Remove ${m.name}`}>
                <Trash2 size={16} />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {editing && (
        <form onSubmit={save} className="family-members__form">
          {error && <p className="form-error">{error}</p>}
          <div className="family-members__form-grid">
            <label className="family-members__form-field">
              <span className="small-soft">Name</span>
              <input className={input} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required maxLength={100} />
            </label>
            <label className="family-members__form-field">
              <span className="small-soft">Relation</span>
              <select className={input} value={editing.relation} onChange={(e) => setEditing({ ...editing, relation: e.target.value })}>
                {RELATIONS.map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
            <label className="family-members__form-field">
              <span className="small-soft">Date of birth</span>
              <input type="date" className={input} value={editing.dob} min="1900-01-01" max={today()} onChange={(e) => setEditing({ ...editing, dob: e.target.value })} />
            </label>
            <label className="family-members__form-field">
              <span className="small-soft">Gender</span>
              <select className={input} value={editing.gender} onChange={(e) => setEditing({ ...editing, gender: e.target.value })}>
                <option value="">Prefer not to say</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>
          <div className="family-members__form-actions">
            <button type="button" onClick={() => setEditing(null)} className="button-outline">Cancel</button>
            <button type="submit" disabled={saving} className="button-accent">
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export default FamilyMembers;
