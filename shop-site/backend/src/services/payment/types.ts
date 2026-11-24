export type PaymentMethodCode = "COD" | "BANGLA_QR" | string;

export type PaymentStatusCode = "UNPAID" | "PENDING_VERIFICATION" | "PAID" | "FAILED" | "CANCELLED" | "REFUNDED";

export type OrderStatusCode = "PENDING" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED";

export interface PaymentInitParams {
  orderId: string;
  orderNumber: string;
  amount: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string;
  zone?: string;
  senderAccount?: string;
  customerReportedTrxId?: string;
  metadata?: Record<string, any>;
}

export interface PaymentResult {
  success: boolean;
  paymentMethod: PaymentMethodCode;
  paymentStatus: PaymentStatusCode;
  orderStatus: OrderStatusCode;
  transactionReference?: string;
  instructionNotice?: string;
  requiresRedirect?: boolean;
  redirectUrl?: string;
  details?: Record<string, any>;
}

export interface PaymentVerificationParams {
  orderId: string;
  orderNumber: string;
  verifiedTrxRef: string;
  verifiedAmount?: number;
  adminId: string;
  adminName?: string;
  notes?: string;
}

export interface PaymentVerificationResult {
  success: boolean;
  paymentStatus: PaymentStatusCode;
  orderStatus: OrderStatusCode;
  verifiedTrxRef: string;
  verifiedAt: Date;
  verifiedByAdminId: string;
  message: string;
  logId?: string;
}

export interface PaymentAdapter {
  readonly methodCode: PaymentMethodCode;
  readonly displayName: string;
  readonly isOnlineGateway: boolean;
  isActive(): boolean;
  initiatePayment(params: PaymentInitParams): Promise<PaymentResult>;
  verifyPayment?(params: PaymentVerificationParams): Promise<PaymentVerificationResult>;
}
