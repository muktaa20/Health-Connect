import { API_URL } from "../../config";
import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import AuthShell, { Field, FormMessage, SubmitButton } from "../Common/AuthShell";
import { nameError, usernameError, emailError, passwordError, firstError, PASSWORD_HINT } from "../../validation";
import "./Signup.css";

const Signup = () => {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showOTPForm, setShowOTPForm] = useState(false);
  const [otp, setOtp] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [cooldown, setCooldown] = useState(0); // seconds until "Resend code" is allowed

  const navigate = useNavigate();
  const { state } = useLocation(); // { from }, passed on to the login page

  // Start the 60-second wait when the code form opens, then count down.
  useEffect(() => {
    if (showOTPForm) setCooldown(60);
  }, [showOTPForm]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async () => {
    setErrorMsg("");
    setInfoMsg("");
    try {
      const res = await fetch(`${API_URL}/auth/resend-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const text = await res.text();
      if (!res.ok) return setErrorMsg(text || "Could not resend the code.");
      setOtp("");
      setInfoMsg(text);
      setCooldown(60);
    } catch {
      setErrorMsg("Network error. Please try again.");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    const problem = firstError(nameError(name, "Full name"), usernameError(username), emailError(email), passwordError(password));
    if (problem) return setErrorMsg(problem);
    setLoading(true);

    try {
      const response = await fetch(
        API_URL + "/auth/signup",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            username,
            email,
            password,
          }),
        }
      );

      const resultText = await response.text();

      if (response.ok) {
        console.log("Signup Successful:", resultText);
        setShowOTPForm(true);
      } else {
        setErrorMsg(resultText || "Signup failed. Try again.");
      }
    } catch (err) {
      console.error(err);
      setErrorMsg("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg("");

    try {
      const response = await fetch(
        API_URL + "/auth/verify-email",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            verification_code: otp,
          }),
        }
      );

      if (response.ok) {
        setInfoMsg("Email verified! Taking you to log in...");
        setTimeout(() => navigate("/signin", { state }), 1200);
      } else {
        const text = await response.text();
        setErrorMsg(text || "Invalid OTP. Try again.");
      }
    } catch (err) {
      console.error(err);
      setErrorMsg("Server error while verifying OTP.");
    } finally {
      setLoading(false);
    }
  };

  const alertBox = <FormMessage error={errorMsg} info={infoMsg} />;

  return (
    <AuthShell
      title={showOTPForm ? "Check your email" : "Create your account"}
      subtitle={showOTPForm ? `We sent a 6-digit code to ${email}. Enter it below to verify your email.` : "It takes less than a minute. Free for patients."}
      footer={
        !showOTPForm && (
          <>
            Already have an account?{" "}
            <Link to="/signin" state={state} className="link-brand">
              Log in
            </Link>
          </>
        )
      }
    >
      {!showOTPForm ? (
        <form onSubmit={handleSubmit} className="signup__form">
          {alertBox}
          <Field label="Full name" id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Username" id="username" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} hint="You'll use this to log in." />
          <Field label="Email" id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Field label="Password" id="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} title={PASSWORD_HINT} value={password} onChange={(e) => setPassword(e.target.value)} hint={PASSWORD_HINT} />
          <SubmitButton busy={loading} busyText="Creating account…">Create account</SubmitButton>
          <p className="signup__terms">By creating an account you agree to our terms and privacy policy.</p>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="signup__form">
          {alertBox}
          <div>
            <label htmlFor="otp" className="signup__code-label">Verification code</label>
            <input
              id="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              className="signup__code-input"
            />
          </div>
          <SubmitButton busy={loading} disabled={otp.length < 6} busyText="Verifying…">Verify email</SubmitButton>
          <p className="signup__resend">
            Didn't get the code? Check spam, or{" "}
            {cooldown > 0 ? (
              <span className="text-faint">resend in {cooldown}s</span>
            ) : (
              <button type="button" onClick={handleResend} className="link-brand">
                resend it
              </button>
            )}
          </p>
        </form>
      )}
    </AuthShell>
  );
};

export default Signup;
