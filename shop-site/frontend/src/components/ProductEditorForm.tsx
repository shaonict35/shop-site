"use client";

import React, { useEffect, useMemo, useState } from "react";
import { API_BASE, safeImageUrl } from "../utils/api";

export interface ProductEditorGalleryItem {
  id: string;
  url: string;
  isPrimary?: boolean;
}

export interface ProductEditorVariantItem {
  id: string;
  optionType: string;
  name: string;
  shadeColor?: string;
  sizeValue?: string;
  sku?: string;
  price: string | number;
  discountPrice?: string | number | null;
  costPrice?: string | number | null;
  stock: string | number;
  status?: "Active" | "OutOfStock" | "Disabled";
  images: string[];
  imageUrl?: string;
}

export interface ProductEditorFormData {
  id?: string;
  name: string;
  slug: string;
  shortDescription: string;
  description: string;
  brandId: string;
  categoryId: string;
  categoryIds: string[];
  subcategoryId?: string;
  tags: string;
  sku: string;
  status: string;
  isFeatured: boolean;
  isNewArrival: boolean;
  isBestSeller: boolean;
  campaignName: string;
  price: string;
  discountPrice: string;
  costPrice: string;
  stock: string;
  lowStockThreshold: string;
  ingredients?: string;
  howToUse?: string;
  skinType?: string;
  countryOfOrigin?: string;
  volume?: string;
  benefits?: string;
  images: ProductEditorGalleryItem[];
  imageUrl: string;
  imageUrl2?: string;
  imageUrl3?: string;
  imageUrl4?: string;
  variants: ProductEditorVariantItem[];
  metaTitle: string;
  metaDescription: string;
  metaKeywords: string;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  imageAltText: string;
  robotsIndex: "index" | "noindex";
  robotsFollow: "follow" | "nofollow";
}

const slugify = (s: string) =>
  String(s || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");

export function normalizeInitialProductForm(src?: any): ProductEditorFormData {
  const p = src || {};
  const rawGallery: ProductEditorGalleryItem[] = [];
  const pushImg = (u: string | undefined | null, isPrim = false, id?: string) => {
    const clean = String(u || "").trim();
    if (!clean || clean === "/placeholder-product.svg") return;
    if (!rawGallery.some((g) => g.url === clean)) {
      rawGallery.push({ id: id || `img-${Date.now()}-${rawGallery.length}`, url: clean, isPrimary: isPrim });
    }
  };
  if (Array.isArray(p.images) && p.images.length > 0) {
    p.images.forEach((im: any, idx: number) => {
      if (typeof im === "string") pushImg(im, idx === 0);
      else if (im?.url) pushImg(im.url, Boolean(im.isPrimary), im.id);
    });
  }
  if (p.imageUrl) pushImg(p.imageUrl, rawGallery.length === 0);
  if (p.imageUrl2) pushImg(p.imageUrl2, false);
  if (p.imageUrl3) pushImg(p.imageUrl3, false);
  if (p.imageUrl4) pushImg(p.imageUrl4, false);
  if (rawGallery.length > 0 && !rawGallery.some((x) => x.isPrimary)) {
    rawGallery[0].isPrimary = true;
  }

  const catId = p.categoryId || p.category?.id || "";
  const multiCatIds: string[] = Array.from(
    new Set([
      ...(Array.isArray(p.categoryIds) ? p.categoryIds.map((x: any) => String(x)) : []),
      ...(Array.isArray(p.categories) ? p.categories.map((c: any) => String(c?.id || "")).filter(Boolean) : []),
      ...(catId ? [String(catId)] : []),
    ])
  ).filter(Boolean);

  const vList: ProductEditorVariantItem[] = Array.isArray(p.variants)
    ? p.variants.map((v: any, idx: number) => {
        const imgs: string[] = Array.from(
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
          id: v.id || `var-${Date.now()}-${idx}`,
          optionType: v.optionType || (v.sizeValue ? "Size" : "Shade"),
          name: v.name || v.sizeValue || v.shadeColor || `Option ${idx + 1}`,
          shadeColor: v.shadeColor || "#e63b7a",
          sizeValue: v.sizeValue || "",
          sku: v.sku || "",
          price: v.price ?? p.price ?? "",
          discountPrice: v.discountPrice ?? "",
          costPrice: v.costPrice ?? "",
          stock: v.stock ?? p.stock ?? 50,
          status: v.status || (Number(v.stock ?? 1) > 0 ? "Active" : "OutOfStock"),
          images: imgs,
          imageUrl: imgs[0] || v.imageUrl || "",
        };
      })
    : [];

  return {
    id: p.id || "",
    name: p.name || "",
    slug: p.slug || "",
    shortDescription: p.shortDescription || "",
    description: p.description || "",
    brandId: p.brandId || p.brand?.id || "",
    categoryId: catId ? String(catId) : multiCatIds[0] || "",
    categoryIds: multiCatIds,
    subcategoryId: p.subcategoryId || "",
    tags: p.tags || "Authentic, 100% Original",
    sku: p.sku || "",
    status: p.status || "Active",
    isFeatured: Boolean(p.isFeatured),
    isNewArrival: Boolean(p.isNewArrival),
    isBestSeller: Boolean(p.isBestSeller),
    campaignName: p.campaignName || "",
    price: p.price !== undefined && p.price !== null ? String(p.price) : "",
    discountPrice: p.discountPrice !== undefined && p.discountPrice !== null ? String(p.discountPrice) : "",
    costPrice: p.costPrice !== undefined && p.costPrice !== null ? String(p.costPrice) : "",
    stock: p.stock !== undefined && p.stock !== null ? String(p.stock) : "50",
    lowStockThreshold: p.lowStockThreshold !== undefined && p.lowStockThreshold !== null ? String(p.lowStockThreshold) : "5",
    ingredients: p.ingredients || "",
    howToUse: p.howToUse || "",
    skinType: p.skinType || "All Skin Types",
    countryOfOrigin: p.countryOfOrigin || "South Korea",
    volume: p.volume || "",
    benefits: p.benefits || "",
    images: rawGallery,
    imageUrl: rawGallery.find((x) => x.isPrimary)?.url || rawGallery[0]?.url || p.imageUrl || "",
    variants: vList,
    metaTitle: p.metaTitle || "",
    metaDescription: p.metaDescription || "",
    metaKeywords: p.metaKeywords || "",
    canonicalUrl: p.canonicalUrl || "",
    ogTitle: p.ogTitle || "",
    ogDescription: p.ogDescription || "",
    ogImage: p.ogImage || "",
    imageAltText: p.imageAltText || "",
    robotsIndex: p.robotsIndex === "noindex" ? "noindex" : "index",
    robotsFollow: p.robotsFollow === "nofollow" ? "nofollow" : "follow",
  };
}

interface ProductEditorFormProps {
  mode: "create" | "edit";
  initialValue?: any;
  brands: any[];
  categories: any[];
  getAuthHeader: () => Record<string, string>;
  onSaved: (saved: any, actionStatus: string) => void;
  onCancel?: () => void;
}

export default function ProductEditorForm({
  mode,
  initialValue,
  brands,
  categories,
  getAuthHeader,
  onSaved,
  onCancel,
}: ProductEditorFormProps) {
  const [form, setForm] = useState<ProductEditorFormData>(() => normalizeInitialProductForm(initialValue));
  const [slugTouched, setSlugTouched] = useState<boolean>(Boolean(initialValue?.slug));
  const [activeSection, setActiveSection] = useState<"all" | "basic" | "images" | "variants" | "pricing" | "seo">("all");
  const [seoExpanded, setSeoExpanded] = useState<boolean>(mode === "edit");
  const [uploadingImages, setUploadingImages] = useState<boolean>(false);
  const [uploadingVarIdx, setUploadingVarIdx] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string>("");
  const [newGalleryUrl, setNewGalleryUrl] = useState<string>("");
  const [catDropdownOpen, setCatDropdownOpen] = useState<boolean>(false);
  const [catSearch, setCatSearch] = useState<string>("");
  const [newCategoryName, setNewCategoryName] = useState<string>("");
  const [addingCategory, setAddingCategory] = useState<boolean>(false);
  const [extraCategories, setExtraCategories] = useState<any[]>([]);
  const [liveFetchedBrands, setLiveFetchedBrands] = useState<any[]>([]);
  const [extraBrands, setExtraBrands] = useState<any[]>([]);
  const [brandSearch, setBrandSearch] = useState<string>("");
  const [showAddBrandBox, setShowAddBrandBox] = useState<boolean>(false);
  const [newBrandName, setNewBrandName] = useState<string>("");
  const [addingBrand, setAddingBrand] = useState<boolean>(false);

  // Always fetch complete merged brand list directly so zero brands go missing when adding/editing products
  useEffect(() => {
    let active = true;
    const loadAllBrands = async () => {
      try {
        const resAdmin = await fetch(`${API_BASE}/admin/brands?t=${Date.now()}`, {
          headers: getAuthHeader(),
          cache: "no-store",
        }).catch(() => null);
        const resPub = await fetch(`${API_BASE}/brands?bypass=true&t=${Date.now()}`, {
          cache: "no-store",
        }).catch(() => null);
        const listA = resAdmin && resAdmin.ok ? await resAdmin.json().catch(() => []) : [];
        const listB = resPub && resPub.ok ? await resPub.json().catch(() => []) : [];
        if (!active) return;
        const combined = [
          ...(Array.isArray(listA) ? listA : []),
          ...(Array.isArray(listB) ? listB : []),
        ];
        if (combined.length > 0) setLiveFetchedBrands(combined);
      } catch (_) {}
    };
    loadAllBrands();
    return () => { active = false; };
  }, []);

  const availableBrands = useMemo(() => {
    const base = [
      ...(Array.isArray(brands) ? brands : []),
      ...liveFetchedBrands,
      ...extraBrands,
    ];
    const result: any[] = [];
    const seenNames = new Set<string>();
    for (const b of base) {
      if (!b || !b.name) continue;
      const key = String(b.name).trim().toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      result.push(b);
    }
    return result.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [brands, liveFetchedBrands, extraBrands]);

  const handleQuickAddBrand = async () => {
    const clean = newBrandName.trim();
    if (!clean || addingBrand) return;
    setAddingBrand(true);
    try {
      const res = await fetch(`${API_BASE}/admin/brands`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeader() },
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json().catch(() => ({}));
      const created = data?.brand || data;
      const newId = String(created?.id || slugify(clean));
      const entry = { id: newId, name: created?.name || clean, slug: created?.slug || slugify(clean) };
      setExtraBrands((prev) => (prev.some((x) => x.id === newId || x.name.toLowerCase() === entry.name.toLowerCase()) ? prev : [...prev, entry]));
      setForm((prev) => ({ ...prev, brandId: newId }));
      setNewBrandName("");
      setShowAddBrandBox(false);
    } catch (err: any) {
      setValidationError(err?.message || "Failed to add brand");
    } finally {
      setAddingBrand(false);
    }
  };

  const availableCategories = useMemo(() => {
    const base = [...(Array.isArray(categories) ? categories : []), ...extraCategories];
    const specials = [
      { id: "cat-makeup", name: "Makeup", slug: "makeup" },
      { id: "cat-skin", name: "Skin Care", slug: "skincare" },
      { id: "cat-combo", name: "Combo Deals", slug: "combo" },
      { id: "cat-clearance", name: "Clearance Sale", slug: "clearance-sale" },
      { id: "cat-exclusive", name: "Exclusive Offer", slug: "exclusive-offer" },
      { id: "cat-bogo", name: "BOGO", slug: "bogo" },
    ];
    for (const sp of specials) {
      if (!base.some((c) => c.id === sp.id || String(c.slug || "").toLowerCase() === sp.slug)) {
        base.push(sp);
      }
    }
    return base;
  }, [categories, extraCategories]);

  const uploadImagesToBackend = async (files: FileList | File[]): Promise<string[]> => {
    const arr = Array.from(files || []).filter(Boolean);
    if (arr.length === 0) return [];
    const fd = new FormData();
    arr.forEach((f) => fd.append("images", f));
    const res = await fetch(`${API_BASE}/admin/products/upload-image`, {
      method: "POST",
      headers: { ...getAuthHeader() },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
    }
    if (Array.isArray(data.urls) && data.urls.length > 0) return data.urls;
    if (data.url) return [data.url];
    return [];
  };

  const handleGalleryUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingImages(true);
    setValidationError("");
    try {
      const urls = await uploadImagesToBackend(files);
      setForm((prev) => {
        const next = [...prev.images];
        for (const u of urls) {
          if (!next.some((x) => x.url === u)) {
            next.push({ id: `img-${Date.now()}-${next.length}`, url: u, isPrimary: next.length === 0 });
          }
        }
        const primaryUrl = next.find((x) => x.isPrimary)?.url || next[0]?.url || prev.imageUrl;
        return { ...prev, images: next, imageUrl: primaryUrl };
      });
    } catch (err: any) {
      setValidationError(err?.message || "Image upload failed");
    } finally {
      setUploadingImages(false);
    }
  };

  const handleReplaceGalleryImage = async (idx: number, file: File) => {
    setUploadingImages(true);
    try {
      const urls = await uploadImagesToBackend([file]);
      if (urls[0]) {
        setForm((prev) => {
          const next = [...prev.images];
          const wasPrim = next[idx]?.isPrimary;
          next[idx] = { ...next[idx], url: urls[0], isPrimary: wasPrim };
          const primaryUrl = next.find((x) => x.isPrimary)?.url || next[0]?.url || "";
          return { ...prev, images: next, imageUrl: primaryUrl };
        });
      }
    } catch (err: any) {
      setValidationError(err?.message || "Replace image failed");
    } finally {
      setUploadingImages(false);
    }
  };

  const setPrimaryGalleryImage = (idx: number) => {
    setForm((prev) => {
      const next = prev.images.map((im, i) => ({ ...im, isPrimary: i === idx }));
      return { ...prev, images: next, imageUrl: next[idx]?.url || prev.imageUrl };
    });
  };

  const moveGalleryImage = (idx: number, dir: -1 | 1) => {
    setForm((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.images.length) return prev;
      const next = [...prev.images];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...prev, images: next, imageUrl: next.find((x) => x.isPrimary)?.url || next[0]?.url || "" };
    });
  };

  const removeGalleryImage = (idx: number) => {
    setForm((prev) => {
      const next = prev.images.filter((_, i) => i !== idx);
      if (next.length > 0 && !next.some((x) => x.isPrimary)) next[0].isPrimary = true;
      return { ...prev, images: next, imageUrl: next.find((x) => x.isPrimary)?.url || next[0]?.url || "" };
    });
  };

  const toggleCategory = (catId: string) => {
    setForm((prev) => {
      const exists = prev.categoryIds.includes(catId);
      const nextIds = exists ? prev.categoryIds.filter((x) => x !== catId) : [...prev.categoryIds, catId];
      const nextPrimary = nextIds.includes(prev.categoryId) ? prev.categoryId : nextIds[0] || "";
      return { ...prev, categoryIds: nextIds, categoryId: nextPrimary };
    });
  };

  const handleQuickAddCategory = async () => {
    const clean = newCategoryName.trim();
    if (!clean || addingCategory) return;
    setAddingCategory(true);
    setValidationError("");
    try {
      const res = await fetch(`${API_BASE}/admin/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeader() },
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json().catch(() => ({}));
      const created = data?.category || data;
      const newId = String(created?.id || `cat-${slugify(clean)}`);
      const newEntry = { id: newId, name: created?.name || clean, slug: created?.slug || slugify(clean) };
      setExtraCategories((prev) => (prev.some((c) => c.id === newId) ? prev : [...prev, newEntry]));
      setForm((prev) => {
        const nextIds = prev.categoryIds.includes(newId) ? prev.categoryIds : [...prev.categoryIds, newId];
        return { ...prev, categoryIds: nextIds, categoryId: prev.categoryId || newId };
      });
      setNewCategoryName("");
    } catch (err: any) {
      setValidationError(err?.message || "Failed to create category");
    } finally {
      setAddingCategory(false);
    }
  };

  const generateSeoDefaults = () => {
    const cleanName = form.name.trim() || "GlowGoodly Product";
    const s = slugify(form.slug || cleanName);
    const primImg = form.images.find((x) => x.isPrimary)?.url || form.images[0]?.url || form.imageUrl || "";
    const shortTxt = (form.shortDescription || form.description || "").replace(/<[^>]*>?/gm, "").trim();
    const metaDesc = shortTxt
      ? `${shortTxt.slice(0, 115)} — 100% Authentic at GlowGoodly BD.`
      : `Buy 100% authentic ${cleanName} in Bangladesh at best price. Fast Cash on Delivery from GlowGoodly.`;
    setForm((prev) => ({
      ...prev,
      slug: s,
      metaTitle: `${cleanName} — Price in BD | GlowGoodly`.slice(0, 65),
      metaDescription: metaDesc.slice(0, 160),
      metaKeywords: prev.metaKeywords || `${cleanName.toLowerCase()}, buy ${cleanName.toLowerCase()} bd, authentic cosmetics bangladesh, glowgoodly`,
      canonicalUrl: `https://shop.glowgoodly.com/product/${s}`,
      ogTitle: `${cleanName} | GlowGoodly Bangladesh`,
      ogDescription: metaDesc.slice(0, 160),
      ogImage: prev.ogImage || primImg,
      imageAltText: prev.imageAltText || `${cleanName} - Authentic Product Packshot`,
    }));
  };

  const handleSubmit = async (targetStatus: "Draft" | "Active" | "Current") => {
    if (isSubmitting) return;
    setValidationError("");

    if (!form.name.trim()) {
      setValidationError("Product Name is required.");
      return;
    }
    if (!form.brandId) {
      setValidationError("Please select a Brand.");
      return;
    }
    if (form.categoryIds.length === 0 && !form.categoryId) {
      setValidationError("Please assign at least one Category.");
      return;
    }
    const priceNum = parseFloat(form.price);
    if (isNaN(priceNum) || priceNum < 0) {
      if (form.variants.length === 0 || !form.variants[0].price) {
        setValidationError("Please enter a valid Regular Price.");
        return;
      }
    }
    const saleNum = form.discountPrice ? parseFloat(form.discountPrice) : null;
    if (saleNum !== null && !isNaN(priceNum) && saleNum > priceNum) {
      setValidationError("Sale Price cannot be greater than Regular Price.");
      return;
    }

    const finalStatus = targetStatus === "Current" ? form.status || "Active" : targetStatus;
    const finalSlug = slugify(form.slug || form.name);
    const orderedImgs = form.images.length > 0 ? form.images : (form.imageUrl ? [{ id: "img-primary", url: form.imageUrl, isPrimary: true }] : []);
    const primaryImg = orderedImgs.find((x) => x.isPrimary)?.url || orderedImgs[0]?.url || form.imageUrl || "";
    const autoSeoTitle = form.metaTitle.trim() || `${form.name.trim()} | GlowGoodly`;
    const autoSeoDesc = form.metaDescription.trim() || (form.shortDescription || form.description || `Buy authentic ${form.name.trim()} at GlowGoodly Bangladesh.`).slice(0, 160);

    const primaryCategoryId = form.categoryId || form.categoryIds[0];
    const allCatIds = Array.from(new Set([primaryCategoryId, ...form.categoryIds].filter(Boolean)));

    const payload = {
      ...form,
      slug: finalSlug,
      status: finalStatus,
      isActive: finalStatus === "Active",
      categoryId: primaryCategoryId,
      categoryIds: allCatIds,
      imageUrl: primaryImg,
      imageUrl2: orderedImgs[1]?.url || "",
      imageUrl3: orderedImgs[2]?.url || "",
      imageUrl4: orderedImgs[3]?.url || "",
      images: orderedImgs,
      price: isNaN(priceNum) ? Number(form.variants[0]?.price || 0) : priceNum,
      discountPrice: saleNum,
      costPrice: form.costPrice ? parseFloat(form.costPrice) : null,
      stock: Math.max(0, parseInt(form.stock || "0", 10) || 0),
      lowStockThreshold: Math.max(0, parseInt(form.lowStockThreshold || "5", 10) || 5),
      metaTitle: autoSeoTitle,
      metaDescription: autoSeoDesc,
      ogTitle: form.ogTitle || autoSeoTitle,
      ogDescription: form.ogDescription || autoSeoDesc,
      ogImage: form.ogImage || primaryImg,
      canonicalUrl: form.canonicalUrl || `https://shop.glowgoodly.com/product/${finalSlug}`,
      imageAltText: form.imageAltText || form.name.trim(),
      variants: form.variants.map((v, idx) => ({
        ...v,
        sku: v.sku || (form.sku ? `${form.sku}-${idx + 1}` : undefined),
        price: v.price !== "" ? Number(v.price) : (isNaN(priceNum) ? 0 : priceNum),
        discountPrice: v.discountPrice !== "" && v.discountPrice !== null ? Number(v.discountPrice) : null,
        costPrice: v.costPrice !== "" && v.costPrice !== null ? Number(v.costPrice) : null,
        stock: v.stock !== "" ? Math.max(0, parseInt(String(v.stock), 10) || 0) : 0,
        images: Array.isArray(v.images) ? v.images : v.imageUrl ? [v.imageUrl] : [],
        imageUrl: (Array.isArray(v.images) && v.images[0]) || v.imageUrl || "",
      })),
    };

    setIsSubmitting(true);
    try {
      const isEdit = mode === "edit" && Boolean(form.id);
      const endpoint = isEdit ? `${API_BASE}/admin/products/${form.id}` : `${API_BASE}/products`;
      const method = isEdit ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json", ...getAuthHeader() },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setValidationError(data.error || `Failed to save product (HTTP ${res.status})`);
        return;
      }
      onSaved(data, finalStatus);
      if (mode === "create") {
        setForm(normalizeInitialProductForm());
        setSlugTouched(false);
        setValidationError("");
      }
    } catch (err: any) {
      setValidationError(err?.message || "Network error saving product.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const showSection = (k: typeof activeSection) => activeSection === "all" || activeSection === k;
  const metaTitleLen = form.metaTitle.length;
  const metaDescLen = form.metaDescription.length;
  const regP = parseFloat(form.price) || 0;
  const saleP = parseFloat(form.discountPrice) || 0;
  const discountPct = regP > 0 && saleP > 0 && regP > saleP ? Math.round(((regP - saleP) / regP) * 100) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Top Bar: Section Navigation Pills */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", padding: "10px", backgroundColor: "#f8fafc", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
        {[
          { key: "all", label: "📋 All Sections" },
          { key: "basic", label: "🏷️ Basic Info & Categories" },
          { key: "images", label: `📸 Images (${form.images.length})` },
          { key: "variants", label: `🎨 Variants (${form.variants.length})` },
          { key: "pricing", label: "💰 Pricing & Stock" },
          { key: "seo", label: "🔍 SEO Settings" },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setActiveSection(t.key as any);
              if (t.key === "seo") setSeoExpanded(true);
            }}
            style={{
              padding: "6px 12px",
              borderRadius: "20px",
              border: "none",
              fontSize: "12px",
              fontWeight: "800",
              cursor: "pointer",
              backgroundColor: activeSection === t.key ? "#e63b7a" : "#ffffff",
              color: activeSection === t.key ? "#ffffff" : "#334155",
              boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {validationError && (
        <div style={{ backgroundColor: "#fef2f2", border: "1.5px solid #fca5a5", color: "#b91c1c", padding: "12px 16px", borderRadius: "8px", fontSize: "13px", fontWeight: "700" }}>
          ⚠️ {validationError}
        </div>
      )}

      {/* 1. BASIC INFORMATION & MULTI-CATEGORY ASSIGNMENT */}
      {showSection("basic") && (
        <div style={{ backgroundColor: "#f8fafc", padding: "18px", borderRadius: "10px", border: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ fontSize: "14px", fontWeight: "800", color: "#0f172a" }}>🏷️ 1. Basic Product Information</div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "12px" }}>
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>Product Name *</label>
              <input
                value={form.name}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name: val,
                    slug: slugTouched ? prev.slug : slugify(val),
                  }));
                }}
                placeholder="e.g. CeraVe Foaming Facial Cleanser 236ml"
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13.5px" }}
              />
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155" }}>Product URL Slug</label>
                <button
                  type="button"
                  onClick={() => {
                    setSlugTouched(false);
                    setForm((prev) => ({ ...prev, slug: slugify(prev.name) }));
                  }}
                  style={{ fontSize: "10.5px", color: "#0284c7", background: "none", border: "none", fontWeight: "800", cursor: "pointer" }}
                >
                  Auto-generate
                </button>
              </div>
              <input
                value={form.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setForm({ ...form, slug: slugify(e.target.value) });
                }}
                placeholder="cerave-foaming-cleanser"
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px", fontFamily: "monospace" }}
              />
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155" }}>
                  Brand * <span style={{ fontSize: "11px", color: "#0284c7", fontWeight: "700" }}>({availableBrands.length} total)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddBrandBox((v) => !v)}
                  style={{ fontSize: "10.5px", color: "#e63b7a", background: "none", border: "none", fontWeight: "800", cursor: "pointer" }}
                >
                  {showAddBrandBox ? "Close" : "+ New Brand"}
                </button>
              </div>
              <input
                type="text"
                value={brandSearch}
                onChange={(e) => setBrandSearch(e.target.value)}
                placeholder="🔍 Search brand name..."
                style={{ width: "100%", padding: "6px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", marginBottom: "6px", backgroundColor: "#fff" }}
              />
              <select
                value={form.brandId}
                onChange={(e) => setForm({ ...form, brandId: e.target.value })}
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px", backgroundColor: "#fff" }}
              >
                <option value="">-- Select Brand ({availableBrands.length} brands loaded) --</option>
                {availableBrands
                  .filter((b: any) => !brandSearch.trim() || String(b.name || "").toLowerCase().includes(brandSearch.trim().toLowerCase()))
                  .map((b: any) => (
                    <option key={b.id || b.name} value={b.id || b.name}>{b.name}</option>
                  ))}
              </select>
              {showAddBrandBox && (
                <div style={{ display: "flex", gap: "6px", marginTop: "6px" }}>
                  <input
                    type="text"
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                    placeholder="Enter new brand name..."
                    style={{ flex: 1, padding: "6px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }}
                  />
                  <button
                    type="button"
                    disabled={addingBrand || !newBrandName.trim()}
                    onClick={handleQuickAddBrand}
                    style={{ padding: "6px 12px", borderRadius: "6px", border: "none", backgroundColor: "#0f172a", color: "#fff", fontSize: "11.5px", fontWeight: "800", cursor: "pointer" }}
                  >
                    {addingBrand ? "..." : "+ Add"}
                  </button>
                </div>
              )}
            </div>

            <div>
              <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>SKU / Product Code</label>
              <input
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="e.g. GG-CRV-236"
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px" }}
              />
            </div>

            <div>
              <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>Product Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px", backgroundColor: "#fff" }}
              >
                <option value="Active">🟢 Active (Live on Store)</option>
                <option value="Draft">📝 Draft (Hidden)</option>
                <option value="Inactive">⏸️ Inactive (Hidden)</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>Tags</label>
              <input
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="Vegan, Authentic, Bestseller"
                style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px" }}
              />
            </div>
          </div>

          {/* MULTIPLE CATEGORY ASSIGNMENT (Searchable Dropdown + Multi-Select + Quick Add) */}
          <div style={{ backgroundColor: "#ffffff", padding: "12px 14px", borderRadius: "8px", border: "1px solid #cbd5e1", position: "relative" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
              <label style={{ fontSize: "12.5px", fontWeight: "800", color: "#0f172a" }}>
                📂 Assign Multiple Categories * ({form.categoryIds.length} selected)
              </label>
              {form.categoryIds.length > 0 && (
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  style={{ padding: "4px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "11.5px", fontWeight: "700" }}
                >
                  {form.categoryIds.map((cid) => {
                    const found = availableCategories.find((c) => c.id === cid || c.name === cid);
                    return (
                      <option key={cid} value={cid}>
                        Primary: {found?.name || cid}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>

            {/* Selected Category Chips */}
            {form.categoryIds.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "10px" }}>
                {form.categoryIds.map((cid) => {
                  const found = availableCategories.find((c) => String(c.id || c.slug || c.name) === cid || c.name === cid);
                  const isPrim = form.categoryId === cid;
                  return (
                    <span
                      key={cid}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "4px 10px",
                        borderRadius: "999px",
                        backgroundColor: isPrim ? "#fdf2f8" : "#f1f5f9",
                        border: isPrim ? "1.5px solid #e63b7a" : "1px solid #cbd5e1",
                        color: isPrim ? "#be185d" : "#1e293b",
                        fontSize: "11.5px",
                        fontWeight: "700",
                      }}
                    >
                      <span>{found?.name || cid}</span>
                      {isPrim && <span style={{ fontSize: "9.5px", backgroundColor: "#e63b7a", color: "#fff", padding: "1px 5px", borderRadius: "8px" }}>Primary</span>}
                      <button
                        type="button"
                        onClick={() => toggleCategory(cid)}
                        aria-label={`Remove ${found?.name || cid}`}
                        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: "#64748b", fontWeight: "900", fontSize: "12px", lineHeight: 1 }}
                      >
                        ✕
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {/* Searchable Dropdown Trigger */}
            <button
              type="button"
              onClick={() => setCatDropdownOpen((v) => !v)}
              style={{
                width: "100%",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "9px 12px",
                borderRadius: "7px",
                border: "1.5px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                color: "#334155",
                fontSize: "12.5px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              <span>
                {form.categoryIds.length === 0
                  ? "-- Select & Search Categories (Multiple Allowed) --"
                  : `${form.categoryIds.length} Category Selected — Click to Add / Search`}
              </span>
              <span>{catDropdownOpen ? "▲" : "▼"}</span>
            </button>

            {catDropdownOpen && (
              <div
                style={{
                  marginTop: "6px",
                  border: "1.5px solid #cbd5e1",
                  borderRadius: "8px",
                  backgroundColor: "#ffffff",
                  boxShadow: "0 10px 24px rgba(15, 23, 42, 0.1)",
                  padding: "10px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                {/* Search Categories Input */}
                <input
                  type="text"
                  value={catSearch}
                  onChange={(e) => setCatSearch(e.target.value)}
                  placeholder="🔍 Search categories (e.g. Makeup, Serum, Combo, Exclusive)..."
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px", outline: "none" }}
                />

                {/* Filtered Multi-Select Category Options */}
                <div style={{ maxHeight: "210px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "4px", paddingRight: "4px" }}>
                  {(() => {
                    const q = catSearch.trim().toLowerCase();
                    const filteredCats = availableCategories.filter((c: any) =>
                      !q || String(c.name || "").toLowerCase().includes(q) || String(c.slug || "").toLowerCase().includes(q)
                    );
                    if (filteredCats.length === 0) {
                      return (
                        <div style={{ padding: "10px", fontSize: "12px", color: "#64748b", textAlign: "center" }}>
                          No category matched "{catSearch}". Add it below!
                        </div>
                      );
                    }
                    return filteredCats.map((c: any) => {
                      const cid = String(c.id || c.slug || c.name);
                      const checked = form.categoryIds.includes(cid);
                      return (
                        <label
                          key={cid}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "8px",
                            padding: "6px 10px",
                            borderRadius: "6px",
                            backgroundColor: checked ? "#fdf2f8" : "transparent",
                            color: checked ? "#be185d" : "#1e293b",
                            fontSize: "12.5px",
                            fontWeight: checked ? "800" : "600",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCategory(cid)}
                              style={{ accentColor: "#e63b7a" }}
                            />
                            <span>{c.name}</span>
                          </span>
                          {checked && <span style={{ fontSize: "11px", color: "#e63b7a" }}>✓ Added</span>}
                        </label>
                      );
                    });
                  })()}
                </div>

                {/* Quick Add Category Bar */}
                <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: "8px", display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="+ New category name (e.g. Korean Serums)"
                    style={{ flex: 1, minWidth: "180px", padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }}
                  />
                  <button
                    type="button"
                    disabled={addingCategory || !newCategoryName.trim()}
                    onClick={handleQuickAddCategory}
                    style={{
                      padding: "7px 14px",
                      borderRadius: "6px",
                      border: "none",
                      backgroundColor: !newCategoryName.trim() ? "#cbd5e1" : "#0f172a",
                      color: "#ffffff",
                      fontSize: "12px",
                      fontWeight: "800",
                      cursor: addingCategory || !newCategoryName.trim() ? "not-allowed" : "pointer",
                    }}
                  >
                    {addingCategory ? "Adding..." : "+ Add Category"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatDropdownOpen(false)}
                    style={{
                      padding: "7px 12px",
                      borderRadius: "6px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#f8fafc",
                      color: "#334155",
                      fontSize: "12px",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: "18px", flexWrap: "wrap", padding: "8px 12px", backgroundColor: "#ffffff", borderRadius: "7px", border: "1px solid #e2e8f0" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: "700", cursor: "pointer" }}>
              <input type="checkbox" checked={form.isFeatured} onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })} style={{ accentColor: "#e63b7a" }} />
              ⭐ Featured Product
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: "700", cursor: "pointer" }}>
              <input type="checkbox" checked={form.isNewArrival} onChange={(e) => setForm({ ...form, isNewArrival: e.target.checked })} style={{ accentColor: "#e63b7a" }} />
              ✨ New Arrival
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: "700", cursor: "pointer" }}>
              <input type="checkbox" checked={form.isBestSeller} onChange={(e) => setForm({ ...form, isBestSeller: e.target.checked })} style={{ accentColor: "#e63b7a" }} />
              🔥 Best Seller
            </label>
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>Short Description</label>
            <input
              value={form.shortDescription}
              onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
              placeholder="1-line product summary displayed near the title"
              style={{ width: "100%", padding: "9px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px" }}
            />
          </div>

          <div>
            <label style={{ fontSize: "12px", fontWeight: "800", color: "#334155", display: "block", marginBottom: "4px" }}>Full Product Description</label>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Complete product overview, benefits, usage notes & dermatologist highlights..."
              style={{ width: "100%", padding: "10px 12px", borderRadius: "7px", border: "1.5px solid #cbd5e1", fontSize: "13px" }}
            />
          </div>
        </div>
      )}

      {/* 2. PRODUCT IMAGES & GALLERY */}
      {showSection("images") && (
        <div style={{ backgroundColor: "#faf5ff", padding: "18px", borderRadius: "10px", border: "1.5px solid #e9d5ff", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <div style={{ fontSize: "14px", fontWeight: "800", color: "#6b21a8" }}>📸 2. Product Images &amp; Gallery</div>
              <div style={{ fontSize: "11.5px", color: "#7e22ce" }}>Upload multiple images directly from PC/Mobile, reorder, replace, remove, or set the Primary featured photo.</div>
            </div>
            <label style={{ backgroundColor: "#7c3aed", color: "#ffffff", padding: "8px 16px", borderRadius: "8px", fontSize: "12.5px", fontWeight: "800", cursor: "pointer" }}>
              {uploadingImages ? "⏳ Uploading..." : "📤 Upload Images from PC"}
              <input
                type="file"
                accept="image/*"
                multiple
                style={{ display: "none" }}
                onChange={(e) => {
                  handleGalleryUpload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div style={{ display: "flex", gap: "8px" }}>
            <input
              type="text"
              value={newGalleryUrl}
              onChange={(e) => setNewGalleryUrl(e.target.value)}
              placeholder="Or paste an image URL (/uploads/... or https://...) and click Add"
              style={{ flex: 1, padding: "7px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }}
            />
            <button
              type="button"
              onClick={() => {
                const u = newGalleryUrl.trim();
                if (!u) return;
                setForm((prev) => {
                  if (prev.images.some((x) => x.url === u)) return prev;
                  const next = [...prev.images, { id: `img-url-${Date.now()}`, url: u, isPrimary: prev.images.length === 0 }];
                  return { ...prev, images: next, imageUrl: next.find((x) => x.isPrimary)?.url || u };
                });
                setNewGalleryUrl("");
              }}
              style={{ backgroundColor: "#0284c7", color: "#fff", border: "none", padding: "7px 14px", borderRadius: "6px", fontSize: "12px", fontWeight: "800", cursor: "pointer" }}
            >
              + Add URL
            </button>
          </div>

          {form.images.length === 0 ? (
            <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8", backgroundColor: "#fff", borderRadius: "8px", border: "1px dashed #cbd5e1", fontSize: "12.5px" }}>
              No product images added yet. Click &ldquo;Upload Images from PC&rdquo; above.
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "12px" }}>
              {form.images.map((img, idx) => (
                <div
                  key={`${img.url}-${idx}`}
                  style={{
                    border: img.isPrimary ? "2px solid #e63b7a" : "1px solid #cbd5e1",
                    borderRadius: "8px",
                    backgroundColor: "#ffffff",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <div style={{ height: "110px", backgroundColor: "#f8fafc", position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <img src={safeImageUrl(img.url)} alt={`Gallery ${idx + 1}`} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                    {img.isPrimary && (
                      <span style={{ position: "absolute", top: "5px", left: "5px", backgroundColor: "#e63b7a", color: "#fff", fontSize: "9px", fontWeight: "900", padding: "2px 6px", borderRadius: "6px" }}>
                        ⭐ PRIMARY
                      </span>
                    )}
                  </div>
                  <div style={{ padding: "6px", display: "flex", gap: "4px", justifyContent: "space-between", flexWrap: "wrap", borderTop: "1px solid #f1f5f9" }}>
                    {!img.isPrimary && (
                      <button type="button" onClick={() => setPrimaryGalleryImage(idx)} style={{ fontSize: "10px", fontWeight: "800", padding: "3px 6px", borderRadius: "4px", border: "1px solid #fbcfe8", backgroundColor: "#fdf2f8", color: "#be185d", cursor: "pointer" }}>
                        Set Primary
                      </button>
                    )}
                    <button type="button" disabled={idx === 0} onClick={() => moveGalleryImage(idx, -1)} style={{ fontSize: "10px", padding: "3px 5px", borderRadius: "4px", border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", cursor: idx === 0 ? "not-allowed" : "pointer" }}>⬅️</button>
                    <button type="button" disabled={idx === form.images.length - 1} onClick={() => moveGalleryImage(idx, 1)} style={{ fontSize: "10px", padding: "3px 5px", borderRadius: "4px", border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", cursor: idx === form.images.length - 1 ? "not-allowed" : "pointer" }}>➡️</button>
                    <label title="Replace Image" style={{ fontSize: "10px", padding: "3px 6px", borderRadius: "4px", border: "1px solid #cbd5e1", backgroundColor: "#eff6ff", cursor: "pointer" }}>
                      🔄
                      <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleReplaceGalleryImage(idx, f); e.target.value = ""; }} />
                    </label>
                    <button type="button" onClick={() => removeGalleryImage(idx)} style={{ fontSize: "10px", padding: "3px 6px", borderRadius: "4px", border: "none", backgroundColor: "#fee2e2", color: "#dc2626", fontWeight: "900", cursor: "pointer" }}>🗑️</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. PRICING & STOCK (+ Campaign / Formula Basics) */}
      {showSection("pricing") && (
        <div style={{ backgroundColor: "#f0fdf4", padding: "18px", borderRadius: "10px", border: "1px solid #bbf7d0", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: "14px", fontWeight: "800", color: "#166534" }}>💰 3. Pricing, Stock &amp; Beauty Details</div>
            {discountPct > 0 && (
              <span style={{ backgroundColor: "#15803d", color: "#fff", padding: "3px 10px", borderRadius: "16px", fontSize: "11px", fontWeight: "900" }}>
                {discountPct}% OFF
              </span>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))", gap: "10px" }}>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Regular Price (৳) *</label>
              <input type="number" min="0" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="1250" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "13px" }} />
            </div>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Sale Price (৳)</label>
              <input type="number" min="0" value={form.discountPrice} onChange={(e) => setForm({ ...form, discountPrice: e.target.value })} placeholder="990" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "13px" }} />
            </div>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Cost Price (৳)</label>
              <input type="number" min="0" value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} placeholder="750" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "13px" }} />
            </div>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Stock Quantity *</label>
              <input type="number" min="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} placeholder="50" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "13px" }} />
            </div>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Low Stock Alert</label>
              <input type="number" min="0" value={form.lowStockThreshold} onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })} style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "13px" }} />
            </div>
            <div>
              <label style={{ fontSize: "11.5px", fontWeight: "800", color: "#166534", display: "block", marginBottom: "3px" }}>Campaign Tag</label>
              <select value={form.campaignName} onChange={(e) => setForm({ ...form, campaignName: e.target.value })} style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1.5px solid #86efac", fontSize: "12.5px", backgroundColor: "#fff" }}>
                <option value="">None</option>
                <option value="COMBO">COMBO</option>
                <option value="CLEARANCE">CLEARANCE SALE</option>
                <option value="EXCLUSIVE">EXCLUSIVE OFFER</option>
                <option value="BOGO">BOGO</option>
                <option value="OFFERS">LIMITED OFFERS</option>
              </select>
            </div>
          </div>

          {/* Formula Details Preserved */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", paddingTop: "8px", borderTop: "1px solid #bbf7d0" }}>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>Skin Type</label>
              <input value={form.skinType || ""} onChange={(e) => setForm({ ...form, skinType: e.target.value })} placeholder="All Skin Types" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>Origin Country</label>
              <input value={form.countryOfOrigin || ""} onChange={(e) => setForm({ ...form, countryOfOrigin: e.target.value })} placeholder="South Korea" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>Volume / Weight</label>
              <input value={form.volume || ""} onChange={(e) => setForm({ ...form, volume: e.target.value })} placeholder="e.g. 50ml" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>Key Benefits</label>
              <input value={form.benefits || ""} onChange={(e) => setForm({ ...form, benefits: e.target.value })} placeholder="Hydrating, Soothing" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>INCI Ingredients</label>
              <textarea rows={2} value={form.ingredients || ""} onChange={(e) => setForm({ ...form, ingredients: e.target.value })} placeholder="Aqua, Glycerin..." style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
            <div>
              <label style={{ fontSize: "11px", fontWeight: "700", color: "#1e3a8a", display: "block", marginBottom: "3px" }}>How To Use</label>
              <textarea rows={2} value={form.howToUse || ""} onChange={(e) => setForm({ ...form, howToUse: e.target.value })} placeholder="1. Apply..." style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }} />
            </div>
          </div>
        </div>
      )}

      {/* 4. VARIANT MANAGEMENT + PER-VARIANT IMAGE UPLOAD */}
      {showSection("variants") && (
        <div style={{ backgroundColor: "#fdf2f8", padding: "18px", borderRadius: "10px", border: "1.5px dashed #f472b6", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <div>
              <div style={{ fontSize: "14px", fontWeight: "800", color: "#be185d" }}>🎨 4. Variants &amp; Variant Images Manager</div>
              <div style={{ fontSize: "11.5px", color: "#9d174d" }}>Add Shades (01, 02), Sizes (10ml, 30ml, 50ml, 100ml), Weight, or Package options with dedicated images, SKU, price, sale price, stock &amp; status.</div>
            </div>
            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  variants: [
                    ...prev.variants,
                    {
                      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      optionType: "Size",
                      name: `${prev.variants.length === 0 ? "30ml" : `Option ${prev.variants.length + 1}`}`,
                      shadeColor: "#e63b7a",
                      sku: prev.sku ? `${form.sku}-${prev.variants.length + 1}` : "",
                      price: prev.price || "0",
                      discountPrice: prev.discountPrice || "",
                      stock: prev.stock || "50",
                      status: "Active",
                      images: [],
                      imageUrl: "",
                    },
                  ],
                }))
              }
              style={{ backgroundColor: "#e63b7a", color: "#fff", border: "none", padding: "8px 16px", borderRadius: "7px", fontSize: "12.5px", fontWeight: "800", cursor: "pointer" }}
            >
              + Add Variant
            </button>
          </div>

          {form.variants.length === 0 ? (
            <div style={{ fontSize: "12.5px", color: "#94a3b8", textAlign: "center", padding: "16px", backgroundColor: "#fff", borderRadius: "8px", border: "1px dashed #cbd5e1" }}>
              No variants configured yet. Single default price &amp; stock will apply unless you click &ldquo;+ Add Variant&rdquo;.
            </div>
          ) : (
            form.variants.map((v, vIdx) => {
              const updateV = (patch: Partial<ProductEditorVariantItem>) => {
                setForm((prev) => {
                  const next = [...prev.variants];
                  next[vIdx] = { ...next[vIdx], ...patch };
                  return { ...prev, variants: next };
                });
              };
              const vImgs = v.images || [];
              return (
                <div key={v.id || vIdx} style={{ backgroundColor: "#ffffff", padding: "12px 14px", borderRadius: "9px", border: "1.5px solid #fbcfe8", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: "8px", alignItems: "end" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#9d174d", marginBottom: "2px" }}>Option Type</label>
                      <select
                        value={v.optionType || "Size"}
                        onChange={(e) => updateV({ optionType: e.target.value })}
                        style={{ width: "100%", padding: "7px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", fontWeight: "700" }}
                      >
                        <option value="Shade">Shade / Color</option>
                        <option value="Size">Size</option>
                        <option value="Volume">Volume (ml)</option>
                        <option value="Weight">Weight (g/kg)</option>
                        <option value="Package Type">Package Type</option>
                        <option value="Custom">Custom</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#9d174d", marginBottom: "2px" }}>Shade / Variant Name *</label>
                      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                        {(v.optionType === "Shade" || v.optionType === "Color") && (
                          <input type="color" value={v.shadeColor || "#e63b7a"} onChange={(e) => updateV({ shadeColor: e.target.value })} style={{ width: "30px", height: "30px", border: "1px solid #cbd5e1", borderRadius: "5px", cursor: "pointer", padding: 0 }} />
                        )}
                        <input value={v.name} onChange={(e) => updateV({ name: e.target.value })} placeholder="e.g. 01 Rose Pink / 30ml" style={{ flex: 1, minWidth: 0, padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px", fontWeight: "700" }} />
                      </div>
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#475569", marginBottom: "2px" }}>Variant SKU</label>
                      <input value={v.sku || ""} onChange={(e) => updateV({ sku: e.target.value })} placeholder="Variant SKU" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#475569", marginBottom: "2px" }}>Price (৳)</label>
                      <input type="number" min="0" value={v.price ?? ""} onChange={(e) => updateV({ price: e.target.value })} placeholder="Price (৳)" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#475569", marginBottom: "2px" }}>Sale (৳)</label>
                      <input type="number" min="0" value={v.discountPrice ?? ""} onChange={(e) => updateV({ discountPrice: e.target.value })} placeholder="Sale (৳)" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                    </div>
                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#475569", marginBottom: "2px" }}>Stock</label>
                      <input type="number" min="0" value={v.stock ?? ""} onChange={(e) => updateV({ stock: e.target.value })} placeholder="Stock" style={{ width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "10px", fontWeight: "800", color: "#475569", marginBottom: "2px" }}>Status</label>
                      <select value={v.status || "Active"} onChange={(e) => updateV({ status: e.target.value as any })} style={{ width: "100%", padding: "7px 8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", fontWeight: "700" }}>
                        <option value="Active">🟢 Available</option>
                        <option value="OutOfStock">🟡 Out of Stock</option>
                        <option value="Disabled">🔴 Disabled</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, variants: prev.variants.filter((_, i) => i !== vIdx) }))}
                      style={{ backgroundColor: "#fee2e2", color: "#dc2626", border: "none", padding: "8px 10px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "800", cursor: "pointer" }}
                    >
                      🗑️ Remove
                    </button>
                  </div>

                  {/* Variant Images Upload & Primary Picker */}
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", backgroundColor: "#faf5ff", padding: "8px 10px", borderRadius: "7px", border: "1px solid #e9d5ff" }}>
                    <label style={{ backgroundColor: "#7c3aed", color: "#fff", padding: "6px 12px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "800", cursor: "pointer" }}>
                      {uploadingVarIdx === vIdx ? "⏳ Uploading..." : "📤 Upload Variant Image(s)"}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        style={{ display: "none" }}
                        onChange={async (e) => {
                          if (!e.target.files?.length) return;
                          setUploadingVarIdx(vIdx);
                          try {
                            const urls = await uploadImagesToBackend(e.target.files);
                            const merged = Array.from(new Set([...vImgs, ...urls]));
                            updateV({ images: merged, imageUrl: merged[0] || "" });
                          } catch (err: any) {
                            setValidationError(err?.message || "Variant upload failed");
                          } finally {
                            setUploadingVarIdx(null);
                            e.target.value = "";
                          }
                        }}
                      />
                    </label>

                    {vImgs.length === 0 ? (
                      <span style={{ fontSize: "11px", color: "#64748b" }}>No variant-specific photos uploaded yet.</span>
                    ) : (
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {vImgs.map((u, iIdx) => (
                          <div key={`${u}-${iIdx}`} style={{ position: "relative", width: "58px", height: "58px", borderRadius: "7px", border: iIdx === 0 ? "2px solid #e63b7a" : "1px solid #cbd5e1", backgroundColor: "#fff", overflow: "hidden" }}>
                            <img src={safeImageUrl(u)} alt={`${v.name} #${iIdx + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                            {iIdx === 0 && (
                              <span style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "rgba(230,59,122,0.92)", color: "#fff", fontSize: "8px", fontWeight: "900", textAlign: "center" }}>
                                PRIMARY
                              </span>
                            )}
                            {iIdx > 0 && (
                              <button
                                type="button"
                                title="Set as Variant Primary Image"
                                onClick={() => {
                                  const next = [u, ...vImgs.filter((_, idx) => idx !== iIdx)];
                                  updateV({ images: next, imageUrl: next[0] });
                                }}
                                style={{ position: "absolute", bottom: "2px", left: "2px", backgroundColor: "#fef3c7", color: "#92400e", border: "none", borderRadius: "4px", fontSize: "9px", padding: "1px 3px", cursor: "pointer" }}
                              >
                                ⭐
                              </button>
                            )}
                            <label title="Replace photo" style={{ position: "absolute", top: "2px", left: "2px", backgroundColor: "rgba(15,23,42,0.8)", color: "#fff", width: "16px", height: "16px", borderRadius: "3px", fontSize: "9px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                              🔄
                              <input
                                type="file"
                                accept="image/*"
                                style={{ display: "none" }}
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  try {
                                    const urls = await uploadImagesToBackend([f]);
                                    if (urls[0]) {
                                      const next = [...vImgs];
                                      next[iIdx] = urls[0];
                                      updateV({ images: next, imageUrl: next[0] || "" });
                                    }
                                  } catch (err: any) {
                                    setValidationError(err?.message || "Replace failed");
                                  }
                                  e.target.value = "";
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                const next = vImgs.filter((_, idx) => idx !== iIdx);
                                updateV({ images: next, imageUrl: next[0] || "" });
                              }}
                              style={{ position: "absolute", top: "2px", right: "2px", backgroundColor: "#dc2626", color: "#fff", border: "none", width: "16px", height: "16px", borderRadius: "3px", fontSize: "9px", fontWeight: "900", cursor: "pointer", lineHeight: 1 }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 5. EXPANDABLE SEO SETTINGS WITH LIVE CHAR COUNTERS */}
      {(showSection("seo") || activeSection === "all") && (
        <div style={{ backgroundColor: "#f8fafc", padding: "16px 18px", borderRadius: "10px", border: "1px solid #cbd5e1" }}>
          <div
            onClick={() => setSeoExpanded((v) => !v)}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", userSelect: "none" }}
          >
            <div style={{ fontSize: "14px", fontWeight: "800", color: "#0f172a" }}>
              🔍 5. SEO Settings &amp; Google SERP Metadata {seoExpanded ? "▾" : "▸"}
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  generateSeoDefaults();
                  setSeoExpanded(true);
                }}
                style={{ fontSize: "11px", fontWeight: "800", backgroundColor: "#e0f2fe", color: "#0369a1", border: "none", padding: "5px 10px", borderRadius: "6px", cursor: "pointer" }}
              >
                ⚡ Auto-Generate SEO
              </button>
              <span style={{ fontSize: "11px", color: "#64748b", fontWeight: "700" }}>
                {seoExpanded ? "Collapse" : "Expand"}
              </span>
            </div>
          </div>

          {(seoExpanded || activeSection === "seo") && (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "14px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px" }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155" }}>SEO Meta Title</label>
                    <span style={{ fontSize: "11px", fontWeight: "800", color: metaTitleLen > 65 ? "#dc2626" : metaTitleLen >= 40 ? "#16a34a" : "#64748b" }}>
                      {metaTitleLen} / 60 chars
                    </span>
                  </div>
                  <input value={form.metaTitle} onChange={(e) => setForm({ ...form, metaTitle: e.target.value })} placeholder="Auto-generated if empty" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>SEO Keywords</label>
                  <input value={form.metaKeywords} onChange={(e) => setForm({ ...form, metaKeywords: e.target.value })} placeholder="keyword 1, keyword 2, glowgoodly" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px" }} />
                </div>

                <div style={{ gridColumn: "1 / -1" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                    <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155" }}>SEO Meta Description</label>
                    <span style={{ fontSize: "11px", fontWeight: "800", color: metaDescLen > 165 ? "#dc2626" : metaDescLen >= 100 ? "#16a34a" : "#64748b" }}>
                      {metaDescLen} / 160 chars
                    </span>
                  </div>
                  <textarea rows={2} value={form.metaDescription} onChange={(e) => setForm({ ...form, metaDescription: e.target.value })} placeholder="Compelling 120-160 character Google search description" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Canonical URL</label>
                  <input value={form.canonicalUrl} onChange={(e) => setForm({ ...form, canonicalUrl: e.target.value })} placeholder="https://shop.glowgoodly.com/product/..." style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Product Image Alt Text</label>
                  <input value={form.imageAltText} onChange={(e) => setForm({ ...form, imageAltText: e.target.value })} placeholder="Descriptive image alt attribute" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Open Graph Title</label>
                  <input value={form.ogTitle} onChange={(e) => setForm({ ...form, ogTitle: e.target.value })} placeholder="Social share title" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Open Graph Description</label>
                  <input value={form.ogDescription} onChange={(e) => setForm({ ...form, ogDescription: e.target.value })} placeholder="Social share description" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                </div>

                <div>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Open Graph Image URL</label>
                  <input value={form.ogImage} onChange={(e) => setForm({ ...form, ogImage: e.target.value })} placeholder="Defaults to Primary Product Image" style={{ width: "100%", padding: "8px 10px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }} />
                </div>

                <div style={{ display: "flex", gap: "10px" }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Search Engine Indexing</label>
                    <select value={form.robotsIndex} onChange={(e) => setForm({ ...form, robotsIndex: e.target.value as any })} style={{ width: "100%", padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }}>
                      <option value="index">index (Allow Google)</option>
                      <option value="noindex">noindex (Hide from Google)</option>
                    </select>
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: "12px", fontWeight: "700", color: "#334155", display: "block", marginBottom: "4px" }}>Robots Link Follow</label>
                    <select value={form.robotsFollow} onChange={(e) => setForm({ ...form, robotsFollow: e.target.value as any })} style={{ width: "100%", padding: "8px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px", backgroundColor: "#fff" }}>
                      <option value="follow">follow</option>
                      <option value="nofollow">nofollow</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons: Cancel, Save as Draft, Publish */}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", paddingTop: "12px", borderTop: "1.5px solid #e2e8f0", flexWrap: "wrap" }}>
        {onCancel && (
          <button type="button" onClick={onCancel} style={{ backgroundColor: "#f1f5f9", color: "#475569", border: "1px solid #cbd5e1", padding: "10px 18px", borderRadius: "8px", fontWeight: "700", cursor: "pointer" }}>
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => handleSubmit("Draft")}
          style={{ backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d", padding: "10px 20px", borderRadius: "8px", fontWeight: "800", cursor: isSubmitting ? "not-allowed" : "pointer" }}
        >
          {isSubmitting ? "Saving..." : "📝 Save as Draft"}
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => handleSubmit("Active")}
          style={{ backgroundColor: "#e63b7a", color: "#ffffff", border: "none", padding: "10px 26px", borderRadius: "8px", fontWeight: "900", cursor: isSubmitting ? "not-allowed" : "pointer", boxShadow: "0 4px 12px rgba(230,59,122,0.3)" }}
        >
          {isSubmitting ? "⏳ Saving..." : mode === "edit" ? "✅ Save & Publish Changes" : "🚀 Publish Product"}
        </button>
      </div>
    </div>
  );
}
