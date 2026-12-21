import React, { useEffect, useState } from "react";
import { CloudOff, Inbox } from "lucide-react";
import "./States.css";

// What people see while something loads, when there's nothing to show, and when
// loading fails. The motion is in index.css and is off for reduced-motion users.

const PAGE = "states__page";
const BOX = "states__box";
const button = "states__button";
const reloadPage = () => window.location.reload();

// A heartbeat line that keeps drawing itself. After a few seconds it admits it's slow,
// and later offers a reload. `page` fills the screen.
export const Loading = ({ label = "Loading…", page = false }) => {
  const [slow, setSlow] = useState(0);
  useEffect(() => {
    const timers = [setTimeout(() => setSlow(1), 5000), setTimeout(() => setSlow(2), 12000)];
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div className={`states__centered loading-in ${page ? PAGE : BOX}`}>
      <svg viewBox="0 0 200 60" className="states__heartbeat" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={BEAT} className="states__heartbeat-track" />
        <path d={BEAT} pathLength="100" className="states__heartbeat-line heartbeat" />
      </svg>
      <div role="status">
        <p className="states__loading-label">{label}</p>
        {slow > 0 && <p className="states__loading-slow">This is taking longer than usual. Thanks for waiting.</p>}
      </div>
      {slow > 1 && (
        <button type="button" onClick={reloadPage} className={`states__reload-button ${button}`}>
          Reload the page
        </button>
      )}
    </div>
  );
};
const BEAT = "M4 32 H58 L66 24 L74 32 H84 L92 8 L102 54 L110 32 H122 L132 22 L142 32 H196";

// A softly bobbing icon with a ripple behind it.
const Art = ({ icon }) => {
  const Icon = icon;
  return (
    <span className="states__icon-wrap" aria-hidden="true">
      <span className="states__icon-ripple ripple" />
      <span className="states__icon">
        <Icon size={26} strokeWidth={1.75} className="text-brand bob" />
      </span>
    </span>
  );
};

// Nothing here yet. `children` can say what to do next.
export const Empty = ({ icon = Inbox, title, children }) => (
  <div className={`states__centered ${BOX}`}>
    <Art icon={icon} />
    <p className="card-title">{title}</p>
    {children && <div className="states__text">{children}</div>}
  </div>
);

// Loading failed. Without onRetry the button reloads the page.
export const LoadError = ({ title = "We couldn't load this", message = "Check your connection and try again.", onRetry = reloadPage, page = false }) => (
  <div role="alert" className={`states__centered ${page ? PAGE : BOX}`}>
    <Art icon={CloudOff} />
    <p className="card-title">{title}</p>
    <p className="states__text">{message}</p>
    <button type="button" onClick={onRetry} className={`states__retry-button ${button}`}>
      Try again
    </button>
  </div>
);

// A placeholder bar with light sweeping across it. Size it with className.
export const Skeleton = ({ className = "" }) => <span className={`states__skeleton skeleton ${className}`} />;
