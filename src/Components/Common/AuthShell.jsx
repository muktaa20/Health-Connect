import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Eye, EyeOff, LoaderCircle, Stethoscope } from "lucide-react";
import photo from "../../assets/doctor-tablet.webp";
import "./AuthShell.css";

const POINTS = ["Book a clinic or video visit in under a minute", "See every doctor's fee and free times", "Keep prescriptions and records in one place"];

// Shared layout for log in, sign up and password reset: a photo beside the form.
const AuthShell = ({ title, subtitle, children, footer }) => (
  <div className="auth-shell__layout">
    <aside className="auth-shell__photo-panel">
      <div className="auth-shell__photo-sticky">
        <img src={photo} alt="" className="auth-shell__photo hero-photo" />
        <div className="auth-shell__photo-shade" />
        <div className="auth-shell__photo-caption hero-rise">
          <h2 className="auth-shell__photo-heading">Care that fits around your day.</h2>
          <ul className="auth-shell__benefits">
            {POINTS.map((text) => (
              <li key={text} className="auth-shell__benefit">
                <Check size={18} className="auth-shell__benefit-icon" aria-hidden="true" /> {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>

    <div className="auth-shell__form-panel">
      <header className="auth-shell__header">
        <Link to="/" className="auth-shell__logo">
          <Stethoscope size={20} className="text-brand" /> Health Connect
        </Link>
        <Link to="/" className="auth-shell__home-link">
          <ArrowLeft size={16} /> Home
        </Link>
      </header>

      <main className="auth-shell__main hero-rise">
        <div>
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="auth-shell__subtitle">{subtitle}</p>}
        </div>
        <div className="auth-shell__content">{children}</div>
        {footer && <div className="auth-shell__footer">{footer}</div>}
      </main>

      <p className="form-note">
        Medical emergency?{" "}
        <a href="tel:112" className="link-brand">Call 112</a>
      </p>
    </div>
  </div>
);

// Labelled input. Password fields get a show/hide button and a Caps Lock warning.
// `aside` sits opposite the label, e.g. a "Forgot password?" link.
export const Field = ({ label, id, hint, aside, type = "text", ...props }) => {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const secret = type === "password";
  const checkCaps = (e) => setCaps(Boolean(e.getModifierState?.("CapsLock")));

  return (
    <div>
      <div className="auth-shell__label-row">
        <label htmlFor={id} className="auth-shell__label">
          {label}
        </label>
        {aside}
      </div>
      <div className="auth-shell__input-wrap">
        <input
          id={id}
          type={secret && shown ? "text" : type}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...props}
          {...(secret && { onKeyDown: checkCaps, onKeyUp: checkCaps, onBlur: () => setCaps(false) })}
          className={`auth-shell__input ${secret ? "auth-shell__input--secret" : ""}`}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            className="auth-shell__toggle-password-button"
          >
            {shown ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
      {caps && <p role="status" className="auth-shell__caps-lock-warning">Caps Lock is on.</p>}
      {hint && <p id={`${id}-hint`} className="auth-shell__hint">{hint}</p>}
    </div>
  );
};

// The main button, with a spinner while it's working.
export const SubmitButton = ({ busy, busyText, disabled, children }) => (
  <button
    type="submit"
    disabled={busy || disabled}
    className="auth-shell__submit-button"
  >
    {busy && <LoaderCircle size={18} className="auth-shell__spinner" aria-hidden="true" />}
    {busy ? busyText : children}
  </button>
);

// What went wrong, or good news. Renders nothing without a message.
export const FormMessage = ({ error, info }) =>
  error ? (
    <p role="alert" className="auth-shell__alert-error form-shake">{error}</p>
  ) : info ? (
    <p role="status" className="auth-shell__alert-info">{info}</p>
  ) : null;

export default AuthShell;
