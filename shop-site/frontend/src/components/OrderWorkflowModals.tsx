"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, FileText, X } from "lucide-react";

interface OrderNoteModalProps {
  order: any | null;
  onClose: () => void;
  onSubmitNote: (orderId: string, note: string, isCustomerVisible: boolean) => Promise<{ ok: boolean; error?: string }>;
}

export function OrderNoteModal({ order, onClose, onSubmitNote }: OrderNoteModalProps) {
  const [noteText, setNoteText] = useState("");
  const [isCustomerVisible, setIsCustomerVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (order) {
      setNoteText("");
      setIsCustomerVisible(false);
      setErrMsg("");
      setSubmitting(false);
    }
  }, [order]);

  if (!order) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) {
      setErrMsg("Please enter note details before saving.");
      return;
    }
    setSubmitting(true);
    setErrMsg("");
    const res = await onSubmitNote(order.id, noteText.trim(), isCustomerVisible);
    setSubmitting(false);
    if (res.ok) {
      onClose();
    } else {
      setErrMsg(res.error || "Failed to save note.");
    }
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10050,
        padding: "16px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Add Order Note"
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "14px",
          width: "100%",
          maxWidth: "460px",
          overflow: "hidden",
          boxShadow: "0 20px 45px rgba(0,0,0,0.25)",
          border: "1px solid #e2e8f0",
        }}
      >
        <div
          style={{
            backgroundColor: "#0f172a",
            color: "#ffffff",
            padding: "14px 18px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: "800", fontSize: "15px" }}>
            <FileText size={17} />
            <span>Add Note — Order #{order.orderNumber}</span>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            style={{ background: "none", border: "none", color: "#cbd5e1", cursor: "pointer" }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "14px" }}>
          {errMsg && (
            <div style={{ backgroundColor: "#fee2e2", color: "#991b1b", padding: "8px 12px", borderRadius: "8px", fontSize: "12.5px", fontWeight: "700" }}>
              ⚠️ {errMsg}
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
              Note Visibility
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setIsCustomerVisible(false)}
                style={{
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: !isCustomerVisible ? "2px solid #0f172a" : "1px solid #cbd5e1",
                  backgroundColor: !isCustomerVisible ? "#f1f5f9" : "#ffffff",
                  color: "#0f172a",
                  fontSize: "12px",
                  fontWeight: "800",
                  cursor: "pointer",
                }}
              >
                🔒 Internal Admin Note
              </button>
              <button
                type="button"
                onClick={() => setIsCustomerVisible(true)}
                style={{
                  padding: "8px 10px",
                  borderRadius: "8px",
                  border: isCustomerVisible ? "2px solid #e63b7a" : "1px solid #cbd5e1",
                  backgroundColor: isCustomerVisible ? "#fff0f5" : "#ffffff",
                  color: isCustomerVisible ? "#be185d" : "#334155",
                  fontSize: "12px",
                  fontWeight: "800",
                  cursor: "pointer",
                }}
              >
                👁 Customer Update
              </button>
            </div>
            <p style={{ margin: "6px 0 0 0", fontSize: "11px", color: "#64748b" }}>
              {isCustomerVisible
                ? "Customers will immediately see this message in their My Account dashboard & notifications."
                : "Private staff note stored only inside Admin order history (never exposed to customers)."}
            </p>
          </div>

          <div>
            <label style={{ display: "block", fontSize: "12px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
              Note Message *
            </label>
            <textarea
              rows={3}
              required
              placeholder={isCustomerVisible ? "e.g. Gift wrapping included per your request..." : "e.g. Verified shade confirmation on phone..."}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: "8px",
                border: "1.5px solid #cbd5e1",
                fontSize: "13px",
                outline: "none",
                resize: "vertical",
              }}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              style={{ padding: "9px 16px", borderRadius: "8px", border: "1px solid #cbd5e1", backgroundColor: "#f1f5f9", color: "#334155", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !noteText.trim()}
              style={{
                padding: "9px 18px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: submitting || !noteText.trim() ? "#94a3b8" : isCustomerVisible ? "#e63b7a" : "#0f172a",
                color: "#ffffff",
                fontWeight: "800",
                fontSize: "13px",
                cursor: submitting || !noteText.trim() ? "not-allowed" : "pointer",
              }}
            >
              {submitting ? "Saving..." : isCustomerVisible ? "Send Customer Note" : "Save Admin Note"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface OrderCancelConfirmModalProps {
  order: any | null;
  onClose: () => void;
  onConfirmCancel: (orderId: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
}

export function OrderCancelConfirmModal({ order, onClose, onConfirmCancel }: OrderCancelConfirmModalProps) {
  const [reason, setReason] = useState("Cancelled by admin upon customer confirmation review");
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (order) {
      setReason("Cancelled by admin upon customer confirmation review");
      setErrMsg("");
      setSubmitting(false);
    }
  }, [order]);

  if (!order) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    setErrMsg("");
    const res = await onConfirmCancel(order.id, reason.trim() || "Cancelled by Admin");
    setSubmitting(false);
    if (res.ok) {
      onClose();
    } else {
      setErrMsg(res.error || "Failed to cancel order.");
    }
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10055,
        padding: "16px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-label="Confirm Order Cancellation"
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "14px",
          width: "100%",
          maxWidth: "430px",
          overflow: "hidden",
          boxShadow: "0 20px 45px rgba(0,0,0,0.28)",
          border: "1px solid #fecaca",
        }}
      >
        <div style={{ backgroundColor: "#dc2626", color: "#ffffff", padding: "14px 18px", display: "flex", alignItems: "center", gap: "8px", fontWeight: "900", fontSize: "15px" }}>
          <AlertTriangle size={18} />
          <span>Confirm Order Cancellation</span>
        </div>

        <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <p style={{ margin: 0, fontSize: "13.5px", color: "#1e293b", lineHeight: "1.5" }}>
            Are you sure you want to cancel Order <strong>#{order.orderNumber}</strong> for{" "}
            <strong>{order.customerName || "Customer"}</strong> (Tk {order.totalAmount || order.total || 0})?
          </p>
          <p style={{ margin: 0, fontSize: "12px", color: "#64748b", backgroundColor: "#fff1f2", padding: "8px 10px", borderRadius: "6px", border: "1px solid #fecdd3" }}>
            Product inventory stock will be restored atomically and the customer account status will update to Cancelled.
          </p>

          {errMsg && (
            <div style={{ backgroundColor: "#fee2e2", color: "#991b1b", padding: "8px 10px", borderRadius: "6px", fontSize: "12px", fontWeight: "700" }}>
              ⚠️ {errMsg}
            </div>
          )}

          <div>
            <label style={{ display: "block", fontSize: "11.5px", fontWeight: "800", color: "#475569", marginBottom: "4px" }}>
              Cancellation Reason
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "12.5px" }}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              style={{ padding: "9px 16px", borderRadius: "8px", border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", color: "#334155", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}
            >
              Keep Order
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={submitting}
              style={{
                padding: "9px 18px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: submitting ? "#fca5a5" : "#dc2626",
                color: "#ffffff",
                fontWeight: "800",
                fontSize: "13px",
                cursor: submitting ? "wait" : "pointer",
              }}
            >
              {submitting ? "Cancelling..." : "Yes, Cancel Order"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
