"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import Header from "../../../components/Header";
import MobileNavbar from "../../../components/MobileNavbar";
import Footer from "../../../components/Footer";
import { useApp } from "../../../context/AppContext";
import { trackViewContent } from "../../../utils/pixel";
import Link from "next/link";
import { API_BASE, getProductUrl, generateSlug, fetchWithCache, safeImageUrl } from "../../../utils/api";
import GlowLoader from "../../../components/GlowLoader";

interface Variant {
  id: string;
  name: string;
  optionType?: string;
  price: number;
  discountPrice: number | null;
  stock: number;
  status?: "Active" | "OutOfStock" | "Disabled";
  sku: string;
  shadeColor: string | null;
  sizeValue: string | null;
  images?: string[];
  imageUrl?: string | null;
}

interface ProductDetail {
  id: string;
  name: string;
  shortDescription?: string | null;
  description: string;
  ingredients: string;
  howToUse: string;
  brand: { name: string };
  category: { name: string };
  categories?: { id?: string; name: string; slug?: string }[];
  subcategory?: string | null;
  childSubcategory?: string | null;
  imageAltText?: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  images: { id: string; url: string; isPrimary: boolean }[];
  variants: Variant[];
  reviews: { id: string; customerName: string; rating: number; comment: string; createdAt: string }[];
}

import { useParams, useRouter } from "next/navigation";

export default function ProductPage({ initialProduct }: { initialProduct?: any } = {}) {
  const router = useRouter();
  const { addToCart, wishlist, toggleWishlist } = useApp();
  const routeParams = useParams();
  const rawId = routeParams?.id as string;

  const [clientProductId, setClientProductId] = useState<string>("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const match = window.location.pathname.match(/\/product\/([^\/?#]+)/);
      if (match && match[1] && match[1] !== "default") {
        setClientProductId(match[1]);
        return;
      }
    }
    if (rawId && rawId !== "default") {
      setClientProductId(rawId);
    }
  }, [rawId]);

  const productId = clientProductId || (rawId !== "default" ? rawId : "");
  const [unwrappedParams, setUnwrappedParams] = useState<{ id: string } | null>(null);
  const [product, setProduct] = useState<ProductDetail | null>(initialProduct || null);
  const [relatedProducts, setRelatedProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(!initialProduct);
  const relatedSliderRef = useRef<HTMLDivElement>(null);
  const offersSliderRef = useRef<HTMLDivElement>(null);
  const thumbSliderRef = useRef<HTMLDivElement>(null);
  const [isOffersPaused, setIsOffersPaused] = useState(false);

  const scrollThumbnails = (direction: "left" | "right") => {
    if (thumbSliderRef.current) {
      const step = Math.max(220, thumbSliderRef.current.clientWidth * 0.75);
      thumbSliderRef.current.scrollBy({ left: direction === "left" ? -step : step, behavior: "smooth" });
    }
  };

  const scrollOffers = (direction: "left" | "right") => {
    if (offersSliderRef.current) {
      const amount = direction === "left" ? -240 : 240;
      offersSliderRef.current.scrollBy({ left: amount, behavior: "smooth" });
    }
  };

  // Auto-scroll Available Offers slider every 2.5 seconds (Pauses on hover/touch)
  useEffect(() => {
    if (isOffersPaused) return;
    const timer = setInterval(() => {
      if (offersSliderRef.current) {
        const { scrollLeft, scrollWidth, clientWidth } = offersSliderRef.current;
        if (scrollLeft + clientWidth >= scrollWidth - 10) {
          offersSliderRef.current.scrollTo({ left: 0, behavior: "smooth" });
        } else {
          offersSliderRef.current.scrollBy({ left: 200, behavior: "smooth" });
        }
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [isOffersPaused]);

  const rawInitialCover = initialProduct?.images?.find((img: any) => img.isPrimary)?.url
    || initialProduct?.images?.[0]?.url
    || (initialProduct?.variants?.[0] as any)?.imageUrl;
  const initialCoverImg = safeImageUrl(rawInitialCover, "/placeholder-product.svg");

  const [activeImage, setActiveImage] = useState(initialCoverImg);
  const [activeGalleryId, setActiveGalleryId] = useState<string>("cover-img");
  const [openShippingQaIdx, setOpenShippingQaIdx] = useState<number | null>(null);
  const initialActiveVariants = Array.isArray(initialProduct?.variants)
    ? initialProduct.variants.filter((v: any) => v.status !== "Disabled")
    : [];
  const [selectedVariant, setSelectedVariant] = useState<Variant | null>(
    initialActiveVariants[0] || initialProduct?.variants?.[0] || null
  );
  const [activeTab, setActiveTab] = useState<"desc" | "ingredients" | "howToUse" | "specs">("desc");

  // Review Form States
  const [customerName, setCustomerName] = useState("");
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");
  const [publicOffers, setPublicOffers] = useState<any[]>([]);
  const [copiedOfferCode, setCopiedOfferCode] = useState<string | null>(null);
  const [isAddingToCart, setIsAddingToCart] = useState(false);

  useEffect(() => {
    const loadOffers = async () => {
      try {
        let serverOffers: any[] = [];
        try {
          const res = await fetchWithCache(`${API_BASE}/settings/available-offers`);
          if (Array.isArray(res) && res.length > 0) {
            serverOffers = res;
          }
        } catch (e) { }

        let publicCoupons: any[] = [];
        try {
          const cRes = await fetchWithCache(`${API_BASE}/coupons/public`);
          if (Array.isArray(cRes)) {
            publicCoupons = cRes.map((c: any) => ({
              id: c.id || c.code,
              title: c.title || (c.code ? `Promo Code ${c.code}` : "Exclusive Offer"),
              subtitle: c.subtitle || (c.minOrderValue ? `Min order ৳${c.minOrderValue}` : "Special discount"),
              code: c.code,
              minOrderAmount: c.minOrderValue || c.minOrder || "",
              discountAmount: c.discount || c.discountValue || "",
              discountType: c.discountType === "PERCENTAGE" || c.discountType === "Percentage" ? "percentage" : "fixed"
            }));
          }
        } catch (e) { }

        let localOffers: any[] = [];
        if (typeof window !== "undefined") {
          try {
            const raw = localStorage.getItem("glowgoodly_available_offers");
            if (raw) localOffers = JSON.parse(raw);
          } catch (e) { }
        }

        const map = new Map<string, any>();
        [...publicCoupons, ...localOffers, ...serverOffers].forEach(item => {
          if (item && item.code) {
            map.set(item.code.toUpperCase(), item);
          }
        });

        if (map.size > 0) {
          setPublicOffers(Array.from(map.values()));
        } else {
          setPublicOffers([
            {
              id: "off-freeship",
              title: "🚚 Free Shipping Offer",
              subtitle: "Get Free Standard Delivery nationwide on orders over ৳699 Taka!",
              code: "FREESHIP699",
              minOrderAmount: "699",
              discountAmount: "Free",
              discountType: "fixed"
            },
            {
              id: "off-glow100",
              title: "🎉 Special Beauty Discount",
              subtitle: "৳১০০০ বা তার বেশি অর্ডারে আকর্ষণীয় ১০০ টাকা ছাড়!",
              code: "GLOW100",
              minOrderAmount: "1000",
              discountAmount: "100",
              discountType: "fixed"
            }
          ]);
        }
      } catch (err) {
        console.error("Error loading offers:", err);
      }
    };

    loadOffers();
  }, []);

  useEffect(() => {
    if (!productId) return;
    if (typeof window !== "undefined") {
      window.scrollTo(0, 0);
    }

    // If initialProduct already supplied from SSR, track immediately
    if (product && (product.id === productId || (product as any).slug === productId)) {
      trackViewContent({
        id: product.id,
        name: product.name,
        price: product.variants?.[0]?.discountPrice || product.variants?.[0]?.price || 0,
        category: product.category?.name || "Cosmetics"
      });
    }

    const fetchProductDetails = async () => {
      // Only show loader if we don't have product data yet
      if (!product) {
        setLoading(true);
      }
      try {
        let data: any = await fetchWithCache(`${API_BASE}/products/${productId}`);

        if (!data || !data.product) {
          // Fallback search in full product list
          const list = await fetchWithCache(`${API_BASE}/products`);
          if (Array.isArray(list)) {
            const matched = list.find((p: any) => p.id === productId || p.slug === productId || generateSlug(p.name) === productId);
            if (matched) {
              data = { product: matched, relatedProducts: list.slice(0, 6) };
            }
          }
        }

        if (data && data.product) {
          setProduct(data.product);
          setRelatedProducts(data.relatedProducts || []);

          // Always set Product Main Cover Image as the primary display image when page opens
          const rawMain = data.product.images?.find((img: any) => img.isPrimary)?.url
            || data.product.images?.[0]?.url
            || (data.product.variants?.[0] as any)?.imageUrl;
          const mainCoverImg = safeImageUrl(rawMain, "/placeholder-product.svg");

          setActiveImage((prev: string) => (!prev || prev.includes("shop.glowgoodly.com")) ? mainCoverImg : prev);
          if (data.product.variants && data.product.variants.length > 0) {
            const firstActive = data.product.variants.find((v: any) => v.status !== "Disabled") || data.product.variants[0];
            setSelectedVariant((prev: Variant | null) => prev || firstActive);
          }

          // Meta Pixel ViewContent event
          trackViewContent({
            id: data.product.id,
            name: data.product.name,
            price: data.product.variants?.[0]?.discountPrice || data.product.variants?.[0]?.price || 0,
            category: data.product.category?.name || "Cosmetics"
          });
        }
      } catch (e) {
        console.error("Error fetching product", e);
      } finally {
        setLoading(false);
      }
    };
    fetchProductDetails();
  }, [productId]);

  // Dynamic SEO meta tags and Schema.org JSON-LD updater
  useEffect(() => {
    if (product) {
      document.title = `${product.name} | GlowGoodly`;

      // Update meta description
      let metaDesc = document.querySelector('meta[name="description"]');
      if (!metaDesc) {
        metaDesc = document.createElement('meta');
        metaDesc.setAttribute('name', 'description');
        document.head.appendChild(metaDesc);
      }
      const safeDesc = product.description || "Authentic cosmetics product at GlowGoodly";
      metaDesc.setAttribute('content', safeDesc.substring(0, 160).replace(/\n/g, ' '));

      // Update primary og:image tag in-place without deleting nodes
      let ogImage = document.querySelector('meta[property="og:image"]');
      if (!ogImage) {
        ogImage = document.createElement('meta');
        ogImage.setAttribute('property', 'og:image');
        document.head.appendChild(ogImage);
      }
      const primaryImg = product.images?.find((img: any) => img.isPrimary)?.url || product.images?.[0]?.url;
      if (primaryImg) {
        ogImage.setAttribute('content', primaryImg);
      }

      // Inject / Update Google Schema.org JSON-LD Structured Data
      let schemaScript = document.getElementById('product-schema-jsonld') as HTMLScriptElement;
      if (!schemaScript) {
        schemaScript = document.createElement('script');
        schemaScript.id = 'product-schema-jsonld';
        schemaScript.type = 'application/ld+json';
        document.head.appendChild(schemaScript);
      }

      const activePrice = selectedVariant?.discountPrice || selectedVariant?.price || 500;
      const imagesList = product.images?.map(i => i.url) || [primaryImg];

      const schemaData = {
        "@context": "https://schema.org",
        "@type": "Product",
        "name": product.name,
        "image": imagesList,
        "description": safeDesc.substring(0, 300),
        "brand": {
          "@type": "Brand",
          "name": product.brand?.name || "GlowGoodly"
        },
        "category": product.category?.name || "Beauty & Cosmetics",
        "offers": {
          "@type": "Offer",
          "url": typeof window !== "undefined" ? window.location.href : `https://shop.glowgoodly.com/product/${product.id}`,
          "priceCurrency": "BDT",
          "price": activePrice,
          "itemCondition": "https://schema.org/NewCondition",
          "availability": (selectedVariant?.stock ?? 10) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          "seller": {
            "@type": "Organization",
            "name": "GlowGoodly Bangladesh"
          }
        },
        ...(product.reviews && product.reviews.length > 0 ? {
          "aggregateRating": {
            "@type": "AggregateRating",
            "ratingValue": (product.reviews.reduce((acc, r) => acc + r.rating, 0) / product.reviews.length).toFixed(1),
            "reviewCount": product.reviews.length
          }
        } : {})
      };

      schemaScript.text = JSON.stringify(schemaData);
    }
  }, [product, selectedVariant]);

  const handleAddToCart = () => {
    if (!product || !selectedVariant || !isSelectedVariantAvailable) return;
    setIsAddingToCart(true);

    addToCart({
      id: selectedVariant.id,
      productId: product.id,
      name: product.name,
      variantName: selectedVariant.name,
      image: activeImage,
      price: selectedVariant.discountPrice || selectedVariant.price,
      stock: selectedVariant.stock || 50,
    });

    setTimeout(() => {
      setIsAddingToCart(false);
    }, 1200);
  };

  const handleBuyNow = () => {
    handleAddToCart();
    router.push("/checkout");
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) return;
    if (!customerName || !comment) {
      setReviewMessage("Please fill in all review fields.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/products/${productId}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName, rating, comment }),
      });
      if (res.ok) {
        setCustomerName("");
        setComment("");
        setReviewMessage("Thank you! Your review has been submitted and is pending admin approval.");
      } else {
        setReviewMessage("Failed to submit review. Please try again.");
      }
    } catch (e) {
      setReviewMessage("An error occurred. Please try again later.");
    }
  };

  // Build complete list of images: 1st is Main Cover, followed by every variant's image(s)
  const allGalleryItems = useMemo(() => {
    if (!product) return [];
    const items: { id: string; url: string; variant?: Variant; isCover?: boolean }[] = [];
    const addedUrls = new Set<string>();

    // 1. First thumbnail is ALWAYS Main Cover Product Image
    const coverUrl = product.images?.find(i => i.isPrimary)?.url || product.images?.[0]?.url;
    if (coverUrl) {
      const safeCover = safeImageUrl(coverUrl, "");
      if (safeCover) {
        addedUrls.add(safeCover);
        items.push({ id: "cover-img", url: safeCover, isCover: true });
      }
    }

    // 2. Include all images attached to each active variant (single imageUrl + multi-image array)
    (product.variants || [])
      .filter((v) => v.status !== "Disabled")
      .forEach((v, vIdx) => {
        const rawImgs: string[] = Array.from(
          new Set(
            [
              ...(Array.isArray((v as any).images) ? (v as any).images : []),
              ...((v as any).imageUrl ? [(v as any).imageUrl] : []),
            ]
              .map((u: any) => safeImageUrl(String(u || "").trim(), ""))
              .filter(Boolean)
          )
        );
        if (rawImgs.length === 0) {
          const fallbackImg = product.images?.[vIdx + 1]?.url || coverUrl;
          const safeFb = safeImageUrl(fallbackImg, "");
          if (safeFb) rawImgs.push(safeFb);
        }

        rawImgs.forEach((vUrl, imgIdx) => {
          if (!addedUrls.has(vUrl) || imgIdx === 0) {
            addedUrls.add(vUrl);
            items.push({
              id: `var-thumb-${v.id || vIdx}-${imgIdx}`,
              url: vUrl,
              variant: v,
            });
          }
        });
      });

    // 3. Add any additional product gallery images not already added
    (product.images || []).forEach((img, idx) => {
      const safeUrl = safeImageUrl(img.url, "");
      if (safeUrl && !addedUrls.has(safeUrl) && !items.some(i => i.url === safeUrl)) {
        addedUrls.add(safeUrl);
        items.push({ id: img.id || `img-extra-${idx}`, url: safeUrl });
      }
    });

    return items;
  }, [product]);

  if (loading || !product) {
    return (
      <>
        <Header />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh" }}>
          <GlowLoader text="Loading Product Details..." subtext="Fetching authentic product information" />
        </div>
        <MobileNavbar />
      </>
    );
  }

  const visibleVariants = useMemo(
    () => (product?.variants || []).filter((v) => v.status !== "Disabled"),
    [product?.variants]
  );
  const isSelectedVariantAvailable = Boolean(
    selectedVariant && selectedVariant.status !== "OutOfStock" && selectedVariant.status !== "Disabled" && (selectedVariant.stock ?? 0) > 0
  );
  const isDiscounted = Boolean(
    selectedVariant?.discountPrice !== null &&
    selectedVariant?.discountPrice !== undefined &&
    selectedVariant.discountPrice > 0 &&
    selectedVariant.discountPrice < selectedVariant.price
  );
  const currentPrice = selectedVariant ? (isDiscounted ? selectedVariant.discountPrice : selectedVariant.price) : 0;

  return (
    <>
      <Header />

      <main className="container" style={{ padding: "30px 20px 60px 20px" }}>

        {/* Breadcrumbs Navigation Bar */}
        <div style={{ backgroundColor: "#f8fafc", padding: "12px 18px", borderRadius: "10px", border: "1px solid #e2e8f0", fontSize: "13.5px", fontWeight: "600", color: "#64748b", marginBottom: "28px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <Link href="/" style={{ color: "#475569", textDecoration: "none" }}>Home</Link>
          <span>›</span>
          <Link href="/shop" style={{ color: "#475569", textDecoration: "none" }}>Shop</Link>
          <span>›</span>
          <Link href={`/shop?category=${encodeURIComponent(product.category?.name || "makeup")}`} style={{ color: "#475569", textDecoration: "none" }}>{product.category?.name || "Makeup"}</Link>
          {(() => {
            const subLabel = typeof product.subcategory === "string"
              ? product.subcategory
              : (product.subcategory as any)?.name || "";
            const childLabel = typeof product.childSubcategory === "string"
              ? product.childSubcategory
              : (product.childSubcategory as any)?.name || "";
            const catLabel = typeof product.category === "string"
              ? product.category
              : product.category?.name || "";
            return (
              <>
                {subLabel && (
                  <>
                    <span>›</span>
                    <Link href={`/shop?category=${encodeURIComponent(catLabel)}&sub=${encodeURIComponent(subLabel)}`} style={{ color: "#475569", textDecoration: "none" }}>{subLabel}</Link>
                  </>
                )}
                {childLabel && (
                  <>
                    <span>›</span>
                    <Link href={`/shop?category=${encodeURIComponent(catLabel)}&sub=${encodeURIComponent(childLabel)}`} style={{ color: "#475569", textDecoration: "none" }}>{childLabel}</Link>
                  </>
                )}
              </>
            );
          })()}
          <span>›</span>
          <span style={{ color: "#e2136e", fontWeight: "800" }}>{product.name}</span>
        </div>

        {/* Product General Layout */}
        <div style={{ display: "flex", gap: "40px", flexWrap: "wrap", marginBottom: "40px" }}>

          {/* Images Section */}
          <div style={{ flex: "1.2", minWidth: "300px", maxWidth: "100%" }}>
            {/* Main Active Large Product / Shade Photo */}
            {(() => {
              const activeCard =
                allGalleryItems.find((item) => item.id === activeGalleryId) ||
                allGalleryItems.find((item) => item.url === activeImage) ||
                allGalleryItems[0];
              const activeBadgeLabel = activeCard?.variant?.name
                ? activeCard.variant.name
                : activeCard?.isCover
                ? "Main Photo"
                : "";
              return (
                <div
                  style={{
                    position: "relative",
                    width: "100%",
                    height: "400px",
                    borderRadius: "var(--radius-lg)",
                    backgroundColor: "var(--white)",
                    border: "1px solid var(--gray-200)",
                    overflow: "hidden",
                    boxShadow: "var(--shadow-sm)",
                    marginBottom: "14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <img
                    src={activeImage || "/placeholder-product.svg"}
                    alt={activeBadgeLabel ? `${product.name} - ${activeBadgeLabel}` : product.name}
                    onError={(e) => { e.currentTarget.src = "/placeholder-product.svg"; }}
                    style={{ width: "100%", height: "100%", objectFit: "contain", padding: "16px", backgroundColor: "#ffffff" }}
                  />
                  {activeBadgeLabel && (
                    <div
                      data-testid="active-gallery-shade-badge"
                      style={{
                        position: "absolute",
                        bottom: "12px",
                        left: "12px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        backgroundColor: "rgba(15, 23, 42, 0.84)",
                        color: "#ffffff",
                        fontSize: "11.5px",
                        fontWeight: "800",
                        padding: "5px 11px",
                        borderRadius: "999px",
                        backdropFilter: "blur(6px)",
                      }}
                    >
                      {activeCard?.variant?.shadeColor && (
                        <span
                          style={{
                            width: "10px",
                            height: "10px",
                            borderRadius: "50%",
                            backgroundColor: activeCard.variant.shadeColor,
                            border: "1px solid rgba(255,255,255,0.8)",
                            display: "inline-block",
                          }}
                        />
                      )}
                      <span>{activeBadgeLabel}</span>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 4-Up Slide View Gallery Thumbnails (4 visible side-by-side, horizontally scrollable when > 4, shade names below each photo) */}
            <div style={{ position: "relative", width: "100%" }}>
              {allGalleryItems.length > 4 && (
                <>
                  <button
                    type="button"
                    aria-label="Slide shades left"
                    onClick={() => scrollThumbnails("left")}
                    style={{
                      position: "absolute",
                      left: "-8px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      zIndex: 5,
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      backgroundColor: "rgba(255, 255, 255, 0.96)",
                      border: "1.5px solid #cbd5e1",
                      color: "#0f172a",
                      fontSize: "16px",
                      fontWeight: "900",
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      boxShadow: "0 3px 10px rgba(15, 23, 42, 0.16)",
                    }}
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Slide shades right"
                    onClick={() => scrollThumbnails("right")}
                    style={{
                      position: "absolute",
                      right: "-8px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      zIndex: 5,
                      width: "28px",
                      height: "28px",
                      borderRadius: "50%",
                      backgroundColor: "rgba(255, 255, 255, 0.96)",
                      border: "1.5px solid #cbd5e1",
                      color: "#0f172a",
                      fontSize: "16px",
                      fontWeight: "900",
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "pointer",
                      boxShadow: "0 3px 10px rgba(15, 23, 42, 0.16)",
                    }}
                  >
                    ›
                  </button>
                </>
              )}

              <div
                ref={thumbSliderRef}
                className="product-shade-thumb-strip"
                style={{
                  display: "flex",
                  gap: "10px",
                  overflowX: "auto",
                  scrollSnapType: "x mandatory",
                  paddingBottom: "4px",
                  scrollbarWidth: "none",
                }}
              >
                {allGalleryItems.map((item) => {
                  const isActive = activeGalleryId ? activeGalleryId === item.id : activeImage === item.url;
                  const shadeTitle = item.isCover
                    ? "Main Photo"
                    : item.variant?.name || "Gallery";
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => {
                        setActiveImage(item.url);
                        setActiveGalleryId(item.id);
                        if (item.variant) {
                          setSelectedVariant(item.variant);
                        }
                      }}
                      title={shadeTitle}
                      style={{
                        flex: "0 0 calc((100% - 30px) / 4)",
                        minWidth: "68px",
                        scrollSnapAlign: "start",
                        borderRadius: "10px",
                        border: isActive ? "2px solid #e63b7a" : "1.5px solid #cbd5e1",
                        boxShadow: isActive ? "0 3px 10px rgba(230, 59, 122, 0.22)" : "none",
                        cursor: "pointer",
                        overflow: "hidden",
                        backgroundColor: "#ffffff",
                        padding: 0,
                        display: "flex",
                        flexDirection: "column",
                        transition: "all 0.2s ease",
                      }}
                    >
                      <div
                        style={{
                          width: "100%",
                          height: "74px",
                          backgroundColor: "#ffffff",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "5px",
                        }}
                      >
                        <img
                          src={item.url || "/placeholder-product.svg"}
                          alt={shadeTitle}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/placeholder-product.svg"; }}
                          style={{ width: "100%", height: "100%", objectFit: "contain" }}
                        />
                      </div>
                      <div
                        style={{
                          width: "100%",
                          padding: "5px 4px",
                          borderTop: "1px solid #e2e8f0",
                          backgroundColor: isActive ? "#fdf2f8" : "#f8fafc",
                          color: isActive ? "#be185d" : "#1e293b",
                          fontSize: "10.5px",
                          fontWeight: isActive ? "800" : "700",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: "4px",
                          minHeight: "26px",
                        }}
                      >
                        {item.variant?.shadeColor && (
                          <span
                            style={{
                              width: "8px",
                              height: "8px",
                              borderRadius: "50%",
                              backgroundColor: item.variant.shadeColor,
                              border: "1px solid #cbd5e1",
                              flexShrink: 0,
                            }}
                          />
                        )}
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            maxWidth: "100%",
                          }}
                        >
                          {shadeTitle}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Details Section */}
          <div style={{ flex: "1.5", minWidth: "320px", display: "flex", flexDirection: "column", gap: "20px" }}>
            <div>
              <span style={{ fontSize: "13px", fontWeight: "700", color: "var(--primary)", textTransform: "uppercase", letterSpacing: "1px" }}>
                {product.brand.name}
              </span>
              <h1 style={{ fontSize: "28px", fontWeight: "800", color: "var(--dark)", marginTop: "4px" }}>
                {product.name}
              </h1>
              {product.shortDescription && (
                <p style={{ fontSize: "14px", color: "#475569", marginTop: "6px", lineHeight: "1.5" }}>
                  {product.shortDescription}
                </p>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "10px" }}>
                <span style={{ color: "var(--secondary)", fontWeight: "700" }}>
                  ★ {product.reviews && product.reviews.length > 0 ? (product.reviews.reduce((acc: number, r: any) => acc + r.rating, 0) / product.reviews.length).toFixed(1) : "5.0"}
                </span>
                <span style={{ color: "var(--gray-500)", fontSize: "13px", fontWeight: "600" }}>| {product.reviews?.length || 0} Customer Reviews</span>
              </div>
            </div>

            {/* Price section */}
            <div style={{ padding: "16px", backgroundColor: "var(--white)", border: "1px solid var(--gray-200)", borderRadius: "var(--radius-md)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "28px", fontWeight: "800", color: "var(--primary)" }}>
                  BDT {currentPrice}
                </span>
                {isDiscounted && (
                  <span style={{ fontSize: "18px", color: "var(--gray-500)", textDecoration: "line-through", fontWeight: "600" }}>
                    BDT {selectedVariant?.price}
                  </span>
                )}
              </div>
              <p style={{ fontSize: "12px", color: "var(--gray-500)", fontWeight: "500", marginTop: "6px" }}>
                SKU: <span style={{ color: "var(--dark)", fontWeight: "700" }}>{selectedVariant?.sku}</span>
              </p>
            </div>

            {/* Variant Selectors (Shades & Size Variants Side-by-Side) */}
            {visibleVariants.length > 0 && (
              <div>
                <h3 style={{ fontSize: "14px", fontWeight: "800", color: "var(--dark)", marginBottom: "10px", display: "flex", alignItems: "center", gap: "6px" }}>
                  <span>🎨 Available Shades & Variants:</span>
                  <span style={{ fontSize: "12px", color: "var(--primary)", fontWeight: "700" }}>({visibleVariants.length} available)</span>
                </h3>

                {/* Side-by-side flex wrap container */}
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                  {visibleVariants.map((v, vIdx) => {
                    const isSelected = selectedVariant?.id === v.id;
                    const isVarOut = v.status === "OutOfStock" || (v.stock ?? 0) <= 0;
                    const vFirstMulti = Array.isArray((v as any).images) && (v as any).images.length > 0 ? safeImageUrl((v as any).images[0], "") : "";
                    const vImg = vFirstMulti || ((v as any).imageUrl && (v as any).imageUrl.trim() !== "" ? safeImageUrl((v as any).imageUrl, "") : "");
                    const galleryMatch = allGalleryItems.find(item => item.variant?.id === v.id || item.variant?.name === v.name)?.url;
                    const variantImg = vImg || galleryMatch || safeImageUrl(product.images?.[vIdx + 1]?.url || product.images?.[0]?.url, "");
                    const hasSwatch = Boolean(v.shadeColor);
                    const optType = (v as any).optionType;

                    return (
                      <div
                        key={v.id || vIdx}
                        onClick={() => {
                          setSelectedVariant(v);
                          const matchedThumb = allGalleryItems.find(
                            (it) => it.variant?.id === v.id || it.variant?.name === v.name
                          );
                          if (matchedThumb) {
                            setActiveGalleryId(matchedThumb.id);
                          }
                          if (variantImg) {
                            setActiveImage(variantImg);
                          }
                        }}
                        style={{
                          padding: "8px 14px",
                          border: isSelected ? "2px solid #e63b7a" : "1.5px solid #cbd5e1",
                          borderRadius: "8px",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          backgroundColor: isSelected ? "#fff0f5" : isVarOut ? "#f8fafc" : "#ffffff",
                          color: isSelected ? "#e63b7a" : isVarOut ? "#94a3b8" : "#1e293b",
                          opacity: isVarOut ? 0.75 : 1,
                          boxShadow: isSelected ? "0 2px 8px rgba(230, 59, 122, 0.15)" : "none",
                          transition: "all 0.2s ease",
                          userSelect: "none"
                        }}
                      >
                        {/* Color Swatch Dot */}
                        {hasSwatch && (
                          <div
                            style={{
                              width: "18px",
                              height: "18px",
                              borderRadius: "50%",
                              backgroundColor: v.shadeColor || "#e63b7a",
                              border: "1.5px solid #cbd5e1",
                              boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                              flexShrink: 0
                            }}
                            title={`Color swatch: ${v.shadeColor}`}
                          />
                        )}
                        {/* Image preview thumbnail */}
                        {variantImg && (
                          <img
                            src={variantImg}
                            alt={v.name}
                            onError={(e) => { e.currentTarget.src = "/placeholder-product.svg"; }}
                            style={{
                              width: "22px",
                              height: "22px",
                              borderRadius: "4px",
                              objectFit: "cover",
                              border: "1px solid #cbd5e1"
                            }}
                          />
                        )}

                        <span style={{ fontSize: "13px", fontWeight: "700" }}>
                          {optType && optType !== "Default" && optType !== "Shade" ? `${optType}: ` : ""}
                          {v.name || `Option ${vIdx + 1}`}
                        </span>

                        {isSelected && (
                          <span style={{ fontSize: "11px", color: "#e63b7a", fontWeight: "900" }}>✓</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Inventory Status & Actions */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <div
                  style={{
                    width: "8px",
                    height: "8px",
                    borderRadius: "var(--radius-full)",
                    backgroundColor: isSelectedVariantAvailable ? "var(--success)" : "var(--danger)",
                  }}
                />
                <span style={{ fontSize: "13px", fontWeight: "700" }}>
                  {isSelectedVariantAvailable
                    ? `In Stock (${selectedVariant?.stock ?? 0} items left)`
                    : "Out of Stock"}
                </span>
              </div>

              <div style={{ display: "flex", gap: "15px", marginTop: "10px" }}>
                <button
                  onClick={handleAddToCart}
                  disabled={!isSelectedVariantAvailable || isAddingToCart}
                  style={{
                    flex: 1,
                    background: isAddingToCart
                      ? "linear-gradient(135deg, #059669, #10b981)"
                      : "linear-gradient(135deg, var(--primary), #ff5e97)",
                    color: "var(--white)",
                    padding: "14px 0",
                    fontWeight: "800",
                    borderRadius: "var(--radius-md)",
                    cursor: isSelectedVariantAvailable ? "pointer" : "not-allowed",
                    boxShadow: "var(--shadow-premium)",
                    opacity: isSelectedVariantAvailable ? 1 : 0.55,
                    textAlign: "center",
                    border: "none",
                    fontSize: "15px",
                    transition: "all 0.2s ease"
                  }}
                >
                  {!isSelectedVariantAvailable ? "OUT OF STOCK" : isAddingToCart ? "✓ ADDED TO BASKET!" : "🛒 ADD TO BASKET"}
                </button>

                <button
                  onClick={() => toggleWishlist(product.id)}
                  style={{
                    flex: 0.5,
                    border: "1.5px solid var(--gray-300)",
                    borderRadius: "var(--radius-md)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    color: wishlist.includes(product.id) ? "var(--primary)" : "var(--dark)",
                    backgroundColor: "var(--white)",
                  }}
                >
                  <svg
                    fill={wishlist.includes(product.id) ? "currentColor" : "none"}
                    stroke="currentColor"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                    ></path>
                  </svg>
                </button>
              </div>
              <div style={{ marginTop: "24px", paddingTop: "20px", borderTop: "1.5px solid #f1f5f9", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#475569" }}>
                <div style={{ display: "flex", gap: "24px" }}>
                  <span style={{ fontWeight: "700", minWidth: "90px", color: "#334155" }}>SKU</span>
                  <span style={{ color: "#0f172a", fontWeight: "700" }}>{selectedVariant?.sku || product.variants?.[0]?.sku || `GG-${product.id}`}</span>
                </div>
                <div style={{ display: "flex", gap: "24px" }}>
                  <span style={{ fontWeight: "700", minWidth: "90px", color: "#334155" }}>Categories</span>
                  <span style={{ color: "#0f172a", fontWeight: "700" }}>
                    {(() => {
                      const extractName = (val: any) =>
                        typeof val === "string" ? val : (val && typeof val === "object" ? String(val.name || "") : "");
                      const list = [
                        ...(Array.isArray(product.categories) ? product.categories.map((c: any) => extractName(c)) : []),
                        extractName(product.category),
                        extractName(product.subcategory),
                        extractName(product.childSubcategory),
                      ].filter(Boolean);
                      return Array.from(new Set(list)).join(", ") || "Makeup";
                    })()}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "24px" }}>
                  <span style={{ fontWeight: "700", minWidth: "90px", color: "#334155" }}>Brands</span>
                  <span style={{ color: "#e2136e", fontWeight: "800" }}>{product.brand?.name || "GlowGoodly"}</span>
                </div>
              </div>

              {/* 3 Trust Badges (Matches Image 3) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px", marginTop: "24px", padding: "16px 12px", backgroundColor: "#f8fafc", borderRadius: "12px", border: "1px solid #e2e8f0", textAlign: "center" }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                  <span style={{ fontSize: "11px", fontWeight: "800", color: "#334155" }}>100% Genuine Products</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" strokeWidth="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2" /><line x1="1" y1="10" x2="23" y2="10" /></svg>
                  <span style={{ fontSize: "11px", fontWeight: "800", color: "#334155" }}>100% Secure Payments</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0f172a" strokeWidth="2"><path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" /></svg>
                  <span style={{ fontSize: "11px", fontWeight: "800", color: "#334155" }}>Help Center (+8801609013011)</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Frequently Bought Together (Larger) & Available Offers (Compact Square Auto-Slider) */}
        <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: "24px", marginTop: "32px", marginBottom: "36px" }}>
          {/* Frequently Bought Together (Larger Box) */}
          <div style={{ backgroundColor: "#ffffff", padding: "24px", borderRadius: "16px", border: "1.5px solid #e2e8f0", boxShadow: "0 4px 14px rgba(0,0,0,0.04)" }}>
            <h3 style={{ fontSize: "17px", fontWeight: "800", color: "#0f172a", marginBottom: "18px" }}>
              Frequently Bought Together
            </h3>
            {relatedProducts && relatedProducts.length > 0 ? (
              (() => {
                const rel = relatedProducts[0];
                const relImg = rel.images?.find((img: any) => img.isPrimary)?.url || rel.images?.[0]?.url || activeImage;
                const relVariant = rel.variants?.[0];
                const relPrice = relVariant ? (relVariant.discountPrice !== null ? relVariant.discountPrice : relVariant.price) : 0;
                const totalPrice = currentPrice + relPrice;

                return (
                  <div style={{ display: "flex", alignItems: "center", gap: "20px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                      <img src={activeImage || "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&auto=format&fit=crop&q=60"} alt={product.name} style={{ width: "95px", height: "95px", objectFit: "contain", borderRadius: "10px", border: "1.5px solid #e2e8f0", backgroundColor: "#f8fafc", padding: "6px" }} />
                      <span style={{ fontSize: "24px", fontWeight: "900", color: "#94a3b8" }}>+</span>
                      <img src={relImg} alt={rel.name} style={{ width: "95px", height: "95px", objectFit: "contain", borderRadius: "10px", border: "1.5px solid #e2e8f0", backgroundColor: "#f8fafc", padding: "6px" }} />
                    </div>

                    <div style={{ flex: 1, minWidth: "180px" }}>
                      <div style={{ fontSize: "13.5px", color: "#475569", fontWeight: "600" }}>
                        Total Price: <strong style={{ fontSize: "20px", color: "#e2136e", fontWeight: "900" }}>৳ {totalPrice.toLocaleString()}</strong>
                      </div>
                      <button
                        onClick={() => {
                          const var1 = selectedVariant || product.variants[0];
                          if (var1) {
                            addToCart({
                              id: var1.id,
                              productId: product.id,
                              name: product.name,
                              variantName: var1.name,
                              image: activeImage || product.images.find((i) => i.isPrimary)?.url || product.images[0]?.url || "",
                              price: var1.discountPrice !== null ? var1.discountPrice : var1.price,
                              stock: var1.stock || 50,
                            });
                          }
                          if (relVariant) {
                            addToCart({
                              id: relVariant.id,
                              productId: rel.id,
                              name: rel.name,
                              variantName: relVariant.name,
                              image: relImg,
                              price: relPrice,
                              stock: relVariant.stock || 50,
                            });
                          }
                          alert("Added both products to cart!");
                        }}
                        style={{ marginTop: "12px", width: "100%", backgroundColor: "#e2136e", color: "#ffffff", border: "none", padding: "12px", borderRadius: "10px", fontWeight: "800", fontSize: "13.5px", cursor: "pointer", boxShadow: "0 4px 14px rgba(226,19,110,0.3)" }}
                      >
                        ADD BOTH TO CART
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p style={{ fontSize: "13px", color: "#64748b" }}>No bundle items available right now.</p>
            )}
          </div>

          {/* Available Offers — Unified Shape Box Container with Slideview Carousel */}
          <div style={{ backgroundColor: "#fff0f5", border: "1.5px solid #fbcfe8", borderRadius: "16px", padding: "16px", display: "flex", flexDirection: "column", gap: "12px", boxShadow: "0 2px 10px rgba(226,19,110,0.05)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: "15px", fontWeight: "800", color: "#be185d", margin: 0, display: "flex", alignItems: "center", gap: "6px" }}>
                🎁 Available Offers
              </h3>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  onClick={() => scrollOffers("left")}
                  style={{ width: "28px", height: "28px", borderRadius: "50%", backgroundColor: "#e2136e", color: "#ffffff", border: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "12px", fontWeight: "bold" }}
                  aria-label="Scroll left"
                >
                  ‹
                </button>
                <button
                  onClick={() => scrollOffers("right")}
                  style={{ width: "28px", height: "28px", borderRadius: "50%", backgroundColor: "#e2136e", color: "#ffffff", border: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: "12px", fontWeight: "bold" }}
                  aria-label="Scroll right"
                >
                  ›
                </button>
              </div>
            </div>

            {/* Slider Container with Hover/Touch Pause Handlers */}
            <div
              ref={offersSliderRef}
              onMouseEnter={() => setIsOffersPaused(true)}
              onMouseLeave={() => setIsOffersPaused(false)}
              onTouchStart={() => setIsOffersPaused(true)}
              onTouchEnd={() => setIsOffersPaused(false)}
              style={{ display: "flex", gap: "12px", overflowX: "auto", scrollSnapType: "x mandatory", paddingBottom: "4px", scrollbarWidth: "none" }}
            >
              {publicOffers.map((off) => (
                <div
                  key={off.id || off.code}
                  style={{
                    flex: "0 0 calc(75% - 8px)",
                    minWidth: "210px",
                    scrollSnapAlign: "start",
                    backgroundColor: "#ffffff",
                    border: "1.5px solid #fecdd3",
                    borderRadius: "12px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "8px",
                    boxShadow: "0 2px 6px rgba(226,19,110,0.05)"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <div style={{ width: "24px", height: "24px", borderRadius: "6px", backgroundColor: "#ffe4e6", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "13px", flexShrink: 0 }}>
                        🎁
                      </div>
                      <div style={{ fontSize: "11.5px", fontWeight: "800", color: "#1e293b", lineHeight: "1.2", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {off.title.replace(/^[^a-zA-Z0-9\u0980-\u09FF]+/, "")}
                      </div>
                    </div>
                    {off.discountAmount && (
                      <span style={{ backgroundColor: "#dcfce7", color: "#15803d", fontSize: "9.5px", fontWeight: "800", padding: "2px 6px", borderRadius: "10px", whiteSpace: "nowrap" }}>
                        {off.discountType === "percentage" ? `${off.discountAmount}% OFF` : `৳${off.discountAmount} OFF`}
                      </span>
                    )}
                  </div>

                  {/* 💰 কত টাকায় কত টাকা ছাড় Highlighting Box */}
                  {(off.minOrderAmount || off.discountAmount) && (
                    <div style={{ fontSize: "10.5px", fontWeight: "800", color: "#be185d", backgroundColor: "#fff1f2", padding: "4px 8px", borderRadius: "6px", display: "inline-flex", alignItems: "center", gap: "4px", border: "1px dashed #fbcfe8" }}>
                      <span>💰 অর্ডার: ৳{off.minOrderAmount || "০"}+</span>
                      <span>|</span>
                      <span>🏷️ ছাড়: {off.discountType === "percentage" ? `${off.discountAmount}%` : `৳${off.discountAmount}`}</span>
                    </div>
                  )}

                  {off.subtitle && (
                    <div style={{ fontSize: "10px", color: "#64748b", margin: "1px 0", lineHeight: "1.35", overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                      {off.subtitle}
                    </div>
                  )}

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "2px" }}>
                    <div style={{ fontSize: "9.5px", color: "#e2136e", fontWeight: "800" }}>
                      Code: <span style={{ backgroundColor: "#fff0f5", border: "1px solid #fbcfe8", padding: "1px 6px", borderRadius: "4px", textTransform: "uppercase" }}>{off.code}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== "undefined" && navigator.clipboard) {
                          navigator.clipboard.writeText(off.code);
                          setCopiedOfferCode(off.code);
                          setTimeout(() => setCopiedOfferCode(null), 2000);
                        }
                      }}
                      style={{
                        padding: "3px 8px",
                        backgroundColor: copiedOfferCode === off.code ? "#10b981" : "#e2136e",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: "4px",
                        fontSize: "9.5px",
                        fontWeight: "800",
                        cursor: "pointer"
                      }}
                    >
                      {copiedOfferCode === off.code ? "✓ Copied" : "Copy Code"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Product Details Tabs (Description, Ingredients, How to Use) */}
        <section
          style={{
            backgroundColor: "var(--white)",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--gray-200)",
            padding: "30px",
            boxShadow: "var(--shadow-sm)",
            marginBottom: "40px",
          }}
        >
          {/* Tab headers */}
          <div style={{ display: "flex", gap: "24px", borderBottom: "1.5px solid var(--gray-200)", paddingBottom: "10px", marginBottom: "20px", flexWrap: "wrap" }}>
            <button
              onClick={() => setActiveTab("desc")}
              style={{
                fontSize: "15px",
                fontWeight: "800",
                color: activeTab === "desc" ? "var(--primary)" : "var(--gray-500)",
                borderBottom: activeTab === "desc" ? "2.5px solid var(--primary)" : "none",
                paddingBottom: "8px",
                cursor: "pointer",
              }}
            >
              Product Description
            </button>
            <button
              onClick={() => setActiveTab("specs")}
              style={{
                fontSize: "15px",
                fontWeight: "800",
                color: activeTab === "specs" ? "var(--primary)" : "var(--gray-500)",
                borderBottom: activeTab === "specs" ? "2.5px solid var(--primary)" : "none",
                paddingBottom: "8px",
                cursor: "pointer",
              }}
            >
              Specifications & Formula
            </button>
            {product.ingredients && (
              <button
                onClick={() => setActiveTab("ingredients")}
                style={{
                  fontSize: "15px",
                  fontWeight: "800",
                  color: activeTab === "ingredients" ? "var(--primary)" : "var(--gray-500)",
                  borderBottom: activeTab === "ingredients" ? "2.5px solid var(--primary)" : "none",
                  paddingBottom: "8px",
                  cursor: "pointer",
                }}
              >
                Ingredients (INCI)
              </button>
            )}
            {product.howToUse && (
              <button
                onClick={() => setActiveTab("howToUse")}
                style={{
                  fontSize: "15px",
                  fontWeight: "800",
                  color: activeTab === "howToUse" ? "var(--primary)" : "var(--gray-500)",
                  borderBottom: activeTab === "howToUse" ? "2.5px solid var(--primary)" : "none",
                  paddingBottom: "8px",
                  cursor: "pointer",
                }}
              >
                How to Use
              </button>
            )}
          </div>

          {/* Tab Content */}
          <div style={{ fontSize: "14px", lineHeight: "1.7", color: "var(--gray-800)", fontWeight: "500" }}>
            {activeTab === "desc" && (
              <div>
                {(product as any).shortDescription && (
                  <div style={{ backgroundColor: "#fdf2f8", border: "1px solid #fbcfe8", borderRadius: "8px", padding: "12px 16px", marginBottom: "16px", color: "#9d174d", fontWeight: "700" }}>
                    {(product as any).shortDescription}
                  </div>
                )}
                <p style={{ whiteSpace: "pre-line" }}>{product.description}</p>
              </div>
            )}
            {activeTab === "specs" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "16px", padding: "6px 0" }}>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Skin Type Compatibility</span>
                  <strong style={{ fontSize: "14.5px", color: "#0f172a", marginTop: "2px", display: "block" }}>{(product as any).skinType || "All Skin Types"}</strong>
                </div>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Country of Origin</span>
                  <strong style={{ fontSize: "14.5px", color: "#0f172a", marginTop: "2px", display: "block" }}>{(product as any).countryOfOrigin || "South Korea / USA (Authentic Import)"}</strong>
                </div>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Net Volume / Weight</span>
                  <strong style={{ fontSize: "14.5px", color: "#0f172a", marginTop: "2px", display: "block" }}>{(product as any).volume || "Standard Packaging"}</strong>
                </div>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Key Benefits & Formula Claims</span>
                  <strong style={{ fontSize: "14.5px", color: "#0f172a", marginTop: "2px", display: "block" }}>{(product as any).benefits || "Hydrating, Barrier Repair & Radiance"}</strong>
                </div>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Brand</span>
                  <strong style={{ fontSize: "14.5px", color: "#0f172a", marginTop: "2px", display: "block" }}>{product.brand?.name || "GlowGoodly Verified"}</strong>
                </div>
                <div style={{ backgroundColor: "#f8fafc", padding: "14px 18px", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                  <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", textTransform: "uppercase" }}>Authenticity Guarantee</span>
                  <strong style={{ fontSize: "14.5px", color: "#059669", marginTop: "2px", display: "block" }}>✓ 100% Original Genuine Guaranteed</strong>
                </div>
              </div>
            )}
            {activeTab === "ingredients" && <p style={{ whiteSpace: "pre-line" }}>{product.ingredients}</p>}
            {activeTab === "howToUse" && <p style={{ whiteSpace: "pre-line" }}>{product.howToUse}</p>}
          </div>
        </section>

        {/* Shipping & Delivery 5 Q&A Animated Dropdown Accordion (In Bengali across ALL products) */}
        <section style={{ marginBottom: "40px", backgroundColor: "#ffffff", borderRadius: "14px", border: "1.5px solid #e2e8f0", padding: "22px", boxShadow: "0 4px 16px rgba(0,0,0,0.03)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "16px", borderBottom: "1.5px solid #f1f5f9", paddingBottom: "12px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span style={{ fontSize: "22px" }}>🚚</span>
              <div>
                <h2 style={{ fontSize: "17px", fontWeight: "900", color: "#0f172a", margin: 0 }}>
                  ডেলিভারি ও শিপিং সংক্রান্ত সাধারণ প্রশ্নোত্তর (Shipping &amp; Delivery Q&amp;A)
                </h2>
                <p style={{ fontSize: "12.5px", color: "#64748b", margin: "3px 0 0 0", fontWeight: "600" }}>
                  উত্তর দেখতে যেকোনো প্রশ্নে ক্লিক করুন — দ্রুত ও নিরাপদ হোম ডেলিভারি সেবা
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {[
              {
                q: "১. ঢাকা ও ঢাকার বাইরে ডেলিভারি হতে কত সময় লাগে এবং চার্জ কত?",
                a: "ঢাকার ভেতরে সাধারণত ১–২ কার্যদিবসের মধ্যে (চার্জ ৳৬০) এবং ঢাকার বাইরে সারাদেশে ২–৪ কার্যদিবসের মধ্যে (চার্জ ৳১১০–৳১২০) হোম ডেলিভারি সম্পন্ন হয়।"
              },
              {
                q: "২. অর্ডার কনফার্ম করার পর কীভাবে পার্সেল ট্র্যাক করতে পারব?",
                a: "অর্ডার ডিসপ্যাচ হওয়ার সাথে সাথেই আপনার My Account ড্যাশবোর্ড ও Track Order পেজে লাইভ কুরিয়ার ট্র্যাকিং আইডি এবং রাইডারের আপডেট দেখতে পারবেন।"
              },
              {
                q: "৩. ক্যাশ অন ডেলিভারি (COD) নাকি অগ্রিম পেমেন্টে অর্ডার করা যাবে?",
                a: "দুই সুবিধাই রয়েছে! পণ্য হাতে পেয়ে রাইডারকে ক্যাশ অন ডেলিভারি (COD) করতে পারবেন, অথবা সরাসরি নিরাপদ বাংলা QR (bKash/Nagad/ব্যাংক) স্ক্যান করে পেমেন্ট করতে পারবেন।"
              },
              {
                q: "৪. পার্সেল ক্ষতিগ্রস্ত বা ভুল প্রোডাক্ট আসলে রিটার্ন করা যাবে কি?",
                a: "অবশ্যই। ডেলিভারির সময় পণ্যে কোনো সমস্যা, ভাঙা বা ভুল আইটেম থাকলে আনবক্সিং ভিডিও/ছবিসহ আমাদের সাপোর্টে জানালে কোনো বাড়তি খরচ ছাড়াই দ্রুত রিপ্লেসমেন্ট বা রিটার্ন পাবেন।"
              },
              {
                q: "৫. প্রোডাক্ট কি ১০০% আসল এবং সিল্ড প্যাকেজিংয়ে পাঠানো হয়?",
                a: "হ্যাঁ, GlowGoodly-র প্রতিটি প্রোডাক্ট ১০০% অরিজিনাল ও অফিশিয়াল সোর্স থেকে সংগৃহীত। প্রতিটি পার্সেল বাবল-র‍্যাপ ও সুরক্ষিত সিল্ড বক্সে প্যাক করে পাঠানো হয়।"
              }
            ].map((item, idx) => {
              const isOpen = openShippingQaIdx === idx;
              return (
                <div
                  key={idx}
                  style={{
                    backgroundColor: isOpen ? "#fff5f8" : "#f8fafc",
                    border: isOpen ? "1.5px solid #f472b6" : "1px solid #e2e8f0",
                    borderRadius: "10px",
                    overflow: "hidden",
                    transition: "background-color 0.25s ease, border-color 0.25s ease, box-shadow 0.25s ease",
                    boxShadow: isOpen ? "0 4px 14px rgba(230, 59, 122, 0.08)" : "none",
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenShippingQaIdx(isOpen ? null : idx)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "13px 16px",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span style={{ fontSize: "13.5px", fontWeight: "800", color: isOpen ? "#be185d" : "#0f172a", lineHeight: "1.45" }}>
                      {item.q}
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "26px",
                        height: "26px",
                        borderRadius: "50%",
                        backgroundColor: isOpen ? "#e63b7a" : "#e2e8f0",
                        color: isOpen ? "#ffffff" : "#475569",
                        flexShrink: 0,
                        transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                        transition: "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), background-color 0.25s ease, color 0.25s ease",
                        fontSize: "13px",
                        fontWeight: "900",
                      }}
                    >
                      ▾
                    </span>
                  </button>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateRows: isOpen ? "1fr" : "0fr",
                      opacity: isOpen ? 1 : 0,
                      transition: "grid-template-rows 0.32s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease",
                    }}
                  >
                    <div style={{ overflow: "hidden" }}>
                      <div
                        style={{
                          padding: "0 16px 14px 16px",
                          fontSize: "13px",
                          color: "#334155",
                          lineHeight: "1.65",
                          fontWeight: "500",
                          borderTop: "1px dashed #fbcfe8",
                          paddingTop: "10px",
                          marginTop: "0",
                        }}
                      >
                        {item.a}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Customer Reviews Section */}
        <section style={{ display: "flex", gap: "40px", flexWrap: "wrap", marginBottom: "40px" }}>

          {/* Reviews List */}
          <div style={{ flex: 1.5, minWidth: "300px" }}>
            <h2 style={{ fontSize: "20px", fontWeight: "800", marginBottom: "20px" }}>
              Customer Reviews ({(product.reviews || []).length})
            </h2>

            {(product.reviews || []).length === 0 ? (
              <p style={{ color: "var(--gray-500)", fontWeight: "600" }}>No approved reviews for this product yet.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "15px" }}>
                {(product.reviews || []).map((rev) => (
                  <div
                    key={rev.id}
                    style={{
                      padding: "16px",
                      backgroundColor: "var(--white)",
                      border: "1px solid var(--gray-200)",
                      borderRadius: "var(--radius-md)",
                      boxShadow: "var(--shadow-sm)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                      <span style={{ fontWeight: "700", fontSize: "14px" }}>{rev.customerName}</span>
                      <span style={{ color: "var(--secondary)", fontSize: "12px", fontWeight: "700" }}>
                        {"★".repeat(rev.rating)}
                      </span>
                    </div>
                    <p style={{ fontSize: "13px", color: "var(--gray-800)", fontWeight: "500" }}>{rev.comment}</p>
                    <span style={{ fontSize: "11px", color: "var(--gray-500)", display: "block", marginTop: "8px", fontWeight: "500" }}>
                      Reviewed on {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Write a Review Form */}
          <div
            style={{
              flex: 1,
              minWidth: "300px",
              backgroundColor: "var(--white)",
              border: "1px solid var(--gray-200)",
              borderRadius: "var(--radius-md)",
              padding: "24px",
              boxShadow: "var(--shadow-sm)",
            }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: "800", marginBottom: "15px" }}>
              Write a Review
            </h3>
            <form onSubmit={handleReviewSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={{ fontSize: "12px", fontWeight: "700", color: "var(--gray-700)", display: "block", marginBottom: "4px" }}>
                  Your Name
                </label>
                <input
                  type="text"
                  id="reviewCustomerName" name="customerName" autoComplete="name" placeholder="Enter your name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px",
                    border: "1.5px solid var(--gray-200)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "13px",
                    fontWeight: "600",
                  }}
                />
              </div>

              <div>
                <label htmlFor="reviewRating" style={{ fontSize: "12px", fontWeight: "700", color: "var(--gray-700)", display: "block", marginBottom: "4px" }}>
                  Rating
                </label>
                <select
                  id="reviewRating"
                  name="rating"
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px",
                    border: "1.5px solid var(--gray-200)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "13px",
                    fontWeight: "600",
                    backgroundColor: "var(--white)",
                  }}
                >
                  <option value="5">5 Stars (Excellent)</option>
                  <option value="4">4 Stars (Good)</option>
                  <option value="3">3 Stars (Average)</option>
                  <option value="2">2 Stars (Poor)</option>
                  <option value="1">1 Star (Very Poor)</option>
                </select>
              </div>

              <div>
                <label htmlFor="reviewComment" style={{ fontSize: "12px", fontWeight: "700", color: "var(--gray-700)", display: "block", marginBottom: "4px" }}>
                  Comments
                </label>
                <textarea
                  id="reviewComment"
                  name="comment"
                  rows={4}
                  placeholder="Write your product experience..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px",
                    border: "1.5px solid var(--gray-200)",
                    borderRadius: "var(--radius-sm)",
                    fontSize: "13px",
                    fontWeight: "600",
                  }}
                />
              </div>

              {reviewMessage && (
                <p style={{ fontSize: "12px", fontWeight: "700", color: "var(--primary)", marginTop: "4px" }}>
                  {reviewMessage}
                </p>
              )}

              <button
                type="submit"
                style={{
                  backgroundColor: "var(--primary)",
                  color: "var(--white)",
                  fontWeight: "700",
                  textAlign: "center",
                  padding: "12px",
                  borderRadius: "var(--radius-sm)",
                  cursor: "pointer",
                  marginTop: "8px",
                }}
              >
                SUBMIT FOR REVIEW
              </button>
            </form>
          </div>
        </section>



        {/* Similar / Related Products Section */}
        {relatedProducts.length > 0 && (
          <section style={{ marginTop: "50px", position: "relative" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <h2 style={{ fontSize: "20px", fontWeight: "800", color: "#0f172a" }}>
                Related Products
              </h2>
              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  onClick={() => {
                    if (relatedSliderRef.current) {
                      relatedSliderRef.current.scrollBy({ left: -280, behavior: "smooth" });
                    }
                  }}
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    border: "1.5px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: "900",
                    fontSize: "16px",
                    color: "#334155",
                    boxShadow: "0 2px 5px rgba(0,0,0,0.05)",
                  }}
                  aria-label="Scroll left"
                >
                  ‹
                </button>
                <button
                  onClick={() => {
                    if (relatedSliderRef.current) {
                      relatedSliderRef.current.scrollBy({ left: 280, behavior: "smooth" });
                    }
                  }}
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    border: "1.5px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: "900",
                    fontSize: "16px",
                    color: "#334155",
                    boxShadow: "0 2px 5px rgba(0,0,0,0.05)",
                  }}
                  aria-label="Scroll right"
                >
                  ›
                </button>
              </div>
            </div>

            <div
              ref={relatedSliderRef}
              style={{
                display: "flex",
                gap: "20px",
                overflowX: "auto",
                scrollSnapType: "x mandatory",
                paddingBottom: "16px",
                scrollBehavior: "smooth",
                scrollbarWidth: "none",
              }}
            >
              {relatedProducts.map((p) => {
                const primaryImage = p.images?.find((img: any) => img.isPrimary)?.url || p.images?.[0]?.url || "";
                const primaryVariant = p.variants?.[0];
                if (!primaryVariant) return null;

                const oldPrice = primaryVariant.price || 1200;
                const currentPrice = primaryVariant.discountPrice || primaryVariant.price;
                const hasDiscount = primaryVariant.discountPrice && primaryVariant.discountPrice < primaryVariant.price;
                const discountPercent = hasDiscount ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 25;
                const sizeLabel = primaryVariant.size || primaryVariant.name || "Standard";

                return (
                  <div
                    className="product-card"
                    key={p.id}
                    style={{ flex: "0 0 240px", minWidth: "240px", scrollSnapAlign: "start", backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2a8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}
                  >
                    {/* Top Left Discount Tag */}
                    <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                      {discountPercent}% OFF
                    </div>

                    <div
                      className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`}
                      onClick={() => toggleWishlist(p.id)}
                    >
                      <svg
                        fill={wishlist.includes(p.id) ? "currentColor" : "none"}
                        stroke="currentColor"
                        strokeWidth="2"
                        viewBox="0 0 24 24"
                        width="18"
                        height="18"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                        ></path>
                      </svg>
                    </div>

                    <Link href={getProductUrl(p)} className="card-image" style={{ height: "210px", backgroundColor: "#ffffff", padding: "14px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <img src={primaryImage} alt={p.name} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                    </Link>

                    <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                      <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "13.5px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "6px", height: "36px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                        {p.name}
                      </Link>
                      <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "9.5px", fontWeight: "900", padding: "2px 10px", borderRadius: "10px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "6px" }}>
                        SALE
                      </span>
                      <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                        {hasDiscount && (
                          <span className="old-price" style={{ fontSize: "12.5px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                            ৳{oldPrice.toFixed(2)}
                          </span>
                        )}
                        <span className="price" style={{ fontSize: "15px", fontWeight: "800", color: "#e2136e" }}>
                          ৳{currentPrice.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ color: "#f59e0b", fontSize: "12px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                        ★ ★ ★ ★ <span style={{ color: "#cbd5e1" }}>★</span>
                      </div>
                      <div style={{ fontSize: "12px", fontWeight: "700", color: "#1e293b", marginBottom: "8px" }}>
                        {sizeLabel}
                      </div>
                    </div>

                    <button
                      className="add-to-cart-btn"
                      onClick={() =>
                        addToCart({
                          id: primaryVariant.id,
                          productId: p.id,
                          name: p.name,
                          variantName: primaryVariant.name,
                          image: primaryImage,
                          price: currentPrice,
                          stock: primaryVariant.stock || 50,
                        })
                      }
                      style={{ backgroundColor: "#581c87", color: "#ffffff", border: "none", padding: "10px", fontWeight: "800", fontSize: "12.5px", letterSpacing: "0.5px", cursor: "pointer", width: "100%", borderRadius: "0 0 12px 12px" }}
                    >
                      ADD TO CART
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      </main>

      <Footer />
      <MobileNavbar />
    </>
  );
}
