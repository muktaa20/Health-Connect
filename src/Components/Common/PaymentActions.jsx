import React, { useState } from "react";
import { API_URL } from "../../config";
import { toast } from "react-toastify";
import { formatPaise, failedRefund } from "./razorpay";
import "./PaymentActions.css";

const LABEL = {
  paid: "Paid",
  pending: "Awaiting payment",
  unpaid: "Pay at clinic",
  refunded: "Refunded",
  partially_refunded: "Part refunded",
  expired: "Expired",
  cancelled: "No charge",
};
const STYLE = {
  paid: "payment-actions__badge--paid",
  pending: "payment-actions__badge--pending",
  unpaid: "payment-actions__badge--unpaid",
  refunded: "payment-actions__badge--refunded",
  partially_refunded: "payment-actions__badge--refunded",
};

const refunded = (p) => (p.refunds || []).filter((r) => r.status !== "failed").reduce((s, r) => s + r.amount, 0);

// Payment status for one appointment, plus staff actions:
// "Mark paid" for pay-at-clinic visits, and (admins only) "Refund" for online payments.
// `basePath` is "/admin" or "/doctor"; `onChange` gets the updated appointment.
const PaymentActions = ({ appointment, basePath, canRefund = false, onChange }) => {
  const [busy, setBusy] = useState(false);
  const [marking, setMarking] = useState(false);
  const p = appointment.payment;
  const failed = failedRefund(p);
  if (!p || p.method === "free") return <span className="tiny-faint">Free</span>;

  const call = async (path, body, success) => {
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}${basePath}/appointments/${appointment.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail);
      toast.success(success);
      setMarking(false);
      onChange?.(data);
    } catch (e) {
      toast.error(e.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const refund = () => {
    const left = (p.amount - refunded(p)) / 100;
    const start = Math.min(left, failed ? failed.amount / 100 : left); // retry what failed
    const input = window.prompt(`Refund how much? Up to ₹${left}. ${failed ? "This is the refund that failed." : "Leave as is for the full amount left."}`, String(start));
    if (input == null) return;
    const amount = Number(input);
    if (!(amount > 0) || amount > left) return toast.error(`Enter an amount between ₹1 and ₹${left}.`);
    call("refund", { amount: amount === left ? undefined : amount }, "Refund started");
  };

  const canMark = p.method === "clinic" && p.status === "unpaid" && appointment.status !== "cancelled";
  const canRefundNow = canRefund && p.method === "online" && ["paid", "partially_refunded"].includes(p.status);

  return (
    <div className="payment-actions__payment">
      <span className={`payment-actions__badge ${STYLE[p.status] || "payment-actions__badge--other"}`}>
        {LABEL[p.status] || p.status} · {formatPaise(p.amount)}
      </span>
      <div className="payment-actions__method">
        {p.method === "online" ? "Online" : `Clinic${p.clinic_method ? ` (${p.clinic_method.toUpperCase()})` : ""}`}
        {refunded(p) > 0 && ` · ${formatPaise(refunded(p))} back`}
      </div>
      {failed && (
        <div className="payment-actions__refund-note" title={failed.error}>
          Refund of {formatPaise(failed.amount)} failed
        </div>
      )}
      <div className="payment-actions__actions">
        {canMark &&
          (marking ? (
            <span className="payment-actions__method-choices">
              {["cash", "upi", "card"].map((m) => (
                <button key={m} disabled={busy} onClick={() => call("mark-paid", { method: m }, "Marked as paid")} className="payment-actions__method-button">
                  {m}
                </button>
              ))}
              <button onClick={() => setMarking(false)} className="payment-actions__close-button" aria-label="Close">×</button>
            </span>
          ) : (
            <button onClick={() => setMarking(true)} className="payment-actions__mark-paid-button">Mark paid</button>
          ))}
        {canRefundNow && (
          <button disabled={busy} onClick={refund} className="payment-actions__refund-button">
            {busy ? "Refunding..." : failed ? "Retry refund" : "Refund"}
          </button>
        )}
      </div>
    </div>
  );
};

export default PaymentActions;
