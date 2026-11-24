/**
 * GlowGoodly Homepage & Admin Panel Centralized Static Image Mappings
 * Ensures 100% deterministic, zero-network, identical previews between
 * Homepage and Admin Panel (/valobasa).
 */

export const STATIC_CATEGORY_IMAGES: Record<string, string> = {
  makeup: "/images/categories/makeup.png",
  "k-beauty": "/images/categories/k-beauty.png",
  kbeauty: "/images/categories/k-beauty.png",
  haircare: "/images/categories/haircare.png",
  hair: "/images/categories/haircare.png",
  "hair-care": "/images/categories/haircare.png",
  "mom-baby": "/images/categories/mom-baby.png",
  mombaby: "/images/categories/mom-baby.png",
  "mom-&-baby": "/images/categories/mom-baby.png",
  skincare: "/images/categories/skincare.png",
  skin: "/images/categories/skincare.png",
  "skin-care": "/images/categories/skincare.png",
  accessories: "/images/categories/accessories.png",
  accessory: "/images/categories/accessories.png",
  undergarments: "/images/categories/undergarments.png",
  fragrance: "/images/categories/fragrance.png",
  perfume: "/images/categories/fragrance.png",
  combo: "/images/categories/combo.png",
  "personal-care": "/images/categories/personal-care.png",
  personalcare: "/images/categories/personal-care.png",
};

export const STATIC_CONCERN_CARDS: Array<{ id: string; title: string; image: string; link: string }> = [
  { id: "concern-acne", title: "Acne Treatment", image: "/images/concerns/acne-treatment.png", link: "/shop?category=skincare&sub=Acne%20Treatment" },
  { id: "concern-anti-aging", title: "Anti Aging", image: "/images/concerns/anti-aging.png", link: "/shop?category=skincare&sub=Anti%20Aging" },
  { id: "concern-dandruff", title: "Dandruff Solution", image: "/images/concerns/dandruff.png", link: "/shop?category=haircare&sub=Dandruff" },
  { id: "concern-dry-skin", title: "Dry Skin Treatment", image: "/images/concerns/dry-skin.png", link: "/shop?category=skincare&sub=Dry%20Skin" },
  { id: "concern-hair-fall", title: "Hair Fall Treatment", image: "/images/concerns/hair-fall.png", link: "/shop?category=haircare&sub=Hair%20Fall" },
  { id: "concern-oil-control", title: "Oil Control", image: "/images/concerns/oil-control.png", link: "/shop?category=skincare" },
  { id: "concern-pore-care", title: "Pore Care", image: "/images/concerns/pore-care.png", link: "/shop?category=skincare&sub=Pore%20Care" },
  { id: "concern-spot", title: "Spot Treatment", image: "/images/concerns/spot-treatment.png", link: "/shop?category=skincare" },
  { id: "concern-hair-thinning", title: "Hair Thinning", image: "/images/concerns/hair-thinning.png", link: "/shop?category=haircare" },
  { id: "concern-sun-burn", title: "Sun Burn", image: "/images/concerns/sun-burn.png", link: "/shop?category=skincare" },
];

export function getCategoryImage(slugOrName?: string | null): string {
  if (!slugOrName) return "/images/categories/skincare.png";
  const normalized = slugOrName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-");

  for (const [key, path] of Object.entries(STATIC_CATEGORY_IMAGES)) {
    if (normalized === key || normalized.includes(key) || key.includes(normalized)) {
      return path;
    }
  }
  return "/images/categories/skincare.png";
}

export function getConcernImage(titleOrSlug?: string | null): string {
  if (!titleOrSlug) return "/images/concerns/acne-treatment.png";
  const normalized = titleOrSlug.toLowerCase().trim();
  const matched = STATIC_CONCERN_CARDS.find(
    c => c.id === normalized || c.title.toLowerCase().includes(normalized) || normalized.includes(c.title.toLowerCase())
  );
  return matched ? matched.image : "/images/concerns/acne-treatment.png";
}
