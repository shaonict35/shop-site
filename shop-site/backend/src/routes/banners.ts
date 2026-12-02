import { emitStorefrontUpdate } from "../utils/socketSync";
import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import prisma from "../prisma";
import db, { invalidatePrismaCache } from "../firebase";
import { authenticateJWT, requirePermission, AuthenticatedRequest } from "../middleware/auth";
import { deleteUploadedFile } from "../utils/file-cleanup";
import { uploadBannerImage } from "../config/multer";
import {
  ensureCanonicalBannersOnce,
  getDeletedBannerIds,
  setDeletedBannerIds,
} from "../config/canonicalBanners";

const router = Router();

const uploadBannersDir = path.join(process.cwd(), "uploads", "banners");
try {
  if (!fs.existsSync(uploadBannersDir)) {
    fs.mkdirSync(uploadBannersDir, { recursive: true });
  }
} catch (e) {
  console.warn("Could not create uploads/banners folder:", e);
}

let publicBannersCache: { data: any[]; expiry: number } | null = null;

export function invalidateBannersCache() {
  publicBannersCache = null;
}

function saveBase64ToFile(base64Data?: string | null, prefix = "banner"): string {
  if (!base64Data || typeof base64Data !== "string") return "";
  const clean = base64Data.trim();
  if (!clean.startsWith("data:")) return clean;
  try {
    const matches = clean.match(/^data:([A-Za-z0-9-+\/]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) return clean;
    const mime = matches[1].toLowerCase();
    const buffer = Buffer.from(matches[2], "base64");
    let ext = ".jpg";
    if (mime.includes("png")) ext = ".png";
    else if (mime.includes("webp")) ext = ".webp";
    else if (mime.includes("gif")) ext = ".gif";
    else if (mime.includes("mp4")) ext = ".mp4";
    else if (mime.includes("webm")) ext = ".webm";

    if (!fs.existsSync(uploadBannersDir)) {
      fs.mkdirSync(uploadBannersDir, { recursive: true });
    }
    const filename = `${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 8)}${ext}`;
    const filePath = path.join(uploadBannersDir, filename);
    fs.writeFileSync(filePath, buffer);
    return `/uploads/banners/${filename}`;
  } catch (err) {
    console.error("Failed saving base64 banner media to file:", err);
    return clean;
  }
}

function normalizeStoredMediaPath(url?: string | null): string {
  if (!url || typeof url !== "string") return "";
  const clean = url.trim();
  if (!clean) return "";
  // Strip localhost/production API origin from /uploads/... so stored DB paths remain environment-portable
  const stripped = clean.replace(/^https?:\/\/[^\/]+(?=\/uploads\/)/i, "");
  return stripped;
}

function parseBool(val: any, defaultVal = true): boolean {
  if (val === undefined || val === null) return defaultVal;
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const low = val.trim().toLowerCase();
    if (low === "false" || low === "0" || low === "no") return false;
    if (low === "true" || low === "1" || low === "yes") return true;
  }
  return Boolean(val);
}

function isHeroPayload(id?: string | null, page?: string | null): boolean {
  const cleanId = (id || "").toLowerCase().trim();
  const cleanPage = (page || "").toLowerCase().trim();
  return (
    cleanId.startsWith("hero-") ||
    cleanId.startsWith("hero_slide") ||
    cleanPage === "hero slides" ||
    cleanPage === "hero" ||
    cleanPage === "hero banner"
  );
}

function inferBannerMeta(page?: string | null, id?: string | null): { section: string; desktopSize: string } {
  const p = (page || "").toLowerCase();
  const cleanId = (id || "").toLowerCase();

  if (p.includes("hero") || cleanId.startsWith("hero-")) {
    return { section: "🎬 Hero Slides", desktopSize: "1920 x 600 px (3.2:1)" };
  }
  if (p.includes("new arrivals wide") || cleanId.includes("new-arrivals-wide")) {
    return { section: "✨ New Arrivals Wide Card", desktopSize: "1200 x 260 px (Wide Card)" };
  }
  if (p.includes("wide") || cleanId.includes("wide-banner")) {
    return { section: "📢 Wide Banner", desktopSize: "1200 x 300 px (4:1)" };
  }
  if (p.includes("promo") || cleanId.includes("promo-banner")) {
    return { section: "💎 Promo Banner", desktopSize: "1200 x 140 px (8.5:1)" };
  }
  if (p.includes("deal") || cleanId.startsWith("deal-")) {
    return { section: "🔥 Deals You Cannot Miss", desktopSize: "600 x 600 px (1:1 Square)" };
  }
  if (p.includes("brand") || cleanId.startsWith("brand-")) {
    return { section: "🏷️ Top Brands & Offers", desktopSize: "600 x 600 px (1:1 Square)" };
  }
  if (p.includes("bogo") || p.includes("combo") || p.includes("offers") || p.includes("clearance") || cleanId.startsWith("limited-")) {
    return { section: "⚡ Limited Time Offers", desktopSize: "600 x 600 px (1:1 Square)" };
  }
  if (p.includes("category") || cleanId.startsWith("cat-")) {
    return { section: "🛍️ Category Cards", desktopSize: "400 x 400 px (1:1 Square)" };
  }
  if (p.includes("concern") || cleanId.startsWith("concern-")) {
    return { section: "🌿 Concern Cards", desktopSize: "400 x 400 px (1:1 Square)" };
  }
  return { section: "🏠 Custom Homepage Banner", desktopSize: "1200 x 400 px" };
}

function formatHeroAsBanner(h: any) {
  return {
    id: h.id,
    title: h.title || "Hero Slide",
    subtitle: h.subtitle || "",
    imageUrl: h.mediaUrl || "",
    mobileImageUrl: h.mediaUrl || "",
    tabletImageUrl: h.mediaUrl || "",
    linkUrl: h.ctaLink || "/shop",
    ctaLink: h.ctaLink || "/shop",
    bgColor: "#1a1a2e",
    page: "Hero Slides",
    section: "🎬 Hero Slides",
    desktopSize: "1920 x 600 px (3.2:1)",
    mediaType: h.mediaType || "image",
    isActive: h.isActive !== undefined ? Boolean(h.isActive) : true,
    sortOrder: typeof h.order === "number" ? h.order : Number(h.order) || 1,
    createdAt: h.createdAt,
    updatedAt: h.updatedAt,
  };
}

function formatPromoAsBanner(b: any) {
  const meta = inferBannerMeta(b.page, b.id);
  return {
    ...b,
    section: b.section || meta.section,
    desktopSize: b.desktopSize || meta.desktopSize,
    isActive: b.isActive !== undefined ? Boolean(b.isActive) : true,
    sortOrder: typeof b.sortOrder === "number" ? b.sortOrder : Number(b.sortOrder) || 0,
  };
}

function notifyRealtimeSync(req: Request, type: string, extra?: any) {
  try {
    emitStorefrontUpdate(req, type || "banners", extra);
    const io = (req.app as any)?.get("io");
    if (io) {
      io.emit("banners:updated", { type, timestamp: Date.now(), ...extra });
      io.emit("hero_banners:updated", { type, timestamp: Date.now(), ...extra });
      io.emit("content_updated", { type, timestamp: Date.now(), ...extra });
      io.emit("data_sync", { type, timestamp: Date.now(), ...extra });
    }
  } catch (e) {}
}

async function safeDeleteUploadedFile(fileUrl?: string | null) {
  if (!fileUrl || typeof fileUrl !== "string") return;
  const cleanUrl = normalizeStoredMediaPath(fileUrl).split("?")[0].split("#")[0];
  if (!cleanUrl.startsWith("/uploads/")) return;

  try {
    const [promoRefs, heroRefs] = await Promise.all([
      prisma.promoBanner.count({
        where: {
          OR: [
            { imageUrl: { contains: path.basename(cleanUrl) } },
            { mobileImageUrl: { contains: path.basename(cleanUrl) } },
            { tabletImageUrl: { contains: path.basename(cleanUrl) } },
          ],
        },
      }),
      prisma.heroBanner.count({
        where: {
          mediaUrl: { contains: path.basename(cleanUrl) },
        },
      }),
    ]);
    if (promoRefs === 0 && heroRefs === 0) {
      deleteUploadedFile(cleanUrl);
    }
  } catch {
    // Do not unlink if reference check fails
  }
}

const markBannerAsDeleted = async (id: string) => {
  try {
    const ids = await getDeletedBannerIds();
    if (!ids.includes(id)) {
      ids.push(id);
      await setDeletedBannerIds(ids);
    }
    await db.collection("settings").doc("DELETED_BANNERS").set({
      key: "DELETED_BANNERS",
      value: JSON.stringify(ids),
      ids,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  } catch (e) {
    console.error("Error updating DELETED_BANNERS setting:", e);
  }
};

const unmarkBannerAsDeleted = async (id: string) => {
  try {
    const ids = await getDeletedBannerIds();
    const filtered = ids.filter((deletedId) => deletedId !== id && deletedId !== "__ALL_CLEARED__" && deletedId !== "all-cleared-flag");
    await setDeletedBannerIds(filtered);
    await db.collection("settings").doc("DELETED_BANNERS").set({
      key: "DELETED_BANNERS",
      value: JSON.stringify(filtered),
      ids: filtered,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  } catch (e) {
    console.error("Error unmarking banner from DELETED_BANNERS:", e);
  }
};

function extractMulterUploads(req: Request): { uploadedImg: string; uploadedMobileImg: string; uploadedTabletImg: string; uploadedMediaType?: "image" | "video" | "gif" } {
  let uploadedImg = "";
  let uploadedMobileImg = "";
  let uploadedTabletImg = "";
  let uploadedMediaType: "image" | "video" | "gif" | undefined;

  if (req.files) {
    const fileList = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();
    for (const file of fileList as Express.Multer.File[]) {
      const urlPath = `/uploads/banners/${file.filename}`;
      const mime = (file.mimetype || "").toLowerCase();
      if (file.fieldname === "image" || file.fieldname === "file" || file.fieldname === "mediaFile") {
        uploadedImg = urlPath;
        uploadedMediaType = mime.startsWith("video/") ? "video" : mime === "image/gif" ? "gif" : "image";
      } else if (file.fieldname === "mobileImage") {
        uploadedMobileImg = urlPath;
      } else if (file.fieldname === "tabletImage") {
        uploadedTabletImg = urlPath;
      }
    }
  }
  return { uploadedImg, uploadedMobileImg, uploadedTabletImg, uploadedMediaType };
}

async function fetchUnifiedBanners(activeOnly: boolean): Promise<any[]> {
  await ensureCanonicalBannersOnce();

  const [heroes, promos] = await Promise.all([
    prisma.heroBanner.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { order: "asc" },
    }),
    prisma.promoBanner.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { sortOrder: "asc" },
    }),
  ]);

  const map = new Map<string, any>();

  for (const h of heroes) {
    map.set(h.id, formatHeroAsBanner(h));
  }

  for (const p of promos) {
    if (!p?.id || map.has(p.id) || isHeroPayload(p.id, p.page)) {
      continue;
    }
    map.set(p.id, formatPromoAsBanner(p));
  }

  const list = Array.from(map.values());
  list.sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
  return list;
}

// ─── GET /api/banners — Public: get all ACTIVE banners ───────────────────────
router.get("/banners", async (req: AuthenticatedRequest, res: Response) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    if (publicBannersCache && publicBannersCache.expiry > Date.now() && !req.query.t) {
      return res.json(publicBannersCache.data);
    }

    const list = await fetchUnifiedBanners(true);
    publicBannersCache = { data: list, expiry: Date.now() + 5000 };
    res.json(list);
  } catch (err) {
    console.error("GET /api/banners failed:", err);
    res.status(500).json({ error: "Failed to fetch banners" });
  }
});

// ─── GET /api/admin/banners & /api/banners/all — Admin: get ALL banners ──────
const getAllBannersHandler = async (req: Request, res: Response) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    const list = await fetchUnifiedBanners(false);
    res.json(list);
  } catch (err) {
    console.error("GET /api/admin/banners failed:", err);
    res.status(500).json({ error: "Failed to fetch admin banners" });
  }
};

router.get("/admin/banners", authenticateJWT as any, requirePermission("banners.manage") as any, getAllBannersHandler);
router.get("/banners/all", getAllBannersHandler);

// ─── POST /api/admin/banners/upload — Upload image/media to /uploads/banners ─
const uploadBannerFileHandler = async (req: Request, res: Response) => {
  try {
    const { uploadedImg, uploadedMediaType } = extractMulterUploads(req);
    if (uploadedImg) {
      return res.json({ success: true, url: uploadedImg, mediaType: uploadedMediaType || "image" });
    }
    const { base64, dataUrl, prefix } = req.body || {};
    const raw = base64 || dataUrl;
    if (raw && typeof raw === "string") {
      const saved = saveBase64ToFile(raw, prefix || "banner");
      const mType = raw.includes("video/") ? "video" : raw.includes("image/gif") ? "gif" : "image";
      return res.json({ success: true, url: saved, mediaType: mType });
    }
    return res.status(400).json({ error: "No image or media file provided" });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to upload banner media" });
  }
};

router.post(
  "/admin/banners/upload",
  authenticateJWT as any,
  requirePermission("banners.manage") as any,
  uploadBannerImage.any(),
  uploadBannerFileHandler
);
router.post(
  "/banners/upload",
  authenticateJWT as any,
  requirePermission("banners.manage") as any,
  uploadBannerImage.any(),
  uploadBannerFileHandler
);

// ─── POST /api/banners & /api/admin/banners — Create / upsert banner ─────────
const createBannerHandler = async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const { id, title, subtitle, imageUrl, mobileImageUrl, tabletImageUrl, linkUrl, ctaLink, bgColor, page, isActive, sortOrder, order } = body;
    const { uploadedImg, uploadedMobileImg, uploadedTabletImg, uploadedMediaType } = extractMulterUploads(req);

    const resolvedRawImg = uploadedImg || saveBase64ToFile(imageUrl, "banner");
    const finalImg = normalizeStoredMediaPath(resolvedRawImg);

    const resolvedTitle = (title && String(title).trim()) || "GlowGoodly Banner";
    if (!finalImg && !(page || "").toLowerCase().includes("concern")) {
      res.status(400).json({ error: "Banner image is required" });
      return;
    }

    const finalMobileImg = normalizeStoredMediaPath(uploadedMobileImg || saveBase64ToFile(mobileImageUrl, "banner-mob") || finalImg);
    const finalTabletImg = normalizeStoredMediaPath(uploadedTabletImg || saveBase64ToFile(tabletImageUrl, "banner-tab") || finalImg);
    const targetPage = (page && String(page).trim()) || "Homepage";
    const activeFlag = parseBool(isActive, true);
    const numericOrder = sortOrder !== undefined ? Number(sortOrder) || 0 : order !== undefined ? Number(order) || 0 : 0;
    const targetLink = (linkUrl || ctaLink || "/shop").trim();

    if (isHeroPayload(id, targetPage)) {
      const heroId = (id && String(id).trim()) || `hero-slide-${Date.now()}`;
      const mediaType =
        uploadedMediaType ||
        (finalImg.endsWith(".mp4") || finalImg.endsWith(".webm")
          ? "video"
          : finalImg.endsWith(".gif")
          ? "gif"
          : "image");

      const hero = await prisma.heroBanner.upsert({
        where: { id: heroId },
        update: {
          title: resolvedTitle,
          subtitle: subtitle || null,
          mediaUrl: finalImg,
          mediaType,
          ctaLink: targetLink,
          isActive: activeFlag,
          order: numericOrder || 1,
          updatedAt: new Date(),
        },
        create: {
          id: heroId,
          title: resolvedTitle,
          subtitle: subtitle || null,
          mediaUrl: finalImg,
          mediaType,
          ctaLink: targetLink,
          isActive: activeFlag,
          order: numericOrder || 1,
        },
      });

      await unmarkBannerAsDeleted(hero.id);
      invalidateBannersCache();
      invalidatePrismaCache("hero_banners");
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id: hero.id, action: "create" });
      return res.status(201).json(formatHeroAsBanner(hero));
    }

    const bannerId = (id && String(id).trim()) || `banner-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const saved = await prisma.promoBanner.upsert({
      where: { id: bannerId },
      update: {
        title: resolvedTitle,
        imageUrl: finalImg,
        mobileImageUrl: finalMobileImg || null,
        tabletImageUrl: finalTabletImg || null,
        linkUrl: targetLink,
        bgColor: bgColor || "#1a1a2e",
        page: targetPage,
        isActive: activeFlag,
        sortOrder: numericOrder,
        updatedAt: new Date(),
      },
      create: {
        id: bannerId,
        title: resolvedTitle,
        imageUrl: finalImg,
        mobileImageUrl: finalMobileImg || null,
        tabletImageUrl: finalTabletImg || null,
        linkUrl: targetLink,
        bgColor: bgColor || "#1a1a2e",
        page: targetPage,
        isActive: activeFlag,
        sortOrder: numericOrder,
      },
    });

    await db.collection("banners").doc(saved.id).set({
      ...saved,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
    }).catch(() => {});

    await unmarkBannerAsDeleted(saved.id);
    invalidateBannersCache();
    invalidatePrismaCache("banners");
    notifyRealtimeSync(req, "banners", { id: saved.id, action: "create" });

    res.status(201).json(formatPromoAsBanner(saved));
  } catch (err: any) {
    console.error("Create banner error:", err);
    res.status(500).json({ error: err?.message || "Failed to create banner" });
  }
};

router.post("/banners", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), createBannerHandler);
router.post("/admin/banners", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), createBannerHandler);

// ─── PATCH /api/admin/banners/reorder — Reorder banners cleanly ─────────────
const reorderBannersHandler = async (req: Request, res: Response) => {
  try {
    const { items, orderedIds } = req.body || {};
    const updates: Array<{ id: string; sortOrder: number }> = [];

    if (Array.isArray(items)) {
      items.forEach((item: any, idx: number) => {
        if (item?.id) {
          updates.push({ id: String(item.id), sortOrder: Number(item.sortOrder ?? idx + 1) });
        }
      });
    } else if (Array.isArray(orderedIds)) {
      orderedIds.forEach((id: string, idx: number) => {
        if (id) {
          updates.push({ id: String(id), sortOrder: idx + 1 });
        }
      });
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: "No banner order updates provided" });
    }

    for (const u of updates) {
      const hero = await prisma.heroBanner.findUnique({ where: { id: u.id } }).catch(() => null);
      if (hero) {
        await prisma.heroBanner.update({
          where: { id: u.id },
          data: { order: u.sortOrder, updatedAt: new Date() },
        });
      } else {
        await prisma.promoBanner.update({
          where: { id: u.id },
          data: { sortOrder: u.sortOrder, updatedAt: new Date() },
        }).catch(() => {});
      }
    }

    invalidateBannersCache();
    invalidatePrismaCache("hero_banners");
    invalidatePrismaCache("banners");
    notifyRealtimeSync(req, "banners", { action: "reorder" });

    const list = await fetchUnifiedBanners(false);
    res.json({ success: true, banners: list });
  } catch (err: any) {
    console.error("Reorder banners error:", err);
    res.status(500).json({ error: err?.message || "Failed to reorder banners" });
  }
};

router.patch("/banners/reorder", authenticateJWT as any, requirePermission("banners.manage") as any, reorderBannersHandler);
router.patch("/admin/banners/reorder", authenticateJWT as any, requirePermission("banners.manage") as any, reorderBannersHandler);

// ─── PATCH & PUT /api/banners/:id & /api/admin/banners/:id ───────────────────
const handleUpdateBanner = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const body = req.body || {};
    const { title, subtitle, imageUrl, mobileImageUrl, tabletImageUrl, linkUrl, ctaLink, bgColor, page, isActive, sortOrder, order } = body;
    const { uploadedImg, uploadedMobileImg, uploadedTabletImg, uploadedMediaType } = extractMulterUploads(req);

    const existingHero = await prisma.heroBanner.findUnique({ where: { id } }).catch(() => null);
    const existingPromo = existingHero ? null : await prisma.promoBanner.findUnique({ where: { id } }).catch(() => null);

    // Handle Hero Slides in HeroBanner table
    if (existingHero || isHeroPayload(id, page)) {
      const currentUrl = existingHero?.mediaUrl || "";
      const incomingUrl = uploadedImg || (imageUrl !== undefined ? saveBase64ToFile(imageUrl, "banner") : currentUrl);
      const finalImg = normalizeStoredMediaPath(incomingUrl);

      const finalMediaType =
        uploadedMediaType ||
        (finalImg.endsWith(".mp4") || finalImg.endsWith(".webm")
          ? "video"
          : finalImg.endsWith(".gif")
          ? "gif"
          : existingHero?.mediaType || "image");

      const heroUpdateData: any = {
        ...(title !== undefined && { title }),
        ...(subtitle !== undefined && { subtitle: subtitle || null }),
        ...(ctaLink !== undefined || linkUrl !== undefined ? { ctaLink: (linkUrl ?? ctaLink) || null } : {}),
        ...(isActive !== undefined && { isActive: parseBool(isActive, true) }),
        ...(sortOrder !== undefined || order !== undefined ? { order: Number(sortOrder ?? order) || 0 } : {}),
        ...(finalImg !== undefined && (uploadedImg || imageUrl !== undefined) && { mediaUrl: finalImg, mediaType: finalMediaType }),
        updatedAt: new Date(),
      };

      const savedHero = await prisma.heroBanner.upsert({
        where: { id },
        update: heroUpdateData,
        create: {
          id,
          title: title || "Hero Slide",
          subtitle: subtitle || null,
          mediaUrl: finalImg,
          mediaType: finalMediaType,
          ctaLink: (linkUrl ?? ctaLink) || "/shop",
          isActive: parseBool(isActive, true),
          order: Number(sortOrder ?? order) || 1,
        },
      });

      if (currentUrl && finalImg && currentUrl !== finalImg) {
        await safeDeleteUploadedFile(currentUrl);
      }

      await unmarkBannerAsDeleted(id);
      invalidateBannersCache();
      invalidatePrismaCache("hero_banners");
      invalidatePrismaCache("banners");
      notifyRealtimeSync(req, "banners", { id, action: "update" });
      return res.json({ success: true, ...formatHeroAsBanner(savedHero) });
    }

    // Handle PromoBanner / Card / Wide banners
    const current = existingPromo || ({} as any);
    const oldImg = current.imageUrl;
    const oldMob = current.mobileImageUrl;
    const oldTab = current.tabletImageUrl;

    const resolvedImg = uploadedImg || (imageUrl !== undefined ? saveBase64ToFile(imageUrl, "banner") : current.imageUrl || "");
    const resolvedMob = uploadedMobileImg || (mobileImageUrl !== undefined ? saveBase64ToFile(mobileImageUrl, "banner-mob") : (uploadedImg ? resolvedImg : current.mobileImageUrl));
    const resolvedTab = uploadedTabletImg || (tabletImageUrl !== undefined ? saveBase64ToFile(tabletImageUrl, "banner-tab") : (uploadedImg ? resolvedImg : current.tabletImageUrl));

    const finalImg = normalizeStoredMediaPath(resolvedImg);
    const finalMobileImg = normalizeStoredMediaPath(resolvedMob) || null;
    const finalTabletImg = normalizeStoredMediaPath(resolvedTab) || null;

    const saved = await prisma.promoBanner.upsert({
      where: { id },
      update: {
        ...(title !== undefined && { title }),
        ...(imageUrl !== undefined || uploadedImg ? { imageUrl: finalImg } : {}),
        ...(mobileImageUrl !== undefined || uploadedMobileImg || uploadedImg ? { mobileImageUrl: finalMobileImg } : {}),
        ...(tabletImageUrl !== undefined || uploadedTabletImg || uploadedImg ? { tabletImageUrl: finalTabletImg } : {}),
        ...(linkUrl !== undefined && { linkUrl }),
        ...(bgColor !== undefined && { bgColor }),
        ...(page !== undefined && { page }),
        ...(isActive !== undefined && { isActive: parseBool(isActive, true) }),
        ...(sortOrder !== undefined && { sortOrder: Number(sortOrder) || 0 }),
        updatedAt: new Date(),
      },
      create: {
        id,
        title: title || "Homepage Banner",
        imageUrl: finalImg,
        mobileImageUrl: finalMobileImg,
        tabletImageUrl: finalTabletImg,
        linkUrl: linkUrl || "/shop",
        bgColor: bgColor || "#1a1a2e",
        page: page || "Homepage",
        isActive: parseBool(isActive, true),
        sortOrder: sortOrder !== undefined ? Number(sortOrder) || 0 : 0,
      },
    });

    if (oldImg && oldImg !== saved.imageUrl) await safeDeleteUploadedFile(oldImg);
    if (oldMob && oldMob !== saved.mobileImageUrl) await safeDeleteUploadedFile(oldMob);
    if (oldTab && oldTab !== saved.tabletImageUrl) await safeDeleteUploadedFile(oldTab);

    await db.collection("banners").doc(id).set({
      ...saved,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
    }, { merge: true }).catch(() => {});

    await unmarkBannerAsDeleted(id);
    invalidateBannersCache();
    invalidatePrismaCache("banners");
    notifyRealtimeSync(req, "banners", { id, action: "update", updatedAt: saved.updatedAt.toISOString() });

    res.json({ success: true, ...formatPromoAsBanner(saved) });
  } catch (err: any) {
    console.error("Update banner error:", err);
    res.status(500).json({ error: err?.message || "Failed to update banner" });
  }
};

router.patch("/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), handleUpdateBanner);
router.put("/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), handleUpdateBanner);
router.patch("/admin/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), handleUpdateBanner);
router.put("/admin/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, uploadBannerImage.any(), handleUpdateBanner);

// ─── DELETE /api/banners/all & /api/admin/banners/all — Delete all banners ───
const handleDeleteAllBanners = async (req: Request, res: Response) => {
  try {
    const [promos, heroes] = await Promise.all([
      prisma.promoBanner.findMany().catch(() => []),
      prisma.heroBanner.findMany().catch(() => []),
    ]);

    const filesToCheck: string[] = [];
    promos.forEach((p) => {
      if (p.imageUrl) filesToCheck.push(p.imageUrl);
      if (p.mobileImageUrl) filesToCheck.push(p.mobileImageUrl);
      if (p.tabletImageUrl) filesToCheck.push(p.tabletImageUrl);
    });
    heroes.forEach((h) => {
      if (h.mediaUrl) filesToCheck.push(h.mediaUrl);
    });

    await prisma.promoBanner.deleteMany({}).catch(() => {});
    await prisma.heroBanner.deleteMany({}).catch(() => {});

    for (const f of filesToCheck) {
      await safeDeleteUploadedFile(f);
    }

    const currentDeleted = await getDeletedBannerIds();
    const allIds = [...currentDeleted, "__ALL_CLEARED__", ...promos.map((p) => p.id), ...heroes.map((h) => h.id)];
    await setDeletedBannerIds(allIds);

    const snapshot = await db.collection("banners").get().catch(() => null);
    if (snapshot) {
      for (const doc of snapshot.docs) {
        await db.collection("banners").doc(doc.id).delete().catch(() => {});
      }
    }

    invalidateBannersCache();
    invalidatePrismaCache("banners");
    invalidatePrismaCache("hero_banners");
    notifyRealtimeSync(req, "banners", { action: "delete_all" });
    res.json({ success: true, message: "All banners deleted successfully" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

router.delete("/admin/banners/all", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteAllBanners);
router.delete("/banners/all", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteAllBanners);

// ─── DELETE /api/banners/:id & /api/admin/banners/:id — Delete single banner ─
const handleDeleteSingleBanner = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    const urlsToClean: string[] = [];

    const existingHero = await prisma.heroBanner.findUnique({ where: { id } }).catch(() => null);
    if (existingHero) {
      if (existingHero.mediaUrl) urlsToClean.push(existingHero.mediaUrl);
      await prisma.heroBanner.delete({ where: { id } }).catch(() => {});
      await db.collection("hero_banners").doc(id).delete().catch(() => {});
    }

    const existingPromo = await prisma.promoBanner.findUnique({ where: { id } }).catch(() => null);
    if (existingPromo) {
      if (existingPromo.imageUrl) urlsToClean.push(existingPromo.imageUrl);
      if (existingPromo.mobileImageUrl) urlsToClean.push(existingPromo.mobileImageUrl);
      if (existingPromo.tabletImageUrl) urlsToClean.push(existingPromo.tabletImageUrl);
      await prisma.promoBanner.delete({ where: { id } }).catch(() => {});
    }

    await db.collection("banners").doc(id).delete().catch(() => {});
    await markBannerAsDeleted(id);

    for (const url of urlsToClean) {
      await safeDeleteUploadedFile(url);
    }

    invalidateBannersCache();
    invalidatePrismaCache("banners");
    invalidatePrismaCache("hero_banners");
    notifyRealtimeSync(req, "banners", { id, action: "delete" });
    res.json({ success: true, message: "Banner deleted successfully", id });
  } catch (err: any) {
    console.error("Delete banner error:", err);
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
    const urlsToClean: string[] = [];
    for (const rawId of ids) {
      const id = String(rawId);
      const hero = await prisma.heroBanner.findUnique({ where: { id } }).catch(() => null);
      if (hero) {
        if (hero.mediaUrl) urlsToClean.push(hero.mediaUrl);
        await prisma.heroBanner.delete({ where: { id } }).catch(() => {});
      }
      const promo = await prisma.promoBanner.findUnique({ where: { id } }).catch(() => null);
      if (promo) {
        if (promo.imageUrl) urlsToClean.push(promo.imageUrl);
        if (promo.mobileImageUrl) urlsToClean.push(promo.mobileImageUrl);
        if (promo.tabletImageUrl) urlsToClean.push(promo.tabletImageUrl);
        await prisma.promoBanner.delete({ where: { id } }).catch(() => {});
      }
      await db.collection("banners").doc(id).delete().catch(() => {});
      await markBannerAsDeleted(id);
      deletedCount++;
    }

    for (const url of urlsToClean) {
      await safeDeleteUploadedFile(url);
    }

    invalidateBannersCache();
    invalidatePrismaCache("banners");
    invalidatePrismaCache("hero_banners");
    notifyRealtimeSync(req, "banners", { action: "bulk-delete", count: deletedCount });
    res.json({ success: true, message: `Successfully deleted ${deletedCount} banner(s)`, count: deletedCount });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || "Failed to bulk delete banners" });
  }
};

router.post("/admin/banners/bulk-delete", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteBulkBanners);
router.post("/banners/bulk-delete", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteBulkBanners);

router.delete("/admin/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteSingleBanner);
router.delete("/banners/:id", authenticateJWT as any, requirePermission("banners.manage") as any, handleDeleteSingleBanner);

export default router;
