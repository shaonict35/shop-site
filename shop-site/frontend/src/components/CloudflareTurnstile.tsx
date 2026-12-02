"use client";

import React, { useEffect, useRef, useState } from "react";
import { ShieldCheck, RefreshCw, AlertTriangle } from "lucide-react";

interface CloudflareTurnstileProps {
  onVerify: (token: string) => void;
  onExpire?: () => void;
  siteKey?: string;
  autoTriggerWhenReady?: boolean;
  resetSignal?: number;
}

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, any>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

export default function CloudflareTurnstile({
  onVerify,
  onExpire,
  siteKey,
  autoTriggerWhenReady = false,
  resetSignal = 0,
}: CloudflareTurnstileProps) {
  const resolvedSiteKey = (siteKey || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  const hasRealCloudflareKey = resolvedSiteKey.startsWith("0x4");
  const isProdBuild = process.env.NODE_ENV === "production";

  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onExpireRef.current = onExpire;
  }, [onVerify, onExpire]);

  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [widgetError, setWidgetError] = useState("");

  // Load & render real Cloudflare Turnstile widget when 0x4... site key is configured
  useEffect(() => {
    if (!hasRealCloudflareKey || typeof window === "undefined") return;

    let cancelled = false;
    setWidgetError("");

    const mountWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: resolvedSiteKey,
        theme: "light",
        callback: (token: string) => {
          setVerified(true);
          setWidgetError("");
          onVerifyRef.current(token);
        },
        "expired-callback": () => {
          setVerified(false);
          onExpireRef.current?.();
          if (widgetIdRef.current && window.turnstile) {
            try {
              window.turnstile.reset(widgetIdRef.current);
            } catch {}
          }
        },
        "error-callback": () => {
          setVerified(false);
          setWidgetError("Cloudflare security challenge failed. Please retry.");
          onExpireRef.current?.();
        },
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const scriptId = "cf-turnstile-api-script";
      let scriptEl = document.getElementById(scriptId) as HTMLScriptElement | null;
      const handleLoad = () => mountWidget();
      const handleErr = () => {
        if (!cancelled) {
          setWidgetError("Could not load Cloudflare Turnstile challenge script.");
        }
      };

      if (!scriptEl) {
        scriptEl = document.createElement("script");
        scriptEl.id = scriptId;
        scriptEl.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        scriptEl.async = true;
        scriptEl.defer = true;
        document.head.appendChild(scriptEl);
      }
      scriptEl.addEventListener("load", handleLoad);
      scriptEl.addEventListener("error", handleErr);

      return () => {
        cancelled = true;
        scriptEl?.removeEventListener("load", handleLoad);
        scriptEl?.removeEventListener("error", handleErr);
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
        }
      };
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
      }
    };
  }, [hasRealCloudflareKey, resolvedSiteKey]);

  const handleManualDevVerify = () => {
    if (hasRealCloudflareKey || isProdBuild || verified || loading) return;
    setLoading(true);
    setTimeout(() => {
      const devToken = `cf_turnstile_token_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
      setLoading(false);
      setVerified(true);
      onVerifyRef.current(devToken);
    }, 250);
  };

  // Automatically trigger local dev verification once required form fields are completed
  useEffect(() => {
    if (!autoTriggerWhenReady || hasRealCloudflareKey || isProdBuild || verified || loading) return;
    handleManualDevVerify();
  }, [autoTriggerWhenReady, hasRealCloudflareKey, isProdBuild, verified, loading]);

  // Reset Turnstile widget when parent increments resetSignal (e.g. after a failed submit or logout)
  useEffect(() => {
    if (!resetSignal) return;
    setVerified(false);
    setLoading(false);
    setWidgetError("");
    if (widgetIdRef.current && typeof window !== "undefined" && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetSignal]);

  // Real Cloudflare Turnstile Widget
  if (hasRealCloudflareKey) {
    return (
      <div style={{ width: "100%", maxWidth: "330px", display: "flex", flexDirection: "column", gap: "6px" }}>
        <div ref={containerRef} data-testid="cf-turnstile-widget" />
        {widgetError && (
          <div style={{ fontSize: "12px", color: "#dc2626", fontWeight: "700" }}>
            {widgetError}
          </div>
        )}
      </div>
    );
  }

  // Production build without configured Cloudflare Turnstile site key: fail closed (never issue bypass token)
  if (isProdBuild) {
    return (
      <div
        role="alert"
        style={{
          border: "1px solid #fecaca",
          borderRadius: "8px",
          padding: "12px 14px",
          backgroundColor: "#fef2f2",
          color: "#991b1b",
          width: "100%",
          maxWidth: "330px",
          fontSize: "12px",
          fontWeight: "700",
          display: "flex",
          alignItems: "center",
          gap: "8px",
        }}
      >
        <AlertTriangle size={18} style={{ flexShrink: 0, color: "#dc2626" }} />
        <span>Human verification unavailable: NEXT_PUBLIC_TURNSTILE_SITE_KEY is not configured.</span>
      </div>
    );
  }

  // Local development interactive challenge (starts UNVERIFIED on mount)
  return (
    <div
      style={{
        border: "1px solid #d1d5db",
        borderRadius: "6px",
        padding: "12px 14px",
        backgroundColor: "#fafafa",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        width: "100%",
        maxWidth: "310px",
        boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
        fontFamily: "system-ui, -apple-system, sans-serif",
        userSelect: "none",
      }}
    >
      <div
        onClick={handleManualDevVerify}
        role="button"
        data-testid="cf-turnstile-dev-toggle"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleManualDevVerify();
          }
        }}
        style={{ display: "flex", alignItems: "center", gap: "10px", cursor: verified ? "default" : "pointer" }}
      >
        <div
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "4px",
            border: verified ? "none" : "2px solid #9ca3af",
            backgroundColor: verified ? "#10b981" : "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "all 0.2s",
          }}
        >
          {loading ? (
            <RefreshCw size={15} className="animate-spin text-pink-600" style={{ color: "#e63b7a" }} />
          ) : verified ? (
            <ShieldCheck size={18} color="#ffffff" />
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontSize: "13px", fontWeight: "700", color: "#374151" }}>
            {loading ? "Verifying..." : verified ? "Verified" : "Verify you are human"}
          </span>
          <span style={{ fontSize: "10px", color: "#64748b" }}>
            {verified ? "Dev challenge complete" : "Click checkbox (local dev mode)"}
          </span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", fontSize: "9px", color: "#6b7280" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "3px", fontWeight: "800", color: "#f38020", fontSize: "10px" }}>
          <span>CLOUDFLARE</span>
        </div>
        <span>Turnstile · Dev</span>
      </div>
    </div>
  );
}
