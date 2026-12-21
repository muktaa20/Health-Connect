import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { API_URL, authHeader } from "../../config";
import { Skeleton, LoadError } from "../Common/States";
import consultation from "../../assets/consultation.webp";
import "./Banner.css";

const dayLabel = (n) => {
  const days = Math.round((new Date(n.date) - new Date(new Date().toDateString())) / 864e5);
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Date(`${n.date}T00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};
const timeLabel = (n) => new Date(`${n.date}T${n.time}`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

const Banner = () => {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [board, setBoard] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  useEffect(() => {
    setFailed(false);
    fetch(`${API_URL}/doctors?sort=soonest`, { headers: authHeader() })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((list) => setBoard(Array.isArray(list) ? list.filter((d) => d.locked || d.next_available).slice(0, 3) : []))
      .catch(() => setFailed(true));
  }, [attempt]);

  // Visitors see who the doctors are; times and fees need a login.
  const visitor = board?.length ? Boolean(board[0].locked) : !localStorage.getItem("token");

  const submit = (e) => {
    e.preventDefault();
    const text = q.trim();
    navigate(text ? `/find-doctor?q=${encodeURIComponent(text)}` : "/doctors");
  };

  return (
    <section className="home-banner__hero">
      <div className="home-banner__grid">
        <div className="hero-rise">
          <p className="small-soft">Health Connect Clinic · MG Road, Pune</p>
          <h1 className="home-banner__title">
            See a doctor this week,
            <br />
            <em className="text-brand">not next month.</em>
          </h1>
          <p className="home-banner__intro">
            Pick a doctor, see their real free times, and book a visit at the clinic or on video.
          </p>

          <form onSubmit={submit} className="home-banner__search-form">
            <label htmlFor="hero-q" className="home-banner__search-label">
              What's the problem?
            </label>
            <div className="home-banner__search-row">
              <input
                id="hero-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Sore throat since Monday, slight fever"
                className="home-banner__search-input"
              />
              <button type="submit" className="home-banner__search-button">
                Go
              </button>
            </div>
            <p className="home-banner__search-hint">
              We'll suggest who to see. Already know?{" "}
              <Link to="/doctors" className="link-underlined">
                Pick a doctor
              </Link>
            </p>
          </form>
        </div>

        <div>
          <div className="home-banner__photo-frame">
            <img
              src={consultation}
              alt="A doctor explaining a scan to a patient"
              width="1100"
              height="825"
              fetchPriority="high"
              className="home-banner__photo hero-photo"
            />
          </div>

          {/* The next open appointments, overlapping the photo. */}
          <aside className="home-banner__board hero-board" aria-labelledby="board-title">
            <div className="home-banner__board-header">
              <h2 id="board-title" className="home-banner__board-heading">{visitor ? "Meet our doctors" : "Next open appointments"}</h2>
              {!visitor && <span className="tiny-muted">updates live</span>}
            </div>
            <ul className="home-banner__board-list">
              {failed ? (
                <li>
                  <LoadError title={visitor ? "We couldn't load the doctors" : "We couldn't load the times"} onRetry={() => setAttempt((n) => n + 1)} />
                </li>
              ) : board === null
                ? Array.from({ length: 3 }, (_, i) => (
                    <li key={i} className="home-banner__board-loading-item">
                      <Skeleton className="home-banner__skeleton-name" />
                      <Skeleton className="home-banner__skeleton-detail" />
                    </li>
                  ))
                : board.map((d) => (
                    <li key={d.id}>
                      <Link to={`/appointment/${d.id}`} className="home-banner__board-doctor">
                        <span className="home-banner__board-doctor-name">{d.name}</span>
                        {d.locked ? (
                          <span className="home-banner__board-speciality">{d.speciality}</span>
                        ) : (
                          <>
                            <span className="home-banner__board-next-slot">{timeLabel(d.next_available)}</span>
                            <span className="small-muted">
                              {d.speciality} · ₹{d.fees}
                            </span>
                            <span className="home-banner__board-no-slot">{dayLabel(d.next_available)}</span>
                          </>
                        )}
                      </Link>
                    </li>
                  ))}
            </ul>
            <Link to={visitor ? "/signin" : "/doctors"} className="home-banner__board-footer-link">
              {visitor ? "Log in to see fees and free times" : "All doctors and times"}
            </Link>
          </aside>
        </div>
      </div>
    </section>
  );
};

export default Banner;
