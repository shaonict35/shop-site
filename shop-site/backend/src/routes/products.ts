import { emitStorefrontUpdate } from "../utils/socketSync";
import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import jwt from "jsonwebtoken";
import db, { invalidatePrismaCache } from "../firebase";
import prisma from "../prisma";
import { authenticateJWT, requireRole, requirePermission, isTokenRevoked } from "../middleware/auth";
import { deleteUploadedFile } from "../utils/file-cleanup";
import { uploadCategoryImage, uploadBrandingImage, uploadProductImage } from "../config/multer";
import { getJwtSecret } from "../config/jwt";
import { isStaffRole } from "../config/rbac";
import {
  enrichProductVariantsWithMeta,
  loadVariantMetaRegistry,
  saveProductVariantsMetadata,
} from "../config/variantMeta";
import {
  deleteProductExtraMeta,
  enrichProductWithExtraMeta,
  loadProductMetaRegistry,
  saveProductExtraMeta,
} from "../config/productMeta";
import { recordAuditLog } from "../utils/auditLogger";

export async function resolveMultipleCategories(
  rawIds: any,
  primaryCatId?: string,
  primarySubId?: string
): Promise<{ categoryIds: string[]; categories: Array<{ id: string; name: string; slug: string }> }> {
  const inputList: string[] = Array.isArray(rawIds)
    ? rawIds.map((x) => String(x || "").trim()).filter(Boolean)
    : typeof rawIds === "string" && rawIds.trim()
    ? rawIds.split(",").map((x) => x.trim()).filter(Boolean)
    : [];
  if (primaryCatId && !inputList.includes(String(primaryCatId))) {
    inputList.unshift(String(primaryCatId));
  }
  const uniqueInputs = Array.from(new Set(inputList));
  const resolvedList: Array<{ id: string; name: string; slug: string }> = [];
  const resolvedIds: string[] = [];

  for (const cid of uniqueInputs) {
    const r = await resolveCategory(cid, cid === primaryCatId ? primarySubId : undefined);
    const idFinal = String(r.categoryId || cid);
    if (!resolvedIds.includes(idFinal)) {
      resolvedIds.push(idFinal);
      resolvedList.push({
        id: idFinal,
        name: String(r.category?.name || cid),
        slug: String(r.category?.slug || generateSlug(r.category?.name || cid)),
      });
    }
  }
  return { categoryIds: resolvedIds, categories: resolvedList };
}

const router = Router();

// Security Helper: Check if requesting client is an authenticated staff member
export function isStaffUser(req: Request): boolean {
  try {
    let authHeader = req.headers.authorization;
    if (!authHeader && req.headers["x-access-token"]) {
      authHeader = `Bearer ${req.headers["x-access-token"]}`;
    }
    if (!authHeader && typeof req.query?.token === "string") {
      authHeader = `Bearer ${req.query.token}`;
    }
    if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
    const token = authHeader.split(" ")[1];
    if (!token || token === "null" || token === "undefined") return false;
    if (typeof isTokenRevoked === "function" && isTokenRevoked(token)) return false;
    const decoded: any = jwt.verify(token, getJwtSecret());
    if (!decoded || !decoded.role) return false;
    return isStaffRole(decoded.role);
  } catch (_) {
    return false;
  }
}

// Security Helper: Strip costPrice from product and variants for public consumers
export function sanitizeProductForPublic(product: any, allowCostPrice: boolean = false): any {
  if (!product || typeof product !== "object") return product;
  if (allowCostPrice) return product;

  const clone = { ...product };
  delete clone.costPrice;

  if (Array.isArray(clone.variants)) {
    clone.variants = clone.variants.map((v: any) => {
      if (!v || typeof v !== "object") return v;
      const vClone = { ...v };
      delete vClone.costPrice;
      return vClone;
    });
  }

  return clone;
}

// Helper to decode Base64 data URIs and save directly to backend/uploads/<subfolder>
function saveBase64Image(dataUri: string, subfolder: string, prefix: string): string {
  if (!dataUri || typeof dataUri !== "string" || !dataUri.startsWith("data:image/")) return dataUri;
  try {
    const matches = dataUri.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) return dataUri;
    const rawExt = matches[1].toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
    const ext = rawExt.split("+")[0] || "png";
    const buffer = Buffer.from(matches[2], "base64");
    const filename = `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e9)}.${ext}`;
    const targetDir = path.join(process.cwd(), "uploads", subfolder);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    fs.writeFileSync(path.join(targetDir, filename), buffer);
    return `/uploads/${subfolder}/${filename}`;
  } catch (err) {
    console.error(`[saveBase64Image] Failed to decode image for ${subfolder}:`, err);
    return dataUri;
  }
}

// Memory cache for products queries to maximize performance
export const productsCache = new Map<string, { data: any; expiry: number }>();
export const productDetailsCache = new Map<string, { data: any; expiry: number }>();
export const categoriesCache = { data: null as any, expiry: 0 };
export const brandsCache = { data: null as any, expiry: 0 };

export const clearProductsCache = () => {
  productsCache.clear();
  productDetailsCache.clear();
  categoriesCache.data = null;
  brandsCache.data = null;
};
const CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes fast high-speed cache

export function generateSlug(text: string): string {
  if (!text) return "";
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Master Preloaded Store Categories Hierarchy
export const MASTER_CATEGORIES_DATA = [
  {
    id: "cat-makeup",
    name: "Makeup",
    slug: "makeup",
    subCategories: [
      { id: "sub-mu-1", name: "Face Primer", slug: "face-primer" },
      { id: "sub-mu-2", name: "Foundation", slug: "foundation" },
      { id: "sub-mu-3", name: "Concealer", slug: "concealer" },
      { id: "sub-mu-4", name: "Compact Powder", slug: "compact-powder" },
      { id: "sub-mu-5", name: "Loose Powder & Contour", slug: "loose-powder-contour" },
      { id: "sub-mu-6", name: "Blush & Highlighter", slug: "blush-highlighter" },
      { id: "sub-mu-7", name: "Lipstick", slug: "lipstick" },
      { id: "sub-mu-8", name: "Liquid Lipstick", slug: "liquid-lipstick" },
      { id: "sub-mu-9", name: "Lip Balm & Gloss", slug: "lip-balm-gloss" },
      { id: "sub-mu-10", name: "Kajal & Eyeliner", slug: "kajal-eyeliner" },
      { id: "sub-mu-11", name: "Mascara", slug: "mascara" },
      { id: "sub-mu-12", name: "Eye Shadow", slug: "eye-shadow" },
      { id: "sub-mu-13", name: "Nail Polish", slug: "nail-polish" },
      { id: "sub-mu-14", name: "Makeup Remover", slug: "makeup-remover" },
      { id: "sub-mu-15", name: "Brushes & Tools", slug: "brushes-tools" }
    ]
  },
  {
    id: "cat-skin",
    name: "Skin Care",
    slug: "skincare",
    subCategories: [
      { id: "sub-sk-1", name: "Face Wash", slug: "face-wash" },
      { id: "sub-sk-2", name: "Cleansing Balm & Oil", slug: "cleansing-balm-oil" },
      { id: "sub-sk-3", name: "Face Serum", slug: "face-serum" },
      { id: "sub-sk-4", name: "Face Toner & Mist", slug: "face-toner-mist" },
      { id: "sub-sk-5", name: "Sunscreen", slug: "sunscreen" },
      { id: "sub-sk-6", name: "Day Cream", slug: "day-cream" },
      { id: "sub-sk-7", name: "Night Cream", slug: "night-cream" },
      { id: "sub-sk-8", name: "Body Lotion", slug: "body-lotion" },
      { id: "sub-sk-9", name: "Sheet Mask", slug: "sheet-mask" },
      { id: "sub-sk-10", name: "Acne Treatment", slug: "acne-treatment" },
      { id: "sub-sk-11", name: "Eye Cream", slug: "eye-cream" }
    ]
  },
  {
    id: "cat-hair",
    name: "Hair Care",
    slug: "haircare",
    subCategories: [
      { id: "sub-hr-1", name: "Shampoo", slug: "shampoo" },
      { id: "sub-hr-2", name: "Conditioner", slug: "conditioner" },
      { id: "sub-hr-3", name: "Hair Oil", slug: "hair-oil" },
      { id: "sub-hr-4", name: "Hair Serum", slug: "hair-serum" },
      { id: "sub-hr-5", name: "Hair Mask", slug: "hair-mask" },
      { id: "sub-hr-6", name: "Hair Fall Defense", slug: "hair-fall-defense" },
      { id: "sub-hr-7", name: "Dandruff Solution", slug: "dandruff-solution" }
    ]
  },
  {
    id: "cat-personal",
    name: "Personal Care",
    slug: "personal-care",
    subCategories: [
      { id: "sub-pc-1", name: "Body Wash", slug: "body-wash" },
      { id: "sub-pc-2", name: "Shower Gel", slug: "shower-gel" },
      { id: "sub-pc-3", name: "Deodorant & Roll-on", slug: "deodorant-roll-on" },
      { id: "sub-pc-4", name: "Body Mist", slug: "body-mist" },
      { id: "sub-pc-5", name: "Hand & Foot Care", slug: "hand-foot-care" },
      { id: "sub-pc-6", name: "Feminine Hygiene", slug: "feminine-hygiene" }
    ]
  },
  {
    id: "cat-mom-baby",
    name: "Mom & Baby",
    slug: "mom-baby",
    subCategories: [
      { id: "sub-mb-1", name: "Baby Lotion", slug: "baby-lotion" },
      { id: "sub-mb-2", name: "Baby Wash & Shampoo", slug: "baby-wash-shampoo" },
      { id: "sub-mb-3", name: "Baby Oil", slug: "baby-oil" },
      { id: "sub-mb-4", name: "Diapers & Wipes", slug: "diapers-wipes" },
      { id: "sub-mb-5", name: "Stretch Mark Cream", slug: "stretch-mark-cream" }
    ]
  },
  {
    id: "cat-fragrance",
    name: "Fragrance",
    slug: "fragrance",
    subCategories: [
      { id: "sub-fr-1", name: "Womens Perfume", slug: "womens-perfume" },
      { id: "sub-fr-2", name: "Mens Cologne", slug: "mens-cologne" },
      { id: "sub-fr-3", name: "Body Mist", slug: "body-mist" },
      { id: "sub-fr-4", name: "Attar & Oud", slug: "attar-oud" }
    ]
  },
  {
    id: "cat-undergarments",
    name: "Undergarments",
    slug: "undergarments",
    subCategories: [
      { id: "sub-ug-1", name: "Bras", slug: "bras" },
      { id: "sub-ug-2", name: "Panties", slug: "panties" },
      { id: "sub-ug-3", name: "Shapewear", slug: "shapewear" }
    ]
  },
  {
    id: "cat-combo",
    name: "Combo Deals",
    slug: "combo",
    subCategories: [
      { id: "sub-cb-1", name: "Skin Combos", slug: "skin-combos" },
      { id: "sub-cb-2", name: "Makeup Combos", slug: "makeup-combos" },
      { id: "sub-cb-3", name: "Hair Combos", slug: "hair-combos" }
    ]
  },
  {
    id: "cat-clearance",
    name: "Clearance Sale",
    slug: "clearance-sale",
    subCategories: [
      { id: "sub-cs-1", name: "Makeup Deals", slug: "makeup-deals" },
      { id: "sub-cs-2", name: "Skincare Deals", slug: "skincare-deals" },
      { id: "sub-cs-3", name: "Haircare Deals", slug: "haircare-deals" }
    ]
  }
];

export const MASTER_BRANDS_DATA = [
  { id: "brand-the-ordinary", name: "The Ordinary", slug: "the-ordinary" },
  { id: "brand-cerave", name: "CeraVe", slug: "cerave" },
  { id: "brand-cosrx", name: "COSRX", slug: "cosrx" },
  { id: "brand-beauty-of-joseon", name: "Beauty of Joseon", slug: "beauty-of-joseon" },
  { id: "brand-la-roche-posay", name: "La Roche-Posay", slug: "la-roche-posay" },
  { id: "brand-loreal", name: "L'Oreal Paris", slug: "loreal-paris" },
  { id: "brand-neutrogena", name: "Neutrogena", slug: "neutrogena" },
  { id: "brand-innisfree", name: "Innisfree", slug: "innisfree" },
  { id: "brand-axis-y", name: "AXIS-Y", slug: "axis-y" },
  { id: "brand-some-by-mi", name: "Some By Mi", slug: "some-by-mi" },
  { id: "brand-garnier", name: "Garnier", slug: "garnier" },
  { id: "brand-nivea", name: "Nivea", slug: "nivea" },
  { id: "brand-dove", name: "Dove", slug: "dove" },
  { id: "brand-simple", name: "Simple", slug: "simple" },
  { id: "brand-nirvana", name: "Nirvana Color", slug: "nirvana-color" },
  { id: "brand-mac", name: "MAC", slug: "mac" },
  { id: "brand-maybelline", name: "Maybelline", slug: "maybelline" }
];

export async function resolveCategory(catIdentifier?: string, subIdentifier?: string) {
  if (!catIdentifier && !subIdentifier) {
    return {
      categoryId: "cat-skin",
      subcategoryId: null,
      category: { id: "cat-skin", name: "Skin Care", displayName: "Skin Care", slug: "skincare" },
      subcategory: null
    };
  }

  const target = String(catIdentifier || subIdentifier || "").trim();
  const targetLower = target.toLowerCase();

  // 1. Search in MASTER_CATEGORIES_DATA
  for (const parent of MASTER_CATEGORIES_DATA) {
    // Check if target is this parent
    if (parent.id.toLowerCase() === targetLower || parent.name.toLowerCase() === targetLower || parent.slug.toLowerCase() === targetLower) {
      if (subIdentifier) {
        const subLower = String(subIdentifier).toLowerCase().trim();
        const foundSub = parent.subCategories.find(s => s.id.toLowerCase() === subLower || s.name.toLowerCase() === subLower || s.slug.toLowerCase() === subLower);
        if (foundSub) {
          return {
            categoryId: parent.id,
            subcategoryId: foundSub.id,
            category: {
              id: foundSub.id,
              name: `${parent.name} › ${foundSub.name}`,
              displayName: `${parent.name} › ${foundSub.name}`,
              slug: parent.slug,
              parentId: parent.id,
              parentName: parent.name,
              parent: { id: parent.id, name: parent.name, slug: parent.slug },
              subCategory: foundSub
            },
            subcategory: foundSub
          };
        }
      }
      return {
        categoryId: parent.id,
        subcategoryId: null,
        category: {
          id: parent.id,
          name: parent.name,
          displayName: parent.name,
          slug: parent.slug,
          parentId: null,
          parent: { id: parent.id, name: parent.name, slug: parent.slug }
        },
        subcategory: null
      };
    }

    // Check if target matches one of the subcategories in this parent
    const foundSub = parent.subCategories.find(s =>
      s.id.toLowerCase() === targetLower ||
      s.name.toLowerCase() === targetLower ||
      s.slug.toLowerCase() === targetLower ||
      targetLower.includes(s.name.toLowerCase()) ||
      s.name.toLowerCase().includes(targetLower)
    );
    if (foundSub) {
      return {
        categoryId: parent.id,
        subcategoryId: foundSub.id,
        category: {
          id: foundSub.id,
          name: `${parent.name} › ${foundSub.name}`,
          displayName: `${parent.name} › ${foundSub.name}`,
          slug: parent.slug,
          parentId: parent.id,
          parentName: parent.name,
          parent: { id: parent.id, name: parent.name, slug: parent.slug },
          subCategory: foundSub
        },
        subcategory: foundSub
      };
    }
  }

  // 2. Check Firestore "categories" collection
  try {
    const docRef = db.collection("categories").doc(target);
    const snap = await docRef.get();
    if (snap.exists) {
      const data = snap.data() as any;
      if (data.parentId) {
        const parentDoc = await db.collection("categories").doc(data.parentId).get();
        const parentData = parentDoc.exists ? (parentDoc.data() as any) : null;
        const parentName = parentData?.name || "Category";
        return {
          categoryId: data.parentId,
          subcategoryId: snap.id,
          category: {
            id: snap.id,
            name: `${parentName} › ${data.name}`,
            displayName: `${parentName} › ${data.name}`,
            slug: data.slug || generateSlug(data.name || snap.id),
            parentId: data.parentId,
            parentName,
            parent: parentData ? { id: parentDoc.id, ...parentData } : null,
            subCategory: { id: snap.id, ...data }
          },
          subcategory: { id: snap.id, ...data }
        };
      }
      return {
        categoryId: snap.id,
        subcategoryId: null,
        category: { id: snap.id, ...data, name: data.name || snap.id, slug: data.slug || generateSlug(data.name || snap.id) },
        subcategory: null
      };
    }

    // Query Firestore categories by slug or name
    const allCategoriesSnap = await db.collection("categories").get();
    let foundFirestore: any = null;
    allCategoriesSnap.forEach(d => {
      const dData = d.data() as any;
      if (d.id.toLowerCase() === targetLower || (dData.slug && dData.slug.toLowerCase() === targetLower) || (dData.name && dData.name.toLowerCase() === targetLower)) {
        foundFirestore = { id: d.id, ...dData };
      }
    });
    if (foundFirestore) {
      if (foundFirestore.parentId) {
        const pDoc = await db.collection("categories").doc(foundFirestore.parentId).get();
        const pData = pDoc.exists ? (pDoc.data() as any) : null;
        const pName = pData?.name || "Category";
        return {
          categoryId: foundFirestore.parentId,
          subcategoryId: foundFirestore.id,
          category: {
            id: foundFirestore.id,
            name: `${pName} › ${foundFirestore.name}`,
            displayName: `${pName} › ${foundFirestore.name}`,
            slug: foundFirestore.slug || generateSlug(foundFirestore.name),
            parentId: foundFirestore.parentId,
            parentName: pName,
            parent: pData ? { id: pDoc.id, ...pData } : null,
            subCategory: foundFirestore
          },
          subcategory: foundFirestore
        };
      }
      return {
        categoryId: foundFirestore.id,
        subcategoryId: null,
        category: foundFirestore,
        subcategory: null
      };
    }
  } catch (err) {
    console.warn("Firestore category lookup error:", err);
  }

  // 3. Fallback: Format clean display name
  const cleanName = target.replace(/^cat-|^sub-/, "").replace(/[-_]+/g, " ");
  const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
  return {
    categoryId: target,
    subcategoryId: null,
    category: {
      id: target,
      name: formattedName,
      displayName: formattedName,
      slug: generateSlug(formattedName)
    },
    subcategory: null
  };
}

export async function resolveBrand(brandIdentifier?: string) {
  if (!brandIdentifier) {
    return {
      brandId: "brand-cerave",
      brand: { id: "brand-cerave", name: "CeraVe", slug: "cerave" }
    };
  }

  const target = String(brandIdentifier).trim();
  const targetLower = target.toLowerCase();

  // 1. Check MASTER_BRANDS_DATA
  const foundMaster = MASTER_BRANDS_DATA.find(b =>
    b.id.toLowerCase() === targetLower ||
    b.name.toLowerCase() === targetLower ||
    b.slug.toLowerCase() === targetLower
  );
  if (foundMaster) {
    return {
      brandId: foundMaster.id,
      brand: { id: foundMaster.id, name: foundMaster.name, slug: foundMaster.slug }
    };
  }

  // 2. Check Firestore "brands" collection
  try {
    const docRef = db.collection("brands").doc(target);
    const snap = await docRef.get();
    if (snap.exists) {
      const data = snap.data() as any;
      return {
        brandId: snap.id,
        brand: { id: snap.id, ...data, name: data.name || snap.id, slug: data.slug || generateSlug(data.name || snap.id) }
      };
    }

    const allBrandsSnap = await db.collection("brands").get();
    let foundFirestore: any = null;
    allBrandsSnap.forEach(d => {
      const dData = d.data() as any;
      if (d.id.toLowerCase() === targetLower || (dData.slug && dData.slug.toLowerCase() === targetLower) || (dData.name && dData.name.toLowerCase() === targetLower)) {
        foundFirestore = { id: d.id, ...dData };
      }
    });
    if (foundFirestore) {
      return {
        brandId: foundFirestore.id,
        brand: foundFirestore
      };
    }
  } catch (err) {
    console.warn("Firestore brand lookup error:", err);
  }

  // 3. Fallback
  const cleanName = target.replace(/^brand-/, "").replace(/[-_]+/g, " ");
  const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
  return {
    brandId: target,
    brand: { id: target, name: formattedName, slug: generateSlug(formattedName) }
  };
}

// GET /api/categories
router.get("/categories", async (req: Request, res: Response) => {
  try {
    const isBypass = req.query.bypass === "true" || req.query.t;
    if (!isBypass && categoriesCache.data && categoriesCache.expiry > Date.now()) {
      return res.json(categoriesCache.data);
    }

    const snapshot = await db.collection("categories").get();
    const categoriesList: any[] = [];
    snapshot.forEach(doc => {
      const data = doc.data() as any;
      categoriesList.push({ 
        id: doc.id, 
        ...data,
        slug: data?.slug || generateSlug(data?.name || doc.id)
      });
    });

    const parents = categoriesList.filter(c => !c.parentId);
    const subCategories = categoriesList.filter(c => c.parentId);

    let result = parents.map(parent => ({
      ...parent,
      subCategories: subCategories.filter(sub => sub.parentId === parent.id)
    }));

    // If Firestore has no categories or missing master categories, merge with MASTER_CATEGORIES_DATA
    if (result.length === 0) {
      result = MASTER_CATEGORIES_DATA;
    } else {
      MASTER_CATEGORIES_DATA.forEach(mc => {
        if (!result.some(r => r.id === mc.id || r.slug === mc.slug || r.name.toLowerCase() === mc.name.toLowerCase())) {
          result.push(mc);
        }
      });
    }

    if (!isBypass) {
      categoriesCache.data = result;
      categoriesCache.expiry = Date.now() + CACHE_DURATION_MS;
    }
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/categories/upload-image (Admin only)
const handleCategoryUpload = (req: any, res: any) => {
  if (!req.file) return res.status(400).json({ error: "No image file provided" });
  const url = `/uploads/categories/${req.file.filename}`;
  res.json({ success: true, url, filename: req.file.filename });
};
router.post("/categories/upload-image", authenticateJWT as any, requirePermission("categories.manage") as any, uploadCategoryImage.single("image"), handleCategoryUpload);
router.post("/admin/categories/upload-image", authenticateJWT as any, requirePermission("categories.manage") as any, uploadCategoryImage.single("image"), handleCategoryUpload);

// POST /api/categories (Admin only - Create/Update category or subcategory)
router.post("/categories", authenticateJWT as any, requirePermission("categories.manage") as any, async (req: any, res: any) => {
  try {
    const { id, name, parentId, imageUrl } = req.body || {};
    const cleanName = String(name || "").trim();
    if (!cleanName) {
      return res.status(400).json({ error: "Category name is required" });
    }

    const cleanSlug = generateSlug(cleanName);
    const normalizedParentId = parentId && String(parentId).trim() ? String(parentId).trim() : null;

    if (!id) {
      const existingByName = await prisma.category.findFirst({ where: { name: cleanName } }).catch(() => null);
      if (existingByName) {
        return res.status(400).json({ error: `Category "${cleanName}" already exists.` });
      }
      const allCats = await prisma.category.findMany().catch(() => []);
      const ciDup = allCats.find((c: any) => String(c.name || "").trim().toLowerCase() === cleanName.toLowerCase());
      if (ciDup) {
        return res.status(400).json({ error: `Category "${cleanName}" already exists.` });
      }
    }

    const docId = (id && String(id).trim()) || db.collection("categories").doc().id;
    const docRef = db.collection("categories").doc(docId);
    const existingSnap = await docRef.get();
    const existing = existingSnap.exists ? existingSnap.data() : {};

    // Convert base64 to file on disk if needed
    let finalImageUrl = imageUrl ? saveBase64Image(imageUrl, "categories", "cat") : (existing.imageUrl || "");
    if (existing.imageUrl && finalImageUrl && existing.imageUrl !== finalImageUrl) {
      deleteUploadedFile(existing.imageUrl);
    }

    const data = {
      id: docId,
      name: cleanName,
      slug: cleanSlug,
      parentId: normalizedParentId,
      imageUrl: finalImageUrl,
      updatedAt: new Date().toISOString()
    };
    await docRef.set(data, { merge: true });

    // Sync permanently with Prisma
    await prisma.category.upsert({
      where: { id: docId },
      create: { id: docId, name: cleanName, imageUrl: finalImageUrl || null, parentId: data.parentId },
      update: { name: cleanName, imageUrl: finalImageUrl || null, parentId: data.parentId }
    }).catch(async () => {
      await prisma.category.update({ where: { name: cleanName }, data: { imageUrl: finalImageUrl || null, parentId: data.parentId } }).catch(() => null);
    });

    invalidatePrismaCache("categories");
    categoriesCache.data = null;
    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "categories", id: docId });
        io.emit("data_sync", { type: "categories", id: docId });
      }
    } catch (_) {}
    emitStorefrontUpdate(req, "categories", { action: "create", id: docId });
    res.json({ message: "Category saved successfully", category: data });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/categories/:id (Admin only - Update category)
router.put("/categories/:id", authenticateJWT as any, requirePermission("categories.manage") as any, async (req: any, res: any) => {
  try {
    const { name, parentId, imageUrl } = req.body || {};
    const docId = req.params.id;
    const docRef = db.collection("categories").doc(docId);
    const existingSnap = await docRef.get();
    const existing = existingSnap.exists ? existingSnap.data() : {};
    const cleanName = name || existing.name;

    let finalImageUrl = imageUrl !== undefined ? (imageUrl ? saveBase64Image(imageUrl, "categories", "cat") : "") : (existing.imageUrl || "");
    if (existing.imageUrl && finalImageUrl && existing.imageUrl !== finalImageUrl) {
      deleteUploadedFile(existing.imageUrl);
    }

    const data = {
      ...existing,
      id: docId,
      name: cleanName,
      slug: cleanName ? generateSlug(cleanName) : existing.slug,
      parentId: parentId !== undefined ? parentId : (existing.parentId || null),
      imageUrl: finalImageUrl,
      updatedAt: new Date().toISOString()
    };
    await docRef.set(data, { merge: true });

    // Sync permanently with Prisma
    try {
      await prisma.category.upsert({
        where: { id: docId },
        create: { id: docId, name: cleanName, imageUrl: finalImageUrl || null, parentId: data.parentId },
        update: { name: cleanName, imageUrl: finalImageUrl || null, parentId: data.parentId }
      }).catch(async () => {
        await prisma.category.update({ where: { name: cleanName }, data: { imageUrl: finalImageUrl || null, parentId: data.parentId } }).catch(() => null);
      });
    } catch (_) {}

    invalidatePrismaCache("categories");
    categoriesCache.data = null;
    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "categories", id: docId });
        io.emit("data_sync", { type: "categories", id: docId });
      }
    } catch (_) {}
    emitStorefrontUpdate(req, "categories", { action: "update", id: docId });
    res.json({ message: "Category updated successfully", category: data });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/categories/:id (Admin only)
router.delete("/categories/:id", authenticateJWT as any, requirePermission("categories.manage") as any, async (req: any, res: any) => {
  try {
    const { id } = req.params;
    const snap = await db.collection("categories").doc(id).get().catch(() => null);
    if (snap && snap.exists) {
      deleteUploadedFile(snap.data()?.imageUrl);
    }
    await db.collection("categories").doc(id).delete();
    try {
      await prisma.category.delete({ where: { id } }).catch(() => null);
    } catch (_) {}
    invalidatePrismaCache("categories");
    categoriesCache.data = null;
    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "categories", id });
        io.emit("data_sync", { type: "categories", id });
      }
    } catch (_) {}
    emitStorefrontUpdate(req, "categories", { action: "delete", id });
    res.json({ message: "Category deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/categories/bulk-delete (Admin only)
const bulkDeleteCategoriesHandler = async (req: any, res: any) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: "Please provide an array of category IDs to delete" });
    }

    let count = 0;
    for (const id of ids) {
      try {
        const snap = await db.collection("categories").doc(id).get().catch(() => null);
        if (snap && snap.exists) {
          deleteUploadedFile(snap.data()?.imageUrl);
        }
        await db.collection("categories").doc(id).delete().catch(() => null);
        try {
          await prisma.category.delete({ where: { id } }).catch(() => null);
        } catch (_) {}
        count++;
      } catch (e) {
        console.warn(`Failed to delete category ${id}:`, e);
      }
    }

    categoriesCache.data = null;
    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "categories", action: "bulk-delete", count });
        io.emit("data_sync", { type: "categories", action: "bulk-delete", count });
      }
    } catch (_) {}

    res.json({ success: true, message: `Successfully deleted ${count} category(ies)`, count });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

router.post("/categories/bulk-delete", authenticateJWT as any, requirePermission("categories.manage") as any, bulkDeleteCategoriesHandler);
router.post("/admin/categories/bulk-delete", authenticateJWT as any, requirePermission("categories.manage") as any, bulkDeleteCategoriesHandler);

// GET /api/brands
router.get("/brands", async (req: Request, res: Response) => {
  try {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    const isBypass = req.query.bypass === "true" || req.query.t;
    if (!isBypass && brandsCache.data && brandsCache.expiry > Date.now()) {
      return res.json(brandsCache.data);
    }

    const snapshot = await db.collection("brands").get();
    let productCountMap: Record<string, number> = {};
    try {
      const activeProds = await prisma.product.findMany({
        where: { status: "Active" },
        select: { brandId: true }
      });
      for (const row of activeProds) {
        if (row.brandId) productCountMap[row.brandId] = (productCountMap[row.brandId] || 0) + 1;
      }
    } catch (_) {}

    const brandsList: any[] = [];
    const seenKeys = new Set<string>();
    const addUniqueBrand = (b: any) => {
      if (!b || !b.name) return;
      const nKey = `n:${String(b.name).trim().toLowerCase()}`;
      const idKey = b.id ? `id:${String(b.id).trim().toLowerCase()}` : "";
      if (seenKeys.has(nKey) || (idKey && seenKeys.has(idKey))) return;
      seenKeys.add(nKey);
      if (idKey) seenKeys.add(idKey);
      brandsList.push(b);
    };

    snapshot.forEach(doc => {
      const bData = doc.data() as any;
      const rawLogo = bData?.logoUrl;
      const cleanLogo = rawLogo && typeof rawLogo === "string" && !rawLogo.includes("clearbit.com") ? rawLogo : null;
      addUniqueBrand({
        id: doc.id,
        ...bData,
        logoUrl: cleanLogo,
        slug: bData?.slug || generateSlug(bData?.name || doc.id),
        productCount: productCountMap[doc.id] ?? 0
      });
    });

    // Always merge Prisma Brand rows too (so SQLite/MySQL-added brands never go missing)
    try {
      const prismaBrands = await prisma.brand.findMany({ orderBy: { name: "asc" } });
      prismaBrands.forEach(b => {
        addUniqueBrand({
          id: b.id,
          name: b.name,
          slug: generateSlug(b.name),
          logoUrl: b.logoUrl || "/placeholder-product.svg",
          originCountry: "International",
          isTopBrand: b.isTopBrand,
          productCount: productCountMap[b.id] ?? 0
        });
      });
    } catch (_) {}

    MASTER_BRANDS_DATA.forEach((mb: any) => {
      addUniqueBrand({ ...mb, productCount: productCountMap[mb.id] ?? 0 });
    });

    brandsList.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

    if (!isBypass) {
      brandsCache.data = brandsList;
      brandsCache.expiry = Date.now() + CACHE_DURATION_MS;
    }
    res.json(brandsList);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/brands/upload-image (Admin only)
const handleBrandUpload = (req: any, res: any) => {
  if (!req.file) return res.status(400).json({ error: "No image file provided" });
  const url = `/uploads/branding/${req.file.filename}`;
  res.json({ success: true, url, filename: req.file.filename });
};
router.post("/brands/upload-image", authenticateJWT as any, requirePermission("categories.manage") as any, uploadBrandingImage.single("image"), handleBrandUpload);
router.post("/admin/brands/upload-image", authenticateJWT as any, requirePermission("categories.manage") as any, uploadBrandingImage.single("image"), handleBrandUpload);

// POST /api/brands (Admin only - Add/Update Brand)
router.post("/brands", authenticateJWT as any, requirePermission("categories.manage") as any, async (req: any, res: any) => {
  try {
    const { id, name, logoUrl, originCountry } = req.body || {};
    if (!name) return res.status(400).json({ error: "Brand name is required" });
    const cleanSlug = generateSlug(name);
    const docId = id || cleanSlug;
    const docRef = db.collection("brands").doc(docId);
    const existingDoc = await docRef.get();
    const existingData = existingDoc.exists ? existingDoc.data() : {};

    let finalLogoUrl = logoUrl ? saveBase64Image(logoUrl, "branding", "brand") : (existingData?.logoUrl || "/placeholder-product.svg");
    if (existingData?.logoUrl && finalLogoUrl && existingData.logoUrl !== finalLogoUrl && !existingData.logoUrl.includes("placeholder")) {
      deleteUploadedFile(existingData.logoUrl);
    }
    
    const data = {
      ...existingData,
      id: docId,
      name,
      slug: cleanSlug,
      originCountry: originCountry !== undefined ? originCountry : (existingData?.originCountry || "International"),
      logoUrl: finalLogoUrl,
      updatedAt: new Date().toISOString()
    };
    await docRef.set(data, { merge: true });

    // Sync permanently with Prisma
    try {
      await prisma.brand.upsert({
        where: { id: docId },
        create: { id: docId, name, slug: cleanSlug, logoUrl: finalLogoUrl, originCountry: data.originCountry },
        update: { name, slug: cleanSlug, logoUrl: finalLogoUrl, originCountry: data.originCountry }
      }).catch(async () => {
        await prisma.brand.update({ where: { name }, data: { logoUrl: finalLogoUrl, originCountry: data.originCountry } }).catch(() => null);
      });
    } catch (_) {}

    brandsCache.data = null;
    invalidatePrismaCache("brands");
    emitStorefrontUpdate(req, "brands", { id: docId });
    res.json({ message: "Brand saved successfully", brand: data });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/brands/:id (Admin only)
router.delete("/brands/:id", authenticateJWT as any, requirePermission("categories.manage") as any, async (req: any, res: any) => {
  try {
    const { id } = req.params;
    const snap = await db.collection("brands").doc(id).get().catch(() => null);
    if (snap && snap.exists) {
      deleteUploadedFile(snap.data()?.logoUrl);
    }
    await db.collection("brands").doc(id).delete();
    try {
      await prisma.brand.delete({ where: { id } }).catch(() => null);
    } catch (_) {}
    brandsCache.data = null;
    invalidatePrismaCache("brands");
    emitStorefrontUpdate(req, "brands", { action: "delete", id });
    res.json({ message: "Brand deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/brands/bulk-delete (Admin only)
const bulkDeleteBrandsHandler = async (req: any, res: any) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: "Please provide an array of brand IDs to delete" });
    }

    let count = 0;
    for (const id of ids) {
      try {
        const snap = await db.collection("brands").doc(id).get().catch(() => null);
        if (snap && snap.exists) {
          deleteUploadedFile(snap.data()?.logoUrl);
        }
        await db.collection("brands").doc(id).delete().catch(() => null);
        try {
          await prisma.brand.delete({ where: { id } }).catch(() => null);
        } catch (_) {}
        count++;
      } catch (e) {
        console.warn(`Failed to delete brand ${id}:`, e);
      }
    }

    brandsCache.data = null;
    invalidatePrismaCache("brands");

    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "brands", action: "bulk-delete", count });
        io.emit("data_sync", { type: "brands", action: "bulk-delete", count });
      }
    } catch (_) {}

    res.json({ success: true, message: `Successfully deleted ${count} brand(s)`, count });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
};

router.post("/brands/bulk-delete", authenticateJWT as any, requirePermission("categories.manage") as any, bulkDeleteBrandsHandler);
router.post("/admin/brands/bulk-delete", authenticateJWT as any, requirePermission("categories.manage") as any, bulkDeleteBrandsHandler);

function resolveFullUrl(req: Request, url?: string | null): string {
  if (!url || typeof url !== "string") return "/placeholder-product.svg";
  const clean = url.trim();
  if (clean.startsWith("http://") || clean.startsWith("https://") || clean.startsWith("data:")) return clean;
  const pathPart = clean.startsWith("/") ? clean : `/${clean}`;
  const host = req.get("host") || "localhost:5000";
  const proto = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
  return `${proto}://${host}${pathPart}`;
}

// GET /api/products and /api/admin/products
const getProductsHandler = async (req: Request, res: Response) => {
  try {
    const isStaff = isStaffUser(req);
    const isBypass = req.query.bypass === "true" || req.query.t !== undefined || req.headers["cache-control"]?.includes("no-cache") || req.path.includes("/admin");
    const cacheKey = JSON.stringify({ ...req.query, _isStaff: isStaff });
    if (!isBypass) {
      const cached = productsCache.get(cacheKey);
      if (cached && cached.expiry > Date.now()) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
        return res.json(cached.data);
      }
    }

    const { category, categoryName, brand, campaign, search, minPrice, maxPrice, sort, ids, all, includeAll, showAll: showAllParam, limit, page } = req.query;

    const snapshot = await db.collection("products").get();
    let productsList: any[] = [];
    const showAll = all === "true" || includeAll === "true" || (showAllParam === "true" && isStaff);

    snapshot.forEach((doc: any) => {
      const data = doc.data();
      const statusLower = (data.status || "").toLowerCase();
      // If showAll is true, include everything. Otherwise exclude deleted/archived/draft/inactive
      if (
        showAll ||
        !data.status ||
        (statusLower !== "deleted" &&
          statusLower !== "archived" &&
          statusLower !== "draft" &&
          statusLower !== "inactive")
      ) {
        const primaryVar = data.variants?.[0];
        const primaryImg = data.imageUrl || data.images?.find((i: any) => i.isPrimary)?.url || data.images?.[0]?.url || "/placeholder-product.svg";
        const resolvedMainImg = resolveFullUrl(req, primaryImg);
        const resolvedImages = (data.images && data.images.length > 0)
          ? data.images.map((im: any) => ({ ...im, url: resolveFullUrl(req, im.url) }))
          : [{ id: `img-${doc.id}`, url: resolvedMainImg, isPrimary: true }];
        const resolvedVariants = (data.variants && data.variants.length > 0)
          ? data.variants.map((v: any) => ({ ...v, imageUrl: v.imageUrl ? resolveFullUrl(req, v.imageUrl) : resolvedMainImg }))
          : [];
        const stockVal = data.stock !== undefined ? Number(data.stock) : (resolvedVariants.reduce((sum: number, v: any) => sum + (v.stock || 0), 0) || 50);

        let finalCat = data.category;
        let finalSubcat = data.subcategory;
        if (!finalCat || !finalCat.name || finalCat.name === "Uncategorized") {
          const autoResolved = MASTER_CATEGORIES_DATA.find(mc => 
            mc.id === data.categoryId || 
            mc.slug === data.categoryId ||
            mc.subCategories.some(sc => sc.id === data.categoryId || sc.id === data.subcategoryId)
          );
          if (autoResolved) {
            const foundSub = autoResolved.subCategories.find(sc => sc.id === data.categoryId || sc.id === data.subcategoryId);
            finalCat = {
              id: foundSub ? foundSub.id : autoResolved.id,
              name: foundSub ? `${autoResolved.name} › ${foundSub.name}` : autoResolved.name,
              displayName: foundSub ? `${autoResolved.name} › ${foundSub.name}` : autoResolved.name,
              slug: autoResolved.slug,
              parent: { id: autoResolved.id, name: autoResolved.name, slug: autoResolved.slug },
              subCategory: foundSub || null
            };
            if (foundSub) finalSubcat = foundSub;
          }
        }

        let finalBrand = data.brand;
        if (!finalBrand || !finalBrand.name) {
          const autoBrand = MASTER_BRANDS_DATA.find(mb => mb.id === data.brandId || mb.slug === data.brandId);
          if (autoBrand) {
            finalBrand = autoBrand;
          }
        }

        productsList.push({
          id: doc.id,
          ...data,
          category: finalCat || data.category,
          subcategory: finalSubcat || data.subcategory,
          brand: finalBrand || data.brand,
          status: data.status || "Active",
          isActive: data.isActive !== undefined ? Boolean(data.isActive) : (statusLower === "active" || !data.status),
          inStock: data.inStock !== undefined ? Boolean(data.inStock) : (stockVal > 0),
          price: data.price !== undefined ? Number(data.price) : (primaryVar ? Number(primaryVar.price) : 0),
          discountPrice: data.discountPrice !== undefined ? data.discountPrice : (primaryVar?.discountPrice ?? null),
          stock: stockVal,
          imageUrl: resolvedMainImg,
          images: resolvedImages,
          variants: resolvedVariants
        });
      }
    });

    // Merge active Combos from Prisma so they appear on /shop and categories
    try {
      const combos = await prisma.combo.findMany({
        where: showAll ? {} : { isActive: true },
        include: {
          items: true
        }
      });

      combos.forEach(c => {
        const mainImg = c.bannerImage || "/placeholder-product.svg";
        const resolvedImg = resolveFullUrl(req, mainImg);
        productsList.push({
          id: c.id,
          name: c.title,
          slug: c.slug,
          description: c.description || "",
          isCombo: true,
          comboItems: c.items,
          price: c.regularPrice || c.comboPrice,
          discountPrice: c.comboPrice < c.regularPrice ? c.comboPrice : null,
          stock: 50,
          inStock: true,
          status: "Active",
          isActive: c.isActive,
          imageUrl: resolvedImg,
          images: [{ id: `combo-${c.id}`, url: resolvedImg, isPrimary: true }],
          variants: [{
            id: `var-combo-${c.id}`,
            name: "Combo Set",
            price: c.regularPrice || c.comboPrice,
            discountPrice: c.comboPrice < c.regularPrice ? c.comboPrice : null,
            stock: 50
          }],
          brand: { name: "GlowGoodly Combos", slug: "glowgoodly-combos" },
          categoryId: c.categoryId || "cat-combo",
          subcategoryId: c.subcategoryId,
          category: { id: c.categoryId || "cat-combo", name: "Combo Deals" }
        });
      });
    } catch (e) {
      console.warn("Failed to merge combos in getProductsHandler:", e);
    }

    // Support fast query by ID list (e.g. for Wishlist)
    const productMetaRegEarly = await loadProductMetaRegistry().catch(() => ({}));
    productsList = productsList.map((p) => enrichProductWithExtraMeta(p, productMetaRegEarly));

    if (ids) {
      const idList = (ids as string).split(",").map(i => i.trim());
      const filteredByIds = productsList.filter(p => idList.includes(p.id));
      productsCache.set(cacheKey, { data: filteredByIds, expiry: Date.now() + CACHE_DURATION_MS });
      return res.json(filteredByIds);
    }

    // 1. Filter by category (supports primary AND multiple assigned categoryIds/categories)
    if (category) {
      const catId = String(category).trim().toLowerCase();
      const normalized = catId.replace(/[-_]+/g, " ").trim();
      const aliasTerms = new Set([catId, normalized]);
      if (normalized === "skin" || normalized === "skincare" || normalized === "skin care") {
        ["skin", "skincare", "skin care", "cat-skin"].forEach((x) => aliasTerms.add(x));
      } else if (normalized.includes("clearance")) {
        ["clearance", "clearance sale", "clearance-sale", "cat-clearance"].forEach((x) => aliasTerms.add(x));
      } else if (normalized.includes("exclusive")) {
        ["exclusive", "exclusive offer", "exclusive offers", "exclusive-offer", "cat-exclusive"].forEach((x) => aliasTerms.add(x));
      } else if (normalized.includes("combo")) {
        ["combo", "combo deals", "perfect match combo", "perfect match with combo", "cat-combo"].forEach((x) => aliasTerms.add(x));
      }
      const matchesCatVal = (val: any) => {
        const s = String(val || "").trim().toLowerCase();
        if (!s) return false;
        if (aliasTerms.has(s) || aliasTerms.has(s.replace(/[-_]+/g, " "))) return true;
        if ((normalized === "clearance" || normalized === "exclusive" || normalized === "combo") && s.includes(normalized)) return true;
        return false;
      };
      productsList = productsList.filter((p) => {
        if (matchesCatVal(p.categoryId)) return true;
        if (matchesCatVal(p.category?.parentId)) return true;
        if (matchesCatVal(p.category?.slug)) return true;
        if (matchesCatVal(p.category?.name)) return true;
        if (Array.isArray(p.categoryIds) && p.categoryIds.some((cid: any) => matchesCatVal(cid))) return true;
        if (
          Array.isArray(p.categories) &&
          p.categories.some((c: any) => matchesCatVal(c?.id) || matchesCatVal(c?.slug) || matchesCatVal(c?.name))
        ) {
          return true;
        }
        return false;
      });
    } else if (categoryName) {
      const catStr = (categoryName as string).toLowerCase();
      const searchTerms = [catStr];
      if (catStr === "skincare" || catStr === "skin") searchTerms.push("skincare", "skin");
      if (catStr === "haircare" || catStr === "hair") searchTerms.push("haircare", "hair");

      productsList = productsList.filter((p) => {
        const cName = p.category?.name?.toLowerCase() || "";
        const pName = p.category?.parent?.name?.toLowerCase() || "";
        const extraCatNames = Array.isArray(p.categories) ? p.categories.map((c: any) => String(c?.name || "").toLowerCase()) : [];
        return searchTerms.some(
          (term) =>
            cName.includes(term) ||
            pName.includes(term) ||
            extraCatNames.some((n: string) => n.includes(term))
        );
      });
    }

    // 2. Filter by brand (support ID, slug, and name)
    if (brand) {
      let brandKeys: string[] = [];
      if (typeof brand === "string") {
        brandKeys = brand.includes(",") ? brand.split(",").map(b => b.trim().toLowerCase()) : [brand.trim().toLowerCase()];
      } else if (Array.isArray(brand)) {
        brandKeys = (brand as string[]).map(b => b.trim().toLowerCase());
      }
      productsList = productsList.filter(p => {
        const bId = (p.brandId || "").toLowerCase();
        const bSlug = (p.brand?.slug || generateSlug(p.brand?.name || "")).toLowerCase();
        const bName = (p.brand?.name || "").toLowerCase();
        return brandKeys.some(k => 
          bId === k || 
          bSlug === k || 
          bName === k || 
          generateSlug(k) === bSlug
        );
      });
    }

    // 3. Filter by campaign
    if (campaign) {
      productsList = productsList.filter(p => p.campaignName === campaign);
    }

    // 4. Filter by search
    if (search) {
      const q = (search as string).toLowerCase();
      productsList = productsList.filter(p => 
        p.name.toLowerCase().includes(q) || 
        (p.description && p.description.toLowerCase().includes(q))
      );
    }

    // 5. Filter by price bounds (minPrice / maxPrice)
    if (minPrice || maxPrice) {
      const min = minPrice ? parseFloat(minPrice as string) : 0;
      const max = maxPrice ? parseFloat(maxPrice as string) : Infinity;
      productsList = productsList.filter(p => {
        return p.variants && p.variants.some((v: any) => v.price >= min && v.price <= max);
      });
    }

    // 6. Sort
    if (sort === "price_asc") {
      productsList.sort((a, b) => (a.variants?.[0]?.price || 0) - (b.variants?.[0]?.price || 0));
    } else if (sort === "price_desc") {
      productsList.sort((a, b) => (b.variants?.[0]?.price || 0) - (a.variants?.[0]?.price || 0));
    } else if (sort === "newest") {
      productsList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else {
      productsList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    // Enrich variants with optionType & multi-image arrays from persistent registry
    const variantMetaReg = await loadVariantMetaRegistry().catch(() => ({}));
    const enrichedProductsList = productsList.map((p) => {
      const enriched = enrichProductVariantsWithMeta(p, variantMetaReg);
      if (Array.isArray(enriched.images)) {
        enriched.images = enriched.images.map((im: any) => ({ ...im, url: resolveFullUrl(req, im.url) }));
        const prim = enriched.images.find((im: any) => im.isPrimary) || enriched.images[0];
        if (prim?.url) enriched.imageUrl = prim.url;
      }
      if (Array.isArray(enriched.variants)) {
        enriched.variants = enriched.variants.map((v: any) => ({
          ...v,
          images: Array.isArray(v.images)
            ? v.images.map((u: string) => resolveFullUrl(req, u))
            : v.imageUrl
            ? [resolveFullUrl(req, v.imageUrl)]
            : [],
          imageUrl: v.imageUrl ? resolveFullUrl(req, v.imageUrl) : p.imageUrl,
        }));
      }
      return enriched;
    });

    // Strip heavy description/ingredients/howToUse fields for super lightweight list response (35x smaller payload)
    // and sanitize costPrice for public consumers
    const optimizedList = enrichedProductsList.map(p => {
      const slug = p.slug || generateSlug(p.name || p.id);
      const { description, ingredients, howToUse, metaDescription, metaKeywords, ...rest } = p;
      return sanitizeProductForPublic({ ...rest, slug }, isStaff);
    });

    const totalCount = optimizedList.length;
    const limitNum = limit ? parseInt(limit as string, 10) : undefined;
    const pageNum = parseInt(page as string, 10) || 1;

    let resultList = optimizedList;
    if (limitNum && limitNum > 0) {
      const startIndex = (pageNum - 1) * limitNum;
      resultList = optimizedList.slice(startIndex, startIndex + limitNum);
    }

    if (!isBypass) {
      productsCache.set(cacheKey, { data: resultList, expiry: Date.now() + CACHE_DURATION_MS });
    }

    res.setHeader("X-Total-Count", totalCount.toString());
    res.setHeader("X-Page", pageNum.toString());
    if (limitNum) res.setHeader("X-Limit", limitNum.toString());

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.json(resultList);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

router.get("/products", getProductsHandler);
router.get("/admin/products", getProductsHandler);

// GET /api/products/:id
router.get("/products/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const prodId = String(id);
    if (!prodId || prodId === "default" || prodId === "undefined") {
      return res.status(400).json({ error: "Invalid product id" });
    }

    const isStaff = isStaffUser(req);
    const isBypass = req.query.bypass === "true" || req.query.t || req.headers["cache-control"] === "no-cache";
    const cacheKey = `${prodId}_${isStaff ? "staff" : "pub"}`;
    if (!isBypass) {
      const cached = productDetailsCache.get(cacheKey);
      if (cached && cached.expiry > Date.now()) {
        return res.json(cached.data);
      }
    }

    let doc = await db.collection("products").doc(prodId).get();
    let productData: any = null;

    if (doc.exists) {
      const d = doc.data() as any;
      productData = { id: doc.id, ...d, slug: d?.slug || generateSlug(d?.name || doc.id) };
    } else {
      // Fast lookup: check productsCache first if available, else query products
      const cacheAll = productsCache.get(JSON.stringify({ includeAll: "true" })) || productsCache.get(JSON.stringify({}));
      let allList: any[] = [];
      if (cacheAll && cacheAll.data) {
        allList = cacheAll.data;
      } else {
        const snap = await db.collection("products").get();
        snap.forEach(d => {
          const dData = d.data() as any;
          allList.push({ id: d.id, ...dData, slug: dData?.slug || generateSlug(dData?.name || d.id) });
        });
      }

      const cleanTarget = decodeURIComponent(prodId).toLowerCase().trim();
      const targetSlug = generateSlug(cleanTarget);

      const found = allList.find(p => 
        p.id === prodId || 
        (p.slug && p.slug.toLowerCase() === cleanTarget) ||
        (p.slug && p.slug.toLowerCase() === targetSlug) ||
        (p.name && generateSlug(p.name) === targetSlug)
      );

      if (found) {
        productData = { ...found, slug: found.slug || generateSlug(found.name || found.id) };
      }
    }

    if (!productData) {
      return res.status(404).json({ error: "Product not found" });
    }

    // Fetch approved reviews safely without requiring Firestore composite index
    let reviews: any[] = [];
    try {
      const reviewsSnapshot = await db.collection("reviews")
        .where("productId", "==", productData.id)
        .get();
        
      reviewsSnapshot.forEach(rDoc => {
        const rData = rDoc.data();
        if (rData && (rData.isApproved === true || rData.isApproved === "true" || rData.isApproved === undefined)) {
          reviews.push({ id: rDoc.id, ...rData });
        }
      });
      reviews.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    } catch (e) {
      console.warn("Could not fetch reviews for product", id, e);
    }
    productData.reviews = reviews;

    // Get related products safely
    let relatedProducts: any[] = [];
    try {
      if (productData.categoryId) {
        const allProductsSnap = await db.collection("products").limit(30).get();
        allProductsSnap.forEach(rDoc => {
          if (rDoc.id !== productData.id && relatedProducts.length < 8) {
            const pData = rDoc.data() as any;
            if (pData.categoryId === productData.categoryId) {
              relatedProducts.push({ 
                id: rDoc.id, 
                ...pData,
                slug: pData?.slug || generateSlug(pData?.name || rDoc.id)
              });
            }
          }
        });
      }
    } catch (e) {
      console.warn("Could not fetch related products for category", productData.categoryId, e);
    }

    if (!productData.category || !productData.category.name || productData.category.name === "Uncategorized") {
      const autoResolved = MASTER_CATEGORIES_DATA.find(mc =>
        mc.id === productData.categoryId ||
        mc.slug === productData.categoryId ||
        mc.subCategories.some(sc => sc.id === productData.categoryId || sc.id === productData.subcategoryId)
      );
      if (autoResolved) {
        const foundSub = autoResolved.subCategories.find(sc => sc.id === productData.categoryId || sc.id === productData.subcategoryId);
        productData.category = {
          id: foundSub ? foundSub.id : autoResolved.id,
          name: foundSub ? `${autoResolved.name} › ${foundSub.name}` : autoResolved.name,
          displayName: foundSub ? `${autoResolved.name} › ${foundSub.name}` : autoResolved.name,
          slug: autoResolved.slug,
          parent: { id: autoResolved.id, name: autoResolved.name, slug: autoResolved.slug },
          subCategory: foundSub || null
        };
        if (foundSub) productData.subcategory = foundSub;
      }
    }
    if (!productData.brand || !productData.brand.name) {
      const autoBrand = MASTER_BRANDS_DATA.find(mb => mb.id === productData.brandId || mb.slug === productData.brandId);
      if (autoBrand) {
        productData.brand = autoBrand;
      }
    }

    const variantMetaReg = await loadVariantMetaRegistry().catch(() => ({}));
    const productMetaRegSingle = await loadProductMetaRegistry().catch(() => ({}));
    productData = enrichProductWithExtraMeta(productData, productMetaRegSingle);
    productData = enrichProductVariantsWithMeta(productData, variantMetaReg);
    if (Array.isArray(productData.images)) {
      productData.images = productData.images.map((im: any) => ({ ...im, url: resolveFullUrl(req, im.url) }));
      const prim = productData.images.find((im: any) => im.isPrimary) || productData.images[0];
      if (prim?.url) productData.imageUrl = prim.url;
    }
    if (Array.isArray(productData.variants)) {
      productData.variants = productData.variants.map((v: any) => ({
        ...v,
        images: Array.isArray(v.images)
          ? v.images.map((u: string) => resolveFullUrl(req, u))
          : v.imageUrl
          ? [resolveFullUrl(req, v.imageUrl)]
          : [],
        imageUrl: v.imageUrl ? resolveFullUrl(req, v.imageUrl) : undefined,
      }));
    }

    const cleanProductData = sanitizeProductForPublic(productData, isStaff);
    const cleanRelated = Array.isArray(relatedProducts)
      ? relatedProducts.map((p: any) => sanitizeProductForPublic(p, isStaff))
      : [];
    const payload = { product: cleanProductData, relatedProducts: cleanRelated };

    if (!isBypass) {
      const expiry = Date.now() + CACHE_DURATION_MS;
      productDetailsCache.set(cacheKey, { data: payload, expiry });
      if (cleanProductData.id) {
        productDetailsCache.set(`${cleanProductData.id}_${isStaff ? "staff" : "pub"}`, { data: payload, expiry });
      }
      if (cleanProductData.slug) {
        productDetailsCache.set(`${cleanProductData.slug}_${isStaff ? "staff" : "pub"}`, { data: payload, expiry });
      }
    }

    res.json(payload);
  } catch (error: any) {
    console.error("Error in GET /products/:id", error);
    res.status(500).json({ error: error.message || "Failed to fetch product" });
  }
});

// POST /api/products/:id/reviews
router.post("/products/:id/reviews", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const prodId = String(id);
    const { customerName, rating, comment } = req.body;

    if (!customerName || !rating || !comment) {
      return res.status(400).json({ error: "Customer name, rating, and comment are required" });
    }

    let targetProductId = prodId;
    const productDoc = await db.collection("products").doc(prodId).get();
    if (!productDoc.exists) {
      const snap = await db.collection("products").get();
      let found = false;
      snap.forEach(d => {
        const dData = d.data() as any;
        const dSlug = dData?.slug || generateSlug(dData?.name || d.id);
        if (d.id === prodId || dData?.id === prodId || dSlug === prodId || generateSlug(d.id) === prodId) {
          targetProductId = d.id;
          found = true;
        }
      });
      if (!found) {
        return res.status(404).json({ error: "Product not found" });
      }
    }

    const reviewRef = db.collection("reviews").doc();
    const review = {
      productId: targetProductId,
      customerName,
      rating: parseInt(rating),
      comment,
      isApproved: false, // Pending admin approval
      createdAt: new Date().toISOString(),
    };

    await reviewRef.set(review);
    productDetailsCache.delete(targetProductId);
    productDetailsCache.delete(prodId);

    res.status(201).json({
      message: "Review submitted successfully and is pending approval.",
      review: { id: reviewRef.id, ...review },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/products/upload-image & /api/admin/products/upload-image (Single/Multi-image disk upload)
const handleProductImageUpload = async (req: any, res: Response) => {
  try {
    const uploadedUrls: string[] = [];
    const filesObj = (req.files && !Array.isArray(req.files) ? req.files : {}) as Record<string, Express.Multer.File[]>;
    const singleFiles = Array.isArray(filesObj.image) ? filesObj.image : [];
    const multiFiles = Array.isArray(filesObj.images) ? filesObj.images : [];
    const directFile = req.file ? [req.file as Express.Multer.File] : [];
    const allFiles = [...directFile, ...singleFiles, ...multiFiles];

    for (const file of allFiles) {
      if (file?.filename) {
        uploadedUrls.push(`/uploads/products/${file.filename}`);
      }
    }

    // Also support JSON base64 fallback ({ image: "data:image/...", images: [...] })
    if (uploadedUrls.length === 0) {
      const b = req.body || {};
      const baseList: string[] = [];
      if (typeof b.image === "string") baseList.push(b.image);
      if (typeof b.imageData === "string") baseList.push(b.imageData);
      if (Array.isArray(b.images)) {
        for (const item of b.images) {
          if (typeof item === "string") baseList.push(item);
        }
      }
      for (const rawData of baseList) {
        if (!rawData.startsWith("data:image/")) continue;
        if (rawData.startsWith("data:image/svg")) {
          return res.status(400).json({ error: "SVG uploads are blocked for security." });
        }
        const saved = saveBase64Image(rawData, "products", "prod");
        if (saved && saved.startsWith("/uploads/products/")) {
          uploadedUrls.push(saved);
        }
      }
    }

    if (uploadedUrls.length === 0) {
      return res.status(400).json({ error: "No valid image file provided (accepts jpg, jpeg, png, webp, gif)" });
    }

    await recordAuditLog({
      req,
      action: "PRODUCT_IMAGE_UPLOAD",
      resourceType: "ProductImage",
      resourceId: req.body?.productId || req.body?.variantId || "upload",
      summary: `Uploaded ${uploadedUrls.length} product/variant image(s)`,
      details: { urls: uploadedUrls },
    });

    return res.status(201).json({
      success: true,
      url: uploadedUrls[0],
      urls: uploadedUrls,
      filename: path.basename(uploadedUrls[0]),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed uploading product image" });
  }
};

router.post(
  "/products/upload-image",
  authenticateJWT as any,
  requirePermission("products.images.upload") as any,
  uploadProductImage.fields([{ name: "image", maxCount: 1 }, { name: "images", maxCount: 15 }]),
  handleProductImageUpload
);
router.post(
  "/admin/products/upload-image",
  authenticateJWT as any,
  requirePermission("products.images.upload") as any,
  uploadProductImage.fields([{ name: "image", maxCount: 1 }, { name: "images", maxCount: 15 }]),
  handleProductImageUpload
);

// POST /api/products (Create product)
router.post("/products", authenticateJWT as any, requirePermission("products.create") as any, async (req: Request, res: Response) => {
  try {
    const {
      name,
      description,
      shortDescription,
      ingredients,
      howToUse,
      skinType,
      countryOfOrigin,
      volume,
      benefits,
      status,
      isFeatured,
      isNewArrival,
      isBestSeller,
      sku,
      lowStockThreshold,
      tags,
      imageUrl,
      imageUrl2,
      imageUrl3,
      imageUrl4,
      price,
      discountPrice,
      costPrice,
      stock,
      metaTitle,
      metaDescription,
      metaKeywords,
      campaignName,
      variants
    } = req.body;
    let brandId = req.body.brandId;
    let categoryId = req.body.categoryId;
    let subcategoryId = req.body.subcategoryId;
    
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Product name is required" });
    }

    // Input Validation: non-negative numbers
    if (price !== undefined && price !== null && (isNaN(Number(price)) || Number(price) < 0)) {
      return res.status(400).json({ error: "Price must be a valid non-negative number" });
    }
    if (costPrice !== undefined && costPrice !== null && (isNaN(Number(costPrice)) || Number(costPrice) < 0)) {
      return res.status(400).json({ error: "Cost price must be a valid non-negative number" });
    }
    if (discountPrice !== undefined && discountPrice !== null) {
      if (isNaN(Number(discountPrice)) || Number(discountPrice) < 0) {
        return res.status(400).json({ error: "Discount price must be a valid non-negative number" });
      }
      if (price !== undefined && Number(discountPrice) > Number(price)) {
        return res.status(400).json({ error: "Discount price cannot be greater than regular price" });
      }
    }
    if (stock !== undefined && stock !== null && (isNaN(Number(stock)) || Number(stock) < 0)) {
      return res.status(400).json({ error: "Stock must be a valid non-negative integer" });
    }
    if (lowStockThreshold !== undefined && lowStockThreshold !== null && (isNaN(Number(lowStockThreshold)) || Number(lowStockThreshold) < 0)) {
      return res.status(400).json({ error: "Low stock threshold must be a valid non-negative number" });
    }

    if (variants && Array.isArray(variants)) {
      for (const v of variants) {
        if (v.price !== undefined && v.price !== null && (isNaN(Number(v.price)) || Number(v.price) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" price must be non-negative` });
        }
        if (v.costPrice !== undefined && v.costPrice !== null && (isNaN(Number(v.costPrice)) || Number(v.costPrice) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" cost price must be non-negative` });
        }
        if (v.discountPrice !== undefined && v.discountPrice !== null && (isNaN(Number(v.discountPrice)) || Number(v.discountPrice) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" discount price must be non-negative` });
        }
        if (v.stock !== undefined && v.stock !== null && (isNaN(Number(v.stock)) || Number(v.stock) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" stock must be non-negative` });
        }
      }
    }

    // Resolve Category, Subcategory & Multiple Assigned Categories
    const resolvedCat = await resolveCategory(categoryId, subcategoryId);
    const resolvedBrand = await resolveBrand(brandId);

    const finalCategoryId = resolvedCat.categoryId || categoryId || "cat-skin";
    const finalSubcategoryId = resolvedCat.subcategoryId || subcategoryId || null;
    const categoryJson = resolvedCat.category;
    const subcategoryJson = resolvedCat.subcategory;
    const multiCats = await resolveMultipleCategories(req.body.categoryIds, finalCategoryId, finalSubcategoryId || undefined);

    const finalBrandId = resolvedBrand.brandId || brandId || "brand-cerave";
    const brandJson = resolvedBrand.brand;

    const numPrice = price !== undefined && price !== null && !isNaN(Number(price)) ? Number(price) : 0;
    const numCostPrice = costPrice !== undefined && costPrice !== null && !isNaN(Number(costPrice)) ? Number(costPrice) : null;
    const numDiscountPrice = discountPrice !== undefined && discountPrice !== null && !isNaN(Number(discountPrice)) ? Number(discountPrice) : null;
    const numStock = stock !== undefined && stock !== null && !isNaN(Number(stock)) ? Math.max(0, parseInt(stock)) : 50;

    const finalSku = sku || req.body.productCode || `GG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;

    let variantCreateList = [];
    if (variants && Array.isArray(variants) && variants.length > 0) {
      variantCreateList = variants.map((v: any, idx: number) => {
        const vImages: string[] = Array.from(
          new Set(
            [
              ...(Array.isArray(v.images) ? v.images : []),
              ...(v.imageUrl ? [v.imageUrl] : []),
            ]
              .map((u: any) => String(u || "").trim())
              .filter(Boolean)
          )
        );
        return {
          id: v.id || `var-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 5)}`,
          name: v.name || v.sizeValue || v.shadeColor || "Default",
          optionType: v.optionType || (v.sizeValue ? "Size" : "Shade"),
          colorHex: v.colorHex || null,
          price: v.price !== undefined && v.price !== null && !isNaN(Number(v.price)) ? parseFloat(v.price) : numPrice,
          discountPrice: v.discountPrice ? parseFloat(v.discountPrice) : numDiscountPrice,
          costPrice: v.costPrice ? parseFloat(v.costPrice) : numCostPrice,
          stock: v.stock !== undefined && v.stock !== null && !isNaN(Number(v.stock)) ? Math.max(0, parseInt(v.stock)) : numStock,
          shadeColor: v.shadeColor || null,
          sizeValue: v.sizeValue || null,
          images: vImages,
          imageUrl: vImages[0] || v.imageUrl || null,
          sku: v.sku || `${finalSku}-${idx + 1}`,
        };
      });
    } else {
      if (numPrice <= 0 && (!variants || variants.length === 0)) {
        return res.status(400).json({ error: "Price is required when variants are not specified" });
      }
      variantCreateList = [{
        id: `var-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        name: "Default",
        optionType: "Default",
        price: numPrice,
        discountPrice: numDiscountPrice,
        costPrice: numCostPrice,
        stock: numStock,
        images: imageUrl ? [imageUrl] : [],
        imageUrl: imageUrl || null,
        sku: finalSku
      }];
    }

    const docRef = db.collection("products").doc();
    const cleanSlug = req.body.slug ? generateSlug(req.body.slug) : generateSlug(name);
    const primaryImgUrl = imageUrl || variantCreateList[0]?.imageUrl || "/placeholder-product.svg";

    const regularP = variantCreateList[0]?.price || numPrice;
    const saleP = variantCreateList[0]?.discountPrice !== undefined ? variantCreateList[0]?.discountPrice : numDiscountPrice;
    const discountPercent = regularP > 0 && saleP !== null && regularP > saleP ? Math.round(((regularP - saleP) / regularP) * 100) : 0;

    const product = {
      name,
      slug: cleanSlug,
      sku: finalSku,
      shortDescription: shortDescription || null,
      description: description || "",
      ingredients: ingredients || null,
      howToUse: howToUse || null,
      skinType: skinType || null,
      countryOfOrigin: countryOfOrigin || null,
      volume: volume || null,
      benefits: benefits || null,
      brandId: finalBrandId,
      brand: brandJson,
      categoryId: finalCategoryId,
      categoryIds: multiCats.categoryIds,
      categories: multiCats.categories,
      subcategoryId: finalSubcategoryId,
      category: categoryJson,
      subcategory: subcategoryJson,
      price: regularP,
      discountPrice: saleP,
      discountPercent,
      costPrice: variantCreateList[0]?.costPrice !== undefined ? variantCreateList[0]?.costPrice : numCostPrice,
      stock: variantCreateList[0]?.stock !== undefined ? variantCreateList[0]?.stock : numStock,
      lowStockThreshold: lowStockThreshold !== undefined ? Math.max(0, Number(lowStockThreshold)) : 5,
      imageUrl: primaryImgUrl,
      imageUrl2: imageUrl2 || null,
      imageUrl3: imageUrl3 || null,
      imageUrl4: imageUrl4 || null,
      status: status || "Active",
      isActive: status ? status === "Active" : true,
      isFeatured: Boolean(isFeatured),
      isNewArrival: Boolean(isNewArrival),
      isBestSeller: Boolean(isBestSeller),
      tags: tags || "Cruelty-free, Authentic",
      inStock: (variantCreateList[0]?.stock !== undefined ? variantCreateList[0]?.stock : numStock) > 0,
      metaTitle: metaTitle || null,
      metaDescription: metaDescription || null,
      metaKeywords: metaKeywords || null,
      canonicalUrl: req.body.canonicalUrl || null,
      ogTitle: req.body.ogTitle || null,
      ogDescription: req.body.ogDescription || null,
      ogImage: req.body.ogImage || null,
      imageAltText: req.body.imageAltText || null,
      robotsIndex: req.body.robotsIndex === "noindex" ? "noindex" : "index",
      robotsFollow: req.body.robotsFollow === "nofollow" ? "nofollow" : "follow",
      campaignName: campaignName || null,
      images: (() => {
        const list: any[] = [];
        if (Array.isArray(req.body.images) && req.body.images.length > 0) {
          req.body.images.forEach((img: any, idx: number) => {
            const url = typeof img === "string" ? img : img?.url;
            if (url && !list.some(item => item.url === url)) {
              list.push({ id: img?.id || `img-${Date.now()}-${idx}`, url, isPrimary: Boolean(img?.isPrimary) });
            }
          });
          if (list.length > 0 && !list.some((x) => x.isPrimary)) {
            list[0].isPrimary = true;
          }
        }
        if (imageUrl && !list.some(item => item.url === imageUrl)) {
          list.unshift({ id: `img-${Date.now()}-1`, url: imageUrl, isPrimary: !list.some((x) => x.isPrimary) });
        }
        if (imageUrl2 && !list.some(item => item.url === imageUrl2)) list.push({ id: `img-${Date.now()}-2`, url: imageUrl2, isPrimary: false });
        if (imageUrl3 && !list.some(item => item.url === imageUrl3)) list.push({ id: `img-${Date.now()}-3`, url: imageUrl3, isPrimary: false });
        if (imageUrl4 && !list.some(item => item.url === imageUrl4)) list.push({ id: `img-${Date.now()}-4`, url: imageUrl4, isPrimary: false });
        variantCreateList.forEach((v: any) => {
          const allVImgs = Array.isArray(v.images) && v.images.length > 0 ? v.images : (v.imageUrl ? [v.imageUrl] : []);
          allVImgs.forEach((vImgUrl: string, iIdx: number) => {
            if (vImgUrl && !list.some(img => img.url === vImgUrl)) {
              list.push({ id: `img-var-${v.id}-${iIdx}`, url: vImgUrl, isPrimary: list.length === 0 });
            }
          });
        });
        if (list.length === 0) {
          list.push({ id: `img-${Date.now()}`, url: "/placeholder-product.svg", isPrimary: true });
        }
        return list;
      })(),
      variants: variantCreateList,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await docRef.set(product);
    try {
      await prisma.product.create({
        data: {
          id: docRef.id,
          name: product.name,
          description: product.description,
          ingredients: product.ingredients,
          howToUse: product.howToUse,
          brandId: product.brandId,
          categoryId: product.categoryId,
          status: product.status || "Active",
          metaTitle: product.metaTitle,
          metaDescription: product.metaDescription,
          metaKeywords: product.metaKeywords,
          campaignName: product.campaignName,
        }
      }).catch(() => null);

      if (variantCreateList.length > 0) {
        await (prisma.variant.createMany as any)({
          data: variantCreateList.map((v: any) => ({
            id: v.id,
            productId: docRef.id,
            name: v.name,
            shadeColor: v.shadeColor || null,
            sizeValue: v.sizeValue || null,
            price: v.price,
            discountPrice: v.discountPrice || null,
            costPrice: v.costPrice || null,
            stock: v.stock,
            sku: v.sku,
            imageUrl: v.imageUrl || null
          })),
          skipDuplicates: true
        }).catch(() => null);
      }
      await saveProductVariantsMetadata(docRef.id, variantCreateList).catch(() => null);
      const varStatuses: Record<string, string> = {};
      variantCreateList.forEach((v: any) => {
        if (v.id && v.status) varStatuses[v.id] = v.status;
      });
      await saveProductExtraMeta(docRef.id, {
        categoryIds: product.categoryIds,
        categories: product.categories,
        shortDescription: product.shortDescription || undefined,
        tags: product.tags || undefined,
        isFeatured: product.isFeatured,
        canonicalUrl: product.canonicalUrl || undefined,
        ogTitle: product.ogTitle || undefined,
        ogDescription: product.ogDescription || undefined,
        ogImage: product.ogImage || undefined,
        imageAltText: product.imageAltText || undefined,
        robotsIndex: product.robotsIndex as any,
        robotsFollow: product.robotsFollow as any,
        images: product.images,
        variantStatuses: varStatuses,
      }).catch(() => null);
    } catch (_) {}

    await recordAuditLog({
      req,
      action: "PRODUCT_CREATE",
      resourceType: "Product",
      resourceId: docRef.id,
      summary: `Created product "${product.name}" with ${variantCreateList.length} variant(s)`,
      details: {
        name: product.name,
        variantCount: variantCreateList.length,
        variantImagesCount: variantCreateList.reduce((acc: number, v: any) => acc + (v.images?.length || 0), 0),
      },
    });

    clearProductsCache();
    invalidatePrismaCache("products");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    emitStorefrontUpdate(req, "products", { action: "create", id: docRef.id });
    res.status(201).json({ id: docRef.id, ...product });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT & PATCH /api/products/:id & /api/admin/products/:id (Admin only - Update product)
const updateProductHandler = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      name,
      description,
      shortDescription,
      ingredients,
      howToUse,
      skinType,
      countryOfOrigin,
      volume,
      benefits,
      brandId,
      categoryId,
      subcategoryId,
      imageUrl,
      imageUrl2,
      imageUrl3,
      imageUrl4,
      price,
      discountPrice,
      costPrice,
      stock,
      metaTitle,
      metaDescription,
      metaKeywords,
      campaignName,
      status,
      isFeatured,
      isNewArrival,
      isBestSeller,
      sku,
      lowStockThreshold,
      tags,
      variants
    } = req.body;

    const productDoc = await db.collection("products").doc(id as string).get();
    if (!productDoc.exists) {
      return res.status(404).json({ error: "Product not found" });
    }

    const currentProduct = productDoc.data() as any;

    // Input Validation: non-negative numbers
    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return res.status(400).json({ error: "Product name cannot be empty" });
    }
    if (price !== undefined && price !== null && (isNaN(Number(price)) || Number(price) < 0)) {
      return res.status(400).json({ error: "Price must be a valid non-negative number" });
    }
    if (costPrice !== undefined && costPrice !== null && (isNaN(Number(costPrice)) || Number(costPrice) < 0)) {
      return res.status(400).json({ error: "Cost price must be a valid non-negative number" });
    }
    if (discountPrice !== undefined && discountPrice !== null) {
      if (isNaN(Number(discountPrice)) || Number(discountPrice) < 0) {
        return res.status(400).json({ error: "Discount price must be a valid non-negative number" });
      }
      const effectivePrice = price !== undefined ? Number(price) : Number(currentProduct.price || 0);
      if (Number(discountPrice) > effectivePrice) {
        return res.status(400).json({ error: "Discount price cannot be greater than regular price" });
      }
    }
    if (stock !== undefined && stock !== null && (isNaN(Number(stock)) || Number(stock) < 0)) {
      return res.status(400).json({ error: "Stock must be a valid non-negative integer" });
    }
    if (lowStockThreshold !== undefined && lowStockThreshold !== null && (isNaN(Number(lowStockThreshold)) || Number(lowStockThreshold) < 0)) {
      return res.status(400).json({ error: "Low stock threshold must be a valid non-negative number" });
    }
    if (variants && Array.isArray(variants)) {
      for (const v of variants) {
        if (v.price !== undefined && v.price !== null && (isNaN(Number(v.price)) || Number(v.price) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" price must be non-negative` });
        }
        if (v.costPrice !== undefined && v.costPrice !== null && (isNaN(Number(v.costPrice)) || Number(v.costPrice) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" cost price must be non-negative` });
        }
        if (v.discountPrice !== undefined && v.discountPrice !== null && (isNaN(Number(v.discountPrice)) || Number(v.discountPrice) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" discount price must be non-negative` });
        }
        if (v.stock !== undefined && v.stock !== null && (isNaN(Number(v.stock)) || Number(v.stock) < 0)) {
          return res.status(400).json({ error: `Variant "${v.name || 'item'}" stock must be non-negative` });
        }
      }
    }

    let brandJson = currentProduct.brand;
    let finalBrandId = currentProduct.brandId;
    if (brandId !== undefined) {
      const resolvedBrand = await resolveBrand(brandId);
      brandJson = resolvedBrand.brand;
      finalBrandId = resolvedBrand.brandId || brandId;
    }

    let categoryJson = currentProduct.category;
    let subcategoryJson = currentProduct.subcategory;
    let finalCategoryId = currentProduct.categoryId;
    let finalSubcategoryId = currentProduct.subcategoryId;
    if (categoryId !== undefined || subcategoryId !== undefined || Array.isArray(req.body.categoryIds)) {
      const targetCatId = categoryId !== undefined ? categoryId : (Array.isArray(req.body.categoryIds) && req.body.categoryIds[0]) || currentProduct.categoryId;
      const targetSubId = subcategoryId !== undefined ? subcategoryId : currentProduct.subcategoryId;
      const resolvedCat = await resolveCategory(targetCatId, targetSubId);
      categoryJson = resolvedCat.category;
      subcategoryJson = resolvedCat.subcategory;
      finalCategoryId = resolvedCat.categoryId || targetCatId;
      finalSubcategoryId = resolvedCat.subcategoryId || targetSubId || null;
    }
    const multiCats = await resolveMultipleCategories(
      req.body.categoryIds !== undefined ? req.body.categoryIds : currentProduct.categoryIds,
      finalCategoryId,
      finalSubcategoryId || undefined
    );

    const numPrice = price !== undefined && price !== null && !isNaN(Number(price)) ? Number(price) : (currentProduct.price || 0);
    const numCostPrice = costPrice !== undefined && costPrice !== null && !isNaN(Number(costPrice)) ? Number(costPrice) : (currentProduct.costPrice || null);
    const numDiscountPrice = discountPrice !== undefined && discountPrice !== null && !isNaN(Number(discountPrice)) ? Number(discountPrice) : (currentProduct.discountPrice || null);
    const numStock = stock !== undefined && stock !== null && !isNaN(Number(stock)) ? Number(stock) : (currentProduct.stock || 50);

    let updatedVariants = currentProduct.variants || [];
    if (variants && Array.isArray(variants)) {
      if (variants.length === 0) {
        updatedVariants = [{
          id: currentProduct.variants?.[0]?.id || `var-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          name: "Default",
          optionType: "Default",
          price: numPrice,
          discountPrice: numDiscountPrice,
          costPrice: numCostPrice,
          stock: numStock,
          shadeColor: null,
          sizeValue: null,
          images: imageUrl ? [imageUrl] : (currentProduct.imageUrl ? [currentProduct.imageUrl] : []),
          imageUrl: imageUrl || currentProduct.imageUrl || null,
          sku: currentProduct.variants?.[0]?.sku || `SKU-${Date.now()}-${Math.random().toString(36).substr(2, 5).toUpperCase()}`
        }];
      } else {
        updatedVariants = variants.map((v: any, idx: number) => {
          const vImages: string[] = Array.from(
            new Set(
              [
                ...(Array.isArray(v.images) ? v.images : []),
                ...(v.imageUrl ? [v.imageUrl] : []),
              ]
                .map((u: any) => String(u || "").trim())
                .filter(Boolean)
            )
          );
          return {
            id: v.id || `var-${Date.now()}-${idx}-${Math.random().toString(36).substr(2, 5)}`,
            name: v.name || v.sizeValue || v.shadeColor || "Default",
            optionType: v.optionType || (v.sizeValue ? "Size" : "Shade"),
            colorHex: v.colorHex || null,
            price: (idx === 0 && price !== undefined) ? numPrice : (v.price !== undefined && v.price !== null && !isNaN(Number(v.price)) ? parseFloat(v.price) : numPrice),
            discountPrice: (idx === 0 && discountPrice !== undefined) ? numDiscountPrice : (v.discountPrice ? parseFloat(v.discountPrice) : null),
            costPrice: (idx === 0 && costPrice !== undefined) ? numCostPrice : (v.costPrice ? parseFloat(v.costPrice) : null),
            stock: (idx === 0 && stock !== undefined) ? numStock : (v.stock !== undefined && v.stock !== null && !isNaN(Number(v.stock)) ? parseInt(v.stock) : numStock),
            shadeColor: v.shadeColor || null,
            sizeValue: v.sizeValue || null,
            images: vImages,
            imageUrl: vImages[0] || v.imageUrl || null,
            sku: v.sku || `SKU-${Date.now()}-${Math.random().toString(36).substr(2, 5).toUpperCase()}`
          };
        });
      }
    } else if (price !== undefined || stock !== undefined || costPrice !== undefined || discountPrice !== undefined) {
      if (updatedVariants.length > 0) {
        if (price !== undefined) updatedVariants[0].price = numPrice;
        if (discountPrice !== undefined) updatedVariants[0].discountPrice = numDiscountPrice;
        if (costPrice !== undefined) updatedVariants[0].costPrice = numCostPrice;
        if (stock !== undefined) updatedVariants[0].stock = numStock;
      } else {
        updatedVariants = [{
          id: `var-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          name: "Default",
          price: numPrice,
          discountPrice: numDiscountPrice,
          costPrice: numCostPrice,
          stock: numStock,
          sku: `SKU-${Date.now()}-${Math.random().toString(36).substr(2, 5).toUpperCase()}`
        }];
      }
    }

    // Rebuild images (preserving explicit gallery order & primary selection when passed)
    let updatedImages: any[] = [];
    const primaryUrlFromGallery = Array.isArray(req.body.images)
      ? (req.body.images.find((im: any) => im?.isPrimary)?.url || (typeof req.body.images[0] === "string" ? req.body.images[0] : req.body.images[0]?.url))
      : undefined;
    const primaryUrl = imageUrl !== undefined ? imageUrl : (primaryUrlFromGallery || currentProduct.imageUrl || currentProduct.images?.[0]?.url);

    if (Array.isArray(req.body.images) && req.body.images.length > 0) {
      req.body.images.forEach((im: any, idx: number) => {
        const u = typeof im === "string" ? im : im?.url;
        if (u && !updatedImages.some((x) => x.url === u)) {
          updatedImages.push({ id: im?.id || `img-${id}-${idx}`, url: u, isPrimary: Boolean(im?.isPrimary) });
        }
      });
      if (updatedImages.length > 0 && !updatedImages.some((x) => x.isPrimary)) {
        updatedImages[0].isPrimary = true;
      }
    } else {
      if (primaryUrl) {
        updatedImages.push({ id: `img-primary-${id}`, url: primaryUrl, isPrimary: true });
      }
      const finalImg2 = imageUrl2 !== undefined ? imageUrl2 : currentProduct.imageUrl2;
      if (finalImg2) updatedImages.push({ id: `img-2-${id}`, url: finalImg2, isPrimary: false });
      const finalImg3 = imageUrl3 !== undefined ? imageUrl3 : currentProduct.imageUrl3;
      if (finalImg3) updatedImages.push({ id: `img-3-${id}`, url: finalImg3, isPrimary: false });
      const finalImg4 = imageUrl4 !== undefined ? imageUrl4 : currentProduct.imageUrl4;
      if (finalImg4) updatedImages.push({ id: `img-4-${id}`, url: finalImg4, isPrimary: false });
    }
    const finalImg2 = updatedImages[1]?.url || (imageUrl2 !== undefined ? imageUrl2 : currentProduct.imageUrl2);
    const finalImg3 = updatedImages[2]?.url || (imageUrl3 !== undefined ? imageUrl3 : currentProduct.imageUrl3);
    const finalImg4 = updatedImages[3]?.url || (imageUrl4 !== undefined ? imageUrl4 : currentProduct.imageUrl4);

    updatedVariants.forEach((v: any, idx: number) => {
      const allVImgs = Array.isArray(v.images) && v.images.length > 0 ? v.images : (v.imageUrl ? [v.imageUrl] : []);
      allVImgs.forEach((vImgUrl: string, iIdx: number) => {
        if (vImgUrl && vImgUrl.trim() !== "" && !updatedImages.some(img => img.url === vImgUrl)) {
          updatedImages.push({ id: `img-var-${v.id || idx}-${iIdx}`, url: vImgUrl, isPrimary: false });
        }
      });
    });
    if (updatedImages.length === 0 && currentProduct.images?.length > 0) {
      updatedImages = currentProduct.images;
    }

    const cleanSlug = req.body.slug 
      ? generateSlug(req.body.slug) 
      : (name ? generateSlug(name) : (currentProduct.slug || generateSlug(currentProduct.name || id)));

    const regularP = updatedVariants[0]?.price || numPrice;
    const saleP = updatedVariants[0]?.discountPrice !== undefined ? updatedVariants[0]?.discountPrice : numDiscountPrice;
    const discountPercent = regularP > 0 && saleP !== null && regularP > saleP ? Math.round(((regularP - saleP) / regularP) * 100) : (currentProduct.discountPercent || 0);

    const updatedProduct = {
      ...currentProduct,
      name: name !== undefined ? name : currentProduct.name,
      slug: cleanSlug,
      sku: sku !== undefined ? sku : (currentProduct.sku || `GG-${id}`),
      shortDescription: shortDescription !== undefined ? shortDescription : currentProduct.shortDescription,
      description: description !== undefined ? description : currentProduct.description,
      ingredients: ingredients !== undefined ? ingredients : currentProduct.ingredients,
      howToUse: howToUse !== undefined ? howToUse : currentProduct.howToUse,
      skinType: skinType !== undefined ? skinType : currentProduct.skinType,
      countryOfOrigin: countryOfOrigin !== undefined ? countryOfOrigin : currentProduct.countryOfOrigin,
      volume: volume !== undefined ? volume : currentProduct.volume,
      benefits: benefits !== undefined ? benefits : currentProduct.benefits,
      brandId: finalBrandId,
      brand: brandJson,
      categoryId: finalCategoryId,
      categoryIds: multiCats.categoryIds,
      categories: multiCats.categories,
      subcategoryId: finalSubcategoryId,
      category: categoryJson,
      subcategory: subcategoryJson,
      metaTitle: metaTitle !== undefined ? metaTitle : currentProduct.metaTitle,
      metaDescription: metaDescription !== undefined ? metaDescription : currentProduct.metaDescription,
      metaKeywords: metaKeywords !== undefined ? metaKeywords : currentProduct.metaKeywords,
      canonicalUrl: req.body.canonicalUrl !== undefined ? req.body.canonicalUrl : currentProduct.canonicalUrl,
      ogTitle: req.body.ogTitle !== undefined ? req.body.ogTitle : currentProduct.ogTitle,
      ogDescription: req.body.ogDescription !== undefined ? req.body.ogDescription : currentProduct.ogDescription,
      ogImage: req.body.ogImage !== undefined ? req.body.ogImage : currentProduct.ogImage,
      imageAltText: req.body.imageAltText !== undefined ? req.body.imageAltText : currentProduct.imageAltText,
      robotsIndex: req.body.robotsIndex !== undefined ? req.body.robotsIndex : (currentProduct.robotsIndex || "index"),
      robotsFollow: req.body.robotsFollow !== undefined ? req.body.robotsFollow : (currentProduct.robotsFollow || "follow"),
      campaignName: campaignName !== undefined ? campaignName : currentProduct.campaignName,
      status: req.body.status || currentProduct.status || "Active",
      isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : (currentProduct.isActive !== undefined ? currentProduct.isActive : true),
      isFeatured: isFeatured !== undefined ? Boolean(isFeatured) : Boolean(currentProduct.isFeatured),
      isNewArrival: isNewArrival !== undefined ? Boolean(isNewArrival) : Boolean(currentProduct.isNewArrival),
      isBestSeller: isBestSeller !== undefined ? Boolean(isBestSeller) : Boolean(currentProduct.isBestSeller),
      tags: tags !== undefined ? tags : (currentProduct.tags || "Cruelty-free, Authentic"),
      inStock: (updatedVariants[0]?.stock !== undefined ? updatedVariants[0]?.stock : numStock) > 0,
      lowStockThreshold: lowStockThreshold !== undefined ? Math.max(0, Number(lowStockThreshold)) : (currentProduct.lowStockThreshold || 5),
      imageUrl: primaryUrl || currentProduct.imageUrl || "/placeholder-product.svg",
      imageUrl2: finalImg2 || null,
      imageUrl3: finalImg3 || null,
      imageUrl4: finalImg4 || null,
      images: updatedImages,
      variants: updatedVariants,
      price: regularP,
      discountPrice: saleP,
      discountPercent,
      costPrice: updatedVariants[0]?.costPrice !== undefined ? updatedVariants[0]?.costPrice : numCostPrice,
      stock: updatedVariants[0]?.stock !== undefined ? updatedVariants[0]?.stock : numStock,
      updatedAt: new Date().toISOString(),
    };

    await db.collection("products").doc(id as string).set(updatedProduct);

    // Sync with Prisma
    try {
      await prisma.product.upsert({
        where: { id: String(id) },
        create: {
          id: String(id),
          name: updatedProduct.name,
          slug: updatedProduct.slug,
          description: updatedProduct.description,
          ingredients: updatedProduct.ingredients || null,
          howToUse: updatedProduct.howToUse || null,
          price: updatedProduct.price,
          discountPrice: updatedProduct.discountPrice,
          stock: updatedProduct.stock,
          imageUrl: updatedProduct.imageUrl,
          brandId: updatedProduct.brandId,
          categoryId: updatedProduct.categoryId,
          status: updatedProduct.status || "Active",
          metaTitle: updatedProduct.metaTitle,
          metaDescription: updatedProduct.metaDescription,
          metaKeywords: updatedProduct.metaKeywords,
          campaignName: updatedProduct.campaignName,
        },
        update: {
          name: updatedProduct.name,
          slug: updatedProduct.slug,
          description: updatedProduct.description,
          ingredients: updatedProduct.ingredients || null,
          howToUse: updatedProduct.howToUse || null,
          price: updatedProduct.price,
          discountPrice: updatedProduct.discountPrice,
          stock: updatedProduct.stock,
          imageUrl: updatedProduct.imageUrl,
          brandId: updatedProduct.brandId,
          categoryId: updatedProduct.categoryId,
          status: updatedProduct.status || "Active",
          metaTitle: updatedProduct.metaTitle,
          metaDescription: updatedProduct.metaDescription,
          metaKeywords: updatedProduct.metaKeywords,
          campaignName: updatedProduct.campaignName,
        }
      }).catch(() => null);

      // Sync variants to Prisma table (so restarts & MySQL reads reflect variant edits & images)
      if (Array.isArray(updatedVariants) && updatedVariants.length > 0) {
        await prisma.variant.deleteMany({ where: { productId: String(id) } }).catch(() => null);
        await (prisma.variant.createMany as any)({
          data: updatedVariants.map((v: any, idx: number) => ({
            id: v.id || `var-${id}-${idx}`,
            productId: String(id),
            name: v.name || "Default",
            shadeColor: v.shadeColor || null,
            sizeValue: v.sizeValue || null,
            price: Number(v.price) || updatedProduct.price,
            discountPrice: v.discountPrice !== null && v.discountPrice !== undefined ? Number(v.discountPrice) : null,
            costPrice: v.costPrice !== null && v.costPrice !== undefined ? Number(v.costPrice) : null,
            stock: v.stock !== undefined ? Number(v.stock) : updatedProduct.stock,
            sku: v.sku || `${updatedProduct.sku || id}-${idx + 1}`,
            imageUrl: v.imageUrl || (Array.isArray(v.images) ? v.images[0] : null) || null,
          })),
          skipDuplicates: true,
        }).catch(() => null);
        await saveProductVariantsMetadata(String(id), updatedVariants).catch(() => null);
      }
      const varStatuses: Record<string, string> = {};
      updatedVariants.forEach((v: any) => {
        if (v.id && v.status) varStatuses[v.id] = v.status;
      });
      await saveProductExtraMeta(String(id), {
        categoryIds: updatedProduct.categoryIds,
        categories: updatedProduct.categories,
        shortDescription: updatedProduct.shortDescription,
        tags: updatedProduct.tags,
        isFeatured: updatedProduct.isFeatured,
        canonicalUrl: updatedProduct.canonicalUrl,
        ogTitle: updatedProduct.ogTitle,
        ogDescription: updatedProduct.ogDescription,
        ogImage: updatedProduct.ogImage,
        imageAltText: updatedProduct.imageAltText,
        robotsIndex: updatedProduct.robotsIndex as any,
        robotsFollow: updatedProduct.robotsFollow as any,
        images: updatedProduct.images,
        variantStatuses: varStatuses,
      }).catch(() => null);
    } catch (_) {}

    await recordAuditLog({
      req,
      action: Array.isArray(variants) ? "PRODUCT_AND_VARIANT_UPDATE" : "PRODUCT_UPDATE",
      resourceType: "Product",
      resourceId: String(id),
      summary: `Updated product "${updatedProduct.name}"${Array.isArray(variants) ? ` (${updatedVariants.length} variants)` : ""}`,
      details: {
        name: updatedProduct.name,
        variantCount: updatedVariants.length,
        variantImagesCount: updatedVariants.reduce((acc: number, v: any) => acc + (v.images?.length || (v.imageUrl ? 1 : 0)), 0),
        status: updatedProduct.status,
      },
    });

    clearProductsCache();
    invalidatePrismaCache("products");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    emitStorefrontUpdate(req, "products", { action: "update", id });
    res.json({ id, ...updatedProduct });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

router.put("/products/:id", authenticateJWT as any, requirePermission(["products.edit", "products.variants.manage", "products.publish"]) as any, updateProductHandler);
router.patch("/products/:id", authenticateJWT as any, requirePermission(["products.edit", "products.variants.manage", "products.publish"]) as any, updateProductHandler);
router.put("/admin/products/:id", authenticateJWT as any, requirePermission(["products.edit", "products.variants.manage", "products.publish"]) as any, updateProductHandler);
router.patch("/admin/products/:id", authenticateJWT as any, requirePermission(["products.edit", "products.variants.manage", "products.publish"]) as any, updateProductHandler);

// DELETE /api/products/:id & /api/admin/products/:id (Admin only - Delete product & clean uploaded images)
const deleteProductHandler = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const docRef = db.collection("products").doc(id as string);
    const doc = await docRef.get();
    if (!doc.exists) {
      return res.status(404).json({ error: "Product not found" });
    }

    const prodData = (doc.data && doc.data()) || {};

    // 1. Collect all uploaded image URLs for physical file cleanup
    const imagesToClean: string[] = [];
    if (prodData.imageUrl) imagesToClean.push(prodData.imageUrl);
    if (prodData.image) imagesToClean.push(prodData.image);
    if (Array.isArray(prodData.images)) {
      prodData.images.forEach((img: any) => {
        if (typeof img === "string") imagesToClean.push(img);
        else if (img?.url) imagesToClean.push(img.url);
      });
    }
    if (Array.isArray(prodData.variants)) {
      prodData.variants.forEach((v: any) => {
        if (v.imageUrl) imagesToClean.push(v.imageUrl);
        if (Array.isArray(v.images)) {
          v.images.forEach((u: any) => typeof u === "string" && imagesToClean.push(u));
        }
      });
    }

    // 2. Safely delete image files from backend/uploads (including /uploads/products/...)
    imagesToClean.forEach((imgUrl) => {
      try {
        deleteUploadedFile(imgUrl);
      } catch (cleanErr) {
        console.warn(`[Product Image Cleanup] Could not delete file: ${imgUrl}`, cleanErr);
      }
    });

    // 3. Delete from database & cascade relations
    try {
      await prisma.review.deleteMany({ where: { productId: id as string } });
    } catch (e) {}
    try {
      await prisma.variant.deleteMany({ where: { productId: id as string } });
    } catch (e) {}
    try {
      await prisma.productImage.deleteMany({ where: { productId: id as string } });
    } catch (e) {}
    try {
      await prisma.product.deleteMany({ where: { id: id as string } });
    } catch (e) {}

    await docRef.delete();
    await deleteProductExtraMeta(String(id)).catch(() => null);
    await recordAuditLog({
      req,
      action: "PRODUCT_DELETE",
      resourceType: "Product",
      resourceId: String(id),
      summary: `Deleted product "${prodData.name || id}"`,
      details: { name: prodData.name || id },
    });

    clearProductsCache();
    invalidatePrismaCache("products");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    emitStorefrontUpdate(req, "products", { action: "delete", id });
    res.json({ message: "Product deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

router.delete("/products/:id", authenticateJWT as any, requirePermission("products.delete") as any, deleteProductHandler);
router.delete("/admin/products/:id", authenticateJWT as any, requirePermission("products.delete") as any, deleteProductHandler);

// POST /api/products/bulk-delete (Admin only)
const bulkDeleteProductsHandler = async (req: Request, res: Response) => {
  try {
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: "Please provide an array of product IDs to delete" });
    }

    let count = 0;
    for (const rawId of ids) {
      const id = String(rawId);
      try {
        const docRef = db.collection("products").doc(id);
        const doc = await docRef.get().catch(() => null);
        let prodData: any = doc && doc.exists ? doc.data() : null;

        if (!prodData) {
          try {
            const p = await prisma.product.findUnique({
              where: { id },
              include: { images: true, variants: true }
            });
            if (p) prodData = p;
          } catch (_) {}
        }

        if (prodData) {
          // Cleanup disk images
          const imagesToClean: string[] = [];
          if (prodData.imageUrl) imagesToClean.push(prodData.imageUrl);
          if (prodData.image) imagesToClean.push(prodData.image);
          if (Array.isArray(prodData.images)) {
            prodData.images.forEach((img: any) => {
              if (typeof img === "string") imagesToClean.push(img);
              else if (img?.url) imagesToClean.push(img.url);
            });
          }
          if (Array.isArray(prodData.variants)) {
            prodData.variants.forEach((v: any) => {
              if (v.imageUrl) imagesToClean.push(v.imageUrl);
            });
          }
          imagesToClean.forEach((imgUrl) => deleteUploadedFile(imgUrl));
        }

        // Delete Prisma cascades
        await prisma.review.deleteMany({ where: { productId: id } }).catch(() => null);
        await prisma.variant.deleteMany({ where: { productId: id } }).catch(() => null);
        await prisma.productImage.deleteMany({ where: { productId: id } }).catch(() => null);
        await prisma.product.deleteMany({ where: { id } }).catch(() => null);
        await docRef.delete().catch(() => null);

        count++;
      } catch (errItem) {
        console.warn(`Failed to delete product ${id}:`, errItem);
      }
    }

    clearProductsCache();
    invalidatePrismaCache("products");

    await recordAuditLog({
      req,
      action: "PRODUCT_BULK_DELETE",
      resourceType: "Product",
      resourceId: ids.slice(0, 10).join(","),
      summary: `Bulk deleted ${count} product(s)`,
      details: { deletedCount: count, ids },
    });

    try {
      const io = (req.app as any)?.get("io");
      if (io) {
        io.emit("content_updated", { type: "products", action: "bulk-delete", count });
        io.emit("data_sync", { type: "products", action: "bulk-delete", count });
      }
    } catch (_) {}

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.json({ success: true, message: `Successfully deleted ${count} product(s)`, count });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message || "Failed to bulk delete products" });
  }
};

router.post("/products/bulk-delete", authenticateJWT as any, requirePermission("products.delete") as any, bulkDeleteProductsHandler);
router.post("/admin/products/bulk-delete", authenticateJWT as any, requirePermission("products.delete") as any, bulkDeleteProductsHandler);

export default router;
