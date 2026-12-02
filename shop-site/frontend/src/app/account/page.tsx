"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import MobileNavbar from "../../components/MobileNavbar";
import GlowLoader from "../../components/GlowLoader";
import { useApp } from "../../context/AppContext";
import { API_BASE, fetchWithCache } from "../../utils/api";
import { io } from "socket.io-client";

const CUSTOMER_STATUS_DISPLAY_MAP: Record<string, string> = {
  "pending": "Order Placed",
  "calling": "We Are Contacting You",
  "no answer": "Unable to Reach You",
  "confirm details": "Order Confirmation in Progress",
  "confirmed": "Order Confirmed",
  "scheduled": "Scheduled",
  "processing": "Preparing Your Order",
  "shipped": "Shipped",
  "delivered": "Delivered",
  "on hold": "Order On Hold",
  "cancelled": "Cancelled",
};

function formatCustomerOrderStatus(rawStatus?: string | null): string {
  const key = String(rawStatus || "Pending").trim().toLowerCase();
  return CUSTOMER_STATUS_DISPLAY_MAP[key] || rawStatus || "Order Placed";
}

export default function CustomerAccountPage() {
  const { user, logout, wishlist, toggleWishlist, updateUser } = useApp();
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"dashboard" | "orders" | "tracking" | "points" | "address" | "profile" | "wishlist">("dashboard");

  // Customer Stats, Rewards & Live Notifications State
  const [stats, setStats] = useState({ totalOrders: 0, rewardPoints: 0, activeParcels: 0, deliveredOrders: 0, pendingOrders: 0 });
  const [pointsData, setPointsData] = useState<any>({ points: 0, totalEarned: 0, totalRedeemed: 0, transactions: [] });
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState<number>(0);
  const [liveSyncToast, setLiveSyncToast] = useState<string>("");
  const [pathaoSyncMsg, setPathaoSyncMsg] = useState<string>("");
  const [pathaoSyncLoading, setPathaoSyncLoading] = useState<boolean>(false);
  const [addressesList, setAddressesList] = useState<any[]>([]);
  const [trackingOrderNumber, setTrackingOrderNumber] = useState("");
  const [trackedOrderResult, setTrackedOrderResult] = useState<any | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState("");

  // Change Password Form State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMessage, setPwMessage] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwLoading, setPwLoading] = useState(false);

  // Customer Address Management State
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addressTitle, setAddressTitle] = useState("Home");
  const [addressInput, setAddressInput] = useState(user?.address || "");
  const [cityInput, setCityInput] = useState(user?.city || "Dhaka");
  const [areaInput, setAreaInput] = useState(user?.area || "");
  const [zoneInput, setZoneInput] = useState("Inside Dhaka");
  const [phoneInput, setPhoneInput] = useState(user?.phone || "");
  const [isDefaultInput, setIsDefaultInput] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);

  const getCustomerToken = () =>
    typeof window !== "undefined"
      ? (localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || localStorage.getItem("token"))
      : null;

  const fetchStatsAndPoints = async () => {
    const token = getCustomerToken();
    if (!token) return;
    try {
      const [statsRes, pointsRes, addrRes, notifRes] = await Promise.all([
        fetch(`${API_BASE}/auth/stats`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch(`${API_BASE}/auth/points`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch(`${API_BASE}/auth/addresses`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
        fetch(`${API_BASE}/auth/notifications`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
      ]);
      if (statsRes && statsRes.ok) {
        setStats(await statsRes.json());
      }
      if (pointsRes && pointsRes.ok) {
        setPointsData(await pointsRes.json());
      }
      if (addrRes && addrRes.ok) {
        const addrData = await addrRes.json();
        if (Array.isArray(addrData)) setAddressesList(addrData);
      }
      if (notifRes && notifRes.ok) {
        const nd = await notifRes.json();
        setNotifications(Array.isArray(nd.notifications) ? nd.notifications : []);
        setUnreadNotifications(typeof nd.unreadCount === "number" ? nd.unreadCount : 0);
      }
    } catch (e) {
      console.warn("Could not load user stats/points:", e);
    }
  };

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    const token = getCustomerToken();
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/auth/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(notificationId ? { notificationId } : {}),
      });
      if (res.ok) {
        const data = await res.json();
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadNotifications(typeof data.unreadCount === "number" ? data.unreadCount : 0);
      }
    } catch {}
  };

  const handleTrackSpecificOrder = async (orderNum?: string) => {
    const targetNum = (orderNum || trackingOrderNumber).trim();
    if (!targetNum) return;
    setTrackingLoading(true);
    setTrackingError("");
    setPathaoSyncMsg("");
    setTrackedOrderResult(null);
    try {
      const token = getCustomerToken();
      const res = await fetch(`${API_BASE}/orders/track/${encodeURIComponent(targetNum)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const data = await res.json();
      if (res.ok && data.orderNumber) {
        setTrackedOrderResult(data);
      } else {
        setTrackingError(data.error || "Order not found or you do not have permission to view this order.");
      }
    } catch {
      setTrackingError("Failed to connect to tracking service.");
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleRefreshPathaoStatus = async (orderId: string) => {
    if (!orderId) return;
    const token = getCustomerToken();
    if (!token) return;
    setPathaoSyncLoading(true);
    setPathaoSyncMsg("");
    try {
      const res = await fetch(`${API_BASE}/orders/${orderId}/pathao-status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.dispatched) {
        setTrackedOrderResult((prev: any) => prev ? {
          ...prev,
          consignmentId: data.consignmentId || prev.consignmentId,
          courierStatus: data.courierStatus || prev.courierStatus,
          trackingLink: data.trackingLink || prev.trackingLink,
          pathaoLiveInfo: data.liveInfo || null,
        } : prev);
        setPathaoSyncMsg(data.liveSyncError ? `Sync note: ${data.liveSyncError}` : `Courier status verified: ${data.courierStatus || "Dispatched"}`);
      } else {
        setPathaoSyncMsg(data.message || data.error || "Parcel has not been handed over to Pathao yet.");
      }
    } catch {
      setPathaoSyncMsg("Could not reach courier tracking service.");
    } finally {
      setPathaoSyncLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage("");
    setPwError("");
    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 6) {
      setPwError("New password must be at least 6 characters.");
      return;
    }
    const token = typeof window !== "undefined" ? (localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || localStorage.getItem("token")) : null;
    if (!token) return;
    setPwLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json();
      if (res.ok) {
        setPwMessage("Password updated successfully!");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setPwError(data.error || "Failed to change password.");
      }
    } catch (e: any) {
      setPwError(e.message || "Network error.");
    } finally {
      setPwLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      setAddressInput(user.address || "");
      setCityInput(user.city || "Dhaka");
      setAreaInput(user.area || "");
    }
  }, [user]);

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token");
    if (!token) return;
    setSavingAddress(true);
    try {
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          address: addressInput,
          city: cityInput,
          area: areaInput
        })
      });
      const data = await res.json();
      if (res.ok) {
        updateUser(data.user);
        setShowAddressForm(false);
        alert("Shipping address updated successfully!");
      } else {
        alert(data.error || "Failed to update address");
      }
    } catch (e: any) {
      alert("Error updating address: " + e.message);
    } finally {
      setSavingAddress(false);
    }
  };

  // 1-Hour Order Edit States & Live Timer Tick
  const [nowMs, setNowMs] = useState(Date.now());
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ customerName: "", customerPhone: "", address: "" });

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);


  useEffect(() => {
    let isMounted = true;
    const fetchAccountData = async () => {
      const token = typeof window !== "undefined" ? (localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token")) : null;
      try {
        const prodData = await fetchWithCache(`${API_BASE}/products`);
        if (isMounted && Array.isArray(prodData)) {
          setProducts(prodData);
        } else if (isMounted) {
          const prodRes = await fetch(`${API_BASE}/products`).catch(() => null);
          if (prodRes && prodRes.ok) setProducts(await prodRes.json());
        }
      } catch (e) {
        console.warn("Could not fetch products for wishlist display:", e);
      }

      if (token && isMounted) {
        try {
          await fetchStatsAndPoints();
          const res = await fetch(`${API_BASE}/orders/my-orders`, {
            headers: { Authorization: `Bearer ${token}` }
          }).catch(() => null);
          if (res && res.ok) {
            const data = await res.json();
            if (isMounted) setOrders(data);
          }
        } catch (e) {
          console.warn("Could not fetch user orders:", e);
        }
      }

      if (isMounted) {
        setLoading(false);
      }
    };

    fetchAccountData();
    return () => { isMounted = false; };
  }, [user]);

  // Real-time Socket.IO admin-to-customer order sync + polling fallback
  useEffect(() => {
    if (!user) return;
    const token = getCustomerToken();
    if (!token) return;

    const apiRoot = API_BASE.replace(/\/api\/?$/, "");
    let socket: any = null;
    let isConnected = false;

    try {
      socket = io(apiRoot, {
        auth: { token },
        transports: ["websocket", "polling"],
      });

      socket.on("connect", () => {
        isConnected = true;
        socket.emit("auth_customer", { token });
      });

      socket.on("disconnect", () => {
        isConnected = false;
      });

      socket.on("order_status_updated", (payload: any) => {
        if (!payload || (!payload.orderId && !payload.orderNumber)) return;
        const label = payload.customerStatusDisplay || formatCustomerOrderStatus(payload.orderStatus);
        setLiveSyncToast(`Live Update: Order #${payload.orderNumber} is now "${label}"`);
        setTimeout(() => setLiveSyncToast(""), 6000);

        setOrders((prev) =>
          prev.map((o) =>
            o.id === payload.orderId || o.orderNumber === payload.orderNumber
              ? {
                  ...o,
                  orderStatus: payload.orderStatus || o.orderStatus,
                  customerStatusDisplay: label,
                  scheduledDate: payload.scheduledDate ?? o.scheduledDate,
                  deliveryTimeSlot: payload.deliveryTimeSlot ?? o.deliveryTimeSlot,
                  consignmentId: payload.consignmentId ?? o.consignmentId,
                  courierName: payload.courierName ?? o.courierName,
                  courierStatus: payload.courierStatus ?? o.courierStatus,
                  trackingLink: payload.trackingLink ?? o.trackingLink,
                  customerNote: payload.customerNote ?? o.customerNote,
                }
              : o
          )
        );

        setTrackedOrderResult((prev: any) =>
          prev && (prev.id === payload.orderId || prev.orderNumber === payload.orderNumber)
            ? {
                ...prev,
                orderStatus: payload.orderStatus || prev.orderStatus,
                customerStatusDisplay: label,
                scheduledDate: payload.scheduledDate ?? prev.scheduledDate,
                deliveryTimeSlot: payload.deliveryTimeSlot ?? prev.deliveryTimeSlot,
                consignmentId: payload.consignmentId ?? prev.consignmentId,
                courierName: payload.courierName ?? prev.courierName,
                courierStatus: payload.courierStatus ?? prev.courierStatus,
                trackingLink: payload.trackingLink ?? prev.trackingLink,
                customerNote: payload.customerNote ?? prev.customerNote,
              }
            : prev
        );

        fetchStatsAndPoints();
      });
    } catch {}

    const pollInterval = setInterval(async () => {
      if (isConnected) return;
      try {
        await fetchStatsAndPoints();
        const res = await fetch(`${API_BASE}/orders/my-orders`, {
          headers: { Authorization: `Bearer ${token}` }
        }).catch(() => null);
        if (res && res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) setOrders(data);
        }
      } catch {}
    }, 25000);

    return () => {
      clearInterval(pollInterval);
      if (socket) socket.disconnect();
    };
  }, [user]);

  if (loading) {
    return (
      <>
        <Header />
        <main className="container" style={{ padding: "80px 20px", display: "flex", justifyContent: "center", alignItems: "center", minHeight: "65vh" }}>
          <GlowLoader />
        </main>
        <Footer />
        <MobileNavbar />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Header />
        <main className="container" style={{ padding: "80px 20px", textAlign: "center", minHeight: "65vh" }}>
          <div style={{ backgroundColor: "#ffffff", padding: "40px", borderRadius: "12px", border: "1px solid #edf2f7", maxWidth: "480px", margin: "0 auto", boxShadow: "0 4px 15px rgba(0,0,0,0.03)" }}>
            <h2 style={{ fontSize: "22px", fontWeight: "900", color: "#0e1e38", marginBottom: "12px" }}>Access Required</h2>
            <p style={{ fontSize: "14px", color: "#718096", fontWeight: "600", marginBottom: "25px" }}>
              Please login to view your order history and track live parcel deliveries.
            </p>
            <Link 
              href="/login" 
              style={{ display: "inline-block", backgroundColor: "#e52860", color: "#ffffff", padding: "12px 30px", borderRadius: "30px", fontWeight: "800", fontSize: "14px", textDecoration: "none" }}
            >
              LOGIN OR SIGN UP
            </Link>
          </div>
        </main>
        <Footer />
        <MobileNavbar />
      </>
    );
  }

  const getStatusBadgeStyle = (status: string) => {
    const k = String(status || "").toLowerCase();
    if (k === "delivered") {
      return { backgroundColor: "#d1fae5", color: "#065f46", border: "1px solid #a7f3d0" };
    }
    if (k === "shipped" || k === "send to delivery") {
      return { backgroundColor: "#ccfbf1", color: "#0f766e", border: "1px solid #99f6e4" };
    }
    if (k === "confirmed") {
      return { backgroundColor: "#dcfce7", color: "#15803d", border: "1px solid #86efac" };
    }
    if (k === "scheduled") {
      return { backgroundColor: "#f3e8ff", color: "#7e22ce", border: "1px solid #d8b4fe" };
    }
    if (k === "processing") {
      return { backgroundColor: "#e0e7ff", color: "#4338ca", border: "1px solid #c7d2fe" };
    }
    if (k === "calling") {
      return { backgroundColor: "#e0f2fe", color: "#0369a1", border: "1px solid #bae6fd" };
    }
    if (k === "no answer" || k === "on hold") {
      return { backgroundColor: "#ffedd5", color: "#c2410c", border: "1px solid #fed7aa" };
    }
    if (k === "confirm details") {
      return { backgroundColor: "#fef9c3", color: "#854d0e", border: "1px solid #fde047" };
    }
    if (k === "cancelled") {
      return { backgroundColor: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" };
    }
    return { backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" };
  };

  const wishlistProducts = products.filter(p => wishlist.includes(p.id));


  return (
    <>
      <Header />

      <main className="container" style={{ padding: "40px 20px 80px 20px", minHeight: "80vh" }}>
        {/* Customer Account Main Grid (Matching User Screenshot Layout) */}
        <div style={{ display: "flex", gap: "24px", alignItems: "flex-start", flexWrap: "wrap" }}>
          
          {/* Left Sidebar Profile Box (Matching Screenshot) */}
          <div style={{ width: "240px", backgroundColor: "#f8fafc", borderRadius: "8px", border: "1px solid #e2e8f0", overflow: "hidden", flexShrink: 0 }}>
            {/* User Info Header */}
            <div style={{ padding: "24px 16px", textAlign: "center", backgroundColor: "#ffffff", borderBottom: "1px solid #f1f5f9" }}>
              <div style={{ width: "80px", height: "80px", borderRadius: "50%", backgroundColor: "#e2e8f0", margin: "0 auto 12px auto", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <img 
                  src={`https://ui-avatars.com/api/?name=${encodeURIComponent(user?.name || "Customer")}&background=cbd5e1&color=334155&size=120`} 
                  alt={user?.name || "User Avatar"} 
                  style={{ width: "100%", height: "100%", objectFit: "cover" }} 
                />
              </div>
              <h3 style={{ fontSize: "15px", fontWeight: "700", color: "#1e293b", margin: "0 0 4px 0" }}>
                {user?.name || "Customer"}
              </h3>
              <p style={{ fontSize: "12px", color: "#64748b", margin: 0, wordBreak: "break-all" }}>
                {user?.email || user?.phone || ""}
              </p>
            </div>

            {/* Menu Items */}
            <div style={{ padding: "10px 0", backgroundColor: "#f8fafc" }}>
              <div
                onClick={() => setActiveTab("dashboard")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "dashboard" ? "800" : "500",
                  color: activeTab === "dashboard" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "dashboard" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "dashboard" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                📊 Overview
              </div>

              <div
                onClick={() => setActiveTab("orders")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "orders" ? "800" : "500",
                  color: activeTab === "orders" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "orders" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "orders" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                🛍️ My Orders
              </div>

              <div
                onClick={() => setActiveTab("tracking")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "tracking" ? "800" : "500",
                  color: activeTab === "tracking" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "tracking" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "tracking" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                🚚 Order Tracking
              </div>

              <div
                onClick={() => setActiveTab("points")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "points" ? "800" : "500",
                  color: activeTab === "points" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "points" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "points" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                💎 Reward Points
              </div>

              <div
                onClick={() => setActiveTab("address")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "address" ? "800" : "500",
                  color: activeTab === "address" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "address" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "address" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                📍 Address Book
              </div>

              <div
                onClick={() => setActiveTab("profile")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "profile" ? "800" : "500",
                  color: activeTab === "profile" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "profile" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "profile" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                👤 Profile & Security
              </div>

              <div
                onClick={() => setActiveTab("wishlist")}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: activeTab === "wishlist" ? "800" : "500",
                  color: activeTab === "wishlist" ? "#e63b7a" : "#475569",
                  borderLeft: activeTab === "wishlist" ? "3px solid #e63b7a" : "3px solid transparent",
                  backgroundColor: activeTab === "wishlist" ? "#ffffff" : "transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px"
                }}
              >
                💖 My Wishlist
              </div>

              <div
                onClick={() => { logout(); window.location.href = "/login"; }}
                style={{
                  padding: "10px 20px",
                  fontSize: "13.5px",
                  fontWeight: "500",
                  color: "#64748b",
                  borderLeft: "3px solid transparent",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  marginTop: "10px"
                }}
              >
                🚪 Logout
              </div>
            </div>
          </div>

          {/* Right Main Content Card */}
          <div style={{ flex: 1, minWidth: "300px", backgroundColor: "#ffffff", borderRadius: "8px", border: "1px solid #e2e8f0", padding: "24px", minHeight: "450px" }}>
            
            {/* TAB: DASHBOARD / OVERVIEW */}
            {activeTab === "dashboard" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h2 style={{ fontSize: "20px", fontWeight: "900", color: "#1e293b", margin: 0 }}>
                      👋 Welcome back, {user?.name || "Customer"}!
                    </h2>
                    <p style={{ fontSize: "13px", color: "#64748b", margin: "4px 0 0 0" }}>
                      Manage your beauty purchases, track parcels in real time, and redeem reward points.
                    </p>
                  </div>
                  <span style={{ backgroundColor: "#fdf2f8", color: "#e63b7a", border: "1px solid #fbcfe8", padding: "4px 12px", borderRadius: "20px", fontSize: "12px", fontWeight: "800" }}>
                    ⭐ Verified Customer Account
                  </span>
                </div>

                {liveSyncToast && (
                  <div style={{ backgroundColor: "#eff6ff", border: "1px solid #93c5fd", color: "#1e40af", padding: "10px 14px", borderRadius: "8px", fontSize: "13px", fontWeight: "700", marginBottom: "16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>🔔 {liveSyncToast}</span>
                    <button type="button" onClick={() => setLiveSyncToast("")} style={{ background: "none", border: "none", color: "#1e40af", cursor: "pointer", fontWeight: "900" }}>✕</button>
                  </div>
                )}

                {/* 5 Real KPI Stats Cards */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "14px", marginBottom: "24px" }}>
                  <div style={{ backgroundColor: "#f8fafc", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                    <div style={{ fontSize: "22px", marginBottom: "4px" }}>📦</div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: "#64748b", textTransform: "uppercase" }}>Total Orders</div>
                    <div style={{ fontSize: "20px", fontWeight: "900", color: "#1e293b" }}>{stats.totalOrders}</div>
                  </div>

                  <div style={{ backgroundColor: "#fdf2f8", padding: "16px", borderRadius: "10px", border: "1px solid #fbcfe8" }}>
                    <div style={{ fontSize: "22px", marginBottom: "4px" }}>💎</div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: "#db2777", textTransform: "uppercase" }}>Reward Points</div>
                    <div style={{ fontSize: "20px", fontWeight: "900", color: "#e63b7a" }}>{pointsData.points || stats.rewardPoints} <span style={{ fontSize: "11px", fontWeight: "600", color: "#9d174d" }}>(৳{pointsData.points || stats.rewardPoints})</span></div>
                  </div>

                  <div style={{ backgroundColor: "#f0f9ff", padding: "16px", borderRadius: "10px", border: "1px solid #bae6fd" }}>
                    <div style={{ fontSize: "22px", marginBottom: "4px" }}>🚚</div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: "#0369a1", textTransform: "uppercase" }}>Active Parcels</div>
                    <div style={{ fontSize: "20px", fontWeight: "900", color: "#0284c7" }}>{stats.activeParcels}</div>
                  </div>

                  <div style={{ backgroundColor: "#f0fdf4", padding: "16px", borderRadius: "10px", border: "1px solid #bbf7d0" }}>
                    <div style={{ fontSize: "22px", marginBottom: "4px" }}>✅</div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: "#15803d", textTransform: "uppercase" }}>Delivered</div>
                    <div style={{ fontSize: "20px", fontWeight: "900", color: "#16a34a" }}>{stats.deliveredOrders}</div>
                  </div>

                  <div style={{ backgroundColor: "#fffbeb", padding: "16px", borderRadius: "10px", border: "1px solid #fde68a" }}>
                    <div style={{ fontSize: "22px", marginBottom: "4px" }}>⏳</div>
                    <div style={{ fontSize: "11px", fontWeight: "700", color: "#b45309", textTransform: "uppercase" }}>Pending</div>
                    <div style={{ fontSize: "20px", fontWeight: "900", color: "#d97706" }}>{stats.pendingOrders}</div>
                  </div>
                </div>

                {/* Quick Action: Live Track an Order */}
                <div style={{ backgroundColor: "#f1f5f9", padding: "18px", borderRadius: "10px", border: "1px solid #cbd5e1", marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
                  <div>
                    <h4 style={{ margin: "0 0 4px 0", fontSize: "14px", fontWeight: "800", color: "#1e293b" }}>
                      🔍 Instant Order & Parcel Tracking
                    </h4>
                    <p style={{ margin: 0, fontSize: "12.5px", color: "#64748b" }}>
                      Enter your order number or select from your recent purchases to track live delivery dispatch.
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <input
                      type="text"
                      placeholder="e.g. 6998372"
                      value={trackingOrderNumber}
                      onChange={(e) => setTrackingOrderNumber(e.target.value)}
                      style={{ padding: "8px 12px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px", outline: "none" }}
                    />
                    <button
                      onClick={() => {
                        setActiveTab("tracking");
                        handleTrackSpecificOrder();
                      }}
                      style={{ backgroundColor: "#e63b7a", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "6px", fontWeight: "800", fontSize: "12.5px", cursor: "pointer" }}
                    >
                      Track Now →
                    </button>
                  </div>
                </div>

                {/* Recent Orders Preview */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                    <h4 style={{ fontSize: "14px", fontWeight: "800", color: "#1e293b", margin: 0 }}>Recent Orders</h4>
                    {orders.length > 0 && (
                      <button
                        onClick={() => setActiveTab("orders")}
                        style={{ background: "none", border: "none", color: "#e63b7a", fontWeight: "700", fontSize: "12.5px", cursor: "pointer" }}
                      >
                        View All Orders ({orders.length}) →
                      </button>
                    )}
                  </div>
                  {orders.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "30px", backgroundColor: "#f8fafc", borderRadius: "8px", color: "#64748b", fontSize: "13px" }}>
                      No recent orders. <Link href="/shop" style={{ color: "#e63b7a", fontWeight: "700" }}>Start Shopping</Link>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {orders.slice(0, 3).map((ord) => (
                        <div key={ord.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderRadius: "8px", border: "1px solid #f1f5f9", backgroundColor: "#f8fafc", flexWrap: "wrap", gap: "8px" }}>
                          <div>
                            <span style={{ fontWeight: "800", color: "#1e293b", fontSize: "13.5px" }}>Order #{ord.orderNumber}</span>
                            <span style={{ fontSize: "12px", color: "#64748b", display: "block" }}>{new Date(ord.createdAt).toLocaleDateString()} • Tk {ord.total}</span>
                          </div>
                          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <span style={{ fontSize: "11px", fontWeight: "800", padding: "2px 8px", borderRadius: "10px", ...getStatusBadgeStyle(ord.orderStatus) }}>
                              {ord.customerStatusDisplay || formatCustomerOrderStatus(ord.orderStatus)}
                            </span>
                            <button
                              onClick={() => {
                                setTrackingOrderNumber(ord.orderNumber);
                                setActiveTab("tracking");
                                handleTrackSpecificOrder(ord.orderNumber);
                              }}
                              style={{ backgroundColor: "#ffffff", border: "1px solid #cbd5e1", padding: "4px 10px", borderRadius: "5px", fontSize: "11.5px", fontWeight: "700", cursor: "pointer", color: "#0284c7" }}
                            >
                              Track ↗
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* In-App Notifications Feed */}
                <div style={{ marginTop: "24px", borderTop: "1px solid #f1f5f9", paddingTop: "18px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                    <h4 style={{ fontSize: "14px", fontWeight: "800", color: "#1e293b", margin: 0 }}>
                      🔔 Order Notifications {unreadNotifications > 0 && (
                        <span style={{ backgroundColor: "#e63b7a", color: "#fff", padding: "2px 7px", borderRadius: "10px", fontSize: "11px", marginLeft: "6px" }}>
                          {unreadNotifications} new
                        </span>
                      )}
                    </h4>
                    {unreadNotifications > 0 && (
                      <button
                        type="button"
                        onClick={() => handleMarkNotificationsRead()}
                        style={{ background: "none", border: "none", color: "#0284c7", fontWeight: "700", fontSize: "12px", cursor: "pointer" }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifications.length === 0 ? (
                    <div style={{ fontSize: "12.5px", color: "#64748b", backgroundColor: "#f8fafc", padding: "12px 14px", borderRadius: "8px" }}>
                      Real-time status notifications for your orders will appear here.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      {notifications.slice(0, 6).map((n: any) => (
                        <div
                          key={n.id}
                          style={{
                            padding: "10px 14px",
                            borderRadius: "8px",
                            border: n.isRead ? "1px solid #e2e8f0" : "1px solid #f9a8d4",
                            backgroundColor: n.isRead ? "#f8fafc" : "#fdf2f8",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "10px",
                            flexWrap: "wrap",
                          }}
                        >
                          <div>
                            <div style={{ fontSize: "13px", fontWeight: n.isRead ? "600" : "800", color: "#0f172a" }}>
                              {n.title}: {n.message}
                            </div>
                            <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                              {new Date(n.createdAt).toLocaleString()}
                            </div>
                          </div>
                          {n.orderNumber && (
                            <button
                              type="button"
                              onClick={() => {
                                handleMarkNotificationsRead(n.id);
                                setTrackingOrderNumber(n.orderNumber);
                                setActiveTab("tracking");
                                handleTrackSpecificOrder(n.orderNumber);
                              }}
                              style={{ backgroundColor: "#ffffff", border: "1px solid #cbd5e1", padding: "4px 10px", borderRadius: "5px", fontSize: "11.5px", fontWeight: "700", cursor: "pointer", color: "#e63b7a" }}
                            >
                              View Order
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: LIVE ORDER TRACKING */}
            {activeTab === "tracking" && (
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1e293b", margin: "0 0 4px 0" }}>
                  🚚 Real-Time Order & Courier Tracking
                </h2>
                <p style={{ fontSize: "13px", color: "#64748b", margin: "0 0 20px 0" }}>
                  Track your parcel from warehouse packaging to your doorstep.
                </p>

                <div style={{ display: "flex", gap: "10px", marginBottom: "20px", maxWidth: "500px" }}>
                  <input
                    type="text"
                    placeholder="Enter Order Number (e.g. 6998372)"
                    value={trackingOrderNumber}
                    onChange={(e) => setTrackingOrderNumber(e.target.value)}
                    style={{ flex: 1, padding: "10px 14px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13.5px", outline: "none" }}
                  />
                  <button
                    onClick={() => handleTrackSpecificOrder()}
                    disabled={trackingLoading || !trackingOrderNumber.trim()}
                    style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "10px 20px", borderRadius: "8px", fontWeight: "800", fontSize: "13px", cursor: trackingLoading ? "wait" : "pointer" }}
                  >
                    {trackingLoading ? "Tracking..." : "Track Parcel"}
                  </button>
                </div>

                {trackingError && (
                  <div style={{ backgroundColor: "#fee2e2", color: "#dc2626", border: "1px solid #fecaca", padding: "12px", borderRadius: "8px", fontSize: "13px", fontWeight: "600", marginBottom: "20px" }}>
                    ⚠️ {trackingError}
                  </div>
                )}

                {trackedOrderResult ? (
                  <div style={{ backgroundColor: "#f8fafc", borderRadius: "10px", border: "1px solid #e2e8f0", padding: "24px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", borderBottom: "1px solid #e2e8f0", paddingBottom: "16px", marginBottom: "20px" }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "900", color: "#0f172a" }}>
                          Order #{trackedOrderResult.orderNumber}
                        </h3>
                        <span style={{ fontSize: "12px", color: "#64748b" }}>
                          Status: <strong style={{ color: "#e63b7a" }}>{trackedOrderResult.customerStatusDisplay || formatCustomerOrderStatus(trackedOrderResult.orderStatus)}</strong> • Total: ৳{trackedOrderResult.total}
                        </span>
                      </div>
                      {trackedOrderResult.scheduledDate && (
                        <div style={{ backgroundColor: "#f3e8ff", border: "1px solid #d8b4fe", color: "#6b21a8", padding: "4px 12px", borderRadius: "20px", fontSize: "12px", fontWeight: "800" }}>
                          📅 Scheduled: {new Date(trackedOrderResult.scheduledDate).toLocaleDateString()} ({trackedOrderResult.deliveryTimeSlot || "Anytime"})
                        </div>
                      )}
                    </div>

                    {trackedOrderResult.customerNote && (
                      <div style={{ backgroundColor: "#fdf2f8", border: "1px solid #fbcfe8", color: "#9d174d", padding: "10px 14px", borderRadius: "8px", fontSize: "12.5px", fontWeight: "700", marginBottom: "16px" }}>
                        📝 Note from GlowGoodly: {trackedOrderResult.customerNote}
                      </div>
                    )}

                    {/* Step Tracker Visual (Honest progression for exception & terminal states) */}
                    {(() => {
                      const rawSt = String(trackedOrderResult.orderStatus || "Pending").trim().toLowerCase();
                      if (rawSt === "cancelled") {
                        return (
                          <div style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", padding: "12px 16px", borderRadius: "8px", fontSize: "13px", fontWeight: "700", margin: "16px 0" }}>
                            ⛔ This order has been cancelled.
                          </div>
                        );
                      }
                      if (rawSt === "no answer" || rawSt === "on hold") {
                        return (
                          <div style={{ backgroundColor: "#fff7ed", border: "1px solid #fed7aa", color: "#9a3412", padding: "12px 16px", borderRadius: "8px", fontSize: "13px", fontWeight: "700", margin: "16px 0" }}>
                            {rawSt === "no answer"
                              ? "📞 Unable to Reach You: Our team attempted to call you to confirm delivery details."
                              : "⏸️ Order On Hold: Your order is temporarily on hold while awaiting confirmation."}
                          </div>
                        );
                      }
                      const steps = [
                        { key: "pending", label: "Order Placed" },
                        { key: "calling", label: "Contacting" },
                        { key: "confirmed", label: "Order Confirmed" },
                        { key: "scheduled", label: "Scheduled" },
                        { key: "processing", label: "Preparing" },
                        { key: "shipped", label: "Shipped" },
                        { key: "delivered", label: "Delivered" },
                      ];
                      const idxLookup = rawSt === "confirm details" ? 1 : steps.findIndex(s => s.key === rawSt);
                      const activeStepIdx = idxLookup >= 0 ? idxLookup : 0;

                      return (
                        <div style={{ margin: "24px 0", overflowX: "auto" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", position: "relative", minWidth: "480px" }}>
                            {steps.map((st, idx) => {
                              const isCompleted = idx <= activeStepIdx;
                              return (
                                <div key={st.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", zIndex: 1, flex: 1 }}>
                                  <div style={{
                                    width: "28px",
                                    height: "28px",
                                    borderRadius: "50%",
                                    backgroundColor: isCompleted ? "#e63b7a" : "#e2e8f0",
                                    color: isCompleted ? "#ffffff" : "#64748b",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontSize: "12px",
                                    fontWeight: "800",
                                    marginBottom: "6px"
                                  }}>
                                    {isCompleted ? "✓" : (idx + 1)}
                                  </div>
                                  <span style={{ fontSize: "10.5px", fontWeight: isCompleted ? "800" : "500", color: isCompleted ? "#1e293b" : "#94a3b8", textAlign: "center" }}>
                                    {st.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Customer-Visible Timeline */}
                    {Array.isArray(trackedOrderResult.activities) && trackedOrderResult.activities.length > 0 && (
                      <div style={{ marginTop: "16px", backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "12px 14px" }}>
                        <div style={{ fontSize: "12px", fontWeight: "800", color: "#475569", marginBottom: "8px", textTransform: "uppercase" }}>
                          🕒 Recent Order Updates
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                          {trackedOrderResult.activities.slice(0, 6).map((act: any) => (
                            <div key={act.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", borderBottom: "1px dashed #f1f5f9", paddingBottom: "4px" }}>
                              <span style={{ fontWeight: "700", color: "#1e293b" }}>
                                {act.customerStatusDisplay || act.action || act.newStatus}
                                {act.notes ? ` — ${act.notes}` : ""}
                              </span>
                              <span style={{ color: "#94a3b8", fontSize: "11px" }}>{new Date(act.createdAt).toLocaleString()}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Verified Pathao Courier Box (shown ONLY with genuine consignment) */}
                    {trackedOrderResult.consignmentId && (
                      <div style={{ marginTop: "20px", backgroundColor: "#f0fdf4", border: "1.5px solid #86efac", borderRadius: "8px", padding: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                          <div>
                            <div style={{ fontSize: "12px", fontWeight: "800", color: "#15803d" }}>🚴 PATHAO COURIER DISPATCH</div>
                            <div style={{ fontSize: "13px", fontWeight: "700", color: "#166534", marginTop: "2px" }}>
                              Partner: {trackedOrderResult.courierName || "Pathao Courier"} • Consignment: {trackedOrderResult.consignmentId}
                            </div>
                            {trackedOrderResult.courierStatus && (
                              <div style={{ fontSize: "12px", color: "#15803d", marginTop: "2px" }}>
                                Courier Status: <strong>{trackedOrderResult.courierStatus}</strong>
                              </div>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            {trackedOrderResult.id && (
                              <button
                                type="button"
                                onClick={() => handleRefreshPathaoStatus(trackedOrderResult.id)}
                                disabled={pathaoSyncLoading}
                                style={{ backgroundColor: "#ffffff", color: "#15803d", border: "1px solid #86efac", padding: "6px 12px", borderRadius: "6px", fontSize: "12px", fontWeight: "800", cursor: "pointer" }}
                              >
                                {pathaoSyncLoading ? "Checking Pathao..." : "🔄 Refresh Courier Status"}
                              </button>
                            )}
                            {trackedOrderResult.trackingLink && (
                              <a href={trackedOrderResult.trackingLink} target="_blank" rel="noopener noreferrer" style={{ backgroundColor: "#16a34a", color: "#ffffff", padding: "6px 14px", borderRadius: "6px", fontSize: "12px", fontWeight: "800", textDecoration: "none" }}>
                                Track on Pathao ↗
                              </a>
                            )}
                          </div>
                        </div>
                        {pathaoSyncMsg && (
                          <div style={{ fontSize: "12px", color: "#166534", fontWeight: "600" }}>
                            {pathaoSyncMsg}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ padding: "40px", textAlign: "center", color: "#94a3b8", backgroundColor: "#f8fafc", borderRadius: "10px", border: "1px dashed #cbd5e1" }}>
                    <div style={{ fontSize: "36px", marginBottom: "8px" }}>📦</div>
                    <div style={{ fontSize: "14px", fontWeight: "700", color: "#475569" }}>No order searched yet</div>
                    <p style={{ fontSize: "12.5px", margin: "4px 0 0 0" }}>Enter your order number above to view real-time parcel dispatch status.</p>
                  </div>
                )}
              </div>
            )}

            {/* TAB: REWARD POINTS LEDGER */}
            {activeTab === "points" && (
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1e293b", margin: "0 0 4px 0" }}>
                  💎 GlowGoodly Reward Points & Benefits
                </h2>
                <p style={{ fontSize: "13px", color: "#64748b", margin: "0 0 20px 0" }}>
                  Earn points with every purchase. 1 Reward Point = 1 BDT direct discount!
                </p>

                {/* Big Reward Points Card */}
                <div style={{ background: "linear-gradient(135deg, #fdf2f8 0%, #fce7f3 100%)", border: "1.5px solid #fbcfe8", borderRadius: "12px", padding: "24px", marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "16px" }}>
                  <div>
                    <span style={{ fontSize: "12px", fontWeight: "800", color: "#be185d", textTransform: "uppercase" }}>Available Reward Balance</span>
                    <div style={{ fontSize: "32px", fontWeight: "900", color: "#e63b7a", lineHeight: "1.2" }}>
                      {pointsData.points || stats.rewardPoints} <span style={{ fontSize: "16px", fontWeight: "700" }}>Points</span>
                    </div>
                    <span style={{ fontSize: "13px", color: "#9d174d", fontWeight: "600" }}>
                      Equivalent Value: ৳ {pointsData.points || stats.rewardPoints}.00 BDT
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "20px" }}>
                    <div style={{ textAlign: "right" }}>
                      <span style={{ fontSize: "11px", fontWeight: "700", color: "#64748b" }}>LIFETIME EARNED</span>
                      <div style={{ fontSize: "16px", fontWeight: "800", color: "#15803d" }}>+{pointsData.totalEarned ?? pointsData.points ?? 0} pts</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <span style={{ fontSize: "11px", fontWeight: "700", color: "#64748b" }}>LIFETIME REDEEMED</span>
                      <div style={{ fontSize: "16px", fontWeight: "800", color: "#dc2626" }}>-{pointsData.totalRedeemed || 0} pts</div>
                    </div>
                  </div>
                </div>

                {/* Points Transactions History Table */}
                <h4 style={{ fontSize: "14px", fontWeight: "800", color: "#0f172a", marginBottom: "12px" }}>📜 Points Activity History</h4>
                {(!pointsData.transactions || pointsData.transactions.length === 0) ? (
                  <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8", backgroundColor: "#f8fafc", borderRadius: "8px", fontSize: "13px" }}>
                    No points transactions recorded yet. Place an order or complete tasks to earn rewards!
                  </div>
                ) : (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                    <thead>
                      <tr style={{ backgroundColor: "#f1f5f9", textAlign: "left" }}>
                        <th style={{ padding: "10px 12px" }}>Date</th>
                        <th style={{ padding: "10px 12px" }}>Type</th>
                        <th style={{ padding: "10px 12px" }}>Description</th>
                        <th style={{ padding: "10px 12px", textAlign: "right" }}>Points</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pointsData.transactions.map((tx: any) => (
                        <tr key={tx.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                          <td style={{ padding: "10px 12px", color: "#64748b", fontSize: "12px" }}>
                            {new Date(tx.createdAt).toLocaleDateString()}
                          </td>
                          <td style={{ padding: "10px 12px" }}>
                            <span style={{
                              padding: "2px 8px",
                              borderRadius: "10px",
                              fontSize: "11px",
                              fontWeight: "800",
                              backgroundColor: tx.type === "EARNED" ? "#dcfce7" : "#fee2e2",
                              color: tx.type === "EARNED" ? "#15803d" : "#dc2626"
                            }}>
                              {tx.type}
                            </span>
                          </td>
                          <td style={{ padding: "10px 12px", color: "#1e293b", fontWeight: "600" }}>{tx.description}</td>
                          <td style={{ padding: "10px 12px", textAlign: "right", fontWeight: "800", color: tx.type === "EARNED" ? "#16a34a" : "#dc2626" }}>
                            {tx.type === "EARNED" ? `+${tx.points}` : `-${tx.points}`} pts
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* TAB: MY LIST (WISHLIST) - EXACT MATCH TO SCREENSHOT */}
            {activeTab === "wishlist" && (
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1e293b", margin: "0 0 4px 0" }}>My List</h2>
                <p style={{ fontSize: "13px", color: "#64748b", margin: "0 0 20px 0" }}>
                  There are <strong style={{ color: "#ef4444" }}>{wishlistProducts.length}</strong> products in your My List
                </p>

                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {wishlistProducts.map((p) => {
                    const price = Number(p.price) || 4999;
                    const discPrice = Number(p.discountPrice) || 3999;
                    const discountPercent = p.discountPrice ? Math.round(((price - discPrice) / price) * 100) : 14;
                    const imageUrl = p.imageUrl || p.images?.[0]?.url || "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=400&q=80";

                    return (
                      <div 
                        key={p.id}
                        style={{
                          display: "flex",
                          gap: "16px",
                          border: "1px solid #f1f5f9",
                          borderRadius: "8px",
                          padding: "16px",
                          position: "relative",
                          backgroundColor: "#ffffff",
                          boxShadow: "0 1px 3px rgba(0,0,0,0.02)"
                        }}
                      >
                        {/* Remove Cross Button */}
                        <button
                          onClick={() => toggleWishlist(p.id)}
                          style={{
                            position: "absolute",
                            right: "14px",
                            top: "14px",
                            backgroundColor: "transparent",
                            border: "none",
                            fontSize: "16px",
                            fontWeight: "700",
                            color: "#94a3b8",
                            cursor: "pointer"
                          }}
                          title="Remove item"
                        >
                          ✕
                        </button>

                        <img 
                          src={imageUrl} 
                          alt={p.name} 
                          style={{ width: "110px", height: "110px", objectFit: "cover", borderRadius: "6px", border: "1px solid #e2e8f0" }} 
                        />

                        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: "4px", paddingRight: "30px" }}>
                          <span style={{ fontSize: "11px", fontWeight: "800", color: "#64748b", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                            {p.brandName || "EYEBOGLER"}
                          </span>
                          <Link href={`/product/${p.id}`} style={{ textDecoration: "none" }}>
                            <h4 style={{ fontSize: "14px", fontWeight: "700", color: "#1e293b", margin: 0, lineHeight: "1.3" }}>
                              {p.name}
                            </h4>
                          </Link>
                          <div style={{ color: "#eab308", fontSize: "12px", margin: "2px 0" }}>
                            ★★★★☆
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "14px" }}>
                            <span style={{ textDecoration: "line-through", color: "#94a3b8", fontWeight: "600" }}>
                              ৳{price}
                            </span>
                            <span style={{ fontWeight: "800", color: "#1e293b" }}>
                              ৳{discPrice}
                            </span>
                            <span style={{ color: "#ef4444", fontWeight: "800", fontSize: "12px" }}>
                              {discountPercent}% OFF
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {wishlistProducts.length === 0 && (
                    <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
                      <p style={{ fontSize: "14px", fontWeight: "600", marginBottom: "15px" }}>Your My List is empty.</p>
                      <Link href="/shop" style={{ display: "inline-block", backgroundColor: "#ef4444", color: "#ffffff", padding: "10px 20px", borderRadius: "20px", fontWeight: "700", fontSize: "13px", textDecoration: "none" }}>
                        Browse Shop
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            )}
            {/* TAB: ORDERS */}
            {activeTab === "orders" && (
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1e293b", margin: "0 0 20px 0" }}>
                  Order History & Live Courier Tracking
                </h2>

                {loading ? (
                  <GlowLoader text="Loading Order History..." subtext="Retrieving your orders & live courier tracking" />
                ) : orders.length === 0 ? (
                  <div style={{ backgroundColor: "#ffffff", padding: "40px", borderRadius: "12px", border: "1px solid #edf2f7", textAlign: "center" }}>
                    <p style={{ fontSize: "15px", color: "#718096", fontWeight: "600", marginBottom: "15px" }}>You haven't placed any orders yet.</p>
                    <Link href="/shop" style={{ display: "inline-block", backgroundColor: "#e52860", color: "#ffffff", padding: "10px 24px", borderRadius: "20px", fontWeight: "800", fontSize: "13px", textDecoration: "none" }}>
                      START SHOPPING NOW
                    </Link>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                    {orders.map((ord) => {
                      const isShipped = ord.orderStatus === "Shipped" || ord.orderStatus === "Send to Delivery" || Boolean(ord.trackingLink);
                      return (
                        <div 
                          key={ord.id}
                          style={{
                            backgroundColor: "#ffffff",
                            borderRadius: "12px",
                            border: "1px solid #e2e8f0",
                            padding: "24px",
                            boxShadow: "0 4px 15px rgba(0,0,0,0.02)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "16px"
                          }}
                        >
                          {/* Order Top Bar */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "10px", borderBottom: "1px solid #edf2f7", paddingBottom: "14px" }}>
                            <div>
                              <span style={{ fontSize: "16px", fontWeight: "900", color: "#0e1e38" }}>
                                Order #{ord.orderNumber}
                              </span>
                              <span style={{ fontSize: "12.5px", color: "#718096", display: "block", marginTop: "2px", fontWeight: "600" }}>
                                Placed on: {new Date(ord.createdAt).toLocaleString()}
                              </span>
                            </div>

                            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                              {ord.scheduledDate && (
                                <span style={{ fontSize: "11px", fontWeight: "800", backgroundColor: "#f3e8ff", color: "#6b21a8", border: "1px solid #d8b4fe", padding: "3px 8px", borderRadius: "12px" }}>
                                  📅 Scheduled: {new Date(ord.scheduledDate).toLocaleDateString()}
                                </span>
                              )}
                              <span style={{ fontSize: "12px", fontWeight: "800", padding: "4px 12px", borderRadius: "20px", ...getStatusBadgeStyle(ord.orderStatus) }}>
                                {ord.customerStatusDisplay || formatCustomerOrderStatus(ord.orderStatus)}
                              </span>
                            </div>
                          </div>

                          {/* Items Summary */}
                          <div>
                            <h4 style={{ fontSize: "13px", fontWeight: "800", color: "#4a5568", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.5px" }}>Ordered Items</h4>
                            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                              {ord.orderItems?.map((item: any, idx: number) => (
                                <div key={idx} style={{ display: "flex", justifyContent: "space-between", fontSize: "13.5px", color: "#2d3748" }}>
                                  <span><strong style={{ color: "#e52860" }}>{item.quantity}x</strong> {item.productName} ({item.variantName})</span>
                                  <span style={{ fontWeight: "700" }}>BDT {item.total}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Address & Delivery Info */}
                          <div style={{ backgroundColor: "#f8fafc", padding: "12px 16px", borderRadius: "8px", fontSize: "13px", color: "#4a5568" }}>
                            <strong style={{ color: "#2d3748" }}>Customer Name:</strong> {ord.customerName} | <strong style={{ color: "#2d3748" }}>Phone:</strong> {ord.customerPhone} <br />
                            <strong style={{ color: "#2d3748" }}>Delivery Address:</strong> {ord.address} ({ord.zone})
                          </div>

                          {/* 1-HOUR EDIT COUNTDOWN TIMER & EDIT BUTTON */}
                          {(() => {
                            const createdAtMs = new Date(ord.createdAt).getTime();
                            const elapsedSeconds = Math.floor((nowMs - createdAtMs) / 1000);
                            const remainingSeconds = Math.max(0, 3600 - elapsedSeconds);
                            const canEdit = remainingSeconds > 0 && (ord.orderStatus === "Pending" || ord.orderStatus === "Processing");
                            const minutesLeft = Math.floor(remainingSeconds / 60);
                            const secondsLeft = remainingSeconds % 60;

                            return (
                              <div style={{ marginTop: "4px" }}>
                                {canEdit ? (
                                  <div style={{ backgroundColor: "#eff6ff", border: "1.5px solid #3b82f6", padding: "12px 16px", borderRadius: "8px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                                    <div style={{ fontSize: "13px", fontWeight: "700", color: "#1d4ed8" }}>
                                      ⏳ 1-Hour Order Edit Window: <strong>{minutesLeft}m {secondsLeft.toString().padStart(2, "0")}s remaining</strong>
                                    </div>
                                    <button 
                                      onClick={() => { 
                                        setEditingOrderId(ord.id); 
                                        setEditForm({ customerName: ord.customerName, customerPhone: ord.customerPhone, address: ord.address }); 
                                      }}
                                      style={{ backgroundColor: "#2563eb", color: "#ffffff", border: "none", padding: "8px 16px", borderRadius: "6px", fontSize: "12.5px", fontWeight: "800", cursor: "pointer" }}
                                    >
                                      ✏️ EDIT ORDER
                                    </button>
                                  </div>
                                ) : (
                                  <div style={{ fontSize: "12px", color: "#94a3b8", fontWeight: "600", fontStyle: "italic" }}>
                                    🔒 Order edit window expired (Locked for delivery)
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* INLINE EDIT ORDER FORM */}
                          {editingOrderId === ord.id && (
                            <div style={{ backgroundColor: "#f0fdf4", border: "1.5px solid #16a34a", padding: "16px", borderRadius: "8px", marginTop: "8px", display: "flex", flexDirection: "column", gap: "12px" }}>
                              <h4 style={{ fontSize: "14px", fontWeight: "800", color: "#15803d", margin: 0 }}>Edit Order Shipping Details</h4>
                              <div>
                                <label style={{ fontSize: "11px", fontWeight: "700", color: "#166534", display: "block" }}>CUSTOMER NAME</label>
                                <input type="text" value={editForm.customerName} onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })} style={{ width: "100%", padding: "8px", border: "1px solid #bbf7d0", borderRadius: "4px", fontSize: "13px" }} />
                              </div>
                              <div>
                                <label style={{ fontSize: "11px", fontWeight: "700", color: "#166534", display: "block" }}>CUSTOMER PHONE</label>
                                <input type="text" value={editForm.customerPhone} onChange={(e) => setEditForm({ ...editForm, customerPhone: e.target.value })} style={{ width: "100%", padding: "8px", border: "1px solid #bbf7d0", borderRadius: "4px", fontSize: "13px" }} />
                              </div>
                              <div>
                                <label style={{ fontSize: "11px", fontWeight: "700", color: "#166534", display: "block" }}>DELIVERY ADDRESS</label>
                                <textarea rows={2} value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} style={{ width: "100%", padding: "8px", border: "1px solid #bbf7d0", borderRadius: "4px", fontSize: "13px" }} />
                              </div>
                              <div style={{ display: "flex", gap: "10px" }}>
                                <button 
                                  onClick={async () => {
                                    const token = localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token");
                                    try {
                                      const res = await fetch(`${API_BASE}/orders/${ord.id}/customer-edit`, {
                                        method: "PUT",
                                        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                        body: JSON.stringify(editForm)
                                      });
                                      const data = await res.json();
                                      if (res.ok) {
                                        setOrders(prev => prev.map(o => o.id === ord.id ? { ...o, ...editForm } : o));
                                        setEditingOrderId(null);
                                        alert("Order details updated successfully!");
                                      } else {
                                        alert(data.error || "Failed to update order");
                                      }
                                    } catch (e) { alert("Error updating order"); }
                                  }}
                                  style={{ backgroundColor: "#16a34a", color: "#ffffff", border: "none", padding: "8px 16px", borderRadius: "4px", fontWeight: "800", cursor: "pointer", fontSize: "12px" }}
                                >
                                  SAVE CHANGES
                                </button>
                                <button onClick={() => setEditingOrderId(null)} style={{ backgroundColor: "#e2e8f0", color: "#475569", border: "none", padding: "8px 14px", borderRadius: "4px", fontWeight: "700", cursor: "pointer", fontSize: "12px" }}>
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}

                          {ord.customerNote && (
                            <div style={{ backgroundColor: "#fdf2f8", border: "1px solid #fbcfe8", borderRadius: "8px", padding: "10px 14px", fontSize: "12.5px", fontWeight: "700", color: "#9d174d" }}>
                              📝 Store Update: {ord.customerNote}
                            </div>
                          )}

                          {/* Verified Courier Tracking Box */}
                          {(ord.consignmentId || ord.trackingLink || isShipped) && (
                            <div 
                              style={{
                                backgroundColor: "#f0f7ff",
                                border: "1.5px solid #bee3f8",
                                borderRadius: "10px",
                                padding: "16px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "8px"
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span style={{ fontSize: "20px" }}>🚚</span>
                                <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "900", color: "#2b6cb0" }}>
                                  {ord.consignmentId ? `Parcel Dispatched via ${ord.courierName || "Pathao Courier"}` : "Parcel Handed Over For Delivery"}
                                </h4>
                              </div>
                              {ord.consignmentId ? (
                                <p style={{ margin: 0, fontSize: "12.5px", color: "#1e3a8a", fontWeight: "700" }}>
                                  Consignment ID: {ord.consignmentId} {ord.courierStatus ? `• Status: ${ord.courierStatus}` : ""}
                                </p>
                              ) : (
                                <p style={{ margin: 0, fontSize: "12.5px", color: "#4a5568", fontWeight: "600" }}>
                                  Courier tracking details will appear once Pathao confirms the consignment.
                                </p>
                              )}
                              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
                                {ord.trackingLink && (
                                  <a 
                                    href={ord.trackingLink} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    style={{
                                      display: "inline-block",
                                      backgroundColor: "#2b6cb0",
                                      color: "#ffffff",
                                      fontWeight: "800",
                                      padding: "8px 16px",
                                      borderRadius: "6px",
                                      fontSize: "12.5px",
                                      textDecoration: "none"
                                    }}
                                  >
                                    🔗 TRACK LIVE ON PATHAO →
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTrackingOrderNumber(ord.orderNumber);
                                    setActiveTab("tracking");
                                    handleTrackSpecificOrder(ord.orderNumber);
                                  }}
                                  style={{ backgroundColor: "#ffffff", color: "#2b6cb0", border: "1px solid #93c5fd", padding: "8px 14px", borderRadius: "6px", fontSize: "12px", fontWeight: "800", cursor: "pointer" }}
                                >
                                  Live Order Tracker
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Total Row */}
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "10px", borderTop: "1px solid #edf2f7" }}>
                            <span style={{ fontSize: "13px", color: "#718096", fontWeight: "700" }}>Payment: {ord.paymentMethod} ({ord.paymentStatus})</span>
                            <span style={{ fontSize: "18px", fontWeight: "900", color: "#e52860" }}>Total: BDT {ord.total}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB: PROFILE & SECURITY */}
            {activeTab === "profile" && (
              <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                {/* Profile Info Card */}
                <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1a202c", margin: "0 0 16px 0" }}>Customer Profile Information</h2>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", fontSize: "14px" }}>
                    <div>
                      <label style={{ fontSize: "11.5px", color: "#718096", fontWeight: "700", display: "block" }}>FULL NAME</label>
                      <span style={{ fontSize: "15px", fontWeight: "800", color: "#2d3748" }}>{user?.name || "Customer"}</span>
                    </div>
                    <div>
                      <label style={{ fontSize: "11.5px", color: "#718096", fontWeight: "700", display: "block" }}>EMAIL ADDRESS</label>
                      <span style={{ fontWeight: "700", color: "#2d3748" }}>{user?.email || "Not provided"}</span>
                    </div>
                    <div>
                      <label style={{ fontSize: "11.5px", color: "#718096", fontWeight: "700", display: "block" }}>PHONE NUMBER</label>
                      <span style={{ fontWeight: "700", color: "#2d3748" }}>{user?.phone || "Not provided"}</span>
                    </div>
                    <div>
                      <label style={{ fontSize: "11.5px", color: "#718096", fontWeight: "700", display: "block" }}>ACCOUNT STATUS</label>
                      <span style={{ fontWeight: "800", color: "#16a34a" }}>Active Customer</span>
                    </div>
                  </div>
                </div>

                {/* Change Password Security Form */}
                <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <h3 style={{ fontSize: "16px", fontWeight: "800", color: "#1e293b", margin: "0 0 6px 0" }}>
                    🔒 Change Account Password
                  </h3>
                  <p style={{ fontSize: "12.5px", color: "#64748b", margin: "0 0 16px 0" }}>
                    Ensure your account stays protected by using a strong, unique password.
                  </p>

                  {pwMessage && (
                    <div style={{ backgroundColor: "#dcfce7", color: "#15803d", border: "1px solid #86efac", padding: "10px 14px", borderRadius: "8px", fontSize: "13px", fontWeight: "700", marginBottom: "14px" }}>
                      ✅ {pwMessage}
                    </div>
                  )}
                  {pwError && (
                    <div style={{ backgroundColor: "#fee2e2", color: "#dc2626", border: "1px solid #fecaca", padding: "10px 14px", borderRadius: "8px", fontSize: "13px", fontWeight: "700", marginBottom: "14px" }}>
                      ⚠️ {pwError}
                    </div>
                  )}

                  <form onSubmit={handleChangePassword} style={{ display: "flex", flexDirection: "column", gap: "12px", maxWidth: "420px" }}>
                    <div>
                      <label style={{ fontSize: "12px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>CURRENT PASSWORD *</label>
                      <input
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Enter current password"
                        style={{ width: "100%", padding: "10px 12px", fontSize: "13px", border: "1px solid #cbd5e1", borderRadius: "6px", outline: "none" }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "12px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>NEW PASSWORD (MIN. 6 CHARACTERS) *</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Enter new strong password"
                        style={{ width: "100%", padding: "10px 12px", fontSize: "13px", border: "1px solid #cbd5e1", borderRadius: "6px", outline: "none" }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: "12px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>CONFIRM NEW PASSWORD *</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-type new password"
                        style={{ width: "100%", padding: "10px 12px", fontSize: "13px", border: "1px solid #cbd5e1", borderRadius: "6px", outline: "none" }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pwLoading}
                      style={{
                        backgroundColor: "#e63b7a",
                        color: "#fff",
                        border: "none",
                        padding: "11px 20px",
                        borderRadius: "6px",
                        fontWeight: "800",
                        fontSize: "13.5px",
                        cursor: pwLoading ? "wait" : "pointer",
                        alignSelf: "flex-start",
                        marginTop: "6px",
                        boxShadow: "0 2px 8px rgba(230,59,122,0.3)"
                      }}
                    >
                      {pwLoading ? "Updating Password..." : "Update Password 🔐"}
                    </button>
                  </form>
                </div>
              </div>
            )}
            {activeTab === "address" && (
              <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(0,0,0,0.02)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
                  <div>
                    <h2 style={{ fontSize: "18px", fontWeight: "800", color: "#1e293b", margin: 0 }}>Saved Shipping Address Book</h2>
                    <p style={{ fontSize: "12.5px", color: "#64748b", margin: "2px 0 0 0" }}>Manage your delivery destinations for rapid 1-click checkout.</p>
                  </div>
                  {!showAddressForm && (
                    <button
                      onClick={() => {
                        setAddressTitle("Home");
                        setAddressInput(user?.address || "");
                        setCityInput(user?.city || "Dhaka");
                        setAreaInput(user?.area || "");
                        setPhoneInput(user?.phone || "");
                        setShowAddressForm(true);
                      }}
                      style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "8px 16px", borderRadius: "6px", fontSize: "12.5px", fontWeight: "800", cursor: "pointer" }}
                    >
                      + Add New Address
                    </button>
                  )}
                </div>

                {showAddressForm ? (
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    const token = localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || localStorage.getItem("token");
                    if (!token) return;
                    setSavingAddress(true);
                    try {
                      const res = await fetch(`${API_BASE}/auth/addresses`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                        body: JSON.stringify({
                          title: addressTitle,
                          address: addressInput,
                          city: cityInput,
                          area: areaInput,
                          zone: zoneInput,
                          phone: phoneInput,
                          isDefault: isDefaultInput
                        })
                      });
                      const data = await res.json();
                      if (res.ok) {
                        fetchStatsAndPoints();
                        setShowAddressForm(false);
                      } else {
                        alert(data.error || "Failed to save address");
                      }
                    } catch (err: any) {
                      alert(err.message || "Network error");
                    } finally {
                      setSavingAddress(false);
                    }
                  }} style={{ backgroundColor: "#f8fafc", padding: "20px", borderRadius: "10px", border: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: "14px" }}>
                    <h4 style={{ fontSize: "14px", fontWeight: "800", color: "#0f172a", margin: 0 }}>Add New Shipping Address</h4>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                      <div>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>ADDRESS LABEL (e.g. Home, Office)</label>
                        <input
                          type="text"
                          required
                          value={addressTitle}
                          onChange={(e) => setAddressTitle(e.target.value)}
                          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>RECIPIENT CONTACT PHONE</label>
                        <input
                          type="text"
                          required
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                        />
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>FULL DELIVERY ADDRESS *</label>
                      <textarea
                        rows={2}
                        required
                        placeholder="House no, Road no, Area, Landmark..."
                        value={addressInput}
                        onChange={(e) => setAddressInput(e.target.value)}
                        style={{ width: "100%", padding: "10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                      />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px" }}>
                      <div>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>CITY / DISTRICT</label>
                        <input
                          type="text"
                          value={cityInput}
                          onChange={(e) => setCityInput(e.target.value)}
                          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>AREA / THANA</label>
                        <input
                          type="text"
                          placeholder="e.g. Dhanmondi, Gulshan"
                          value={areaInput}
                          onChange={(e) => setAreaInput(e.target.value)}
                          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", color: "#475569", display: "block", marginBottom: "4px" }}>DELIVERY ZONE</label>
                        <select
                          value={zoneInput}
                          onChange={(e) => setZoneInput(e.target.value)}
                          style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                        >
                          <option value="Inside Dhaka">Inside Dhaka (৳70)</option>
                          <option value="Dhaka Suburbs">Dhaka Suburbs (৳100)</option>
                          <option value="Outside Dhaka">Outside Dhaka (৳130)</option>
                        </select>
                      </div>
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#334155", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={isDefaultInput}
                        onChange={(e) => setIsDefaultInput(e.target.checked)}
                      />
                      Set as primary default address
                    </label>
                    <div style={{ display: "flex", gap: "10px", marginTop: "6px" }}>
                      <button
                        type="submit"
                        disabled={savingAddress}
                        style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "10px 22px", borderRadius: "6px", fontWeight: "800", fontSize: "13px", cursor: "pointer", boxShadow: "0 4px 12px rgba(230,59,122,0.3)" }}
                      >
                        {savingAddress ? "Saving..." : "Save Address 💾"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddressForm(false)}
                        style={{ backgroundColor: "#f1f5f9", color: "#64748b", border: "none", padding: "10px 18px", borderRadius: "6px", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    {addressesList.length > 0 ? (
                      addressesList.map((addr: any) => (
                        <div key={addr.id} style={{ border: addr.isDefault ? "1.5px solid #e63b7a" : "1px solid #e2e8f0", borderRadius: "8px", padding: "16px", backgroundColor: addr.isDefault ? "#fff0f5" : "#f8fafc", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                              <strong style={{ fontSize: "14px", color: "#1e293b" }}>{addr.title || "Address"}</strong>
                              {addr.isDefault && (
                                <span style={{ backgroundColor: "#e63b7a", color: "#ffffff", padding: "1px 6px", borderRadius: "10px", fontSize: "10px", fontWeight: "800" }}>DEFAULT</span>
                              )}
                            </div>
                            <p style={{ margin: 0, fontSize: "13px", color: "#334155" }}>
                              📍 {addr.address}{addr.area ? `, ${addr.area}` : ""}{addr.city ? `, ${addr.city}` : ""} ({addr.zone || "Inside Dhaka"})
                            </p>
                            <span style={{ fontSize: "12px", color: "#64748b" }}>📞 Phone: {addr.phone || user?.phone || "N/A"}</span>
                          </div>
                          <div style={{ display: "flex", gap: "8px" }}>
                            {!addr.isDefault && (
                              <button
                                onClick={async () => {
                                  const token = localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || localStorage.getItem("token");
                                  await fetch(`${API_BASE}/auth/addresses/${addr.id}/default`, { method: "PUT", headers: { Authorization: `Bearer ${token}` } });
                                  fetchStatsAndPoints();
                                }}
                                style={{ backgroundColor: "#ffffff", border: "1px solid #cbd5e1", padding: "4px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: "700", cursor: "pointer", color: "#0284c7" }}
                              >
                                Set Default
                              </button>
                            )}
                            <button
                              onClick={async () => {
                                if (!window.confirm("Delete this address?")) return;
                                const token = localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || localStorage.getItem("token");
                                await fetch(`${API_BASE}/auth/addresses/${addr.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
                                fetchStatsAndPoints();
                              }}
                              style={{ backgroundColor: "#fee2e2", border: "1px solid #fecaca", padding: "4px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: "700", cursor: "pointer", color: "#dc2626" }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))
                    ) : user?.address && user.address.trim() !== "" ? (
                      <div style={{ border: "1.5px solid #e2e8f0", borderRadius: "10px", padding: "16px", backgroundColor: "#f8fafc" }}>
                        <span style={{ backgroundColor: "#e2e8f0", color: "#334155", padding: "2px 8px", borderRadius: "10px", fontSize: "10.5px", fontWeight: "800", textTransform: "uppercase" }}>Primary Delivery Address</span>
                        <h4 style={{ fontSize: "14.5px", fontWeight: "800", color: "#0f172a", margin: "8px 0 4px 0" }}>{user.name}</h4>
                        <p style={{ fontSize: "13px", color: "#334155", margin: 0 }}>
                          📍 {user.address}{user.area ? `, ${user.area}` : ""}{user.city ? `, ${user.city}` : ""}
                        </p>
                        <p style={{ fontSize: "12px", color: "#64748b", margin: "6px 0 0 0" }}>
                          📞 Phone: {user.phone || "Not provided"}
                        </p>
                      </div>
                    ) : (
                      <div style={{ padding: "40px 20px", textAlign: "center", backgroundColor: "#f8fafc", borderRadius: "10px", border: "1px dashed #cbd5e1" }}>
                        <div style={{ fontSize: "32px", marginBottom: "8px" }}>📍</div>
                        <h3 style={{ fontSize: "15px", fontWeight: "800", color: "#1e293b", margin: "0 0 4px 0" }}>No Saved Addresses</h3>
                        <p style={{ fontSize: "12.5px", color: "#64748b", margin: "0 0 16px 0" }}>Add your delivery addresses for seamless 1-click checkout.</p>
                        <button
                          onClick={() => setShowAddressForm(true)}
                          style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "10px 22px", borderRadius: "20px", fontWeight: "800", fontSize: "12.5px", cursor: "pointer" }}
                        >
                          + Add New Address
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}


          </div>
        </div>

      </main>

      <Footer />
      <MobileNavbar />
    </>
  );
}
