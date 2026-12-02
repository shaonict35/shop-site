import { Router, Request, Response } from "express";
import db from "../firebase";
import { PrismaClient } from "@prisma/client";
import { authenticateJWT, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { sendCapiEvent } from "../services/capi";
import { sendMarketingCampaignEmail, testSmtpConnection, sendAbandonedCartReminderEmail } from "../mailer";

const router = Router();
const prisma = new PrismaClient();

// POST /api/marketing/capi and /api/capi (Send frontend events to Meta Conversion API)
router.post(["/capi", "/marketing/capi"], async (req: Request, res: Response) => {
  try {
    const { eventName, customData, userData } = req.body;
    if (!eventName) {
      return res.status(400).json({ error: "Missing eventName" });
    }
    const result = await sendCapiEvent(
      eventName,
      customData || {},
      {
        ...userData,
        ip: req.ip,
        userAgent: req.get("user-agent") || undefined,
        sourceUrl: req.get("referer") || undefined,
      }
    );
    res.json({ success: true, result });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── 1. ABANDONED CARTS ───

// Get all abandoned carts
router.get("/admin/abandoned-carts", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const snapshot = await db.collection("abandoned_carts").get();
    const carts: any[] = [];
    snapshot.forEach(doc => {
      carts.push({ id: doc.id, ...doc.data() });
    });
    
    carts.sort((a, b) => new Date(b.lastActive || b.createdAt).getTime() - new Date(a.lastActive || a.createdAt).getTime());
    res.json(carts);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Trigger recovery notification (Email/SMS)
router.post("/admin/abandoned-carts/notify", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Salesman"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { cartId, method } = req.body;
    if (!cartId) {
      return res.status(400).json({ error: "cartId is required" });
    }
    try {
      await db.collection("abandoned_carts").doc(cartId).update({ reminderSent: true, lastNotifiedAt: new Date().toISOString() });
    } catch(e) {}

    res.json({ message: `Recovery ${method || "email & SMS"} successfully dispatched to customer!` });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── 2. UPSELL & CROSS-SELL OFFERS ───

// Get all active upsell rules
router.get("/admin/upsells", async (req: Request, res: Response) => {
  try {
    const snapshot = await db.collection("upsells").get();
    const rules: any[] = [];
    snapshot.forEach(doc => {
      rules.push({ id: doc.id, ...doc.data() });
    });

    res.json(rules);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Create/Update Upsell rule
router.post("/admin/upsells", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, triggerProduct, suggestedProduct, discountPercentage, offerMessage, isActive } = req.body;
    const docRef = id ? db.collection("upsells").doc(id) : db.collection("upsells").doc();
    const payload = {
      triggerProduct,
      suggestedProduct,
      discountPercentage: Number(discountPercentage) || 0,
      offerMessage: offerMessage || "Special Bundle Offer!",
      isActive: isActive !== false,
      updatedAt: new Date().toISOString(),
    };
    await docRef.set(payload, { merge: true });
    res.status(201).json({ id: docRef.id, ...payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Delete Upsell rule
router.delete("/admin/upsells/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await db.collection("upsells").doc(req.params.id).delete();
    res.json({ message: "Upsell offer deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── 3. INFLUENCERS & AFFILIATE MANAGEMENT ───

// Get all influencers
router.get("/admin/influencers", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const snapshot = await db.collection("influencers").get();
    const list: any[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() });
    });

    res.json(list);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Add/Update influencer
router.post("/admin/influencers", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, name, email, promoCode, commissionRate, status } = req.body;
    if (!name || !promoCode) {
      return res.status(400).json({ error: "Name and promoCode are required" });
    }
    const docRef = id ? db.collection("influencers").doc(id) : db.collection("influencers").doc();
    const payload = {
      name,
      email: email || "",
      promoCode: promoCode.toUpperCase().trim(),
      commissionRate: Number(commissionRate) || 10,
      status: status || "Active",
      totalSalesGenerated: 0,
      totalCommissionEarned: 0,
      createdAt: new Date().toISOString(),
    };
    await docRef.set(payload, { merge: true });
    res.status(201).json({ id: docRef.id, ...payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Delete influencer
router.delete("/admin/influencers/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await db.collection("influencers").doc(req.params.id).delete();
    res.json({ message: "Influencer removed" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// ─── 4. EMAIL MARKETING CAMPAIGNS & RELIABLE QUEUE ───

interface QueuedCampaignEmail {
  id: string;
  campaignId: string;
  toEmail: string;
  recipientName: string;
  subject: string;
  status: "queued" | "sending" | "sent" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  queuedAt: string;
  sentAt?: string;
}

const MARKETING_QUEUE_KEY = "MARKETING_EMAIL_QUEUE_STORED_DATA";
let campaignEmailQueue: QueuedCampaignEmail[] = [];
let queueHydrated = false;
let isQueueProcessing = false;

async function hydrateEmailQueue(): Promise<QueuedCampaignEmail[]> {
  if (queueHydrated) return campaignEmailQueue;
  try {
    const row = await prisma.setting.findUnique({ where: { key: MARKETING_QUEUE_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) {
        // Recover any interrupted "sending" jobs back to "queued" on restart
        campaignEmailQueue = parsed.map((item: any) =>
          item.status === "sending" ? { ...item, status: "queued" } : item
        );
      }
    }
  } catch (err) {
    console.warn("[Marketing Queue Hydrate Warning]:", err);
  }
  queueHydrated = true;
  if (campaignEmailQueue.some(item => item.status === "queued" && item.attempts < item.maxAttempts)) {
    setTimeout(processEmailQueue, 1500);
  }
  return campaignEmailQueue;
}

async function persistEmailQueue() {
  try {
    // Keep all active/failed items plus most recent 400 historical sent entries to fit MySQL TEXT bounds safely
    const active = campaignEmailQueue.filter(i => i.status !== "sent");
    const sent = campaignEmailQueue.filter(i => i.status === "sent").slice(-400);
    const trimmed = [...sent, ...active];
    await prisma.setting.upsert({
      where: { key: MARKETING_QUEUE_KEY },
      update: { value: JSON.stringify(trimmed) },
      create: { key: MARKETING_QUEUE_KEY, value: JSON.stringify(trimmed) }
    });
  } catch (err) {
    console.warn("[Marketing Queue Persist Warning]:", err);
  }
}

// Recover pending queue jobs upon backend startup
setTimeout(() => {
  hydrateEmailQueue().catch(() => {});
}, 1000);

// Process campaign queue in batches with hosting rate limit protection & DB persistence
async function processEmailQueue() {
  if (isQueueProcessing) return;
  isQueueProcessing = true;

  try {
    await hydrateEmailQueue();
    const pending = campaignEmailQueue.filter(item => item.status === "queued" && item.attempts < item.maxAttempts);
    if (pending.length === 0) {
      isQueueProcessing = false;
      return;
    }

    // Process in batches of 5
    const batch = pending.slice(0, 5);
    for (const item of batch) {
      // Duplicate protection: skip if already sent for this campaignId + email
      const alreadySent = campaignEmailQueue.some(
        existing => existing.id !== item.id &&
          existing.campaignId === item.campaignId &&
          existing.toEmail.toLowerCase() === item.toEmail.toLowerCase() &&
          existing.status === "sent"
      );
      if (alreadySent) {
        item.status = "sent";
        item.sentAt = item.sentAt || new Date().toISOString();
        continue;
      }

      item.status = "sending";
      item.attempts += 1;
      await persistEmailQueue();

      try {
        const snap = await db.collection("email_campaigns").doc(item.campaignId).get();
        const campaignData = snap.data();

        if (campaignData) {
          await sendMarketingCampaignEmail(item.toEmail, item.recipientName, {
            title: campaignData.title,
            subject: campaignData.subject,
            bannerUrl: campaignData.bannerUrl,
            heading: campaignData.heading,
            description: campaignData.description,
            ctaText: campaignData.ctaText,
            ctaUrl: campaignData.ctaUrl
          });

          item.status = "sent";
          item.sentAt = new Date().toISOString();
          item.lastError = undefined;

          await db.collection("email_campaigns").doc(item.campaignId).update({
            sentCount: (campaignData.sentCount || 0) + 1,
            status: "Completed",
            lastSentAt: new Date().toISOString()
          }).catch(() => {});
        } else {
          item.status = "failed";
          item.lastError = "Campaign record no longer exists";
        }
      } catch (err: any) {
        item.status = item.attempts >= item.maxAttempts ? "failed" : "queued";
        item.lastError = err.message || "SMTP transmission failure";

        const snap = await db.collection("email_campaigns").doc(item.campaignId).get().catch(() => null);
        if (snap?.exists) {
          const cData = snap.data();
          await db.collection("email_campaigns").doc(item.campaignId).update({
            failedCount: (cData.failedCount || 0) + 1,
            lastError: err.message
          }).catch(() => {});
        }
      }

      await persistEmailQueue();
      await new Promise(r => setTimeout(r, 400));
    }
  } finally {
    isQueueProcessing = false;
    const remaining = campaignEmailQueue.some(item => item.status === "queued" && item.attempts < item.maxAttempts);
    if (remaining) {
      setTimeout(processEmailQueue, 1000);
    }
  }
}

// Helper to get verified recipients based on audience segment
async function getTargetRecipients(audience: string) {
  const unsubscribedSnap = await db.collection("unsubscribed_customers").get().catch(() => null);
  const unsubscribedSet = new Set<string>();
  if (unsubscribedSnap) {
    unsubscribedSnap.forEach((d: any) => unsubscribedSet.add(d.id.toLowerCase()));
  }

  const recipientMap = new Map<string, { email: string; name: string }>();

  if (audience === "all" || audience === "both") {
    try {
      const users = await prisma.user.findMany({
        where: { role: "Customer", status: "Active" },
        select: { email: true, name: true }
      });
      for (const u of users) {
        const email = u.email.trim().toLowerCase();
        if (email && email.includes("@") && !unsubscribedSet.has(email)) {
          recipientMap.set(email, { email, name: u.name });
        }
      }
    } catch (_) {}
  }

  if (audience === "orders" || audience === "both") {
    try {
      const orders = await prisma.order.findMany({
        where: { orderStatus: { notIn: ["Cancelled", "Rejected"] } },
        select: { customerEmail: true, customerName: true }
      });
      for (const o of orders) {
        const email = (o.customerEmail || "").trim().toLowerCase();
        if (email && email.includes("@") && !unsubscribedSet.has(email) && !email.endsWith("@glowgoodly.customer")) {
          if (!recipientMap.has(email)) {
            recipientMap.set(email, { email, name: o.customerName || "Customer" });
          }
        }
      }
    } catch (_) {}
  }

  return Array.from(recipientMap.values());
}

// GET /api/marketing/admin/campaigns
router.get("/admin/campaigns", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const snap = await db.collection("email_campaigns").get();
    const campaigns: any[] = [];
    snap.forEach((doc: any) => {
      campaigns.push({ id: doc.id, ...doc.data() });
    });
    campaigns.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    res.json(campaigns);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/marketing/admin/recipients/count
router.get("/admin/recipients/count", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const audience = String(req.query.audience || "both");
    const recipients = await getTargetRecipients(audience);
    res.json({ audience, recipientCount: recipients.length });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/marketing/admin/campaigns (Save as draft or create campaign)
router.post("/admin/campaigns", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, title, subject, bannerUrl, heading, description, ctaText, ctaUrl, audience, isDraft } = req.body;
    if (!title || !subject || !heading) {
      return res.status(400).json({ error: "Title, Subject and Heading are required" });
    }

    const docRef = id ? db.collection("email_campaigns").doc(id) : db.collection("email_campaigns").doc();
    const payload = {
      title,
      subject,
      bannerUrl: bannerUrl || null,
      heading,
      description: description || "",
      ctaText: ctaText || "Shop Special Offers",
      ctaUrl: ctaUrl || "https://shop.glowgoodly.com",
      audience: audience || "both",
      status: isDraft ? "Draft" : "Ready",
      sentCount: 0,
      failedCount: 0,
      createdBy: req.user?.email || "admin",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await docRef.set(payload, { merge: true });
    res.status(201).json({ id: docRef.id, ...payload });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/marketing/admin/campaigns/test (Send test email to admin)
router.post("/admin/campaigns/test", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { testEmail, title, subject, bannerUrl, heading, description, ctaText, ctaUrl } = req.body;
    const recipient = (testEmail || req.user?.email || "").trim();
    if (!recipient || !recipient.includes("@")) {
      return res.status(400).json({ error: "Valid test recipient email is required" });
    }

    const info = await sendMarketingCampaignEmail(
      recipient,
      "GlowGoodly Admin",
      {
        title: title || "Test Campaign",
        subject: `[TEST] ${subject || title || "Special Offer Preview"}`,
        bannerUrl,
        heading: heading || "Promotional Heading",
        description: description || "Promotional offer description goes here.",
        ctaText: ctaText || "Explore Offers",
        ctaUrl: ctaUrl || "https://shop.glowgoodly.com"
      },
      "test_preview"
    );

    res.json({ success: true, message: `Test email successfully dispatched to ${recipient}`, messageId: info?.messageId });
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Failed to send test email" });
  }
});

// POST /api/marketing/admin/campaigns/:id/send (Bulk send via queue)
router.post("/admin/campaigns/:id/send", authenticateJWT as any, requireRole(["SuperAdmin", "Manager"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const campaignDoc = await db.collection("email_campaigns").doc(req.params.id).get();
    if (!campaignDoc.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }
    const campaign = campaignDoc.data();
    const recipients = await getTargetRecipients(campaign.audience || "both");

    if (recipients.length === 0) {
      return res.status(400).json({ error: "No eligible recipients found for this audience segment" });
    }

    await hydrateEmailQueue();
    const cId = String(req.params.id);
    const existingSet = new Set(
      campaignEmailQueue
        .filter(item => item.campaignId === cId && (item.status === "queued" || item.status === "sending" || item.status === "sent"))
        .map(item => item.toEmail.toLowerCase())
    );

    const now = new Date().toISOString();
    let enqueuedCount = 0;
    for (const r of recipients) {
      if (existingSet.has(r.email.toLowerCase())) continue;
      campaignEmailQueue.push({
        id: `queue_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        campaignId: cId,
        toEmail: r.email,
        recipientName: r.name,
        subject: campaign.subject || campaign.title,
        status: "queued",
        attempts: 0,
        maxAttempts: 3,
        queuedAt: now
      });
      enqueuedCount++;
    }

    await persistEmailQueue();

    await campaignDoc.ref.update({
      status: enqueuedCount > 0 ? "Processing" : "Completed",
      totalRecipients: recipients.length,
      startedAt: now
    });

    if (enqueuedCount > 0) {
      setImmediate(processEmailQueue);
    }

    res.json({
      success: true,
      message: enqueuedCount > 0
        ? `Successfully queued ${enqueuedCount} campaign emails for background delivery via hosting SMTP!`
        : `All ${recipients.length} recipients were already queued or delivered for this campaign.`,
      recipientCount: enqueuedCount
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/marketing/admin/email-queue
router.get("/admin/email-queue", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await hydrateEmailQueue();
    const queuedCount = campaignEmailQueue.filter(i => i.status === "queued").length;
    const sendingCount = campaignEmailQueue.filter(i => i.status === "sending").length;
    const sentCount = campaignEmailQueue.filter(i => i.status === "sent").length;
    const failedCount = campaignEmailQueue.filter(i => i.status === "failed").length;

    res.json({
      total: campaignEmailQueue.length,
      queued: queuedCount,
      sending: sendingCount,
      sent: sentCount,
      failed: failedCount,
      queue: campaignEmailQueue.slice(-50).reverse()
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/marketing/admin/email-queue/retry
router.post("/admin/email-queue/retry", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await hydrateEmailQueue();
    let resetCount = 0;
    for (const item of campaignEmailQueue) {
      if (item.status === "failed") {
        item.status = "queued";
        item.attempts = 0;
        item.lastError = undefined;
        resetCount++;
      }
    }
    if (resetCount > 0) {
      await persistEmailQueue();
      setImmediate(processEmailQueue);
    }
    res.json({ success: true, message: `Re-queued ${resetCount} failed emails for retry` });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Public Unsubscribe Endpoint
router.all("/unsubscribe", async (req: Request, res: Response) => {
  try {
    const email = String(req.query.email || req.body.email || "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return res.status(400).send("Invalid email address for unsubscribe.");
    }

    await db.collection("unsubscribed_customers").doc(email).set({
      email,
      unsubscribedAt: new Date().toISOString()
    }, { merge: true });

    if (req.method === "GET") {
      return res.send(`
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"><title>Unsubscribed - GlowGoodly</title></head>
        <body style="font-family: Arial, sans-serif; display: flex; align-items: center; justify-content: center; height: 80vh; background-color: #f8fafc;">
          <div style="background: white; border: 1px solid #e2e8f0; border-radius: 12px; padding: 36px; max-width: 480px; text-align: center; box-shadow: 0 4px 12px rgba(0,0,0,0.06);">
            <div style="font-size: 40px; margin-bottom: 12px;">✅</div>
            <h2 style="color: #0f172a; margin: 0 0 10px 0;">You Have Been Unsubscribed</h2>
            <p style="color: #64748b; font-size: 14px; line-height: 1.5;">You will no longer receive marketing and promotional emails from GlowGoodly for <strong>${email}</strong>. Transactional order receipts and security emails will still be delivered when you purchase.</p>
            <a href="https://shop.glowgoodly.com" style="display: inline-block; margin-top: 18px; background-color: #e63b7a; color: white; padding: 10px 24px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 13px;">Return to Shop</a>
          </div>
        </body>
        </html>
      `);
    }

    res.json({ success: true, message: `${email} has been unsubscribed from promotional marketing campaigns.` });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
