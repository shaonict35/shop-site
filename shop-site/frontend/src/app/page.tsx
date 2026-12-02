"use client";

import React, { useEffect, useState } from "react";
import { fetchWithCache, API_BASE, API_ROOT, getProductUrl, subscribeToDataSync, safeImageUrl, idbGet, MASTER_HOMEPAGE_BANNERS } from "../utils/api";
import { registerFcmToken } from "../utils/fcm";
import { io } from "socket.io-client";

import Header from "../components/Header";
import PromoBanner from "../components/PromoBanner";
import MobileNavbar from "../components/MobileNavbar";
import Footer from "../components/Footer";
import { useApp } from "../context/AppContext";
import Link from "next/link";

interface Product {
  id: string;
  name: string;
  slug?: string;
  description: string;
  brand: { name: string };
  category: { name: string };
  campaignName?: string | null;
  images: { url: string; isPrimary: boolean }[];
  variants: { id: string; name: string; price: number; discountPrice: number | null; stock: number; shadeColor: string | null; size?: string | null }[];
}

const FALLBACK_PRODUCT_IMG = "/placeholder-product.svg";

const DEFAULT_HERO_SLIDES = [
  { img: "/images/sliders/slider-1.png", title: "Nirvana Makeup", desc: "Special offers", link: "/shop?brand=nirvana" },
  { img: "/images/sliders/slider-2.png", title: "July Jaw Droppers", desc: "Special deals on international brands", link: "/shop?deal=jaw-droppers" },
  { img: "/images/sliders/slider-3.png", title: "Treasure of Glow", desc: "Premium skincare", link: "/shop?deal=treasure-of-glow" }
];

const defaultHomepageBanners: Record<string, any[]> = {
  dealsYouCannotMiss: [],
  topBrandsOffers: [],
  limitedTimeOffers: [],
  shopByCategory: [],
  shopByConcern: [],
  promoBanner: []
};

const getProductImage = (p: any): string => {
  const raw = p?.images?.find((img: any) => img.isPrimary)?.url || p?.images?.[0]?.url || p?.imageUrl;
  return safeImageUrl(raw, FALLBACK_PRODUCT_IMG);
};

// Helper to load cached homepage products directly from localStorage
const loadCachedProducts = (): Product[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("gg_cached_homepage_products");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { }
  return [];
};

// Helper to load cached categories from localStorage
const loadCachedCategories = (): any[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("gg_cached_categories");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { }
  return [];
};

// Helper to load cached brands from localStorage
const loadCachedBrands = (): any[] => {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("gg_cached_brands");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) { }
  return [];
};

function ProductSectionSkeleton({ title }: { title: string }) {
  return (
    <section style={{ margin: "30px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
      <div style={{ position: "relative", marginBottom: "20px" }}>
        <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
          {title}
        </h2>
      </div>
      <div className="homepage-product-grid mobile-limit-2">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            style={{
              backgroundColor: "#ffffff",
              borderRadius: "12px",
              border: "1px solid #f1f5f9",
              minHeight: "360px",
              display: "flex",
              flexDirection: "column",
              padding: "16px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "200px",
                backgroundColor: "#f8fafc",
                borderRadius: "8px",
                marginBottom: "16px",
              }}
            />
            <div style={{ height: "14px", width: "80%", backgroundColor: "#f1f5f9", borderRadius: "4px", margin: "0 auto 10px auto" }} />
            <div style={{ height: "12px", width: "40%", backgroundColor: "#f1f5f9", borderRadius: "4px", margin: "0 auto 12px auto" }} />
            <div style={{ height: "16px", width: "50%", backgroundColor: "#f1f5f9", borderRadius: "4px", margin: "0 auto" }} />
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Home() {
  const { addToCart, wishlist, toggleWishlist } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [dynamicSlides, setDynamicSlides] = useState<any[]>([]);
  const [homepageBanners, setHomepageBanners] = useState<any[]>(() => {
    return Array.isArray(MASTER_HOMEPAGE_BANNERS) ? MASTER_HOMEPAGE_BANNERS : [];
  });
  const [bannersLoaded, setBannersLoaded] = useState<boolean>(false);
  const [isClientMounted, setIsClientMounted] = useState<boolean>(false);

  const getBannerForPage = (identifier: string, fallbackImg: string = "", fallbackTitle: string = "", fallbackLink: string = "#") => {
    const rawTerm = (identifier || "").trim();
    const term = rawTerm.toLowerCase();
    const cleanTerm = term.replace(/[^a-z0-9]/g, "");

    const found = homepageBanners.find((b: any) => {
      if (!b || b.isActive === false) return false;
      const p = (b.page || "").toLowerCase().trim();
      const id = (b.id || "").toLowerCase().trim();
      const cleanId = id.replace(/[^a-z0-9]/g, "");
      const cleanP = p.replace(/[^a-z0-9]/g, "");

      // 1. Direct exact match
      if (id === term || p === term || cleanId === cleanTerm || cleanP === cleanTerm) return true;

      // 2. Exact slot mapping
      if (cleanTerm === "dealcard1" && (cleanId === "deal1" || cleanId === "dealcard1")) return true;
      if (cleanTerm === "dealcard2" && (cleanId === "deal2" || cleanId === "dealcard2")) return true;
      if (cleanTerm === "dealcard3" && (cleanId === "deal3" || cleanId === "dealcard3")) return true;
      if (cleanTerm === "dealcard4" && (cleanId === "deal4" || cleanId === "dealcard4")) return true;

      if (cleanTerm === "brandoffer1" && (cleanId === "brandoffer1")) return true;
      if (cleanTerm === "brandoffer2" && (cleanId === "brandoffer2")) return true;
      if ((cleanTerm === "brandoffer5" || cleanTerm === "brandoffer3") && (cleanId === "brandoffer5" || cleanId === "brandoffer3")) return true;
      if ((cleanTerm === "brandoffer6" || cleanTerm === "brandoffer4") && (cleanId === "brandoffer6" || cleanId === "brandoffer4")) return true;

      if (cleanTerm === "bogo" && (cleanId === "limitedbogo" || cleanId === "bogo")) return true;
      if (cleanTerm === "combo" && (cleanId === "limitedcombo" || cleanId === "combo")) return true;
      if (cleanTerm === "offers" && (cleanId === "limitedoffers" || cleanId === "offers")) return true;
      if ((cleanTerm === "clearance" || cleanTerm === "clearancesale") && (cleanId === "limitedclearance" || cleanId === "clearancesale")) return true;

      if (cleanTerm.includes("widebanner") || cleanTerm === "homepagewidebanner") {
        if (cleanId === "widebanner1" || cleanId === "homepagewidebanner" || cleanP === "homepagewidebanner") return true;
      }
      if (cleanTerm.includes("promobanner")) {
        if (cleanId === "promobanner1" || cleanId === "promobannerlux" || cleanP === "promobanner") return true;
      }

      // Categories
      if (cleanTerm.startsWith("category")) {
        const sub = cleanTerm.replace("category", "");
        if (cleanId === `catcard${sub}` || cleanId === `cat${sub}` || cleanP === `category${sub}`) return true;
        if ((sub === "skincare" || sub === "skin") && (cleanId.includes("skin") || cleanP.includes("skin"))) return true;
        if (sub === "cosmetics" && (cleanId.includes("cosmetic") || cleanP.includes("cosmetic") || cleanId.includes("kbeauty") || cleanP.includes("kbeauty"))) return true;
        if (sub === "makeup" && (cleanId.includes("makeup") || cleanP.includes("makeup"))) return true;
        if ((sub === "bathandbody" || sub === "bathbody" || sub === "personalcare") && (cleanId.includes("personal") || cleanP.includes("personal") || cleanId.includes("bath") || cleanP.includes("bath"))) return true;
        if ((sub === "fragrance" || sub === "fregnance" || sub === "perfume") && (cleanId.includes("fragran") || cleanP.includes("fragran") || cleanId.includes("fregnan") || cleanP.includes("fregnan"))) return true;
        if ((sub === "haircare" || sub === "hair") && (cleanId.includes("hair") || cleanP.includes("hair"))) return true;
        if ((sub === "mombaby" || sub === "mombabycare") && (cleanId.includes("mom") || cleanP.includes("mom"))) return true;
        if (sub.includes("undergarment") && (cleanId.includes("undergarment") || cleanP.includes("undergarment"))) return true;
      }
      // Concerns
      if (cleanTerm.startsWith("concern")) {
        const sub = cleanTerm.replace("concern", "");
        if (cleanId === `concerncard${sub}` || cleanId === `concern${sub}` || cleanP === `concern${sub}`) return true;
      }

      return false;
    });

    if (!found) {
      return {
        img: bannersLoaded ? "" : fallbackImg,
        mobileImg: bannersLoaded ? "" : fallbackImg,
        tabletImg: bannersLoaded ? "" : fallbackImg,
        title: fallbackTitle,
        link: fallbackLink
      };
    }

    const targetLink = found.linkUrl || fallbackLink;
    const rawImg = found.imageUrl || found.image || found.mediaUrl || "";
    const cleanImg = safeImageUrl(rawImg, "");
    const finalImg = cleanImg || (bannersLoaded ? "" : fallbackImg);

    return {
      img: finalImg,
      mobileImg: safeImageUrl(found.mobileImageUrl ? found.mobileImageUrl : finalImg, finalImg),
      tabletImg: safeImageUrl(found.tabletImageUrl ? found.tabletImageUrl : finalImg, finalImg),
      title: found.title || fallbackTitle,
      link: targetLink
    };
  };

  const getCategorySlug = (catName: string) => {
    const name = catName.toLowerCase().trim();
    if (name === "skin") return "skincare";
    if (name === "hair") return "haircare";
    if (name === "personal care") return "personal-care";
    if (name === "mom & baby") return "mom-baby";
    if (name === "undergarments") return "undergarments";
    if (name === "undergarment") return "undergarments";
    return name;
  };

  const productHasCategoryMatch = (p: any, keywords: string[]) => {
    if (!p) return false;
    const catNames: string[] = [];
    if (p.category?.name) catNames.push(String(p.category.name).toLowerCase());
    if (p.category?.slug) catNames.push(String(p.category.slug).toLowerCase());
    if (Array.isArray(p.categories)) {
      p.categories.forEach((c: any) => {
        if (typeof c === "string") catNames.push(c.toLowerCase());
        else {
          if (c?.name) catNames.push(String(c.name).toLowerCase());
          if (c?.slug) catNames.push(String(c.slug).toLowerCase());
        }
      });
    }
    if (Array.isArray(p.categoryIds)) {
      p.categoryIds.forEach((id: any) => {
        const s = String(id).toLowerCase();
        catNames.push(s);
        const foundCat = categories.find((c: any) => String(c.id).toLowerCase() === s);
        if (foundCat?.name) catNames.push(String(foundCat.name).toLowerCase());
      });
    }
    if (p.campaignName) catNames.push(String(p.campaignName).toLowerCase());
    if (p.tags) catNames.push(String(p.tags).toLowerCase());
    return keywords.some((kw) => catNames.some((val) => val.includes(kw.toLowerCase())));
  };

  const getCategoryImage = (catName: string) => {
    const found = categories.find((c: any) => c.name?.toLowerCase() === catName?.toLowerCase());
    if (found && (found.imageUrl || found.image)) {
      return safeImageUrl(found.imageUrl || found.image);
    }
    return "/cosmetics_circle_illustration.png";
  };

  // Filter States
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [activeBrand, setActiveBrand] = useState<string | null>(null);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortOption, setSortOption] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [addingToCartId, setAddingToCartId] = useState<string | null>(null);
  const [activeNotification, setActiveNotification] = useState<any>(null);
  const [showNotification, setShowNotification] = useState(false);

  // Slide Banner State
  const [activeSlide, setActiveSlide] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);

  const activeSlidesList = bannersLoaded ? dynamicSlides : DEFAULT_HERO_SLIDES;

  // Hydrate cached products, categories, brands for fast paint (banners strictly come from Backend API)
  useEffect(() => {
    setIsClientMounted(true);

    const cachedProds = loadCachedProducts();
    if (cachedProds.length > 0) {
      setProducts(cachedProds);
    } else {
      setLoading(true);
    }

    const cachedCats = loadCachedCategories();
    if (cachedCats.length > 0) setCategories(cachedCats);

    const cachedBr = loadCachedBrands();
    if (cachedBr.length > 0) setBrands(cachedBr);
  }, []);

  // Auto rotate slides smoothly (pauses on hover)
  useEffect(() => {
    if (activeSlidesList.length <= 1 || isHeroPaused) return;
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % activeSlidesList.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [activeSlidesList.length, isHeroPaused]);

  // Parse query parameters
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const search = params.get("search");
      if (search) setSearchQuery(search);

      const catParam = params.get("category");
      if (catParam && categories.length > 0) {
        const found = categories.find((c) => c.name.toLowerCase() === catParam.toLowerCase());
        if (found) {
          setActiveCategory(found.id);
        }
      }

      const brandParam = params.get("brand");
      if (brandParam) setActiveBrand(brandParam);
    }
  }, [categories]);

  // Fetch initial metadata + banners from Backend Single Source of Truth
  useEffect(() => {
    registerFcmToken();

    // Clear deprecated client-only banner keys so stale localStorage never overrides backend DB
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("gg_frontend_home_banners");
        localStorage.removeItem("gg_frontend_hero_banners");
        localStorage.removeItem("gg_deleted_banner_ids");
        localStorage.removeItem("gg_card_links");
        localStorage.removeItem("gg_synced_homepage_banners");
      } catch (_) {}
    }

    let isUnmounted = false;

    const fetchMetadata = async (_bypass: boolean = true) => {
      try {
        const timestamp = Date.now();
        const [categoriesRes, brandsRes, bannersRes] = await Promise.all([
          fetchWithCache(`${API_BASE}/categories?t=${timestamp}`, true).catch(() => null),
          fetchWithCache(`${API_BASE}/brands?t=${timestamp}`, true).catch(() => null),
          fetch(`${API_BASE}/banners?t=${timestamp}`, { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);

        if (isUnmounted) return;

        if (Array.isArray(categoriesRes) && categoriesRes.length > 0) {
          setCategories(categoriesRes);
          try { localStorage.setItem("gg_cached_categories", JSON.stringify(categoriesRes)); } catch (e) { }
        }
        if (Array.isArray(brandsRes) && brandsRes.length > 0) {
          setBrands(brandsRes);
          try { localStorage.setItem("gg_cached_brands", JSON.stringify(brandsRes)); } catch (e) { }
        }

        if (Array.isArray(bannersRes)) {
          const activeList = bannersRes.filter((b: any) => b && b.isActive !== false);
          activeList.sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));

          const heroSlides = activeList
            .filter((b: any) => (b.page || "").toLowerCase().trim() === "hero slides" || String(b.id || "").startsWith("hero-"))
            .map((b: any, idx: number) => {
              const rawUrl = b.mediaUrl || b.imageUrl || b.img || "";
              const resolvedUrl = safeImageUrl(rawUrl, "");
              const mType = b.mediaType || (rawUrl.includes(".mp4") || rawUrl.includes(".webm") ? "video" : rawUrl.includes(".gif") ? "gif" : "image");
              return {
                id: b.id || `hero-slide-${idx + 1}`,
                title: b.title || "GlowGoodly Hero Banner",
                desc: b.subtitle || b.desc || "",
                mediaUrl: resolvedUrl,
                mediaType: mType,
                img: resolvedUrl,
                mobileImg: safeImageUrl(b.mobileImageUrl || resolvedUrl, resolvedUrl),
                tabletImg: safeImageUrl(b.tabletImageUrl || resolvedUrl, resolvedUrl),
                link: b.linkUrl || b.ctaLink || "/shop",
                sortOrder: Number(b.sortOrder) || idx + 1,
              };
            })
            .filter((s: any) => Boolean(s.img || s.mediaUrl));

          setDynamicSlides(heroSlides);
          setHomepageBanners(activeList);
          setBannersLoaded(true);
        }

        const notifRes = await fetchWithCache(`${API_BASE}/notifications/active?t=${timestamp}`, true).catch(() => null);
        if (!isUnmounted && notifRes && notifRes.isActive) {
          const closedId = localStorage.getItem("glowgoodly_last_notification_closed");
          if (closedId !== notifRes.id) {
            setActiveNotification(notifRes);
            setShowNotification(true);
          }
        }
      } catch (e) {
        console.error("Error setting metadata", e);
      }
    };
    fetchMetadata(true);

    let socket: any = null;
    let handlePageHide: any = null;
    let handlePageShow: any = null;
    let handleVisibilityChange: any = null;

    const safeDisconnectSocket = (targetSocket: any) => {
      if (!targetSocket) return;
      targetSocket.off();
      if (targetSocket.connected) {
        try { targetSocket.disconnect(); } catch (_) { }
        return;
      }
      try {
        if (targetSocket.io?.opts) {
          targetSocket.io.opts.reconnection = false;
        }
        const closeOnceReady = () => {
          try { targetSocket.disconnect(); } catch (_) { }
        };
        targetSocket.once("connect", closeOnceReady);
        targetSocket.once("connect_error", closeOnceReady);
      } catch (_) { }
    };

    const socketConnectTimer = setTimeout(() => {
      if (isUnmounted) return;
      try {
        socket = io(API_ROOT, {
          transports: ["polling", "websocket"],
          timeout: 6000,
          reconnection: true,
          reconnectionAttempts: 5,
          reconnectionDelay: 2000,
          reconnectionDelayMax: 10000,
        });
        socket.on("connect_error", () => {});
        socket.on("homepage_sections:updated", () => fetchMetadata(true));
        socket.on("banners:updated", () => fetchMetadata(true));
        socket.on("hero_banners:updated", () => fetchMetadata(true));
        socket.on("content_updated", () => fetchMetadata(true));

        handlePageHide = () => {
          try { if (socket?.connected) socket.disconnect(); } catch (_) { }
        };
        handlePageShow = (e: PageTransitionEvent) => {
          try { if (e.persisted && socket && !socket.connected) socket.connect(); } catch (_) { }
        };
        handleVisibilityChange = () => {
          try { if (document.visibilityState === "visible" && socket && !socket.connected) socket.connect(); } catch (_) { }
        };
        window.addEventListener("pagehide", handlePageHide);
        window.addEventListener("pageshow", handlePageShow);
        document.addEventListener("visibilitychange", handleVisibilityChange);
      } catch (e) { }
    }, 250);

    const unsub = subscribeToDataSync(() => fetchMetadata(true));

    return () => {
      isUnmounted = true;
      clearTimeout(socketConnectTimer);
      if (handlePageHide) window.removeEventListener("pagehide", handlePageHide);
      if (handlePageShow) window.removeEventListener("pageshow", handlePageShow);
      if (handleVisibilityChange) document.removeEventListener("visibilitychange", handleVisibilityChange);
      unsub();
      safeDisconnectSocket(socket);
    };
  }, []);

  // Fetch filtered products
  useEffect(() => {
    const fetchProducts = async (bypass: boolean = true) => {
      try {
        let url = `${API_BASE}/products?includeAll=true&t=${Date.now()}&`;
        if (activeCategory) url += `category=${activeCategory}&`;
        if (activeBrand) url += `brand=${activeBrand}&`;
        if (searchQuery) url += `search=${encodeURIComponent(searchQuery)}&`;
        if (minPrice) url += `minPrice=${minPrice}&`;
        if (maxPrice) url += `maxPrice=${maxPrice}&`;
        if (sortOption) url += `sort=${sortOption}&`;

        const data = await fetchWithCache(url, true);
        const valid = Array.isArray(data) ? data : [];
        setProducts(valid);
        if (typeof window !== "undefined" && valid.length > 0 && !activeCategory && !activeBrand && !searchQuery) {
          try {
            localStorage.setItem("gg_cached_homepage_products", JSON.stringify(valid.slice(0, 80)));
          } catch (e) { }
        }
      } catch (e) {
        console.error("Error loading products", e);
      } finally {
        setLoading(false);
      }
    };

    fetchProducts(true);

    return subscribeToDataSync(() => fetchProducts(true));
  }, [activeCategory, activeBrand, searchQuery, minPrice, maxPrice, sortOption]);


  const handleAddToCart = (product: Product) => {
    setAddingToCartId(product.id);
    const primaryVariant = product.variants?.[0];
    const primaryImage = getProductImage(product);
    const effectivePrice = primaryVariant
      ? (primaryVariant.discountPrice || primaryVariant.price)
      : ((product as any).price || 0);

    addToCart({
      id: primaryVariant?.id || product.id,
      productId: product.id,
      name: product.name,
      variantName: primaryVariant?.name || "Standard",
      image: primaryImage,
      price: effectivePrice,
      stock: primaryVariant?.stock ?? 50,
    });

    setTimeout(() => {
      setAddingToCartId(null);
    }, 1200);
  };

  const handleResetFilters = () => {
    setActiveCategory(null);
    setActiveBrand(null);
    setMinPrice("");
    setMaxPrice("");
    setSortOption("");
    setSearchQuery("");
    window.history.pushState({}, "", "/");
  };

  return (
    <>
      <Header />
      <PromoBanner />
      <h1
        style={{
          position: "absolute",
          width: "1px",
          height: "1px",
          padding: 0,
          margin: "-1px",
          overflow: "hidden",
          clip: "rect(0, 0, 0, 0)",
          whiteSpace: "nowrap",
          border: 0,
        }}
      >
        GlowGoodly — 100% Authentic Cosmetics, Korean Skincare & Beauty Shop Bangladesh
      </h1>

      {/* Full-width Dynamic Promotional Banner Slider - Preloaded CSS Sliding Carousel */}
      {activeSlidesList.length > 0 && (() => {
        const safeSlideIdx = activeSlide % activeSlidesList.length;
        return (
          <>
          <section
            style={{
              width: "100%",
              position: "relative",
              overflow: "hidden",
              backgroundColor: "#fcf8fa",
            }}
            onMouseEnter={() => setIsHeroPaused(true)}
            onMouseLeave={() => setIsHeroPaused(false)}
            onTouchStart={() => setIsHeroPaused(true)}
            onTouchEnd={() => setIsHeroPaused(false)}
          >
            {/* Sliding Track: All slides preloaded once, zero subsequent network requests */}
            <div
              style={{
                display: "flex",
                width: "100%",
                transform: `translateX(-${safeSlideIdx * 100}%)`,
                transition: "transform 0.55s cubic-bezier(0.25, 1, 0.5, 1)",
                willChange: "transform",
              }}
            >
              {activeSlidesList.map((slide, idx) => {
                const isVideo = slide?.mediaType === "video" || slide?.mediaUrl?.includes(".mp4") || slide?.mediaUrl?.includes(".webm");
                const slideImg = slide?.img || slide?.mediaUrl || DEFAULT_HERO_SLIDES[idx % DEFAULT_HERO_SLIDES.length].img;
                const slideMobileImg = slide?.mobileImg || slideImg;
                const slideTabletImg = slide?.tabletImg || slideImg;
                const isExternal = slide?.link?.startsWith("http");

                const slideContent = isVideo ? (
                  <div
                    style={{
                      width: "100%",
                      aspectRatio: "1920 / 600",
                      maxHeight: "600px",
                      overflow: "hidden",
                      backgroundColor: "#0f172a",
                      position: "relative",
                    }}
                  >
                    <video
                      src={slide?.mediaUrl || slideImg}
                      autoPlay
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </div>
                ) : (
                  <picture
                    style={{
                      display: "block",
                      width: "100%",
                      aspectRatio: "1920 / 600",
                      maxHeight: "600px",
                      overflow: "hidden",
                      backgroundColor: "#f8fafc",
                    }}
                  >
                    <source media="(max-width: 640px)" srcSet={slideMobileImg} />
                    <source media="(max-width: 1024px)" srcSet={slideTabletImg} />
                    <img
                      src={slideImg}
                      alt={slide?.title || `Hero Slide ${idx + 1}`}
                      loading={idx === 0 ? "eager" : "lazy"}
                      fetchPriority={idx === 0 ? "high" : "auto"}
                      decoding="async"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </picture>
                );

                return (
                  <div
                    key={slide.id || idx}
                    style={{
                      flex: "0 0 100%",
                      width: "100%",
                      minWidth: "100%",
                      position: "relative",
                    }}
                  >
                    {isExternal ? (
                      <a
                        href={slide?.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: "block", width: "100%", cursor: "pointer" }}
                      >
                        {slideContent}
                      </a>
                    ) : (
                      <Link
                        href={slide?.link || "/shop"}
                        style={{ display: "block", width: "100%", cursor: "pointer" }}
                      >
                        {slideContent}
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Navigation Arrows for Easy User Control */}
            {activeSlidesList.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveSlide((prev) => (prev - 1 + activeSlidesList.length) % activeSlidesList.length)}
                  aria-label="Previous Slide"
                  style={{
                    position: "absolute",
                    left: "16px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(255, 255, 255, 0.8)",
                    border: "none",
                    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#0f172a",
                    fontWeight: "900",
                    fontSize: "18px",
                    zIndex: 4,
                    transition: "all 0.2s ease"
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#ffffff")}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.8)")}
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSlide((prev) => (prev + 1) % activeSlidesList.length)}
                  aria-label="Next Slide"
                  style={{
                    position: "absolute",
                    right: "16px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    backgroundColor: "rgba(255, 255, 255, 0.8)",
                    border: "none",
                    boxShadow: "0 2px 8px rgba(0, 0, 0, 0.15)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#0f172a",
                    fontWeight: "900",
                    fontSize: "18px",
                    zIndex: 4,
                    transition: "all 0.2s ease"
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#ffffff")}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.8)")}
                >
                  ›
                </button>
              </>
            )}
          </section>

          {/* Dots Indicator Strip Centered Below Hero Banner */}
          {activeSlidesList.length > 1 && (
            <div
              style={{
                width: "100%",
                backgroundColor: "#ffffff",
                padding: "14px 0 8px 0",
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                gap: "12px",
              }}
            >
              {activeSlidesList.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Hero Slide ${idx + 1}`}
                  onClick={() => setActiveSlide(idx)}
                  style={{
                    width: "11px",
                    height: "11px",
                    padding: 0,
                    border: "none",
                    borderRadius: "50%",
                    backgroundColor: safeSlideIdx === idx ? "#e52860" : "#5a626a",
                    cursor: "pointer",
                    transition: "background-color 0.2s ease, transform 0.2s ease",
                    transform: safeSlideIdx === idx ? "scale(1.1)" : "scale(1)",
                  }}
                />
              ))}
            </div>
          )}
          </>
        );
      })()}

      <main className="container" style={{ paddingBottom: "40px", paddingTop: "8px" }}>

        {/* Wide horizontal promo banner ad: Beauty Must Haves Exclusive Savings */}
        {(() => {
          const wideBanner = getBannerForPage("Homepage Wide Banner", "", "Beauty Must Haves Exclusive Savings", "/shop");
          if (!wideBanner.img) return null;
          return (
            <Link href={wideBanner.link} style={{ margin: "6px 0 32px 0", borderRadius: "8px", overflow: "hidden", cursor: "pointer", display: "block" }} className="promo-card-hover">
              <picture style={{ display: "block", width: "100%" }}>
                {wideBanner.mobileImg && (
                  <source media="(max-width: 640px)" srcSet={wideBanner.mobileImg} />
                )}
                {wideBanner.tabletImg && (
                  <source media="(max-width: 1024px)" srcSet={wideBanner.tabletImg} />
                )}
                <img
                  src={wideBanner.img}
                  alt={wideBanner.title}
                  style={{
                    width: "100%",
                    height: "auto",
                    display: "block",
                  }}
                />
              </picture>
            </Link>
          );
        })()}

        {/* Custom / Additional Homepage Promo Banners (Synced from Admin Panel) */}
        {(() => {
          if (!bannersLoaded) return null;
          const customBanners = homepageBanners
            .filter((b: any) => {
              if (!b || b.isActive === false) return false;
              const p = (b.page || "").toLowerCase().trim();
              const rawImg = safeImageUrl(b.imageUrl || b.mediaUrl, "");
              if (!rawImg) return false;
              return p === "homepage" || p === "homepage custom" || p === "custom" || p === "wide & promo";
            })
            .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));

          if (customBanners.length === 0) return null;

          return (
            <section data-testid="custom-homepage-banners" style={{ margin: "12px 0 28px 0", display: "grid", gridTemplateColumns: customBanners.length === 1 ? "1fr" : "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" }}>
              {customBanners.map((b: any) => {
                const desktopSrc = safeImageUrl(b.imageUrl || b.mediaUrl, "");
                const mobileSrc = safeImageUrl(b.mobileImageUrl || desktopSrc, desktopSrc);
                const tabletSrc = safeImageUrl(b.tabletImageUrl || desktopSrc, desktopSrc);
                return (
                  <Link key={b.id} href={b.linkUrl || "/shop"} data-banner-id={b.id} style={{ borderRadius: "10px", overflow: "hidden", display: "block", boxShadow: "0 4px 14px rgba(0,0,0,0.06)" }} className="promo-card-hover">
                    <picture style={{ display: "block", width: "100%" }}>
                      {mobileSrc && <source media="(max-width: 640px)" srcSet={mobileSrc} />}
                      {tabletSrc && <source media="(max-width: 1024px)" srcSet={tabletSrc} />}
                      <img src={desktopSrc} alt={b.title || "Homepage Banner"} style={{ width: "100%", height: "auto", maxHeight: "340px", objectFit: "cover", display: "block" }} />
                    </picture>
                  </Link>
                );
              })}
            </section>
          );
        })()}

        {/* NEW ARRIVALS & TRENDING PRODUCTS (Live from database) */}
        {products && products.length > 0 ? (
          <section style={{ margin: "25px 0 35px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
            <div style={{ position: "relative", marginBottom: "20px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                NEW ARRIVALS & TRENDING
              </h2>
              <Link href="/shop" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                SEE ALL ›
              </Link>
            </div>

            <div className="homepage-product-grid mobile-limit-2">
              {products.slice(0, 4).map((p) => {
                const primaryImage = getProductImage(p);
                const primaryVariant = p.variants?.[0];
                const oldPrice = primaryVariant?.price || (p as any).price || 0;
                const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || (p as any).discountPrice || (p as any).price || 0;
                const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                return (
                  <div key={`new-${p.id}`} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                    {hasDiscount && discountPercent > 0 ? (
                      <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                        {discountPercent}% OFF
                      </div>
                    ) : (
                      <div style={{ backgroundColor: "#0284c7", color: "#fff", fontSize: "10.5px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                        NEW
                      </div>
                    )}

                    <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                      <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                      </svg>
                    </div>
                    <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                    </Link>
                    <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                      <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                        {p.name}
                      </Link>
                      <span style={{ backgroundColor: "#f1f5f9", color: "#475569", fontSize: "10px", fontWeight: "800", padding: "3px 10px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                        {p.brand?.name || "AUTHENTIC"}
                      </span>
                      <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                        {hasDiscount && (
                          <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                            ৳{oldPrice.toFixed(2)}
                          </span>
                        )}
                        <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                          ৳{currentPrice.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                        ★ ★ ★ ★ ★
                      </div>
                      {sizeLabel && (
                        <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                          {sizeLabel}
                        </div>
                      )}
                    </div>
                    <button
                      className="add-to-cart-btn"
                      onClick={() => handleAddToCart(p)}
                      disabled={addingToCartId === p.id}
                      style={{
                        backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                        color: "#ffffff",
                        border: "none",
                        padding: "12px",
                        fontWeight: "800",
                        fontSize: "13px",
                        letterSpacing: "0.5px",
                        cursor: addingToCartId === p.id ? "default" : "pointer",
                        width: "100%",
                        borderRadius: "0 0 12px 12px",
                        transition: "all 0.2s ease"
                      }}
                    >
                      {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ) : isClientMounted && loading ? (
          <ProductSectionSkeleton title="NEW ARRIVALS & TRENDING" />
        ) : null}



        {/* DEALS YOU CANNOT MISS Section */}
        {(() => {
          const dealDefaults = [
            { slot: "Deal Card 1", title: "Ombre 30% Off", link: "/shop?deal=ombre" },
            { slot: "Deal Card 2", title: "Marico Free Delivery", link: "/shop?deal=marico" },
            { slot: "Deal Card 3", title: "PNS Campaign", link: "/shop?deal=pns" },
            { slot: "Deal Card 4", title: "Senora Deal", link: "/shop?deal=senora" },
          ];
          const dbDeals = bannersLoaded
            ? homepageBanners
                .filter((b: any) => b && b.isActive !== false && ((b.page || "").toLowerCase().startsWith("deal card") || String(b.id || "").startsWith("deal-card-")))
                .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
                .map((b: any) => ({
                  id: b.id,
                  img: safeImageUrl(b.imageUrl || b.mediaUrl, ""),
                  title: b.title || "Deal",
                  link: b.linkUrl || "/shop",
                }))
                .filter((x: any) => Boolean(x.img))
            : dealDefaults.map((d) => ({ id: d.slot, ...getBannerForPage(d.slot, "", d.title, d.link) })).filter((x) => Boolean(x.img));

          if (bannersLoaded && dbDeals.length === 0) return null;

          return (
            <section style={{ margin: "30px 0 40px 0" }}>
              <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "20px", color: "#000" }}>
                DEALS YOU CANNOT MISS
              </h2>
              <div className="dycm-grid" suppressHydrationWarning>
                {dbDeals.map((b: any) => (
                  <Link key={b.id} href={b.link} data-banner-id={b.id} style={{ display: "block", overflow: "hidden", borderRadius: "8px" }} className="promo-card-hover">
                    <img
                      src={b.img}
                      alt={b.title || "Deal Banner"}
                      style={{ width: "100%", height: "auto", aspectRatio: "1/1", objectFit: "cover", display: "block" }}
                    />
                  </Link>
                ))}
              </div>
            </section>
          );
        })()}

        {/* CLEARANCE SALE Section (Right after DEALS YOU CANNOT MISS) */}
        {(() => {
          const seen = new Set<string>();
          const clearanceProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const match = productHasCategoryMatch(p, ["clearance"]) || p.name?.toLowerCase().includes("clearance");
              if (match) seen.add(p.id);
              return match;
            })
            .slice(0, 4);

          if (clearanceProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="CLEARANCE SALE" />;
            return null;
          }

          return (
            <section style={{ margin: "30px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  CLEARANCE SALE
                </h2>
                <Link href="/shop?category=Clearance%20Sale" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {clearanceProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          CLEARANCE
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* SKIN CARE Section */}
        {(() => {
          const seen = new Set<string>();
          const skincareProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const match = productHasCategoryMatch(p, ["skin"]) || p.name?.toLowerCase().includes("serum") || p.name?.toLowerCase().includes("cream") || p.name?.toLowerCase().includes("sunscreen") || p.name?.toLowerCase().includes("moisturizer") || p.name?.toLowerCase().includes("toner") || p.name?.toLowerCase().includes("face wash");
              if (match) seen.add(p.id);
              return match;
            })
            .slice(0, 4);

          if (skincareProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="SKIN CARE" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  SKIN CARE
                </h2>
                <Link href="/shop?category=Skincare" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {skincareProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          SKIN CARE
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* TOP BRANDS & OFFERS Section */}
        {(() => {
          const brandDefaults = [
            { slot: "Brand Offer 1", title: "The Ordinary", link: "/shop?brand=the-ordinary" },
            { slot: "Brand Offer 2", title: "Skin Cafe", link: "/shop?brand=skin-cafe" },
            { slot: "Brand Offer 5", title: "Treasure of Glow", link: "/shop?brand=treasure-of-glow" },
            { slot: "Brand Offer 6", title: "Trimmer Offer", link: "/shop?category=trimmer" },
          ];
          const dbBrandOffers = bannersLoaded
            ? homepageBanners
                .filter((b: any) => b && b.isActive !== false && ((b.page || "").toLowerCase().startsWith("brand offer") || String(b.id || "").startsWith("brand-offer-")))
                .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
                .map((b: any) => ({
                  id: b.id,
                  img: safeImageUrl(b.imageUrl || b.mediaUrl, ""),
                  title: b.title || "Brand Offer",
                  link: b.linkUrl || "/shop",
                }))
                .filter((x: any) => Boolean(x.img))
            : brandDefaults.map((d) => ({ id: d.slot, ...getBannerForPage(d.slot, "", d.title, d.link) })).filter((x) => Boolean(x.img));

          if (bannersLoaded && dbBrandOffers.length === 0) return null;

          return (
            <section style={{ margin: "30px 0" }}>
              <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "16px", color: "#000" }}>
                TOP BRANDS & OFFERS
              </h2>
              <div className="top-brands-grid" suppressHydrationWarning>
                {dbBrandOffers.map((b: any) => (
                  <Link key={b.id} href={b.link} data-banner-id={b.id} style={{ display: "block", overflow: "hidden", borderRadius: "10px", transition: "transform 0.2s ease" }} className="promo-card-hover">
                    <img
                      src={b.img}
                      alt={b.title || "Brand Offer"}
                      style={{ width: "100%", height: "auto", display: "block", borderRadius: "10px" }}
                    />
                  </Link>
                ))}
              </div>
            </section>
          );
        })()}

        {/* BOGO Section */}
        {(() => {
          const seen = new Set<string>();
          const bogoProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const match = productHasCategoryMatch(p, ["bogo"]) || p.name?.toLowerCase().includes("bogo") || p.name?.toLowerCase().includes("buy 1");
              if (match) seen.add(p.id);
              return match;
            })
            .slice(0, 4);

          if (bogoProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="BOGO" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  BOGO
                </h2>
                <Link href="/shop?category=BOGO" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {bogoProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          BOGO OFFER
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* MAKEUP Section (After TOP BRANDS & OFFERS / Above LIMITED TIME OFFERS) */}
        {(() => {
          const seen = new Set<string>();
          const makeupProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const isMakeupCat = productHasCategoryMatch(p, ["makeup"]) && !String(p.category?.name || "").toLowerCase().includes("tool");
              const match = isMakeupCat || p.name?.toLowerCase().includes("lipstick") || p.name?.toLowerCase().includes("mascara") || p.name?.toLowerCase().includes("powder") || p.name?.toLowerCase().includes("foundation") || p.name?.toLowerCase().includes("primer") || p.name?.toLowerCase().includes("gloss");
              if (match) seen.add(p.id);
              return match;
            })
            .slice(0, 4);

          if (makeupProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="MAKEUP" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  MAKEUP
                </h2>
                <Link href="/shop?category=Makeup" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {makeupProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          MAKEUP
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Wide Image Banner below MAKEUP Products & right above LIMITED TIME OFFERS */}
        {(() => {
          const midWide = getBannerForPage("New Arrivals Wide Card", "", "Makeup & Offers Spotlight Banner", "/shop?sort=latest");
          if (!midWide.img) return null;
          return (
            <Link href={midWide.link} style={{ margin: "12px 0 32px 0", borderRadius: "10px", overflow: "hidden", cursor: "pointer", display: "block", boxShadow: "0 4px 16px rgba(0,0,0,0.06)" }} className="promo-card-hover">
              <picture style={{ display: "block", width: "100%" }}>
                {midWide.mobileImg && (
                  <source media="(max-width: 640px)" srcSet={midWide.mobileImg} />
                )}
                {midWide.tabletImg && (
                  <source media="(max-width: 1024px)" srcSet={midWide.tabletImg} />
                )}
                <img
                  src={midWide.img}
                  alt={midWide.title}
                  style={{ width: "100%", height: "auto", display: "block" }}
                />
              </picture>
            </Link>
          );
        })()}

        {/* LIMITED TIME OFFERS Section */}
        {(() => {
          const ltoDefaults = [
            { slot: "BOGO", title: "BOGO Deals", link: "/shop?campaign=BOGO" },
            { slot: "COMBO", title: "Combo Specials", link: "/shop?campaign=COMBO" },
            { slot: "OFFERS", title: "Special Offers", link: "/shop?campaign=OFFERS" },
            { slot: "Clearance SALE", title: "Clearance Sale", link: "/shop?campaign=Clearance%20SALE" },
          ];
          const dbLimited = bannersLoaded
            ? homepageBanners
                .filter((b: any) => {
                  if (!b || b.isActive === false) return false;
                  const p = (b.page || "").toLowerCase().trim();
                  const id = String(b.id || "").toLowerCase();
                  return p === "bogo" || p === "combo" || p === "offers" || p === "clearance sale" || p.startsWith("limited") || id.startsWith("limited-");
                })
                .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
                .map((b: any) => ({
                  id: b.id,
                  img: safeImageUrl(b.imageUrl || b.mediaUrl, ""),
                  title: b.title || "Limited Offer",
                  link: b.linkUrl || "/shop",
                }))
                .filter((x: any) => Boolean(x.img))
            : ltoDefaults.map((d) => ({ id: d.slot, ...getBannerForPage(d.slot, "", d.title, d.link) })).filter((x) => Boolean(x.img));

          if (bannersLoaded && dbLimited.length === 0) return null;

          return (
            <section style={{ margin: "40px 0" }}>
              <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "20px", color: "#000" }}>
                LIMITED TIME OFFERS
              </h2>
              <div className="limited-offers-grid" suppressHydrationWarning>
                {dbLimited.map((b: any) => (
                  <Link key={b.id} href={b.link} data-banner-id={b.id} style={{ display: "block", overflow: "hidden", borderRadius: "8px" }} className="promo-card-hover">
                    <img
                      src={b.img}
                      alt={b.title || "Limited Time Offer"}
                      style={{ width: "100%", height: "auto", aspectRatio: "1/1", objectFit: "cover", display: "block" }}
                    />
                  </Link>
                ))}
              </div>
            </section>
          );
        })()}

        {/* PERFECT MATCH WITH COMBO Section */}
        {(() => {
          const seen = new Set<string>();
          const comboProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const match = productHasCategoryMatch(p, ["combo"]) || p.name?.toLowerCase().includes("combo") || Boolean((p as any).isCombo);
              if (match) seen.add(p.id);
              return match;
            })
            .sort((a, b) => {
              const discA = (a.variants?.[0]?.price || 0) - (a.variants?.[0]?.discountPrice || a.variants?.[0]?.price || 0);
              const discB = (b.variants?.[0]?.price || 0) - (b.variants?.[0]?.discountPrice || b.variants?.[0]?.price || 0);
              return discB - discA;
            })
            .slice(0, 4);

          if (comboProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="PERFECT MATCH WITH COMBO" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  PERFECT MATCH WITH COMBO
                </h2>
                <Link href="/shop?category=Combo" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {comboProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          COMBO
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ <span style={{ color: "#cbd5e1" }}>★</span>
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* EXCLUSIVE OFFER Section */}
        {(() => {
          const seen = new Set<string>();
          const exclusiveProducts = products
            .filter(p => {
              if (!p?.id || seen.has(p.id)) return false;
              const match = productHasCategoryMatch(p, ["exclusive"]) || p.name?.toLowerCase().includes("exclusive");
              if (match) seen.add(p.id);
              return match;
            })
            .slice(0, 4);

          if (exclusiveProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="EXCLUSIVE OFFER" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  EXCLUSIVE OFFER
                </h2>
                <Link href="/shop?category=Exclusive%20Offer" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {exclusiveProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          EXCLUSIVE OFFER
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ <span style={{ color: "#cbd5e1" }}>★</span>
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* MAKEUP TOOLS Section (Above SHOP BEAUTY PRODUCTS BY CATEGORY) */}
        {(() => {
          const toolProducts = products
            .filter(p => p.category?.name?.toLowerCase().includes("tool") || p.name?.toLowerCase().includes("brush") || p.name?.toLowerCase().includes("sponge") || p.name?.toLowerCase().includes("curler") || p.name?.toLowerCase().includes("applicator"))
            .slice(0, 4);

          if (toolProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="MAKEUP TOOLS" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  MAKEUP TOOLS
                </h2>
                <Link href="/shop?category=Makeup%20Tools" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {toolProducts.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          MAKEUP TOOLS
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* SHOP BEAUTY PRODUCTS BY CATEGORY Section */}
        {(() => {
          // 8 Canonical Categories aligned with Admin Panel CARD_SLOTS, Official Banners & Image Assets
          const CANONICAL_CATEGORY_SLOTS = [
            { slotId: "cat-card-cosmetics", name: "Cosmetics", slug: "cosmetics", pageName: "Category: Cosmetics", defaultImg: "/banners/1795248298104-1.png", aliases: ["cosmetics", "cosmetic", "cat-card-cosmetics", "cat-cosmetics", "kbeauty", "k-beauty"] },
            { slotId: "cat-card-makeup", name: "Makeup", slug: "makeup", pageName: "Category: Makeup", defaultImg: "/banners/1795246745435-8.png", aliases: ["makeup", "cat-card-makeup", "cat-makeup"] },
            { slotId: "cat-card-skin", name: "Skin Care", slug: "skincare", pageName: "Category: Skin", defaultImg: "/banners/1795248428897-3.png", aliases: ["skin", "skincare", "skin care", "cat-card-skin", "cat-skin"] },
            { slotId: "cat-card-hair", name: "Hair Care", slug: "haircare", pageName: "Category: Hair", defaultImg: "/banners/1795248333712-4.png", aliases: ["hair", "haircare", "hair care", "cat-card-hair", "cat-hair"] },
            { slotId: "cat-card-personal-care", name: "Bath & Body", slug: "personal-care", pageName: "Category: Personal Care", defaultImg: "/banners/1795248447541-2.png", aliases: ["bath", "bath & body", "bath and body", "personal care", "personal-care", "cat-card-personal-care"] },
            { slotId: "cat-card-mom-baby", name: "Mom & Baby", slug: "mom-baby", pageName: "Category: Mom & Baby", defaultImg: "/banners/1795248375067-5.png", aliases: ["mom", "mom & baby", "mom and baby", "mombaby", "cat-card-mom-baby"] },
            { slotId: "cat-card-fragrance", name: "Fragrance", slug: "fragrance", pageName: "Category: Fragrance", defaultImg: "/banners/1795248468415-6.png", aliases: ["fragrance", "fregnance", "perfume", "cat-card-fragrance"] },
            { slotId: "cat-card-undergarments", name: "Undergarments", slug: "undergarments", pageName: "Category: Undergarments", defaultImg: "/banners/1795248459173-7.png", aliases: ["undergarments", "undergarment", "cat-card-undergarments"] },
          ];

          return (
            <section style={{ margin: "40px 0" }}>
              <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "20px", color: "#000" }}>
                SHOP BEAUTY PRODUCTS BY CATEGORY
              </h2>
              <div className="categories-grid" suppressHydrationWarning>
                {(() => {
                  const categoryCards = bannersLoaded
                    ? homepageBanners
                        .filter((b: any) => {
                          if (!b || b.isActive === false) return false;
                          const p = (b.page || "").toLowerCase().trim();
                          const id = String(b.id || "").toLowerCase();
                          return p.startsWith("category:") || id.startsWith("cat-card-");
                        })
                        .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
                        .map((b: any) => {
                          const matchedSlot = CANONICAL_CATEGORY_SLOTS.find(
                            (s) => s.slotId === b.id || s.pageName.toLowerCase() === (b.page || "").toLowerCase().trim()
                          );
                          const img = safeImageUrl(b.imageUrl || b.mediaUrl, "");
                          const cleanName = (b.page || b.title || "Category").replace(/^Category Card:\s*|^Category:\s*/i, "").trim();
                          return {
                            slotId: b.id,
                            name: cleanName || matchedSlot?.name || "Category",
                            link: b.linkUrl || (matchedSlot ? `/shop?category=${encodeURIComponent(matchedSlot.slug)}` : "/shop"),
                            img,
                            defaultImg: matchedSlot?.defaultImg || "",
                          };
                        })
                    : CANONICAL_CATEGORY_SLOTS.map((slot) => {
                        const defaultLink = `/shop?category=${encodeURIComponent(slot.slug)}`;
                        const bannerInfo = getBannerForPage(slot.pageName, "", slot.name, defaultLink);
                        const img = safeImageUrl(bannerInfo.img || slot.defaultImg, "");
                        return {
                          slotId: slot.slotId,
                          name: slot.name,
                          link: (bannerInfo.link && bannerInfo.link !== "#") ? bannerInfo.link : defaultLink,
                          img,
                          defaultImg: slot.defaultImg,
                        };
                      });

                  return categoryCards.map((card: any) => (
                    <Link
                      key={card.slotId}
                      href={card.link}
                      data-banner-id={card.slotId}
                      style={{ display: "block", borderRadius: "10px", overflow: "hidden", cursor: "pointer", textDecoration: "none" }}
                      className="promo-card-hover"
                    >
                      {card.img ? (
                        <img
                          src={card.img}
                          alt={card.name}
                          onError={(e) => {
                            if (card.defaultImg && e.currentTarget.src !== card.defaultImg) {
                              e.currentTarget.src = card.defaultImg;
                            }
                          }}
                          style={{ width: "100%", height: "auto", aspectRatio: "1 / 1", objectFit: "cover", display: "block", borderRadius: "10px" }}
                        />
                      ) : (
                        <div style={{ width: "100%", aspectRatio: "1 / 1", background: "linear-gradient(135deg, #fdf2f8, #fbcfe8)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", borderRadius: "10px", padding: "10px" }}>
                          <span style={{ fontSize: "28px", marginBottom: "4px" }}>✨</span>
                          <span style={{ fontSize: "12px", fontWeight: "800", color: "#db2777", textAlign: "center" }}>{card.name}</span>
                        </div>
                      )}
                    </Link>
                  ));
                })()}
              </div>
            </section>
          );
        })()}

        {/* HAIR CARE Section (Below SHOP BEAUTY PRODUCTS BY CATEGORY) */}
        {(() => {
          const hairProducts = products
            .filter(p => p.category?.name?.toLowerCase().includes("hair") || p.name?.toLowerCase().includes("hair") || p.name?.toLowerCase().includes("shampoo") || p.name?.toLowerCase().includes("conditioner"))
            .slice(0, 4);

          if (hairProducts.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="HAIR CARE" />;
            return null;
          }

          return (
            <section style={{ margin: "40px 0", backgroundColor: "#ffffff", padding: "10px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", color: "#000", margin: 0 }}>
                  HAIR CARE
                </h2>
                <Link href="/shop?category=haircare" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {hairProducts.map((p, idx) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id ? `${p.id}-${idx}` : idx} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#e2136e", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          HAIR CARE
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* Promotional Banner (Lux Royale Promo) */}
        {(() => {
          const promo = getBannerForPage("Promo Banner", "/banners/lux-royale-promo.jpg", "Promotional Offer", "/shop");
          const promoImg = bannersLoaded ? promo.img : (promo.img || "/banners/lux-royale-promo.jpg");
          if (!promoImg) return null;
          const promoLink = promo.link || "/shop";

          return (
            <section style={{ margin: "25px 0 35px 0" }}>
              <Link
                href={promoLink}
                style={{
                  display: "block",
                  width: "100%",
                  borderRadius: "12px",
                  overflow: "hidden",
                  boxShadow: "0 4px 18px rgba(0,0,0,0.06)",
                  transition: "transform 0.25s ease, box-shadow 0.25s ease",
                }}
                className="promo-card-hover"
              >
                <img
                  src={promoImg}
                  alt={promo.title || "Promotional Banner"}
                  style={{
                    width: "100%",
                    height: "auto",
                    display: "block",
                    aspectRatio: "1200 / 140",
                    objectFit: "cover"
                  }}
                  onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/banners/lux-royale-promo.jpg"; }}
                />
              </Link>
            </section>
          );
        })()}

        {/* JUST ARRIVED / NEW ARRIVALS Section */}
        {(() => {
          const sorted = [...products].sort((a, b) => new Date((b as any).createdAt || 0).getTime() - new Date((a as any).createdAt || 0).getTime());
          const newArrivals = sorted.slice(0, 4);
          if (newArrivals.length === 0) {
            if (isClientMounted && loading) return <ProductSectionSkeleton title="JUST ARRIVED" />;
            return null;
          }

          return (
            <section style={{ margin: "35px 0 35px 0" }}>
              <div style={{ position: "relative", marginBottom: "20px" }}>
                <h2 style={{ fontSize: "14px", fontWeight: "900", color: "#000000", textTransform: "uppercase", letterSpacing: "1.5px", textAlign: "center", margin: 0 }}>
                  JUST ARRIVED
                </h2>
                <Link href="/shop?sort=newest" style={{ position: "absolute", right: "0", top: "50%", transform: "translateY(-50%)", backgroundColor: "#e2136e", color: "#ffffff", padding: "6px 14px", borderRadius: "20px", fontSize: "11.5px", fontWeight: "800", textDecoration: "none", boxShadow: "0 2px 8px rgba(226,19,110,0.25)" }}>
                  SEE ALL ›
                </Link>
              </div>

              <div className="homepage-product-grid mobile-limit-2">
                {newArrivals.map((p) => {
                  const primaryImage = getProductImage(p);
                  const primaryVariant = p.variants?.[0];
                  const oldPrice = primaryVariant?.price || 0;
                  const currentPrice = primaryVariant?.discountPrice || primaryVariant?.price || 0;
                  const hasDiscount = Boolean(primaryVariant?.discountPrice && primaryVariant.discountPrice < primaryVariant.price);
                  const discountPercent = hasDiscount && oldPrice > 0 ? Math.round(((oldPrice - currentPrice) / oldPrice) * 100) : 0;
                  const sizeLabel = (primaryVariant as any)?.size || (primaryVariant?.name && !primaryVariant.name.toLowerCase().includes("default") ? primaryVariant.name : "");

                  return (
                    <div key={p.id} className="product-card" style={{ backgroundColor: "#ffffff", borderRadius: "12px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "space-between", position: "relative" }}>
                      {hasDiscount && discountPercent > 0 && (
                        <div style={{ backgroundColor: "#e2136e", color: "#fff", fontSize: "11px", fontWeight: "800", padding: "4px 10px", borderRadius: "0 0 10px 0", position: "absolute", top: 0, left: 0, zIndex: 5 }}>
                          {discountPercent}% OFF
                        </div>
                      )}

                      <div className={`wishlist-btn ${wishlist.includes(p.id) ? "active" : ""}`} onClick={() => toggleWishlist(p.id)}>
                        <svg fill={wishlist.includes(p.id) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="18" height="18">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"></path>
                        </svg>
                      </div>
                      <Link href={getProductUrl(p)} className="card-image" style={{ height: "230px", backgroundColor: "#ffffff", padding: "16px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <img src={primaryImage} alt={p.name} loading="lazy" onError={(e) => { (e.currentTarget as HTMLImageElement).src = FALLBACK_PRODUCT_IMG; }} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                      </Link>
                      <div className="card-body" style={{ padding: "12px 14px", display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", flex: 1, justifyContent: "space-between" }}>
                        <Link href={getProductUrl(p)} className="card-title" style={{ fontSize: "14px", fontWeight: "600", color: "#1e293b", textDecoration: "none", lineHeight: "1.3", marginBottom: "8px", height: "38px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                          {p.name}
                        </Link>
                        <span style={{ backgroundColor: "#10b981", color: "#ffffff", fontSize: "10px", fontWeight: "900", padding: "3px 12px", borderRadius: "12px", textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: "8px" }}>
                          JUST ARRIVED
                        </span>
                        <div className="card-price-row" style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                          {hasDiscount && (
                            <span className="old-price" style={{ fontSize: "13px", color: "#94a3b8", textDecoration: "line-through", fontWeight: "600" }}>
                              ৳{oldPrice.toFixed(2)}
                            </span>
                          )}
                          <span className="price" style={{ fontSize: "16px", fontWeight: "800", color: "#e2136e" }}>
                            ৳{currentPrice.toFixed(2)}
                          </span>
                        </div>
                        <div style={{ color: "#f59e0b", fontSize: "13px", display: "flex", gap: "2px", marginBottom: "4px" }}>
                          ★ ★ ★ ★ ★
                        </div>
                        {sizeLabel && (
                          <div style={{ fontSize: "13px", fontWeight: "700", color: "#1e293b", marginBottom: "10px" }}>
                            {sizeLabel}
                          </div>
                        )}
                      </div>
                      <button
                        className="add-to-cart-btn"
                        onClick={() => handleAddToCart(p)}
                        disabled={addingToCartId === p.id}
                        style={{
                          backgroundColor: addingToCartId === p.id ? "#059669" : "#581c87",
                          color: "#ffffff",
                          border: "none",
                          padding: "12px",
                          fontWeight: "800",
                          fontSize: "13px",
                          letterSpacing: "0.5px",
                          cursor: addingToCartId === p.id ? "default" : "pointer",
                          width: "100%",
                          borderRadius: "0 0 12px 12px",
                          transition: "all 0.2s ease"
                        }}
                      >
                        {addingToCartId === p.id ? "✓ ADDED!" : "ADD TO CART"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* SHOP BY CONCERN Section */}
        <section style={{ margin: "20px 0 10px 0" }}>
          <h2 style={{ fontSize: "14px", fontWeight: "800", textAlign: "center", textTransform: "uppercase", letterSpacing: "1.5px", marginBottom: "20px", color: "#000" }}>
            SHOP BY CONCERN
          </h2>
          <div className="concerns-grid" suppressHydrationWarning>
            {(() => {
              const CONCERN_DEFAULTS = [
                { id: "Concern: Acne", title: "Acne Treatment", icon: "🌿", color: "#ecfdf5", border: "#a7f3d0", link: "/shop?category=skincare&sub=Acne%20Treatment", extra: false },
                { id: "Concern: Anti Aging", title: "Anti Aging Treatment", icon: "✨", color: "#fffbeb", border: "#fde68a", link: "/shop?category=skincare&sub=Anti%20Aging", extra: false },
                { id: "Concern: Dandruff", title: "Dandruff Solution", icon: "💧", color: "#eff6ff", border: "#bfdbfe", link: "/shop?category=haircare&sub=Dandruff", extra: false },
                { id: "Concern: Dry Skin", title: "Dry Skin Treatment", icon: "🧴", color: "#fef2f2", border: "#fecaca", link: "/shop?category=skincare&sub=Dry%20Skin", extra: false },
                { id: "Concern: Hair Fall", title: "Hair Fall Treatment", icon: "💇‍♀️", color: "#faf5ff", border: "#e9d5ff", link: "/shop?category=haircare&sub=Hair%20Fall", extra: true },
                { id: "Concern: Oil Control", title: "Oil Control Treatment", icon: "🍃", color: "#f0fdf4", border: "#bbf7d0", link: "/shop?category=skincare", extra: true },
                { id: "Concern: Pore Care", title: "Pore Care", icon: "🫧", color: "#f0f9ff", border: "#bae6fd", link: "/shop?category=skincare&sub=Pore%20Care", extra: true },
                { id: "Concern: Spot Treatment", title: "Spot Treatment", icon: "🎯", color: "#fdf4ff", border: "#f5d0fe", link: "/shop?category=skincare", extra: true },
                { id: "Concern: Hair Thinning", title: "Hair Thinning Solution", icon: "🌾", color: "#fff7ed", border: "#fed7aa", link: "/shop?category=haircare", extra: true },
                { id: "Concern: Sun Burn", title: "Sun Burn Treatment", icon: "☀️", color: "#fff1f2", border: "#fecdd3", link: "/shop?category=skincare", extra: true },
              ];

              const concernCards = bannersLoaded
                ? homepageBanners
                    .filter((b: any) => {
                      if (!b || b.isActive === false) return false;
                      const p = (b.page || "").toLowerCase().trim();
                      const id = String(b.id || "").toLowerCase();
                      return p.startsWith("concern:") || id.startsWith("concern-card-");
                    })
                    .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
                    .map((b: any, idx: number) => {
                      const meta = CONCERN_DEFAULTS.find((c) => c.id.toLowerCase() === (b.page || "").toLowerCase().trim()) || CONCERN_DEFAULTS[idx % CONCERN_DEFAULTS.length];
                      const cleanTitle = (b.title || "").replace(/^Concern Card:\s*/i, "").trim() || meta.title;
                      return {
                        id: b.id,
                        title: cleanTitle,
                        icon: meta.icon,
                        color: b.bgColor && b.bgColor !== "#ffffff" ? b.bgColor : meta.color,
                        border: meta.border,
                        link: b.linkUrl || meta.link,
                        img: safeImageUrl(b.imageUrl || b.mediaUrl, ""),
                        extra: idx >= 4,
                      };
                    })
                : CONCERN_DEFAULTS.map((c) => {
                    const banner = getBannerForPage(c.id, "", c.title, c.link);
                    return { ...c, img: banner.img, link: banner.link };
                  });

              return concernCards.map((concern: any) => (
                <Link
                  key={concern.id}
                  href={concern.link}
                  data-banner-id={concern.id}
                  style={{ display: "block", overflow: "hidden", borderRadius: "10px", textDecoration: "none" }}
                  className={`promo-card-hover ${concern.extra ? "concern-card-extra" : ""}`}
                >
                  {concern.img ? (
                    <img
                      src={concern.img}
                      alt={concern.title}
                      style={{ width: "100%", height: "auto", aspectRatio: "1 / 1", objectFit: "cover", display: "block", borderRadius: "10px" }}
                    />
                  ) : (
                    <div style={{
                      aspectRatio: "1 / 1",
                      backgroundColor: concern.color,
                      border: `1.5px solid ${concern.border}`,
                      borderRadius: "10px",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "10px",
                      boxShadow: "0 2px 6px rgba(0,0,0,0.03)"
                    }}>
                      <span style={{ fontSize: "24px", marginBottom: "4px" }}>{concern.icon}</span>
                      <span style={{ fontSize: "11px", fontWeight: "800", color: "#1e293b", textAlign: "center", lineHeight: "1.2" }}>{concern.title}</span>
                    </div>
                  )}
                </Link>
              ));
            })()}
          </div>
        </section>

        {/* End of content sections */}
      </main>

      <Footer />
      <MobileNavbar />

      {/* Shajgoj-style Android Promotional Push Notification Card */}
      {showNotification && activeNotification && (
        <div style={{
          position: "fixed",
          bottom: "85px",
          right: "20px",
          width: "360px",
          maxWidth: "calc(100vw - 32px)",
          backgroundColor: "#ffffff",
          boxShadow: "0 14px 35px rgba(0, 0, 0, 0.22), 0 0 0 1px rgba(226, 19, 110, 0.15)",
          borderRadius: "20px",
          overflow: "hidden",
          zIndex: 10000,
          display: "flex",
          flexDirection: "column",
          animation: "slideInUp 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
          fontFamily: "inherit"
        }}>
          {/* Android Notification Header row */}
          <div style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 16px 8px 16px",
            backgroundColor: "#fff5f8",
            borderBottom: "1px solid #fce7ef"
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <div style={{
                width: "28px",
                height: "28px",
                borderRadius: "50%",
                background: "linear-gradient(135deg, #e2136e 0%, #ff5292 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#ffffff",
                fontWeight: "900",
                fontSize: "13px",
                boxShadow: "0 2px 6px rgba(226,19,110,0.3)"
              }}>
                G
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={{ fontSize: "13px", fontWeight: "800", color: "#1e293b" }}>GlowGoodly</span>
                <span style={{ fontSize: "11px", color: "#94a3b8" }}>•</span>
                <span style={{ fontSize: "11px", fontWeight: "600", color: "#64748b" }}>Live Offer</span>
              </div>
            </div>
            <button
              onClick={() => {
                localStorage.setItem("glowgoodly_last_notification_closed", activeNotification.id);
                setShowNotification(false);
              }}
              aria-label="Close notification"
              style={{
                background: "#ffffff",
                border: "1px solid #f1f5f9",
                borderRadius: "50%",
                width: "24px",
                height: "24px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "14px",
                fontWeight: "bold",
                color: "#64748b",
                cursor: "pointer",
                boxShadow: "0 1px 3px rgba(0,0,0,0.08)"
              }}
            >
              ×
            </button>
          </div>

          {/* Optional Banner Image - Disabled for clean notifications */}
          {false && activeNotification.imageUrl && (
            <div style={{ width: "100%", height: "130px", overflow: "hidden", backgroundColor: "#f8fafc" }}>
              <img
                src={safeImageUrl(activeNotification.imageUrl, FALLBACK_PRODUCT_IMG)}
                alt="Promo Banner"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            </div>
          )}

          {/* Notification Body */}
          <div style={{ padding: "14px 16px 16px 16px", display: "flex", flexDirection: "column", gap: "8px" }}>
            <h4 style={{
              margin: 0,
              fontSize: "15px",
              fontWeight: "900",
              color: "#0f172a",
              lineHeight: "1.35",
              letterSpacing: "-0.2px"
            }}>
              {activeNotification.title}
            </h4>
            <p style={{
              margin: 0,
              fontSize: "13px",
              color: "#475569",
              fontWeight: "500",
              lineHeight: "1.45"
            }}>
              {activeNotification.message}
            </p>
            {activeNotification.linkUrl && (
              <Link
                href={activeNotification.linkUrl}
                onClick={() => {
                  localStorage.setItem("glowgoodly_last_notification_closed", activeNotification.id);
                  setShowNotification(false);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  background: "linear-gradient(135deg, #e2136e 0%, #d81b60 100%)",
                  color: "#ffffff",
                  padding: "10px 16px",
                  borderRadius: "12px",
                  fontSize: "13px",
                  fontWeight: "800",
                  textDecoration: "none",
                  marginTop: "6px",
                  boxShadow: "0 4px 14px rgba(226,19,110,0.35)",
                  transition: "transform 0.15s ease"
                }}
              >
                <span>অর্ডার করুন এখনই</span>
                <span style={{ fontSize: "14px" }}>🛍️</span>
              </Link>
            )}
          </div>
          <style>{`
            @keyframes slideInUp {
              from { transform: translateY(20px); opacity: 0; }
              to { transform: translateY(0); opacity: 1; }
            }
          `}</style>
        </div>
      )}
    </>
  );
}
