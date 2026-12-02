import prisma from "../prisma";

export const VARIANT_META_SETTING_KEY = "VARIANT_MEDIA_REGISTRY";

export interface VariantExtraMeta {
  optionType: string; // e.g., "Shade", "Size", "Weight", "Volume", "Package Type", "Custom"
  images: string[];   // Ordered list of uploaded /uploads/products/... URLs
  colorHex?: string;
}

type VariantMetaRegistry = Record<string, VariantExtraMeta>;

let cachedMeta: VariantMetaRegistry | null = null;
let cachedAt = 0;

export function invalidateVariantMetaCache(): void {
  cachedMeta = null;
  cachedAt = 0;
}

export async function loadVariantMetaRegistry(): Promise<VariantMetaRegistry> {
  const now = Date.now();
  if (cachedMeta && now - cachedAt < 10000) {
    return cachedMeta;
  }
  try {
    const row = await prisma.setting.findUnique({ where: { key: VARIANT_META_SETTING_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (parsed && typeof parsed === "object") {
        cachedMeta = parsed;
        cachedAt = now;
        return cachedMeta!;
      }
    }
  } catch {
    // ignore
  }
  cachedMeta = {};
  cachedAt = now;
  return cachedMeta;
}

async function saveVariantMetaRegistry(reg: VariantMetaRegistry): Promise<void> {
  cachedMeta = reg;
  cachedAt = Date.now();
  await prisma.setting.upsert({
    where: { key: VARIANT_META_SETTING_KEY },
    update: { value: JSON.stringify(reg) },
    create: { key: VARIANT_META_SETTING_KEY, value: JSON.stringify(reg) },
  });
}

function buildCompositeKey(productId: string, skuOrName: string): string {
  return `${productId}::${String(skuOrName || "").trim().toLowerCase()}`;
}

export async function saveProductVariantsMetadata(
  productId: string,
  variants: Array<{
    id?: string;
    sku?: string;
    name?: string;
    size?: string;
    optionType?: string;
    imageUrl?: string;
    images?: string[];
    colorHex?: string;
  }>
): Promise<void> {
  const reg = await loadVariantMetaRegistry();
  // Remove stale composite entries for this product before re-writing
  const prefix = `${productId}::`;
  for (const key of Object.keys(reg)) {
    if (key.startsWith(prefix)) {
      delete reg[key];
    }
  }

  for (const v of variants) {
    const cleanImages = Array.from(
      new Set(
        [
          ...(Array.isArray(v.images) ? v.images : []),
          ...(v.imageUrl ? [v.imageUrl] : []),
        ]
          .map((u) => String(u || "").trim())
          .filter(Boolean)
      )
    );
    const meta: VariantExtraMeta = {
      optionType: String(v.optionType || (v.size ? "Size" : "Shade")).trim() || "Shade",
      images: cleanImages,
      ...(v.colorHex ? { colorHex: String(v.colorHex) } : {}),
    };
    if (v.id) {
      reg[`id:${v.id}`] = meta;
    }
    const keyPart = String(v.sku || v.name || v.size || "");
    if (keyPart) {
      reg[buildCompositeKey(productId, keyPart)] = meta;
    }
  }

  await saveVariantMetaRegistry(reg);
}

export function enrichProductVariantsWithMeta(product: any, reg: VariantMetaRegistry): any {
  if (!product || !Array.isArray(product.variants)) return product;
  const pid = String(product.id || "");
  const enrichedVariants = product.variants.map((v: any) => {
    const byId = v.id ? reg[`id:${v.id}`] : undefined;
    const bySku = v.sku ? reg[buildCompositeKey(pid, v.sku)] : undefined;
    const byName = v.name ? reg[buildCompositeKey(pid, v.name)] : undefined;
    const bySize = v.size ? reg[buildCompositeKey(pid, v.size)] : undefined;
    const meta = byId || bySku || byName || bySize;

    const mergedImages = Array.from(
      new Set(
        [
          ...(meta?.images || []),
          ...(Array.isArray(v.images) ? v.images : []),
          ...(v.imageUrl ? [v.imageUrl] : []),
        ]
          .map((u) => String(u || "").trim())
          .filter(Boolean)
      )
    );

    return {
      ...v,
      optionType: meta?.optionType || v.optionType || (v.size ? "Size" : "Shade"),
      colorHex: meta?.colorHex || v.colorHex || undefined,
      images: mergedImages,
      imageUrl: v.imageUrl || mergedImages[0] || "",
    };
  });

  return {
    ...product,
    variants: enrichedVariants,
  };
}
