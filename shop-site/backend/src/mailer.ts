import nodemailer from "nodemailer";
import db from "./firebase";

// Helper to get active SMTP configuration (checks database settings first, then falls back to process.env)
export const getActiveSmtpConfig = async () => {
  let host = process.env.SMTP_HOST || "mail.glowgoodly.com";
  let port = parseInt(process.env.SMTP_PORT || "465", 10);
  let user = process.env.SMTP_USER || "support@glowgoodly.com";
  let pass = process.env.SMTP_PASS || "";
  let fromAddress = process.env.SMTP_FROM_EMAIL || `"GlowGoodly Official" <${user}>`;

  try {
    if (db) {
      const snap = await db.collection("settings").get();
      snap.forEach((doc: any) => {
        const data = doc.data();
        if (data?.key === "SMTP_HOST" && data.value) host = data.value.trim();
        if (data?.key === "SMTP_PORT" && data.value) port = parseInt(data.value.trim(), 10) || 465;
        if (data?.key === "SMTP_USER" && data.value) user = data.value.trim();
        if (data?.key === "SMTP_PASS" && data.value) pass = data.value.trim();
        if (data?.key === "SMTP_FROM_EMAIL" && data.value) fromAddress = data.value.trim();
      });
    }
  } catch (err) {
    console.warn("Could not read SMTP from settings table, using .env fallback:", err);
  }

  return { host, port, user, pass, fromAddress };
};

// SMTP Transporter Creator
export const getTransporter = (overrideConfig?: { host?: string; port?: number; user?: string; pass?: string }) => {
  const host = overrideConfig?.host || process.env.SMTP_HOST || "mail.glowgoodly.com";
  const port = overrideConfig?.port || parseInt(process.env.SMTP_PORT || "465", 10);
  const user = overrideConfig?.user || process.env.SMTP_USER || "support@glowgoodly.com";
  const pass = overrideConfig?.pass !== undefined ? overrideConfig.pass : (process.env.SMTP_PASS || "");

  const isSecure = port === 465;

  return nodemailer.createTransport({
    host,
    port,
    secure: isSecure, // true for 465 (SSL), false for 587 or 25 (TLS/STARTTLS)
    auth: pass ? { user, pass } : undefined,
    tls: {
      rejectUnauthorized: false, // Critical for shared hosting & cPanel self-signed SSL certificates
    },
    connectionTimeout: 10000, // 10s connection timeout to avoid hanging requests
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
};

/**
 * Test SMTP Connection & Send Test Email
 */
export async function testSmtpConnection(testRecipient: string, customConfig?: { host?: string; port?: number; user?: string; pass?: string; fromAddress?: string }) {
  const active = customConfig || await getActiveSmtpConfig();
  const transporter = getTransporter(active);

  // 1. Verify credentials and handshake
  await transporter.verify();

  // 2. Send test verification email
  const from = active.fromAddress || `"GlowGoodly System Test" <${active.user || "support@glowgoodly.com"}>`;
  const info = await transporter.sendMail({
    from,
    to: testRecipient,
    subject: "✅ GlowGoodly Hosting SMTP Connection Successful!",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #059669, #10b981); padding: 24px; text-align: center; color: #ffffff;">
          <h2 style="margin: 0; font-size: 22px;">⚡ SMTP Connection Verified</h2>
          <p style="margin: 6px 0 0 0; font-size: 14px; opacity: 0.95;">GlowGoodly Hosting Email Gateway is working perfectly!</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Hello Admin,</p>
          <p>This is a test email confirming that your <strong>Hosting SMTP configuration</strong> is successfully linked and operational.</p>
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 14px; border-radius: 8px; font-size: 13px;">
            <p style="margin: 4px 0;"><strong>SMTP Host:</strong> ${active.host}</p>
            <p style="margin: 4px 0;"><strong>SMTP Port:</strong> ${active.port} (${active.port === 465 ? "SSL" : "TLS"})</p>
            <p style="margin: 4px 0;"><strong>User / Sender:</strong> ${active.user}</p>
            <p style="margin: 4px 0;"><strong>Handshake Time:</strong> ${new Date().toLocaleString()}</p>
          </div>
          <p style="margin-top: 16px; font-size: 13px; color: #059669; font-weight: bold;">
            Customer purchase invoice receipts will now be delivered automatically from this hosting mailbox.
          </p>
        </div>
      </div>
    `
  });

  return info;
}

/**
 * 1. Send Login Credentials to Newly Created User/Staff
 */
export async function sendWelcomeUserEmail(toEmail: string, name: string, tempPass: string, role: string) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const fromAddress = config.fromAddress || `"GlowGoodly Support" <${config.user || "support@glowgoodly.com"}>`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #e63b7a, #ff758c); padding: 24px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 24px; font-weight: 800;">GlowGoodly Portal Access</h1>
          <p style="margin-top: 6px; font-size: 14px; opacity: 0.9;">Welcome to the GlowGoodly Team</p>
        </div>
        <div style="padding: 24px; color: #334155;">
          <h2 style="font-size: 18px; color: #0f172a; margin-top: 0;">Hello ${name},</h2>
          <p style="font-size: 14px; line-height: 1.6;">An account has been created for you on <strong>GlowGoodly</strong> as a <strong>${role}</strong>. Below are your login credentials:</p>
          
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 16px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 4px 0; font-size: 14px;"><strong>Email ID:</strong> ${toEmail}</p>
            <p style="margin: 4px 0; font-size: 14px;"><strong>Password:</strong> <span style="color: #e63b7a; font-weight: bold;">${tempPass}</span></p>
            <p style="margin: 4px 0; font-size: 14px;"><strong>Role:</strong> ${role}</p>
          </div>

          <p style="font-size: 13px; color: #64748b;">Please change your password after logging in for security.</p>
          
          <div style="text-align: center; margin-top: 24px;">
            <a href="https://glowgoodly.com/admin" style="background-color: #e63b7a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">Login to Admin Panel</a>
          </div>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; 2026 GlowGoodly Bangladesh. All rights reserved. | Contact: support@glowgoodly.com
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      subject: "🔑 Your GlowGoodly Account Login Credentials",
      html: htmlContent,
      replyTo: config.user || "support@glowgoodly.com",
      headers: {
        "X-Mailer": "Nodemailer GlowGoodly Engine",
        "X-Priority": "1 (Highest)"
      }
    });

    console.log(`Welcome email successfully sent to ${toEmail}`);
  } catch (err) {
    console.error("Failed to send welcome user email:", err);
  }
}

/**
 * 2. Send Beautiful & Spam-Compliant Order Receipt Invoice to Customer & Store
 */
export async function sendOrderReceiptEmail(order: any) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const senderEmail = config.user || "support@glowgoodly.com";
    const fromAddress = config.fromAddress || `"GlowGoodly Official" <${senderEmail}>`;
    const storeSupportEmail = "support@glowgoodly.com";

    // Determine destination recipients
    const customerEmail = (order.customerEmail || "").trim();
    const hasValidCustomerEmail = Boolean(customerEmail && customerEmail.includes("@"));

    // Prepare Items HTML and Text
    const items = order.orderItems || [];
    const itemsHtml = items.map((item: any) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 12px 8px; font-size: 13px; color: #1e293b;">
          <strong>${item.productName || item.name || "Product"}</strong><br/>
          <span style="font-size: 11px; color: #64748b;">${item.variantName || item.size || ""}</span>
        </td>
        <td style="padding: 12px 8px; font-size: 13px; text-align: center; color: #334155;">${item.quantity}</td>
        <td style="padding: 12px 8px; font-size: 13px; text-align: right; color: #334155;">৳${item.price}</td>
        <td style="padding: 12px 8px; font-size: 13px; text-align: right; font-weight: bold; color: #e63b7a;">৳${item.total || (item.price * item.quantity)}</td>
      </tr>
    `).join("");

    const itemsText = items.map((item: any, idx: number) => 
      `${idx + 1}. ${item.productName || item.name} (${item.variantName || item.size || "Default"}) - Qty: ${item.quantity} x ৳${item.price} = ৳${item.total || (item.price * item.quantity)}`
    ).join("\n");

    // Plain text alternative (Eliminates MIME_HTML_ONLY spam penalty)
    const plainTextReceipt = `
======================================================
           GLOWGOODLY - OFFICIAL ORDER RECEIPT
======================================================
Order Number: #${order.orderNumber}
Order Date: ${new Date(order.createdAt || Date.now()).toLocaleDateString("en-US", { day: 'numeric', month: 'short', year: 'numeric' })}
Payment Method: ${order.paymentMethod || "Cash on Delivery (COD)"} (${order.paymentStatus || "Pending"})
Order Status: ${order.orderStatus || "Pending"}

CUSTOMER DETAILS:
Name: ${order.customerName || "Customer"}
Phone: ${order.customerPhone || "N/A"}
Delivery Address: ${order.address || "N/A"}
Zone: ${order.zone || "Standard"}

ORDER ITEMS:
${itemsText}

PRICING BREAKDOWN:
Subtotal: ৳${order.subTotal || 0}
Delivery Charge: ৳${order.deliveryCharge || 0}
${order.discount > 0 ? `Discount: -৳${order.discount}\n` : ""}------------------------------------------------------
TOTAL PAYABLE: ৳${order.total || order.totalAmount || 0}
------------------------------------------------------

Thank you for shopping with GlowGoodly!
All our cosmetics and skincare products are 100% authentic.

If you have questions, please contact our help desk:
Email: support@glowgoodly.com
Phone: +8801609013011 / +8801971708689
Web: https://glowgoodly.com
Warehouse: 1162, East Monipur, Mirpur-2, Dhaka-1216, Bangladesh
======================================================
    `.trim();

    // High Quality Responsive HTML Receipt
    const htmlContent = `
      <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
      <html xmlns="http://www.w3.org/1999/xhtml">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
        <title>Order Receipt #${order.orderNumber} - GlowGoodly</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
        <div style="max-width: 620px; margin: 20px auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06);">
          <!-- Header Banner -->
          <div style="background: linear-gradient(135deg, #e63b7a 0%, #be185d 100%); padding: 26px 20px; text-align: center; color: #ffffff;">
            <h1 style="margin: 0; font-size: 24px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase;">GLOWGOODLY</h1>
            <p style="margin: 6px 0 0 0; font-size: 14px; font-weight: 600; opacity: 0.95;">Official Purchase Invoice & Order Confirmation</p>
          </div>

          <!-- Body Content -->
          <div style="padding: 24px; color: #334155;">
            <div style="display: flex; justify-content: space-between; border-bottom: 2px solid #f1f5f9; padding-bottom: 14px; margin-bottom: 18px;">
              <div>
                <p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">Order Number</p>
                <p style="margin: 3px 0 0 0; font-size: 18px; font-weight: 900; color: #e63b7a;">#${order.orderNumber}</p>
              </div>
              <div style="text-align: right;">
                <p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">Order Date</p>
                <p style="margin: 3px 0 0 0; font-size: 13px; font-weight: 700; color: #1e293b;">${new Date(order.createdAt || Date.now()).toLocaleDateString("en-US", { day: 'numeric', month: 'short', year: 'numeric' })}</p>
              </div>
            </div>

            <p style="font-size: 14px; color: #1e293b; margin: 0 0 8px 0;">Hello <strong>${order.customerName || "Valued Customer"}</strong>,</p>
            <p style="font-size: 13px; line-height: 1.6; color: #475569; margin: 0 0 18px 0;">
              Thank you for placing your order with GlowGoodly! Your order has been registered in our fulfillment system. Below is your complete purchase invoice:
            </p>

            <!-- Items Table -->
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <thead>
                <tr style="background-color: #f8fafc; border-bottom: 2px solid #cbd5e1; text-align: left;">
                  <th style="padding: 10px 8px; font-size: 11.5px; color: #475569; font-weight: 800; text-transform: uppercase;">Item</th>
                  <th style="padding: 10px 8px; font-size: 11.5px; color: #475569; font-weight: 800; text-align: center; text-transform: uppercase;">Qty</th>
                  <th style="padding: 10px 8px; font-size: 11.5px; color: #475569; font-weight: 800; text-align: right; text-transform: uppercase;">Price</th>
                  <th style="padding: 10px 8px; font-size: 11.5px; color: #475569; font-weight: 800; text-align: right; text-transform: uppercase;">Total</th>
                </tr>
              </thead>
              <tbody>
                ${itemsHtml}
              </tbody>
            </table>

            <!-- Pricing Summary Box -->
            <div style="background-color: #f8fafc; padding: 16px 18px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 20px;">
              <table style="width: 100%; font-size: 13px; color: #475569;">
                <tr>
                  <td style="padding: 4px 0;">Subtotal:</td>
                  <td style="padding: 4px 0; text-align: right; font-weight: 600;">৳${order.subTotal || 0}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0;">Delivery Charge (${order.zone || "Standard"}):</td>
                  <td style="padding: 4px 0; text-align: right; font-weight: 600;">৳${order.deliveryCharge || 0}</td>
                </tr>
                ${order.discount > 0 ? `
                  <tr>
                    <td style="padding: 4px 0; color: #166534;">Discount:</td>
                    <td style="padding: 4px 0; text-align: right; color: #166534; font-weight: 700;">-৳${order.discount}</td>
                  </tr>
                ` : ""}
                <tr style="border-top: 1.5px solid #cbd5e1;">
                  <td style="padding: 10px 0 4px 0; font-size: 15px; font-weight: 900; color: #0f172a;">Total Payable:</td>
                  <td style="padding: 10px 0 4px 0; text-align: right; font-size: 16px; font-weight: 900; color: #e63b7a;">৳${order.total || order.totalAmount || 0}</td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top: 6px; font-size: 12px; color: #64748b;">
                    Payment Method: <strong style="color: #0f172a;">${order.paymentMethod || "Cash on Delivery"}</strong> (${order.paymentStatus || "Pending"})
                  </td>
                </tr>
              </table>
            </div>

            <!-- Shipping Details Box -->
            <div style="background-color: #ffffff; border: 1px dashed #cbd5e1; padding: 14px 16px; border-radius: 8px; margin-bottom: 20px;">
              <h4 style="margin: 0 0 6px 0; font-size: 12px; color: #0f172a; text-transform: uppercase; font-weight: 800;">📦 Shipping & Delivery Address</h4>
              <p style="margin: 0; font-size: 12.5px; color: #334155; line-height: 1.5;">
                Recipient: <strong>${order.customerName || "Customer"}</strong><br/>
                Phone: <strong>${order.customerPhone || "N/A"}</strong><br/>
                Address: ${order.address || "N/A"}
              </p>
            </div>

            <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 0; text-align: center;">
              Have questions or need to modify your delivery? Reply directly to this email or call our hotline at <strong>+8801609013011</strong>.
            </p>
          </div>

          <!-- Anti-Spam Compliant Footer -->
          <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 11.5px; color: #64748b; border-top: 1px solid #e2e8f0; line-height: 1.5;">
            <strong>GlowGoodly Bangladesh</strong> • 100% Authentic Cosmetics & Skincare<br/>
            Fulfillment Center: 1162, East Monipur, Mirpur-2, Dhaka-1216<br/>
            Support: <a href="mailto:support@glowgoodly.com" style="color: #e63b7a; text-decoration: none;">support@glowgoodly.com</a> | Web: <a href="https://glowgoodly.com" style="color: #e63b7a; text-decoration: none;">glowgoodly.com</a>
          </div>
        </div>
      </body>
      </html>
    `;

    const messageId = `<order-${order.orderNumber || Date.now()}-${Date.now()}@glowgoodly.com>`;
    const targetRecipient = hasValidCustomerEmail ? customerEmail : storeSupportEmail;
    const bccList = hasValidCustomerEmail ? [storeSupportEmail] : undefined;

    const mailOptions: any = {
      from: fromAddress,
      to: targetRecipient,
      bcc: bccList,
      subject: `Order Receipt #${order.orderNumber} - GlowGoodly`,
      text: plainTextReceipt,
      html: htmlContent,
      replyTo: "support@glowgoodly.com",
      sender: senderEmail,
      messageId: messageId,
      date: new Date(),
      envelope: {
        from: senderEmail,
        to: hasValidCustomerEmail ? [customerEmail, storeSupportEmail] : [storeSupportEmail]
      },
      headers: {
        "X-Mailer": "GlowGoodly Hosting Mailer 2.0",
        "X-Priority": "3 (Normal)",
        "Importance": "Normal",
        "Auto-Submitted": "auto-generated",
        "Precedence": "bulk",
        "X-Auto-Response-Suppress": "All",
        "Feedback-ID": "order-receipt:glowgoodly:transactional",
        "List-Unsubscribe": "<mailto:support@glowgoodly.com?subject=Unsubscribe>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        "Return-Path": senderEmail
      }
    };

    console.log(`[Order Mailer] Sending receipt for #${order.orderNumber} via ${senderEmail} to ${targetRecipient}...`);
    const info = await transporter.sendMail(mailOptions);
    console.log(`[Order Mailer] Receipt successfully sent! Message ID: ${info.messageId || messageId}`);
    return info;
  } catch (err) {
    console.error(`[Order Mailer Error] Failed to send order receipt for #${order.orderNumber}:`, err);
  }
}

/**
 * 3. Send 6-Digit Email Verification OTP to Customer on Signup
 */
export async function sendVerificationOtpEmail(toEmail: string, name: string, otpCode: string) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const senderEmail = config.user || "support@glowgoodly.com";
    const fromAddress = config.fromAddress || `"GlowGoodly Official" <${senderEmail}>`;

    const plainText = `
Hello ${name || "Customer"},

Your GlowGoodly account verification code is: ${otpCode}

This code will expire in 10 minutes. Please enter this code on the verification screen to activate your account.

If you did not request this verification code, please ignore this email.

Warm regards,
GlowGoodly Team
https://glowgoodly.com
    `.trim();

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #e63b7a 0%, #be185d 100%); padding: 24px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 1px;">GLOWGOODLY</h1>
          <p style="margin-top: 6px; font-size: 14px; opacity: 0.95;">Account Security & Email Verification</p>
        </div>
        <div style="padding: 28px 24px; color: #334155;">
          <h2 style="font-size: 18px; color: #0f172a; margin-top: 0;">Hello ${name || "Valued Customer"},</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Thank you for registering at <strong>GlowGoodly</strong>. To complete your signup and verify your email address, please use the 6-digit verification code below:
          </p>
          
          <div style="text-align: center; margin: 26px 0;">
            <div style="display: inline-block; background-color: #fdf2f8; border: 2px dashed #e63b7a; border-radius: 12px; padding: 16px 36px;">
              <span style="font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #e63b7a; font-family: monospace;">${otpCode}</span>
            </div>
            <p style="margin: 8px 0 0 0; font-size: 12.5px; color: #64748b;">This code expires in <strong>10 minutes</strong>.</p>
          </div>

          <p style="font-size: 13px; color: #64748b; line-height: 1.5;">
            If you did not create an account on GlowGoodly, please ignore this email. Your email address remains secure.
          </p>
        </div>
        <div style="background-color: #f8fafc; padding: 16px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0;">
          &copy; 2026 GlowGoodly Bangladesh • 100% Authentic Cosmetics & Skincare<br/>
          Support Hotline: +8801609013011 | Email: support@glowgoodly.com
        </div>
      </div>
    `;

    console.log(`[OTP Mailer] Sending verification OTP ${otpCode} to ${toEmail}...`);
    const info = await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      subject: `🔑 ${otpCode} is your GlowGoodly verification code`,
      text: plainText,
      html: htmlContent,
      replyTo: "support@glowgoodly.com",
      headers: {
        "X-Mailer": "GlowGoodly Auth OTP Engine",
        "X-Priority": "1 (Highest)"
      }
    });

    console.log(`[OTP Mailer] Verification OTP sent successfully! Message ID: ${info.messageId}`);
    return info;
  } catch (err) {
    console.warn(`[OTP Mailer Warning] Could not send OTP email via SMTP (${err}). Using console log fallback:`);
    console.log(`====================================================`);
    console.log(`[DEV OTP FALLBACK] Verification code for ${toEmail}: ${otpCode}`);
    console.log(`====================================================`);
  }
}

/**
 * 4. Premium Foodpanda-Inspired Transactional Email System for Order Lifecycle
 */
export type TransactionalEmailType =
  | "ORDER_RECEIVED"
  | "ORDER_CONFIRMED"
  | "PAYMENT_VERIFIED"
  | "ORDER_PROCESSING"
  | "ORDER_SHIPPED"
  | "ORDER_DELIVERED"
  | "ORDER_CANCELLED"
  | "REFUND_CONFIRMED";

export async function sendTransactionalEmail(
  order: any,
  type: TransactionalEmailType,
  extraMeta?: { trackingNumber?: string; courierName?: string; refundAmount?: number; reason?: string }
) {
  try {
    const customerEmail = (order.customerEmail || "").trim();
    if (!customerEmail || !customerEmail.includes("@")) {
      return null;
    }

    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const fromAddress = config.fromAddress || `"GlowGoodly Official" <${config.user || "support@glowgoodly.com"}>`;

    const statusConfigMap: Record<TransactionalEmailType, {
      subject: string;
      title: string;
      badgeColor: string;
      badgeText: string;
      introMessage: string;
      ctaText: string;
      ctaUrl: string;
    }> = {
      ORDER_RECEIVED: {
        subject: `🛍️ Order Received #${order.orderNumber} - GlowGoodly`,
        title: "Your Order Has Been Received!",
        badgeColor: "#0284c7",
        badgeText: "ORDER RECEIVED",
        introMessage: "We have received your order and our fulfillment team is preparing it for verification and dispatch.",
        ctaText: "Track Your Order",
        ctaUrl: `https://glowgoodly.com/account/orders`
      },
      ORDER_CONFIRMED: {
        subject: `✅ Order Confirmed #${order.orderNumber} - GlowGoodly`,
        title: "Your Order is Confirmed!",
        badgeColor: "#059669",
        badgeText: "CONFIRMED",
        introMessage: "Great news! Your order has been officially confirmed and scheduled for packaging in our warehouse.",
        ctaText: "View Order Details",
        ctaUrl: `https://glowgoodly.com/account/orders`
      },
      PAYMENT_VERIFIED: {
        subject: `💳 Payment Verified #${order.orderNumber} - GlowGoodly`,
        title: "Payment Successfully Verified!",
        badgeColor: "#059669",
        badgeText: "PAYMENT VERIFIED (PAID)",
        introMessage: "We have verified your payment through official acquiring records. Thank you for your payment!",
        ctaText: "Download Receipt",
        ctaUrl: `https://glowgoodly.com/account/orders`
      },
      ORDER_PROCESSING: {
        subject: `📦 Order Processing #${order.orderNumber} - GlowGoodly`,
        title: "We Are Packaging Your Beauty Essentials",
        badgeColor: "#7c3aed",
        badgeText: "PROCESSING",
        introMessage: "Your 100% authentic cosmetic items are carefully packaged with tamper-evident protective materials.",
        ctaText: "Track Live Progress",
        ctaUrl: `https://glowgoodly.com/account/orders`
      },
      ORDER_SHIPPED: {
        subject: `🚚 Order Shipped #${order.orderNumber} - On The Way!`,
        title: "Your Package is on the Way!",
        badgeColor: "#2563eb",
        badgeText: "DISPATCHED / SHIPPED",
        introMessage: `Your order has been handed over to ${extraMeta?.courierName || "our delivery partner"}${extraMeta?.trackingNumber ? ` (Tracking: ${extraMeta.trackingNumber})` : ""}. Expect delivery within 24-48 hours.`,
        ctaText: "Track Courier Delivery",
        ctaUrl: `https://glowgoodly.com/account/orders`
      },
      ORDER_DELIVERED: {
        subject: `🎉 Order Delivered #${order.orderNumber} - GlowGoodly`,
        title: "Delivered! Enjoy Your Glow!",
        badgeColor: "#059669",
        badgeText: "DELIVERED",
        introMessage: "Your order has been marked as delivered. We hope you love your 100% authentic beauty and skincare products!",
        ctaText: "Rate Your Products",
        ctaUrl: `https://glowgoodly.com/shop`
      },
      ORDER_CANCELLED: {
        subject: `❌ Order Cancelled #${order.orderNumber} - GlowGoodly`,
        title: "Order Cancellation Notice",
        badgeColor: "#dc2626",
        badgeText: "CANCELLED",
        introMessage: `Your order #${order.orderNumber} has been cancelled${extraMeta?.reason ? `: ${extraMeta.reason}` : ". If you believe this was an error, please reach out to our team."}`,
        ctaText: "Browse Catalogs",
        ctaUrl: `https://glowgoodly.com/shop`
      },
      REFUND_CONFIRMED: {
        subject: `💸 Refund Processed #${order.orderNumber} - GlowGoodly`,
        title: "Refund Confirmation Notice",
        badgeColor: "#059669",
        badgeText: "REFUNDED",
        introMessage: `A refund of ৳${extraMeta?.refundAmount || order.total || 0} has been approved and processed back to your original payment channel.`,
        ctaText: "View Refund Status",
        ctaUrl: `https://glowgoodly.com/account/orders`
      }
    };

    const cur = statusConfigMap[type] || statusConfigMap.ORDER_RECEIVED;
    const items = order.orderItems || order.items || [];
    const itemsRows = items.map((i: any) => `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <td style="vertical-align: middle;">
                <div style="font-size: 13.5px; font-weight: 700; color: #1d1c2e;">${i.productName || i.name || "Product"}</div>
                <div style="font-size: 11.5px; color: #64748b; margin-top: 2px;">${i.variantName || i.size || "Standard"} x ${i.quantity}</div>
              </td>
              <td style="vertical-align: middle; text-align: right; font-size: 13.5px; font-weight: 800; color: #e9347b;">
                ৳${(i.price || 0) * (i.quantity || 1)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    `).join("");

    const html = `
      <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
      <html xmlns="http://www.w3.org/1999/xhtml">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
        <title>${cur.subject}</title>
      </head>
      <body style="margin: 0; padding: 0; background-color: #f2f3f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f2f3f7; padding: 30px 10px;">
          <tr>
            <td align="center">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,0.06);">
                <!-- Branded Header -->
                <tr>
                  <td style="background-color: #1d1c2e; padding: 28px 24px; text-align: center;">
                    <div style="font-size: 24px; font-weight: 900; letter-spacing: 2px; color: #ffffff;">GLOWGOODLY</div>
                    <div style="font-size: 11.5px; color: #e9347b; font-weight: 700; letter-spacing: 1px; margin-top: 4px; text-transform: uppercase;">Your Beauty, Our Passion.</div>
                  </td>
                </tr>

                <!-- Status Banner Card -->
                <tr>
                  <td style="padding: 28px 28px 16px 28px; text-align: center;">
                    <span style="display: inline-block; background-color: ${cur.badgeColor}; color: #ffffff; font-size: 11px; font-weight: 900; letter-spacing: 1px; padding: 5px 14px; border-radius: 20px; text-transform: uppercase;">
                      ${cur.badgeText}
                    </span>
                    <h1 style="margin: 16px 0 8px 0; font-size: 22px; font-weight: 900; color: #1d1c2e;">${cur.title}</h1>
                    <p style="margin: 0; font-size: 13.5px; color: #64748b; line-height: 1.5;">${cur.introMessage}</p>
                  </td>
                </tr>

                <!-- Order Meta Pill -->
                <tr>
                  <td style="padding: 0 28px 16px 28px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border-radius: 10px; border: 1px solid #e2e8f0; padding: 14px;">
                      <tr>
                        <td style="font-size: 12px; color: #64748b; font-weight: 700;">ORDER NUMBER</td>
                        <td style="font-size: 12px; color: #64748b; font-weight: 700; text-align: right;">DATE</td>
                      </tr>
                      <tr>
                        <td style="font-size: 15px; font-weight: 900; color: #e9347b; padding-top: 3px;">#${order.orderNumber}</td>
                        <td style="font-size: 13px; font-weight: 700; color: #1d1c2e; text-align: right; padding-top: 3px;">
                          ${new Date(order.createdAt || Date.now()).toLocaleDateString("en-US", { day: 'numeric', month: 'short', year: 'numeric' })}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- Items Breakdown -->
                <tr>
                  <td style="padding: 0 28px 16px 28px;">
                    <div style="font-size: 13px; font-weight: 900; color: #1d1c2e; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 10px;">Order Summary</div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${itemsRows}
                    </table>
                  </td>
                </tr>

                <!-- Pricing Total Table -->
                <tr>
                  <td style="padding: 0 28px 24px 28px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top: 1.5px solid #e2e8f0; padding-top: 12px; font-size: 13px; color: #475569;">
                      <tr>
                        <td style="padding: 4px 0;">Subtotal:</td>
                        <td style="padding: 4px 0; text-align: right; font-weight: 700;">৳${order.subTotal || 0}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0;">Delivery Fee:</td>
                        <td style="padding: 4px 0; text-align: right; font-weight: 700;">৳${order.deliveryCharge || 0}</td>
                      </tr>
                      ${(order.discount || 0) > 0 ? `
                        <tr>
                          <td style="padding: 4px 0; color: #059669;">Discount:</td>
                          <td style="padding: 4px 0; text-align: right; font-weight: 800; color: #059669;">-৳${order.discount}</td>
                        </tr>
                      ` : ""}
                      <tr>
                        <td style="padding: 10px 0 2px 0; font-size: 16px; font-weight: 900; color: #1d1c2e;">Total:</td>
                        <td style="padding: 10px 0 2px 0; text-align: right; font-size: 18px; font-weight: 900; color: #e9347b;">৳${order.total || order.totalAmount || 0}</td>
                      </tr>
                      <tr>
                        <td colspan="2" style="padding-top: 6px; font-size: 12px; color: #64748b;">
                          Payment Method: <strong>${order.paymentMethod || "Cash on Delivery"}</strong> (${order.paymentStatus || "UNPAID"})
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <!-- Delivery Address Card -->
                <tr>
                  <td style="padding: 0 28px 24px 28px;">
                    <div style="background-color: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 10px; padding: 14px 16px;">
                      <div style="font-size: 11.5px; font-weight: 900; color: #1d1c2e; text-transform: uppercase;">📦 Delivery Address</div>
                      <div style="font-size: 13px; color: #334155; margin-top: 4px; line-height: 1.4;">
                        <strong>${order.customerName || "Customer"}</strong> (${order.customerPhone || ""})<br/>
                        ${order.address || "Dhaka, Bangladesh"}
                      </div>
                    </div>
                  </td>
                </tr>

                <!-- CTA Button -->
                <tr>
                  <td style="padding: 0 28px 28px 28px; text-align: center;">
                    <a href="${cur.ctaUrl}" target="_blank" style="display: inline-block; background-color: #e9347b; color: #ffffff; font-size: 14px; font-weight: 900; text-decoration: none; padding: 13px 32px; border-radius: 8px; box-shadow: 0 4px 12px rgba(233,52,123,0.3);">
                      ${cur.ctaText} &rarr;
                    </a>
                  </td>
                </tr>

                <!-- Branded Footer -->
                <tr>
                  <td style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 11.5px; color: #64748b; line-height: 1.5;">
                    <strong>GlowGoodly Bangladesh</strong> • 100% Authentic Cosmetics & Skincare<br/>
                    Need assistance? Email: <a href="mailto:support@glowgoodly.com" style="color: #e9347b; text-decoration: none;">support@glowgoodly.com</a> | Hotline: +8801609013011<br/>
                    Website: <a href="https://glowgoodly.com" style="color: #e9347b; text-decoration: none;">glowgoodly.com</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    return await transporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: cur.subject,
      html,
      replyTo: "support@glowgoodly.com",
      headers: {
        "X-Mailer": "GlowGoodly Transactional Engine",
        "X-Priority": "1 (Highest)"
      }
    });
  } catch (err) {
    console.warn(`[Transactional Mailer Warning] Failed to send ${type} email:`, err);
    return null;
  }
}


