"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

function persistOciJwtSession(payload: any) {
  if (typeof window === "undefined" || !payload) return;
  const token = payload.token || payload.session?.access_token;
  if (token) {
    try {
      localStorage.setItem("sb-access-token", token);
      if (payload.session?.refresh_token) {
        localStorage.setItem("sb-refresh-token", payload.session.refresh_token);
      }
      document.cookie = `sb-access-token=${token}; path=/; max-age=${30 * 86400}; SameSite=Lax`;
    } catch (_) {}
  }
  const phone = payload.user?.phone || payload.profile?.phone || "";
  if (phone) {
    try {
      localStorage.setItem("user-phone", phone);
    } catch (_) {}
  }
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function syncPushIfAlreadyGranted(phone: string) {
  try {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }
    const statusRes = await fetch(`/api/auth/push/status?phone=${encodeURIComponent(phone || "")}`);
    if (!statusRes.ok) return;
    const statusJson = await statusRes.json();
    if (!statusJson?.enabled || !statusJson?.vapid_public_key) return;

    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(statusJson.vapid_public_key),
      });
    }
    if (sub) {
      await fetch("/api/auth/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, subscription: sub.toJSON() }),
      });
    }
  } catch (_) {}
}

/**
 * AutoSessionSync Component
 * 1. Registers PWA Service Worker (/sw.js)
 * 2. Authenticates 1-Tap WhatsApp Magic Links (?token=supro_magic_...)
 * 3. Authenticates Telegram Mini App users (?tg_mini=1 / Telegram.WebApp.initData)
 * 4. Captures mobile WebView access_token / refresh_token
 */
export function AutoSessionSync() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const urlParams = new URLSearchParams(window.location.search);
    const magicToken = urlParams.get("token");
    const isTgMini =
      urlParams.get("tg_mini") === "1" ||
      window.location.hash.includes("tgWebAppData") ||
      window.location.hash.includes("tgWebAppPlatform") ||
      Boolean((window as any).Telegram?.WebApp?.initData);

    // 1. 1-Tap WhatsApp Magic Login (?token=supro_magic_...)
    if (magicToken && magicToken.startsWith("supro_magic_")) {
      fetch(`/api/auth/magic?token=${encodeURIComponent(magicToken)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (payload?.authenticated && payload?.token) {
            persistOciJwtSession(payload);
            const target =
              window.location.pathname === "/" || window.location.pathname === "/login"
                ? payload.default_module || "/dashboard"
                : window.location.pathname;
            window.location.replace(target);
          }
        })
        .catch(() => {});
      return;
    }

    // 2. Telegram Mini App Zero-Friction Auto-Login & Fullscreen (Desktop + Mobile)
    if (isTgMini) {
      document.documentElement.classList.add("is-tg-mini");
      const authenticateTelegramWebApp = () => {
        const tg = (window as any).Telegram?.WebApp;
        if (!tg) return;
        try {
          tg.ready();
          tg.expand();
          if (typeof tg.requestFullscreen === "function" && !tg.isFullscreen) {
            tg.requestFullscreen();
          }
          tg.disableVerticalSwipes?.();
          tg.setHeaderColor?.("#060A14");
          tg.setBackgroundColor?.("#060A14");
        } catch (_) {}
        const initData = tg.initData || "";
        if (!initData) return;
        if (localStorage.getItem("sb-access-token")) return;

        fetch("/api/auth/telegram/miniapp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((payload) => {
            if (payload?.authenticated && payload?.token) {
              persistOciJwtSession(payload);
              const nextPath =
                window.location.pathname === "/" || window.location.pathname === "/login"
                  ? "/dashboard"
                  : window.location.pathname;
              window.location.replace(nextPath);
            }
          })
          .catch(() => {});
      };

      if ((window as any).Telegram?.WebApp) {
        authenticateTelegramWebApp();
      } else {
        const script = document.createElement("script");
        script.src = "https://telegram.org/js/telegram-web-app.js";
        script.async = true;
        script.onload = authenticateTelegramWebApp;
        document.head.appendChild(script);
      }
    }

    // Sync Web Push silently if browser permission was already granted earlier
    const savedPhone = localStorage.getItem("user-phone") || "";
    if (savedPhone) {
      syncPushIfAlreadyGranted(savedPhone);
    }

    // 3. Mobile WebView token handoff (access_token + refresh_token)
    const accessToken = urlParams.get("access_token");
    const refreshToken = urlParams.get("refresh_token");

    if (accessToken && refreshToken) {
      const supabase = createClient();

      const cleanUrl = () => {
        urlParams.delete("access_token");
        urlParams.delete("refresh_token");
        const newSearch = urlParams.toString();
        const newUrl =
          window.location.pathname +
          (newSearch ? `?${newSearch}` : "") +
          window.location.hash;
        window.history.replaceState(null, "", newUrl);
      };

      supabase.auth.getUser().then(({ data }) => {
        if (data.user) {
          cleanUrl();
        } else {
          supabase.auth
            .setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            })
            .then(({ error }) => {
              if (!error) {
                cleanUrl();
              } else {
                console.error("AutoSessionSync setSession error:", error);
              }
            });
        }
      });
    }
  }, []);

  return null;
}
