// Service Worker v45.7 - Push Notifications, Theme UI Image Cache & Version-Safe Hot Update Cache
const CACHE_NAME = "ephone-tuk-cache-v45.7";
const CURRENT_SW_VERSION = 45.7;
const HOT_UPDATE_CACHE = "ephone-hot-update-bundle-v1";
const THEME_IMG_CACHE = "ephone-theme-img-cache-v1";
let verifiedHotCacheState = 0; // 0 = unknown, 1 = valid, -1 = invalidated
const cachedThemeImageUrls = new Set();
let themeImgHydrated = false;
let themeImgCachePromise = null;
let themeImgHydratePromise = null;

function getThemeImgCache() {
  if (!themeImgCachePromise) {
    themeImgCachePromise = caches.open(THEME_IMG_CACHE).catch(err => {
      themeImgCachePromise = null;
      throw err;
    });
  }
  return themeImgCachePromise;
}

function hydrateThemeImgUrlSetFromCache() {
  if (typeof caches === "undefined") {
    themeImgHydrated = true;
    return Promise.resolve();
  }
  if (themeImgHydratePromise) return themeImgHydratePromise;
  themeImgHydratePromise = getThemeImgCache().then(cache => cache.keys()).then(reqs => {
    for (let i = 0; i < reqs.length; i++) {
      if (reqs[i] && reqs[i].url) cachedThemeImageUrls.add(reqs[i].url);
    }
    themeImgHydrated = true;
  }).catch(() => {
    themeImgHydrated = true;
  });
  return themeImgHydratePromise;
}

function extractHtmlVersion(htmlText) {
  if (!htmlText || typeof htmlText !== "string") return 0;
  const m = /id=["']api-settings-version-tag["'][^>]*>\s*v?([0-9]+(?:\.[0-9]+)?)\s*</i.exec(htmlText);
  return m && m[1] ? parseFloat(m[1]) || 0 : 0;
}

if (typeof window === "undefined" && typeof self !== "undefined" && typeof self.skipWaiting === "function") {
  hydrateThemeImgUrlSetFromCache();

  self.addEventListener("install", event => {
    self.skipWaiting();
  });

  self.addEventListener("activate", event => {
    event.waitUntil(
      caches.keys().then(async cacheNames => {
        await Promise.all(
          cacheNames.map(async cache => {
            if (cache === THEME_IMG_CACHE) {
              return Promise.resolve();
            }
            if (cache === HOT_UPDATE_CACHE) {
              try {
                const hotCache = await caches.open(HOT_UPDATE_CACHE);
                const cachedIdx = await hotCache.match("/index.html", { ignoreSearch: true });
                if (!cachedIdx) {
                  verifiedHotCacheState = -1;
                  return caches.delete(HOT_UPDATE_CACHE);
                }
                const cachedHtml = await cachedIdx.clone().text();
                const cachedVer = extractHtmlVersion(cachedHtml);
                if (!cachedVer || CURRENT_SW_VERSION >= cachedVer) {
                  verifiedHotCacheState = -1;
                  return caches.delete(HOT_UPDATE_CACHE);
                }
              } catch (_) {
                verifiedHotCacheState = -1;
                return caches.delete(HOT_UPDATE_CACHE);
              }
              return Promise.resolve();
            }
            return caches.delete(cache);
          })
        );
      }).then(() => hydrateThemeImgUrlSetFromCache()).then(() => self.clients.claim())
    );
  });

  self.addEventListener("fetch", event => {
    const req = event.request;
    if (!req || req.method !== "GET") return;
    let urlObj = null;
    try {
      urlObj = new URL(req.url);
    } catch (_) {
      return;
    }
    if (urlObj.origin !== self.location.origin) {
      const inThemeSet = cachedThemeImageUrls.has(req.url);
      if (inThemeSet) {
        event.respondWith(
          getThemeImgCache().then(async cache => {
            const hit = await cache.match(req.url);
            if (hit) return hit;
            const netRes = await fetch(req);
            if (netRes && (netRes.ok || netRes.type === "opaque")) {
              try { cache.put(req.url, netRes.clone()); } catch (_) {}
            }
            return netRes;
          }).catch(() => fetch(req))
        );
        return;
      }
      if (!themeImgHydrated) {
        const isLikelyImageReq =
          req.destination === "image" ||
          /\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#]|$)/i.test(urlObj.pathname);
        if (isLikelyImageReq) {
          event.respondWith(
            hydrateThemeImgUrlSetFromCache().then(async () => {
              if (!cachedThemeImageUrls.has(req.url)) {
                return fetch(req);
              }
              const cache = await getThemeImgCache();
              const hit = await cache.match(req.url);
              if (hit) return hit;
              return fetch(req);
            }).catch(() => fetch(req))
          );
        }
      }
      return;
    }
    if (urlObj.pathname.startsWith("/api/")) return;
    const normPath = (urlObj.pathname === "/" || urlObj.pathname === "") ? "/index.html" : urlObj.pathname;
    const reqVersionParam = parseFloat(urlObj.searchParams.get("v") || "0") || 0;
    event.respondWith(
      caches.open(HOT_UPDATE_CACHE).then(async cache => {
        if (verifiedHotCacheState === -1) {
          return fetch(req);
        }
        const cachedRes = await cache.match(normPath, { ignoreSearch: true });
        if (!cachedRes) {
          return fetch(req);
        }
        if (normPath === "/index.html" || verifiedHotCacheState === 0 || reqVersionParam > 0) {
          try {
            const cachedIdx = normPath === "/index.html" ? cachedRes : await cache.match("/index.html", { ignoreSearch: true });
            const cachedHtml = cachedIdx ? await cachedIdx.clone().text() : "";
            const cachedVer = extractHtmlVersion(cachedHtml);
            if (!cachedVer || CURRENT_SW_VERSION >= cachedVer || (reqVersionParam > 0 && reqVersionParam > cachedVer)) {
              verifiedHotCacheState = -1;
              await caches.delete(HOT_UPDATE_CACHE);
              return fetch(req, { cache: "no-store" });
            }
            const freshIdxRes = await fetch("/index.html", { cache: "no-store" });
            if (freshIdxRes && freshIdxRes.ok) {
              const freshHtml = await freshIdxRes.clone().text();
              const freshVer = extractHtmlVersion(freshHtml);
              if (freshVer > 0 && freshVer >= cachedVer) {
                verifiedHotCacheState = -1;
                await caches.delete(HOT_UPDATE_CACHE);
                return normPath === "/index.html" ? freshIdxRes : fetch(req, { cache: "no-store" });
              } else if (cachedVer > freshVer) {
                verifiedHotCacheState = 1;
              }
            }
          } catch (_) {}
        }
        return cachedRes;
      }).catch(() => fetch(req))
    );
  });

  self.addEventListener("notificationclick", event => {
    const notifData = (event.notification && event.notification.data) || {};
    event.notification.close();

    event.waitUntil(
      self.clients
        .matchAll({
          type: "window",
          includeUncontrolled: true
        })
        .then(clientList => {
          for (let i = 0; i < clientList.length; i++) {
            const client = clientList[i];
            if (client && typeof client.postMessage === "function") {
              client.postMessage({
                type: "PEER_NOTIFICATION_CLICK",
                chatId: notifData.chatId || "",
                openRequests: !!notifData.openRequests
              });
            }
            if ("focus" in client) {
              return client.focus();
            }
          }

          if (self.clients.openWindow) {
            return self.clients.openWindow("/");
          }
        })
    );
  });

  self.addEventListener("message", event => {
    const data = event.data;
    if (!data) return;
    if (data.type === "CACHE_THEME_IMAGE_URLS" && Array.isArray(data.urls)) {
      const urls = data.urls
        .filter(u => typeof u === "string" && /^https?:\/\//i.test(u.trim()))
        .map(u => u.trim())
        .slice(0, 40);
      if (urls.length === 0) return;
      event.waitUntil(
        caches.open(THEME_IMG_CACHE).then(async cache => {
          for (let i = 0; i < urls.length; i++) {
            const u = urls[i];
            cachedThemeImageUrls.add(u);
            try {
              const existing = await cache.match(u);
              if (existing) continue;
              const resp = await fetch(new Request(u, { mode: "no-cors", cache: "force-cache" }));
              if (resp && (resp.ok || resp.type === "opaque")) {
                await cache.put(u, resp);
              }
            } catch (_) {}
          }
        }).catch(() => {})
      );
      return;
    }
    if (data.type !== "SHOW_PEER_NOTIFICATION" && data.type !== "SHOW_AI_NOTIFICATION") return;
    const title = data.title || "新消息";
    const tag = data.tag || ("peer_notif_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6));
    const notifData = {
      chatId: data.chatId || "",
      openRequests: !!data.openRequests
    };
    const options = {
      body: data.body || "",
      icon: data.icon || "./icon-192.png",
      badge: "./icon-192.png",
      tag: tag,
      renotify: true,
      silent: false,
      vibrate: [200, 100, 200],
      data: notifData
    };
    event.waitUntil(
      self.registration.showNotification(title, options).catch(() => {
        return self.registration.showNotification(title, {
          body: data.body || "",
          icon: data.icon || "./icon-192.png",
          tag: tag,
          data: notifData
        }).catch(() => {});
      })
    );
  });

  self.addEventListener("push", event => {
    if (!event.data) return;

    let data = {};
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: "新消息", body: event.data.text() };
    }

    const title = data.title || "四半世紀";
    const options = {
      body: data.body,
      icon: "icon.png",
      badge: "icon.png",
      renotify: true,
      silent: false,
      vibrate: [200, 100, 200],
      data: data.data || {}
    };

    event.waitUntil(self.registration.showNotification(title, options));
  });
}
