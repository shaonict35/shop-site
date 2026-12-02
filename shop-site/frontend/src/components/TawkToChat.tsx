"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

interface TawkCustomStyle {
  visibility?: {
    desktop?: { position: string; xOffset: number; yOffset: number };
    mobile?: { position: string; xOffset: number; yOffset: number };
  };
}

type TawkOnLoadFn = ((this: unknown, ...args: unknown[]) => void) & {
  __ggWrapped?: boolean;
  __ggGeneration?: number;
};
type ConsoleErrorFn = ((...args: unknown[]) => void) & { __ggTawkFiltered?: boolean };

interface TawkApi {
  onLoad?: TawkOnLoadFn;
  hideWidget?: () => void;
  showWidget?: () => void;
  customStyle?: TawkCustomStyle;
  [key: string]: unknown;
}

declare global {
  interface Window {
    Tawk_API?: TawkApi;
    Tawk_LoadStart?: Date;
  }
}

interface TawkRuntimeState {
  scriptLoaded: boolean;
  widgetLoaded: boolean;
  errored: boolean;
  shouldHide: boolean;
  visible: boolean;
  handlersAttached: boolean;
  retryCount: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  isInjecting: boolean;
  onlineRecoveryUsed: boolean;
  loadGeneration: number;
  activeScriptGeneration: number;
  lastOnLoadGeneration: number;
  originalOnLoad: ((this: unknown, ...args: unknown[]) => void) | undefined;
  activeOwners: Set<symbol>;
  onlineListener: (() => void) | null;
  consoleOwners: Set<symbol>;
  origConsoleError: ConsoleErrorFn | null;
  filteredConsoleError: ConsoleErrorFn | null;
}

const TAWK_RUNTIME_KEY = Symbol.for("glowgoodly.tawkRuntime");
const TAWK_SCRIPT_ID = "tawk-to-script";
const TAWK_SCRIPT_SRC = "https://embed.tawk.to/6b069014398c563cb23977c4/1k88q5k7e";
const MAX_RETRIES = 2;
const RETRY_BACKOFF_MS = [3000, 8000] as const;

function getTawkRuntime(): TawkRuntimeState {
  const win = window as unknown as Record<symbol, TawkRuntimeState | undefined>;
  const existing = win[TAWK_RUNTIME_KEY];
  if (!existing) {
    win[TAWK_RUNTIME_KEY] = {
      scriptLoaded: false,
      widgetLoaded: false,
      errored: false,
      shouldHide: false,
      visible: true,
      handlersAttached: false,
      retryCount: 0,
      retryTimer: null,
      isInjecting: false,
      onlineRecoveryUsed: false,
      loadGeneration: 0,
      activeScriptGeneration: -1,
      lastOnLoadGeneration: -1,
      originalOnLoad: undefined,
      activeOwners: new Set<symbol>(),
      onlineListener: null,
      consoleOwners: new Set<symbol>(),
      origConsoleError: null,
      filteredConsoleError: null,
    };
  } else {
    if (!existing.activeOwners) existing.activeOwners = new Set<symbol>();
    if (!existing.consoleOwners) existing.consoleOwners = new Set<symbol>();
    if (typeof existing.loadGeneration !== "number") existing.loadGeneration = 0;
    if (typeof existing.activeScriptGeneration !== "number") existing.activeScriptGeneration = -1;
    if (typeof existing.lastOnLoadGeneration !== "number") existing.lastOnLoadGeneration = -1;
  }
  return win[TAWK_RUNTIME_KEY]!;
}

function clearRetryTimer(runtime: TawkRuntimeState): void {
  if (runtime.retryTimer !== null) {
    clearTimeout(runtime.retryTimer);
    runtime.retryTimer = null;
  }
}

function applyTawkVisibility(runtime: TawkRuntimeState, isInitialLoad = false): void {
  const api = window.Tawk_API;
  if (!api || !runtime.widgetLoaded) return;
  try {
    if (runtime.shouldHide) {
      if (runtime.visible && typeof api.hideWidget === "function") {
        api.hideWidget();
      }
      runtime.visible = false;
    } else {
      if (!isInitialLoad && !runtime.visible && typeof api.showWidget === "function") {
        api.showWidget();
      }
      runtime.visible = true;
    }
  } catch (_) { }
}

function attachOnLoadWrapper(expectedGeneration: number): void {
  window.Tawk_API = window.Tawk_API || {};
  const runtime = getTawkRuntime();
  const currentOnLoad = window.Tawk_API.onLoad;

  // Capture a non-wrapper original callback once without wrapping previous wrappers
  if (typeof currentOnLoad === "function" && !currentOnLoad.__ggWrapped) {
    runtime.originalOnLoad = currentOnLoad;
  }

  // Already bound to this exact script generation
  if (currentOnLoad?.__ggWrapped && currentOnLoad.__ggGeneration === expectedGeneration) {
    runtime.handlersAttached = true;
    return;
  }

  runtime.handlersAttached = true;
  const wrappedOnLoad: TawkOnLoadFn = function (this: unknown, ...args: unknown[]) {
    const currentRuntime = getTawkRuntime();
    if (
      currentRuntime.loadGeneration !== expectedGeneration ||
      currentRuntime.activeScriptGeneration !== expectedGeneration
    ) {
      return;
    }

    clearRetryTimer(currentRuntime);
    currentRuntime.widgetLoaded = true;
    currentRuntime.errored = false;
    currentRuntime.isInjecting = false;
    currentRuntime.retryCount = 0;
    currentRuntime.onlineRecoveryUsed = false;

    const origCallback = currentRuntime.originalOnLoad;
    if (origCallback && currentRuntime.lastOnLoadGeneration !== expectedGeneration) {
      currentRuntime.lastOnLoadGeneration = expectedGeneration;
      try {
        origCallback.apply(this, args);
      } catch (_) { }
    }
    applyTawkVisibility(currentRuntime, true);
  };
  wrappedOnLoad.__ggWrapped = true;
  wrappedOnLoad.__ggGeneration = expectedGeneration;
  window.Tawk_API.onLoad = wrappedOnLoad;
}

function scheduleRetry(runtime: TawkRuntimeState): void {
  if (
    runtime.widgetLoaded ||
    runtime.shouldHide ||
    runtime.isInjecting ||
    runtime.retryTimer !== null ||
    runtime.retryCount >= MAX_RETRIES
  ) {
    return;
  }

  const delayMs = RETRY_BACKOFF_MS[runtime.retryCount] ?? RETRY_BACKOFF_MS[RETRY_BACKOFF_MS.length - 1];
  runtime.retryTimer = setTimeout(() => {
    const currentRuntime = getTawkRuntime();
    currentRuntime.retryTimer = null;
    if (
      currentRuntime.widgetLoaded ||
      currentRuntime.shouldHide ||
      currentRuntime.isInjecting ||
      currentRuntime.retryCount >= MAX_RETRIES ||
      document.getElementById(TAWK_SCRIPT_ID)
    ) {
      return;
    }
    currentRuntime.retryCount += 1;
    attemptTawkLoad();
  }, delayMs);
}

function attemptTawkLoad(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const runtime = getTawkRuntime();

  if (runtime.widgetLoaded || runtime.shouldHide || runtime.isInjecting) {
    return;
  }

  // Detect any existing script tag before attaching a wrapper or inserting another tag
  if (document.getElementById(TAWK_SCRIPT_ID)) {
    return;
  }

  const scriptGeneration = runtime.loadGeneration + 1;
  runtime.loadGeneration = scriptGeneration;
  runtime.activeScriptGeneration = scriptGeneration;
  runtime.scriptLoaded = false;
  runtime.isInjecting = true;
  runtime.errored = false;

  attachOnLoadWrapper(scriptGeneration);

  window.Tawk_API = window.Tawk_API || {};
  window.Tawk_LoadStart = window.Tawk_LoadStart || new Date();
  if (!window.Tawk_API.customStyle) {
    try {
      window.Tawk_API.customStyle = {
        visibility: {
          desktop: {
            position: "br",
            xOffset: 20,
            yOffset: 20,
          },
          mobile: {
            position: "br",
            xOffset: 14,
            yOffset: 72,
          },
        },
      };
    } catch (_) { }
  }

  const s1 = document.createElement("script");
  s1.id = TAWK_SCRIPT_ID;
  s1.dataset.ggTawkGeneration = String(scriptGeneration);
  s1.async = true;
  s1.src = TAWK_SCRIPT_SRC;
  s1.charset = "UTF-8";
  s1.setAttribute("crossorigin", "*");

  s1.onload = () => {
    const currentRuntime = getTawkRuntime();
    if (
      currentRuntime.loadGeneration !== scriptGeneration ||
      currentRuntime.activeScriptGeneration !== scriptGeneration ||
      s1.dataset.ggTawkGeneration !== String(scriptGeneration)
    ) {
      return;
    }
    currentRuntime.scriptLoaded = true;
    currentRuntime.isInjecting = false;
  };

  s1.onerror = () => {
    const currentRuntime = getTawkRuntime();
    if (
      currentRuntime.loadGeneration !== scriptGeneration ||
      currentRuntime.activeScriptGeneration !== scriptGeneration ||
      s1.dataset.ggTawkGeneration !== String(scriptGeneration)
    ) {
      return;
    }
    currentRuntime.scriptLoaded = false;
    currentRuntime.widgetLoaded = false;
    currentRuntime.errored = true;
    currentRuntime.isInjecting = false;
    currentRuntime.activeScriptGeneration = -1;
    if (s1.parentNode) {
      s1.parentNode.removeChild(s1);
    }
    scheduleRetry(currentRuntime);
  };

  const firstScript = document.getElementsByTagName("script")[0];
  if (firstScript && firstScript.parentNode) {
    firstScript.parentNode.insertBefore(s1, firstScript);
  } else {
    document.head.appendChild(s1);
  }
}

/**
 * TawkToChat — 100% Official Free Plan Tawk.to Live Chat Integration for GlowGoodly
 * Property ID: 6b069014398c563cb23977c4
 * Widget ID: 1k88q5k7e
 * 
 * Features:
 * - Free plan branding preserved
 * - No paid add-ons or subscriptions
 * - Asynchronous Next.js App Router client-side injection
 * - Zero hydration mismatch
 * - Duplicate script tag prevention across page transitions & HMR
 * - Bounded retry and single network-online recovery on script load failure
 * - Automatically hidden on Admin and Valobasa dashboard routes
 */
export default function TawkToChat() {
  const pathname = usePathname();
  const isAdminRoute = Boolean(
    pathname?.startsWith("/valobasa") ||
    pathname?.startsWith("/admin")
  );

  // In Next.js dev mode, route Tawk's third-party telemetry noise ([Tawk/Logger]: ...)
  // to console.warn so it doesn't trigger a blocking Next.js Dev Console Error overlay.
  // Ownership tracking ensures overlapping instances never strip the filter early.
  useEffect(() => {
    if (typeof window === "undefined" || process.env.NODE_ENV !== "development") return;
    const runtime = getTawkRuntime();
    const filterOwner = Symbol("gg-tawk-console-owner");
    runtime.consoleOwners.add(filterOwner);

    const currentError = console.error as ConsoleErrorFn;
    if (!currentError.__ggTawkFiltered) {
      const origError = currentError;
      const filteredError: ConsoleErrorFn = (...args: unknown[]) => {
        if (typeof args[0] === "string" && args[0].includes("[Tawk/Logger]:")) {
          console.warn(...args);
          return;
        }
        origError.apply(console, args);
      };
      filteredError.__ggTawkFiltered = true;
      runtime.origConsoleError = origError;
      runtime.filteredConsoleError = filteredError;
      console.error = filteredError;
    }

    return () => {
      const currentRuntime = getTawkRuntime();
      currentRuntime.consoleOwners.delete(filterOwner);
      if (currentRuntime.consoleOwners.size === 0) {
        if (
          currentRuntime.origConsoleError &&
          currentRuntime.filteredConsoleError &&
          console.error === currentRuntime.filteredConsoleError
        ) {
          console.error = currentRuntime.origConsoleError;
        }
        currentRuntime.origConsoleError = null;
        currentRuntime.filteredConsoleError = null;
      }
    };
  }, []);

  // Shared ownership-tracked network recovery listener and timer cleanup
  useEffect(() => {
    if (typeof window === "undefined") return;
    const runtime = getTawkRuntime();
    const runtimeOwner = Symbol("gg-tawk-runtime-owner");
    runtime.activeOwners.add(runtimeOwner);

    if (!runtime.onlineListener) {
      const handleOnline = () => {
        const currentRuntime = getTawkRuntime();
        if (
          !currentRuntime.errored ||
          currentRuntime.widgetLoaded ||
          currentRuntime.shouldHide ||
          currentRuntime.isInjecting ||
          currentRuntime.onlineRecoveryUsed ||
          document.getElementById(TAWK_SCRIPT_ID)
        ) {
          return;
        }
        clearRetryTimer(currentRuntime);
        currentRuntime.onlineRecoveryUsed = true;
        if (currentRuntime.retryCount < MAX_RETRIES) {
          currentRuntime.retryCount += 1;
        }
        attemptTawkLoad();
      };
      runtime.onlineListener = handleOnline;
      window.addEventListener("online", handleOnline);
    }

    return () => {
      const currentRuntime = getTawkRuntime();
      currentRuntime.activeOwners.delete(runtimeOwner);
      if (currentRuntime.activeOwners.size === 0) {
        if (currentRuntime.onlineListener) {
          window.removeEventListener("online", currentRuntime.onlineListener);
          currentRuntime.onlineListener = null;
        }
        clearRetryTimer(currentRuntime);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let chatMode: string | null = null;
    try {
      chatMode = localStorage.getItem("gg_chat_mode");
    } catch (_) { }

    const shouldHide = isAdminRoute || chatMode === "native_only";
    const runtime = getTawkRuntime();
    runtime.shouldHide = shouldHide;

    // 1. If widget already initialized, sync visibility without touching script/handlers
    if (runtime.widgetLoaded) {
      applyTawkVisibility(runtime, false);
      return;
    }

    // 2. On admin/disabled routes before load, cancel pending retries and do not inject
    if (shouldHide) {
      clearRetryTimer(runtime);
      return;
    }

    // 3. Detect an existing script tag or ongoing injection before attaching wrappers
    if (document.getElementById(TAWK_SCRIPT_ID) || runtime.isInjecting) {
      return;
    }

    // 4. If a prior load failed before HMR/route change, resume bounded retry safely
    if (runtime.errored) {
      scheduleRetry(runtime);
      return;
    }

    // 5. Initial load attempt
    attemptTawkLoad();
  }, [pathname, isAdminRoute]);

  return null;
}
