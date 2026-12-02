"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";

export type OrderDropdownActionType =
  | "CALL"
  | "NO_ANSWER"
  | "CONFIRM_DETAILS"
  | "SCHEDULE"
  | "ADD_NOTE"
  | "MARK_PROCESSING"
  | "SEND_PATHAO"
  | "MARK_DELIVERED"
  | "HOLD"
  | "CANCEL"
  | "VIEW_DETAILS"
  | "PRINT_VOUCHER";

interface OrderActionsDropdownProps {
  order: any;
  isBusy: boolean;
  onAction: (order: any, action: OrderDropdownActionType) => void;
}

export default function OrderActionsDropdown({ order, isBusy, onAction }: OrderActionsDropdownProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const rawStatus = String(order.orderStatus || order.status || "Pending").trim();
  const status = rawStatus.toLowerCase();
  const isTerminal = status === "cancelled" || status === "delivered";
  const hasConsignment = Boolean(order.consignmentId || order.courierConsignmentId);

  const menuItems: Array<{
    action: OrderDropdownActionType;
    label: string;
    color?: string;
    dividerBefore?: boolean;
  }> = [];

  if (!isTerminal) {
    if (["pending", "no answer", "on hold", "confirm details"].includes(status)) {
      menuItems.push({ action: "CALL", label: "📞 Call Customer", color: "#0284c7" });
    }
    if (["pending", "calling", "no answer", "on hold", "confirm details"].includes(status)) {
      menuItems.push({ action: "NO_ANSWER", label: "❌ Mark as No Answer", color: "#ea580c" });
      menuItems.push({ action: "CONFIRM_DETAILS", label: "✅ Confirm Details", color: "#16a34a" });
    }
    if (["confirmed", "scheduled", "processing", "confirm details"].includes(status)) {
      menuItems.push({
        action: "SCHEDULE",
        label: order.scheduledDate ? "📅 Reschedule Order" : "📅 Schedule Order",
        color: "#7c3aed",
      });
    }

    menuItems.push({ action: "ADD_NOTE", label: "📝 Add Note", color: "#334155" });

    if (["confirmed", "scheduled"].includes(status)) {
      menuItems.push({ action: "MARK_PROCESSING", label: "🚚 Mark as Processing", color: "#4338ca" });
    }
    if (["confirmed", "scheduled", "processing"].includes(status) && !hasConsignment) {
      menuItems.push({ action: "SEND_PATHAO", label: "🚀 Send to Pathao", color: "#059669" });
    }
    if (["processing", "shipped"].includes(status)) {
      menuItems.push({ action: "MARK_DELIVERED", label: "🎉 Mark as Delivered", color: "#065f46" });
    }
    if (status !== "on hold") {
      menuItems.push({ action: "HOLD", label: "⏸ Put On Hold", color: "#475569" });
    }
    menuItems.push({ action: "CANCEL", label: "❌ Cancel Order", color: "#dc2626", dividerBefore: true });
  }

  menuItems.push({
    action: "VIEW_DETAILS",
    label: "👁 View Details & Timeline",
    color: "#1e293b",
    dividerBefore: menuItems.length > 0,
  });
  menuItems.push({ action: "PRINT_VOUCHER", label: "🖨 Print Voucher", color: "#e63b7a" });

  const updatePosition = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 225;
    const estimatedHeight = Math.min(360, menuItems.length * 38 + 20);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp ? Math.max(8, rect.top - estimatedHeight - 4) : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 4);
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    setCoords({ top, left, openUp });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleScrollOrResize = (e?: Event) => {
      if (e && e.target instanceof Node && menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isBusy) return;
    setOpen((prev) => !prev);
  };

  const handleSelect = (action: OrderDropdownActionType) => {
    setOpen(false);
    if (isBusy) return;
    onAction(order, action);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={handleToggle}
        disabled={isBusy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Order actions for #${order.orderNumber}`}
        data-testid={`order-actions-btn-${order.orderNumber}`}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "4px",
          padding: "6px 10px",
          borderRadius: "8px",
          border: open ? "1.5px solid #e63b7a" : "1.5px solid #cbd5e1",
          backgroundColor: open ? "#fff0f5" : "#ffffff",
          color: open ? "#e63b7a" : "#334155",
          fontWeight: "800",
          fontSize: "12px",
          cursor: isBusy ? "wait" : "pointer",
          boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
          transition: "all 0.15s ease",
        }}
      >
        {isBusy ? (
          <span>⏳</span>
        ) : (
          <>
            <MoreVertical size={15} />
            <span>Actions</span>
          </>
        )}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid={`order-actions-menu-${order.orderNumber}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: "225px",
              maxHeight: "370px",
              overflowY: "auto",
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              border: "1px solid #e2e8f0",
              boxShadow: "0 18px 36px -6px rgba(15, 23, 42, 0.25)",
              zIndex: 10040,
              padding: "6px",
              display: "flex",
              flexDirection: "column",
              gap: "2px",
            }}
          >
            <div
              style={{
                padding: "6px 10px",
                fontSize: "10.5px",
                fontWeight: "900",
                color: "#64748b",
                textTransform: "uppercase",
                letterSpacing: "0.4px",
                borderBottom: "1px solid #f1f5f9",
                marginBottom: "2px",
              }}
            >
              Order #{order.orderNumber} ({rawStatus})
            </div>
            {menuItems.map((item) => (
              <React.Fragment key={item.action}>
                {item.dividerBefore && <div style={{ height: "1px", backgroundColor: "#f1f5f9", margin: "4px 0" }} />}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelect(item.action)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: "7px",
                    border: "none",
                    backgroundColor: "transparent",
                    color: item.color || "#1e293b",
                    fontSize: "12.5px",
                    fontWeight: "700",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    transition: "background-color 0.1s ease",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = "#f8fafc";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = "transparent";
                  }}
                >
                  {item.label}
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
