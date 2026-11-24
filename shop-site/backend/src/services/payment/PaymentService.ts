import {
  PaymentAdapter,
  PaymentInitParams,
  PaymentResult,
  PaymentVerificationParams,
  PaymentVerificationResult,
} from "./types";
import { CodAdapter } from "./CodAdapter";
import { BanglaQrAdapter } from "./BanglaQrAdapter";
import prisma from "../../prisma";

/**
 * Provider-Independent Payment Service
 * Orchestrates payment initialization, reconciliation, verification, and audit logging.
 * Decoupled architecture allowing future gateways to be plugged in without rewriting checkout.
 */
export class PaymentService {
  private static instance: PaymentService;
  private adapters: Map<string, PaymentAdapter> = new Map();

  private constructor() {
    // Register built-in zero-gateway-cost adapters
    this.registerAdapter(new CodAdapter());
    this.registerAdapter(new BanglaQrAdapter());
  }

  public static getInstance(): PaymentService {
    if (!PaymentService.instance) {
      PaymentService.instance = new PaymentService();
    }
    return PaymentService.instance;
  }

  /**
   * Register a new payment adapter (e.g. future approved gateway)
   */
  public registerAdapter(adapter: PaymentAdapter): void {
    const key = adapter.methodCode.toUpperCase();
    this.adapters.set(key, adapter);
  }

  /**
   * Get an adapter by payment method code
   */
  public getAdapter(method: string): PaymentAdapter {
    const key = (method || "COD").trim().toUpperCase();
    // Normalize aliases
    let lookupKey = key;
    if (key === "CASH ON DELIVERY" || key === "CASH_ON_DELIVERY") lookupKey = "COD";
    if (key === "BANGLA_QR" || key === "BANGLAQR" || key === "QR") lookupKey = "BANGLA_QR";

    const adapter = this.adapters.get(lookupKey);
    if (!adapter) {
      throw new Error(`Unsupported or unconfigured payment method: "${method}".`);
    }
    return adapter;
  }

  /**
   * List only currently active and configured payment methods
   */
  public getActivePaymentMethods(): Array<{
    code: string;
    name: string;
    isOnlineGateway: boolean;
    description: string;
  }> {
    const methods: Array<{
      code: string;
      name: string;
      isOnlineGateway: boolean;
      description: string;
    }> = [];

    this.adapters.forEach((adapter) => {
      if (adapter.isActive()) {
        methods.push({
          code: adapter.methodCode,
          name: adapter.displayName,
          isOnlineGateway: adapter.isOnlineGateway,
          description:
            adapter.methodCode === "COD"
              ? "Pay with cash upon delivery at your doorstep."
              : "Scan with any bank or MFS app (City Bank, EBL, bKash, Nagad, etc.) using Bangla QR.",
        });
      }
    });

    return methods;
  }

  /**
   * Initiate payment for an order
   */
  public async initiatePayment(
    method: string,
    params: PaymentInitParams
  ): Promise<PaymentResult> {
    const adapter = this.getAdapter(method);
    const result = await adapter.initiatePayment(params);

    // Record initial PaymentLog
    try {
      await (prisma as any).paymentLog.create({
        data: {
          orderId: params.orderId,
          paymentMethod: result.paymentMethod,
          action: "INITIATED",
          amount: params.amount,
          reference: result.transactionReference || params.orderNumber,
          details: JSON.stringify({
            status: result.paymentStatus,
            instruction: result.instructionNotice,
            initiatedAt: new Date().toISOString(),
          }),
        },
      });
    } catch (logErr: any) {
      console.warn("Could not write initial PaymentLog:", logErr.message);
    }

    return result;
  }

  /**
   * Admin Payment Verification
   */
  public async verifyPayment(
    params: PaymentVerificationParams
  ): Promise<PaymentVerificationResult> {
    const order = await prisma.order.findUnique({
      where: { id: params.orderId },
    });

    if (!order) {
      throw new Error(`Order #${params.orderNumber || params.orderId} not found.`);
    }

    const adapter = this.getAdapter(order.paymentMethod);
    if (!adapter.verifyPayment) {
      throw new Error(
        `Payment method "${adapter.displayName}" does not support manual reconciliation.`
      );
    }

    return await adapter.verifyPayment(params);
  }

  /**
   * Admin Payment Rejection (for unverified / invalid QR claims)
   */
  public async rejectPayment(params: {
    orderId: string;
    adminId: string;
    adminName?: string;
    reason: string;
  }): Promise<{ success: boolean; message: string }> {
    const { orderId, adminId, adminName, reason } = params;

    const order = await prisma.order.findUnique({
      where: { id: orderId },
    });

    if (!order) {
      throw new Error(`Order not found.`);
    }

    await prisma.$transaction([
      prisma.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: "UNPAID",
          verificationNotes: `Verification Rejected by ${adminName || adminId}: ${reason}`,
        },
      }),
      (prisma as any).paymentLog.create({
        data: {
          orderId,
          paymentMethod: order.paymentMethod,
          action: "REJECTED",
          amount: order.total,
          adminId,
          details: JSON.stringify({
            rejectedAt: new Date().toISOString(),
            adminName: adminName || "Admin",
            reason,
          }),
        },
      }),
      (prisma as any).orderStatusHistory.create({
        data: {
          orderId,
          status: order.orderStatus,
          changedBy: adminName || adminId,
          note: `Payment verification rejected: ${reason}`,
        },
      }),
    ]);

    return {
      success: true,
      message: `Payment verification marked as rejected. Order remains UNPAID.`,
    };
  }
}

export const paymentService = PaymentService.getInstance();
