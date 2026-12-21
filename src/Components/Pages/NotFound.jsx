import React from "react";
import { Link, useLocation } from "react-router-dom";
import "./NotFound.css";

// One unbroken heartbeat line that spells 404. Each digit sits on the baseline.
const LINE =
  "M10 110 H150 H100 L150 30 V145 V110 H258.5 A45 57 0 1 1 341.5 110 A45 57 0 0 1 258.5 110 A45 57 0 1 1 341.5 110 H450 H400 L450 30 V145 V110 H590";

// Shown for any address the site doesn't have, and for doctors that don't exist.
const NotFound = ({ title = "This page isn't in our records", children }) => {
  const { pathname } = useLocation();
  const link = "not-found__link";

  return (
    <main className="not-found__page">
      <svg viewBox="0 0 600 165" className="not-found__graphic" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="404">
        <path d={LINE} className="not-found__line-track" />
        <path d={LINE} pathLength="100" className="not-found__line line-404" />
        <path d={LINE} pathLength="100" className="not-found__line-pulse pulse-404" />
      </svg>

      <div className="not-found__content hero-rise">
        <h1 className="page-title">{title}</h1>
        <p className="not-found__text">
          {children || (
            <>
              There's nothing at <span className="not-found__path">{pathname.length > 80 ? `${pathname.slice(0, 80)}…` : pathname}</span>. The link may be old or mistyped.
            </>
          )}
        </p>
        <div className="not-found__links">
          <Link to="/" className="button-primary">
            Go to the home page
          </Link>
          <Link to="/doctors" className={link}>See all doctors</Link>
          <Link to="/find-doctor" className={link}>Help me choose</Link>
        </div>
      </div>
    </main>
  );
};

export default NotFound;
