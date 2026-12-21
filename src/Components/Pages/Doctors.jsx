import { API_URL, authHeader } from "../../config";
import LoginPrompt from "../Common/LoginPrompt";
import { Skeleton, Empty, LoadError } from "../Common/States";
import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Search, SearchX, Star, Clock, X } from "lucide-react";
import "./Doctors.css";

const SORTS = [
  ["", "Recommended"],
  ["soonest", "Available soonest"],
  ["rating", "Highest rated"],
  ["fee_asc", "Fee: low to high"],
  ["fee_desc", "Fee: high to low"],
  ["name", "Name (A–Z)"],
];
const FEES = [
  ["", "Any fee"],
  ["600", "Up to ₹600"],
  ["800", "Up to ₹800"],
  ["1000", "Up to ₹1000"],
];

// "Today 10:30 AM", "Tomorrow 9:00 AM" or "Mon 22 Dec, 2:00 PM"
function formatNext(next) {
  if (!next) return "No open slots in 2 weeks";
  const d = new Date(`${next.date}T${next.time}`);
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

const Doctors = () => {
  const { department } = useParams(); // /doctor/cardiology opens with that department selected
  const [doctors, setDoctors] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [selectedDept, setSelectedDept] = useState("All");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState(""); // search text after the user pauses typing
  const [sort, setSort] = useState("");
  const [maxFee, setMaxFee] = useState("");
  const [thisWeek, setThisWeek] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  useEffect(() => {
    fetch(`${API_URL}/doctors/department`)
      .then((res) => res.json())
      .then((data) => {
        const unique = data.departments.filter(
          (dept, index, self) => index === self.findIndex((d) => d.title.toLowerCase() === dept.title.toLowerCase())
        );
        setDepartments(unique);
        const match = department && unique.find((d) => d.title.toLowerCase() === decodeURIComponent(department).toLowerCase());
        setSelectedDept(match ? match.title : "All");
      })
      .catch((err) => console.error("Error fetching departments", err));
  }, [department]);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedDept !== "All") params.set("dept", selectedDept);
    if (query) params.set("q", query);
    if (sort) params.set("sort", sort);
    if (maxFee) params.set("max_fee", maxFee);
    if (thisWeek) params.set("available_within", "7");
    setError("");
    let current = true; // answers can arrive out of order; only the latest search counts
    fetch(`${API_URL}/doctors?${params}`, { headers: authHeader() })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((list) => current && setDoctors(list))
      .catch(() => current && setError("We couldn't load the doctors"));
    return () => {
      current = false;
    };
  }, [selectedDept, query, sort, maxFee, thisWeek, attempt]);

  // Visitors see who the doctors are; fees and times (and filters on them) need a login.
  const visitor = doctors?.length ? Boolean(doctors[0].locked) : !localStorage.getItem("token");
  const filtersActive = selectedDept !== "All" || search || sort || maxFee || thisWeek;
  const clearAll = () => {
    setSelectedDept("All");
    setSearch("");
    setSort("");
    setMaxFee("");
    setThisWeek(false);
  };

  const deptLink = (title) => {
    const active = selectedDept === title;
    return (
      <button
        key={title}
        type="button"
        onClick={() => setSelectedDept(title)}
        aria-pressed={active}
        className={`doctors__department ${
          active ? "doctors__department--active" : "doctors__department--inactive"
        }`}
      >
        {title === "All" ? "All departments" : title}
      </button>
    );
  };

  const control = "doctors__control";

  return (
    <div className="doctors__page">
      <div className="doctors__layout">
        <aside className="doctors__sidebar">
          <p className="doctors__sidebar-heading">
            Department
          </p>
          <div className="doctors__departments">
            {deptLink("All")}
            {departments.map((d) => deptLink(d.title))}
          </div>
        </aside>

        <main className="doctors__main">
          <h1 className="page-title">{selectedDept === "All" ? "Doctors" : selectedDept}</h1>
          <p className="intro-text">
            {visitor ? "Meet the doctors at our clinic." : "Choose a doctor to see their free times."}{" "}
            <Link to="/find-doctor" className="link-underlined">
              Not sure who to see?
            </Link>
          </p>

          <div className="doctors__filters">
            <div className="doctors__search">
              <Search className="doctors__search-icon" size={17} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name"
                aria-label="Search doctors by name or department"
                className={`doctors__search-input ${control}`}
              />
            </div>
            <div className="doctors__filter-selects">
              {!visitor && <select value={maxFee} onChange={(e) => setMaxFee(e.target.value)} className={control} aria-label="Maximum fee">
                {FEES.map(([v, label]) => (
                  <option key={v} value={v}>{label}</option>
                ))}
              </select>}
              <select value={sort} onChange={(e) => setSort(e.target.value)} className={control} aria-label="Sort doctors">
                {SORTS.filter(([v]) => !visitor || ["", "rating", "name"].includes(v)).map(([v, label]) => (
                  <option key={v} value={v}>{label}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="doctors__filter-options">
            {!visitor && <label className="doctors__free-soon-option">
              <input type="checkbox" checked={thisWeek} onChange={(e) => setThisWeek(e.target.checked)} className="doctors__free-soon-checkbox" />
              Free in the next 7 days
            </label>}
            {filtersActive && (
              <button type="button" onClick={clearAll} className="doctors__clear-button">
                <X size={14} /> Clear
              </button>
            )}
          </div>

          {visitor && doctors && !error && (
            <LoginPrompt title="See fees and free times" className="doctors__login-prompt">Log in or sign up free to compare doctors and book.</LoginPrompt>
          )}

          {error ? (
            <div className="doctors__results-box">
              <LoadError title={error} onRetry={() => setAttempt((n) => n + 1)} />
            </div>
          ) : doctors === null ? (
            <ul className="doctors__results-box" aria-busy="true" aria-label="Loading doctors">
              {Array.from({ length: 5 }, (_, i) => (
                <li key={i} className="doctors__loading-item">
                  <Skeleton className="doctors__skeleton-photo" />
                  <span className="doctors__loading-text">
                    <Skeleton className="doctors__skeleton-name" />
                    <Skeleton className="doctors__skeleton-detail" />
                  </span>
                </li>
              ))}
            </ul>
          ) : doctors.length === 0 ? (
            <div className="doctors__results-box">
              <Empty icon={SearchX} title="No doctors match">
                {filtersActive && (
                  <button type="button" onClick={clearAll} className="link-plain">
                    Clear the filters
                  </button>
                )}
              </Empty>
            </div>
          ) : (
            <>
              <p className="doctors__count">
                {doctors.length} doctor{doctors.length === 1 ? "" : "s"}
              </p>
              <ul className="doctors__list">
                {doctors.map((doctor) => (
                  <li key={doctor.id} className="doctors__doctor">
                    <Link to={`/appointment/${doctor.id}`} className="doctors__doctor-link">
                      <img src={doctor.image} alt="" className="doctors__doctor-photo" />
                      <div className="doctors__doctor-details">
                        <p className="doctors__name-text">{doctor.name}</p>
                        <p className="medium-soft">
                          {doctor.speciality?.title ?? doctor.speciality}
                          {doctor.degree && <> · {doctor.degree}</>}
                          {doctor.rating != null && (
                            <span className="doctors__doctor-rating">
                              {" "}· <Star size={13} className="doctors__star-icon" /> {doctor.rating}{" "}
                              <span className="text-faint">({doctor.review_count})</span>
                            </span>
                          )}
                        </p>
                      </div>
                      {doctor.locked ? <span className="doctors__doctor-view">View</span> : <div className="doctors__doctor-booking">
                        <p className="strong-number">₹{doctor.fees}</p>
                        <p className={`doctors__doctor-next-slot ${doctor.next_available ? "text-body" : "text-faint"}`}>
                          <Clock size={13} /> {formatNext(doctor.next_available)}
                        </p>
                      </div>}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default Doctors;
