import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import "./LoginPrompt.css";

// Shown to visitors in place of details that need an account. After logging in they
// come back to the page they were on. (The server leaves these details out too.)
const LoginPrompt = ({ title = "Log in to see more", children, className = "" }) => {
  const { pathname, search } = useLocation();
  const state = { from: pathname + search };
  return (
    <section className={`login-prompt__prompt ${className}`}>
      <div className="login-prompt__message">
        <span className="login-prompt__icon" aria-hidden="true">
          <Lock size={18} />
        </span>
        <div>
          <p className="card-title">{title}</p>
          {children && <p className="login-prompt__text">{children}</p>}
        </div>
      </div>
      <div className="login-prompt__actions">
        <Link to="/signin" state={state} className="button-primary">
          Log in
        </Link>
        <Link to="/signup" state={state} className="login-prompt__sign-up-link">
          Sign up
        </Link>
      </div>
    </section>
  );
};

export default LoginPrompt;
