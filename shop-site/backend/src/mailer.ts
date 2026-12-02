import nodemailer from "nodemailer";
import fs from "fs";
import path from "path";
import db from "./firebase";

const extractSenderEmail = (fromAddress?: string, fallbackUser?: string) => {
  const match = (fromAddress || "").match(/<([^>]+)>/);
  return (match?.[1] || fallbackUser || "support@glowgoodly.com").trim();
};

const buildMessageId = (prefix: string, senderEmail: string) => {
  const domain = (senderEmail.split("@")[1] || "glowgoodly.com").trim();
  const nonce = Math.random().toString(36).slice(2, 8);
  return `<${prefix}-${Date.now()}-${nonce}@${domain}>`;
};

const wrapHtmlDocument = (title: string, innerHtml: string) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  ${innerHtml}
</body>
</html>`;

const htmlToPlainText = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|h4|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&copy;/gi, "(c)")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

const sanitizeSubject = (subject: string) =>
  subject.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/!{2,}/g, "!").trim();

// Helper to get active SMTP configuration (checks database settings first, then falls back to process.env)
export const getActiveSmtpConfig = async () => {
  let host = process.env.SMTP_HOST || "mail.glowgoodly.com";
  let port = parseInt(process.env.SMTP_PORT || "465", 10);
  let user = process.env.SMTP_USER || "support@glowgoodly.com";
  let pass = process.env.SMTP_PASS || "";
  let fromAddress = process.env.SMTP_FROM_EMAIL || process.env.MAIL_FROM || `"GlowGoodly Official" <${user}>`;

  try {
    if (db) {
      const snap = await db.collection("settings").get();
      snap.forEach((doc: any) => {
        const data = doc.data();
        if (data?.key === "SMTP_HOST" && data.value) host = data.value.trim();
        if (data?.key === "SMTP_PORT" && data.value) port = parseInt(data.value.trim(), 10) || 465;
        if (data?.key === "SMTP_USER" && data.value) user = data.value.trim();
        if (data?.key === "SMTP_PASS" && data.value) pass = data.value.trim();
        if ((data?.key === "SMTP_FROM_EMAIL" || data?.key === "MAIL_FROM") && data.value) fromAddress = data.value.trim();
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
  const senderEmail = extractSenderEmail(active.fromAddress, active.user);
  const from = active.fromAddress || `"GlowGoodly Support" <${senderEmail}>`;
  const testHtml = wrapHtmlDocument("GlowGoodly SMTP Verification", `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #059669, #10b981); padding: 24px; text-align: center; color: #ffffff;">
          <h2 style="margin: 0; font-size: 22px;">GlowGoodly SMTP Connection Verified</h2>
          <p style="margin: 6px 0 0 0; font-size: 14px; opacity: 0.95;">Your store email gateway is configured cleanly.</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6;">
          <p>Hello Admin,</p>
          <p>This message confirms that your hosting SMTP configuration is linked and operational.</p>
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 14px; border-radius: 8px; font-size: 13px;">
            <p style="margin: 4px 0;"><strong>SMTP Host:</strong> ${active.host}</p>
            <p style="margin: 4px 0;"><strong>SMTP Port:</strong> ${active.port} (${active.port === 465 ? "SSL" : "TLS"})</p>
            <p style="margin: 4px 0;"><strong>Sender Mailbox:</strong> ${senderEmail}</p>
            <p style="margin: 4px 0;"><strong>Verified At:</strong> ${new Date().toISOString()}</p>
          </div>
          <p style="margin-top: 16px; font-size: 13px; color: #059669; font-weight: bold;">
            Customer receipts and account emails will now send from this authenticated mailbox.
          </p>
        </div>
      </div>
    `);
  const info = await transporter.sendMail({
    from,
    to: testRecipient,
    replyTo: senderEmail,
    messageId: buildMessageId("smtp-test", senderEmail),
    envelope: { from: senderEmail, to: [testRecipient] },
    subject: "GlowGoodly Hosting SMTP Connection Verified",
    text: htmlToPlainText(testHtml),
    html: testHtml,
  });

  return info;
}

/**
 * 1. Send Login Credentials or Activation Link to Newly Created Staff/Admin
 */
export async function sendWelcomeUserEmail(toEmail: string, name: string, tempPass: string, role: string) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const senderEmail = extractSenderEmail(config.fromAddress, config.user);
    const fromAddress = config.fromAddress || `"GlowGoodly Support" <${senderEmail}>`;

    const htmlContent = wrapHtmlDocument("Your GlowGoodly Account Access", `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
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
            <a href="https://shop.glowgoodly.com/valobasa" style="background-color: #e63b7a; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">Login to Admin Panel</a>
          </div>
        </div>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; font-size: 12px; color: #64748b;">
          &copy; 2026 GlowGoodly Bangladesh. All rights reserved. | Contact: ${senderEmail}
        </div>
      </div>
    `);

    await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      replyTo: senderEmail,
      messageId: buildMessageId("staff-welcome", senderEmail),
      envelope: { from: senderEmail, to: [toEmail] },
      subject: "Your GlowGoodly Staff Portal Access",
      text: htmlToPlainText(htmlContent),
      html: htmlContent,
    });

    console.log(`Welcome email successfully sent to ${toEmail}`);
  } catch (err) {
    console.error("Failed to send welcome user email:", err);
  }
}

/**
 * 1.1 Send Secure Account Activation & Password Setup Email to New Staff (No Plain-Text Password)
 */
export async function sendAdminInviteActivationEmail(toEmail: string, name: string, role: string, activationToken: string) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const senderEmail = extractSenderEmail(config.fromAddress, config.user);
    const fromAddress = config.fromAddress || `"GlowGoodly Official" <${senderEmail}>`;
    const activationUrl = `https://shop.glowgoodly.com/valobasa?action=activate&token=${activationToken}`;

    const htmlContent = wrapHtmlDocument("Activate Your GlowGoodly Staff Account", `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #7c3aed, #9333ea); padding: 26px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 22px; font-weight: 800;">GlowGoodly Staff Invitation</h1>
          <p style="margin-top: 6px; font-size: 13.5px; opacity: 0.95;">Welcome to the GlowGoodly Administration Team</p>
        </div>
        <div style="padding: 26px; color: #334155;">
          <h2 style="font-size: 17px; color: #0f172a; margin-top: 0;">Hello ${name},</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            An administrator has created an account for you on <strong>GlowGoodly</strong> with the role of <strong>${role}</strong>.
          </p>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; padding: 14px 18px; border-radius: 8px; margin: 18px 0; font-size: 13px;">
            <p style="margin: 4px 0;"><strong>Assigned Email:</strong> ${toEmail}</p>
            <p style="margin: 4px 0;"><strong>Assigned Role:</strong> ${role}</p>
            <p style="margin: 4px 0; color: #64748b;">For your security, passwords are never sent via email.</p>
          </div>
          <p style="font-size: 13.5px; line-height: 1.6; color: #475569;">
            Please click the button below to activate your account and securely set your own password. This link is single-use and will expire in <strong>24 hours</strong>:
          </p>
          <div style="text-align: center; margin: 26px 0;">
            <a href="${activationUrl}" style="background-color: #7c3aed; color: #ffffff; padding: 13px 28px; text-decoration: none; border-radius: 8px; font-weight: 800; font-size: 13.5px; display: inline-block;">
              Activate Account & Set Password
            </a>
          </div>
          <p style="font-size: 12px; color: #64748b;">
            Admin Panel Login URL: <a href="https://shop.glowgoodly.com/valobasa" style="color: #7c3aed;">https://shop.glowgoodly.com/valobasa</a>
          </p>
        </div>
        <div style="background-color: #f1f5f9; padding: 14px; text-align: center; font-size: 11.5px; color: #64748b;">
          &copy; 2026 GlowGoodly Bangladesh • Security Administration
        </div>
      </div>
    `);

    return await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      replyTo: senderEmail,
      messageId: buildMessageId("staff-invite", senderEmail),
      envelope: { from: senderEmail, to: [toEmail] },
      subject: "Activate Your GlowGoodly Staff Account",
      text: htmlToPlainText(htmlContent),
      html: htmlContent,
    });
  } catch (err) {
    console.error("Failed to send staff activation email:", err);
  }
}

/**
 * 1.2 Send Customer Signup Welcome Email
 */
export async function sendCustomerSignupWelcomeEmail(toEmail: string, name: string) {
  try {
    const config = await getActiveSmtpConfig();
    const transporter = getTransporter(config);
    const senderEmail = extractSenderEmail(config.fromAddress, config.user);
    const fromAddress = config.fromAddress || `"GlowGoodly" <${senderEmail}>`;
    const loginUrl = `https://shop.glowgoodly.com/login`;

    const htmlContent = wrapHtmlDocument("Welcome to GlowGoodly", `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #e63b7a 0%, #be185d 100%); padding: 28px 24px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: 1px;">GLOWGOODLY</h1>
          <p style="margin: 6px 0 0 0; font-size: 14px; font-weight: 600; opacity: 0.95;">Authentic Cosmetics & Skincare</p>
        </div>
        <div style="padding: 28px 24px; color: #334155;">
          <h2 style="font-size: 18px; color: #0f172a; margin-top: 0;">Welcome, ${name || "Valued Customer"}</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Thank you for registering at GlowGoodly Bangladesh. Your account has been created with <strong>${toEmail}</strong>.
          </p>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            You can now browse genuine cosmetics, track your orders in real time, and manage delivery preferences in your account dashboard.
          </p>
          <div style="text-align: center; margin: 26px 0;">
            <a href="${loginUrl}" style="background-color: #e63b7a; color: #ffffff; padding: 13px 32px; text-decoration: none; border-radius: 8px; font-weight: 900; font-size: 13.5px; display: inline-block; text-transform: uppercase;">
              LOG IN & START SHOPPING
            </a>
          </div>
          <p style="font-size: 12.5px; color: #64748b; line-height: 1.5; text-align: center;">
            Need beauty advice or help with an order? Reach our team anytime at <a href="mailto:${senderEmail}" style="color: #e63b7a; text-decoration: none;">${senderEmail}</a> or WhatsApp <strong>+8801609013011</strong>.
          </p>
        </div>
        <div style="background-color: #f8fafc; padding: 16px; text-align: center; font-size: 11.5px; color: #64748b; border-top: 1px solid #e2e8f0;">
          &copy; 2026 GlowGoodly Bangladesh • 1162 East Monipur, Mirpur-2, Dhaka-1216
        </div>
      </div>
    `);

    return await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      replyTo: senderEmail,
      messageId: buildMessageId("welcome", senderEmail),
      envelope: { from: senderEmail, to: [toEmail] },
      subject: "Welcome to GlowGoodly - Your Account Is Ready",
      text: htmlToPlainText(htmlContent),
      html: htmlContent,
    });
  } catch (err) {
    console.error("Failed to send customer signup welcome email:", err);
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

            ${(order.paymentMethod || "").toLowerCase().includes("qr") || (order.paymentMethod || "").toLowerCase().includes("bangla") ? `
              <!-- Bangla QR Payment Box with Verified Standee -->
              <div style="background-color: #fdf2f8; border: 1.5px solid #fbcfe8; border-radius: 10px; padding: 18px; margin-bottom: 22px; text-align: center;">
                <h4 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 900; color: #be185d; text-transform: uppercase;">
                  Scan to Pay via bKash / Bangla QR
                </h4>
                <p style="margin: 0 0 12px 0; font-size: 12.5px; color: #475569;">
                  Total Amount: <strong style="color: #e63b7a;">৳${order.total || order.totalAmount || 0}</strong> • Merchant Number: <strong>01609013011</strong>
                </p>
                <div style="display: inline-block; padding: 8px; background: #ffffff; border-radius: 8px; box-shadow: 0 4px 10px rgba(0,0,0,0.08);">
                  <img src="cid:bangla-qr-merchant" alt="Official bKash Bangla QR Standee 01609013011" style="width: 200px; max-width: 100%; height: auto; display: block;" />
                </div>
                <div style="margin-top: 12px; font-size: 11.5px; color: #64748b; text-align: left; background: #ffffff; padding: 10px 14px; border-radius: 6px;">
                  1. Open your <strong>bKash</strong>, <strong>Nagad</strong>, or Bank App.<br/>
                  2. Tap <strong>QR Scan</strong> and scan the code above.<br/>
                  3. Enter <strong>৳${order.total || order.totalAmount || 0}</strong> and complete payment to <strong>01609013011</strong>.
                </div>
              </div>
            ` : ""}

            <!-- Prominent View Your Order Action Button -->
            <div style="text-align: center; margin: 26px 0 20px 0;">
              <a href="https://shop.glowgoodly.com/thank-you?orderNumber=${encodeURIComponent(order.orderNumber)}&total=${encodeURIComponent(order.total || order.totalAmount || 0)}&paymentMethod=${encodeURIComponent(order.paymentMethod || 'cod')}" style="background-color: #f02c69; color: #ffffff; padding: 13px 34px; border-radius: 8px; font-weight: 900; font-size: 13.5px; text-decoration: none; display: inline-block; letter-spacing: 0.5px; text-transform: uppercase; box-shadow: 0 4px 12px rgba(240,44,105,0.25);">
                VIEW YOUR ORDER
              </a>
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

    const attachments: any[] = [];
    const isBanglaQr = (order.paymentMethod || "").toLowerCase().includes("qr") || (order.paymentMethod || "").toLowerCase().includes("bangla");
    if (isBanglaQr) {
      const qrCandidates = [
        path.join(__dirname, "../assets/bangla-qr-merchant.png"),
        path.join(process.cwd(), "assets/bangla-qr-merchant.png"),
        path.join(process.cwd(), "shop-site/backend/assets/bangla-qr-merchant.png"),
        path.join(process.cwd(), "../frontend/public/images/payments/bangla-qr-merchant.png"),
        path.join(process.cwd(), "shop-site/frontend/public/images/payments/bangla-qr-merchant.png")
      ];
      for (const p of qrCandidates) {
        if (fs.existsSync(p)) {
          attachments.push({
            filename: "bangla-qr-merchant.png",
            path: p,
            cid: "bangla-qr-merchant"
          });
          break;
        }
      }
    }

    const mailOptions: any = {
      from: fromAddress,
      to: targetRecipient,
      bcc: bccList,
      subject: `Order Receipt #${order.orderNumber} - GlowGoodly`,
      text: plainTextReceipt,
      html: htmlContent,
      replyTo: senderEmail,
      sender: senderEmail,
      messageId: messageId,
      attachments: attachments.length > 0 ? attachments : undefined,
      date: new Date(),
      envelope: {
        from: senderEmail,
        to: hasValidCustomerEmail ? [customerEmail, storeSupportEmail] : [storeSupportEmail]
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

    const htmlContent = wrapHtmlDocument(`GlowGoodly Verification Code: ${otpCode}`, `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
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
          Support Hotline: +8801609013011 | Email: ${senderEmail}
        </div>
      </div>
    `);

    console.log(`[OTP Mailer] Sending verification OTP to ${toEmail}...`);
    const info = await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      subject: `GlowGoodly Verification Code: ${otpCode}`,
      text: plainText,
      html: htmlContent,
      replyTo: senderEmail,
      messageId: buildMessageId("otp", senderEmail),
      envelope: { from: senderEmail, to: [toEmail] },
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
 * 4. Send Promotional Marketing Campaign Email (Foodpanda-style clean responsive template)
 */
export async function sendMarketingCampaignEmail(
  toEmail: string,
  recipientName: string,
  campaign: {
    title: string;
    subject: string;
    bannerUrl?: string;
    heading: string;
    description: string;
    ctaText?: string;
    ctaUrl?: string;
  },
  unsubscribeToken?: string
) {
  const config = await getActiveSmtpConfig();
  const transporter = getTransporter(config);
  const senderEmail = extractSenderEmail(config.fromAddress, config.user);
  const fromAddress = config.fromAddress || `"GlowGoodly Official" <${senderEmail}>`;
  const ctaUrl = campaign.ctaUrl || "https://shop.glowgoodly.com";
  const ctaText = campaign.ctaText || "SHOP SPECIAL OFFERS";
  const unsubscribeUrl = `https://shop.glowgoodly.com/unsubscribe?email=${encodeURIComponent(toEmail)}&token=${unsubscribeToken || "direct"}`;
  const cleanSubject = sanitizeSubject(campaign.subject || campaign.title || "GlowGoodly Update");
  const plainTextCampaign = `${campaign.heading}\n\n${campaign.description}\n\n${ctaText}: ${ctaUrl}\n\nGlowGoodly Bangladesh • 1162 East Monipur, Mirpur-2, Dhaka-1216\nUnsubscribe: ${unsubscribeUrl}`;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${campaign.subject || campaign.title}</title>
    </head>
    <body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
      <div style="max-width: 600px; margin: 20px auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
        <!-- Top Brand Header -->
        <div style="background: linear-gradient(135deg, #e63b7a 0%, #be185d 100%); padding: 22px 20px; text-align: center; color: #ffffff;">
          <h1 style="margin: 0; font-size: 24px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase;">GLOWGOODLY</h1>
          <p style="margin: 4px 0 0 0; font-size: 13px; font-weight: 600; opacity: 0.92;">100% Authentic Luxury & Daily Beauty</p>
        </div>

        <!-- Hero Promotional Banner -->
        ${campaign.bannerUrl ? `
          <div style="width: 100%; text-align: center; background-color: #f1f5f9;">
            <img src="${campaign.bannerUrl}" alt="${campaign.heading}" style="width: 100%; max-height: 280px; object-fit: cover; display: block;" />
          </div>
        ` : ""}

        <!-- Campaign Content -->
        <div style="padding: 28px 24px; color: #334155; text-align: center;">
          <h2 style="font-size: 22px; font-weight: 900; color: #0f172a; margin: 0 0 12px 0; line-height: 1.3;">
            ${campaign.heading}
          </h2>
          <p style="font-size: 14.5px; line-height: 1.6; color: #475569; margin: 0 0 24px 0; text-align: left;">
            ${campaign.description}
          </p>

          <!-- Call to Action Button -->
          <div style="margin: 28px 0;">
            <a href="${ctaUrl}" style="background-color: #f02c69; color: #ffffff; padding: 14px 34px; text-decoration: none; border-radius: 8px; font-weight: 900; font-size: 14px; display: inline-block; letter-spacing: 0.5px; text-transform: uppercase; box-shadow: 0 4px 14px rgba(240,44,105,0.3);">
              ${ctaText}
            </a>
          </div>
        </div>

        <!-- Unsubscribe & Compliance Footer -->
        <div style="background-color: #f8fafc; padding: 20px 24px; text-align: center; font-size: 11.5px; color: #64748b; border-top: 1px solid #e2e8f0; line-height: 1.6;">
          You are receiving this special offer because you registered on GlowGoodly Bangladesh.<br/>
          Fulfillment Center: 1162, East Monipur, Mirpur-2, Dhaka-1216 | Support: support@glowgoodly.com<br/>
          <div style="margin-top: 10px;">
            <a href="${unsubscribeUrl}" style="color: #94a3b8; text-decoration: underline;">Unsubscribe from promotional emails</a>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  return await transporter.sendMail({
    from: fromAddress,
    to: toEmail,
    replyTo: senderEmail,
    messageId: buildMessageId("campaign", senderEmail),
    envelope: { from: senderEmail, to: [toEmail] },
    subject: cleanSubject,
    text: plainTextCampaign,
    html: htmlContent,
    headers: {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
    }
  });
}

/**
 * 5. Send Abandoned Cart Email Reminder
 */
export async function sendAbandonedCartReminderEmail(
  toEmail: string,
  customerName: string,
  items: any[],
  cartTotal: number
) {
  const config = await getActiveSmtpConfig();
  const transporter = getTransporter(config);
  const senderEmail = extractSenderEmail(config.fromAddress, config.user);
  const fromAddress = config.fromAddress || `"GlowGoodly" <${senderEmail}>`;
  const cartUrl = "https://shop.glowgoodly.com/cart";
  const unsubscribeUrl = `https://shop.glowgoodly.com/unsubscribe?email=${encodeURIComponent(toEmail)}`;

  const itemsHtml = (items || []).map((it: any) => `
    <div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 13.5px;">
      <div><strong>${it.name || it.productName || "Product"}</strong> x ${it.quantity || 1}</div>
      <div style="font-weight: 700; color: #e63b7a;">৳${it.price || 0}</div>
    </div>
  `).join("");

  const htmlContent = wrapHtmlDocument("Complete Your GlowGoodly Order", `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 20px auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
      <div style="background: linear-gradient(135deg, #e63b7a 0%, #be185d 100%); padding: 24px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 24px; font-weight: 900; letter-spacing: 1px;">GLOWGOODLY</h1>
        <p style="margin: 4px 0 0 0; font-size: 13.5px; opacity: 0.95;">Your shopping bag items are saved</p>
      </div>
      <div style="padding: 26px 24px; color: #334155;">
        <h2 style="font-size: 18px; color: #0f172a; margin-top: 0;">Hello ${customerName || "Valued Customer"},</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #475569;">
          You left the following items in your GlowGoodly shopping bag:
        </p>
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 18px; margin: 18px 0;">
          ${itemsHtml}
          <div style="display: flex; justify-content: space-between; padding-top: 10px; font-size: 15px; font-weight: 900; color: #0f172a;">
            <div>Total:</div>
            <div style="color: #e63b7a;">৳${cartTotal}</div>
          </div>
        </div>
        <div style="text-align: center; margin: 26px 0;">
          <a href="${cartUrl}" style="background-color: #f02c69; color: #ffffff; padding: 13px 34px; text-decoration: none; border-radius: 8px; font-weight: 900; font-size: 13.5px; display: inline-block; letter-spacing: 0.5px; text-transform: uppercase;">
            VIEW SHOPPING BAG
          </a>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 14px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0;">
        GlowGoodly Bangladesh · 1162 East Monipur, Mirpur-2, Dhaka-1216<br/>
        <a href="${unsubscribeUrl}" style="color: #64748b; text-decoration: underline;">Unsubscribe from reminder emails</a>
      </div>
    </div>
  `);

  return await transporter.sendMail({
    from: fromAddress,
    to: toEmail,
    replyTo: senderEmail,
    messageId: buildMessageId("cart-reminder", senderEmail),
    envelope: { from: senderEmail, to: [toEmail] },
    subject: "Items saved in your GlowGoodly shopping bag",
    text: htmlToPlainText(htmlContent) + `\n\nView bag: ${cartUrl}\nUnsubscribe: ${unsubscribeUrl}`,
    html: htmlContent,
    headers: {
      "List-Unsubscribe": `<${unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
    }
  });
}

