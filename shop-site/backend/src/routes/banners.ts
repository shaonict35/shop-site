import { emitStorefrontUpdate } from "../utils/socketSync";

import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import prisma from "../prisma";
import db, { invalidatePrismaCache } from "../firebase";
import { authenticateJWT, requireRole, AuthenticatedRequest } from "../middleware/auth";
import { deleteUploadedFile } from "../utils/file-cleanup";
import { uploadBannerImage } from "../config/multer";

const router = Router();

const uploadBannersDir = path.join(process.cwd(), "uploads", "banners");
try {
  if (!fs.existsSync(uploadBannersDir)) {
    fs.mkdirSync(uploadBannersDir, { recursive: true });
  }
} catch (e) {
  console.warn("Could not create uploads/banners folder:", e);
}

function saveBase64ToFile(base64Data?: string | null, prefix = "banner"): string {
  if (!base64Data || typeof base64Data !== "string") return "";
  const clean = base64Data.trim();
  if (!clean.startsWith("data:")) return clean;
  try {
    const matches = clean.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) return clean;
    const mime = matches[1].toLowerCase();
    const buffer = Buffer.from(matches[2], "base64");
    let ext = ".jpg";
    if (mime.includes("png")) ext = ".png";
    else if (mime.includes("webp")) ext = ".webp";
    else if (mime.includes("gif")) ext = ".gif";

    const filename = `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 6)}${ext}`;
    const filePath = path.join(uploadBannersDir, filename);
    fs.writeFileSync(filePath, buffer);
    return `/uploads/banners/${filename}`;
  } catch (err) {
    console.error("Failed saving base64 to file:", err);
    return clean;
  }
}

function notifyRealtimeSync(req: Request, type: string, extra?: any) {
  try {
    emitStorefrontUpdate(req, type || "banners", extra);
    const io = (req.app as any)?.get("io");
    if (io) {
      io.emit("banners:updated", { type, timestamp: Date.now(), ...extra });
      io.emit("content_updated", { type, timestamp: Date.now(), ...extra });
      io.emit("data_sync", { type, timestamp: Date.now(), ...extra });
    }
  } catch (e) {}
}

const INITIAL_PROMO_BANNERS = [
  {
    id: "homepage-wide-banner",
    title: "Homepage Wide Banner - Beauty Must Haves",
    page: "Homepage Wide Banner",
    imageUrl: "/banners/lux-royale-promo.jpg",
    mobileImageUrl: "/banners/lux-royale-promo.jpg",
    tabletImageUrl: "/banners/lux-royale-promo.jpg",
    linkUrl: "/shop",
    isActive: true,
    sortOrder: 1,
    bgColor: "#1a1a2e"
  },
  {
    id: "promo-banner-lux",
    title: "Promotional Banner (Lux Royale Campaign)",
    page: "Promo Banner",
    imageUrl: "/banners/lux-royale-promo.jpg",
    mobileImageUrl: "/banners/lux-royale-promo.jpg",
    tabletImageUrl: "/banners/lux-royale-promo.jpg",
    linkUrl: "/shop",
    isActive: true,
    sortOrder: 2,
    bgColor: "#1a1a2e"
  },
  {
    id: "deal-card-1",
    title: "Deal Card 1 - Ombre 30% Off",
    page: "Deal Card 1",
    imageUrl: "/images/deals/deal-1.png",
    mobileImageUrl: "/images/deals/deal-1.png",
    tabletImageUrl: "/images/deals/deal-1.png",
    linkUrl: "/shop?deal=ombre",
    isActive: true,
    sortOrder: 3,
    bgColor: "#1a1a2e"
  },
  {
    id: "deal-card-2",
    title: "Deal Card 2 - Serum Flat 25% Off",
    page: "Deal Card 2",
    imageUrl: "/images/deals/deal-2.png",
    mobileImageUrl: "/images/deals/deal-2.png",
    tabletImageUrl: "/images/deals/deal-2.png",
    linkUrl: "/shop?deal=serum",
    isActive: true,
    sortOrder: 4,
    bgColor: "#1a1a2e"
  },
  {
    id: "deal-card-3",
    title: "Deal Card 3 - Lipstick Buy 1 Get 1",
    page: "Deal Card 3",
    imageUrl: "/images/deals/deal-3.png",
    mobileImageUrl: "/images/deals/deal-3.png",
    tabletImageUrl: "/images/deals/deal-3.png",
    linkUrl: "/shop?deal=lipstick",
    isActive: true,
    sortOrder: 5,
    bgColor: "#1a1a2e"
  },
  {
    id: "deal-card-4",
    title: "Deal Card 4 - Sunscreen Special",
    page: "Deal Card 4",
    imageUrl: "/images/deals/deal-4.png",
    mobileImageUrl: "/images/deals/deal-4.png",
    tabletImageUrl: "/images/deals/deal-4.png",
    linkUrl: "/shop?deal=sunscreen",
    isActive: true,
    sortOrder: 6,
    bgColor: "#1a1a2e"
  },
  {
    id: "brand-offer-1",
    title: "Brand Offer 1 - The Ordinary",
    page: "Brand Offer 1",
    imageUrl: "/images/brands/brand-1.png",
    mobileImageUrl: "/images/brands/brand-1.png",
    tabletImageUrl: "/images/brands/brand-1.png",
    linkUrl: "/shop?brand=the-ordinary",
    isActive: true,
    sortOrder: 7,
    bgColor: "#1a1a2e"
  },
  {
    id: "brand-offer-2",
    title: "Brand Offer 2 - Cerave",
    page: "Brand Offer 2",
    imageUrl: "/images/brands/brand-2.png",
    mobileImageUrl: "/images/brands/brand-2.png",
    tabletImageUrl: "/images/brands/brand-2.png",
    linkUrl: "/shop?brand=cerave",
    isActive: true,
    sortOrder: 8,
    bgColor: "#1a1a2e"
  },
  {
    id: "brand-offer-3",
    title: "Brand Offer 3 - Cosrx",
    page: "Brand Offer 3",
    imageUrl: "/images/brands/brand-3.png",
    mobileImageUrl: "/images/brands/brand-3.png",
    tabletImageUrl: "/images/brands/brand-3.png",
    linkUrl: "/shop?brand=cosrx",
    isActive: true,
    sortOrder: 9,
    bgColor: "#1a1a2e"
  },
  {
    id: "brand-offer-4",
    title: "Brand Offer 4 - Cetaphil",
    page: "Brand Offer 4",
    imageUrl: "/images/brands/brand-4.png",
    mobileImageUrl: "/images/brands/brand-4.png",
    tabletImageUrl: "/images/brands/brand-4.png",
    linkUrl: "/shop?brand=cetaphil",
    isActive: true,
    sortOrder: 10,
    bgColor: "#1a1a2e"
  },
  {
    id: "lto-banner-1",
    title: "Limited Offer 1 - Korean Glass Skin Routine",
    page: "Limited Offer 1",
    imageUrl: "/images/deals/deal-1.png",
    mobileImageUrl: "/images/deals/deal-1.png",
    tabletImageUrl: "/images/deals/deal-1.png",
    linkUrl: "/shop?deal=korean-glass-skin",
    isActive: true,
    sortOrder: 11,
    bgColor: "#1a1a2e"
  },
  {
    id: "lto-banner-2",
    title: "Limited Offer 2 - Acne Defense Regimen",
    page: "Limited Offer 2",
    imageUrl: "/images/deals/deal-2.png",
    mobileImageUrl: "/images/deals/deal-2.png",
    tabletImageUrl: "/images/deals/deal-2.png",
    linkUrl: "/shop?deal=acne-defense",
    isActive: true,
    sortOrder: 12,
    bgColor: "#1a1a2e"
  },
  {
    id: "lto-banner-3",
    title: "Limited Offer 3 - Hair Revival Trio",
    page: "Limited Offer 3",
    imageUrl: "/images/deals/deal-3.png",
    mobileImageUrl: "/images/deals/deal-3.png",
    tabletImageUrl: "/images/deals/deal-3.png",
    linkUrl: "/shop?deal=hair-revival",
    isActive: true,
    sortOrder: 13,
    bgColor: "#1a1a2e"
  },
  {
    id: "lto-banner-4",
    title: "Limited Offer 4 - Bridal Radiance Kit",
    page: "Limited Offer 4",
    imageUrl: "/images/deals/deal-4.png",
    mobileImageUrl: "/images/deals/deal-4.png",
    tabletImageUrl: "/images/deals/deal-4.png",
    linkUrl: "/shop?deal=bridal-radiance",
    isActive: true,
    sortOrder: 14,
    bgColor: "#1a1a2e"
  }
];

async function isImageUsedElsewhere(imageUrl?: string | null, excludeId?: string): Promise<boolean> {
  if (!imageUrl || !imageUrl.includes("/uploads/banners/")) return true;
  try {
    const promoCount = await prisma.promoBanner.count({
      where: {
        id: { not: excludeId || "" },
        OR: [
          { imageUrl: imageUrl },
          { mobileImageUrl: imageUrl },
          { tabletImageUrl: imageUrl }
        ]
      }
    });
    return promoCount > 0;
  } catch (e) {
    return true;
  }
}

async function ensureInitialBanners() {
  try {
    const count = await prisma.promoBanner.count();
    if (count === 0) {
      console.log("🌱 Seeding initial MySQL PromoBanner records...");
      for (const b of INITIAL_PROMO_BANNERS) {
        await prisma.promoBanner.upsert({
          where: { id: b.id },
          update: {
            title: b.title,
            page: b.page,
            imageUrl: b.imageUrl,
            mobileImageUrl: b.mobileImageUrl,
            tabletImageUrl: b.tabletImageUrl,
            linkUrl: b.linkUrl,
            isActive: b.isActive,
            sortOrder: b.sortOrder,
            bgColor: b.bgColor,
            updatedAt: new Date(),
          },
          create: {
            id: b.id,
            title: b.title,
            page: b.page,
            imageUrl: b.imageUrl,
            mobileImageUrl: b.mobileImageUrl,
            tabletImageUrl: b.tabletImageUrl,
            linkUrl: b.linkUrl,
            isActive: b.isActive,
            sortOrder: b.sortOrder,
            bgColor: b.bgColor,
          }
        });
      }
      console.log(`✅ Successfully seeded ${INITIAL_PROMO_BANNERS.length} initial promotional banners.`);
    }
  } catch (err) {
    console.error("ensureInitialBanners error:", err);
  }
}

function cleanBannerData(data: any): any {
  if (!data) return data;
  const cleaned = { ...data };
  if (cleaned.imageUrl && cleaned.imageUrl.includes("shajgoj")) {
    cleaned.imageUrl = "";
  }
  if (cleaned.mobileImageUrl && cleaned.mobileImageUrl.includes("shajgoj")) {
    cleaned.mobileImageUrl = cleaned.imageUrl || "";
  }
  if (cleaned.tabletImageUrl && cleaned.tabletImageUrl.includes("shajgoj")) {
    cleaned.tabletImageUrl = cleaned.imageUrl || "";
  }
  return cleaned;
}

  let publicBannersCache: { data: any[]; expiry: number } | null = null;
  let hasEnsuredBanners = false;

  function resolveFullUrl(req: Request, url?: string | null): string {
    if (!url || typeof url !== "string") return "";
    const clean = url.trim();
    if (clean.startsWith("http://") || clean.startsWith("https://") || clean.startsWith("data:")) return clean;
    // Only prepend backend host for dynamic files uploaded to /uploads/
    // All static assets (/images/..., /banners/..., /hero-slide-1.png, etc.) must remain relative to frontend domain
    if (!clean.startsWith("/uploads/") && !clean.startsWith("uploads/")) {
      return clean.startsWith("/") ? clean : `/${clean}`;
    }
    const pathPart = clean.startsWith("/") ? clean : `/${clean}`;
    const host = req.get("host") || "localhost:5000";
    const proto = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
    return `${proto}://${host}${pathPart}`;
  }

  export function invalidateBannersCache() {
    publicBannersCache = null;
  }

  // ─── GET /api/banners — Public: get all ACTIVE banners ───────────────────────
  router.get("/banners", async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!hasEnsuredBanners) {
        await ensureInitialBanners();
        hasEnsuredBanners = true;
      }
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");

      if (publicBannersCache && Date.now() < publicBannersCache.expiry) {
        return res.json(publicBannersCache.data);
      }

      const banners = await prisma.promoBanner.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" }
      });

      const formatted = banners.map(b => ({
        ...b,
        imageUrl: resolveFullUrl(req, b.imageUrl),
        mobileImageUrl: resolveFullUrl(req, b.mobileImageUrl || b.imageUrl),
        tabletImageUrl: resolveFullUrl(req, b.tabletImageUrl || b.imageUrl),
      }));

      publicBannersCache = { data: formatted, expiry: Date.now() + 30000 };
      res.json(formatted);
    } catch (err) {
      console.error("GET /api/banners error:", err);
      res.json([]);
    }
  });

  // ─── GET /api/admin/banners & /api/banners/all — Admin: get ALL banners for admin panel list ───
  const getAllBannersHandler = async (req: Request, res: Response) => {
    try {
      if (!hasEnsuredBanners) {
        await ensureInitialBanners();
        hasEnsuredBanners = true;
      }
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");

      const banners = await prisma.promoBanner.findMany({
        orderBy: { sortOrder: "asc" }
      });

      const formatted = banners.map(b => ({
        ...b,
        imageUrl: resolveFullUrl(req, b.imageUrl),
        mobileImageUrl: resolveFullUrl(req, b.mobileImageUrl || b.imageUrl),
        tabletImageUrl: resolveFullUrl(req, b.tabletImageUrl || b.imageUrl),
      }));

      res.json(formatted);
    } catch (err) {
      console.error("getAllBannersHandler error:", err);
      res.json([]);
    }
  };

  router.get("/admin/banners", getAllBannersHandler as any);
  router.get("/banners/all", getAllBannersHandler as any);


  // ─── POST /api/banners & /api/admin/banners — Admin: create new banner ────────────
  const handleCreateBanner = async (req: Request, res: Response) => {
    try {
      const { id, title, imageUrl, mobileImageUrl, tabletImageUrl, linkUrl, bgColor, page, isActive, sortOrder } = req.body;
      
      // Check for file uploads via multer (FormData multipart)
      let uploadedImg = "";
      let uploadedMobileImg = "";
      let uploadedTabletImg = "";

      if (req.files) {
        const fileList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
        for (const file of fileList as Express.Multer.File[]) {
          if (file.fieldname === "image" || file.fieldname === "file") {
            uploadedImg = `/uploads/banners/${file.filename}`;
          } else if (file.fieldname === "mobileImage") {
            uploadedMobileImg = `/uploads/banners/${file.filename}`;
          } else if (file.fieldname === "tabletImage") {
            uploadedTabletImg = `/uploads/banners/${file.filename}`;
          }
        }
      }

      const finalImg = uploadedImg || (imageUrl ? saveBase64ToFile(imageUrl, "banner") : "");
      const finalMobileImg = uploadedMobileImg || (mobileImageUrl ? saveBase64ToFile(mobileImageUrl, "banner-mob") : finalImg);
      const finalTabletImg = uploadedTabletImg || (tabletImageUrl ? saveBase64ToFile(tabletImageUrl, "banner-tab") : finalImg);

      if (!title || !finalImg) {
        return res.status(400).json({ error: "title and banner image are required" });
      }

      const bannerId = (id && String(id).trim()) || `banner-${Date.now()}`;
      const docRef = db.collection("banners").doc(bannerId);
      const banner = {
        id: bannerId,
        title,
        imageUrl: finalImg,
        mobileImageUrl: finalMobileImg || null,
        tabletImageUrl: finalTabletImg || null,
        linkUrl: linkUrl || null,
        bgColor: bgColor || "#1a1a2e",
        page: page || "Homepage",
        isActive: isActive !== undefined ? (isActive === true || isActive === "true") : true,
        sortOrder: sortOrder !== undefined ? Number(sortOrder) || 0 : 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // 1. Save to Prisma
      try {
        await prisma.promoBanner.upsert({
          where: { id: banner.id },
          update: {
            title: banner.title,
            imageUrl: banner.imageUrl,
            mobileImageUrl: banner.mobileImageUrl,
            tabletImageUrl: banner.tabletImageUrl,
            linkUrl: banner.linkUrl,
            bgColor: banner.bgColor,
            page: banner.page,
            isActive: banner.isActive,
            sortOrder: banner.sortOrder,
            updatedAt: new Date(),
          },
          create: {
            id: banner.id,
            title: banner.title,
            imageUrl: banner.imageUrl,
            mobileImageUrl: banner.mobileImageUrl,
            tabletImageUrl: banner.tabletImageUrl,
            linkUrl: banner.linkUrl,
            bgColor: banner.bgColor,
            page: banner.page,
            isActive: banner.isActive,
            sortOrder: banner.sortOrder,
          }
        });
      } catch (prismaErr) {
        console.warn("Prisma banner create error:", prismaErr);
      }

      // 2. Save to Firestore bridge
      try {
        await docRef.set(banner);
        await unmarkBannerAsDeleted(banner.id);
      } catch (_) {}

      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id: banner.id, action: "create" });

      res.status(201).json(banner);
    } catch (err: any) {
      console.error("handleCreateBanner error:", err);
      res.status(500).json({ error: err.message || "Failed to create banner" });
    }
  };

  router.post("/banners", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleCreateBanner);
  router.post("/admin/banners", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleCreateBanner);

  // ─── PATCH & PUT /api/banners/:id & /api/admin/banners/:id — Admin: update banner ───
  const handleUpdateBanner = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { title, imageUrl, mobileImageUrl, tabletImageUrl, linkUrl, bgColor, page, isActive, sortOrder } = req.body;

      let current: any = null;
      try {
        current = await prisma.promoBanner.findUnique({ where: { id: id as string } });
      } catch (_) {}

      if (!current) {
        const docRef = db.collection("banners").doc(id as string);
        const doc = await docRef.get();
        current = doc.exists ? doc.data() as any : {};
      }

      // Check for file uploads via multer (FormData multipart)
      let uploadedImg = "";
      let uploadedMobileImg = "";
      let uploadedTabletImg = "";

      if (req.files) {
        const fileList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
        for (const file of fileList as Express.Multer.File[]) {
          if (file.fieldname === "image" || file.fieldname === "file") {
            uploadedImg = `/uploads/banners/${file.filename}`;
          } else if (file.fieldname === "mobileImage") {
            uploadedMobileImg = `/uploads/banners/${file.filename}`;
          } else if (file.fieldname === "tabletImage") {
            uploadedTabletImg = `/uploads/banners/${file.filename}`;
          }
        }
      }

      // Delete old local image files ONLY if replaced by new uploaded files AND not used elsewhere
      if (uploadedImg && current?.imageUrl && current.imageUrl !== uploadedImg) {
        const isUsed = await isImageUsedElsewhere(current.imageUrl, id as string);
        if (!isUsed) deleteUploadedFile(current.imageUrl);
      }
      if (uploadedMobileImg && current?.mobileImageUrl && current.mobileImageUrl !== uploadedMobileImg) {
        const isUsed = await isImageUsedElsewhere(current.mobileImageUrl, id as string);
        if (!isUsed) deleteUploadedFile(current.mobileImageUrl);
      }
      if (uploadedTabletImg && current?.tabletImageUrl && current.tabletImageUrl !== uploadedTabletImg) {
        const isUsed = await isImageUsedElsewhere(current.tabletImageUrl, id as string);
        if (!isUsed) deleteUploadedFile(current.tabletImageUrl);
      }

      const finalImg = uploadedImg || (imageUrl !== undefined ? (imageUrl.startsWith("data:") ? saveBase64ToFile(imageUrl, "banner") : imageUrl) : current?.imageUrl);
      const finalMobileImg = uploadedMobileImg || (mobileImageUrl !== undefined ? (mobileImageUrl.startsWith("data:") ? saveBase64ToFile(mobileImageUrl, "banner-mob") : mobileImageUrl) : current?.mobileImageUrl);
      const finalTabletImg = uploadedTabletImg || (tabletImageUrl !== undefined ? (tabletImageUrl.startsWith("data:") ? saveBase64ToFile(tabletImageUrl, "banner-tab") : tabletImageUrl) : current?.tabletImageUrl);

      const nowIso = new Date().toISOString();
      const updated = {
        ...current,
        id: id as string,
        ...(title !== undefined && { title }),
        imageUrl: finalImg,
        mobileImageUrl: finalMobileImg || null,
        tabletImageUrl: finalTabletImg || null,
        ...(linkUrl !== undefined && { linkUrl }),
        ...(bgColor !== undefined && { bgColor }),
        ...(page !== undefined && { page }),
        ...(isActive !== undefined && { isActive: (isActive === true || isActive === "true") }),
        ...(sortOrder !== undefined && { sortOrder: Number(sortOrder) || 0 }),
        updatedAt: nowIso,
      };

      // 1. Save to Prisma
      try {
        await prisma.promoBanner.upsert({
          where: { id: id as string },
          update: {
            ...(title !== undefined && { title }),
            imageUrl: finalImg,
            mobileImageUrl: finalMobileImg || null,
            tabletImageUrl: finalTabletImg || null,
            ...(linkUrl !== undefined && { linkUrl }),
            ...(bgColor !== undefined && { bgColor }),
            ...(page !== undefined && { page }),
            ...(isActive !== undefined && { isActive: (isActive === true || isActive === "true") }),
            ...(sortOrder !== undefined && { sortOrder: Number(sortOrder) || 0 }),
            updatedAt: new Date(),
          },
          create: {
            id: id as string,
            title: updated.title || "Homepage Banner",
            imageUrl: finalImg,
            mobileImageUrl: finalMobileImg || null,
            tabletImageUrl: finalTabletImg || null,
            linkUrl: updated.linkUrl || null,
            bgColor: updated.bgColor || "#1a1a2e",
            page: updated.page || "Homepage",
            isActive: updated.isActive !== undefined ? updated.isActive : true,
            sortOrder: updated.sortOrder || 0,
            updatedAt: new Date(),
          }
        });
      } catch (prismaErr) {
        console.warn("Prisma banner update fallback:", prismaErr);
      }

      // 2. Save to Firestore bridge
      try {
        const docRef = db.collection("banners").doc(id as string);
        await docRef.set(updated, { merge: true });
        await unmarkBannerAsDeleted(id as string);
      } catch (_) {}

      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id, action: "update", updatedAt: nowIso });

      res.json({ success: true, id, ...updated });
    } catch (err: any) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  };

  router.patch("/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleUpdateBanner);
  router.put("/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleUpdateBanner);
  router.patch("/admin/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleUpdateBanner);
  router.put("/admin/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, uploadBannerImage.any(), handleUpdateBanner);

  // ─── POST /api/banners/reorder & /api/admin/banners/reorder ─────────────────
  const handleReorderBanners = async (req: Request, res: Response) => {
    try {
      const items = req.body?.items || req.body;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item.id && item.sortOrder !== undefined) {
            try {
              await prisma.promoBanner.update({
                where: { id: item.id },
                data: { sortOrder: Number(item.sortOrder) || 0, updatedAt: new Date() }
              });
            } catch (_) {}
          }
        }
        invalidateBannersCache();
        invalidatePrismaCache("banners");
        notifyRealtimeSync(req, "banners", { action: "reorder" });
      }
      res.json({ success: true, message: "Banners reordered successfully" });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  router.post("/banners/reorder", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleReorderBanners);
  router.post("/admin/banners/reorder", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleReorderBanners);

  // ─── PATCH /api/banners/:id/status & /api/admin/banners/:id/status ──────────
  const handleToggleStatus = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const b = await prisma.promoBanner.findUnique({ where: { id: id as string } });
      if (!b) return res.status(404).json({ error: "Banner not found" });
      const newStatus = !b.isActive;
      await prisma.promoBanner.update({
        where: { id: id as string },
        data: { isActive: newStatus, updatedAt: new Date() }
      });
      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id, action: "toggle-status", isActive: newStatus });
      res.json({ success: true, id, isActive: newStatus });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  router.patch("/banners/:id/status", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleToggleStatus);
  router.patch("/admin/banners/:id/status", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleToggleStatus);

  const markBannerAsDeleted = async (id: string) => {
    try {
      invalidateBannersCache();
      invalidatePrismaCache("banners");
      const deletedDoc = await db.collection("settings").doc("DELETED_BANNERS").get();
      const currentIds: string[] = deletedDoc.exists ? (deletedDoc.data()?.ids || []) : [];
      if (!currentIds.includes(id)) {
        currentIds.push(id);
        await db.collection("settings").doc("DELETED_BANNERS").set({ key: "DELETED_BANNERS", ids: currentIds, updatedAt: new Date().toISOString() });
      }
    } catch (e) {
      console.error("Error updating DELETED_BANNERS setting:", e);
    }
  };

  const unmarkBannerAsDeleted = async (id: string) => {
    try {
      const deletedDoc = await db.collection("settings").doc("DELETED_BANNERS").get();
      if (deletedDoc.exists && deletedDoc.data()?.ids) {
        const currentIds: string[] = deletedDoc.data().ids.filter((deletedId: string) => deletedId !== id && deletedId !== "all-cleared-flag");
        await db.collection("settings").doc("DELETED_BANNERS").set({ key: "DELETED_BANNERS", ids: currentIds, updatedAt: new Date().toISOString() });
      }
    } catch (e) {
      console.error("Error unmarking banner from DELETED_BANNERS:", e);
    }
  };

  // ─── DELETE /api/banners/all & /api/admin/banners/all — Delete all banners ───
  const handleDeleteAllBanners = async (req: Request, res: Response) => {
    try {
      const snapshot = await db.collection("banners").get();
      const ids: string[] = [];
      snapshot.forEach((doc: any) => ids.push(doc.id));
      for (const id of ids) {
        await db.collection("banners").doc(id).delete();
        await markBannerAsDeleted(id);
      }
      try {
        await prisma.promoBanner.deleteMany({});
      } catch (_) {}
      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { action: "delete_all" });
      res.json({ success: true, message: "All banners deleted successfully" });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  };

  router.delete("/admin/banners/all", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteAllBanners);
  router.delete("/banners/all", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteAllBanners);

  // ─── DELETE /api/banners/:id & /api/admin/banners/:id — Admin: delete banner ───
  const handleDeleteSingleBanner = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      try {
        const pBanner = await prisma.promoBanner.findUnique({ where: { id: id as string } });
        if (pBanner?.imageUrl) {
          const isUsed = await isImageUsedElsewhere(pBanner.imageUrl, id as string);
          if (!isUsed) deleteUploadedFile(pBanner.imageUrl);
        }
        await prisma.promoBanner.delete({ where: { id: id as string } });
      } catch (_) {}

      try {
        const docRef = db.collection("banners").doc(id as string);
        await docRef.delete();
        await markBannerAsDeleted(id as string);
      } catch (_) {}

      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id, action: "delete" });
      res.json({ success: true, message: "Banner deleted successfully" });
    } catch (err: any) {
      console.error(err);
      res.status(500).json({ error: err?.message || "Failed to delete banner" });
    }
  };

  const handleDeleteBulkBanners = async (req: Request, res: Response) => {
    try {
      const { ids } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ success: false, error: "Please provide an array of banner IDs to delete" });
      }

      let deletedCount = 0;
      for (const id of ids) {
        try {
          const pBanner = await prisma.promoBanner.findUnique({ where: { id: id as string } });
          if (pBanner?.imageUrl) {
            const isUsed = await isImageUsedElsewhere(pBanner.imageUrl, id as string);
            if (!isUsed) deleteUploadedFile(pBanner.imageUrl);
          }
          await prisma.promoBanner.delete({ where: { id: id as string } });
          const docRef = db.collection("banners").doc(id as string);
          await docRef.delete();
          await markBannerAsDeleted(id as string);
          deletedCount++;
        } catch (itemErr) {
          console.warn(`Failed to delete banner ${id}:`, itemErr);
        }
      }

      invalidateBannersCache();
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { action: "bulk-delete", count: deletedCount });
      res.json({ success: true, message: `Successfully deleted ${deletedCount} banner(s)`, count: deletedCount });
    } catch (err: any) {
      console.error(err);
      res.status(500).json({ success: false, error: err?.message || "Failed to bulk delete banners" });
    }
  };

  router.delete("/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteSingleBanner);
  router.delete("/admin/banners/:id", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteSingleBanner);

  router.post("/banners/bulk-delete", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteBulkBanners);
  router.post("/admin/banners/bulk-delete", authenticateJWT as any, requireRole(["SuperAdmin", "Manager", "Admin"]) as any, handleDeleteBulkBanners);

  export default router;
