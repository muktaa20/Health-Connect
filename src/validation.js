// Form rules shared by every page. They match Backend/validate.js, so the
// browser catches mistakes first and the server enforces the same rules.

const NAME_RE = /^[\p{L}][\p{L}\p{M} .'’-]*$/u;
export function nameError(v, label = "Name") {
  const s = String(v ?? "").trim();
  if (!s) return `${label} is required.`;
  if (s.length > 100) return `${label} can be up to 100 characters.`;
  if (!NAME_RE.test(s) || (s.match(/\p{L}/gu) || []).length < 2)
    return `${label} can only contain letters, spaces, dots, apostrophes and hyphens.`;
  return "";
}

export function phoneError(v, { required = false } = {}) {
  const s = String(v ?? "").trim();
  if (!s) return required ? "Phone number is required." : "";
  if (!/^\+?[\d\s-]+$/.test(s)) return "Phone number can only contain digits, spaces, dashes and a leading +.";
  const digits = s.replace(/\D/g, "").length;
  if (digits < 10 || digits > 15) return "Enter a valid phone number (10 to 15 digits).";
  return "";
}

export function emailError(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Email is required.";
  if (s.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return "Enter a valid email address.";
  return "";
}

export function usernameError(v) {
  if (!/^[a-zA-Z0-9_.]{3,30}$/.test(String(v ?? "").trim()))
    return "Username must be 3-30 characters: letters, numbers, dots or underscores.";
  return "";
}

export function passwordError(v) {
  if (!v) return "Password is required.";
  if (v.length < 8) return "Password must be at least 8 characters.";
  if (new TextEncoder().encode(v).length > 72) return "Password can be up to 72 characters.";
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return "Password must include at least one letter and one number.";
  return "";
}
export const PASSWORD_HINT = "At least 8 characters, with a letter and a number.";

export function feeError(v) {
  if (v === "" || v === null || v === undefined) return "Fee is required.";
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) return "Fee must be a whole number from 0 to 100000.";
  return "";
}

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const today = todayStr;

export function pastDateError(v, label = "Date of birth") {
  if (!v) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < "1900-01-01") return `Enter a valid ${label.toLowerCase()}.`;
  if (v > todayStr()) return `${label} can't be in the future.`;
  return "";
}

export function futureDateError(v, label = "Date") {
  if (!v) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v > "2100-12-31") return `Enter a valid ${label.toLowerCase()}.`;
  if (v < todayStr()) return `${label} can't be in the past.`;
  return "";
}

// First error among [message, ...] pairs, or "".
export const firstError = (...errs) => errs.find(Boolean) || "";
