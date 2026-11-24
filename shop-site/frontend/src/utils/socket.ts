"use client";

import { io, Socket } from "socket.io-client";
import { API_ROOT } from "./api";

let sharedSocket: Socket | null = null;
let isConnected = false;

export function getSharedSocket(): Socket {
  if (typeof window === "undefined") {
    // Return a dummy object during SSR to avoid crashing
    return {
      on: () => {},
      off: () => {},
      emit: () => {},
      connected: false
    } as any;
  }

  if (!sharedSocket) {
    const serverUrl = API_ROOT || (process.env.NEXT_PUBLIC_API_URL ? process.env.NEXT_PUBLIC_API_URL.replace(/\/api\/?$/, "") : "http://localhost:5000");

    sharedSocket = io(serverUrl, {
      transports: ["polling", "websocket"],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 3000,
      reconnectionDelayMax: 10000,
      timeout: 10000,
    });

    sharedSocket.on("connect", () => {
      isConnected = true;
      if (process.env.NODE_ENV === "development") {
        console.log(`⚡ Connected to GlowGoodly Socket.io Promo Server (id: ${sharedSocket?.id})`);
      }
    });

    sharedSocket.on("connect_error", (err) => {
      isConnected = false;
      if (process.env.NODE_ENV === "development") {
        console.warn("⚠️ Socket.IO connect_error (will retry with transport fallback):", err?.message || err);
      }
    });

    sharedSocket.on("disconnect", (reason) => {
      isConnected = false;
      if (process.env.NODE_ENV === "development") {
        console.log("🔌 Socket.IO disconnected:", reason);
      }
    });
  }

  return sharedSocket;
}
