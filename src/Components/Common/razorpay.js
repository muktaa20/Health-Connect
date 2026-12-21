import { API_URL } from "../../config";

let scriptPromise;
const loadScript = () => {
  if (window.Razorpay) return Promise.resolve();
  scriptPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = resolve;
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
};

export const formatPaise = (p) => `₹${((p || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// Tells the patient how a payment ended. If the hold ran out first, the slot is gone and the money goes back.
export function paymentToast(toast, appointment) {
  if (appointment.status === "booked") toast.success("Payment received. Your appointment is confirmed!", { autoClose: 2000 });
  else toast.error("Your payment came after the time ran out, so the slot was released and you aren't booked. We're refunding you in full.", { autoClose: 10000 });
}

// The latest refund, if it failed and hasn't been sent again since.
export const failedRefund = (p) => {
  const last = p?.refunds?.at(-1);
  return last?.status === "failed" ? last : null;
};

// Opens Razorpay Checkout for a booking and confirms the payment with our server.
// Resolves with the updated appointment, or null if the patient closed the window.
export async function payWithRazorpay(checkout, appointmentId) {
  await loadScript();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: checkout.key,
      order_id: checkout.order_id,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      prefill: checkout.prefill,
      theme: { color: "#ef4444" },
      modal: { ondismiss: () => resolve(null) },
      handler: async (resp) => {
        try {
          const res = await fetch(`${API_URL}/payments/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
            body: JSON.stringify({ appointment_id: appointmentId, ...resp }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.detail);
          resolve(data);
        } catch (e) {
          reject(e);
        }
      },
    });
    rzp.on("payment.failed", () => {}); // Razorpay shows the error and lets the patient retry in the same window
    rzp.open();
  });
}

// Pay for an existing booking that's still waiting for payment.
export async function payForAppointment(appointmentId) {
  const res = await fetch(`${API_URL}/appointments/${appointmentId}/pay`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail);
  return payWithRazorpay(data, appointmentId);
}
