import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Printer, ArrowLeft, Stethoscope, Download } from "lucide-react";
import { downloadPrescriptionPdf } from "../Common/pdf";
import { API_URL } from "../../config";
import { Loading, LoadError } from "../Common/States";
import "./Prescription.css";

const fmtDate = (ymd) =>
  ymd ? new Date(`${ymd}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";

const ageOf = (dob) => {
  if (!dob) return "";
  const d = new Date(dob);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y--;
  return `${y} yrs`;
};

// A printable prescription. "Print" also lets the patient save it as a PDF.
const Prescription = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [rx, setRx] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return navigate("/signin");
    fetch(`${API_URL}/prescriptions/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        if (res.status === 401) return navigate("/signin");
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail);
        setRx(data);
      })
      .catch((e) => setError(e instanceof TypeError ? "failed" : e.message || "failed"));
  }, [id, navigate]);

  if (error === "failed") return <LoadError page title="We couldn't load this prescription" />;
  if (error) return <div className="prescription__error">{error}</div>;
  if (!rx) return <Loading page label="Opening your prescription…" />;

  const { prescription: p, doctor, patient } = rx;
  return (
    <div className="prescription__page">
      <div className="prescription__toolbar">
        <button onClick={() => navigate(-1)} className="prescription__back-button">
          <ArrowLeft size={16} /> Back
        </button>
        <div className="prescription__toolbar-actions">
          <button onClick={() => window.print()} className="prescription__print-button">
            <Printer size={16} /> Print
          </button>
          <button onClick={() => downloadPrescriptionPdf(rx, id).catch(() => alert("Could not create the PDF."))} className="prescription__download-button">
            <Download size={16} /> Download PDF
          </button>
        </div>
      </div>

      <article className="prescription__sheet">
        <header className="prescription__header">
          <div>
            <h1 className="prescription__doctor-name">{doctor?.name}</h1>
            <p className="text-soft">{doctor?.degree}</p>
            <p className="text-soft">{doctor?.speciality}</p>
            {doctor?.registration_no && <p className="small-muted">Reg. no. {doctor.registration_no}</p>}
          </div>
          <div className="prescription__clinic">
            <div className="prescription__clinic-name">
              <Stethoscope size={18} /> Health Connect
            </div>
            {doctor?.address?.line1 && <p className="prescription__clinic-address">{doctor.address.line1}</p>}
            {doctor?.phone && <p>{doctor.phone}</p>}
          </div>
        </header>

        <section className="prescription__patient">
          <div>
            <span className="text-muted">Patient: </span>
            <span className="item-name">{patient.name}</span>
            {[patient.gender && patient.gender[0].toUpperCase() + patient.gender.slice(1), ageOf(patient.dob)].filter(Boolean).map((x) => ` · ${x}`).join("")}
          </div>
          <div className="prescription__visit">
            <span className="text-muted">Visit: </span>
            {rx.date_time} {rx.mode === "video" && "(video)"}
          </div>
          {p.diagnosis && (
            <div className="prescription__diagnosis">
              <span className="text-muted">Diagnosis: </span>
              <span className="item-name">{p.diagnosis}</span>
            </div>
          )}
        </section>

        {p.medicines.length > 0 && (
          <section className="prescription__medicines">
            <h2 className="prescription__rx-symbol">℞</h2>
            {/* Cards on phones, a table from sm up */}
            <ol className="prescription__mobile-list">
              {p.medicines.map((m, i) => (
                <li key={i} className="prescription__mobile-medicine">
                  <div className="item-title">{i + 1}. {m.name} {m.dosage && <span className="prescription__mobile-dosage">· {m.dosage}</span>}</div>
                  <div className="text-soft">{[m.frequency, m.duration].filter(Boolean).join(" · ")}</div>
                  {m.instructions && <div className="prescription__instructions">{m.instructions}</div>}
                </li>
              ))}
            </ol>
            <table className="prescription__table">
              <thead>
                <tr className="prescription__table-head-row">
                  <th className="prescription__table-cell-first">#</th><th className="prescription__table-cell">Medicine</th><th className="prescription__table-cell">Dosage</th><th className="prescription__table-cell">How often</th><th className="prescription__table-cell">Duration</th><th>Instructions</th>
                </tr>
              </thead>
              <tbody>
                {p.medicines.map((m, i) => (
                  <tr key={i} className="prescription__table-row">
                    <td className="prescription__table-cell-first">{i + 1}</td>
                    <td className="prescription__table-medicine-cell">{m.name}</td>
                    <td className="prescription__table-cell">{m.dosage}</td>
                    <td className="prescription__table-cell">{m.frequency}</td>
                    <td className="prescription__table-cell">{m.duration}</td>
                    <td className="text-soft">{m.instructions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {p.advice && (
          <section className="prescription__advice">
            <h2 className="prescription__advice-heading">Advice</h2>
            <p className="prescription__advice-text">{p.advice}</p>
          </section>
        )}

        {p.follow_up && (
          <p className="prescription__follow-up">
            <span className="prescription__follow-up-date">Follow-up:</span> {fmtDate(p.follow_up)}
          </p>
        )}

        <footer className="prescription__footer">
          <span>Issued {new Date(p.issued_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}{p.updated_at !== p.issued_at && ` · updated ${new Date(p.updated_at).toLocaleDateString("en-IN")}`}</span>
          <span>Electronically generated by Health Connect</span>
        </footer>
      </article>
    </div>
  );
};

export default Prescription;
