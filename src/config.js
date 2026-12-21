// Backend address, from VITE_API_URL (see .env.example). Only local development has a default;
// vite.config.js stops a production build that doesn't set it.
export const API_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:8000" : "")).replace(/\/+$/, "");

// The login, for requests that work without one but return more with it.
export const authHeader = () => {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `Bearer ${token}` } : {};
};
