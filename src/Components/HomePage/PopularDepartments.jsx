import { API_URL, authHeader } from "../../config";
import { Skeleton, LoadError } from "../Common/States";
import { Link } from "react-router-dom";
import React, { useEffect, useState } from "react";
import "./PopularDepartments.css";

// "Dr. A, Dr. B and 3 more", so busy departments stay on one line.
const namesLine = (names) => {
  if (!names.length) return "No doctors at the moment";
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
};

// Departments with their doctors' names and the lowest fee, from the live doctor list.
const PopularDepartments = ({ isHomePage }) => {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  useEffect(() => {
    setFailed(false);
    Promise.all([fetch(API_URL + "/doctors/department").then((r) => r.json()), fetch(API_URL + "/doctors", { headers: authHeader() }).then((r) => r.json())])
      .then(([deps, docs]) => {
        const list = Array.isArray(docs) ? docs : [];
        setRows(
          deps.departments.map(({ title }) => {
            const mine = list.filter((d) => d.speciality?.toLowerCase() === title.toLowerCase());
            return { title, names: mine.map((d) => d.name), from: mine.length && !mine[0].locked ? Math.min(...mine.map((d) => d.fees)) : null };
          })
        );
      })
      .catch(() => setFailed(true));
  }, [attempt]);

  const list = (
    <section aria-labelledby="departments">
      <h2 id="departments" className="section-title">
        {isHomePage ? "Departments" : "All departments"}
      </h2>
      <ul className="home-popular-departments__list">
        {failed ? (
          <li>
            <LoadError title="We couldn't load the departments" onRetry={() => setAttempt((n) => n + 1)} />
          </li>
        ) : rows === null
          ? Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="home-popular-departments__loading-item">
                <Skeleton className="home-popular-departments__skeleton-name" />
                <Skeleton className="home-popular-departments__skeleton-detail" />
              </li>
            ))
          : rows.map((d) => (
              <li key={d.title} className="home-popular-departments__department">
                <Link to={`/doctor/${encodeURIComponent(d.title.toLowerCase())}`} className="home-popular-departments__department-link">
                  <span className="home-popular-departments__department-row">
                    <span className="home-popular-departments__title">{d.title}</span>
                    {d.from != null && <span className="home-popular-departments__department-fee">from ₹{d.from}</span>}
                  </span>
                  <span className="home-popular-departments__department-doctors">{namesLine(d.names)}</span>
                </Link>
              </li>
            ))}
      </ul>
    </section>
  );

  if (isHomePage) return list;
  return <div className="home-popular-departments__page">{list}</div>;
};

export default PopularDepartments;
