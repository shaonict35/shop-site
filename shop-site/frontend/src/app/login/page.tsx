"use client";

import React, { useState } from "react";
import Link from "next/link";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import MobileNavbar from "../../components/MobileNavbar";
import CloudflareTurnstile from "../../components/CloudflareTurnstile";
import { useApp } from "../../context/AppContext";
import { API_BASE } from "../../utils/api";

export default function LoginPage() {
  const { login, logout, user } = useApp();

  // Mode tab: default to "login" (matching user screenshot)
  const [modeTab, setModeTab] = useState<"login" | "signup">("login");

  // Form input states
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // OTP Verification State
  const [showOtpView, setShowOtpView] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpEmail, setOtpEmail] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  // Cloudflare Turnstile Verification Token
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const resetCustomerTurnstile = () => {
    setCaptchaToken(null);
    setTurnstileResetKey((k) => k + 1);
  };

  // UI state
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Countdown timer for Resend OTP
  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // ─── 1. LOGIN CUSTOMER (PHONE NUMBER / EMAIL + PASSWORD) ───────────────────
  const handleCustomerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const identifier = (phone || email).trim();
    if (!identifier) {
      setErrorMsg("অনুগ্রহ করে আপনার মোবাইল নাম্বার বা ইমেইল লিখুন।");
      return;
    }
    if (!password) {
      setErrorMsg("অনুগ্রহ করে আপনার পাসওয়ার্ড লিখুন।");
      return;
    }
    if (!captchaToken) {
      setErrorMsg("অনুগ্রহ করে ক্লাউডফ্লেয়ার সিকিউরিটি চেকবক্সটি পূরণ করুন।");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          emailOrPhone: identifier, 
          password: password, 
          recaptchaToken: captchaToken,
          isAdminLogin: false,
        }),
      });

      const data = await res.json();
      if (res.ok && data.token && data.user) {
        const loginRole = String(data.user.role || "Customer").trim().toLowerCase();
        if (loginRole !== "customer" && loginRole !== "user") {
          setErrorMsg("অ্যাডমিন / স্টাফ অ্যাকাউন্ট দিয়ে কাস্টমার পোর্টালে লগইন করা যাবে না। অনুগ্রহ করে কাস্টমার অ্যাকাউন্ট ব্যবহার করুন।");
          resetCustomerTurnstile();
          return;
        }
        resetCustomerTurnstile();
        login(data.user, data.token);
        setSuccessMsg("লগইন সফল হয়েছে! ড্যাশবোর্ডে প্রবেশ করা হচ্ছে...");
        setTimeout(() => {
          window.location.href = "/account";
        }, 600);
      } else if (data.requireOtp) {
        setShowOtpView(true);
        setOtpEmail(data.email || identifier);
        setErrorMsg(data.error || "অনুগ্রহ করে আপনার ইমেইলে পাঠানো ৬-সংখ্যার কোডটি দিয়ে অ্যাকাউন্ট ভেরিফাই করুন।");
        resetCustomerTurnstile();
      } else {
        setErrorMsg(data.error || "লগইন ব্যর্থ হয়েছে। আপনার ক্রেডেনশিয়াল সঠিক কিনা যাচাই করুন।");
        resetCustomerTurnstile();
      }
    } catch (e) {
      setErrorMsg("সার্ভারে কানেক্ট করা যাচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।");
      resetCustomerTurnstile();
    } finally {
      setLoading(false);
    }
  };

  // ─── 2. SIGNUP NEW CUSTOMER (PHONE NUMBER REQUIRED) ────────────────────────
  const handleCustomerSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!name.trim() || !phone.trim() || !password) {
      setErrorMsg("পূর্ণ নাম, মোবাইল নাম্বার এবং পাসওয়ার্ড প্রয়োজন।");
      return;
    }
    if (!captchaToken) {
      setErrorMsg("অনুগ্রহ করে ক্লাউডফ্লেয়ার সিকিউরিটি চেকবক্সটি পূরণ করুন।");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          name: name.trim(), 
          phone: phone.trim(), 
          email: email.trim(), 
          password: password, 
          recaptchaToken: captchaToken 
        }),
      });

      const data = await res.json();
      if (data.requireOtp) {
        setShowOtpView(true);
        setOtpEmail(data.email || email.trim() || phone.trim());
        setSuccessMsg(data.message || "রেজিস্ট্রেশন সফল! আপনার ইমেইলে ৬-ডিজিট ভেরিফিকেশন কোড পাঠানো হয়েছে।");
      } else if (res.ok || res.status === 201) {
        login(data.user, data.token);
        setSuccessMsg("অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে! ড্যাশবোর্ডে নিয়ে যাওয়া হচ্ছে...");
        setTimeout(() => {
          window.location.href = "/account";
        }, 600);
      } else {
        setErrorMsg(data.error || "রেজিস্ট্রেশন ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।");
        resetCustomerTurnstile();
      }
    } catch (e) {
      setErrorMsg("রেজিস্ট্রেশন করার সময় একটি সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।");
      resetCustomerTurnstile();
    } finally {
      setLoading(false);
    }
  };

  // ─── 3. VERIFY OTP CODE (6-DIGIT EMAIL CODE) ──────────────────────────────
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!otpCode.trim() || otpCode.trim().length < 6) {
      setErrorMsg("অনুগ্রহ করে ৬-সংখ্যার ভেরিফিকেশন কোড লিখুন।");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emailOrPhone: otpEmail,
          otpCode: otpCode.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.token) {
        login(data.user, data.token);
        setSuccessMsg(data.message || "অ্যাকাউন্ট সফলভাবে ভেরিফাই হয়েছে! লগইন করা হচ্ছে...");
        setTimeout(() => {
          window.location.href = "/account";
        }, 600);
      } else {
        setErrorMsg(data.error || "ভেরিফিকেশন কোড ভুল হয়েছে। আবার চেষ্টা করুন।");
      }
    } catch (e) {
      setErrorMsg("ভেরিফাই করতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।");
    } finally {
      setLoading(false);
    }
  };

  // ─── 4. RESEND OTP CODE ───────────────────────────────────────────────────
  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    setErrorMsg("");
    setSuccessMsg("");
    try {
      const res = await fetch(`${API_BASE}/auth/resend-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emailOrPhone: otpEmail }),
      });
      const data = await res.json();
      if (res.ok) {
        setSuccessMsg(data.message || "নতুন ভেরিফিকেশন কোড পাঠানো হয়েছে।");
        setResendCooldown(60);
      } else {
        setErrorMsg(data.error || "কোড পাঠানো সম্ভব হয়নি।");
      }
    } catch (e) {
      setErrorMsg("কোড পাঠাতে সমস্যা হয়েছে।");
    }
  };

  if (user) {
    return (
      <>
        <Header />
        <main className="container" style={{ padding: "80px 20px", textAlign: "center", minHeight: "60vh" }}>
          <div style={{ backgroundColor: "#ffffff", padding: "40px", borderRadius: "16px", border: "1px solid #edf2f7", maxWidth: "480px", margin: "0 auto", boxShadow: "0 10px 25px rgba(0,0,0,0.03)" }}>
            <h2 style={{ fontSize: "22px", fontWeight: "900", color: "#0e1e38", marginBottom: "15px" }}>Welcome Back!</h2>
            <p style={{ fontSize: "14px", color: "#718096", fontWeight: "600", marginBottom: "25px" }}>
              Signed in as <strong style={{ color: "#7c3aed" }}>{user.name}</strong> ({user.phone || user.email}).
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "24px" }}>
              <Link href="/account" style={{ display: "block", background: "linear-gradient(135deg, #9333ea 0%, #7c3aed 100%)", color: "#ffffff", padding: "14px 30px", borderRadius: "30px", fontWeight: "800", fontSize: "14px", textDecoration: "none", textAlign: "center" }}>
                GO TO MY ACCOUNT DASHBOARD
              </Link>
              <button 
                onClick={() => { logout(); window.location.href = "/login"; }} 
                style={{ display: "block", width: "100%", backgroundColor: "#f3f4f6", color: "#4b5563", border: "1px solid #e5e7eb", padding: "12px 30px", borderRadius: "30px", fontWeight: "800", fontSize: "13.5px", cursor: "pointer", transition: "all 0.2s" }}
              >
                LOGOUT
              </button>
            </div>
          </div>
        </main>
        <Footer />
        <MobileNavbar />
      </>
    );
  }

  return (
    <>
      <Header />

      <main style={{ padding: "48px 16px", minHeight: "82vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#f3f4f8" }}>
        
        {/* Two-Column Split Card — Matching Reference Design */}
        <div 
          style={{ 
            backgroundColor: "#ffffff", 
            border: "1px solid #e5e7eb", 
            borderRadius: "16px", 
            maxWidth: "900px", 
            width: "100%",
            margin: "0 auto", 
            boxShadow: "0 18px 48px rgba(15, 23, 42, 0.09)",
            display: "flex",
            flexWrap: "wrap",
            overflow: "hidden"
          }}
        >
          {/* Left Gradient Welcome Panel */}
          <div
            style={{
              flex: "1 1 320px",
              background: "linear-gradient(135deg, #6366f1 0%, #8b5cf6 52%, #ec4899 100%)",
              color: "#ffffff",
              padding: "48px 36px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
            }}
          >
            <div
              style={{
                width: "84px",
                height: "84px",
                borderRadius: "50%",
                backgroundColor: "rgba(255, 255, 255, 0.96)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: "22px",
                boxShadow: "0 10px 25px rgba(15, 23, 42, 0.18)",
                padding: "12px",
              }}
            >
              <img
                src="/images/logo.png"
                alt="GlowGoodly Logo"
                width={58}
                height={58}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/user-glow-logo.png"; }}
              />
            </div>

            <h2 style={{ fontSize: "30px", fontWeight: "900", color: "#ffffff", margin: "0 0 12px 0", letterSpacing: "-0.3px" }}>
              {showOtpView ? "Verify Email!" : (modeTab === "login" ? "Welcome Back!" : "Join GlowGoodly!")}
            </h2>
            <p style={{ fontSize: "14px", color: "rgba(255,255,255,0.92)", lineHeight: "1.6", maxWidth: "280px", margin: 0, fontWeight: "500" }}>
              {showOtpView
                ? `Enter the 6-digit security code sent to ${otpEmail} to activate your GlowGoodly account.`
                : (modeTab === "login"
                    ? "Sign in to access your beauty orders, saved wishlist, and GlowPoints rewards."
                    : "Create your GlowGoodly account for 100% authentic beauty shopping & rewards.")}
            </p>
          </div>

          {/* Right White Form Panel */}
          <div
            style={{
              flex: "1.25 1 380px",
              padding: "42px 38px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              backgroundColor: "#ffffff",
            }}
          >
            <div style={{ textAlign: "center", marginBottom: "24px" }}>
              <h1 style={{ fontSize: "24px", fontWeight: "800", color: "#0f172a", margin: "0 0 6px 0" }}>
                {showOtpView ? "ইমেইল ভেরিফিকেশন" : (modeTab === "login" ? "Log in to your account" : "Create your account")}
              </h1>
              <p style={{ fontSize: "13px", color: "#64748b", fontWeight: "500", margin: 0 }}>
                {showOtpView
                  ? `আমরা ${otpEmail} ঠিকানায় একটি ৬-সংখ্যার কোড পাঠিয়েছি`
                  : (modeTab === "login" ? "স্বাগতম! আপনার মোবাইল বা ইমেইল দিয়ে লগইন করুন" : "একটি নতুন GlowGoodly অ্যাকাউন্ট তৈরি করুন")}
              </p>
            </div>

          {/* Notifications */}
          {errorMsg && (
            <div style={{ backgroundColor: "#fef2f2", color: "#dc2626", padding: "12px 16px", borderRadius: "10px", fontSize: "13px", fontWeight: "700", marginBottom: "18px", borderLeft: "4px solid #ef4444", textAlign: "left" }}>
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div style={{ backgroundColor: "#f0fdf4", color: "#16a34a", padding: "12px 16px", borderRadius: "10px", fontSize: "13px", fontWeight: "700", marginBottom: "18px", borderLeft: "4px solid #22c55e", textAlign: "left" }}>
              {successMsg}
            </div>
          )}

          {/* ─── OTP VERIFICATION FORM (WHEN REQUIRED) ─── */}
          {showOtpView && (
            <form onSubmit={handleVerifyOtp} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <div style={{ textAlign: "center", padding: "4px 0" }}>
                <span style={{ fontSize: "12.5px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "8px", letterSpacing: "1px" }}>
                  ENTER 6-DIGIT VERIFICATION CODE
                </span>
                <input
                  type="text"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="------"
                  autoFocus
                  required
                  style={{
                    width: "100%",
                    padding: "12px",
                    textAlign: "center",
                    fontSize: "28px",
                    fontWeight: "900",
                    letterSpacing: "12px",
                    borderRadius: "12px",
                    border: "2px solid #e63b7a",
                    backgroundColor: "#fff0f5",
                    outline: "none",
                    fontFamily: "monospace"
                  }}
                />
                <span style={{ fontSize: "11.5px", color: "#64748b", marginTop: "6px", display: "block" }}>
                  Code expires in 10 minutes (কোডটির মেয়াদ ১০ মিনিট)
                </span>
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  backgroundColor: "#e63b7a",
                  color: "#ffffff",
                  border: "none",
                  padding: "14px",
                  borderRadius: "10px",
                  fontWeight: "800",
                  fontSize: "15px",
                  cursor: loading ? "wait" : "pointer",
                  boxShadow: "0 4px 14px rgba(230,59,122,0.35)",
                  transition: "all 0.2s"
                }}
              >
                {loading ? "ভেরিফাই হচ্ছে..." : "VERIFY CODE & LOGIN →"}
              </button>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid #f1f5f9", paddingTop: "14px", marginTop: "4px" }}>
                <button
                  type="button"
                  disabled={resendCooldown > 0}
                  onClick={handleResendOtp}
                  style={{
                    background: "none",
                    border: "none",
                    fontSize: "12.5px",
                    color: resendCooldown > 0 ? "#94a3b8" : "#e63b7a",
                    fontWeight: "800",
                    cursor: resendCooldown > 0 ? "not-allowed" : "pointer",
                    padding: 0
                  }}
                >
                  {resendCooldown > 0 ? `Resend Code in ${resendCooldown}s` : "🔄 Resend Code (পুনরায় পাঠান)"}
                </button>

                <button
                  type="button"
                  onClick={() => { setShowOtpView(false); setErrorMsg(""); setSuccessMsg(""); }}
                  style={{ background: "none", border: "none", fontSize: "12.5px", color: "#64748b", fontWeight: "700", cursor: "pointer", padding: 0 }}
                >
                  ← Cancel
                </button>
              </div>
            </form>
          )}

          {/* ─── TAB 1: LOGIN FORM ─── */}
          {!showOtpView && modeTab === "login" && (
            <form onSubmit={handleCustomerLogin} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Email / Mobile Field */}
              <div>
                <label htmlFor="login-username" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
                  মোবাইল নাম্বার বা ইমেইল <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <span style={{ position: "absolute", left: "14px", color: "#94a3b8", display: "flex", alignItems: "center", pointerEvents: "none" }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="20" height="16" x="2" y="4" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                  </span>
                  <input
                    id="login-username"
                    name="username"
                    autoComplete="username"
                    type="text"
                    placeholder="মোবাইল নাম্বার বা ইমেইল লিখুন (যেমন: 017XXXXXXXX বা user@mail.com)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    style={{
                      width: "100%",
                      padding: "12px 14px 12px 42px",
                      fontSize: "14px",
                      fontWeight: "500",
                      border: "1.5px solid #e2e8f0",
                      borderRadius: "10px",
                      outline: "none",
                      backgroundColor: "#f8fafc",
                      transition: "all 0.2s"
                    }}
                  />
                </div>
              </div>

              {/* Password Field */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <label htmlFor="login-password" style={{ fontSize: "13px", fontWeight: "700", color: "#334155" }}>
                    পাসওয়ার্ড <span style={{ color: "#ef4444" }}>*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => alert("পাসওয়ার্ড রিসেট করতে আমাদের কাস্টমার সাপোর্টে যোগাযোগ করুন।")}
                    style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: "12px", color: "#6366f1", fontWeight: "700" }}
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                </div>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <span style={{ position: "absolute", left: "14px", color: "#94a3b8", display: "flex", alignItems: "center", pointerEvents: "none" }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    id="login-password"
                    name="password"
                    autoComplete="current-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="পাসওয়ার্ড লিখুন"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    style={{
                      width: "100%",
                      padding: "12px 42px 12px 42px",
                      fontSize: "14px",
                      fontWeight: "500",
                      border: "1.5px solid #e2e8f0",
                      borderRadius: "10px",
                      outline: "none",
                      backgroundColor: "#f8fafc",
                      transition: "all 0.2s"
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: "absolute",
                      right: "12px",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "#94a3b8",
                      padding: "4px",
                      display: "flex",
                      alignItems: "center"
                    }}
                    title={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" />
                      </svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" x2="22" y1="2" y2="22" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {/* Cloudflare Turnstile Human Verification Box */}
              <div style={{ display: "flex", justifyContent: "center", margin: "4px 0" }}>
                <CloudflareTurnstile
                  autoTriggerWhenReady={Boolean((phone || email).trim().length >= 4 && password.length >= 4)}
                  resetSignal={turnstileResetKey}
                  onVerify={(token) => { setCaptchaToken(token); setErrorMsg(""); }}
                  onExpire={() => setCaptchaToken(null)}
                />
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={loading || !captchaToken || !(phone || email).trim() || !password}
                style={{
                  width: "100%",
                  background: (loading || !captchaToken || !(phone || email).trim() || !password)
                    ? "#94a3b8"
                    : "linear-gradient(135deg, #a855f7 0%, #8b5cf6 50%, #6366f1 100%)",
                  color: "#ffffff",
                  padding: "13px",
                  fontWeight: "800",
                  fontSize: "15px",
                  borderRadius: "10px",
                  border: "none",
                  cursor: (loading || !captchaToken || !(phone || email).trim() || !password) ? "not-allowed" : "pointer",
                  boxShadow: (loading || !captchaToken || !(phone || email).trim() || !password) ? "none" : "0 4px 14px rgba(139,92,246,0.3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  marginTop: "4px",
                  transition: "all 0.2s ease"
                }}
              >
                {loading ? "অপেক্ষা করুন..." : !captchaToken ? "🔒 ভেরিফিকেশন সম্পন্ন করুন" : "লগইন করুন →"}
              </button>

              {/* Footer Links */}
              <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "18px", marginTop: "6px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                <span style={{ color: "#64748b" }}>কোনো অ্যাকাউন্ট নেই?</span>
                <button
                  type="button"
                  onClick={() => { setModeTab("signup"); setErrorMsg(""); }}
                  style={{ background: "none", border: "none", color: "#6366f1", fontWeight: "800", cursor: "pointer", padding: 0 }}
                >
                  রেজিস্ট্রেশন করুন
                </button>
              </div>

              <div style={{ textAlign: "center", marginTop: "6px" }}>
                <Link href="/" style={{ fontSize: "12.5px", color: "#64748b", textDecoration: "none", fontWeight: "600" }}>
                  হোম পেইজে ফিরে যান
                </Link>
              </div>
            </form>
          )}

          {/* ─── TAB 2: SIGN UP FORM ─── */}
          {!showOtpView && modeTab === "signup" && (
            <form onSubmit={handleCustomerSignup} style={{ display: "flex", flexDirection: "column", gap: "15px" }}>
              {/* Full Name */}
              <div>
                <label htmlFor="signup-name" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
                  পূর্ণ নাম <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  id="signup-name"
                  name="name"
                  autoComplete="name"
                  type="text"
                  placeholder="আপনার সম্পূর্ণ নাম লিখুন"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    fontSize: "14px",
                    fontWeight: "500",
                    border: "1.5px solid #e2e8f0",
                    borderRadius: "10px",
                    outline: "none",
                    backgroundColor: "#f8fafc"
                  }}
                />
              </div>

              {/* Mobile Phone */}
              <div>
                <label htmlFor="signup-phone" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
                  মোবাইল নাম্বার <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  id="signup-phone"
                  name="phone"
                  autoComplete="tel"
                  type="tel"
                  placeholder="e.g. 017XXXXXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    fontSize: "14px",
                    fontWeight: "500",
                    border: "1.5px solid #e2e8f0",
                    borderRadius: "10px",
                    outline: "none",
                    backgroundColor: "#f8fafc"
                  }}
                />
              </div>

              {/* Optional Email */}
              <div>
                <label htmlFor="signup-email" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
                  ইমেইল অ্যাড্রেস (ঐচ্ছিক)
                </label>
                <input
                  id="signup-email"
                  name="email"
                  autoComplete="email"
                  type="email"
                  placeholder="someone@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    fontSize: "14px",
                    fontWeight: "500",
                    border: "1.5px solid #e2e8f0",
                    borderRadius: "10px",
                    outline: "none",
                    backgroundColor: "#f8fafc"
                  }}
                />
              </div>

              {/* Password */}
              <div>
                <label htmlFor="signup-password" style={{ fontSize: "13px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "6px" }}>
                  পাসওয়ার্ড তৈরি করুন <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <input
                  id="signup-password"
                  name="newPassword"
                  autoComplete="new-password"
                  type="password"
                  placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    fontSize: "14px",
                    fontWeight: "500",
                    border: "1.5px solid #e2e8f0",
                    borderRadius: "10px",
                    outline: "none",
                    backgroundColor: "#f8fafc"
                  }}
                />
              </div>

              {/* Cloudflare Turnstile Human Verification Box */}
              <div style={{ display: "flex", justifyContent: "center", margin: "4px 0" }}>
                <CloudflareTurnstile
                  autoTriggerWhenReady={Boolean(name.trim().length > 0 && phone.trim().length >= 6 && password.length >= 6)}
                  resetSignal={turnstileResetKey}
                  onVerify={(token) => { setCaptchaToken(token); setErrorMsg(""); }}
                  onExpire={() => setCaptchaToken(null)}
                />
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={loading || !captchaToken || !name.trim() || !phone.trim() || !password}
                style={{
                  width: "100%",
                  background: (loading || !captchaToken || !name.trim() || !phone.trim() || !password)
                    ? "#94a3b8"
                    : "linear-gradient(135deg, #a855f7 0%, #8b5cf6 50%, #6366f1 100%)",
                  color: "#ffffff",
                  padding: "13px",
                  fontWeight: "800",
                  fontSize: "15px",
                  borderRadius: "10px",
                  border: "none",
                  cursor: (loading || !captchaToken || !name.trim() || !phone.trim() || !password) ? "not-allowed" : "pointer",
                  boxShadow: (loading || !captchaToken || !name.trim() || !phone.trim() || !password) ? "none" : "0 4px 14px rgba(139,92,246,0.3)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  marginTop: "4px",
                  transition: "all 0.2s ease"
                }}
              >
                {loading ? "অ্যাকাউন্ট তৈরি হচ্ছে..." : !captchaToken ? "🔒 ভেরিফিকেশন সম্পন্ন করুন" : "রেজিস্ট্রেশন সম্পন্ন করুন →"}
              </button>

              {/* Footer Links */}
              <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: "18px", marginTop: "6px", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px" }}>
                <span style={{ color: "#64748b" }}>ইতিমধ্যে অ্যাকাউন্ট আছে?</span>
                <button
                  type="button"
                  onClick={() => { setModeTab("login"); setErrorMsg(""); }}
                  style={{ background: "none", border: "none", color: "#6366f1", fontWeight: "800", cursor: "pointer", padding: 0 }}
                >
                  লগইন করুন
                </button>
              </div>

              <div style={{ textAlign: "center", marginTop: "6px" }}>
                <Link href="/" style={{ fontSize: "12.5px", color: "#64748b", textDecoration: "none", fontWeight: "600" }}>
                  হোম পেইজে ফিরে যান
                </Link>
              </div>
            </form>
          )}

          </div>
        </div>
      </main>

      <Footer />
      <MobileNavbar />
    </>
  );
}
