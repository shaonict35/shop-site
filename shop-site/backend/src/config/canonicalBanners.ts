import prisma from "../prisma";
import fs from "fs";
import path from "path";

export interface CanonicalBannerDef {
  id: string;
  title: string;
  page: string;
  imageUrl: string;
  mobileImageUrl: string;
  tabletImageUrl: string;
  linkUrl: string;
  bgColor: string;
  isActive: boolean;
  sortOrder: number;
}

export const CANONICAL_HERO_DEFAULTS = [
  {
    id: "hero-slide-1",
    title: "Hero Slide 1 - Nirvana Makeup Offers",
    subtitle: "Special offers",
    mediaUrl: "/images/sliders/slider-1.png",
    mediaType: "image",
    ctaLink: "/shop?brand=nirvana",
    isActive: true,
    order: 1,
  },
  {
    id: "hero-slide-2",
    title: "Hero Slide 2 - July Jaw Droppers",
    subtitle: "Special deals on international brands",
    mediaUrl: "/images/sliders/slider-2.png",
    mediaType: "image",
    ctaLink: "/shop?deal=jaw-droppers",
    isActive: true,
    order: 2,
  },
  {
    id: "hero-slide-3",
    title: "Hero Slide 3 - Treasure of Glow",
    subtitle: "Premium skincare",
    mediaUrl: "/images/sliders/slider-3.png",
    mediaType: "image",
    ctaLink: "/shop?deal=treasure-of-glow",
    isActive: true,
    order: 3,
  },
];

export const CANONICAL_PROMO_BANNERS: CanonicalBannerDef[] = [
  {
    id: "homepage-wide-banner",
    title: "Homepage Wide Banner - Beauty Must Haves",
    page: "Homepage Wide Banner",
    imageUrl: "/hero-slide-1.png",
    mobileImageUrl: "/hero-slide-1.png",
    tabletImageUrl: "/hero-slide-1.png",
    linkUrl: "/shop",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 4,
  },
  {
    id: "new-arrivals-wide-banner",
    title: "New Arrivals Wide Banner",
    page: "New Arrivals Wide Card",
    imageUrl: "/banners/new-arrivals-wide.jpg",
    mobileImageUrl: "/banners/new-arrivals-wide.jpg",
    tabletImageUrl: "/banners/new-arrivals-wide.jpg",
    linkUrl: "/shop?sort=latest",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 5,
  },
  {
    id: "promo-banner-lux",
    title: "Promotional Banner (Lux Royale Campaign)",
    page: "Promo Banner",
    imageUrl: "/banners/lux-royale-promo.jpg",
    mobileImageUrl: "/banners/lux-royale-promo.jpg",
    tabletImageUrl: "/banners/lux-royale-promo.jpg",
    linkUrl: "/shop",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 6,
  },
  {
    id: "deal-card-1",
    title: "Deal Card 1 - Ombre 30% Off",
    page: "Deal Card 1",
    imageUrl: "/images/deals/deal-1.png",
    mobileImageUrl: "/images/deals/deal-1.png",
    tabletImageUrl: "/images/deals/deal-1.png",
    linkUrl: "/shop?deal=ombre",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 7,
  },
  {
    id: "deal-card-2",
    title: "Deal Card 2 - Marico Free Delivery",
    page: "Deal Card 2",
    imageUrl: "/images/deals/deal-2.png",
    mobileImageUrl: "/images/deals/deal-2.png",
    tabletImageUrl: "/images/deals/deal-2.png",
    linkUrl: "/shop?deal=marico",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 8,
  },
  {
    id: "deal-card-3",
    title: "Deal Card 3 - PNS Campaign",
    page: "Deal Card 3",
    imageUrl: "/images/deals/deal-3.gif",
    mobileImageUrl: "/images/deals/deal-3.gif",
    tabletImageUrl: "/images/deals/deal-3.gif",
    linkUrl: "/shop?deal=pns",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 9,
  },
  {
    id: "deal-card-4",
    title: "Deal Card 4 - Senora Deal",
    page: "Deal Card 4",
    imageUrl: "/images/deals/deal-4.jpg",
    mobileImageUrl: "/images/deals/deal-4.jpg",
    tabletImageUrl: "/images/deals/deal-4.jpg",
    linkUrl: "/shop?deal=senora",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 10,
  },
  {
    id: "brand-offer-1",
    title: "Brand Offer 1 - The Ordinary",
    page: "Brand Offer 1",
    imageUrl: "/images/brands/brand-offer-1.png",
    mobileImageUrl: "/images/brands/brand-offer-1.png",
    tabletImageUrl: "/images/brands/brand-offer-1.png",
    linkUrl: "/shop?brand=the-ordinary",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 11,
  },
  {
    id: "brand-offer-2",
    title: "Brand Offer 2 - Skin Cafe",
    page: "Brand Offer 2",
    imageUrl: "/images/brands/brand-offer-2.gif",
    mobileImageUrl: "/images/brands/brand-offer-2.gif",
    tabletImageUrl: "/images/brands/brand-offer-2.gif",
    linkUrl: "/shop?brand=skin-cafe",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 12,
  },
  {
    id: "brand-offer-5",
    title: "Brand Offer 5 - Treasure of Glow",
    page: "Brand Offer 5",
    imageUrl: "/images/brands/brand-offer-5.png",
    mobileImageUrl: "/images/brands/brand-offer-5.png",
    tabletImageUrl: "/images/brands/brand-offer-5.png",
    linkUrl: "/shop?brand=treasure-of-glow",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 13,
  },
  {
    id: "brand-offer-6",
    title: "Brand Offer 6 - Trimmer Offer",
    page: "Brand Offer 6",
    imageUrl: "/images/brands/brand-offer-6.gif",
    mobileImageUrl: "/images/brands/brand-offer-6.gif",
    tabletImageUrl: "/images/brands/brand-offer-6.gif",
    linkUrl: "/shop?category=trimmer",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 14,
  },
  {
    id: "limited-bogo",
    title: "Limited Offer 1 - BOGO",
    page: "BOGO",
    imageUrl: "/images/deals/deal-1.png",
    mobileImageUrl: "/images/deals/deal-1.png",
    tabletImageUrl: "/images/deals/deal-1.png",
    linkUrl: "/shop?campaign=BOGO",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 15,
  },
  {
    id: "limited-combo",
    title: "Limited Offer 2 - COMBO",
    page: "COMBO",
    imageUrl: "/images/deals/deal-2.png",
    mobileImageUrl: "/images/deals/deal-2.png",
    tabletImageUrl: "/images/deals/deal-2.png",
    linkUrl: "/shop?campaign=COMBO",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 16,
  },
  {
    id: "limited-offers",
    title: "Limited Offer 3 - OFFERS",
    page: "OFFERS",
    imageUrl: "/images/deals/deal-3.gif",
    mobileImageUrl: "/images/deals/deal-3.gif",
    tabletImageUrl: "/images/deals/deal-3.gif",
    linkUrl: "/shop?campaign=OFFERS",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 17,
  },
  {
    id: "limited-clearance",
    title: "Limited Offer 4 - Clearance SALE",
    page: "Clearance SALE",
    imageUrl: "/images/deals/deal-4.jpg",
    mobileImageUrl: "/images/deals/deal-4.jpg",
    tabletImageUrl: "/images/deals/deal-4.jpg",
    linkUrl: "/shop?campaign=Clearance%20SALE",
    bgColor: "#1a1a2e",
    isActive: true,
    sortOrder: 18,
  },
  {
    id: "cat-card-cosmetics",
    title: "Category Card: Cosmetics",
    page: "Category: Cosmetics",
    imageUrl: "/banners/1795248298104-1.png",
    mobileImageUrl: "/banners/1795248298104-1.png",
    tabletImageUrl: "/banners/1795248298104-1.png",
    linkUrl: "/shop?category=cosmetics",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 19,
  },
  {
    id: "cat-card-makeup",
    title: "Category Card: Makeup",
    page: "Category: Makeup",
    imageUrl: "/banners/1795246745435-8.png",
    mobileImageUrl: "/banners/1795246745435-8.png",
    tabletImageUrl: "/banners/1795246745435-8.png",
    linkUrl: "/shop?category=makeup",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 20,
  },
  {
    id: "cat-card-skin",
    title: "Category Card: Skin Care",
    page: "Category: Skin",
    imageUrl: "/banners/1795248428897-3.png",
    mobileImageUrl: "/banners/1795248428897-3.png",
    tabletImageUrl: "/banners/1795248428897-3.png",
    linkUrl: "/shop?category=skincare",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 21,
  },
  {
    id: "cat-card-hair",
    title: "Category Card: Hair Care",
    page: "Category: Hair",
    imageUrl: "/banners/1795248333712-4.png",
    mobileImageUrl: "/banners/1795248333712-4.png",
    tabletImageUrl: "/banners/1795248333712-4.png",
    linkUrl: "/shop?category=haircare",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 22,
  },
  {
    id: "cat-card-personal-care",
    title: "Category Card: Personal Care",
    page: "Category: Personal Care",
    imageUrl: "/banners/1795248447541-2.png",
    mobileImageUrl: "/banners/1795248447541-2.png",
    tabletImageUrl: "/banners/1795248447541-2.png",
    linkUrl: "/shop?category=personal-care",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 23,
  },
  {
    id: "cat-card-mom-baby",
    title: "Category Card: Mom & Baby",
    page: "Category: Mom & Baby",
    imageUrl: "/banners/1795248375067-5.png",
    mobileImageUrl: "/banners/1795248375067-5.png",
    tabletImageUrl: "/banners/1795248375067-5.png",
    linkUrl: "/shop?category=mom-baby",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 24,
  },
  {
    id: "cat-card-fragrance",
    title: "Category Card: Fragrance",
    page: "Category: Fragrance",
    imageUrl: "/banners/1795248468415-6.png",
    mobileImageUrl: "/banners/1795248468415-6.png",
    tabletImageUrl: "/banners/1795248468415-6.png",
    linkUrl: "/shop?category=fragrance",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 25,
  },
  {
    id: "cat-card-undergarments",
    title: "Category Card: Undergarments",
    page: "Category: Undergarments",
    imageUrl: "/banners/1795248459173-7.png",
    mobileImageUrl: "/banners/1795248459173-7.png",
    tabletImageUrl: "/banners/1795248459173-7.png",
    linkUrl: "/shop?category=undergarments",
    bgColor: "#ffffff",
    isActive: true,
    sortOrder: 26,
  },
  {
    id: "concern-card-acne",
    title: "Concern Card: Acne Treatment",
    page: "Concern: Acne",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare&sub=Acne%20Treatment",
    bgColor: "#ecfdf5",
    isActive: true,
    sortOrder: 28,
  },
  {
    id: "concern-card-anti-aging",
    title: "Concern Card: Anti Aging Treatment",
    page: "Concern: Anti Aging",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare&sub=Anti%20Aging",
    bgColor: "#fffbeb",
    isActive: true,
    sortOrder: 29,
  },
  {
    id: "concern-card-dandruff",
    title: "Concern Card: Dandruff Solution",
    page: "Concern: Dandruff",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=haircare&sub=Dandruff",
    bgColor: "#eff6ff",
    isActive: true,
    sortOrder: 30,
  },
  {
    id: "concern-card-dry-skin",
    title: "Concern Card: Dry Skin Treatment",
    page: "Concern: Dry Skin",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare&sub=Dry%20Skin",
    bgColor: "#fef2f2",
    isActive: true,
    sortOrder: 31,
  },
  {
    id: "concern-card-hair-fall",
    title: "Concern Card: Hair Fall Treatment",
    page: "Concern: Hair Fall",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=haircare&sub=Hair%20Fall",
    bgColor: "#faf5ff",
    isActive: true,
    sortOrder: 32,
  },
  {
    id: "concern-card-oil-control",
    title: "Concern Card: Oil Control Treatment",
    page: "Concern: Oil Control",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare",
    bgColor: "#f0fdf4",
    isActive: true,
    sortOrder: 33,
  },
  {
    id: "concern-card-pore-care",
    title: "Concern Card: Pore Care",
    page: "Concern: Pore Care",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare&sub=Pore%20Care",
    bgColor: "#f0f9ff",
    isActive: true,
    sortOrder: 34,
  },
  {
    id: "concern-card-spot-treatment",
    title: "Concern Card: Spot Treatment",
    page: "Concern: Spot Treatment",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare",
    bgColor: "#fdf4ff",
    isActive: true,
    sortOrder: 35,
  },
  {
    id: "concern-card-hair-thinning",
    title: "Concern Card: Hair Thinning Solution",
    page: "Concern: Hair Thinning",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=haircare",
    bgColor: "#fff7ed",
    isActive: true,
    sortOrder: 36,
  },
  {
    id: "concern-card-sun-burn",
    title: "Concern Card: Sun Burn Treatment",
    page: "Concern: Sun Burn",
    imageUrl: "",
    mobileImageUrl: "",
    tabletImageUrl: "",
    linkUrl: "/shop?category=skincare",
    bgColor: "#fff1f2",
    isActive: true,
    sortOrder: 37,
  },
];

// Legacy seed IDs that were superseded by canonical homepage IDs
const LEGACY_REPLACEMENTS: Record<string, string> = {
  "brand-offer-3": "brand-offer-5",
  "brand-offer-4": "brand-offer-6",
  "lto-banner-1": "limited-bogo",
  "lto-banner-2": "limited-combo",
  "lto-banner-3": "limited-offers",
  "lto-banner-4": "limited-clearance",
};

const BROKEN_SEED_PATHS: Record<string, string> = {
  "/images/brands/brand-1.png": "/images/brands/brand-offer-1.png",
  "/images/brands/brand-2.png": "/images/brands/brand-offer-2.gif",
  "/images/brands/brand-3.png": "/images/brands/brand-offer-5.png",
  "/images/brands/brand-4.png": "/images/brands/brand-offer-6.gif",
};

export async function getDeletedBannerIds(): Promise<string[]> {
  try {
    const setting = await prisma.setting.findUnique({ where: { key: "DELETED_BANNERS" } });
    if (!setting || !setting.value || setting.value === "undefined" || setting.value === "null") {
      return [];
    }
    const parsed = JSON.parse(setting.value);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function setDeletedBannerIds(ids: string[]): Promise<void> {
  const unique = Array.from(new Set(ids.filter((x) => typeof x === "string" && x.trim().length > 0)));
  await prisma.setting.upsert({
    where: { key: "DELETED_BANNERS" },
    update: { value: JSON.stringify(unique) },
    create: { id: "DELETED_BANNERS", key: "DELETED_BANNERS", value: JSON.stringify(unique) },
  });
}

let reconciledOnce = false;
let reconcilePromise: Promise<void> | null = null;

/**
 * Safely reconciles and seeds missing canonical homepage banners once per backend lifetime.
 * Never overwrites custom /uploads/ banners and never resurrects deleted banner IDs.
 */
export async function ensureCanonicalBannersOnce(): Promise<void> {
  if (reconciledOnce) return;
  if (reconcilePromise) return reconcilePromise;

  reconcilePromise = (async () => {
    try {
      const deletedIds = new Set(await getDeletedBannerIds());
      if (deletedIds.has("__ALL_CLEARED__")) {
        reconciledOnce = true;
        return;
      }

      const existingHero = await prisma.heroBanner.findMany().catch(() => []);
      if (existingHero.length === 0) {
        for (const h of CANONICAL_HERO_DEFAULTS) {
          if (!deletedIds.has(h.id)) {
            await prisma.heroBanner.upsert({
              where: { id: h.id },
              update: {},
              create: h,
            }).catch(() => {});
          }
        }
      }

      const existingPromo: any[] = await prisma.promoBanner.findMany().catch(() => []);
      const existingMap = new Map<string, any>();
      existingPromo.forEach((b: any) => {
        if (b && b.id) existingMap.set(String(b.id), b);
      });

      // Clean up legacy seed duplicates if not user-uploaded (/uploads/)
      for (const [legacyId, canonicalId] of Object.entries(LEGACY_REPLACEMENTS)) {
        const legacy = existingMap.get(legacyId);
        if (legacy && !legacy.imageUrl?.startsWith("/uploads/")) {
          await prisma.promoBanner.delete({ where: { id: legacyId } }).catch(() => {});
          existingMap.delete(legacyId);
        }
      }

      // Repair broken static seed paths on existing defaults without touching custom uploads
      for (const existing of existingMap.values()) {
        const fixedPath = BROKEN_SEED_PATHS[existing.imageUrl];
        if (fixedPath && !existing.imageUrl.startsWith("/uploads/")) {
          const frontendAsset = path.join(process.cwd(), "../frontend/public", existing.imageUrl.replace(/^\/+/, ""));
          if (!fs.existsSync(frontendAsset)) {
            await prisma.promoBanner.update({
              where: { id: existing.id },
              data: {
                imageUrl: fixedPath,
                mobileImageUrl: fixedPath,
                tabletImageUrl: fixedPath,
              },
            }).catch(() => {});
          }
        }
      }

      // Remove any duplicate hero-* rows accidentally placed in PromoBanner (HeroBanner owns hero slides)
      // Also remove deprecated cat-card-combo seed if it was never customized with /uploads/
      for (const existing of existingMap.values()) {
        if (existing.id.startsWith("hero-") || existing.page === "Hero Slides") {
          await prisma.promoBanner.delete({ where: { id: existing.id } }).catch(() => {});
          existingMap.delete(existing.id);
        } else if (existing.id === "cat-card-combo" && !existing.imageUrl?.startsWith("/uploads/")) {
          await prisma.promoBanner.delete({ where: { id: existing.id } }).catch(() => {});
          existingMap.delete(existing.id);
        }
      }

      // Seed missing canonical homepage banner slots (respecting deletedIds)
      for (const def of CANONICAL_PROMO_BANNERS) {
        if (!existingMap.has(def.id) && !deletedIds.has(def.id)) {
          await prisma.promoBanner.create({
            data: def,
          }).catch(() => {});
        }
      }

      reconciledOnce = true;
    } catch (err) {
      console.warn("[CanonicalBanners] Reconcile note:", err);
    } finally {
      reconcilePromise = null;
    }
  })();

  return reconcilePromise;
}
