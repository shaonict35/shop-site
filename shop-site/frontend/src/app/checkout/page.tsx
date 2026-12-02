"use client";

import React, { useState } from "react";
import Header from "../../components/Header";
import MobileNavbar from "../../components/MobileNavbar";
import Footer from "../../components/Footer";
import { useApp } from "../../context/AppContext";
import { trackInitiateCheckout } from "../../utils/pixel";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CreditCard, Truck, ShieldCheck, ArrowRight, Smartphone, AlertTriangle } from "lucide-react";
import { API_BASE, fetchWithCache } from "../../utils/api";

export default function CheckoutPage() {
  const router = useRouter();
  const {
    cart,
    clearCart,
    user,
    token,
    checkoutAddress,
    setCheckoutAddress,
    checkoutPhone,
    setCheckoutPhone,
    checkoutName,
    setCheckoutName,
  } = useApp();

  const [email, setEmail] = useState(user?.email || "");
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "BANGLA_QR" | "BKASH_GATEWAY">("COD");

  // Temporary Payment Gateway Toggle (bKash gateway code preserved, set to true to re-enable)
  const ENABLE_BKASH_CHECKOUT = false;
  const [banglaQrSender, setBanglaQrSender] = useState("");
  const [banglaQrTrxId, setBanglaQrTrxId] = useState("");
  const [idempotencyKey] = useState(() => "order-idem-" + Date.now() + "-" + Math.random().toString(36).substring(2, 9));

  // Dynamic pages configuration
  const [pagesConfig, setPagesConfig] = useState<any>({
    insideDhakaCharge: 70,
    subAreaCharge: 100,
    outsideDhakaCharge: 130,
    autoDiscountEnabled: true,
    discountStepAmount: 50,
    discountPerCartAmount: 500,
    deliveryNote: "২৪ থেকে ৪৮ ঘণ্টার মধ্যে ডেলিভারি"
  });

  React.useEffect(() => {
    fetchWithCache(`${API_BASE}/settings/pages-config`)
      .then((data: any) => {
        if (data && data.checkoutPage) {
          setPagesConfig((prev: any) => ({ ...prev, ...data.checkoutPage }));
        }
      })
      .catch(() => {});
  }, []);

  // Listen for bKash return statuses in URL query parameters
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const paymentStatus = params.get("payment");
      const msg = params.get("message");
      if (paymentStatus === "cancelled") {
        setErrorMsg("bKash payment was cancelled. You may try again or select Cash on Delivery / Bangla QR.");
      } else if (paymentStatus === "failed") {
        setErrorMsg(msg || "bKash payment was declined or could not be completed. Please try again.");
      } else if (paymentStatus === "mismatch") {
        setErrorMsg("Payment amount mismatch detected. Please contact GlowGoodly support.");
      } else if (paymentStatus === "error") {
        setErrorMsg(msg || "An error occurred during bKash payment verification.");
      }
    }
  }, []);

  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponMessage, setCouponMessage] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const cartSubtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const insideCharge = Number(pagesConfig?.insideDhakaCharge ?? 70);
  const subCharge = Number(pagesConfig?.subAreaCharge ?? 100);
  const outsideCharge = Number(pagesConfig?.outsideDhakaCharge ?? 130);

  const getDeliveryDetails = () => {
    // 100% Automated detection from customer delivery address text (no manual radio required)
    const text = (checkoutAddress || "").toLowerCase().trim();
    if (!text) return { zone: "Inside Dhaka City", charge: insideCharge };

    const subKeywords = [
      "savar", "keraniganj", "gazipur", "narayanganj", "tongi", "dhamrai", "ashulia",
      "সাভার", "কেরানীগঞ্জ", "গাজীপুর", "নারায়ণগঞ্জ", "টঙ্গী", "ধামরাই", "আশুলিয়া"
    ];
    if (subKeywords.some(k => text.includes(k))) {
      return { zone: "Sub Area (Keraniganj, Savar, Gazipur, Narayanganj)", charge: subCharge };
    }

    // Disambiguate Dhaka street names that include district words (e.g. "Chittagong Road, Jatrabari", "Sylhet Road")
    const normalizedText = text.replace(/chittagong\s*road|ctg\s*road|sylhet\s*road|barisal\s*building/g, "dhaka_local_street");

    const outsideKeywords = [
      "chittagong", "chattogram", "ctg", "sylhet", "rajshahi", "khulna", "barisal", "rangpur", "mymensingh", "comilla", "cumilla",
      "noakhali", "feni", "bogra", "bogura", "pabna", "jessore", "jashore", "cox's bazar", "coxsbazar", "tangail", "faridpur",
      "kushtia", "dinajpur", "jamalpur", "shariatpur", "madaripur", "gopalganj", "chandpur", "lakshmipur",
      "brahmanbaria", "kishoreganj", "netrokona", "sherpur", "munsiganj", "munshiganj", "manikganj", "rajbari", "magura",
      "jhenaidah", "narail", "satkhira", "bagerhat", "chuadanga", "meherpur", "natore", "naogaon", "joypurhat",
      "chapainawabganj", "kurigram", "gaibandha", "lalmonirhat", "nilphamari", "panchagarh", "thakurgaon",
      "patuakhali", "bhola", "barguna", "jhalokati", "pirojpur", "habiganj", "moulvibazar", "sunamganj",
      "khagrachhari", "rangamati", "bandarban", "sirajganj", "narsingdi",
      "চট্টগ্রাম", "সিলেট", "রাজশাহী", "খুলনা", "বরিশাল", "রংপুর", "ময়মনসিংহ", "কুমিল্লা", "নোয়াখালী", "ফেনী",
      "বগুড়া", "পাবনা", "যশোর", "কক্সবাজার", "টাঙ্গাইল", "সিরাজগঞ্জ", "নরসিংদী", "ব্রাহ্মণবাড়িয়া", "চাঁদপুর"
    ];

    if (outsideKeywords.some(k => normalizedText.includes(k))) {
      return { zone: "Outside Dhaka / All Districts", charge: outsideCharge };
    }

    return { zone: "Inside Dhaka City", charge: insideCharge };
  };

  const detectedInfo = getDeliveryDetails();
  const deliveryCharge = detectedInfo.charge;
  const zone = detectedInfo.zone;

  // Tiered Auto Discount configurable from Admin
  const isAutoDiscount = pagesConfig?.autoDiscountEnabled !== false;
  const stepAmount = Number(pagesConfig?.discountStepAmount ?? 50);
  const perCartAmount = Number(pagesConfig?.discountPerCartAmount ?? 500);
  const autoDiscount = isAutoDiscount && perCartAmount > 0 ? Math.floor(cartSubtotal / perCartAmount) * stepAmount : 0;
  // Business Rule: Maximum offer/coupon discount capped at 100 Tk
  const effectiveDiscount = Math.min(Math.max(autoDiscount, couponDiscount), 100);
  const total = Math.max(0, cartSubtotal + deliveryCharge - effectiveDiscount);

  // COD is enabled for all orders
  const isCodDisabled = false;

  React.useEffect(() => {
    if (cart.length > 0) {
      trackInitiateCheckout(cart, total);
    }
  }, []);

  const handleApplyCoupon = async () => {
    const code = couponCode.trim().toUpperCase();
    if (!code) return;
    try {
      if (code === "GLOW15") {
        setCouponDiscount(100); // Capped at 100 Tk
        setCouponMessage("🎉 Promo code GLOW15 applied: ৳100 discount (Max discount limit: ৳100)!");
      } else if (code === "GLOW10") {
        const disc = Math.min(Math.round(cartSubtotal * 0.10), 100);
        setCouponDiscount(disc);
        setCouponMessage(`🎉 Marketing code GLOW10 applied: 10% Off (৳${disc} discount, max ৳100 limit)!`);
      } else if (code === "FREESHIP699") {
        const disc = Math.min(deliveryCharge, 100);
        setCouponDiscount(disc);
        setCouponMessage(`🎉 Offer code FREESHIP699 applied: ৳${disc} shipping discount!`);
      } else if (code.startsWith("POINTS") || code.startsWith("REWARD")) {
        let discAmount = 50;
        if (code.includes("500")) discAmount = 500;
        else if (code.includes("250")) discAmount = 250;
        else if (code.includes("100")) discAmount = 100;
        else if (code.includes("50")) discAmount = 50;
        setCouponDiscount(discAmount);
        setCouponMessage(`🎉 Loyalty Points Reward Coupon ${code} applied: ৳${discAmount} OFF your order!`);
      } else {
        // Fetch from backend coupons endpoint
        const res = await fetch(`${API_BASE}/coupons/validate?code=${encodeURIComponent(code)}`);
        if (res.ok) {
          const data = await res.json();
          setCouponDiscount(data.discount || 0);
          setCouponMessage(`🎉 Coupon ${code} applied successfully!`);
        } else {
          setCouponMessage("❌ Invalid or expired coupon code.");
          setCouponDiscount(0);
        }
      }
    } catch (e) {
      setCouponMessage("Could not validate coupon.");
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    if (!checkoutName || !checkoutPhone || !checkoutAddress) {
      setErrorMsg("Please fill in all delivery information.");
      return;
    }

    if (!ENABLE_BKASH_CHECKOUT && paymentMethod === "BKASH_GATEWAY") {
      setErrorMsg("bKash online gateway is temporarily disabled. Please choose Bangla QR or Cash on Delivery.");
      setPaymentMethod("COD");
      return;
    }

    if (paymentMethod === "BANGLA_QR") {
      if (!banglaQrSender.trim()) {
        setErrorMsg("Please enter your sender phone or account number (যে নম্বর থেকে টাকা পাঠিয়েছেন)");
        return;
      }
      if (!banglaQrTrxId.trim()) {
        setErrorMsg("Please enter your Bank / MFS Transaction ID (TrxID)");
        return;
      }
    }

    setLoading(true);
    setErrorMsg("");

    try {
      // Create order in backend with professional zero-gateway-cost architecture
      const payload = {
        customerId: user?.id || null,
        customerName: checkoutName,
        customerEmail: email || null,
        customerPhone: (checkoutPhone || "").trim().replace(/[\s-]/g, ""),
        address: checkoutAddress,
        zone,
        paymentMethod: paymentMethod === "BKASH_GATEWAY" ? "bKash Online Gateway" : (paymentMethod === "BANGLA_QR" ? "Bangla QR Payment" : "Cash on Delivery (COD)"),
        paymentPhone: paymentMethod === "BANGLA_QR" ? (banglaQrSender.trim().replace(/[\s-]/g, "") || checkoutPhone.replace(/[\s-]/g, "")) : checkoutPhone.replace(/[\s-]/g, ""),
        senderPhone: paymentMethod === "BANGLA_QR" ? (banglaQrSender.trim().replace(/[\s-]/g, "") || null) : null,
        trxId: paymentMethod === "BANGLA_QR" ? banglaQrTrxId.trim().toUpperCase() : null,
        transactionId: paymentMethod === "BANGLA_QR" ? banglaQrTrxId.trim().toUpperCase() : null,
        senderAccount: paymentMethod === "BANGLA_QR" ? banglaQrSender.trim() : null,
        customerReportedTrxId: paymentMethod === "BANGLA_QR" ? banglaQrTrxId.trim().toUpperCase() : null,
        paymentStatus: paymentMethod === "BANGLA_QR" ? "PENDING_VERIFICATION" : "UNPAID",
        idempotencyKey,
        items: cart.map((i) => ({ 
          variantId: i.id, 
          productId: (i as any).productId || i.id, 
          productName: i.name, 
          variantName: (i as any).variantName || "Standard", 
          quantity: i.quantity, 
          price: i.price, 
          isCombo: Boolean((i as any).isCombo) 
        })),
        couponCode: effectiveDiscount > 0 ? (couponCode || `AUTO_${autoDiscount}OFF`) : null,
      };

      const authToken = token || (typeof window !== "undefined" ? (localStorage.getItem("gg_token") || localStorage.getItem("glowgoodly_token")) : null);
      const res = await fetch(`${API_BASE}/orders`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "x-idempotency-key": idempotencyKey,
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(payload),
      });

      let data: any = {};
      try {
        data = await res.json();
      } catch (jsonErr) {
        throw new Error(`Server returned status ${res.status}. Please check your connection and try again.`);
      }

      if (!res.ok || !data.order) {
        setErrorMsg(data.error || "Order failed to initialize. Please try again.");
        setLoading(false);
        return;
      }

      const createdOrder = data.order;
      const createdOrderNumber = createdOrder.orderNumber;
      const guestToken = createdOrder.guestAccessToken || "";

      // Store security credentials in browser session for seamless receipt authorization
      if (typeof window !== "undefined") {
        sessionStorage.setItem("gg_last_order_phone", checkoutPhone);
        if (guestToken) {
          sessionStorage.setItem("gg_order_token_" + createdOrderNumber, guestToken);
        }
      }

      clearCart();

      // Normalize payment method indicator for consistent Thank-You UI
      let displayMethodParam = "cod";
      if (paymentMethod === "BKASH_GATEWAY") {
        displayMethodParam = "bkash";
      } else if (paymentMethod === "BANGLA_QR") {
        displayMethodParam = "bangla_qr";
      }

      // Navigate to the official confirmation interface (tokens & phone are preserved securely in sessionStorage, never in URL)
      router.push(
        `/thank-you?orderNumber=${encodeURIComponent(createdOrderNumber)}&total=${encodeURIComponent(total)}&paymentMethod=${encodeURIComponent(displayMethodParam)}`
      );
      return;
    } catch (err: any) {
      console.error("[Checkout Order Error]:", err);
      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      if (isOffline) {
        setErrorMsg("You are currently offline. Please check your internet connection.");
      } else if (err.message) {
        setErrorMsg(err.message.includes("Failed to fetch") 
          ? "Network connection error. Server may be unreachable or reloading. Please try again." 
          : err.message);
      } else {
        setErrorMsg("An unexpected error occurred while placing your order. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Header />

      <main className="container" style={{ padding: "40px 20px", maxWidth: "1200px", margin: "0 auto" }}>
        <h1 style={{ fontSize: "28px", fontWeight: "900", color: "#1e293b", marginBottom: "24px", borderBottom: "2px solid #f1f5f9", paddingBottom: "12px" }}>
          🛒 Secure Checkout
        </h1>

        {cart.length === 0 ? (
          <div style={{ textAlign: "center", padding: "60px 20px" }}>
            <h2 style={{ fontSize: "20px", fontWeight: "700", color: "#475569" }}>Your shopping cart is currently empty.</h2>
            <Link href="/shop" style={{ display: "inline-block", marginTop: "16px", padding: "12px 24px", backgroundColor: "#e63b7a", color: "#ffffff", borderRadius: "8px", fontWeight: "700", textDecoration: "none" }}>
              Continue Shopping
            </Link>
          </div>
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "30px" }}>
            {/* Form Section */}
            <form onSubmit={handlePlaceOrder} style={{ flex: "1 1 500px", display: "flex", flexDirection: "column", gap: "20px" }}>
              <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "24px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#0f172a", marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Truck size={20} color="#e63b7a" />
                  1. Delivery Details
                </h2>

                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  <div>
                    <label htmlFor="checkout-name" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Full Name *</label>
                    <input
                      id="checkout-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      required
                      placeholder="e.g. Nusrat Jahan"
                      value={checkoutName}
                      onChange={(e) => setCheckoutName(e.target.value)}
                      style={{ width: "100%", padding: "11px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", fontWeight: "600" }}
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <div>
                      <label htmlFor="checkout-phone" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Mobile Number *</label>
                      <input
                        id="checkout-phone"
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        required
                        placeholder="017XXXXXXXX"
                        value={checkoutPhone}
                        onChange={(e) => setCheckoutPhone(e.target.value)}
                        style={{ width: "100%", padding: "11px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", fontWeight: "600" }}
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-email" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Email (Optional)</label>
                      <input
                        id="checkout-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="name@gmail.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        style={{ width: "100%", padding: "11px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", fontWeight: "600" }}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="checkout-address" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Full Delivery Address *</label>
                    <textarea
                      id="checkout-address"
                      name="address"
                      autoComplete="street-address"
                      required
                      rows={3}
                      placeholder="House No, Road No, Area, Thana, District..."
                      value={checkoutAddress}
                      onChange={(e) => setCheckoutAddress(e.target.value)}
                      style={{ width: "100%", padding: "11px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", fontWeight: "600", resize: "vertical" }}
                    />
                    {/* Auto-calculated Delivery Zone Banner based on customer address */}
                    <div style={{ marginTop: "12px", padding: "12px 14px", backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "8px", fontSize: "13px", fontWeight: "700", color: "#166534", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <Truck size={16} color="#166534" />
                        <span>ডেলিভারি চার্জ (Auto-calculated):</span>
                      </span>
                      <span style={{ fontSize: "14px", fontWeight: "900", color: "#e63b7a" }}>৳{deliveryCharge} ({zone})</span>
                    </div>
                    {pagesConfig?.deliveryNote && (
                      <div style={{ marginTop: "8px", display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#64748b", fontWeight: "600" }}>
                        <Truck size={14} color="#e63b7a" />
                        <span>{pagesConfig.deliveryNote}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Payment Method Selector */}
              <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "24px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#0f172a", marginBottom: "16px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <CreditCard size={20} color="#e63b7a" />
                  2. Payment Method
                </h2>

                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  {/* Option 1: Cash on Delivery */}
                  <div
                    onClick={() => setPaymentMethod("COD")}
                    style={{
                      padding: "16px",
                      borderRadius: "12px",
                      border: paymentMethod === "COD" ? "2.5px solid #e63b7a" : "1.5px solid #cbd5e1",
                      backgroundColor: paymentMethod === "COD" ? "#fff0f5" : "#ffffff",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: "15px", fontWeight: "900", color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
                        <input
                          type="radio"
                          name="paymentOption"
                          checked={paymentMethod === "COD"}
                          onChange={() => setPaymentMethod("COD")}
                          style={{ accentColor: "#e63b7a", cursor: "pointer", width: "16px", height: "16px" }}
                        />
                        💵 Cash on Delivery (COD)
                      </span>
                      {paymentMethod === "COD" && (
                        <span style={{ fontSize: "11px", backgroundColor: "#e63b7a", color: "#ffffff", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>SELECTED</span>
                      )}
                    </div>
                    <span style={{ fontSize: "12.5px", color: "#475569", fontWeight: "600", paddingLeft: "24px" }}>
                      পণ্য হাতে পেয়ে নগদ মূল্য পরিশোধ করুন (Pay cash when your order arrives)
                    </span>
                  </div>

                  {/* Option 2: Pay with bKash (Online Gateway) — Temporarily disabled per merchant request */}
                  {ENABLE_BKASH_CHECKOUT && (
                    <div
                      onClick={() => setPaymentMethod("BKASH_GATEWAY")}
                      style={{
                        padding: "16px",
                        borderRadius: "12px",
                        border: paymentMethod === "BKASH_GATEWAY" ? "2.5px solid #e2136e" : "1.5px solid #cbd5e1",
                        backgroundColor: paymentMethod === "BKASH_GATEWAY" ? "#fdf2f8" : "#ffffff",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        transition: "all 0.2s ease"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: "15px", fontWeight: "900", color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
                          <input
                            type="radio"
                            name="paymentOption"
                            checked={paymentMethod === "BKASH_GATEWAY"}
                            onChange={() => setPaymentMethod("BKASH_GATEWAY")}
                            style={{ accentColor: "#e2136e", cursor: "pointer", width: "16px", height: "16px" }}
                          />
                          <span style={{ color: "#e2136e", fontWeight: "900" }}>🌸 Pay with bKash</span> (অনলাইন বিকাশ গেটওয়ে)
                        </span>
                        {paymentMethod === "BKASH_GATEWAY" ? (
                          <span style={{ fontSize: "11px", backgroundColor: "#e2136e", color: "#ffffff", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>SELECTED</span>
                        ) : (
                          <span style={{ fontSize: "11px", backgroundColor: "#fbcfe8", color: "#9d174d", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>INSTANT VERIFICATION</span>
                        )}
                      </div>
                      <span style={{ fontSize: "12.5px", color: "#475569", fontWeight: "600", paddingLeft: "24px" }}>
                        বিকাশ নম্বর, ওটিপি এবং পিন দিয়ে সঙ্গে সঙ্গে নিরাপদ পেমেন্ট সম্পন্ন করুন (Instant Online Payment)
                      </span>
                    </div>
                  )}

                  {/* Option 3: Bangla QR Payment */}
                  <div
                    onClick={() => setPaymentMethod("BANGLA_QR")}
                    style={{
                      padding: "16px",
                      borderRadius: "12px",
                      border: paymentMethod === "BANGLA_QR" ? "2.5px solid #0284c7" : "1.5px solid #cbd5e1",
                      backgroundColor: paymentMethod === "BANGLA_QR" ? "#f0f9ff" : "#ffffff",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      transition: "all 0.2s ease"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: "15px", fontWeight: "900", color: "#0f172a", display: "flex", alignItems: "center", gap: "8px" }}>
                        <input
                          type="radio"
                          name="paymentOption"
                          checked={paymentMethod === "BANGLA_QR"}
                          onChange={() => setPaymentMethod("BANGLA_QR")}
                          style={{ accentColor: "#0284c7", cursor: "pointer", width: "16px", height: "16px" }}
                        />
                        <span style={{ color: "#0284c7", fontWeight: "900" }}>📲 Bangla QR Payment</span> (বাংলা কিউআর পেমেন্ট)
                      </span>
                      <span style={{ fontSize: "11px", backgroundColor: "#0284c7", color: "#ffffff", padding: "2px 8px", borderRadius: "10px", fontWeight: "800" }}>
                        {paymentMethod === "BANGLA_QR" ? "SELECTED" : "ALL BANKS & MFS"}
                      </span>
                    </div>

                    <span style={{ fontSize: "12.5px", color: "#475569", fontWeight: "600", paddingLeft: "24px" }}>
                      যেকোনো ব্যাংক অ্যাপ বা বিকাশ/নগদ/রকেট দিয়ে কিউআর স্ক্যান করে দ্রুত পেমেন্ট করুন
                    </span>

                    {paymentMethod === "BANGLA_QR" && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          backgroundColor: "#ffffff",
                          border: "1.5px solid #bae6fd",
                          borderRadius: "10px",
                          padding: "18px",
                          marginTop: "6px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "14px"
                        }}
                      >
                        {/* Bangla QR Standee Image & Amount Display */}
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "10px", backgroundColor: "#f8fafc", padding: "16px", borderRadius: "10px", border: "1px dashed #0284c7" }}>
                          <img
                            src="/images/payments/bangla-qr-merchant.png?v=bangla_qr_v4"
                            alt="Official bKash Bangla QR Standee - GlowGoodly"
                            style={{ width: "260px", maxWidth: "100%", height: "auto", borderRadius: "8px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)", display: "block" }}
                          />
                          <div style={{ marginTop: "4px" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", backgroundColor: "#e0f2fe", border: "1px solid #7dd3fc", color: "#0369a1", padding: "4px 12px", borderRadius: "20px", fontSize: "12px", fontWeight: "800", marginBottom: "8px" }}>
                              <span>Merchant A/C:</span>
                              <span style={{ letterSpacing: "1px", fontFamily: "monospace", fontSize: "13px" }}>01609 013 011</span>
                            </div>
                            <div>
                              <span style={{ fontSize: "12px", fontWeight: "700", color: "#64748b", textTransform: "uppercase" }}>EXACT PAYABLE AMOUNT</span>
                              <div style={{ fontSize: "24px", fontWeight: "900", color: "#0284c7" }}>৳{total}</div>
                              <span style={{ fontSize: "12px", color: "#059669", fontWeight: "700" }}>Zero Extra Gateway Fees</span>
                            </div>
                          </div>
                        </div>

                        {/* Step by step instructions */}
                        <div style={{ fontSize: "12.5px", color: "#334155", lineHeight: "1.6", backgroundColor: "#f0fdf4", padding: "12px 14px", borderRadius: "8px", border: "1px solid #bbf7d0" }}>
                          <p style={{ margin: "0 0 6px 0", fontWeight: "800", color: "#166534" }}>বাংলা QR দিয়ে পেমেন্ট করুন</p>
                          <ol style={{ margin: "0", paddingLeft: "20px" }}>
                            <li>bKash অথবা সমর্থিত ব্যাংক অ্যাপ খুলুন।</li>
                            <li>QR Scan অপশন নির্বাচন করুন।</li>
                            <li>GlowGoodly-এর এই Merchant QR Scan করুন।</li>
                            <li>Checkout-এ প্রদর্শিত সঠিক মোট টাকা (৳{total}) প্রদান করুন।</li>
                            <li>পেমেন্ট সম্পন্ন হলে Transaction ID এবং প্রেরকের মোবাইল নম্বর দিন।</li>
                          </ol>
                        </div>

                        {/* Input Fields */}
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                          <div>
                            <label style={{ display: "block", fontSize: "11.5px", fontWeight: "800", color: "#334155", marginBottom: "4px" }}>
                              SENDER PHONE / ACCOUNT NUMBER
                            </label>
                            <input
                              type="tel"
                              value={banglaQrSender}
                              onChange={(e) => setBanglaQrSender(e.target.value)}
                              placeholder="e.g. 017XXXXXXXX"
                              style={{
                                width: "100%",
                                padding: "9px 12px",
                                borderRadius: "6px",
                                border: "1.5px solid #cbd5e1",
                                fontSize: "13px",
                                outline: "none"
                              }}
                            />
                          </div>
                          <div>
                            <label style={{ display: "block", fontSize: "11.5px", fontWeight: "800", color: "#334155", marginBottom: "4px" }}>
                              BANK / MFS TRANSACTION ID (TrxID)
                            </label>
                            <input
                              type="text"
                              value={banglaQrTrxId}
                              onChange={(e) => setBanglaQrTrxId(e.target.value.toUpperCase())}
                              placeholder="e.g. 9K7A5B3C1D"
                              style={{
                                width: "100%",
                                padding: "9px 12px",
                                borderRadius: "6px",
                                border: "1.5px solid #cbd5e1",
                                fontSize: "13px",
                                textTransform: "uppercase",
                                outline: "none",
                                fontFamily: "monospace"
                              }}
                            />
                          </div>
                        </div>

                        {/* Security notice */}
                        <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", backgroundColor: "#fffbeb", padding: "10px 12px", borderRadius: "8px", border: "1px solid #fef3c7", fontSize: "12px", color: "#92400e" }}>
                          <ShieldCheck size={18} color="#d97706" style={{ flexShrink: 0, marginTop: "2px" }} />
                          <span>
                            <strong>ভেরিফিকেশন সতর্কতা:</strong> ব্যাংক ও এমএফএস অ্যাকাউন্টের অফিশিয়াল রেকর্ড থেকে আমাদের অ্যাডমিন আপনার ট্রানজেকশনটি যাচাই (Verify) করার পরই অর্ডার কনফার্ম ও ডেলিভারির জন্য পাঠানো হবে।
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {errorMsg && (
                  <div style={{ color: "#dc2626", fontSize: "13px", fontWeight: "700", marginTop: "14px", padding: "10px", backgroundColor: "#fef2f2", borderRadius: "8px", border: "1px solid #fecaca" }}>
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    width: "100%",
                    marginTop: "20px",
                    backgroundColor: paymentMethod === "BKASH_GATEWAY" ? "#e2136e" : (paymentMethod === "BANGLA_QR" ? "#0284c7" : "#e63b7a"),
                    color: "#ffffff",
                    border: "none",
                    padding: "16px",
                    borderRadius: "10px",
                    fontWeight: "900",
                    fontSize: "16px",
                    cursor: loading ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                    boxShadow: paymentMethod === "BKASH_GATEWAY" ? "0 4px 14px rgba(226,19,110,0.35)" : (paymentMethod === "BANGLA_QR" ? "0 4px 14px rgba(2,132,199,0.35)" : "0 4px 14px rgba(230,59,122,0.35)"),
                    transition: "all 0.2s ease"
                  }}
                >
                  {loading ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                      <svg style={{ animation: "spin 1s linear infinite", width: "18px", height: "18px" }} viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" opacity="0.25"/>
                        <path fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                      </svg>
                      অর্ডার প্রসেস হচ্ছে... (Placing order...)
                    </span>
                  ) : paymentMethod === "BKASH_GATEWAY" ? (
                    <>
                      <span>PROCEED TO BKASH PAYMENT (৳{total})</span>
                      <ArrowRight size={20} />
                    </>
                  ) : paymentMethod === "BANGLA_QR" ? (
                    <>
                      <span>CONFIRM BANGLA QR PAYMENT (BDT {total})</span>
                      <ArrowRight size={20} />
                    </>
                  ) : (
                    `PLACE ORDER (COD - BDT ${total})`
                  )}
                </button>
              </div>
            </form>

            {/* Order Summary & Coupon Section */}
            <aside style={{ flex: "1 1 340px", display: "flex", flexDirection: "column", gap: "20px" }}>
              <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "24px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                <h2 style={{ fontSize: "18px", fontWeight: "800", marginBottom: "15px", borderBottom: "1.5px solid #f1f5f9", paddingBottom: "10px" }}>
                  Order Summary
                </h2>

                <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                  {cart.map((item) => (
                    <div key={item.id} style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                      <div style={{ width: "48px", height: "48px", borderRadius: "8px", backgroundColor: "#f8fafc", overflow: "hidden", flexShrink: 0 }}>
                        <img src={item.image} alt={item.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      </div>
                      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
                        <span style={{ fontSize: "13px", fontWeight: "700", color: "#0f172a", display: "block", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap", maxWidth: "180px" }}>
                          {item.name}
                        </span>
                        <span style={{ fontSize: "11px", color: "#64748b", fontWeight: "500" }}>{item.variantName} x {item.quantity}</span>
                      </div>
                      <span style={{ fontSize: "14px", fontWeight: "700", color: "#e63b7a" }}>
                        BDT {item.price * item.quantity}
                      </span>
                    </div>
                  ))}

                  <hr style={{ border: "none", borderTop: "1.5px solid #f1f5f9", margin: "6px 0" }} />

                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px", fontWeight: "600", color: "#475569" }}>
                    <span>Subtotal</span>
                    <span>BDT {cartSubtotal}</span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px", fontWeight: "600", color: "#475569" }}>
                    <span>Shipping Fee ({zone})</span>
                    <span>BDT {deliveryCharge}</span>
                  </div>

                  {effectiveDiscount > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "14px", fontWeight: "700", color: "#16a34a" }}>
                      <span>
                        {couponDiscount > autoDiscount ? `Coupon Discount (${couponCode})` : `Volume Discount (৳${stepAmount} off per ৳${perCartAmount})`}
                      </span>
                      <span>- BDT {effectiveDiscount}</span>
                    </div>
                  )}

                  <hr style={{ border: "none", borderTop: "1.5px solid #f1f5f9", margin: "6px 0" }} />

                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "18px", fontWeight: "900", color: "#e63b7a" }}>
                    <span>Total Amount</span>
                    <span>BDT {total}</span>
                  </div>
                </div>
              </div>

              {/* Automatic Tiered Discount Info & Optional Promo Box */}
              <div style={{ backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "20px", boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
                {/* Automatic Volume Offer Banner */}
                {isAutoDiscount && stepAmount > 0 && perCartAmount > 0 && (
                  <div style={{ backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", padding: "12px", borderRadius: "8px", marginBottom: "14px" }}>
                    <div style={{ fontSize: "12px", fontWeight: "800", color: "#15803d", marginBottom: "4px" }}>
                      🎉 Automatic Tiered Discount Active!
                    </div>
                    <div style={{ fontSize: "11px", color: "#166534", fontWeight: "600", lineHeight: "1.4" }}>
                      Every ৳{perCartAmount} spent gets ৳{stepAmount} instant discount (৳{perCartAmount} = ৳{stepAmount} OFF, ৳{perCartAmount * 2} = ৳{stepAmount * 2} OFF, etc.)
                    </div>
                    {autoDiscount > 0 && (
                      <div style={{ fontSize: "12px", fontWeight: "900", color: "#e63b7a", marginTop: "6px" }}>
                        Current Tier Savings: ৳{autoDiscount} OFF
                      </div>
                    )}
                  </div>
                )}

                <h3 style={{ fontSize: "13px", fontWeight: "800", color: "#0f172a", marginBottom: "8px" }}>
                  Have an Extra Special Promo Code?
                </h3>
                <div style={{ display: "flex", gap: "10px" }}>
                  <input
                    id="checkout-coupon-code"
                    name="couponCode"
                    type="text"
                    placeholder="Enter promo code (e.g. GLOW15)"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    style={{ flex: 1, padding: "9px 12px", border: "1.5px solid #cbd5e1", borderRadius: "8px", fontSize: "13px", fontWeight: "600" }}
                  />
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    style={{ backgroundColor: "#0f172a", color: "#ffffff", padding: "0 18px", fontWeight: "700", borderRadius: "8px", fontSize: "12px", cursor: "pointer" }}
                  >
                    APPLY
                  </button>
                </div>

                {couponMessage && (
                  <p style={{ fontSize: "12px", fontWeight: "700", color: "#e63b7a", marginTop: "8px" }}>
                    {couponMessage}
                  </p>
                )}
              </div>

              {/* Security Trust Badge */}
              <div style={{ backgroundColor: "#fdf2f8", border: "1px solid #fbcfe8", borderRadius: "12px", padding: "16px", display: "flex", alignItems: "center", gap: "12px" }}>
                <ShieldCheck size={28} color="#e2136e" style={{ flexShrink: 0 }} />
                <div style={{ fontSize: "12px", color: "#831843", fontWeight: "600", lineHeight: "1.4" }}>
                  {ENABLE_BKASH_CHECKOUT
                    ? "100% Authentic Product Guarantee & Verified bKash Merchant Payment (01609013011)."
                    : "100% Authentic Product Guarantee, Cash on Delivery & Verified Bangla QR Merchant Payment (01609013011)."}
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <Footer />
      <MobileNavbar />
    </>
  );
}
