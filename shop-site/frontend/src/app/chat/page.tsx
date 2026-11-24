"use client";

import React, { useState, useEffect, useRef } from "react";
import Header from "../../components/Header";
import Footer from "../../components/Footer";
import MobileNavbar from "../../components/MobileNavbar";
import { MessageSquare, Send, Paperclip, Check, Clock, User, ArrowLeft, Sparkles, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { API_BASE } from "../../utils/api";
import { getSharedSocket } from "../../utils/socket";
import { useApp } from "../../context/AppContext";

interface ChatMessage {
  id?: string;
  chatId: string;
  sender: "Customer" | "Admin";
  message: string;
  customerName?: string | null;
  customerPhone?: string | null;
  createdAt?: string;
}

export default function LiveChatPage() {
  const { user } = useApp();
  const [chatId, setChatId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [showIdentityModal, setShowIdentityModal] = useState(false);
  const [isRegistered, setIsRegistered] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize Chat Session ID
  useEffect(() => {
    if (typeof window !== "undefined") {
      let id = localStorage.getItem("gg_chat_id");
      if (!id) {
        id = "chat_" + Math.random().toString(36).substring(2, 11);
        localStorage.setItem("gg_chat_id", id);
      }
      setChatId(id);

      const savedName = localStorage.getItem("gg_chat_user_name") || user?.name || "";
      const savedPhone = localStorage.getItem("gg_chat_user_phone") || user?.phone || "";

      if (savedName) {
        setCustomerName(savedName);
        setIsRegistered(true);
      }
      if (savedPhone) setCustomerPhone(savedPhone);
    }
  }, [user]);

  // Load Past History & Setup Socket
  useEffect(() => {
    if (!chatId) return;

    const fetchHistory = async () => {
      try {
        const res = await fetch(`${API_BASE}/chat/history/${chatId}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            setMessages(data);
          }
        }
      } catch (err) {}
    };

    fetchHistory();

    // Socket.io for Real-time incoming Admin Replies
    let socket: any = null;
    let handleIncomingMessage: any = null;

    try {
      socket = getSharedSocket();
      handleIncomingMessage = (newMsg: any) => {
        if (!newMsg || !newMsg.message) return;
        if (newMsg.chatId === chatId) {
          setMessages((prev) => {
            if (newMsg.id && prev.some((m) => m.id === newMsg.id)) {
              return prev;
            }
            return [...prev, newMsg];
          });
        }
      };

      socket.on("chat:new_message", handleIncomingMessage);
      socket.on("new_chat_message", handleIncomingMessage);
      socket.on("admin_reply", handleIncomingMessage);
    } catch (e) {}

    const pollInterval = setInterval(fetchHistory, 5000);

    return () => {
      clearInterval(pollInterval);
      if (socket && handleIncomingMessage) {
        socket.off("chat:new_message", handleIncomingMessage);
        socket.off("new_chat_message", handleIncomingMessage);
        socket.off("admin_reply", handleIncomingMessage);
      }
    };
  }, [chatId]);

  // Auto-scroll on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim();
    if (!text || !chatId || isSending) return;

    setIsSending(true);
    if (!textToSend) setInputValue("");

    const resolvedName = customerName || user?.name || "Valued Customer";
    const resolvedPhone = customerPhone || user?.phone || "";

    const tempMsg: ChatMessage = {
      id: "tmp_" + Date.now(),
      chatId,
      sender: "Customer",
      message: text,
      customerName: resolvedName,
      customerPhone: resolvedPhone,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, tempMsg]);

    try {
      const res = await fetch(`${API_BASE}/chat/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId,
          message: text,
          sender: "Customer",
          customerName: resolvedName,
          customerPhone: resolvedPhone,
        }),
      });

      if (res.ok) {
        const saved = await res.json();
        if (saved && saved.id) {
          setMessages((prev) =>
            prev.map((m) => (m.id === tempMsg.id ? saved : m))
          );
        }
      }
    } catch (err) {
      console.warn("Failed to deliver message to server:", err);
    } finally {
      setIsSending(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 4 * 1024 * 1024) {
      alert("Please upload an image smaller than 4MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      if (base64) {
        handleSendMessage(base64);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const saveIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    if (customerName.trim()) {
      localStorage.setItem("gg_chat_user_name", customerName.trim());
    }
    if (customerPhone.trim()) {
      localStorage.setItem("gg_chat_user_phone", customerPhone.trim());
    }
    setIsRegistered(true);
    setShowIdentityModal(false);
  };

  const quickPrompts = [
    "Track my order status",
    "How does bKash Bangla QR payment work?",
    "Need skincare routine recommendation",
    "Return & refund policy inquiry",
  ];

  return (
    <>
      <Header />
      <main style={{ minHeight: "82vh", backgroundColor: "#f8fafc", padding: "20px 12px 60px 12px" }}>
        <div
          style={{
            maxWidth: "960px",
            margin: "0 auto",
            backgroundColor: "#ffffff",
            borderRadius: "16px",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.06)",
            border: "1px solid #e2e8f0",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            height: "78vh",
            minHeight: "520px",
          }}
        >
          {/* Chat Header */}
          <div
            style={{
              padding: "16px 20px",
              background: "linear-gradient(135deg, #1D1C2E 0%, #2b2b40 100%)",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid #33334d",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <Link
                href="/"
                style={{
                  color: "#cbd5e1",
                  display: "flex",
                  alignItems: "center",
                  textDecoration: "none",
                  padding: "6px",
                  borderRadius: "8px",
                  backgroundColor: "rgba(255,255,255,0.08)",
                }}
                title="Back to Shop"
              >
                <ArrowLeft size={18} />
              </Link>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, #E9347B, #ff6b9d)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 4px 12px rgba(233, 52, 123, 0.35)",
                }}
              >
                <MessageSquare size={20} color="#fff" />
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <h1 style={{ margin: 0, fontSize: "16px", fontWeight: "800", color: "#ffffff", letterSpacing: "0.3px" }}>
                    GlowGoodly Live Support
                  </h1>
                  <span
                    style={{
                      fontSize: "11px",
                      backgroundColor: "rgba(16, 185, 129, 0.15)",
                      color: "#10b981",
                      padding: "2px 8px",
                      borderRadius: "12px",
                      fontWeight: "700",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#10b981" }} />
                    Online
                  </span>
                </div>
                <p style={{ margin: "2px 0 0 0", fontSize: "11.5px", color: "#94a3b8" }}>
                  100% Authentic Beauty Specialists & Support Team
                </p>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setShowIdentityModal(true)}
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.1)",
                  border: "1px solid rgba(255, 255, 255, 0.15)",
                  color: "#fff",
                  padding: "6px 12px",
                  borderRadius: "20px",
                  fontSize: "12px",
                  fontWeight: "600",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <User size={14} />
                <span>{customerName ? customerName.split(" ")[0] : "Set Name"}</span>
              </button>
            </div>
          </div>

          {/* Messages Area */}
          <div
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "20px 16px",
              backgroundColor: "#f8fafc",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            {/* Welcome banner bubble */}
            <div
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: "12px",
                padding: "16px",
                textAlign: "center",
                maxWidth: "520px",
                margin: "0 auto 10px auto",
                boxShadow: "0 2px 8px rgba(0,0,0,0.03)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "center", gap: "6px", color: "#E9347B", marginBottom: "6px" }}>
                <Sparkles size={18} />
                <span style={{ fontWeight: "800", fontSize: "13px" }}>Welcome to GlowGoodly Live Chat!</span>
              </div>
              <p style={{ margin: "0 0 10px 0", fontSize: "12.5px", color: "#475569", lineHeight: "1.5" }}>
                Our customer care representatives and beauty specialists are here to assist with product inquiries, order tracking, and bKash payments.
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center" }}>
                {quickPrompts.map((prompt, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleSendMessage(prompt)}
                    style={{
                      backgroundColor: "#fdf2f8",
                      border: "1px solid #fbcfe8",
                      color: "#be185d",
                      fontSize: "11.5px",
                      fontWeight: "700",
                      padding: "5px 10px",
                      borderRadius: "16px",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#fce7f3")}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#fdf2f8")}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {/* Conversation Messages */}
            {messages.map((m, idx) => {
              const isMe = m.sender === "Customer";
              const isImg = m.message?.startsWith("data:image/");
              const timeStr = m.createdAt
                ? new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                : "";

              return (
                <div
                  key={m.id || idx}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isMe ? "flex-end" : "flex-start",
                  }}
                >
                  <span style={{ fontSize: "10.5px", color: "#94a3b8", fontWeight: "600", marginBottom: "3px", padding: "0 4px" }}>
                    {isMe ? (customerName || "You") : "GlowGoodly Support"} {timeStr ? `• ${timeStr}` : ""}
                  </span>
                  <div
                    style={{
                      maxWidth: "75%",
                      padding: isImg ? "6px" : "12px 16px",
                      borderRadius: isMe ? "18px 4px 18px 18px" : "4px 18px 18px 18px",
                      backgroundColor: isMe ? "#E9347B" : "#ffffff",
                      color: isMe ? "#ffffff" : "#1e293b",
                      fontSize: "13.5px",
                      fontWeight: "500",
                      lineHeight: "1.5",
                      boxShadow: isMe ? "0 4px 12px rgba(233, 52, 123, 0.22)" : "0 2px 8px rgba(0, 0, 0, 0.05)",
                      border: isMe ? "none" : "1px solid #e2e8f0",
                      wordBreak: "break-word",
                    }}
                  >
                    {isImg ? (
                      <img
                        src={m.message}
                        alt="Uploaded Attachment"
                        style={{ maxWidth: "260px", maxHeight: "260px", borderRadius: "10px", display: "block", objectFit: "cover" }}
                      />
                    ) : (
                      m.message
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Message Input Footer with Send Button */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            style={{
              padding: "14px 18px",
              backgroundColor: "#ffffff",
              borderTop: "1px solid #e2e8f0",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              style={{ display: "none" }}
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach Image"
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "50%",
                border: "1.5px solid #e2e8f0",
                backgroundColor: "#f8fafc",
                color: "#64748b",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#e2e8f0")}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#f8fafc")}
            >
              <Paperclip size={18} />
            </button>

            <input
              type="text"
              placeholder="Type your message here..."
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              style={{
                flex: 1,
                padding: "12px 18px",
                borderRadius: "24px",
                border: "1.5px solid #cbd5e1",
                fontSize: "14px",
                fontWeight: "500",
                outline: "none",
                backgroundColor: "#ffffff",
                color: "#0f172a",
                transition: "border-color 0.2s",
              }}
              onFocus={(e) => (e.currentTarget.style.borderColor = "#E9347B")}
              onBlur={(e) => (e.currentTarget.style.borderColor = "#cbd5e1")}
            />

            <button
              type="submit"
              disabled={isSending || !inputValue.trim()}
              style={{
                height: "42px",
                padding: "0 20px",
                borderRadius: "24px",
                background: inputValue.trim()
                  ? "linear-gradient(135deg, #E9347B 0%, #d82b6e 100%)"
                  : "#e2e8f0",
                color: inputValue.trim() ? "#ffffff" : "#94a3b8",
                border: "none",
                fontWeight: "700",
                fontSize: "13.5px",
                cursor: inputValue.trim() ? "pointer" : "default",
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexShrink: 0,
                boxShadow: inputValue.trim() ? "0 4px 12px rgba(233, 52, 123, 0.3)" : "none",
                transition: "all 0.2s ease",
              }}
            >
              <span>Send</span>
              <Send size={15} />
            </button>
          </form>
        </div>

        {/* Identity Details Modal */}
        {showIdentityModal && (
          <div
            style={{
              position: "fixed",
              inset: 0,
              backgroundColor: "rgba(0,0,0,0.5)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 1000,
              padding: "20px",
            }}
          >
            <div
              style={{
                backgroundColor: "#ffffff",
                borderRadius: "14px",
                padding: "24px",
                maxWidth: "380px",
                width: "100%",
                boxShadow: "0 20px 40px rgba(0,0,0,0.2)",
              }}
            >
              <h2 style={{ margin: "0 0 6px 0", fontSize: "16px", fontWeight: "800", color: "#1D1C2E" }}>
                Your Contact Information
              </h2>
              <p style={{ margin: "0 0 16px 0", fontSize: "12.5px", color: "#64748b" }}>
                Helps our support team identify your past orders and reach you faster.
              </p>
              <form onSubmit={saveIdentity} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>
                    Your Name
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Sabrina Ahmed"
                    style={{ width: "100%", padding: "10px 14px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "13.5px" }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>
                    Phone Number (Optional)
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 017xxxxxxxx"
                    style={{ width: "100%", padding: "10px 14px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "13.5px" }}
                  />
                </div>
                <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
                  <button
                    type="button"
                    onClick={() => setShowIdentityModal(false)}
                    style={{ flex: 1, padding: "10px", borderRadius: "8px", border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", color: "#475569", fontWeight: "700", cursor: "pointer", fontSize: "13px" }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    style={{ flex: 1, padding: "10px", borderRadius: "8px", border: "none", backgroundColor: "#E9347B", color: "#ffffff", fontWeight: "700", cursor: "pointer", fontSize: "13px" }}
                  >
                    Save & Continue
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
      <Footer />
      <MobileNavbar />
    </>
  );
}
