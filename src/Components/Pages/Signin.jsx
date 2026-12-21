import { API_URL } from "../../config";
import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import AuthShell, { Field, FormMessage, SubmitButton } from "../Common/AuthShell";
import "./Signin.css";

// People can log in with their email, but the menu shows their username.
const usernameFrom = (token) => {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).username;
  } catch {
    return "";
  }
};

const Signin = () => {
  const navigate = useNavigate();
  const { state } = useLocation(); // { from } when a page asked them to log in
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg("");

    try {
      const response = await fetch(
        API_URL + "/auth/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            username,
            password,
          }).toString(),
        }
      );

      const result = await response.json();

      if (response.ok) {
        localStorage.setItem("token", result.access_token);
        localStorage.setItem("token_type", result.token_type);
        localStorage.setItem("username", usernameFrom(result.access_token) || username.trim());

        navigate(state?.from || "/", { replace: Boolean(state?.from) });
      } else {
        setErrorMsg(result.detail || "Invalid username or password.");
      }
    } catch (err) {
      console.error("Login error:", err);
      setErrorMsg("Server not responding. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        state?.from?.startsWith("/appointment/")
          ? "Log in to see this doctor's fee and free times. We'll take you straight back."
          : "Log in to book and manage your appointments."
      }
      footer={
        <>
          New to Health Connect?{" "}
          <Link to="/signup" state={state} className="link-brand">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleLogin} className="signin__form">
        <FormMessage error={errorMsg} />
        <Field label="Username or email" id="username" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} />
        <Field
          label="Password"
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aside={
            <Link to="/forgot-password" className="signin__forgot-link">
              Forgot password?
            </Link>
          }
        />
        <SubmitButton busy={loading} busyText="Logging in…">Log in</SubmitButton>
      </form>
    </AuthShell>
  );
};

export default Signin;
