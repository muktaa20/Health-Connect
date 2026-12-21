import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { API_URL } from "../../config";
import AuthShell, { Field, FormMessage, SubmitButton } from "../Common/AuthShell";
import { emailError, passwordError, PASSWORD_HINT } from "../../validation";
import "./ForgotPassword.css";

// Step 1: enter email to get a reset code. Step 2: enter the code and a new password.
const ForgotPassword = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const post = async (path, body) => {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "Something went wrong. Please try again.");
    return data;
  };

  const requestCode = async (e) => {
    e?.preventDefault();
    if (emailError(email)) return setError(emailError(email));
    setLoading(true);
    setError("");
    try {
      const data = await post("/auth/forgot-password", { email });
      setInfo(data.message);
      setStep(2);
    } catch (err) {
      setError(err.message === "Failed to fetch" ? "Server not responding. Please try again." : err.message);
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (e) => {
    e.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from the email.");
    if (passwordError(password)) return setError(passwordError(password));
    if (password !== confirm) return setError("Passwords do not match.");
    setLoading(true);
    try {
      await post("/auth/reset-password", { email, code, new_password: password });
      setInfo("Password reset! Taking you to log in...");
      setTimeout(() => navigate("/signin"), 1200);
    } catch (err) {
      setError(err.message === "Failed to fetch" ? "Server not responding. Please try again." : err.message);
    } finally {
      setLoading(false);
    }
  };

  const alertBox = <FormMessage error={error} info={info} />;

  return (
    <AuthShell
      title="Reset your password"
      subtitle={step === 1 ? "Enter the email you signed up with and we'll send you a code." : `Enter the code we sent to ${email} and choose a new password.`}
      footer={
        <>
          Remembered it?{" "}
          <Link to="/signin" className="link-brand">
            Log in
          </Link>
        </>
      }
    >
      {step === 1 ? (
        <form onSubmit={requestCode} className="forgot-password__form">
          {alertBox}
          <Field label="Email" id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <SubmitButton busy={loading} busyText="Sending…">Send reset code</SubmitButton>
        </form>
      ) : (
        <form onSubmit={resetPassword} className="forgot-password__form">
          {alertBox}
          <Field label="6-digit code" id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <Field label="New password" id="new-password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} title={PASSWORD_HINT} value={password} onChange={(e) => setPassword(e.target.value)} hint={PASSWORD_HINT} />
          <Field label="Confirm new password" id="confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <SubmitButton busy={loading} busyText="Resetting…">Reset password</SubmitButton>
          <p className="form-note">
            Didn't get a code?{" "}
            <button type="button" onClick={requestCode} disabled={loading} className="link-brand">
              Send again
            </button>
            {" · "}
            <button type="button" onClick={() => { setStep(1); setError(""); setInfo(""); }} className="link-brand">
              Change email
            </button>
          </p>
        </form>
      )}
    </AuthShell>
  );
};

export default ForgotPassword;
