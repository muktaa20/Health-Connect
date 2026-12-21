import { API_URL } from "../../config";
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import "./Doctors.css";

const nextSlot = (n) => {
  if (!n) return "No free slots this week";
  const d = new Date(`${n.date}T${n.time}`);
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date(n.date) - new Date(new Date().toDateString())) / 864e5);
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
};

// The four doctors with the soonest free slot.
const Doctors = () => {
  const [doctors, setDoctors] = useState(null);

  useEffect(() => {
    fetch(`${API_URL}/doctors?sort=soonest`)
      .then((res) => res.json())
      .then((data) => setDoctors(Array.isArray(data) ? data : []))
      .catch(() => setDoctors([]));
  }, []);

  if (doctors && doctors.length === 0) return null;

  return (
    <section className="home-doctors__section">
      <div className="home-doctors__container">
        <div className="home-doctors__header">
          <h2 className="home-doctors__heading">Free soonest</h2>
          <Link to="/doctors" className="home-doctors__all-doctors-link">
            All doctors
          </Link>
        </div>

        <div className="home-doctors__grid">
          {doctors === null
            ? Array.from({ length: 4 }, (_, i) => <div key={i} className="home-doctors__loading-card" />)
            : doctors.slice(0, 4).map((d) => (
                <Link key={d.id} to={`/appointment/${d.id}`} className="home-doctors__doctor-card">
                  <img src={d.image} alt="" className="home-doctors__doctor-photo" />
                  <h3 className="home-doctors__doctor-name">{d.name}</h3>
                  <p className="small-muted">
                    {d.speciality?.title ?? d.speciality}
                    {d.rating != null && <> · ★ {d.rating}</>}
                  </p>
                  <div className="home-doctors__doctor-footer">
                    <span className="text-body">{nextSlot(d.next_available)}</span>
                    <span className="home-doctors__doctor-fee">₹{d.fees}</span>
                  </div>
                </Link>
              ))}
        </div>
      </div>
    </section>
  );
};

export default Doctors;
