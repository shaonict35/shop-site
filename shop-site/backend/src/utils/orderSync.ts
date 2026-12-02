import prisma from "../prisma";

export const CUSTOMER_STATUS_MAP: Record<string, string> = {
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

const NOTIFIABLE_STATUSES = new Set([
  "confirmed",
  "scheduled",
  "processing",
  "shipped",
  "out for delivery",
  "delivered",
  "cancelled",
]);

export function mapAdminStatusToCustomerDisplay(status?: string | null): string {
  const key = String(status || "Pending").trim().toLowerCase();
  return CUSTOMER_STATUS_MAP[key] || status || "Order Placed";
}

export function extractCustomerNote(rawNotes?: string | null): string | null {
  if (!rawNotes) return null;
  const matches = [...rawNotes.matchAll(/\[CUSTOMER_NOTE:([^\]]+)\]/g)];
  if (matches.length === 0) return null;
  return matches.map(m => m[1].trim()).filter(Boolean).join(" • ") || null;
}

export function stripInternalNoteTags(rawNotes?: string | null): string | null {
  if (!rawNotes) return null;
  const cleaned = rawNotes
    .replace(/\[GUEST_TOKEN_HASH:[^\]]+\]/g, "")
    .replace(/\[STOCK_RESTORED\]/g, "")
    .replace(/\[CANCELLED_BY_CUSTOMER\]/g, "")
    .replace(/\[CUSTOMER_NOTE:([^\]]+)\]/g, "$1")
    .trim();
  return cleaned || null;
}

export function sanitizeOrderForCustomer(order: any) {
  if (!order) return order;
  const safeStatus = order.orderStatus || order.status || "Pending";
  const consignmentId = order.consignmentId || order.courierConsignmentId || order.courierTrackingId || null;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    address: order.address,
    zone: order.zone,
    deliveryCharge: order.deliveryCharge,
    subTotal: order.subTotal,
    discount: order.discount,
    total: order.total,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    orderStatus: safeStatus,
    customerStatusLabel: mapAdminStatusToCustomerDisplay(safeStatus),
    customerStatusDisplay: mapAdminStatusToCustomerDisplay(safeStatus),
    customerNote: order.customerNote || extractCustomerNote(order.notes),
    scheduledDate: order.scheduledDate || null,
    deliveryTimeSlot: order.deliveryTimeSlot || null,
    consignmentId,
    courierTrackingId: order.courierTrackingId || consignmentId,
    courierName: consignmentId ? (order.courierName || "Pathao Courier") : null,
    courierStatus: consignmentId ? (order.courierStatus || "Dispatched") : null,
    trackingLink: consignmentId ? (order.trackingLink || `https://pathao.com/courier/tracking/?consignment_id=${consignmentId}`) : null,
    orderItems: order.orderItems || [],
    items: order.orderItems || order.items || [],
  };
}

export function filterActivitiesForCustomer(activities: any[]): any[] {
  if (!Array.isArray(activities)) return [];
  const hiddenActions = new Set(["INTERNAL_NOTE"]);
  return activities
    .filter(act => !hiddenActions.has(act.action))
    .map(act => {
      const nextStatusLabel = mapAdminStatusToCustomerDisplay(act.newStatus);
      let safeNotes = act.notes || "";
      if (act.action === "NO_ANSWER" || act.action === "START_CALLING") {
        safeNotes = act.action === "NO_ANSWER"
          ? "We tried calling to confirm your order."
          : "Our support team is contacting you for order confirmation.";
      } else if (act.action === "CUSTOMER_NOTE") {
        safeNotes = safeNotes.replace(/^\[Customer Update\]\s*/i, "");
      }
      return {
        id: act.id,
        action: act.action,
        previousStatus: act.previousStatus ? mapAdminStatusToCustomerDisplay(act.previousStatus) : null,
        newStatus: nextStatusLabel,
        rawStatus: act.newStatus,
        notes: safeNotes,
        createdAt: act.createdAt,
      };
    });
}

export async function emitOrderSyncAndNotify(
  app: any,
  order: any,
  newStatus: string,
  customMessage?: string
) {
  const safeOrder = sanitizeOrderForCustomer({ ...order, orderStatus: newStatus });

  // 1. Real-time Socket.IO broadcasts (Staff room + Private Customer room + Order tracking room)
  try {
    const io = app?.get?.("io");
    if (io) {
      io.to("admin_staff").emit("content_updated", { type: "orders", action: "updated", id: order.id, orderNumber: order.orderNumber });
      io.to("admin_staff").emit("data_sync", { type: "orders" });
      if (order.customerId) {
        io.to(`customer_${order.customerId}`).emit("order_status_updated", safeOrder);
      }
      if (order.orderNumber) {
        io.to(`order_${order.orderNumber}`).emit("order_status_updated", safeOrder);
      }
    }
  } catch (sockErr) {
    console.warn("[Socket Order Sync Warning]:", sockErr);
  }

  // 2. Deduplicated In-App Notification for owning customer
  const statusKey = String(newStatus || "").trim().toLowerCase();
  if (order.customerId && (NOTIFIABLE_STATUSES.has(statusKey) || customMessage)) {
    try {
      const settingKey = `CUSTOMER_NOTIFICATIONS_${order.customerId}`;
      const existingRow = await prisma.setting.findUnique({ where: { key: settingKey } });
      const list: any[] = existingRow?.value ? JSON.parse(existingRow.value) : [];

      const displayLabel = mapAdminStatusToCustomerDisplay(newStatus);
      const dedupeKey = `${order.orderNumber}_${statusKey}${customMessage ? `_${customMessage}` : ""}`;

      if (!list.some((n: any) => n.dedupeKey === dedupeKey)) {
        const title = `Order #${order.orderNumber}: ${displayLabel}`;
        const message = customMessage
          ? customMessage
          : statusKey === "scheduled" && order.scheduledDate
            ? `Your order is scheduled for delivery on ${new Date(order.scheduledDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}${order.deliveryTimeSlot ? ` (${order.deliveryTimeSlot})` : ""}.`
            : `Your order status is now "${displayLabel}".`;

        const notifItem = {
          id: `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          orderNumber: order.orderNumber,
          status: newStatus,
          customerStatusLabel: displayLabel,
          title,
          message,
          dedupeKey,
          isRead: false,
          createdAt: new Date().toISOString(),
        };

        const updatedList = [notifItem, ...list].slice(0, 40);
        await prisma.setting.upsert({
          where: { key: settingKey },
          update: { value: JSON.stringify(updatedList) },
          create: { key: settingKey, value: JSON.stringify(updatedList) }
        });

        const io = app?.get?.("io");
        if (io) {
          io.to(`customer_${order.customerId}`).emit("customer_notification", notifItem);
        }
      }
    } catch (notifErr) {
      console.warn("[Customer Notification Sync Warning]:", notifErr);
    }
  }
}
