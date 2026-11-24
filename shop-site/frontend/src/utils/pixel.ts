import { API_BASE } from "./api";

// Meta (Facebook) Pixel Utility Functions for Standard E-commerce Tracking

export const trackPixelEvent = (eventName: string, params?: Record<string, any>) => {
  if (typeof window !== "undefined") {
    // 1. Browser Meta Pixel
    const fbq = (window as any).fbq;
    if (typeof fbq === "function") {
      if (params) {
        fbq("track", eventName, params);
      } else {
        fbq("track", eventName);
      }
    }

    // 2. Meta Conversions API (CAPI - Server Side)
    fetch(`${API_BASE}/marketing/capi`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventName,
        customData: params || {},
      }),
    }).catch(() => {});

    // 3. Google Analytics 4 (GA4) Standard E-commerce Events
    const gtag = (window as any).gtag;
    if (typeof gtag === "function") {
      if (eventName === "PageView") {
        gtag("event", "page_view");
      } else if (eventName === "ViewContent") {
        gtag("event", "view_item", {
          items: [{ item_id: params?.content_ids?.[0], item_name: params?.content_name, price: params?.value }],
          value: params?.value,
          currency: "BDT"
        });
      } else if (eventName === "AddToCart") {
        gtag("event", "add_to_cart", {
          items: [{ item_id: params?.content_ids?.[0], item_name: params?.content_name, price: params?.value }],
          value: params?.value,
          currency: "BDT"
        });
      } else if (eventName === "InitiateCheckout") {
        gtag("event", "begin_checkout", {
          value: params?.value,
          currency: "BDT",
          items: (params?.content_ids || []).map((id: string) => ({ item_id: id }))
        });
      } else if (eventName === "Purchase") {
        gtag("event", "purchase", {
          transaction_id: params?.order_id,
          value: params?.value,
          currency: "BDT"
        });
      } else if (eventName === "Search") {
        gtag("event", "search", {
          search_term: params?.search_string
        });
      }
    }
  }
};

export const trackPageView = () => {
  trackPixelEvent("PageView");
};

export const trackViewContent = (product: { id?: string; name: string; price?: number; category?: string }) => {
  trackPixelEvent("ViewContent", {
    content_name: product.name,
    content_ids: product.id ? [product.id] : [],
    content_type: "product",
    content_category: product.category || "Beauty & Cosmetics",
    value: product.price || 0,
    currency: "BDT",
  });
};

export const trackAddToCart = (item: { id: string; name: string; price: number }, quantity = 1) => {
  trackPixelEvent("AddToCart", {
    content_name: item.name,
    content_ids: [item.id],
    content_type: "product",
    value: (item.price || 0) * quantity,
    currency: "BDT",
  });
};

export const trackInitiateCheckout = (cartItems: any[], totalValue: number) => {
  trackPixelEvent("InitiateCheckout", {
    content_type: "product",
    num_items: cartItems.length,
    content_ids: cartItems.map(i => i.id || i.productId),
    value: totalValue || 0,
    currency: "BDT",
  });
};

export const trackPurchase = (orderNumber: string, totalValue: number) => {
  trackPixelEvent("Purchase", {
    content_type: "product",
    value: totalValue || 0,
    currency: "BDT",
    order_id: orderNumber,
  });
};

export const trackSearch = (searchQuery: string) => {
  if (searchQuery && searchQuery.trim().length > 1) {
    trackPixelEvent("Search", {
      search_string: searchQuery.trim(),
    });
  }
};
