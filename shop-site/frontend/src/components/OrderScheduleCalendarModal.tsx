"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, X, CheckCircle2, AlertCircle } from "lucide-react";

interface OrderScheduleCalendarModalProps {
  isOpen: boolean;
  order: any | null;
  onClose: () => void;
  onConfirmSchedule: (payload: {
    orderId: string;
    scheduledDateIso: string;
    deliveryTimeSlot: string;
    scheduleNotes: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];
const DAY_HEADERS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseSavedTime(slot?: string | null, isoDate?: string | null): { hour: string; minute: string; period: "AM" | "PM" } {
  if (slot) {
    const m = slot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (m) {
      return {
        hour: String(parseInt(m[1], 10)).padStart(2, "0"),
        minute: m[2],
        period: m[3].toUpperCase() === "AM" ? "AM" : "PM",
      };
    }
    if (slot.toLowerCase().includes("morning")) return { hour: "10", minute: "00", period: "AM" };
    if (slot.toLowerCase().includes("afternoon")) return { hour: "02", minute: "30", period: "PM" };
    if (slot.toLowerCase().includes("evening")) return { hour: "06", minute: "30", period: "PM" };
  }
  if (isoDate) {
    const dt = new Date(isoDate);
    if (!isNaN(dt.getTime()) && (dt.getHours() !== 0 || dt.getMinutes() !== 0)) {
      const h24 = dt.getHours();
      const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const mins = Math.floor(dt.getMinutes() / 15) * 15;
      return {
        hour: String(h12).padStart(2, "0"),
        minute: String(mins).padStart(2, "0"),
        period,
      };
    }
  }
  return { hour: "11", minute: "00", period: "AM" };
}

export default function OrderScheduleCalendarModal({
  isOpen,
  order,
  onClose,
  onConfirmSchedule,
}: OrderScheduleCalendarModalProps) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayYmd = useMemo(() => toLocalYmd(today), [today]);

  const [viewYear, setViewYear] = useState<number>(today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(today.getMonth());
  const [selectedYmd, setSelectedYmd] = useState<string>("");
  const [hour, setHour] = useState<string>("11");
  const [minute, setMinute] = useState<string>("00");
  const [period, setPeriod] = useState<"AM" | "PM">("AM");
  const [notes, setNotes] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");

  const isReschedule = Boolean(order?.scheduledDate);

  // Hydrate initial calendar state whenever modal opens for an order
  useEffect(() => {
    if (!isOpen || !order) return;
    setErrorMsg("");
    setSubmitting(false);

    if (order.scheduledDate) {
      const prevDt = new Date(order.scheduledDate);
      if (!isNaN(prevDt.getTime())) {
        const ymd = toLocalYmd(prevDt);
        setViewYear(prevDt.getFullYear());
        setViewMonth(prevDt.getMonth());
        setSelectedYmd(ymd >= todayYmd ? ymd : "");
        const t = parseSavedTime(order.deliveryTimeSlot, order.scheduledDate);
        setHour(t.hour);
        setMinute(t.minute);
        setPeriod(t.period);
        setNotes(order.scheduleNotes || "");
        return;
      }
    }

    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedYmd("");
    setHour("11");
    setMinute("00");
    setPeriod("AM");
    setNotes("");
  }, [isOpen, order, today, todayYmd]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, submitting, onClose]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; ymd: string; isPast: boolean; isToday: boolean }> = [];

    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push({ day: null, ymd: "", isPast: true, isToday: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const cellDate = new Date(viewYear, viewMonth, d);
      const ymd = toLocalYmd(cellDate);
      cells.push({
        day: d,
        ymd,
        isPast: cellDate.getTime() < today.getTime(),
        isToday: ymd === todayYmd,
      });
    }
    return cells;
  }, [viewYear, viewMonth, today, todayYmd]);

  if (!isOpen || !order) return null;

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const formattedTime12h = `${hour}:${minute} ${period}`;
  const selectedDateReadable = selectedYmd
    ? new Date(`${selectedYmd}T12:00:00`).toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : null;

  const existingReadable = order.scheduledDate
    ? `${new Date(order.scheduledDate).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })}${order.deliveryTimeSlot ? ` at ${order.deliveryTimeSlot}` : ""}`
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedYmd) {
      setErrorMsg("Please select a future delivery date from the calendar.");
      return;
    }
    if (selectedYmd < todayYmd) {
      setErrorMsg("Past dates cannot be scheduled. Please choose today or a future date.");
      return;
    }
    if (!hour || !minute || !period) {
      setErrorMsg("Please select a delivery time.");
      return;
    }

    let h24 = parseInt(hour, 10) % 12;
    if (period === "PM") h24 += 12;
    const minNum = parseInt(minute, 10) || 0;
    const [yr, mo, dy] = selectedYmd.split("-").map(Number);
    const localCombined = new Date(yr, mo - 1, dy, h24, minNum, 0, 0);

    setErrorMsg("");
    setSubmitting(true);
    try {
      const res = await onConfirmSchedule({
        orderId: order.id,
        scheduledDateIso: localCombined.toISOString(),
        deliveryTimeSlot: formattedTime12h,
        scheduleNotes: notes.trim(),
      });
      if (!res.ok) {
        setErrorMsg(res.error || "Failed to save delivery schedule.");
      } else {
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Network error while saving schedule.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={() => !submitting && onClose()}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.65)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10050,
        padding: "16px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isReschedule ? "Reschedule Order Delivery" : "Schedule Order Delivery"}
        style={{
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          width: "100%",
          maxWidth: "500px",
          maxHeight: "92vh",
          overflowY: "auto",
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.3)",
          border: "1px solid #e2e8f0",
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            background: "linear-gradient(135deg, #7c3aed 0%, #e63b7a 100%)",
            padding: "16px 20px",
            color: "#ffffff",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            position: "sticky",
            top: 0,
            zIndex: 2,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <CalendarIcon size={20} />
            <div>
              <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "900" }}>
                {isReschedule ? "Reschedule Order Delivery" : "Schedule Order Delivery"}
              </h3>
              <p style={{ margin: 0, fontSize: "12px", opacity: 0.9 }}>
                Order #{order.orderNumber} • {order.customerName || "Customer"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            aria-label="Close scheduler"
            style={{
              background: "rgba(255,255,255,0.2)",
              border: "none",
              borderRadius: "50%",
              width: "30px",
              height: "30px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Existing Schedule Notice if Rescheduling */}
          {existingReadable && (
            <div
              style={{
                backgroundColor: "#f3e8ff",
                border: "1px solid #d8b4fe",
                borderRadius: "10px",
                padding: "10px 12px",
                fontSize: "12.5px",
                color: "#6b21a8",
                fontWeight: "700",
              }}
            >
              📌 Current Scheduled Date: <strong>{existingReadable}</strong>
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                backgroundColor: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                padding: "10px 12px",
                borderRadius: "8px",
                fontSize: "12.5px",
                fontWeight: "700",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <AlertCircle size={16} />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Monthly Visual Calendar */}
          <div style={{ border: "1.5px solid #e2e8f0", borderRadius: "12px", padding: "14px", backgroundColor: "#f8fafc" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Previous Month"
                style={{
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: "8px",
                  padding: "6px 10px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  color: "#334155",
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <div style={{ fontSize: "15px", fontWeight: "900", color: "#0f172a" }}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </div>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Next Month"
                style={{
                  background: "#ffffff",
                  border: "1px solid #cbd5e1",
                  borderRadius: "8px",
                  padding: "6px 10px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  color: "#334155",
                }}
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {/* Day-of-week header */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "4px", marginBottom: "6px" }}>
              {DAY_HEADERS.map((dh) => (
                <div
                  key={dh}
                  style={{
                    textAlign: "center",
                    fontSize: "11px",
                    fontWeight: "800",
                    color: "#64748b",
                    padding: "4px 0",
                    textTransform: "uppercase",
                  }}
                >
                  {dh}
                </div>
              ))}
            </div>

            {/* Day grid */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "5px" }}>
              {calendarCells.map((cell, idx) => {
                if (cell.day === null) {
                  return <div key={`empty-${idx}`} style={{ height: "38px" }} />;
                }
                const isSelected = cell.ymd === selectedYmd;
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    disabled={cell.isPast}
                    onClick={() => setSelectedYmd(cell.ymd)}
                    aria-label={`Select ${cell.ymd}`}
                    style={{
                      height: "38px",
                      borderRadius: "8px",
                      border: isSelected
                        ? "2px solid #7c3aed"
                        : cell.isToday
                        ? "2px solid #e63b7a"
                        : "1px solid #e2e8f0",
                      backgroundColor: isSelected
                        ? "#7c3aed"
                        : cell.isPast
                        ? "#f1f5f9"
                        : "#ffffff",
                      color: isSelected
                        ? "#ffffff"
                        : cell.isPast
                        ? "#cbd5e1"
                        : cell.isToday
                        ? "#e63b7a"
                        : "#0f172a",
                      fontWeight: isSelected || cell.isToday ? "900" : "700",
                      fontSize: "13px",
                      cursor: cell.isPast ? "not-allowed" : "pointer",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      position: "relative",
                      transition: "all 0.12s ease",
                    }}
                  >
                    <span>{cell.day}</span>
                    {cell.isToday && !isSelected && (
                      <span
                        style={{
                          width: "4px",
                          height: "4px",
                          borderRadius: "50%",
                          backgroundColor: "#e63b7a",
                          marginTop: "1px",
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Selector */}
          <div style={{ border: "1.5px solid #e2e8f0", borderRadius: "12px", padding: "14px", backgroundColor: "#ffffff" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "10px", fontSize: "13px", fontWeight: "800", color: "#0f172a" }}>
              <Clock size={15} color="#7c3aed" />
              <span>Select Delivery Time *</span>
            </div>

            {/* Quick Presets */}
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
              {[
                { label: "Morning (10:30 AM)", h: "10", m: "30", p: "AM" as const },
                { label: "Noon (01:00 PM)", h: "01", m: "00", p: "PM" as const },
                { label: "Afternoon (03:30 PM)", h: "03", m: "30", p: "PM" as const },
                { label: "Evening (06:30 PM)", h: "06", m: "30", p: "PM" as const },
              ].map((preset) => {
                const active = hour === preset.h && minute === preset.m && period === preset.p;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setHour(preset.h);
                      setMinute(preset.m);
                      setPeriod(preset.p);
                    }}
                    style={{
                      padding: "4px 9px",
                      fontSize: "11px",
                      fontWeight: "700",
                      borderRadius: "6px",
                      border: active ? "1.5px solid #7c3aed" : "1px solid #cbd5e1",
                      backgroundColor: active ? "#f3e8ff" : "#f8fafc",
                      color: active ? "#6b21a8" : "#475569",
                      cursor: "pointer",
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* Exact 12-hour selector */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
              <div>
                <label style={{ fontSize: "11px", fontWeight: "700", color: "#64748b", display: "block", marginBottom: "3px" }}>Hour</label>
                <select
                  value={hour}
                  onChange={(e) => setHour(e.target.value)}
                  style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13px", fontWeight: "700", backgroundColor: "#fff" }}
                >
                  {["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: "11px", fontWeight: "700", color: "#64748b", display: "block", marginBottom: "3px" }}>Minute</label>
                <select
                  value={minute}
                  onChange={(e) => setMinute(e.target.value)}
                  style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13px", fontWeight: "700", backgroundColor: "#fff" }}
                >
                  {["00", "15", "30", "45"].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: "11px", fontWeight: "700", color: "#64748b", display: "block", marginBottom: "3px" }}>AM / PM</label>
                <select
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as "AM" | "PM")}
                  style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1.5px solid #cbd5e1", fontSize: "13px", fontWeight: "700", backgroundColor: "#fff" }}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </div>
          </div>

          {/* Delivery Notes */}
          <div>
            <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>
              Schedule Instructions (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Call customer 30 minutes before arrival..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "8px",
                border: "1.5px solid #cbd5e1",
                fontSize: "13px",
                outline: "none",
              }}
            />
          </div>

          {/* Readable Final Confirmation Summary */}
          <div
            style={{
              backgroundColor: selectedDateReadable ? "#f0fdf4" : "#f8fafc",
              border: selectedDateReadable ? "1.5px solid #86efac" : "1.5px dashed #cbd5e1",
              borderRadius: "10px",
              padding: "12px 14px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
            }}
          >
            <CheckCircle2 size={18} color={selectedDateReadable ? "#16a34a" : "#94a3b8"} />
            <div style={{ fontSize: "12.5px", color: selectedDateReadable ? "#166534" : "#64748b", fontWeight: "700" }}>
              {selectedDateReadable ? (
                <>
                  Selected Delivery Slot: <strong style={{ color: "#0f172a" }}>{selectedDateReadable}</strong> at{" "}
                  <strong style={{ color: "#7c3aed" }}>{formattedTime12h}</strong>
                </>
              ) : (
                "Select a valid future date above to preview the final schedule."
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", paddingTop: "4px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              style={{
                padding: "10px 18px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#f1f5f9",
                color: "#334155",
                fontWeight: "700",
                fontSize: "13px",
                cursor: submitting ? "not-allowed" : "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedYmd}
              style={{
                padding: "10px 20px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: submitting || !selectedYmd ? "#94a3b8" : "#7c3aed",
                color: "#ffffff",
                fontWeight: "800",
                fontSize: "13px",
                cursor: submitting || !selectedYmd ? "not-allowed" : "pointer",
                boxShadow: selectedYmd && !submitting ? "0 4px 12px rgba(124, 58, 237, 0.35)" : "none",
              }}
            >
              {submitting ? "Saving Schedule..." : isReschedule ? "Confirm Reschedule" : "Confirm Schedule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
