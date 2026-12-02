import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json(
      { success: false, error: "Authentication required to purge LiteSpeed & application caches." },
      { status: 401 }
    );
  }

  let body: any = { scope: "all" };
  try {
    body = await req.json();
  } catch {
    // optional JSON body
  }

  const rawBackendUrl = (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    (process.env.NODE_ENV === "production" ? "https://api.glowgoodly.com" : "http://127.0.0.1:5000")
  )
    .trim()
    .replace(/\/+$/, "");
  const backendApi = rawBackendUrl.endsWith("/api") ? rawBackendUrl : `${rawBackendUrl}/api`;

  try {
    const upstreamRes = await fetch(`${backendApi}/admin/litespeed-purge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    const data = await upstreamRes.json().catch(() => ({}));
    if (!upstreamRes.ok) {
      return NextResponse.json(
        {
          success: false,
          error: data.error || data.message || `Backend cache purge returned HTTP ${upstreamRes.status}`,
          httpStatus: upstreamRes.status,
        },
        { status: upstreamRes.status }
      );
    }

    // Also revalidate Next.js App Router rendered cache paths when authorized upstream succeeds
    try {
      revalidatePath("/", "layout");
      revalidatePath("/");
      revalidatePath("/shop");
      revalidatePath("/product/[id]", "page");
    } catch {
      // non-fatal during static mode
    }

    const res = NextResponse.json({
      ...data,
      success: Boolean(data.success),
      nextRevalidated: true,
    });
    res.headers.set("X-LiteSpeed-Purge", "*");
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    return res;
  } catch (err: any) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return NextResponse.json(
      {
        success: false,
        error: isTimeout
          ? "Backend cache purge request timed out after 8 seconds."
          : `Failed to reach backend API (${backendApi}): ${err?.message || "Network error"}`,
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}
