"use client";

import React, { useState } from "react";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import MobileNavbar from "../../components/MobileNavbar";
import { API_BASE } from "../../utils/api";

export default function TrackOrderPage() {
  const [orderNumber, setOrderNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<any | null>(null);
  const [error, setError] = useState("");

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = orderNumber.trim();
    if (!cleaned) {
      setError("Please enter your Order Number (e.g. GG-1001).");
      return;
    }
    setLoading(true);
    setError("");
    setOrder(null);
    try {
      const res = await fetch(`${API_BASE}/orders/track/${encodeURIComponent(cleaned)}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data || data.error) {
        setError(data?.error || "Order not found. Please check your Order Number.");
      } else {
        setOrder(data.order || data);
      }
    } catch {
      setError("Unable to reach tracking server right now. Please try again shortly.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Header />
      <main className="container" style={{ padding: "40px 20px 80px 20px", maxWidth: "760px", margin: "0 auto", minHeight: "60vh" }}>
        <div style={{ backgroundColor: "#ffffff", borderRadius: "16px", border: "1px solid #e2e8f0", padding: "32px", boxShadow: "0 4px 20px rgba(0,0,0,0.04)" }}>
          <h1 style={{ fontSize: "24px", fontWeight: "900", color: "#0f172a", margin: "0 0 8px 0" }}>
            Track Your Order
          </h1>
          <p style={{ fontSize: "13.5px", color: "#64748b", margin: "0 0 24px 0" }}>
            Enter your GlowGoodly Order Number to check real-time status and courier updates.
          </p>

          <form onSubmit={handleTrack} style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <input
              type="text"
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              placeholder="e.g. GG-1001"
              style={{ flex: 1, minWidth: "220px", padding: "12px 14px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px" }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "12px 24px", borderRadius: "8px", fontWeight: "800", cursor: loading ? "wait" : "pointer", fontSize: "14px" }}
            >
              {loading ? "Checking..." : "Track Order"}
            </button>
          </form>

          {error && (
            <div style={{ marginTop: "18px", padding: "12px 16px", borderRadius: "8px", backgroundColor: "#fef2f2", border: "1px solid #fca5a5", color: "#b91c1c", fontSize: "13px", fontWeight: "600" }}>
              {error}
            </div>
          )}

          {order && (
            <div style={{ marginTop: "24px", padding: "20px", borderRadius: "12px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <span style={{ fontWeight: "900", fontSize: "16px", color: "#0f172a" }}>
                  Order #{order.orderNumber || order.id}
                </span>
                <span style={{ backgroundColor: "#fdf2f8", color: "#be185d", border: "1px solid #fbcfe8", padding: "4px 12px", borderRadius: "20px", fontSize: "12px", fontWeight: "800" }}>
                  {order.status || "Pending"}
                </span>
              </div>
              <div style={{ fontSize: "13px", color: "#475569" }}>
                <strong>Total:</strong> ৳{order.totalAmount ?? order.total ?? 0} • <strong>Payment:</strong> {order.paymentMethod || "COD"}
              </div>
              {order.courierName && (
                <div style={{ fontSize: "13px", color: "#475569" }}>
                  <strong>Courier:</strong> {order.courierName} {order.trackingCode ? `(Tracking: ${order.trackingCode})` : ""}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
      <Footer />
      <MobileNavbar />
    </>
  );
}
