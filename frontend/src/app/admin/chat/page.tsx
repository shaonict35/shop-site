"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MessageSquare,
  Send,
  ArrowLeft,
  Search,
  RefreshCw,
  User,
  Phone,
  Clock,
  CheckCheck,
  Check,
  Shield,
  LogOut,
  Sparkles,
  ExternalLink,
  ChevronRight
} from "lucide-react";
import { io, Socket } from "socket.io-client";
import { API_BASE, API_ROOT } from "../../../utils/api";
import { useApp } from "../../../context/AppContext";

interface ChatMessage {
  id: string;
  chatId: string;
  sender: string;
  message: string;
  createdAt: string;
  customerName?: string;
  customerPhone?: string;
}

interface ChatThread {
  id: string;
  chatId: string;
  displayName?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  lastMessage?: string;
  lastSender?: string;
  updatedAt: string;
  status?: "Open" | "Pending" | "Resolved";
  unread?: boolean;
}

const getAuthHeader = (explicitToken?: string | null): Record<string, string> => {
  let activeToken = explicitToken;
  if (!activeToken && typeof window !== "undefined") {
    activeToken =
      localStorage.getItem("glowgoodly_token") ||
      localStorage.getItem("gg_token") ||
      localStorage.getItem("glowgoodly_auth_token") ||
      localStorage.getItem("token") ||
      "";
  }
  if (activeToken === "null" || activeToken === "undefined") {
    activeToken = "";
  }
  const cleanToken = activeToken ? String(activeToken).replace(/^Bearer\s+/i, "").trim() : "";
  return cleanToken ? { Authorization: `Bearer ${cleanToken}` } : {};
};

const formatTime = (isoString?: string) => {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) {
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
};

const CANNED_REPLIES = [
  "Hello! How can we assist you today?",
  "Thank you for contacting GlowGoodly. We are looking into your query right away.",
  "Your order is confirmed and being prepared for delivery.",
  "Could you please share your order number or phone number?",
  "Is there anything else we can help you with today?"
];

export default function StandaloneAdminChat() {
  const router = useRouter();
  const { user: currentUser, token: contextToken, logout } = useApp();

  const [token, setToken] = useState<string>("");
  const [isStaffAuthenticated, setIsStaffAuthenticated] = useState<boolean>(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Chat Data State
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [replyText, setReplyText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isLoadingThreads, setIsLoadingThreads] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<"All" | "Open" | "Pending" | "Resolved">("All");
  const [threadStatuses, setThreadStatuses] = useState<Record<string, "Open" | "Pending" | "Resolved">>({});

  const chatBottomRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<Socket | null>(null);

  // 1. Initial Token & Role Check
  useEffect(() => {
    const activeToken =
      contextToken ||
      (typeof window !== "undefined"
        ? localStorage.getItem("glowgoodly_token") || localStorage.getItem("gg_token") || ""
        : "");

    if (activeToken) {
      setToken(activeToken);
      setIsStaffAuthenticated(true);
    } else {
      setIsStaffAuthenticated(false);
      setIsLoadingThreads(false);
    }
  }, [contextToken]);

  // Load Persisted Thread Statuses
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("gg_chat_thread_statuses");
        if (saved) setThreadStatuses(JSON.parse(saved));
      } catch (_) {}
    }
  }, []);

  const updateThreadStatus = (chatId: string, status: "Open" | "Pending" | "Resolved") => {
    setThreadStatuses(prev => {
      const updated = { ...prev, [chatId]: status };
      try {
        localStorage.setItem("gg_chat_thread_statuses", JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
  };

  // 2. Mobile In-Page Staff Login
  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword.trim()) {
      setLoginError("Please enter both email and password.");
      return;
    }
    setIsLoggingIn(true);
    setLoginError("");

    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Login failed. Please verify credentials.");
        setIsLoggingIn(false);
        return;
      }

      if (data.token) {
        localStorage.setItem("glowgoodly_token", data.token);
        localStorage.setItem("gg_token", data.token);
        setToken(data.token);
        setIsStaffAuthenticated(true);
      } else {
        setLoginError("No authorization token received.");
      }
    } catch (err: any) {
      setLoginError(err.message || "Failed to reach server.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  // 3. Fetch Thread List
  const fetchThreads = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/chat/admin/threads`, {
        headers: getAuthHeader(token),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          data.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
          setThreads(data);
        }
      }
    } catch (_) {
    } finally {
      setIsLoadingThreads(false);
    }
  };

  useEffect(() => {
    if (!isStaffAuthenticated || !token) return;
    fetchThreads();
    const interval = setInterval(fetchThreads, 4000);
    return () => clearInterval(interval);
  }, [isStaffAuthenticated, token]);

  // 4. Fetch Active Conversation History
  useEffect(() => {
    if (!selectedChatId || !token) return;
    const fetchHistory = async () => {
      try {
        const res = await fetch(`${API_BASE}/chat/history/${selectedChatId}`, {
          headers: getAuthHeader(token),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setChatHistory(data);
          }
        }
      } catch (_) {}
    };
    fetchHistory();
    const interval = setInterval(fetchHistory, 2500);
    return () => clearInterval(interval);
  }, [selectedChatId, token]);

  // 5. Real-Time Socket.IO Staff Listener
  useEffect(() => {
    if (!token || !isStaffAuthenticated) return;

    let socket: Socket | null = null;
    try {
      socket = io(API_ROOT, {
        auth: { token },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1500,
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        socket?.emit("auth_staff", token);
        if (selectedChatId) {
          socket?.emit("join_chat", { chatId: selectedChatId, token });
        }
      });

      const normalizeId = (id: string) => String(id || "").replace(/^chat_/, "");

      const handleIncomingMessage = (newMsg: any) => {
        if (!newMsg || !newMsg.message) return;
        const msgChatId = newMsg.chatId || "";
        const normMsgId = normalizeId(msgChatId);

        if (selectedChatId && (msgChatId === selectedChatId || normMsgId === normalizeId(selectedChatId))) {
          setChatHistory(prev => {
            if (prev.some(m => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        }

        // Real-time update thread preview in inbox
        setThreads(prev => {
          const idx = prev.findIndex(t => t.chatId === msgChatId || normalizeId(t.chatId) === normMsgId);
          if (idx !== -1) {
            const updated = [...prev];
            updated[idx] = {
              ...updated[idx],
              lastMessage: newMsg.message,
              lastSender: newMsg.sender || "Customer",
              updatedAt: newMsg.createdAt || new Date().toISOString(),
            };
            return updated.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
          } else {
            const shortCode = normMsgId.slice(-5).toUpperCase();
            const displayName = newMsg.customerName || (newMsg.customerPhone ? `Customer (${newMsg.customerPhone})` : `Customer #${shortCode}`);
            const newThread: ChatThread = {
              id: msgChatId,
              chatId: msgChatId,
              displayName,
              customerName: newMsg.customerName || null,
              customerPhone: newMsg.customerPhone || null,
              lastMessage: newMsg.message,
              lastSender: newMsg.sender || "Customer",
              updatedAt: newMsg.createdAt || new Date().toISOString(),
            };
            return [newThread, ...prev];
          }
        });
      };

      socket.on("chat:new_message", handleIncomingMessage);
      socket.on("new_chat_message", handleIncomingMessage);
      socket.on("admin_reply", handleIncomingMessage);
      socket.on("receive_message", handleIncomingMessage);

      socket.on("chat:threads_updated", (payload: any) => {
        if (!payload?.chatId) return;
        fetchThreads();
      });
    } catch (_) {}

    return () => {
      try {
        if (socket) socket.disconnect();
      } catch (_) {}
    };
  }, [token, isStaffAuthenticated, selectedChatId]);

  // Scroll to bottom on new messages
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatHistory]);

  // 6. Send Reply Handler
  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!replyText.trim() || !selectedChatId || isSending) return;
    setIsSending(true);
    const text = replyText.trim();

    try {
      const res = await fetch(`${API_BASE}/chat/admin/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeader(token) },
        body: JSON.stringify({ chatId: selectedChatId, message: text }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        alert(`❌ Reply failed (${res.status}): ${errData.error || "Session expired. Please log in again."}`);
        setIsSending(false);
        return;
      }

      const savedMsg = await res.json();
      setReplyText("");
      setChatHistory(prev => {
        if (prev.some(m => m.id === savedMsg.id)) return prev;
        return [...prev, savedMsg];
      });

      // Update thread in local inbox state
      setThreads(prev => {
        const idx = prev.findIndex(t => t.chatId === selectedChatId);
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            lastMessage: text,
            lastSender: "Admin",
            updatedAt: savedMsg.createdAt || new Date().toISOString(),
          };
          return updated.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        }
        return prev;
      });
    } catch (err: any) {
      alert(`❌ Network error sending reply: ${err?.message || "Failed to reach backend."}`);
    } finally {
      setIsSending(false);
    }
  };

  // Filtered Threads
  const filteredThreads = useMemo(() => {
    return threads.filter(t => {
      const currentStatus = threadStatuses[t.chatId] || "Open";
      if (filterStatus !== "All" && currentStatus !== filterStatus) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const name = (t.customerName || t.displayName || "").toLowerCase();
      const phone = (t.customerPhone || "").toLowerCase();
      const id = (t.chatId || "").toLowerCase();
      const lastMsg = (t.lastMessage || "").toLowerCase();
      return name.includes(q) || phone.includes(q) || id.includes(q) || lastMsg.includes(q);
    });
  }, [threads, searchQuery, filterStatus, threadStatuses]);

  // Active Thread Data
  const activeThread = useMemo(() => {
    return threads.find(t => t.chatId === selectedChatId);
  }, [threads, selectedChatId]);

  // IF NOT AUTHENTICATED: Show Mobile Staff Login
  if (!isStaffAuthenticated) {
    return (
      <div style={{ minHeight: "100vh", backgroundColor: "#0c1524", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ width: "100%", maxWidth: "400px", backgroundColor: "#131f37", borderRadius: "16px", padding: "30px 24px", color: "#ffffff", boxShadow: "0 10px 30px rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <div style={{ textAlign: "center", marginBottom: "24px" }}>
            <div style={{ width: "54px", height: "54px", borderRadius: "50%", backgroundColor: "#e52860", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px auto" }}>
              <Shield size={28} color="#ffffff" />
            </div>
            <h1 style={{ fontSize: "20px", fontWeight: "900", letterSpacing: "1px", textTransform: "uppercase", margin: "0 0 6px 0" }}>Staff Support Login</h1>
            <p style={{ fontSize: "12px", color: "#94a3b8", margin: 0 }}>GlowGoodly Mobile Support & Chat Hub</p>
          </div>

          {loginError && (
            <div style={{ backgroundColor: "rgba(239, 68, 68, 0.15)", border: "1px solid #ef4444", borderRadius: "8px", padding: "10px 14px", fontSize: "12px", color: "#fca5a5", marginBottom: "16px" }}>
              {loginError}
            </div>
          )}

          <form onSubmit={handleStaffLogin} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: "700", color: "#cbd5e1", marginBottom: "6px" }}>Staff Email</label>
              <input
                type="email"
                value={loginEmail}
                onChange={e => setLoginEmail(e.target.value)}
                placeholder="staff@glowgoodly.com"
                required
                style={{ width: "100%", padding: "12px 14px", borderRadius: "8px", border: "1px solid #334155", backgroundColor: "#0c1524", color: "#ffffff", fontSize: "14px", outline: "none", boxSizing: "border-box" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: "700", color: "#cbd5e1", marginBottom: "6px" }}>Password</label>
              <input
                type="password"
                value={loginPassword}
                onChange={e => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                required
                style={{ width: "100%", padding: "12px 14px", borderRadius: "8px", border: "1px solid #334155", backgroundColor: "#0c1524", color: "#ffffff", fontSize: "14px", outline: "none", boxSizing: "border-box" }}
              />
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              style={{ width: "100%", padding: "14px", backgroundColor: "#e52860", color: "#ffffff", border: "none", borderRadius: "8px", fontWeight: "800", fontSize: "14px", textTransform: "uppercase", cursor: isLoggingIn ? "not-allowed" : "pointer", marginTop: "8px", transition: "all 0.2s" }}
            >
              {isLoggingIn ? "Authenticating..." : "Sign In to Support Hub"}
            </button>
          </form>

          <div style={{ marginTop: "24px", textAlign: "center", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "16px" }}>
            <Link href="/valobasa" style={{ fontSize: "12px", color: "#38bdf8", textDecoration: "none", fontWeight: "600" }}>
              ← Return to Main Admin Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: "100vh", height: "100dvh", width: "100%", backgroundColor: "#0c1524", color: "#ffffff", display: "flex", flexDirection: "column", fontFamily: "system-ui, -apple-system, sans-serif", overflow: "hidden" }}>
      {/* Top Mobile Bar */}
      <header style={{ height: "56px", minHeight: "56px", backgroundColor: "#131f37", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {selectedChatId ? (
            <button
              onClick={() => setSelectedChatId(null)}
              style={{ background: "none", border: "none", color: "#ffffff", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px", padding: "4px 8px", borderRadius: "6px", backgroundColor: "rgba(255,255,255,0.06)", fontSize: "13px", fontWeight: "700" }}
            >
              <ArrowLeft size={16} /> <span>Inbox</span>
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <div style={{ width: "32px", height: "32px", borderRadius: "8px", backgroundColor: "#e52860", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <MessageSquare size={18} color="#ffffff" />
              </div>
              <div>
                <h1 style={{ fontSize: "15px", fontWeight: "900", letterSpacing: "0.5px", margin: 0, textTransform: "uppercase" }}>GlowGoodly Chat</h1>
                <span style={{ fontSize: "10px", color: "#10b981", fontWeight: "700" }}>● Staff Online</span>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            onClick={() => fetchThreads()}
            title="Refresh Threads"
            style={{ width: "34px", height: "34px", borderRadius: "8px", backgroundColor: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
          >
            <RefreshCw size={15} />
          </button>
          <Link
            href="/valobasa"
            title="Desktop Admin Panel"
            style={{ width: "34px", height: "34px", borderRadius: "8px", backgroundColor: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
          >
            <ExternalLink size={15} />
          </Link>
          <button
            onClick={() => {
              localStorage.removeItem("glowgoodly_token");
              localStorage.removeItem("gg_token");
              setToken("");
              setIsStaffAuthenticated(false);
              logout?.();
            }}
            title="Log Out"
            style={{ width: "34px", height: "34px", borderRadius: "8px", backgroundColor: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "#ef4444", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {/* Main Container */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", position: "relative" }}>
        {/* Left / Inbox Panel (Hidden on mobile when chat is open) */}
        <div
          style={{
            width: selectedChatId ? "0%" : "100%",
            maxWidth: selectedChatId ? "0px" : "100%",
            display: selectedChatId ? "none" : "flex",
            flexDirection: "column",
            height: "100%",
            borderRight: "1px solid rgba(255,255,255,0.08)",
            backgroundColor: "#0c1524",
            transition: "all 0.2s ease"
          }}
          className="admin-chat-inbox-column"
        >
          {/* Search & Status Filters */}
          <div style={{ padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ position: "relative", width: "100%" }}>
              <Search size={15} color="#64748b" style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)" }} />
              <input
                type="text"
                placeholder="Search by customer name, phone, or msg..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ width: "100%", padding: "9px 12px 9px 34px", borderRadius: "8px", border: "1px solid #334155", backgroundColor: "#131f37", color: "#ffffff", fontSize: "12px", outline: "none", boxSizing: "border-box" }}
              />
            </div>

            {/* Filter Pills */}
            <div style={{ display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none" }}>
              {(["All", "Open", "Pending", "Resolved"] as const).map(st => (
                <button
                  key={st}
                  onClick={() => setFilterStatus(st)}
                  style={{
                    padding: "5px 12px",
                    borderRadius: "20px",
                    border: "none",
                    fontSize: "11px",
                    fontWeight: "700",
                    cursor: "pointer",
                    backgroundColor: filterStatus === st ? "#e52860" : "rgba(255,255,255,0.08)",
                    color: "#ffffff",
                    whiteSpace: "nowrap"
                  }}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Threads List */}
          <div style={{ flex: 1, overflowY: "auto", padding: "8px" }}>
            {isLoadingThreads ? (
              <div style={{ textAlign: "center", padding: "40px 20px", color: "#94a3b8", fontSize: "13px" }}>
                Loading conversations...
              </div>
            ) : filteredThreads.length === 0 ? (
              <div style={{ textAlign: "center", padding: "50px 20px", color: "#64748b" }}>
                <MessageSquare size={36} style={{ margin: "0 auto 12px auto", opacity: 0.4 }} />
                <p style={{ margin: "0 0 6px 0", fontSize: "14px", fontWeight: "700" }}>No conversations found</p>
                <p style={{ margin: 0, fontSize: "12px" }}>Customer inquiries will appear here automatically.</p>
              </div>
            ) : (
              filteredThreads.map(t => {
                const isSelected = selectedChatId === t.chatId;
                const status = threadStatuses[t.chatId] || "Open";
                const shortCode = t.chatId.replace(/^chat_/, "").slice(-5).toUpperCase();
                const title = t.customerName || (t.customerPhone ? `Customer (${t.customerPhone})` : `Customer #${shortCode}`);

                return (
                  <div
                    key={t.chatId}
                    onClick={() => setSelectedChatId(t.chatId)}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "10px",
                      marginBottom: "6px",
                      backgroundColor: isSelected ? "#1e293b" : "rgba(255,255,255,0.02)",
                      border: isSelected ? "1px solid #e52860" : "1px solid rgba(255,255,255,0.04)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      transition: "all 0.15s"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
                      <div style={{ width: "38px", height: "38px", borderRadius: "50%", backgroundColor: "#e52860", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: "800", fontSize: "14px", flexShrink: 0 }}>
                        {title.charAt(0).toUpperCase()}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "3px" }}>
                          <span style={{ fontSize: "13px", fontWeight: "700", color: "#ffffff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {title}
                          </span>
                          <span style={{ fontSize: "10px", color: "#94a3b8", flexShrink: 0, marginLeft: "6px" }}>
                            {formatTime(t.updatedAt)}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: "12px", color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {t.lastSender === "Admin" ? <span style={{ color: "#38bdf8", fontWeight: "600" }}>You: </span> : null}
                          {t.lastMessage || "Started conversation"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight size={16} color="#64748b" style={{ flexShrink: 0 }} />
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right / Active Conversation Panel */}
        {selectedChatId ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", height: "100%", backgroundColor: "#09101d" }}>
            {/* Active Conversation Header */}
            <div style={{ padding: "12px 16px", backgroundColor: "#131f37", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", margin: "0 0 2px 0", color: "#ffffff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {activeThread?.customerName || (activeThread?.customerPhone ? `Customer (${activeThread?.customerPhone})` : `Chat #${selectedChatId.replace(/^chat_/, "").slice(-6).toUpperCase()}`)}
                </h2>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px", color: "#94a3b8" }}>
                  {activeThread?.customerPhone && <span>📞 {activeThread.customerPhone}</span>}
                  <span style={{ fontSize: "9px", opacity: 0.6 }}>ID: {selectedChatId.slice(0, 14)}...</span>
                </div>
              </div>

              {/* Status Picker */}
              <select
                value={threadStatuses[selectedChatId] || "Open"}
                onChange={e => updateThreadStatus(selectedChatId, e.target.value as any)}
                style={{ padding: "6px 10px", borderRadius: "6px", backgroundColor: "#0c1524", color: "#ffffff", border: "1px solid #334155", fontSize: "11px", fontWeight: "700", outline: "none" }}
              >
                <option value="Open">🟢 Open</option>
                <option value="Pending">🟡 Pending</option>
                <option value="Resolved">⚪ Resolved</option>
              </select>
            </div>

            {/* Messages Scroll Area */}
            <div style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
              {chatHistory.length === 0 ? (
                <div style={{ textAlign: "center", padding: "40px 20px", color: "#64748b", fontSize: "13px" }}>
                  No messages in this conversation yet. Send a friendly greeting to begin!
                </div>
              ) : (
                chatHistory.map((m, idx) => {
                  const isAdmin = m.sender === "Admin" || m.sender === "staff";
                  return (
                    <div
                      key={m.id || idx}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: isAdmin ? "flex-end" : "flex-start",
                        width: "100%"
                      }}
                    >
                      <div
                        style={{
                          maxWidth: "80%",
                          padding: "10px 14px",
                          borderRadius: isAdmin ? "14px 14px 2px 14px" : "14px 14px 14px 2px",
                          backgroundColor: isAdmin ? "#821f9b" : "#1e293b",
                          color: "#ffffff",
                          fontSize: "13.5px",
                          lineHeight: "1.4",
                          boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
                          wordBreak: "break-word"
                        }}
                      >
                        {m.message}
                      </div>
                      <span style={{ fontSize: "10px", color: "#64748b", marginTop: "4px", padding: "0 4px" }}>
                        {formatTime(m.createdAt)} {isAdmin ? "• You" : ""}
                      </span>
                    </div>
                  );
                })
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Quick Canned Replies */}
            <div style={{ padding: "6px 12px", backgroundColor: "#0c1524", borderTop: "1px solid rgba(255,255,255,0.04)", display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none" }}>
              {CANNED_REPLIES.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setReplyText(r)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: "16px",
                    backgroundColor: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    color: "#cbd5e1",
                    fontSize: "11px",
                    whiteSpace: "nowrap",
                    cursor: "pointer",
                    flexShrink: 0
                  }}
                >
                  ⚡ {r.slice(0, 24)}...
                </button>
              ))}
            </div>

            {/* Fixed Bottom Input Form */}
            <form
              onSubmit={handleSendReply}
              style={{ padding: "12px 16px", backgroundColor: "#131f37", borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: "10px" }}
            >
              <input
                type="text"
                placeholder="Type customer reply..."
                value={replyText}
                onChange={e => setReplyText(e.target.value)}
                disabled={isSending}
                style={{
                  flex: 1,
                  padding: "12px 16px",
                  borderRadius: "24px",
                  backgroundColor: "#0c1524",
                  border: "1px solid #334155",
                  color: "#ffffff",
                  fontSize: "13.5px",
                  outline: "none"
                }}
              />
              <button
                type="submit"
                disabled={isSending || !replyText.trim()}
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "50%",
                  backgroundColor: replyText.trim() && !isSending ? "#e52860" : "#334155",
                  border: "none",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: replyText.trim() && !isSending ? "pointer" : "not-allowed",
                  flexShrink: 0,
                  transition: "all 0.2s"
                }}
              >
                <Send size={18} />
              </button>
            </form>
          </div>
        ) : (
          /* Desktop Right Empty State */
          <div
            style={{
              flex: 1,
              display: "none",
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "column",
              color: "#64748b"
            }}
            className="admin-chat-desktop-placeholder"
          >
            <MessageSquare size={48} style={{ opacity: 0.3, marginBottom: "16px" }} />
            <h3 style={{ fontSize: "16px", fontWeight: "700", color: "#94a3b8", margin: "0 0 6px 0" }}>Select a Conversation</h3>
            <p style={{ fontSize: "13px", margin: 0 }}>Choose a chat from the inbox list to read messages and send replies.</p>
          </div>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @media (min-width: 768px) {
          .admin-chat-inbox-column {
            width: 340px !important;
            max-width: 340px !important;
            display: flex !important;
          }
          .admin-chat-desktop-placeholder {
            display: flex !important;
          }
        }
      ` }} />
    </div>
  );
}
