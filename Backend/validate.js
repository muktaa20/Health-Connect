// Shared input rules. The frontend's src/validation.js mirrors these messages.

// Letters (any language), spaces, and . ' - — at least two letters.
const NAME_RE = /^[\p{L}][\p{L}\p{M} .'’-]*$/u;
export function nameError(v, label = "Name") {
  const s = String(v ?? "").trim();
  if (!s) return `${label} is required.`;
  if (s.length > 100) return `${label} can be up to 100 characters.`;
  if (!NAME_RE.test(s) || (s.match(/\p{L}/gu) || []).length < 2)
    return `${label} can only contain letters, spaces, dots, apostrophes and hyphens.`;
  return "";
}

// Optional + then 10 to 15 digits; spaces and dashes are allowed between them.
export function phoneError(v, { required = false } = {}) {
  const s = String(v ?? "").trim();
  if (!s) return required ? "Phone number is required." : "";
  if (!/^\+?[\d\s-]+$/.test(s)) return "Phone number can only contain digits, spaces, dashes and a leading +.";
  const digits = s.replace(/\D/g, "").length;
  if (digits < 10 || digits > 15) return "Enter a valid phone number (10 to 15 digits).";
  return "";
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function emailError(v) {
  const s = String(v ?? "").trim();
  if (!s) return "Email is required.";
  if (s.length > 254 || !EMAIL_RE.test(s)) return "Enter a valid email address.";
  return "";
}

// For new passwords only; existing logins are never re-checked.
export function passwordError(v) {
  if (typeof v !== "string" || !v) return "Password is required.";
  if (v.length < 8) return "Password must be at least 8 characters.";
  if (Buffer.byteLength(v) > 72) return "Password can be up to 72 characters.";
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return "Password must include at least one letter and one number.";
  return "";
}

// Whole rupees, 0 to 1,00,000.
export function feeError(v) {
  if (v === "" || v === null || v === undefined || typeof v === "boolean") return "Fee is required.";
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) return "Fee must be a whole number from 0 to 100000.";
  return "";
}

// A real calendar date in YYYY-MM-DD.
export function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const [y, m, d] = String(s).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && y >= 1900 && y <= 2100;
}
