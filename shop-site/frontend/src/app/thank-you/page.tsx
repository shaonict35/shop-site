"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import MobileNavbar from "../../components/MobileNavbar";
import GlowLoader from "../../components/GlowLoader";
import { API_BASE } from "../../utils/api";

function ThankYouContent() {
  const searchParams = useSearchParams();
  const rawOrderNumber = searchParams.get("orderNumber") || "6998372";
  const totalParam = searchParams.get("total") || "228.00";
  const ENABLE_BKASH_CHECKOUT = false;
  const rawPaymentMethod = (searchParams.get("paymentMethod") || "cod").toLowerCase();
  const paymentStatus = searchParams.get("payment");
  const callbackStatus = searchParams.get("status");
  const queryTrxId = searchParams.get("trxId");
  const bkashUrlFromQuery = searchParams.get("bkashURL");

  // Verified Order Receipt State loaded from Database
  const [serverReceipt, setServerReceipt] = useState<any>(null);
  const [isLoadingReceipt, setIsLoadingReceipt] = useState<boolean>(true);

  // Retrieve cryptographically secure guest token strictly from secure session storage
  const [orderToken] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("gg_order_token_" + rawOrderNumber) || "";
    }
    return "";
  });

  const [customerPhone] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("gg_last_order_phone") || localStorage.getItem("gg_checkout_phone") || "";
    }
    return "";
  });

  const [orderStatus, setOrderStatus] = useState<string>(() => {
    if (callbackStatus === "success" || callbackStatus === "completed") return "processing";
    if (paymentStatus === "cancelled" || callbackStatus === "cancelled") return "pending";
    return "pending";
  });

  const [isPaying, setIsPaying] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showQrModal, setShowQrModal] = useState(false);

  // 1. Fetch Authoritative Database Receipt via secure header authorization
  useEffect(() => {
    let isSubscribed = true;
    if (!rawOrderNumber) return;

    const headers: Record<string, string> = {};
    if (orderToken) headers["x-order-token"] = orderToken;
    if (typeof window !== "undefined") {
      const jwtToken = localStorage.getItem("token") || sessionStorage.getItem("token");
      if (jwtToken) headers["Authorization"] = `Bearer ${jwtToken}`;
    }

    fetch(`${API_BASE}/orders/receipt/${encodeURIComponent(rawOrderNumber)}`, {
      headers
    })
      .then(res => {
        if (!res.ok) throw new Error("Order not found or unauthorized");
        return res.json();
      })
      .then(data => {
        if (isSubscribed && data?.orderNumber) {
          setServerReceipt(data);
          if (data.orderStatus) {
            setOrderStatus(data.orderStatus.toLowerCase());
          }
        }
      })
      .catch(err => {
        console.warn("[Receipt Fetch] Using fallback URL parameters:", err.message);
      })
      .finally(() => {
        if (isSubscribed) setIsLoadingReceipt(false);
      });

    return () => { isSubscribed = false; };
  }, [rawOrderNumber, orderToken, customerPhone]);

  // Derive Display Values (Authoritative Server Database values prioritized over URL query params)
  const displayOrderNum = serverReceipt?.orderNumber 
    ? String(serverReceipt.orderNumber).replace(/^GG-/, "") 
    : rawOrderNumber.replace(/^GG-/, "");

  const displayTotal = serverReceipt?.total != null
    ? Number(serverReceipt.total).toFixed(2)
    : (parseFloat(totalParam) || 0).toFixed(2);

  const activeMethodStr = (serverReceipt?.paymentMethod || rawPaymentMethod).toLowerCase();
  const isBkash = activeMethodStr.includes("bkash");
  const isQr = activeMethodStr.includes("qr") || activeMethodStr.includes("bangla");
  const isCod = !isBkash && !isQr;

  let displayPaymentMethod = "bkash";
  if (isCod) displayPaymentMethod = "Cash on delivery";
  else if (isQr) displayPaymentMethod = "Bangla QR";

  const displayDate = serverReceipt?.createdAt
    ? new Date(serverReceipt.createdAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    : new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  const activeTrxId = serverReceipt?.transactionId || queryTrxId || null;
  const isCancelled = orderStatus.toLowerCase() === "cancelled";
  const isPaid = (serverReceipt?.paymentStatus || "").toUpperCase() === "PAID" || callbackStatus === "success" || orderStatus.toLowerCase() === "processing";

  // Meta Pixel Tracking
  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).fbq) {
      const numericVal = parseFloat(displayTotal) || 0;
      console.log(`[Meta Pixel Tracking] Purchase Event Fired: Order #${displayOrderNum}, Value: ${numericVal} BDT`);
      (window as any).fbq("track", "Purchase", {
        value: numericVal,
        currency: "BDT",
        content_type: "product"
      });
    }
  }, [displayOrderNum, displayTotal]);

  // Handle Pay Via bKash
  const handlePayViaBkash = async () => {
    setErrorMessage("");
    if (bkashUrlFromQuery) {
      const decodedUrl = decodeURIComponent(bkashUrlFromQuery);
      if (decodedUrl.startsWith("http://") || decodedUrl.startsWith("https://")) {
        window.location.href = decodedUrl;
        return;
      }
    }

    setIsPaying(true);
    try {
      const res = await fetch(`${API_BASE}/payments/bkash/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parseFloat(displayTotal) || 0,
          orderId: serverReceipt?.orderNumber || rawOrderNumber
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.bkashURL) {
        window.location.href = data.bkashURL;
      } else {
        setErrorMessage(data.error || "Unable to connect to bKash gateway. Please verify server connection.");
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Failed to initiate payment. Please try again.");
    } finally {
      setIsPaying(false);
    }
  };

  // Handle Secure Cancel Order with Cryptographic Token / JWT Verification
  const handleCancelOrder = async () => {
    const confirmed = window.confirm("Are you sure you want to cancel this order?");
    if (!confirmed) return;

    setIsCancelling(true);
    setErrorMessage("");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (orderToken) headers["x-order-token"] = orderToken;
      if (typeof window !== "undefined") {
        const jwtToken = localStorage.getItem("token") || sessionStorage.getItem("token");
        if (jwtToken) headers["Authorization"] = `Bearer ${jwtToken}`;
      }

      const res = await fetch(`${API_BASE}/orders/cancel-customer`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          orderNumber: serverReceipt?.orderNumber || rawOrderNumber,
          guestAccessToken: orderToken
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setOrderStatus("cancelled");
        if (serverReceipt) {
          setServerReceipt({ ...serverReceipt, orderStatus: "Cancelled" });
        }
      } else {
        setErrorMessage(data.error || "Unable to cancel order. Please ensure you are in the session where the order was placed or logged in.");
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Network error while cancelling order.");
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <main style={{ backgroundColor: "#ffffff", minHeight: "65vh", padding: "40px 24px 80px 24px" }}>
      <div style={{ maxWidth: "860px", margin: "0 auto", textAlign: "left" }}>
        
        {/* Shajgoj-Style Order Details Bullet List */}
        <ul
          style={{
            listStyleType: "disc",
            paddingLeft: "24px",
            margin: "0",
            fontSize: "15px",
            lineHeight: "2.1",
            color: "#1a202c",
            fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
          }}
        >
          <li>
            Order number: <strong>{displayOrderNum}</strong>
          </li>
          <li>
            Date: <strong>{displayDate}</strong>
          </li>
          <li>
            Total: <strong>৳ {displayTotal}</strong>
          </li>
          <li>
            Payment method: <strong>{displayPaymentMethod}</strong>
          </li>
          <li>
            Order Status: <strong>{orderStatus}</strong>
          </li>
          {activeTrxId && (
            <li>
              Transaction ID: <strong>{activeTrxId}</strong>
            </li>
          )}
        </ul>

        {/* Dynamic Instructional Subtext */}
        <p
          style={{
            marginTop: "24px",
            marginBottom: "24px",
            fontSize: "15px",
            color: "#2d3748",
            fontWeight: "500",
            fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
          }}
        >
          {isPaid
            ? "Thank you for your order! Your payment has been received and verified."
            : isCancelled
            ? "Thank you for shopping with GlowGoodly. This order has been cancelled upon your request."
            : isBkash
            ? (ENABLE_BKASH_CHECKOUT
                ? "Thank you for your order, please click the button below to pay."
                : "Pay with bKash online gateway is temporarily disabled. Our team will contact you to confirm via Cash on Delivery or Bangla QR.")
            : isQr
            ? (activeTrxId
                ? "Thank you for your order! Your Bangla QR payment reference has been received and is pending verification."
                : "Thank you for your order. Our team will confirm your Bangla QR order shortly.")
            : "Thank you for your order. We have received your order and will contact you shortly to confirm delivery."}
        </p>

        {errorMessage && (
          <div
            style={{
              padding: "10px 14px",
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              borderRadius: "6px",
              color: "#dc2626",
              fontSize: "13px",
              fontWeight: "600",
              marginBottom: "20px"
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Action Buttons Matching Red-Marked Image Exactly */}
        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
          {isBkash && !isPaid && !isCancelled ? (
            <>
              {ENABLE_BKASH_CHECKOUT ? (
                <button
                  type="button"
                  onClick={handlePayViaBkash}
                  disabled={isPaying}
                  style={{
                    backgroundColor: "#f02c69",
                    color: "#ffffff",
                    padding: "13px 30px",
                    borderRadius: "8px",
                    fontWeight: "900",
                    fontSize: "13.5px",
                    letterSpacing: "0.5px",
                    border: "none",
                    cursor: isPaying ? "not-allowed" : "pointer",
                    boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                    textTransform: "uppercase",
                    transition: "all 0.15s ease"
                  }}
                >
                  {isPaying ? "CONNECTING TO BKASH..." : "PAY VIA BKASH"}
                </button>
              ) : (
                <span
                  style={{
                    backgroundColor: "#fff7ed",
                    border: "1px solid #fed7aa",
                    color: "#9a3412",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    fontSize: "12.5px",
                    fontWeight: "700"
                  }}
                >
                  bKash gateway is temporarily paused — use Bangla QR or COD
                </span>
              )}

              {/* CANCEL ORDER button */}
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={isCancelling}
                style={{
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "13px 30px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13.5px",
                  letterSpacing: "0.5px",
                  border: "none",
                  cursor: isCancelling ? "not-allowed" : "pointer",
                  boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                  textTransform: "uppercase",
                  transition: "all 0.15s ease"
                }}
              >
                {isCancelling ? "CANCELLING..." : "CANCEL ORDER"}
              </button>
            </>
          ) : isQr && !isPaid && !isCancelled ? (
            <>
              <Link
                href="/shop"
                style={{
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "13px 30px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13.5px",
                  letterSpacing: "0.5px",
                  textDecoration: "none",
                  boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                  textTransform: "uppercase",
                  display: "inline-block",
                  transition: "all 0.15s ease"
                }}
              >
                CONTINUE SHOPPING
              </Link>

              {/* CANCEL ORDER button */}
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={isCancelling}
                style={{
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "13px 30px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13.5px",
                  letterSpacing: "0.5px",
                  border: "none",
                  cursor: isCancelling ? "not-allowed" : "pointer",
                  boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                  textTransform: "uppercase",
                  transition: "all 0.15s ease"
                }}
              >
                {isCancelling ? "CANCELLING..." : "CANCEL ORDER"}
              </button>
            </>
          ) : !isPaid && !isCancelled ? (
            <>
              {/* CANCEL ORDER button for Cash on Delivery */}
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={isCancelling}
                style={{
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "13px 30px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13.5px",
                  letterSpacing: "0.5px",
                  border: "none",
                  cursor: isCancelling ? "not-allowed" : "pointer",
                  boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                  textTransform: "uppercase",
                  transition: "all 0.15s ease"
                }}
              >
                {isCancelling ? "CANCELLING..." : "CANCEL ORDER"}
              </button>

              <Link
                href="/shop"
                style={{
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "13px 30px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13.5px",
                  letterSpacing: "0.5px",
                  textDecoration: "none",
                  boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                  textTransform: "uppercase",
                  display: "inline-block"
                }}
              >
                CONTINUE SHOPPING
              </Link>
            </>
          ) : (
            <Link
              href="/shop"
              style={{
                backgroundColor: "#f02c69",
                color: "#ffffff",
                padding: "13px 30px",
                borderRadius: "8px",
                fontWeight: "900",
                fontSize: "13.5px",
                letterSpacing: "0.5px",
                textDecoration: "none",
                boxShadow: "0 4px 12px rgba(240, 44, 105, 0.3)",
                textTransform: "uppercase",
                display: "inline-block"
              }}
            >
              CONTINUE SHOPPING
            </Link>
          )}
        </div>

        {/* BANGLA QR PAYMENT MODAL (Displays Official Bangla QR Standee Image) */}
        {showQrModal && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0,0,0,0.7)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 99999,
              padding: "16px"
            }}
          >
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "14px",
                maxWidth: "420px",
                width: "100%",
                padding: "24px",
                textAlign: "center",
                boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
                position: "relative"
              }}
            >
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                style={{
                  position: "absolute",
                  right: "14px",
                  top: "14px",
                  background: "#f1f5f9",
                  border: "none",
                  borderRadius: "50%",
                  width: "30px",
                  height: "30px",
                  fontSize: "16px",
                  fontWeight: "bold",
                  cursor: "pointer",
                  color: "#64748b"
                }}
              >
                ✕
              </button>

              <h3 style={{ margin: "0 0 6px 0", fontSize: "17px", fontWeight: "900", color: "#1e293b" }}>
                Scan to Pay with bKash / Bangla QR
              </h3>
              <p style={{ margin: "0 0 16px 0", fontSize: "12.5px", color: "#64748b" }}>
                Total Bill: <strong style={{ color: "#e63b7a" }}>৳ {displayTotal} BDT</strong>
              </p>

              {/* Exact Bangla QR Standee Image */}
              <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
                <img
                  src="/images/payments/bangla-qr-merchant.png?v=bangla_qr_v4"
                  alt="Official bKash Bangla QR Standee 01609013011"
                  style={{
                    width: "240px",
                    maxWidth: "100%",
                    height: "auto",
                    borderRadius: "8px",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                    display: "block"
                  }}
                />
              </div>

              <div style={{ backgroundColor: "#f8fafc", padding: "10px 14px", borderRadius: "8px", fontSize: "12px", color: "#334155", textAlign: "left", marginBottom: "16px" }}>
                <div>1. Open your <strong>bKash</strong>, <strong>Nagad</strong>, or any Bank App.</div>
                <div>2. Tap <strong>QR Scan</strong> and scan the code above.</div>
                <div>3. Enter Amount <strong>৳ {displayTotal}</strong> and complete payment to <strong>01609013011</strong>.</div>
              </div>

              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                style={{
                  width: "100%",
                  backgroundColor: "#f02c69",
                  color: "#ffffff",
                  padding: "11px",
                  borderRadius: "8px",
                  fontWeight: "900",
                  fontSize: "13px",
                  border: "none",
                  cursor: "pointer",
                  letterSpacing: "0.5px",
                  textTransform: "uppercase"
                }}
              >
                I HAVE COMPLETED PAYMENT
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function ThankYouPage() {
  return (
    <>
      <Header />
      <Suspense fallback={
        <GlowLoader fullScreen text="Finalizing Order Summary..." subtext="Accessing your verified luxury order receipt" />
      }>
        <ThankYouContent />
      </Suspense>
      <Footer />
      <MobileNavbar />
    </>
  );
}
