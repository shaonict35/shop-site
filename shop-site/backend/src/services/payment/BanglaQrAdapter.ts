import {
  PaymentAdapter,
  PaymentInitParams,
  PaymentResult,
  PaymentVerificationParams,
  PaymentVerificationResult,
} from "./types";
import prisma from "../../prisma";

/**
 * Merchant Bangla QR Payment Adapter
 * National Interoperable QR Standard (Bangladesh Bank)
 * Customer scans merchant QR code with any supported banking/MFS app.
 *
 * Security Rules:
 * - Never generate fake or simulated QR strings.
 * - Always display actual merchant QR standee / image.
 * - Displays exact order amount and unique order reference (e.g. GG-123456).
 * - Saves order with payment_status = "PENDING_VERIFICATION".
 * - Customer input (trxId/phone) is treated as customer note, NEVER trusted automatically.
 * - Admin verifies against official merchant bank statement or MFS acquiring portal.
 * - Sets payment_status = "PAID" only upon authorized admin verification.
 * - Records verified transaction reference, admin ID, and verification timestamp.
 */
export class BanglaQrAdapter implements PaymentAdapter {
  readonly methodCode = "BANGLA_QR";
  readonly displayName = "Bangla QR Merchant Payment";
  readonly isOnlineGateway = false;

  // Merchant Bangla QR Image Path (Stored locally on frontend public or configured via Setting)
  static readonly DEFAULT_QR_IMAGE_PATH = "/images/payments/bangla-qr-merchant.png";

  isActive(): boolean {
    return true;
  }

  async initiatePayment(params: PaymentInitParams): Promise<PaymentResult> {
    if (!params.orderId || !params.orderNumber) {
      throw new Error("Order ID and Order Number are required for Bangla QR payment initiation.");
    }
    if (params.amount <= 0) {
      throw new Error("Invalid order amount for Bangla QR payment.");
    }

    // Read custom QR image from Setting table if merchant uploaded one
    let qrImageUrl = BanglaQrAdapter.DEFAULT_QR_IMAGE_PATH;
    try {
      const setting = await prisma.setting.findUnique({
        where: { key: "MERCHANT_BANGLA_QR_IMAGE" },
      });
      if (setting?.value) {
        qrImageUrl = setting.value;
      }
    } catch (_) {}

    return {
      success: true,
      paymentMethod: "BANGLA_QR",
      paymentStatus: "PENDING_VERIFICATION",
      orderStatus: "PENDING",
      transactionReference: params.orderNumber,
      instructionNotice:
        "Scan the official merchant Bangla QR code using any banking or MFS app (Citytouch, EBL SKYBANKING, bKash, Nagad, etc.). Pay the exact amount and enter your Order Number as reference.",
      requiresRedirect: false,
      details: {
        settlementType: "BANGLA_QR",
        qrImageUrl,
        exactAmount: params.amount,
        uniqueReference: params.orderNumber,
        verificationStatus: "AWAITING_ADMIN_BANK_RECONCILIATION",
      },
    };
  }

  async verifyPayment(params: PaymentVerificationParams): Promise<PaymentVerificationResult> {
    const { orderId, orderNumber, verifiedTrxRef, adminId, adminName, notes } = params;

    if (!orderId) {
      throw new Error("Order ID is required for payment verification.");
    }
    if (!verifiedTrxRef || !verifiedTrxRef.trim()) {
      throw new Error("Official bank or acquiring settlement reference is required for verification.");
    }
    if (!adminId) {
      throw new Error("Admin ID is required to audit payment verification.");
    }

    const verifiedAt = new Date();
    const cleanRef = verifiedTrxRef.trim().toUpperCase();

    // Verify order exists
    const order = await prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new Error(`Order with ID ${orderId} not found.`);
    }

    // Check for duplicate transaction reference across verified orders to prevent replay attack
    const existingVerified = await prisma.order.findFirst({
      where: {
        verifiedTrxRef: cleanRef,
        id: { not: orderId },
      } as any,
    });

    if (existingVerified) {
      throw new Error(
        `Transaction reference "${cleanRef}" has already been verified for another order (${existingVerified.orderNumber}). Replay attack prevented.`
      );
    }

    // Update order inside a transaction
    await prisma.$transaction([
      prisma.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: "PAID",
          orderStatus: order.orderStatus === "PENDING" || order.orderStatus === "Pending" ? "Processing" : order.orderStatus,
          verifiedByAdminId: adminId,
          verifiedAt,
          verifiedTrxRef: cleanRef,
          verificationNotes: notes || `Verified by Admin ${adminName || adminId}`,
        } as any,
      }),
      (prisma as any).paymentLog.create({
        data: {
          orderId,
          paymentMethod: "BANGLA_QR",
          action: "VERIFIED",
          amount: order.total,
          reference: cleanRef,
          adminId,
          details: JSON.stringify({
            verifiedAt: verifiedAt.toISOString(),
            adminName: adminName || "Admin",
            notes: notes || "Reconciled with official merchant bank statement.",
            orderNumber: order.orderNumber,
          }),
        },
      }),
      (prisma as any).orderStatusHistory.create({
        data: {
          orderId,
          status: "Processing",
          changedBy: adminName || adminId,
          note: `Payment verified via Bangla QR. Ref: ${cleanRef}`,
        },
      }),
    ]);

    return {
      success: true,
      paymentStatus: "PAID",
      orderStatus: "PROCESSING",
      verifiedTrxRef: cleanRef,
      verifiedAt,
      verifiedByAdminId: adminId,
      message: `Payment of ৳${order.total} successfully verified for Order #${order.orderNumber}.`,
    };
  }
}
