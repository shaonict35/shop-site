import { PaymentAdapter, PaymentInitParams, PaymentResult } from "./types";

/**
 * Cash on Delivery (COD) Payment Adapter
 * Zero gateway cost, physical cash settlement at delivery doorstep.
 * Strict standard:
 * - payment_method = "COD"
 * - payment_status = "UNPAID"
 * - order_status = "PENDING"
 */
export class CodAdapter implements PaymentAdapter {
  readonly methodCode = "COD";
  readonly displayName = "Cash on Delivery (COD)";
  readonly isOnlineGateway = false;

  isActive(): boolean {
    return true;
  }

  async initiatePayment(params: PaymentInitParams): Promise<PaymentResult> {
    if (!params.orderId || !params.orderNumber) {
      throw new Error("Order ID and Order Number are required for COD initiation.");
    }
    if (params.amount <= 0) {
      throw new Error("Invalid order amount for COD payment.");
    }

    return {
      success: true,
      paymentMethod: "COD",
      paymentStatus: "UNPAID",
      orderStatus: "PENDING",
      instructionNotice: "Pay cash in BDT upon delivery at your doorstep.",
      requiresRedirect: false,
      details: {
        settlementType: "CASH_ON_DELIVERY",
        currency: "BDT",
        amountPayable: params.amount,
        verified: false,
      },
    };
  }
}
