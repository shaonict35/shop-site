import type { Metadata } from "next";
import { cache } from "react";
import ProductClient from "./ProductClient";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

const getProduct = cache(async (id: string) => {
  if (!id || id === "default" || id === "undefined") return null;
  try {
    const rawUrl = (process.env.NEXT_PUBLIC_API_URL || "https://api.glowgoodly.com").trim().replace(/\/+$/, "");
    const apiBase = rawUrl.endsWith("/api") ? rawUrl : `${rawUrl}/api`;

    const res = await fetch(`${apiBase}/products/${encodeURIComponent(id)}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3500),
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data?.product || data;
  } catch {
    return null;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const product = await getProduct(id);

  if (!product) {
    return {
      title: "Authentic Product",
      description: "Explore 100% genuine cosmetics and skincare products at GlowGoodly Bangladesh.",
    };
  }

  const cleanDescription = (product.metaDescription || product.description || "")
    .replace(/<[^>]*>?/gm, "")
    .slice(0, 160)
    .trim();

  const description = cleanDescription
    ? `${cleanDescription} — Buy authentic in Bangladesh at GlowGoodly with fast cash on delivery.`
    : `Buy authentic ${product.name} at GlowGoodly Bangladesh. 100% original guaranteed with fast delivery across BD.`;

  const rawImage =
    product.ogImage ||
    product.images?.find((img: any) => img.isPrimary)?.url ||
    product.images?.[0]?.url;
  const primaryImage =
    rawImage && !rawImage.includes("shop.glowgoodly.com")
      ? rawImage
      : "/placeholder-product.svg";

  const productSlug = product.slug || id;
  const canonicalUrl = product.canonicalUrl?.trim() || `https://shop.glowgoodly.com/product/${productSlug}`;
  const pageTitle = product.metaTitle?.trim() || `${product.name} — Authentic in Bangladesh`;
  const pageDescription = product.metaDescription?.trim() || description;
  const ogTitle = product.ogTitle?.trim() || `${pageTitle} | GlowGoodly Bangladesh`;
  const ogDescription = product.ogDescription?.trim() || pageDescription;
  const imgAlt = product.imageAltText?.trim() || product.name;
  const shouldIndex = product.robotsIndex !== "noindex" && product.status !== "Draft" && product.status !== "Inactive";
  const shouldFollow = product.robotsFollow !== "nofollow";

  const keywordsList = product.metaKeywords
    ? (Array.isArray(product.metaKeywords) ? product.metaKeywords : String(product.metaKeywords).split(",").map((k: string) => k.trim()).filter(Boolean))
    : [
        product.name,
        `${product.name} price in bd`,
        `${product.brand?.name || "cosmetics"} bangladesh`,
        "buy authentic skincare bd",
        "glowgoodly",
      ];

  return {
    title: pageTitle,
    description: pageDescription,
    keywords: keywordsList,
    robots: {
      index: shouldIndex,
      follow: shouldFollow,
    },
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: canonicalUrl,
      siteName: "GlowGoodly",
      images: [
        {
          url: primaryImage,
          width: 800,
          height: 800,
          alt: imgAlt,
        },
      ],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [primaryImage],
    },
  };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const product = await getProduct(id);

  let jsonLd = null;
  if (product) {
    const primaryVariant = product.variants?.find((v: any) => v.status !== "Disabled") || product.variants?.[0];
    const price = primaryVariant?.discountPrice || primaryVariant?.price || 0;
    const inStock = product.variants?.some((v: any) => v.status !== "Disabled" && v.status !== "OutOfStock" && (v.stock ?? 0) > 0) ?? true;
    const images = product.images?.map((img: any) => img.url) || [];
    const reviews = product.reviews || [];
    const reviewCount = reviews.length;
    const avgRating =
      reviewCount > 0
        ? (
            reviews.reduce(
              (acc: number, r: any) => acc + (Number(r.rating) || 5),
              0
            ) / reviewCount
          ).toFixed(1)
        : "5.0";

    jsonLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      "name": product.name,
      "image":
        images.length > 0
          ? images
          : ["https://shop.glowgoodly.com/user-glow-logo.png"],
      "description": (
        product.metaDescription ||
        product.description ||
        product.name
      )
        .replace(/<[^>]*>?/gm, "")
        .slice(0, 300),
      "sku": primaryVariant?.sku || product.id,
      "brand": {
        "@type": "Brand",
        "name": product.brand?.name || "Authentic",
      },
      "offers": {
        "@type": "Offer",
        "url": `https://shop.glowgoodly.com/product/${product.slug || product.id}`,
        "priceCurrency": "BDT",
        "price": price,
        "priceValidUntil": "2027-12-31",
        "availability": inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        "itemCondition": "https://schema.org/NewCondition",
        "seller": {
          "@type": "Organization",
          "name": "GlowGoodly Bangladesh",
        },
      },
      ...(reviewCount > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: avgRating,
              reviewCount: reviewCount,
            },
            review: reviews.map((rev: any) => ({
              "@type": "Review",
              author: {
                "@type": "Person",
                name: rev.customerName || "Customer",
              },
              datePublished: rev.createdAt,
              reviewBody: rev.comment || "",
              reviewRating: {
                "@type": "Rating",
                ratingValue: rev.rating || 5,
              },
            })),
          }
        : {}),
    };
  }

  const breadcrumbJsonLd = product ? {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://shop.glowgoodly.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": product.category?.name || "Shop",
        "item": `https://shop.glowgoodly.com/shop?category=${encodeURIComponent(product.category?.slug || product.category?.name || "all")}`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": product.name,
        "item": `https://shop.glowgoodly.com/product/${product.slug || product.id}`
      }
    ]
  } : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
      {breadcrumbJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
        />
      )}
      <ProductClient initialProduct={product} />
    </>
  );
}
