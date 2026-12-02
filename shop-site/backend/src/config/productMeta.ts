import prisma from "../prisma";

export const PRODUCT_SEO_META_KEY = "PRODUCT_SEO_META_REGISTRY";

export interface ProductExtraMeta {
  categoryIds?: string[];
  categories?: Array<{ id: string; name: string; slug?: string }>;
  shortDescription?: string;
  tags?: string;
  isFeatured?: boolean;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  imageAltText?: string;
  robotsIndex?: "index" | "noindex";
  robotsFollow?: "follow" | "nofollow";
  images?: Array<{ id: string; url: string; isPrimary?: boolean }>;
  variantStatuses?: Record<string, string>;
}

type ProductMetaRegistry = Record<string, ProductExtraMeta>;

let cachedReg: ProductMetaRegistry | null = null;
let cachedAt = 0;

export function invalidateProductMetaCache(): void {
  cachedReg = null;
  cachedAt = 0;
}

export async function loadProductMetaRegistry(): Promise<ProductMetaRegistry> {
  const now = Date.now();
  if (cachedReg && now - cachedAt < 10000) {
    return cachedReg;
  }
  try {
    const row = await prisma.setting.findUnique({ where: { key: PRODUCT_SEO_META_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (parsed && typeof parsed === "object") {
        cachedReg = parsed;
        cachedAt = now;
        return cachedReg!;
      }
    }
  } catch {
    // ignore
  }
  cachedReg = {};
  cachedAt = now;
  return cachedReg;
}

async function saveProductMetaRegistry(reg: ProductMetaRegistry): Promise<void> {
  cachedReg = reg;
  cachedAt = Date.now();
  await prisma.setting.upsert({
    where: { key: PRODUCT_SEO_META_KEY },
    update: { value: JSON.stringify(reg) },
    create: { key: PRODUCT_SEO_META_KEY, value: JSON.stringify(reg) },
  });
}

export async function saveProductExtraMeta(productId: string, meta: ProductExtraMeta): Promise<void> {
  const reg = await loadProductMetaRegistry();
  const prev = reg[String(productId)] || {};
  reg[String(productId)] = {
    ...prev,
    ...meta,
  };
  await saveProductMetaRegistry(reg);
}

export async function deleteProductExtraMeta(productId: string): Promise<void> {
  const reg = await loadProductMetaRegistry();
  if (reg[String(productId)]) {
    delete reg[String(productId)];
    await saveProductMetaRegistry(reg);
  }
}

export function enrichProductWithExtraMeta(product: any, reg: ProductMetaRegistry): any {
  if (!product || !product.id) return product;
  const meta = reg[String(product.id)];
  if (!meta) {
    // Still normalize categoryIds / categories array for consistency
    const fallbackCats = product.category ? [product.category] : [];
    return {
      ...product,
      categoryIds: Array.isArray(product.categoryIds)
        ? product.categoryIds
        : product.categoryId
        ? [product.categoryId]
        : [],
      categories: Array.isArray(product.categories) && product.categories.length > 0 ? product.categories : fallbackCats,
    };
  }

  const nextVariants = Array.isArray(product.variants)
    ? product.variants.map((v: any) => ({
        ...v,
        status: v.status || meta.variantStatuses?.[String(v.id)] || (Number(v.stock ?? 0) > 0 ? "Active" : "OutOfStock"),
      }))
    : product.variants;

  return {
    ...product,
    ...(Array.isArray(meta.categoryIds) && meta.categoryIds.length > 0 ? { categoryIds: meta.categoryIds } : {}),
    ...(Array.isArray(meta.categories) && meta.categories.length > 0 ? { categories: meta.categories } : {}),
    ...(meta.shortDescription !== undefined ? { shortDescription: meta.shortDescription } : {}),
    ...(meta.tags !== undefined ? { tags: meta.tags } : {}),
    ...(meta.isFeatured !== undefined ? { isFeatured: meta.isFeatured } : {}),
    ...(meta.canonicalUrl !== undefined ? { canonicalUrl: meta.canonicalUrl } : {}),
    ...(meta.ogTitle !== undefined ? { ogTitle: meta.ogTitle } : {}),
    ...(meta.ogDescription !== undefined ? { ogDescription: meta.ogDescription } : {}),
    ...(meta.ogImage !== undefined ? { ogImage: meta.ogImage } : {}),
    ...(meta.imageAltText !== undefined ? { imageAltText: meta.imageAltText } : {}),
    ...(meta.robotsIndex !== undefined ? { robotsIndex: meta.robotsIndex } : {}),
    ...(meta.robotsFollow !== undefined ? { robotsFollow: meta.robotsFollow } : {}),
    ...(Array.isArray(meta.images) && meta.images.length > 0 ? { images: meta.images } : {}),
    variants: nextVariants,
  };
}
