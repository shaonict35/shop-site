"use client";

import React, { useState, useEffect } from "react";
import { Mail, Send, Eye, RefreshCw, CheckCircle, AlertTriangle, Users, Image as ImageIcon, ExternalLink, Sparkles, Clock, Trash2 } from "lucide-react";
import { API_BASE } from "../utils/api";

interface EmailMarketingBuilderProps {
  token: string;
}

export default function EmailMarketingBuilder({ token }: EmailMarketingBuilderProps) {
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [queueStatus, setQueueStatus] = useState<any>(null);
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [isLoadingRecipients, setIsLoadingRecipients] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [form, setForm] = useState({
    id: "",
    title: "",
    subject: "",
    bannerUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=800&auto=format&fit=crop&q=80",
    heading: "Flat 25% Off Luxury Skincare & Authentic Cosmetics!",
    description: "Treat your skin to world-class authentic beauty essentials. Explore premium serums, cleansers, and hydrating combos with nationwide fast delivery and cash on delivery.",
    ctaText: "Shop Special Offers",
    ctaUrl: "https://shop.glowgoodly.com/shop?tab=offers",
    audience: "both",
    testEmail: "admin@glowgoodly.com"
  });

  const loadData = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/marketing/admin/campaigns`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setCampaigns(data);
      }

      const qRes = await fetch(`${API_BASE}/marketing/admin/email-queue`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (qRes.ok) {
        const qData = await qRes.json();
        setQueueStatus(qData);
      }
    } catch (_) {}
  };

  const loadRecipientCount = async (aud: string) => {
    if (!token) return;
    setIsLoadingRecipients(true);
    try {
      const res = await fetch(`${API_BASE}/marketing/admin/recipients/count?audience=${encodeURIComponent(aud)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setRecipientCount(data.recipientCount ?? 0);
      }
    } catch (_) {
      setRecipientCount(0);
    } finally {
      setIsLoadingRecipients(false);
    }
  };

  useEffect(() => {
    loadData();
    loadRecipientCount(form.audience);
  }, [token]);

  const handleAudienceChange = (aud: string) => {
    setForm(prev => ({ ...prev, audience: aud }));
    loadRecipientCount(aud);
  };

  const handleSendTest = async () => {
    if (!form.testEmail.trim()) {
      alert("Please enter a test email address.");
      return;
    }
    setStatusMsg("");
    setErrorMsg("");
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/marketing/admin/campaigns/test`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          testEmail: form.testEmail.trim(),
          title: form.title || "Test Campaign",
          subject: form.subject || "Special Beauty Offer",
          bannerUrl: form.bannerUrl,
          heading: form.heading,
          description: form.description,
          ctaText: form.ctaText,
          ctaUrl: form.ctaUrl
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStatusMsg(`✅ Test email successfully dispatched to ${form.testEmail}! Check your inbox.`);
      } else {
        setErrorMsg(data.error || "Failed to send test email. Please verify hosting SMTP configuration.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Network error while sending test email.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!form.title.trim() || !form.subject.trim() || !form.heading.trim()) {
      alert("Please fill in Campaign Title, Subject Line, and Heading.");
      return;
    }
    setStatusMsg("");
    setErrorMsg("");
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/marketing/admin/campaigns`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...form,
          isDraft: true
        })
      });
      if (res.ok) {
        setStatusMsg("💾 Campaign draft saved successfully!");
        loadData();
      } else {
        setErrorMsg("Failed to save draft campaign.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Error saving campaign.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendCampaign = async () => {
    if (!form.title.trim() || !form.subject.trim() || !form.heading.trim()) {
      alert("Please fill in Campaign Title, Subject Line, and Heading.");
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to dispatch this email campaign to ${recipientCount ?? "all"} verified recipients?\n\nSubject: "${form.subject}"\nAudience: ${form.audience.toUpperCase()}\n\nEmails will be safely queued and delivered via hosting SMTP without blocking checkout or site visitors.`
    );
    if (!confirmed) return;

    setStatusMsg("");
    setErrorMsg("");
    setIsSubmitting(true);
    try {
      // 1. Save or get campaign ID
      const saveRes = await fetch(`${API_BASE}/marketing/admin/campaigns`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...form,
          isDraft: false
        })
      });
      const campaignData = await saveRes.json();
      if (!saveRes.ok || !campaignData?.id) {
        throw new Error(campaignData.error || "Failed to create campaign record.");
      }

      // 2. Dispatch queue
      const sendRes = await fetch(`${API_BASE}/marketing/admin/campaigns/${campaignData.id}/send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      const sendData = await sendRes.json();
      if (sendRes.ok) {
        setStatusMsg(`🚀 Campaign queued! Dispatched to ${sendData.recipientCount || recipientCount} recipients in background.`);
        loadData();
      } else {
        setErrorMsg(sendData.error || "Failed to queue campaign.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Error launching campaign.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryFailed = async () => {
    try {
      const res = await fetch(`${API_BASE}/marketing/admin/email-queue/retry`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        alert("Failed emails have been re-queued for delivery!");
        loadData();
      }
    } catch (_) {}
  };

  return (
    <div style={{ marginTop: "24px" }}>
      {/* Header Banner */}
      <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(0,0,0,0.04)", borderTop: "4px solid #f02c69", marginBottom: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Mail size={22} color="#f02c69" />
              <h2 style={{ fontSize: "20px", fontWeight: "900", color: "#1e293b", margin: 0 }}>
                Email Marketing Campaign Builder
              </h2>
            </div>
            <p style={{ fontSize: "13.5px", color: "#64748b", margin: "4px 0 0 0" }}>
              Design foodpanda-inspired promotional emails, target verified customers, and send securely via cPanel hosting SMTP.
            </p>
          </div>

          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              style={{ display: "flex", alignItems: "center", gap: "6px", backgroundColor: "#0f172a", color: "#ffffff", border: "none", padding: "10px 16px", borderRadius: "8px", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}
            >
              <Eye size={16} /> Preview Email
            </button>
            <button
              type="button"
              onClick={loadData}
              title="Refresh Queue & Stats"
              style={{ backgroundColor: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: "8px", padding: "10px 12px", cursor: "pointer" }}
            >
              <RefreshCw size={15} color="#475569" />
            </button>
          </div>
        </div>

        {/* Status Alerts */}
        {statusMsg && (
          <div style={{ marginTop: "16px", padding: "10px 14px", backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "8px", color: "#166534", fontSize: "13.5px", fontWeight: "600", display: "flex", alignItems: "center", gap: "8px" }}>
            <CheckCircle size={18} /> {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div style={{ marginTop: "16px", padding: "10px 14px", backgroundColor: "#fef2f2", border: "1px solid #fecaca", borderRadius: "8px", color: "#dc2626", fontSize: "13.5px", fontWeight: "600", display: "flex", alignItems: "center", gap: "8px" }}>
            <AlertTriangle size={18} /> {errorMsg}
          </div>
        )}

        {/* Campaign Builder Form */}
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: "24px", marginTop: "22px" }}>
          {/* Left Column: Form Fields */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div>
              <label style={{ display: "block", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                CAMPAIGN INTERNAL TITLE *
              </label>
              <input
                type="text"
                placeholder="e.g. Winter Skincare Mega Offer"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", outline: "none" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                EMAIL SUBJECT LINE * (What recipients see in their inbox)
              </label>
              <input
                type="text"
                placeholder="e.g. 💄 Flat 25% Off Luxury Skincare + Free Delivery!"
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", outline: "none" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                HERO BANNER IMAGE URL (Foodpanda-style clean promotional banner)
              </label>
              <input
                type="text"
                placeholder="https://..."
                value={form.bannerUrl}
                onChange={(e) => setForm({ ...form, bannerUrl: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", outline: "none" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                PROMOTIONAL HEADING *
              </label>
              <input
                type="text"
                placeholder="e.g. Glowing Skin Starts Here ✨"
                value={form.heading}
                onChange={(e) => setForm({ ...form, heading: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", outline: "none" }}
              />
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                OFFER DESCRIPTION *
              </label>
              <textarea
                rows={3}
                placeholder="Write compelling offer details, discounts, coupon codes, and authenticity guarantees..."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                style={{ width: "100%", padding: "10px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "14px", outline: "none", resize: "vertical" }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                  CTA BUTTON TEXT
                </label>
                <input
                  type="text"
                  placeholder="e.g. EXPLORE OFFERS"
                  value={form.ctaText}
                  onChange={(e) => setForm({ ...form, ctaText: e.target.value })}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13.5px" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: "800", color: "#334155", marginBottom: "6px" }}>
                  CTA DESTINATION URL
                </label>
                <input
                  type="text"
                  placeholder="https://shop.glowgoodly.com/shop?tab=offers"
                  value={form.ctaUrl}
                  onChange={(e) => setForm({ ...form, ctaUrl: e.target.value })}
                  style={{ width: "100%", padding: "9px 12px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13.5px" }}
                />
              </div>
            </div>
          </div>

          {/* Right Column: Audience & Actions */}
          <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {/* Target Audience Selector */}
            <div style={{ backgroundColor: "#f8fafc", padding: "18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
                <Users size={18} color="#f02c69" />
                <h4 style={{ margin: 0, fontSize: "14px", fontWeight: "800", color: "#1e293b" }}>Target Recipient Audience</h4>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="audience"
                    value="both"
                    checked={form.audience === "both"}
                    onChange={() => handleAudienceChange("both")}
                  />
                  <span><strong>All Customers (Registered + Past Orders)</strong> (No duplicates)</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="audience"
                    value="all"
                    checked={form.audience === "all"}
                    onChange={() => handleAudienceChange("all")}
                  />
                  <span>All Registered Customer Accounts</span>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="audience"
                    value="orders"
                    checked={form.audience === "orders"}
                    onChange={() => handleAudienceChange("orders")}
                  />
                  <span>Customers with At Least 1 Order</span>
                </label>
              </div>

              <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12.5px", color: "#64748b" }}>Estimated Eligible Recipients:</span>
                <span style={{ fontSize: "16px", fontWeight: "900", color: "#f02c69" }}>
                  {isLoadingRecipients ? "Calculating..." : `${recipientCount ?? 0} customers`}
                </span>
              </div>
              <p style={{ margin: "6px 0 0 0", fontSize: "11px", color: "#94a3b8" }}>
                * Excludes unsubscribed customers and temporary order emails automatically.
              </p>
            </div>

            {/* Test Email Box */}
            <div style={{ backgroundColor: "#f8fafc", padding: "18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
              <h4 style={{ margin: "0 0 8px 0", fontSize: "13.5px", fontWeight: "800", color: "#1e293b" }}>Send Test Email</h4>
              <p style={{ margin: "0 0 10px 0", fontSize: "12px", color: "#64748b" }}>Verify styling, button links, and inbox placement before public dispatch.</p>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="email"
                  placeholder="admin@glowgoodly.com"
                  value={form.testEmail}
                  onChange={(e) => setForm({ ...form, testEmail: e.target.value })}
                  style={{ flex: 1, padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "13px" }}
                />
                <button
                  type="button"
                  onClick={handleSendTest}
                  disabled={isSubmitting}
                  style={{ backgroundColor: "#0f172a", color: "#ffffff", border: "none", padding: "8px 14px", borderRadius: "6px", fontWeight: "700", fontSize: "12.5px", cursor: isSubmitting ? "not-allowed" : "pointer", whiteSpace: "nowrap" }}
                >
                  Send Test
                </button>
              </div>
            </div>

            {/* Campaign Actions */}
            <div style={{ display: "flex", gap: "12px" }}>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={isSubmitting}
                style={{ flex: 1, backgroundColor: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1", padding: "12px", borderRadius: "8px", fontWeight: "800", fontSize: "13px", cursor: isSubmitting ? "not-allowed" : "pointer" }}
              >
                💾 Save as Draft
              </button>
              <button
                type="button"
                onClick={handleSendCampaign}
                disabled={isSubmitting || (recipientCount === 0)}
                style={{ flex: 1.4, backgroundColor: "#f02c69", color: "#ffffff", border: "none", padding: "12px", borderRadius: "8px", fontWeight: "900", fontSize: "13.5px", cursor: isSubmitting ? "not-allowed" : "pointer", boxShadow: "0 4px 12px rgba(240,44,105,0.3)", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
              >
                <Send size={16} /> Send Campaign
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Queue & Delivery Monitoring Section */}
      {queueStatus && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "14px", marginBottom: "20px" }}>
          <div style={{ backgroundColor: "#ffffff", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", textAlign: "center" }}>
            <span style={{ fontSize: "11.5px", fontWeight: "800", color: "#64748b", textTransform: "uppercase" }}>Total Queued</span>
            <div style={{ fontSize: "22px", fontWeight: "900", color: "#0f172a", marginTop: "4px" }}>{queueStatus.queued || 0}</div>
          </div>
          <div style={{ backgroundColor: "#ffffff", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", textAlign: "center" }}>
            <span style={{ fontSize: "11.5px", fontWeight: "800", color: "#64748b", textTransform: "uppercase" }}>Currently Sending</span>
            <div style={{ fontSize: "22px", fontWeight: "900", color: "#3b82f6", marginTop: "4px" }}>{queueStatus.sending || 0}</div>
          </div>
          <div style={{ backgroundColor: "#ffffff", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", textAlign: "center" }}>
            <span style={{ fontSize: "11.5px", fontWeight: "800", color: "#64748b", textTransform: "uppercase" }}>Successfully Delivered</span>
            <div style={{ fontSize: "22px", fontWeight: "900", color: "#166534", marginTop: "4px" }}>{queueStatus.sent || 0}</div>
          </div>
          <div style={{ backgroundColor: "#ffffff", padding: "16px", borderRadius: "10px", border: "1px solid #e2e8f0", textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "11.5px", fontWeight: "800", color: "#dc2626", textTransform: "uppercase" }}>Failed</span>
              {queueStatus.failed > 0 && (
                <button type="button" onClick={handleRetryFailed} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: "4px", padding: "2px 6px", fontSize: "10px", fontWeight: "bold", cursor: "pointer" }}>Retry</button>
              )}
            </div>
            <div style={{ fontSize: "22px", fontWeight: "900", color: "#dc2626", marginTop: "4px" }}>{queueStatus.failed || 0}</div>
          </div>
        </div>
      )}

      {/* Campaign History Table */}
      <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "12px", border: "1px solid #e2e8f0", boxShadow: "0 2px 10px rgba(0,0,0,0.04)" }}>
        <h3 style={{ fontSize: "16px", fontWeight: "900", color: "#0f172a", margin: "0 0 16px 0" }}>
          Campaign History & Drafts ({campaigns.length})
        </h3>
        {campaigns.length === 0 ? (
          <p style={{ fontSize: "13px", color: "#64748b", margin: 0 }}>No campaigns created yet. Create your first campaign above!</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ backgroundColor: "#f8fafc", borderBottom: "2px solid #e2e8f0", textAlign: "left" }}>
                <th style={{ padding: "10px 12px", color: "#475569" }}>Campaign Title</th>
                <th style={{ padding: "10px 12px", color: "#475569" }}>Subject</th>
                <th style={{ padding: "10px 12px", color: "#475569" }}>Audience</th>
                <th style={{ padding: "10px 12px", color: "#475569" }}>Status</th>
                <th style={{ padding: "10px 12px", color: "#475569", textAlign: "center" }}>Sent</th>
                <th style={{ padding: "10px 12px", color: "#475569", textAlign: "center" }}>Failed</th>
                <th style={{ padding: "10px 12px", color: "#475569" }}>Date</th>
                <th style={{ padding: "10px 12px", color: "#475569", textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "12px", fontWeight: "700", color: "#0f172a" }}>{c.title}</td>
                  <td style={{ padding: "12px", color: "#475569" }}>{c.subject}</td>
                  <td style={{ padding: "12px", textTransform: "capitalize", color: "#64748b" }}>{c.audience}</td>
                  <td style={{ padding: "12px" }}>
                    <span style={{
                      backgroundColor: c.status === "Completed" ? "#f0fdf4" : c.status === "Draft" ? "#f8fafc" : "#eff6ff",
                      color: c.status === "Completed" ? "#166534" : c.status === "Draft" ? "#64748b" : "#1d4ed8",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      fontSize: "11px",
                      fontWeight: "800"
                    }}>
                      {c.status || "Ready"}
                    </span>
                  </td>
                  <td style={{ padding: "12px", textAlign: "center", fontWeight: "700", color: "#166534" }}>{c.sentCount || 0}</td>
                  <td style={{ padding: "12px", textAlign: "center", fontWeight: "700", color: (c.failedCount || 0) > 0 ? "#dc2626" : "#64748b" }}>{c.failedCount || 0}</td>
                  <td style={{ padding: "12px", fontSize: "12px", color: "#64748b" }}>
                    {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : "N/A"}
                  </td>
                  <td style={{ padding: "12px", textAlign: "right" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setForm({
                          id: c.id,
                          title: c.title,
                          subject: c.subject,
                          bannerUrl: c.bannerUrl || "",
                          heading: c.heading,
                          description: c.description,
                          ctaText: c.ctaText || "Shop Special Offers",
                          ctaUrl: c.ctaUrl || "https://shop.glowgoodly.com",
                          audience: c.audience || "both",
                          testEmail: form.testEmail
                        });
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      style={{ background: "#f1f5f9", border: "1px solid #cbd5e1", borderRadius: "6px", padding: "4px 10px", fontSize: "11.5px", fontWeight: "700", cursor: "pointer", color: "#0f172a" }}
                    >
                      Load & Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Interactive Email Preview Modal */}
      {showPreview && (
        <div style={{ position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.65)", zIndex: 99999, display: "flex", alignItems: "center", justifyContent: "center", padding: "16px" }}>
          <div style={{ backgroundColor: "#ffffff", borderRadius: "14px", maxWidth: "620px", width: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 40px rgba(0,0,0,0.3)", position: "relative" }}>
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#f8fafc" }}>
              <div style={{ fontWeight: "800", fontSize: "14px", color: "#0f172a" }}>
                📧 Live Email Inbox Preview • Subject: {form.subject || "Special Beauty Offer"}
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                style={{ background: "none", border: "none", fontSize: "20px", cursor: "pointer", color: "#64748b", fontWeight: "bold" }}
              >
                ✕
              </button>
            </div>

            {/* Email Canvas Matching foodpanda-style clean presentation */}
            <div style={{ padding: "24px", backgroundColor: "#f8fafc" }}>
              <div style={{ maxWidth: "560px", margin: "0 auto", backgroundColor: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "12px", overflow: "hidden" }}>
                {/* Brand Header */}
                <div style={{ background: "linear-gradient(135deg, #e63b7a 0%, #be185d 100%)", padding: "20px", textAlign: "center", color: "#ffffff" }}>
                  <h1 style={{ margin: 0, fontSize: "22px", fontWeight: "900", letterSpacing: "1.5px", textTransform: "uppercase" }}>GLOWGOODLY</h1>
                  <p style={{ margin: "4px 0 0 0", fontSize: "12.5px", fontWeight: "600", opacity: 0.9 }}>100% Authentic Luxury & Daily Beauty</p>
                </div>

                {/* Hero Banner */}
                {form.bannerUrl && (
                  <img src={form.bannerUrl} alt="Offer Banner" style={{ width: "100%", maxHeight: "240px", objectFit: "cover", display: "block" }} />
                )}

                {/* Content */}
                <div style={{ padding: "24px 20px", textAlign: "center" }}>
                  <h2 style={{ fontSize: "20px", fontWeight: "900", color: "#0f172a", margin: "0 0 10px 0" }}>
                    {form.heading || "Special Beauty Offer"}
                  </h2>
                  <p style={{ fontSize: "13.5px", lineHeight: "1.6", color: "#475569", margin: "0 0 20px 0", textAlign: "left" }}>
                    {form.description || "Offer description details..."}
                  </p>

                  <div style={{ margin: "24px 0" }}>
                    <a
                      href={form.ctaUrl || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ backgroundColor: "#f02c69", color: "#ffffff", padding: "12px 30px", textDecoration: "none", borderRadius: "8px", fontWeight: "900", fontSize: "13px", display: "inline-block", letterSpacing: "0.5px", textTransform: "uppercase" }}
                    >
                      {form.ctaText || "Shop Special Offers"}
                    </a>
                  </div>
                </div>

                {/* Footer with Unsubscribe Link */}
                <div style={{ backgroundColor: "#f8fafc", padding: "16px", textAlign: "center", fontSize: "11px", color: "#64748b", borderTop: "1px solid #e2e8f0" }}>
                  You are receiving this special offer because you registered on GlowGoodly Bangladesh.<br />
                  Fulfillment Center: 1162, East Monipur, Mirpur-2, Dhaka-1216 | Support: support@glowgoodly.com<br />
                  <div style={{ marginTop: "8px" }}>
                    <span style={{ color: "#94a3b8", textDecoration: "underline", cursor: "pointer" }}>Unsubscribe from promotional emails</span>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ padding: "14px 20px", borderTop: "1px solid #e2e8f0", textAlign: "right", backgroundColor: "#f8fafc" }}>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                style={{ backgroundColor: "#0f172a", color: "#ffffff", border: "none", padding: "8px 18px", borderRadius: "6px", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
