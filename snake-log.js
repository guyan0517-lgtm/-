(function () {
  "use strict";

  const DB_NAME = "EPhoneSnakeJournalDB_v1";
  const DB_VERSION = 1;
  const STORE_NAME = "kv";
  const PAGE_SIZE = 8;

  const THEME_STORAGE_KEY = "sl_theme_pref_v1";
  const THEME_CONFIG = {
    crimson: {
      className: "sl-theme-crimson",
      kicker: "CRIMSON MIRROR",
      epigraph: "[ 鳞光初拭拂尘埃，静候归来。]",
      cover: "assets/serpent/crimson/hero_collage.jpg?v=460",
      emptyPlate: "assets/serpent/crimson/empty_art.jpg?v=460",
    },
    apple: {
      className: "sl-theme-apple",
      kicker: "RING · GREEN APPLE",
      epigraph: "Ring · 青苹果与你正在投递",
      cover: "assets/serpent/apple/hero_collage.jpg?v=460",
      emptyPlate: "assets/serpent/apple/empty_art.jpg?v=460",
    },
  };

  const DEFAULT_AVATARS = [
    "assets/serpent/avatar_01.jpg?v=459",
    "assets/serpent/avatar_02.jpg?v=459",
  ];
  const MONTH_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

  const PREY_OPTIONS = ["日龄乳鼠", "毛鼠", "跳鼠", "亚成鼠", "成体鼠", "大白鼠", "鹌鹑", "其他"];
  const FEED_RESULT_OPTIONS = ["正常进食", "拒食", "少量进食", "吐食"];
  const SHED_STATE_OPTIONS = ["开始起雾", "完整蜕皮", "残皮已清"];

  const SVG_ICONS = {
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
    edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>',
    play: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>',
    next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>',
    feed: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21c4.5 0 8-3.2 8-7.5S16.5 6 12 6 4 9.2 4 13.5 7.5 21 12 21z"></path><path d="M12 6V3"></path></svg>',
    shed: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C7 7 5 11 5 15a7 7 0 0 0 14 0c0-4-2-8-7-13z"></path></svg>',
    weight: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 17 9 11 13 15 21 7"></polyline></svg>',
    post: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M8 9h8"></path><path d="M8 14h5"></path></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
  };

  let dbInstance = null;
  let initializedEvents = false;
  let isScreenOpen = false;
  let activeTab = "space";
  let selectedSnakeId = "all";
  let feedSubMode = "feed";
  let weightChartSnakeId = "";
  let calendarYear = new Date().getFullYear();
  let calendarMonth = new Date().getMonth();
  let calendarSelectedDate = formatDateKey(new Date());
  let spaceLoadedCount = PAGE_SIZE;

  let state = {
    meta: {
      title: "绯笺手账",
      theme: "crimson",
      coverRef: "",
      snakes: [],
    },
    posts: [],
    feedings: [],
    sheds: [],
    weights: [],
  };

  let composeDraftMedia = [];
  let editingSnakeId = null;
  let editingSnakeAvatarRef = "";
  let editingSnakePreviewBlob = "";
  let settingsOriginTheme = "crimson";
  let mediaObserver = null;
  let activeVaultRefs = new Set();
  let viewerActiveVaultRef = "";
  let isLoadingMore = false;

  function normalizeThemeId(id) {
    return id === "apple" ? "apple" : "crimson";
  }

  function getActiveThemeConfig(themeOverride) {
    const id = normalizeThemeId(themeOverride || (state.meta && state.meta.theme));
    return THEME_CONFIG[id];
  }

  function applyThemeToDom(themeId) {
    const id = normalizeThemeId(themeId);
    const cfg = THEME_CONFIG[id];
    const targets = [
      document.getElementById("snake-log-screen"),
      document.getElementById("sl-compose-modal"),
      document.getElementById("sl-snake-modal"),
      document.getElementById("sl-settings-modal"),
    ];
    targets.forEach((el) => {
      if (!el) return;
      el.classList.remove("sl-theme-crimson", "sl-theme-apple");
      el.classList.add(cfg.className);
    });
    const kickerEl = document.getElementById("sl-topbar-kicker");
    if (kickerEl) kickerEl.textContent = cfg.kicker;
    const epiEl = document.getElementById("sl-cover-epigraph");
    if (epiEl) epiEl.textContent = cfg.epigraph;
  }

  function uid(prefix) {
    return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatDateKey(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    if (Number.isNaN(d.getTime())) return formatDateKey(new Date());
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function formatDateTimeLocalValue(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    if (Number.isNaN(d.getTime())) return formatDateTimeLocalValue(new Date());
    return (
      d.getFullYear() +
      "-" +
      pad2(d.getMonth() + 1) +
      "-" +
      pad2(d.getDate()) +
      "T" +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes())
    );
  }

  function formatReadableTime(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "";
    return (
      d.getFullYear() +
      "." +
      pad2(d.getMonth() + 1) +
      "." +
      pad2(d.getDate()) +
      " " +
      pad2(d.getHours()) +
      ":" +
      pad2(d.getMinutes())
    );
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return pad2(m) + ":" + pad2(r);
  }

  function daysBetweenDateKey(dateKey) {
    if (!dateKey) return null;
    const parts = String(dateKey).split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    const target = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((today.getTime() - target.getTime()) / 86400000);
  }

  async function notifyMessage(title, msg) {
    if (typeof window.showCustomAlert === "function") {
      await window.showCustomAlert(title, msg);
    } else if (typeof window.showToast === "function") {
      window.showToast(msg);
    } else {
      console.warn(title, msg);
    }
  }

  async function askConfirm(title, msg) {
    if (typeof window.showCustomConfirm === "function") {
      return await window.showCustomConfirm(title, msg);
    }
    return true;
  }

  function openDb() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        dbInstance = req.result;
        resolve(dbInstance);
      };
      req.onerror = () => reject(req.error || new Error("打开记录数据库失败"));
    });
  }

  async function dbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("读取记录失败"));
    });
  }

  async function dbSet(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(val, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error || new Error("保存记录失败"));
    });
  }

  async function loadAllData() {
    const [savedMeta, savedPosts, savedFeedings, savedSheds, savedWeights] = await Promise.all([
      dbGet("meta"),
      dbGet("posts"),
      dbGet("feedings"),
      dbGet("sheds"),
      dbGet("weights"),
    ]);

    if (savedMeta && Array.isArray(savedMeta.snakes) && savedMeta.snakes.length > 0) {
      state.meta = savedMeta;
      if (!state.meta.theme) {
        let pref = "crimson";
        try {
          pref = localStorage.getItem(THEME_STORAGE_KEY) || "crimson";
        } catch (_) {}
        state.meta.theme = normalizeThemeId(pref);
      } else {
        state.meta.theme = normalizeThemeId(state.meta.theme);
      }
    } else {
      const todayStr = formatDateKey(new Date());
      let pref = "crimson";
      try {
        pref = localStorage.getItem(THEME_STORAGE_KEY) || "crimson";
      } catch (_) {}
      state.meta = {
        title: "绯笺手账",
        theme: normalizeThemeId(pref),
        coverRef: "",
        snakes: [
          {
            id: "snake_1",
            name: "小一",
            morph: "待补充品种",
            avatarRef: "",
            defaultAvatar: DEFAULT_AVATARS[0],
            homeDate: todayStr,
            note: "",
          },
          {
            id: "snake_2",
            name: "小二",
            morph: "待补充品种",
            avatarRef: "",
            defaultAvatar: DEFAULT_AVATARS[1],
            homeDate: todayStr,
            note: "",
          },
        ],
      };
      await dbSet("meta", state.meta);
    }

    try {
      localStorage.setItem(THEME_STORAGE_KEY, state.meta.theme);
    } catch (_) {}
    applyThemeToDom(state.meta.theme);

    state.posts = Array.isArray(savedPosts) ? savedPosts : [];
    state.feedings = Array.isArray(savedFeedings) ? savedFeedings : [];
    state.sheds = Array.isArray(savedSheds) ? savedSheds : [];
    state.weights = Array.isArray(savedWeights) ? savedWeights : [];

    if (!weightChartSnakeId || !state.meta.snakes.some((s) => s.id === weightChartSnakeId)) {
      weightChartSnakeId = state.meta.snakes[0] ? state.meta.snakes[0].id : "";
    }
    if (selectedSnakeId !== "all" && !state.meta.snakes.some((s) => s.id === selectedSnakeId)) {
      selectedSnakeId = "all";
    }
  }

  function getSnakeById(id) {
    return state.meta.snakes.find((s) => s.id === id) || null;
  }

  function getSnakeDefaultAvatar(snake, idx) {
    if (snake && snake.defaultAvatar) {
      if (snake.defaultAvatar === "assets/serpent/avatar_01.jpg") return DEFAULT_AVATARS[0];
      if (snake.defaultAvatar === "assets/serpent/avatar_02.jpg") return DEFAULT_AVATARS[1];
      return snake.defaultAvatar;
    }
    return DEFAULT_AVATARS[(idx || 0) % DEFAULT_AVATARS.length];
  }

  async function resolveVaultRefTracked(ref) {
    if (!ref || typeof ref !== "string") return "";
    if (!ref.startsWith("vault://")) return ref;
    if (typeof window.resolveVaultRefToUrl !== "function") {
      throw new Error("本机媒体读取接口不可用");
    }
    const url = await window.resolveVaultRefToUrl(ref);
    if (url && !url.startsWith("vault://")) {
      activeVaultRefs.add(ref);
      return url;
    }
    return "";
  }

  function releaseVaultRefSafe(ref) {
    if (!ref || typeof ref !== "string" || !ref.startsWith("vault://")) return;
    if (typeof window.evictVaultBlobCacheByRef === "function") {
      try {
        window.evictVaultBlobCacheByRef(ref);
      } catch (_) {}
    }
    activeVaultRefs.delete(ref);
  }

  function releaseAllTrackedMedia() {
    if (mediaObserver) {
      try {
        mediaObserver.disconnect();
      } catch (_) {}
      mediaObserver = null;
    }
    closeViewer();
    clearComposeDraftPreviewUrls();
    if (editingSnakePreviewBlob && editingSnakePreviewBlob.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(editingSnakePreviewBlob);
      } catch (_) {}
      editingSnakePreviewBlob = "";
    }
    const viewRoot = document.getElementById("sl-view-root");
    if (viewRoot) viewRoot.innerHTML = "";
    const filterBar = document.getElementById("sl-snake-filter-bar");
    if (filterBar) filterBar.innerHTML = "";
    const coverImg = document.getElementById("sl-cover-img");
    if (coverImg) coverImg.src = getActiveThemeConfig().cover;

    const refs = Array.from(activeVaultRefs);
    for (let i = 0; i < refs.length; i++) {
      releaseVaultRefSafe(refs[i]);
    }
    activeVaultRefs.clear();
  }

  function canvasToBlobAsync(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("图片压缩编码失败"));
        },
        mime,
        quality
      );
    });
  }

  async function renderFileToResizedBlob(file, maxEdge, quality) {
    const tempUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("读取图片文件失败"));
        el.src = tempUrl;
      });
      const origW = img.naturalWidth || img.width || 1;
      const origH = img.naturalHeight || img.height || 1;
      const scale = Math.min(1, maxEdge / Math.max(origW, origH));
      const targetW = Math.max(1, Math.round(origW * scale));
      const targetH = Math.max(1, Math.round(origH * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, origW, origH, 0, 0, targetW, targetH);
      let blob = null;
      try {
        blob = await canvasToBlobAsync(canvas, "image/webp", quality);
        if (!blob || blob.type !== "image/webp") {
          blob = await canvasToBlobAsync(canvas, "image/jpeg", quality);
        }
      } catch (_) {
        blob = await canvasToBlobAsync(canvas, "image/jpeg", quality);
      }
      canvas.width = 0;
      canvas.height = 0;
      return blob;
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  async function saveImageFileWithThumb(file, fullMaxEdge, thumbMaxEdge) {
    if (typeof window.storeLocalMediaBlobInVault !== "function") {
      throw new Error("本机媒体写入接口未就绪");
    }
    const fullBlob = await renderFileToResizedBlob(file, fullMaxEdge || 1440, 0.84);
    const fullRef = await window.storeLocalMediaBlobInVault(fullBlob, "img", file.name || "photo.webp", true);
    if (!thumbMaxEdge) {
      return { ref: fullRef, thumbRef: fullRef };
    }
    const thumbBlob = await renderFileToResizedBlob(file, thumbMaxEdge, 0.76);
    const thumbRef = await window.storeLocalMediaBlobInVault(thumbBlob, "img", "thumb_" + (file.name || "photo.webp"), true);
    return { ref: fullRef, thumbRef: thumbRef };
  }

  async function captureVideoPosterBlob(file) {
    const tempUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("读取视频信息超时")), 12000);
        video.onloadeddata = () => {
          clearTimeout(timer);
          resolve();
        };
        video.onerror = () => {
          clearTimeout(timer);
          reject(new Error("读取视频首帧失败"));
        };
        video.src = tempUrl;
      });
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (duration > 0.25) {
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 1500);
          video.onseeked = () => {
            clearTimeout(t);
            resolve();
          };
          try {
            video.currentTime = Math.min(0.3, duration * 0.1);
          } catch (_) {
            clearTimeout(t);
            resolve();
          }
        });
      }
      const vw = video.videoWidth || 480;
      const vh = video.videoHeight || 480;
      const scale = Math.min(1, 480 / Math.max(vw, vh));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      let posterBlob = null;
      try {
        posterBlob = await canvasToBlobAsync(canvas, "image/webp", 0.78);
      } catch (_) {
        posterBlob = await canvasToBlobAsync(canvas, "image/jpeg", 0.8);
      }
      canvas.width = 0;
      canvas.height = 0;
      return { posterBlob, duration };
    } finally {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(tempUrl);
    }
  }

  async function saveVideoFileWithPoster(file) {
    if (typeof window.storeLocalMediaBlobInVault !== "function") {
      throw new Error("本机视频写入接口未就绪");
    }
    const { posterBlob, duration } = await captureVideoPosterBlob(file);
    const posterRef = await window.storeLocalMediaBlobInVault(posterBlob, "img", "vposter.webp", true);
    const videoRef = await window.storeLocalMediaBlobInVault(file, "vid", file.name || "clip.mp4", true);
    return { ref: videoRef, thumbRef: posterRef, duration: Math.round(duration) };
  }

  function hydrateDirectImg(imgEl, vaultRef, fallbackSrc) {
    if (!imgEl) return;
    if (!vaultRef || !vaultRef.startsWith("vault://")) {
      imgEl.src = vaultRef || fallbackSrc || "";
      imgEl.setAttribute("data-loaded", "1");
      return;
    }
    imgEl.src = fallbackSrc || "";
    resolveVaultRefTracked(vaultRef)
      .then((url) => {
        if (!isScreenOpen) return;
        if (url && document.body.contains(imgEl)) {
          imgEl.src = url;
          imgEl.setAttribute("data-loaded", "1");
        }
      })
      .catch((err) => {
        console.error("加载图片失败:", err);
      });
  }

  function setupMediaObserver() {
    if (mediaObserver) {
      try {
        mediaObserver.disconnect();
      } catch (_) {}
      mediaObserver = null;
    }
    const scrollRoot = document.getElementById("snake-log-scroll");
    if (!scrollRoot || typeof IntersectionObserver !== "function") return;

    mediaObserver = new IntersectionObserver(
      (entries) => {
        if (!isScreenOpen) return;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const img = entry.target;
          const ref = img.getAttribute("data-vault-ref");
          if (!ref) continue;
          if (entry.isIntersecting) {
            if (img.getAttribute("data-loaded") === "1" && img.getAttribute("src")) continue;
            img.setAttribute("data-loading", "1");
            resolveVaultRefTracked(ref)
              .then((url) => {
                if (!isScreenOpen || !document.body.contains(img)) return;
                if (img.getAttribute("data-loading") !== "1") return;
                if (url) {
                  img.src = url;
                  img.setAttribute("data-loaded", "1");
                }
              })
              .catch((err) => {
                console.error("按屏解码图片失败:", err);
              });
          } else {
            img.setAttribute("data-loading", "0");
            if (img.getAttribute("data-loaded") === "1") {
              img.removeAttribute("src");
              img.setAttribute("data-loaded", "0");
              releaseVaultRefSafe(ref);
            }
          }
        }
      },
      {
        root: scrollRoot,
        rootMargin: "420px 0px 420px 0px",
        threshold: 0.01,
      }
    );
  }

  function observeLazyImagesIn(container) {
    if (!container) return;
    const imgs = container.querySelectorAll("img[data-vault-ref]");
    if (!imgs.length) return;
    if (!mediaObserver) setupMediaObserver();
    imgs.forEach((img) => {
      if (mediaObserver) {
        mediaObserver.observe(img);
      } else {
        const ref = img.getAttribute("data-vault-ref");
        hydrateDirectImg(img, ref, "");
      }
    });
  }

  function getLastFeedingForSnake(snakeId) {
    let latest = null;
    for (let i = 0; i < state.feedings.length; i++) {
      const f = state.feedings[i];
      if (f.snakeId !== snakeId) continue;
      if (f.result === "拒食" || f.result === "吐食") continue;
      if (!latest || f.timestamp > latest.timestamp) latest = f;
    }
    return latest;
  }

  function getLastShedForSnake(snakeId) {
    let latest = null;
    for (let i = 0; i < state.sheds.length; i++) {
      const s = state.sheds[i];
      if (s.snakeId !== snakeId) continue;
      if (!latest || s.timestamp > latest.timestamp) latest = s;
    }
    return latest;
  }

  function getWeightsForSnakeSortedAsc(snakeId) {
    return state.weights
      .filter((w) => w.snakeId === snakeId)
      .slice()
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  function formatDaysSinceFeeding(feeding) {
    if (!feeding) return "暂无记录";
    const diff = daysBetweenDateKey(feeding.dateKey);
    if (diff == null) return "暂无记录";
    if (diff <= 0) return "今天已喂";
    return "距上次 " + diff + " 天";
  }

  function renderHeaderAndFilter() {
    const themeCfg = getActiveThemeConfig();
    applyThemeToDom(state.meta.theme);

    const coverWrap = document.getElementById("sl-cover-media-wrap");
    if (coverWrap) {
      coverWrap.classList.toggle("is-custom-cover", Boolean(state.meta.coverRef));
    }

    const coverImg = document.getElementById("sl-cover-img");
    hydrateDirectImg(coverImg, state.meta.coverRef, themeCfg.cover);

    const titleEl = document.getElementById("sl-journal-title");
    if (titleEl) titleEl.textContent = state.meta.title || "绯笺手账";

    const sumEl = document.getElementById("sl-journal-summary");
    if (sumEl) {
      const now = new Date();
      const ym = now.getFullYear() + "." + pad2(now.getMonth() + 1);
      const snakeCount = state.meta.snakes.length;
      const postCount = state.posts.length;
      sumEl.innerHTML =
        '<span class="sl-meta-chip"><span class="sl-meta-apple-dot"></span>' +
        escapeHtml(ym) +
        "</span>" +
        '<span class="sl-meta-chip"><span class="sl-meta-apple-dot"></span>' +
        snakeCount +
        " 条个体</span>" +
        '<span class="sl-meta-chip"><span class="sl-meta-apple-dot"></span>' +
        postCount +
        " 篇随笔</span>" +
        '<span class="sl-meta-chip"><span class="sl-meta-apple-dot"></span>' +
        state.feedings.length +
        " 次喂食</span>";
    }

    const filterBar = document.getElementById("sl-snake-filter-bar");
    if (!filterBar) return;

    const pillsHtml = [
      '<button type="button" class="sl-snake-pill is-all' +
        (selectedSnakeId === "all" ? " is-active" : "") +
        '" data-filter-snake="all">全部</button>',
    ];

    state.meta.snakes.forEach((s, idx) => {
      const activeCls = selectedSnakeId === s.id ? " is-active" : "";
      const fallback = getSnakeDefaultAvatar(s, idx);
      pillsHtml.push(
        '<button type="button" class="sl-snake-pill' +
          activeCls +
          '" data-filter-snake="' +
          escapeHtml(s.id) +
          '">' +
          '<img class="sl-snake-pill-avatar" data-snake-avatar="' +
          escapeHtml(s.id) +
          '" src="' +
          escapeHtml(fallback) +
          '" alt="' +
          escapeHtml(s.name) +
          '" />' +
          "<span>" +
          escapeHtml(s.name) +
          "</span>" +
          "</button>"
      );
    });

    filterBar.innerHTML = pillsHtml.join("");

    state.meta.snakes.forEach((s, idx) => {
      if (!s.avatarRef) return;
      const img = filterBar.querySelector('img[data-snake-avatar="' + s.id + '"]');
      if (img) hydrateDirectImg(img, s.avatarRef, getSnakeDefaultAvatar(s, idx));
    });

    filterBar.querySelectorAll("[data-filter-snake]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextId = btn.getAttribute("data-filter-snake") || "all";
        if (nextId === selectedSnakeId) return;
        selectedSnakeId = nextId;
        if (nextId !== "all") {
          weightChartSnakeId = nextId;
        }
        spaceLoadedCount = PAGE_SIZE;
        renderHeaderAndFilter();
        renderActiveTab();
      });
    });

    const coverCard = document.getElementById("sl-cover-card");
    if (coverCard) {
      coverCard.style.display = activeTab === "profile" ? "none" : "";
    }
  }

  function updateBottomNavUI() {
    const nav = document.getElementById("sl-bottom-nav");
    if (!nav) return;
    nav.querySelectorAll("[data-sl-tab]").forEach((btn) => {
      const tab = btn.getAttribute("data-sl-tab");
      btn.classList.toggle("is-active", tab === activeTab);
    });
  }

  function renderActiveTab() {
    updateBottomNavUI();
    const coverCard = document.getElementById("sl-cover-card");
    if (coverCard) {
      coverCard.style.display = activeTab === "profile" ? "none" : "";
    }
    setupMediaObserver();
    if (activeTab === "space") renderSpaceTab();
    else if (activeTab === "calendar") renderCalendarTab();
    else if (activeTab === "feed") renderFeedTab();
    else if (activeTab === "weight") renderWeightTab();
    else if (activeTab === "profile") renderProfileTab();
  }

  function getFilteredPostsSortedDesc() {
    const list =
      selectedSnakeId === "all"
        ? state.posts
        : state.posts.filter((p) => Array.isArray(p.snakeIds) && p.snakeIds.includes(selectedSnakeId));
    return list.slice().sort((a, b) => b.timestamp - a.timestamp);
  }

  function buildPostCardElement(post) {
    const d = new Date(post.timestamp);
    const dayStr = pad2(d.getDate());
    const monStr = MONTH_SHORT[d.getMonth()] || "LOG";
    const timeStr = formatReadableTime(post.timestamp);
    const media = Array.isArray(post.media) ? post.media : [];
    const colCls = media.length === 1 ? "cols-1" : media.length === 2 || media.length === 4 ? "cols-2" : "cols-3";

    let mediaHtml = "";
    if (media.length > 0) {
      const tiles = media
        .map((m, idx) => {
          const thumbRef = m.thumbRef || m.ref || "";
          const isVideo = m.type === "video";
          const imgTag = thumbRef.startsWith("vault://")
            ? '<img data-vault-ref="' + escapeHtml(thumbRef) + '" data-loaded="0" alt="记录画面" />'
            : '<img src="' + escapeHtml(thumbRef) + '" data-loaded="1" alt="记录画面" />';
          const videoOverlay = isVideo
            ? '<div class="sl-video-play-badge"><span class="sl-video-play-circle">' +
              SVG_ICONS.play +
              "</span></div>" +
              (m.duration ? '<span class="sl-video-duration-tag">' + escapeHtml(formatDuration(m.duration)) + "</span>" : "")
            : "";
          return (
            '<div class="sl-media-tile" data-open-media-post="' +
            escapeHtml(post.id) +
            '" data-open-media-idx="' +
            idx +
            '">' +
            imgTag +
            videoOverlay +
            "</div>"
          );
        })
        .join("");
      mediaHtml = '<div class="sl-media-grid ' + colCls + '">' + tiles + "</div>";
    }

    const snakeIds = Array.isArray(post.snakeIds) ? post.snakeIds : [];
    const tagsHtml = snakeIds
      .map((sid) => {
        const idx = state.meta.snakes.findIndex((s) => s.id === sid);
        const s = idx >= 0 ? state.meta.snakes[idx] : null;
        if (!s) return "";
        const fallback = getSnakeDefaultAvatar(s, idx);
        return (
          '<span class="sl-snake-tag">' +
          '<img data-tag-avatar="' +
          escapeHtml(s.id) +
          '" src="' +
          escapeHtml(fallback) +
          '" alt="' +
          escapeHtml(s.name) +
          '" />' +
          "<span>" +
          escapeHtml(s.name) +
          "</span></span>"
        );
      })
      .join("");

    const card = document.createElement("article");
    card.className = "sl-post-card";
    card.setAttribute("data-post-id", post.id);
    card.innerHTML =
      '<div class="sl-post-head">' +
      '<div class="sl-post-date-badge"><span class="sl-post-day">' +
      dayStr +
      '</span><span class="sl-post-mon">' +
      monStr +
      "</span></div>" +
      '<div class="sl-post-meta">' +
      '<div class="sl-post-time-line">' +
      escapeHtml(timeStr) +
      "</div>" +
      '<div class="sl-post-sub-line">' +
      (media.length > 0 ? media.length + " 项影像记录" : "文字随笔") +
      "</div>" +
      "</div>" +
      '<button type="button" class="sl-btn icon-sq" data-del-post="' +
      escapeHtml(post.id) +
      '" title="删除" aria-label="删除">' +
      SVG_ICONS.trash +
      "</button>" +
      "</div>" +
      (post.text ? '<div class="sl-post-text">' + escapeHtml(post.text) + "</div>" : "") +
      mediaHtml +
      '<div class="sl-post-footer">' +
      '<div class="sl-tag-list">' +
      (tagsHtml || '<span class="sl-post-sub-line">未关联个体</span>') +
      "</div>" +
      "</div>" +
      '<div class="sl-post-ornament" aria-hidden="true"></div>';

    state.meta.snakes.forEach((s, idx) => {
      if (!s.avatarRef) return;
      card.querySelectorAll('img[data-tag-avatar="' + s.id + '"]').forEach((imgEl) => {
        hydrateDirectImg(imgEl, s.avatarRef, getSnakeDefaultAvatar(s, idx));
      });
    });

    card.querySelectorAll("[data-open-media-post]").forEach((tile) => {
      tile.addEventListener("click", () => {
        const idx = Number(tile.getAttribute("data-open-media-idx")) || 0;
        const m = media[idx];
        if (m) openMediaViewer(m);
      });
    });

    const delBtn = card.querySelector("[data-del-post]");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        const ok = await askConfirm("删除随笔", "确定删除这条随笔记录吗？");
        if (!ok) return;
        state.posts = state.posts.filter((p) => p.id !== post.id);
        await dbSet("posts", state.posts);
        renderHeaderAndFilter();
        renderActiveTab();
      });
    }

    return card;
  }

  function renderSpaceTab() {
    const root = document.getElementById("sl-view-root");
    if (!root) return;
    const posts = getFilteredPostsSortedDesc();

    if (posts.length === 0) {
      root.innerHTML =
        '<div class="sl-empty-plate">' +
        '<img src="' +
        getActiveThemeConfig().emptyPlate +
        '" alt="手账插页" />' +
        '<div class="sl-empty-title">还没有这一页的随笔</div>' +
        '<div class="sl-empty-sub">点右上角发布，记录今天看蛇的瞬间与画面</div>' +
        '<button type="button" class="sl-btn primary" id="sl-empty-compose-btn">' +
        SVG_ICONS.plus +
        "<span>发布</span></button>" +
        "</div>";
      const btn = document.getElementById("sl-empty-compose-btn");
      if (btn) btn.addEventListener("click", () => openComposeModal());
      return;
    }

    root.innerHTML = '<div id="sl-space-feed-list" style="display:flex;flex-direction:column;gap:12px;"></div><div id="sl-space-load-more" class="sl-load-more-wrap"></div>';
    const listEl = document.getElementById("sl-space-feed-list");
    const visible = posts.slice(0, spaceLoadedCount);
    const frag = document.createDocumentFragment();
    visible.forEach((p) => frag.appendChild(buildPostCardElement(p)));
    listEl.appendChild(frag);
    observeLazyImagesIn(listEl);
    updateSpaceLoadMoreFooter(posts.length);
  }

  function updateSpaceLoadMoreFooter(totalCount) {
    const wrap = document.getElementById("sl-space-load-more");
    if (!wrap) return;
    if (spaceLoadedCount < totalCount) {
      const remain = totalCount - spaceLoadedCount;
      wrap.innerHTML =
        '<button type="button" class="sl-btn soft" id="sl-load-more-btn">更多 · 剩余 ' + remain + " 条</button>";
      const btn = document.getElementById("sl-load-more-btn");
      if (btn) btn.addEventListener("click", appendNextSpaceBatch);
    } else {
      wrap.innerHTML = '<span class="sl-load-hint">已展示全部 ' + totalCount + " 条记录</span>";
    }
  }

  function appendNextSpaceBatch() {
    if (isLoadingMore || activeTab !== "space") return;
    const posts = getFilteredPostsSortedDesc();
    if (spaceLoadedCount >= posts.length) return;
    isLoadingMore = true;
    try {
      const listEl = document.getElementById("sl-space-feed-list");
      if (!listEl) return;
      const nextSlice = posts.slice(spaceLoadedCount, spaceLoadedCount + PAGE_SIZE);
      spaceLoadedCount += nextSlice.length;
      const frag = document.createDocumentFragment();
      nextSlice.forEach((p) => frag.appendChild(buildPostCardElement(p)));
      listEl.appendChild(frag);
      observeLazyImagesIn(listEl);
      updateSpaceLoadMoreFooter(posts.length);
    } finally {
      isLoadingMore = false;
    }
  }

  function matchesSnakeFilterForItem(item) {
    if (selectedSnakeId === "all") return true;
    if (Array.isArray(item.snakeIds)) return item.snakeIds.includes(selectedSnakeId);
    return item.snakeId === selectedSnakeId;
  }

  function renderCalendarTab() {
    const root = document.getElementById("sl-view-root");
    if (!root) return;

    const ymPrefix = calendarYear + "-" + pad2(calendarMonth + 1) + "-";
    const dayMarks = {};
    const ensureMark = (dk) => {
      if (!dayMarks[dk]) dayMarks[dk] = { post: false, feed: false, weight: false, shed: false };
      return dayMarks[dk];
    };

    state.posts.forEach((p) => {
      if (matchesSnakeFilterForItem(p) && p.dateKey && p.dateKey.startsWith(ymPrefix)) ensureMark(p.dateKey).post = true;
    });
    state.feedings.forEach((f) => {
      if (matchesSnakeFilterForItem(f) && f.dateKey && f.dateKey.startsWith(ymPrefix)) ensureMark(f.dateKey).feed = true;
    });
    state.weights.forEach((w) => {
      if (matchesSnakeFilterForItem(w) && w.dateKey && w.dateKey.startsWith(ymPrefix)) ensureMark(w.dateKey).weight = true;
    });
    state.sheds.forEach((s) => {
      if (matchesSnakeFilterForItem(s) && s.dateKey && s.dateKey.startsWith(ymPrefix)) ensureMark(s.dateKey).shed = true;
    });

    const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
    const totalDays = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const todayKey = formatDateKey(new Date());

    const cells = [];
    for (let b = 0; b < firstDay; b++) {
      cells.push('<div class="sl-cal-cell is-empty"></div>');
    }
    for (let d = 1; d <= totalDays; d++) {
      const dk = calendarYear + "-" + pad2(calendarMonth + 1) + "-" + pad2(d);
      const m = dayMarks[dk];
      const dots = [];
      if (m && m.post) dots.push('<span class="sl-cal-dot dot-post"></span>');
      if (m && m.feed) dots.push('<span class="sl-cal-dot dot-feed"></span>');
      if (m && m.weight) dots.push('<span class="sl-cal-dot dot-weight"></span>');
      if (m && m.shed) dots.push('<span class="sl-cal-dot dot-shed"></span>');
      const cls =
        "sl-cal-cell" +
        (dk === todayKey ? " is-today" : "") +
        (dk === calendarSelectedDate ? " is-selected" : "");
      cells.push(
        '<button type="button" class="' +
          cls +
          '" data-cal-day="' +
          dk +
          '"><span class="sl-cal-num">' +
          d +
          '</span><span class="sl-cal-dots">' +
          dots.join("") +
          "</span></button>"
      );
    }

    root.innerHTML =
      '<div class="sl-card is-calendar">' +
      '<div class="sl-cal-banner">' +
      '<button type="button" class="sl-btn icon-sq on-banner" id="sl-cal-prev" aria-label="上月">' +
      SVG_ICONS.prev +
      "</button>" +
      '<span class="sl-cal-month-label">' +
      calendarYear +
      " · " +
      pad2(calendarMonth + 1) +
      "</span>" +
      '<div class="sl-btn-row">' +
      '<button type="button" class="sl-btn mini on-banner" id="sl-cal-today">今天</button>' +
      '<button type="button" class="sl-btn icon-sq on-banner" id="sl-cal-next" aria-label="下月">' +
      SVG_ICONS.next +
      "</button>" +
      "</div>" +
      "</div>" +
      '<div class="sl-cal-body">' +
      '<div class="sl-cal-weekdays">' +
      ["日", "一", "二", "三", "四", "五", "六"].map((w) => '<div class="sl-cal-weekday">' + w + "</div>").join("") +
      "</div>" +
      '<div class="sl-cal-grid">' +
      cells.join("") +
      "</div>" +
      '<div class="sl-cal-legend">' +
      '<span class="sl-cal-legend-item"><span class="sl-cal-dot dot-post"></span>随笔</span>' +
      '<span class="sl-cal-legend-item"><span class="sl-cal-dot dot-feed"></span>喂食</span>' +
      '<span class="sl-cal-legend-item"><span class="sl-cal-dot dot-weight"></span>体重</span>' +
      '<span class="sl-cal-legend-item"><span class="sl-cal-dot dot-shed"></span>蜕皮</span>' +
      "</div>" +
      "</div>" +
      "</div>" +
      '<div id="sl-cal-day-detail"></div>';

    document.getElementById("sl-cal-prev").addEventListener("click", () => {
      calendarMonth--;
      if (calendarMonth < 0) {
        calendarMonth = 11;
        calendarYear--;
      }
      renderCalendarTab();
    });
    document.getElementById("sl-cal-next").addEventListener("click", () => {
      calendarMonth++;
      if (calendarMonth > 11) {
        calendarMonth = 0;
        calendarYear++;
      }
      renderCalendarTab();
    });
    document.getElementById("sl-cal-today").addEventListener("click", () => {
      const now = new Date();
      calendarYear = now.getFullYear();
      calendarMonth = now.getMonth();
      calendarSelectedDate = formatDateKey(now);
      renderCalendarTab();
    });
    root.querySelectorAll("[data-cal-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        calendarSelectedDate = btn.getAttribute("data-cal-day");
        renderCalendarTab();
      });
    });

    renderCalendarDayDetail();
  }

  function renderCalendarDayDetail() {
    const box = document.getElementById("sl-cal-day-detail");
    if (!box) return;
    const dk = calendarSelectedDate;

    const dayFeeds = state.feedings.filter((f) => f.dateKey === dk && matchesSnakeFilterForItem(f));
    const dayWeights = state.weights.filter((w) => w.dateKey === dk && matchesSnakeFilterForItem(w));
    const daySheds = state.sheds.filter((s) => s.dateKey === dk && matchesSnakeFilterForItem(s));
    const dayPosts = state.posts.filter((p) => p.dateKey === dk && matchesSnakeFilterForItem(p));

    const items = [];
    dayFeeds.forEach((f) => {
      const sn = getSnakeById(f.snakeId);
      items.push(
        '<div class="sl-row-item">' +
          '<div class="sl-row-icon">' +
          SVG_ICONS.feed +
          "</div>" +
          '<div class="sl-row-main">' +
          '<div class="sl-row-title">' +
          escapeHtml((sn ? sn.name : "个体") + " · " + f.prey + (f.amount ? " " + f.amount : "")) +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml(f.note || formatReadableTime(f.timestamp)) +
          "</div>" +
          "</div>" +
          '<div class="sl-row-right"><span class="sl-badge-soft">' +
          escapeHtml(f.result) +
          "</span></div>" +
          "</div>"
      );
    });

    dayWeights.forEach((w) => {
      const sn = getSnakeById(w.snakeId);
      items.push(
        '<div class="sl-row-item">' +
          '<div class="sl-row-icon">' +
          SVG_ICONS.weight +
          "</div>" +
          '<div class="sl-row-main">' +
          '<div class="sl-row-title">' +
          escapeHtml((sn ? sn.name : "个体") + " · 体重登记") +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml(w.note || dk) +
          "</div>" +
          "</div>" +
          '<div class="sl-row-right"><span class="sl-badge-ink">' +
          escapeHtml(w.grams + " g") +
          "</span></div>" +
          "</div>"
      );
    });

    daySheds.forEach((s) => {
      const sn = getSnakeById(s.snakeId);
      items.push(
        '<div class="sl-row-item">' +
          '<div class="sl-row-icon">' +
          SVG_ICONS.shed +
          "</div>" +
          '<div class="sl-row-main">' +
          '<div class="sl-row-title">' +
          escapeHtml((sn ? sn.name : "个体") + " · 蜕皮记录") +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml(s.note || dk) +
          "</div>" +
          "</div>" +
          '<div class="sl-row-right"><span class="sl-badge-soft">' +
          escapeHtml(s.status) +
          "</span></div>" +
          "</div>"
      );
    });

    const card = document.createElement("div");
    card.className = "sl-card";
    card.innerHTML =
      '<div class="sl-card-head">' +
      '<div class="sl-card-title-group"><span class="sl-card-index">DAY</span><span class="sl-card-title">' +
      escapeHtml(dk) +
      "</span></div>" +
      '<button type="button" class="sl-btn mini soft" id="sl-cal-add-post-btn">补录</button>' +
      "</div>" +
      (items.length > 0
        ? '<div class="sl-list">' + items.join("") + "</div>"
        : dayPosts.length === 0
        ? '<div class="sl-load-hint" style="padding: 12px 0;">这一天还没有记录，点右上角可补录随笔</div>'
        : "");

    box.innerHTML = "";
    box.appendChild(card);

    if (dayPosts.length > 0) {
      const postWrap = document.createElement("div");
      postWrap.style.cssText = "display:flex;flex-direction:column;gap:10px;margin-top:10px;";
      dayPosts.forEach((p) => postWrap.appendChild(buildPostCardElement(p)));
      box.appendChild(postWrap);
      observeLazyImagesIn(postWrap);
    }

    const addBtn = document.getElementById("sl-cal-add-post-btn");
    if (addBtn) {
      addBtn.addEventListener("click", () => openComposeModal(dk));
    }
  }

  function renderFeedTab() {
    const root = document.getElementById("sl-view-root");
    if (!root) return;

    const snakesToShow =
      selectedSnakeId === "all" ? state.meta.snakes : state.meta.snakes.filter((s) => s.id === selectedSnakeId);

    const summaryCards = snakesToShow
      .map((s) => {
        const idx = state.meta.snakes.findIndex((x) => x.id === s.id);
        const lastFeed = getLastFeedingForSnake(s.id);
        const fallback = getSnakeDefaultAvatar(s, idx);
        return (
          '<div class="sl-stat-card">' +
          '<img class="sl-stat-avatar" data-stat-avatar="' +
          escapeHtml(s.id) +
          '" src="' +
          escapeHtml(fallback) +
          '" alt="' +
          escapeHtml(s.name) +
          '" />' +
          '<div class="sl-stat-body">' +
          '<div class="sl-stat-name">' +
          escapeHtml(s.name) +
          "</div>" +
          '<div class="sl-stat-value">' +
          escapeHtml(formatDaysSinceFeeding(lastFeed)) +
          "</div>" +
          '<div class="sl-stat-hint">' +
          escapeHtml(lastFeed ? lastFeed.prey + " · " + lastFeed.dateKey : "尚未记录进食") +
          "</div>" +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    const defaultSnakeId =
      selectedSnakeId !== "all" ? selectedSnakeId : state.meta.snakes[0] ? state.meta.snakes[0].id : "";

    const snakeOptions = state.meta.snakes
      .map(
        (s) =>
          '<option value="' +
          escapeHtml(s.id) +
          '"' +
          (s.id === defaultSnakeId ? " selected" : "") +
          ">" +
          escapeHtml(s.name) +
          "</option>"
      )
      .join("");

    const nowVal = formatDateTimeLocalValue(new Date());
    const todayVal = formatDateKey(new Date());

    const formCardHtml =
      feedSubMode === "feed"
        ? '<div class="sl-card">' +
          '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">01</span><span class="sl-card-title">喂食登记</span></div></div>' +
          '<div class="sl-form-grid">' +
          '<div class="sl-field"><label class="sl-label" for="sl-feed-snake">个体</label><select id="sl-feed-snake" class="sl-select">' +
          snakeOptions +
          "</select></div>" +
          '<div class="sl-field"><label class="sl-label" for="sl-feed-prey">食饵</label><select id="sl-feed-prey" class="sl-select">' +
          PREY_OPTIONS.map((p) => '<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + "</option>").join("") +
          "</select></div>" +
          '<div class="sl-field"><label class="sl-label" for="sl-feed-result">状态</label><select id="sl-feed-result" class="sl-select">' +
          FEED_RESULT_OPTIONS.map((r) => '<option value="' + escapeHtml(r) + '">' + escapeHtml(r) + "</option>").join("") +
          "</select></div>" +
          '<div class="sl-field"><label class="sl-label" for="sl-feed-amount">数量克重</label><input type="text" id="sl-feed-amount" class="sl-input" placeholder="如 1只 或 8g" maxlength="20" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-feed-time">喂食时间</label><input type="datetime-local" id="sl-feed-time" class="sl-input" value="' +
          nowVal +
          '" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-feed-note">备注</label><input type="text" id="sl-feed-note" class="sl-input" placeholder="进食反应或备忘" maxlength="80" /></div>' +
          "</div>" +
          '<button type="button" class="sl-btn primary" id="sl-save-feed-btn" style="width:100%;">保存</button>' +
          "</div>"
        : '<div class="sl-card">' +
          '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">02</span><span class="sl-card-title">蜕皮登记</span></div></div>' +
          '<div class="sl-form-grid">' +
          '<div class="sl-field"><label class="sl-label" for="sl-shed-snake">个体</label><select id="sl-shed-snake" class="sl-select">' +
          snakeOptions +
          "</select></div>" +
          '<div class="sl-field"><label class="sl-label" for="sl-shed-status">状态</label><select id="sl-shed-status" class="sl-select">' +
          SHED_STATE_OPTIONS.map((st) => '<option value="' + escapeHtml(st) + '">' + escapeHtml(st) + "</option>").join("") +
          "</select></div>" +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-shed-date">日期</label><input type="date" id="sl-shed-date" class="sl-input" value="' +
          todayVal +
          '" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-shed-note">备注</label><input type="text" id="sl-shed-note" class="sl-input" placeholder="记录蛇蜕完整度或眼罩情况" maxlength="80" /></div>' +
          "</div>" +
          '<button type="button" class="sl-btn primary" id="sl-save-shed-btn" style="width:100%;">保存</button>' +
          "</div>";

    let historyHtml = "";
    if (feedSubMode === "feed") {
      const list = state.feedings.filter(matchesSnakeFilterForItem).slice().sort((a, b) => b.timestamp - a.timestamp);
      const rows = list
        .map((f) => {
          const sn = getSnakeById(f.snakeId);
          return (
            '<div class="sl-row-item">' +
            '<div class="sl-row-icon">' +
            SVG_ICONS.feed +
            "</div>" +
            '<div class="sl-row-main">' +
            '<div class="sl-row-title">' +
            escapeHtml((sn ? sn.name : "个体") + " · " + f.prey + (f.amount ? " " + f.amount : "")) +
            "</div>" +
            '<div class="sl-row-sub">' +
            escapeHtml(formatReadableTime(f.timestamp) + (f.note ? " · " + f.note : "")) +
            "</div>" +
            "</div>" +
            '<div class="sl-row-right">' +
            '<span class="sl-badge-soft">' +
            escapeHtml(f.result) +
            "</span>" +
            '<button type="button" class="sl-btn icon-sq" data-del-feed="' +
            escapeHtml(f.id) +
            '" aria-label="删除">' +
            SVG_ICONS.trash +
            "</button>" +
            "</div>" +
            "</div>"
          );
        })
        .join("");
      historyHtml =
        '<div class="sl-card">' +
        '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">LOG</span><span class="sl-card-title">喂食明细</span></div><span class="sl-load-hint">' +
        list.length +
        " 条</span></div>" +
        (rows ? '<div class="sl-list">' + rows + "</div>" : '<div class="sl-load-hint" style="padding:10px 0;">暂无喂食记录</div>') +
        "</div>";
    } else {
      const list = state.sheds.filter(matchesSnakeFilterForItem).slice().sort((a, b) => b.timestamp - a.timestamp);
      const rows = list
        .map((s) => {
          const sn = getSnakeById(s.snakeId);
          return (
            '<div class="sl-row-item">' +
            '<div class="sl-row-icon">' +
            SVG_ICONS.shed +
            "</div>" +
            '<div class="sl-row-main">' +
            '<div class="sl-row-title">' +
            escapeHtml((sn ? sn.name : "个体") + " · " + s.status) +
            "</div>" +
            '<div class="sl-row-sub">' +
            escapeHtml(s.dateKey + (s.note ? " · " + s.note : "")) +
            "</div>" +
            "</div>" +
            '<div class="sl-row-right">' +
            '<button type="button" class="sl-btn icon-sq" data-del-shed="' +
            escapeHtml(s.id) +
            '" aria-label="删除">' +
            SVG_ICONS.trash +
            "</button>" +
            "</div>" +
            "</div>"
          );
        })
        .join("");
      historyHtml =
        '<div class="sl-card">' +
        '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">LOG</span><span class="sl-card-title">蜕皮明细</span></div><span class="sl-load-hint">' +
        list.length +
        " 条</span></div>" +
        (rows ? '<div class="sl-list">' + rows + "</div>" : '<div class="sl-load-hint" style="padding:10px 0;">暂无蜕皮记录</div>') +
        "</div>";
    }

    root.innerHTML =
      '<div class="sl-stat-grid">' +
      summaryCards +
      "</div>" +
      '<div class="sl-seg-bar">' +
      '<button type="button" class="sl-seg-btn' +
      (feedSubMode === "feed" ? " is-active" : "") +
      '" data-feed-sub="feed">喂食</button>' +
      '<button type="button" class="sl-seg-btn' +
      (feedSubMode === "shed" ? " is-active" : "") +
      '" data-feed-sub="shed">蜕皮</button>' +
      "</div>" +
      formCardHtml +
      historyHtml;

    state.meta.snakes.forEach((s, idx) => {
      if (!s.avatarRef) return;
      const img = root.querySelector('img[data-stat-avatar="' + s.id + '"]');
      if (img) hydrateDirectImg(img, s.avatarRef, getSnakeDefaultAvatar(s, idx));
    });

    root.querySelectorAll("[data-feed-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        feedSubMode = btn.getAttribute("data-feed-sub") || "feed";
        renderFeedTab();
      });
    });

    const saveFeedBtn = document.getElementById("sl-save-feed-btn");
    if (saveFeedBtn) {
      saveFeedBtn.addEventListener("click", async () => {
        const snakeId = document.getElementById("sl-feed-snake").value;
        const prey = document.getElementById("sl-feed-prey").value;
        const result = document.getElementById("sl-feed-result").value;
        const amount = document.getElementById("sl-feed-amount").value.trim();
        const timeVal = document.getElementById("sl-feed-time").value;
        const note = document.getElementById("sl-feed-note").value.trim();
        if (!snakeId) {
          await notifyMessage("提示", "请先在档案里添加个体");
          return;
        }
        const dt = timeVal ? new Date(timeVal) : new Date();
        const ts = Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime();
        state.feedings.push({
          id: uid("feed"),
          snakeId,
          prey,
          result,
          amount,
          note,
          timestamp: ts,
          dateKey: formatDateKey(ts),
        });
        await dbSet("feedings", state.feedings);
        renderHeaderAndFilter();
        renderFeedTab();
      });
    }

    const saveShedBtn = document.getElementById("sl-save-shed-btn");
    if (saveShedBtn) {
      saveShedBtn.addEventListener("click", async () => {
        const snakeId = document.getElementById("sl-shed-snake").value;
        const status = document.getElementById("sl-shed-status").value;
        const dateVal = document.getElementById("sl-shed-date").value || formatDateKey(new Date());
        const note = document.getElementById("sl-shed-note").value.trim();
        if (!snakeId) {
          await notifyMessage("提示", "请先在档案里添加个体");
          return;
        }
        const parts = dateVal.split("-").map(Number);
        const ts = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0).getTime();
        state.sheds.push({
          id: uid("shed"),
          snakeId,
          status,
          note,
          timestamp: ts,
          dateKey: dateVal,
        });
        await dbSet("sheds", state.sheds);
        renderFeedTab();
      });
    }

    root.querySelectorAll("[data-del-feed]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-feed");
        const ok = await askConfirm("删除记录", "确定删除这条喂食记录吗？");
        if (!ok) return;
        state.feedings = state.feedings.filter((f) => f.id !== id);
        await dbSet("feedings", state.feedings);
        renderHeaderAndFilter();
        renderFeedTab();
      });
    });

    root.querySelectorAll("[data-del-shed]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-shed");
        const ok = await askConfirm("删除记录", "确定删除这条蜕皮记录吗？");
        if (!ok) return;
        state.sheds = state.sheds.filter((s) => s.id !== id);
        await dbSet("sheds", state.sheds);
        renderFeedTab();
      });
    });
  }

  function buildWeightSvgChart(points) {
    const W = 320;
    const H = 165;
    const padL = 34;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;

    const vals = points.map((p) => Number(p.grams));
    const minVal = Math.min.apply(null, vals);
    const maxVal = Math.max.apply(null, vals);
    const range = Math.max(2, maxVal - minVal);
    const yMin = Math.max(0, minVal - range * 0.16);
    const yMax = maxVal + range * 0.16;

    const coords = points.map((p, idx) => {
      const x = points.length === 1 ? padL + innerW / 2 : padL + (innerW * idx) / (points.length - 1);
      const y = padT + innerH - ((Number(p.grams) - yMin) / Math.max(0.1, yMax - yMin)) * innerH;
      return { x, y, grams: Number(p.grams), dateKey: p.dateKey };
    });

    let linePath = "";
    coords.forEach((c, idx) => {
      if (idx === 0) {
        linePath += "M " + c.x.toFixed(1) + " " + c.y.toFixed(1);
      } else {
        const prev = coords[idx - 1];
        const cx = ((prev.x + c.x) / 2).toFixed(1);
        linePath += " C " + cx + " " + prev.y.toFixed(1) + ", " + cx + " " + c.y.toFixed(1) + ", " + c.x.toFixed(1) + " " + c.y.toFixed(1);
      }
    });

    const baseLineY = (padT + innerH).toFixed(1);
    const areaPath =
      coords.length >= 2
        ? linePath + " L " + coords[coords.length - 1].x.toFixed(1) + " " + baseLineY + " L " + coords[0].x.toFixed(1) + " " + baseLineY + " Z"
        : "";

    const gridLines = [0, 0.5, 1]
      .map((ratio) => {
        const gy = padT + innerH * ratio;
        const gv = (yMax - (yMax - yMin) * ratio).toFixed(0);
        return (
          '<line x1="' +
          padL +
          '" y1="' +
          gy.toFixed(1) +
          '" x2="' +
          (W - padR) +
          '" y2="' +
          gy.toFixed(1) +
          '" stroke="var(--sl-hairline)" stroke-width="1"></line>' +
          '<text x="' +
          (padL - 6) +
          '" y="' +
          (gy + 3.5).toFixed(1) +
          '" text-anchor="end" font-size="9.5" fill="var(--sl-muted)">' +
          gv +
          "</text>"
        );
      })
      .join("");

    const dots = coords
      .map((c, idx) => {
        const showLabel = idx === 0 || idx === coords.length - 1 || coords.length <= 5;
        const shortDate = c.dateKey.slice(5);
        return (
          '<circle cx="' +
          c.x.toFixed(1) +
          '" cy="' +
          c.y.toFixed(1) +
          '" r="4" fill="#ffffff" stroke="var(--sl-accent)" stroke-width="2.2"></circle>' +
          (showLabel
            ? '<text x="' +
              c.x.toFixed(1) +
              '" y="' +
              (c.y - 8).toFixed(1) +
              '" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--sl-accent-deep)">' +
              c.grams +
              "g</text>" +
              '<text x="' +
              c.x.toFixed(1) +
              '" y="' +
              (H - 6) +
              '" text-anchor="middle" font-size="9" fill="var(--sl-muted)">' +
              shortDate +
              "</text>"
            : "")
        );
      })
      .join("");

    return (
      '<svg class="sl-chart-svg" viewBox="0 0 ' +
      W +
      " " +
      H +
      '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="slWeightAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--sl-accent)" stop-opacity="0.24"></stop>' +
      '<stop offset="100%" stop-color="var(--sl-accent)" stop-opacity="0.01"></stop>' +
      "</linearGradient></defs>" +
      gridLines +
      (areaPath ? '<path d="' + areaPath + '" fill="url(#slWeightAreaGrad)"></path>' : "") +
      (coords.length >= 2
        ? '<path d="' + linePath + '" fill="none" stroke="var(--sl-accent)" stroke-width="2.4" stroke-linecap="round"></path>'
        : "") +
      dots +
      "</svg>"
    );
  }

  function renderWeightTab() {
    const root = document.getElementById("sl-view-root");
    if (!root) return;

    const targetSnakeId =
      selectedSnakeId !== "all"
        ? selectedSnakeId
        : weightChartSnakeId || (state.meta.snakes[0] ? state.meta.snakes[0].id : "");
    weightChartSnakeId = targetSnakeId;

    const activeSnake = getSnakeById(targetSnakeId);
    const points = getWeightsForSnakeSortedAsc(targetSnakeId);
    const latest = points.length > 0 ? points[points.length - 1] : null;
    const prev = points.length > 1 ? points[points.length - 2] : null;
    let deltaText = "暂无趋势";
    if (latest && prev) {
      const diff = Number((latest.grams - prev.grams).toFixed(1));
      deltaText = diff > 0 ? "+" + diff + " g" : diff + " g";
    } else if (latest) {
      deltaText = "首次登记";
    }

    const chartSwitcher =
      selectedSnakeId === "all" && state.meta.snakes.length > 1
        ? '<div class="sl-btn-row" style="overflow-x:auto;">' +
          state.meta.snakes
            .map(
              (s) =>
                '<button type="button" class="sl-btn mini ' +
                (s.id === targetSnakeId ? "primary" : "soft") +
                '" data-chart-snake="' +
                escapeHtml(s.id) +
                '">' +
                escapeHtml(s.name) +
                "</button>"
            )
            .join("") +
          "</div>"
        : "";

    const snakeOptions = state.meta.snakes
      .map(
        (s) =>
          '<option value="' +
          escapeHtml(s.id) +
          '"' +
          (s.id === targetSnakeId ? " selected" : "") +
          ">" +
          escapeHtml(s.name) +
          "</option>"
      )
      .join("");

    const allFilteredDesc = state.weights
      .filter(matchesSnakeFilterForItem)
      .slice()
      .sort((a, b) => b.timestamp - a.timestamp);

    const historyRows = allFilteredDesc
      .map((w) => {
        const sn = getSnakeById(w.snakeId);
        return (
          '<div class="sl-row-item">' +
          '<div class="sl-row-icon">' +
          SVG_ICONS.weight +
          "</div>" +
          '<div class="sl-row-main">' +
          '<div class="sl-row-title">' +
          escapeHtml((sn ? sn.name : "个体") + " · " + w.grams + " g") +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml(w.dateKey + (w.note ? " · " + w.note : "")) +
          "</div>" +
          "</div>" +
          '<div class="sl-row-right">' +
          '<button type="button" class="sl-btn icon-sq" data-del-weight="' +
          escapeHtml(w.id) +
          '" aria-label="删除">' +
          SVG_ICONS.trash +
          "</button>" +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    root.innerHTML =
      '<div class="sl-card">' +
      '<div class="sl-card-head">' +
      '<div class="sl-card-title-group"><span class="sl-card-index">CURVE</span><span class="sl-card-title">' +
      escapeHtml((activeSnake ? activeSnake.name : "个体") + " · 体重变化") +
      "</span></div>" +
      '<span class="sl-badge-soft">' +
      escapeHtml(latest ? latest.grams + " g · " + deltaText : "暂无数据") +
      "</span>" +
      "</div>" +
      chartSwitcher +
      '<div class="sl-chart-wrap">' +
      (points.length > 0
        ? buildWeightSvgChart(points.slice(-12))
        : '<div class="sl-load-hint" style="padding:36px 0;">录入体重后这里会自动生成成长曲线</div>') +
      "</div>" +
      "</div>" +
      '<div class="sl-card">' +
      '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">01</span><span class="sl-card-title">称重登记</span></div></div>' +
      '<div class="sl-form-grid">' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-snake">个体</label><select id="sl-weight-snake" class="sl-select">' +
      snakeOptions +
      "</select></div>" +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-grams">克重</label><input type="number" step="0.1" min="0" id="sl-weight-grams" class="sl-input" placeholder="输入克数" /></div>' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-date">日期</label><input type="date" id="sl-weight-date" class="sl-input" value="' +
      formatDateKey(new Date()) +
      '" /></div>' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-note">备注</label><input type="text" id="sl-weight-note" class="sl-input" placeholder="如空腹称重" maxlength="40" /></div>' +
      "</div>" +
      '<button type="button" class="sl-btn primary" id="sl-save-weight-btn" style="width:100%;">保存</button>' +
      "</div>" +
      '<div class="sl-card">' +
      '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-index">LOG</span><span class="sl-card-title">体重明细</span></div><span class="sl-load-hint">' +
      allFilteredDesc.length +
      " 条</span></div>" +
      (historyRows ? '<div class="sl-list">' + historyRows + "</div>" : '<div class="sl-load-hint" style="padding:10px 0;">暂无体重记录</div>') +
      "</div>";

    root.querySelectorAll("[data-chart-snake]").forEach((btn) => {
      btn.addEventListener("click", () => {
        weightChartSnakeId = btn.getAttribute("data-chart-snake") || "";
        renderWeightTab();
      });
    });

    const saveBtn = document.getElementById("sl-save-weight-btn");
    if (saveBtn) {
      saveBtn.addEventListener("click", async () => {
        const snakeId = document.getElementById("sl-weight-snake").value;
        const gramsVal = parseFloat(document.getElementById("sl-weight-grams").value);
        const dateVal = document.getElementById("sl-weight-date").value || formatDateKey(new Date());
        const note = document.getElementById("sl-weight-note").value.trim();
        if (!snakeId) {
          await notifyMessage("提示", "请先在档案里添加个体");
          return;
        }
        if (!Number.isFinite(gramsVal) || gramsVal <= 0) {
          await notifyMessage("提示", "请输入有效的体重克数");
          return;
        }
        const parts = dateVal.split("-").map(Number);
        const ts = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0).getTime();
        state.weights.push({
          id: uid("wt"),
          snakeId,
          grams: Number(gramsVal.toFixed(1)),
          note,
          timestamp: ts,
          dateKey: dateVal,
        });
        await dbSet("weights", state.weights);
        weightChartSnakeId = snakeId;
        renderWeightTab();
      });
    }

    root.querySelectorAll("[data-del-weight]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-del-weight");
        const ok = await askConfirm("删除记录", "确定删除这条体重记录吗？");
        if (!ok) return;
        state.weights = state.weights.filter((w) => w.id !== id);
        await dbSet("weights", state.weights);
        renderWeightTab();
      });
    });
  }

  function renderProfileTab() {
    const root = document.getElementById("sl-view-root");
    if (!root) return;

    const cardsHtml = state.meta.snakes
      .map((s, idx) => {
        const fallback = getSnakeDefaultAvatar(s, idx);
        const lastFeed = getLastFeedingForSnake(s.id);
        const lastShed = getLastShedForSnake(s.id);
        const wts = getWeightsForSnakeSortedAsc(s.id);
        const lastWt = wts.length > 0 ? wts[wts.length - 1] : null;
        const togetherDays = daysBetweenDateKey(s.homeDate);
        const togetherText = togetherDays != null && togetherDays >= 0 ? "相伴 " + (togetherDays + 1) + " 天" : "已建档";

        return (
          '<div class="sl-profile-card">' +
          '<div class="sl-profile-top">' +
          '<button type="button" class="sl-profile-avatar-btn" data-edit-snake="' +
          escapeHtml(s.id) +
          '">' +
          '<img data-profile-avatar="' +
          escapeHtml(s.id) +
          '" src="' +
          escapeHtml(fallback) +
          '" alt="' +
          escapeHtml(s.name) +
          '" />' +
          "</button>" +
          '<div class="sl-row-main">' +
          '<div class="sl-row-title" style="font-size:16px;">' +
          escapeHtml(s.name) +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml((s.morph || "未填品种") + " · " + togetherText) +
          "</div>" +
          (s.note ? '<div class="sl-row-sub">' + escapeHtml(s.note) + "</div>" : "") +
          "</div>" +
          '<div class="sl-row-right">' +
          '<button type="button" class="sl-btn mini soft" data-edit-snake="' +
          escapeHtml(s.id) +
          '">' +
          SVG_ICONS.edit +
          "<span>编辑</span></button>" +
          (state.meta.snakes.length > 1
            ? '<button type="button" class="sl-btn icon-sq" data-del-snake="' +
              escapeHtml(s.id) +
              '" aria-label="删除">' +
              SVG_ICONS.trash +
              "</button>"
            : "") +
          "</div>" +
          "</div>" +
          '<div class="sl-profile-metrics">' +
          '<div class="sl-metric-box"><div class="sl-metric-val">' +
          escapeHtml(formatDaysSinceFeeding(lastFeed)) +
          '</div><div class="sl-metric-lbl">喂食节奏</div></div>' +
          '<div class="sl-metric-box"><div class="sl-metric-val">' +
          escapeHtml(lastWt ? lastWt.grams + " g" : "暂无") +
          '</div><div class="sl-metric-lbl">最新体重</div></div>' +
          '<div class="sl-metric-box"><div class="sl-metric-val">' +
          escapeHtml(lastShed ? lastShed.dateKey.slice(5) : "暂无") +
          '</div><div class="sl-metric-lbl">最近蜕皮</div></div>' +
          "</div>" +
          "</div>"
        );
      })
      .join("");

    root.innerHTML =
      '<div class="sl-card">' +
      '<div class="sl-card-head">' +
      '<div class="sl-card-title-group"><span class="sl-card-index">ARCHIVE</span><span class="sl-card-title">我的蛇档案</span></div>' +
      '<button type="button" class="sl-btn mini primary" id="sl-add-snake-btn">' +
      SVG_ICONS.plus +
      "<span>新增</span></button>" +
      "</div>" +
      "</div>" +
      cardsHtml;

    state.meta.snakes.forEach((s, idx) => {
      if (!s.avatarRef) return;
      const img = root.querySelector('img[data-profile-avatar="' + s.id + '"]');
      if (img) hydrateDirectImg(img, s.avatarRef, getSnakeDefaultAvatar(s, idx));
    });

    const addBtn = document.getElementById("sl-add-snake-btn");
    if (addBtn) addBtn.addEventListener("click", () => openSnakeModal(null));

    root.querySelectorAll("[data-edit-snake]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-edit-snake");
        openSnakeModal(id);
      });
    });

    root.querySelectorAll("[data-del-snake]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (state.meta.snakes.length <= 1) return;
        const id = btn.getAttribute("data-del-snake");
        const target = getSnakeById(id);
        const ok = await askConfirm("删除个体", "确定删除 " + (target ? target.name : "该个体") + " 的档案吗？已有随笔正文会保留。");
        if (!ok) return;
        state.meta.snakes = state.meta.snakes.filter((s) => s.id !== id);
        if (selectedSnakeId === id) selectedSnakeId = "all";
        if (weightChartSnakeId === id) {
          weightChartSnakeId = state.meta.snakes[0] ? state.meta.snakes[0].id : "";
        }
        await dbSet("meta", state.meta);
        renderHeaderAndFilter();
        renderProfileTab();
      });
    });
  }

  function clearComposeDraftPreviewUrls() {
    composeDraftMedia.forEach((m) => {
      if (m.previewUrl && m.previewUrl.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(m.previewUrl);
        } catch (_) {}
      }
    });
    composeDraftMedia = [];
  }

  function renderComposeDraftMediaGrid() {
    const grid = document.getElementById("sl-draft-media-grid");
    if (!grid) return;
    if (composeDraftMedia.length === 0) {
      grid.style.display = "none";
      grid.innerHTML = "";
      return;
    }
    grid.style.display = "grid";
    grid.innerHTML = composeDraftMedia
      .map(
        (m, idx) =>
          '<div class="sl-draft-media-item">' +
          '<img src="' +
          escapeHtml(m.previewUrl) +
          '" alt="待发画面" />' +
          (m.type === "video"
            ? '<div class="sl-video-play-badge"><span class="sl-video-play-circle" style="width:32px;height:32px;">' +
              SVG_ICONS.play +
              "</span></div>"
            : "") +
          '<button type="button" class="sl-draft-remove-btn" data-rm-draft="' +
          idx +
          '" aria-label="移除">' +
          SVG_ICONS.close +
          "</button>" +
          "</div>"
      )
      .join("");

    grid.querySelectorAll("[data-rm-draft]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-rm-draft"));
        const removed = composeDraftMedia.splice(idx, 1)[0];
        if (removed && removed.previewUrl && removed.previewUrl.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(removed.previewUrl);
          } catch (_) {}
        }
        renderComposeDraftMediaGrid();
      });
    });
  }

  function openComposeModal(presetDateKey) {
    clearComposeDraftPreviewUrls();
    renderComposeDraftMediaGrid();
    const dateInput = document.getElementById("sl-post-date-input");
    const textInput = document.getElementById("sl-post-text-input");
    if (dateInput) {
      if (presetDateKey) {
        const now = new Date();
        dateInput.value = presetDateKey + "T" + pad2(now.getHours()) + ":" + pad2(now.getMinutes());
      } else {
        dateInput.value = formatDateTimeLocalValue(new Date());
      }
    }
    if (textInput) textInput.value = "";

    const checksBox = document.getElementById("sl-compose-snake-checks");
    if (checksBox) {
      checksBox.innerHTML = state.meta.snakes
        .map((s) => {
          const checked = selectedSnakeId === "all" ? false : selectedSnakeId === s.id;
          return (
            '<label class="sl-check-pill' +
            (checked ? " is-checked" : "") +
            '">' +
            '<input type="checkbox" value="' +
            escapeHtml(s.id) +
            '"' +
            (checked ? " checked" : "") +
            " />" +
            "<span>" +
            escapeHtml(s.name) +
            "</span></label>"
          );
        })
        .join("");

      checksBox.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener("change", () => {
          const lbl = cb.closest(".sl-check-pill");
          if (lbl) lbl.classList.toggle("is-checked", cb.checked);
        });
      });
    }

    const modal = document.getElementById("sl-compose-modal");
    if (modal) modal.classList.add("visible");
  }

  function closeComposeModal() {
    clearComposeDraftPreviewUrls();
    renderComposeDraftMediaGrid();
    const modal = document.getElementById("sl-compose-modal");
    if (modal) modal.classList.remove("visible");
  }

  function openSnakeModal(snakeId) {
    editingSnakeId = snakeId;
    if (editingSnakePreviewBlob && editingSnakePreviewBlob.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(editingSnakePreviewBlob);
      } catch (_) {}
      editingSnakePreviewBlob = "";
    }
    const snake = snakeId ? getSnakeById(snakeId) : null;
    const idx = snake ? state.meta.snakes.findIndex((s) => s.id === snake.id) : state.meta.snakes.length;
    editingSnakeAvatarRef = snake ? snake.avatarRef || "" : "";

    document.getElementById("sl-snake-modal-title").textContent = snake ? "编辑档案" : "新增个体";
    document.getElementById("sl-snake-name-input").value = snake ? snake.name : "";
    document.getElementById("sl-snake-morph-input").value = snake ? snake.morph || "" : "";
    document.getElementById("sl-snake-home-input").value = snake ? snake.homeDate || formatDateKey(new Date()) : formatDateKey(new Date());
    document.getElementById("sl-snake-note-input").value = snake ? snake.note || "" : "";

    const previewImg = document.getElementById("sl-snake-avatar-preview");
    const fallback = getSnakeDefaultAvatar(snake, idx);
    hydrateDirectImg(previewImg, editingSnakeAvatarRef, fallback);

    const modal = document.getElementById("sl-snake-modal");
    if (modal) modal.classList.add("visible");
  }

  function closeSnakeModal() {
    if (editingSnakePreviewBlob && editingSnakePreviewBlob.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(editingSnakePreviewBlob);
      } catch (_) {}
      editingSnakePreviewBlob = "";
    }
    const modal = document.getElementById("sl-snake-modal");
    if (modal) modal.classList.remove("visible");
  }

  function openSettingsModal() {
    settingsOriginTheme = normalizeThemeId(state.meta.theme);
    const themeSel = document.getElementById("sl-setting-theme");
    const titleInput = document.getElementById("sl-setting-title");
    if (themeSel) themeSel.value = settingsOriginTheme;
    if (titleInput) titleInput.value = state.meta.title || "绯笺手账";
    const modal = document.getElementById("sl-settings-modal");
    if (modal) modal.classList.add("visible");
  }

  function closeSettingsModal(revertPreview) {
    const modal = document.getElementById("sl-settings-modal");
    if (modal) modal.classList.remove("visible");
    if (revertPreview) {
      state.meta.theme = settingsOriginTheme;
      renderHeaderAndFilter();
      renderActiveTab();
    }
  }

  async function openMediaViewer(mediaItem) {
    const overlay = document.getElementById("sl-viewer-overlay");
    const box = document.getElementById("sl-viewer-media-box");
    if (!overlay || !box) return;
    closeViewer();
    overlay.classList.add("is-open");
    box.innerHTML = '<div style="color:#ffffff;font-size:13px;">正在读取本机影像</div>';
    try {
      const ref = mediaItem.ref || mediaItem.thumbRef;
      const url = await resolveVaultRefTracked(ref);
      if (!overlay.classList.contains("is-open")) {
        releaseVaultRefSafe(ref);
        return;
      }
      if (!url) throw new Error("未能读取到该影像文件");
      viewerActiveVaultRef = ref;
      if (mediaItem.type === "video") {
        box.innerHTML = "";
        const v = document.createElement("video");
        v.controls = true;
        v.autoplay = true;
        v.playsInline = true;
        v.src = url;
        box.appendChild(v);
      } else {
        box.innerHTML = "";
        const img = document.createElement("img");
        img.src = url;
        img.alt = "大图预览";
        box.appendChild(img);
      }
    } catch (err) {
      box.innerHTML = '<div style="color:#ffffff;font-size:13px;">' + escapeHtml(err.message || "影像加载失败") + "</div>";
    }
  }

  function closeViewer() {
    const overlay = document.getElementById("sl-viewer-overlay");
    const box = document.getElementById("sl-viewer-media-box");
    if (box) {
      const vid = box.querySelector("video");
      if (vid) {
        try {
          vid.pause();
          vid.removeAttribute("src");
          vid.load();
        } catch (_) {}
      }
      box.innerHTML = "";
    }
    if (overlay) overlay.classList.remove("is-open");
    if (viewerActiveVaultRef) {
      releaseVaultRefSafe(viewerActiveVaultRef);
      viewerActiveVaultRef = "";
    }
  }

  function bindEventsOnce() {
    if (initializedEvents) return;
    initializedEvents = true;

    const backBtn = document.getElementById("sl-back-btn");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        onLeaveScreen();
        if (typeof window.showScreen === "function") {
          window.showScreen("home-screen");
        }
      });
    }

    const topComposeBtn = document.getElementById("sl-top-compose-btn");
    if (topComposeBtn) {
      topComposeBtn.addEventListener("click", () => openComposeModal());
    }

    const settingsBtn = document.getElementById("sl-settings-btn");
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => openSettingsModal());
    }

    const settingsThemeSel = document.getElementById("sl-setting-theme");
    if (settingsThemeSel) {
      settingsThemeSel.addEventListener("change", () => {
        state.meta.theme = normalizeThemeId(settingsThemeSel.value);
        renderHeaderAndFilter();
        renderActiveTab();
      });
    }

    const settingsCloseX = document.getElementById("sl-settings-close-x");
    const settingsCancelBtn = document.getElementById("sl-settings-cancel-btn");
    if (settingsCloseX) settingsCloseX.addEventListener("click", () => closeSettingsModal(true));
    if (settingsCancelBtn) settingsCancelBtn.addEventListener("click", () => closeSettingsModal(true));

    const settingsModalEl = document.getElementById("sl-settings-modal");
    if (settingsModalEl) {
      settingsModalEl.addEventListener("click", (ev) => {
        if (ev.target === settingsModalEl) closeSettingsModal(true);
      });
    }

    const resetCoverBtn = document.getElementById("sl-setting-reset-cover-btn");
    if (resetCoverBtn) {
      resetCoverBtn.addEventListener("click", async () => {
        const previewTheme = state.meta.theme;
        state.meta.coverRef = "";
        await dbSet("meta", Object.assign({}, state.meta, { theme: settingsOriginTheme }));
        state.meta.theme = previewTheme;
        renderHeaderAndFilter();
        await notifyMessage("提示", "已还原为当前外观默认封面");
      });
    }

    const settingsSaveBtn = document.getElementById("sl-settings-save-btn");
    if (settingsSaveBtn) {
      settingsSaveBtn.addEventListener("click", async () => {
        const nextTheme = normalizeThemeId(document.getElementById("sl-setting-theme").value);
        const nextTitle = document.getElementById("sl-setting-title").value.trim() || "绯笺手账";
        state.meta.theme = nextTheme;
        state.meta.title = nextTitle;
        settingsOriginTheme = nextTheme;
        try {
          localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
        } catch (_) {}
        await dbSet("meta", state.meta);
        closeSettingsModal(false);
        renderHeaderAndFilter();
        renderActiveTab();
      });
    }

    const nav = document.getElementById("sl-bottom-nav");
    if (nav) {
      nav.querySelectorAll("[data-sl-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nextTab = btn.getAttribute("data-sl-tab") || "space";
          if (nextTab === activeTab) return;
          activeTab = nextTab;
          const scrollEl = document.getElementById("snake-log-scroll");
          if (scrollEl) scrollEl.scrollTop = 0;
          renderActiveTab();
        });
      });
    }

    const scrollEl = document.getElementById("snake-log-scroll");
    if (scrollEl) {
      scrollEl.addEventListener(
        "scroll",
        () => {
          if (!isScreenOpen || activeTab !== "space" || isLoadingMore) return;
          const dist = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
          if (dist < 280) {
            appendNextSpaceBatch();
          }
        },
        { passive: true }
      );
    }

    const changeCoverBtn = document.getElementById("sl-change-cover-btn");
    const coverInput = document.getElementById("sl-cover-file-input");
    if (changeCoverBtn && coverInput) {
      changeCoverBtn.addEventListener("click", () => coverInput.click());
      coverInput.addEventListener("change", async () => {
        const file = coverInput.files && coverInput.files[0];
        coverInput.value = "";
        if (!file) return;
        try {
          const saved = await saveImageFileWithThumb(file, 1600, 0);
          state.meta.coverRef = saved.ref;
          await dbSet("meta", state.meta);
          renderHeaderAndFilter();
        } catch (err) {
          await notifyMessage("换图失败", err.message || "保存封面失败");
        }
      });
    }

    document.getElementById("sl-compose-close-x").addEventListener("click", closeComposeModal);
    document.getElementById("sl-compose-cancel-btn").addEventListener("click", closeComposeModal);

    const photoInput = document.getElementById("sl-photo-file-input");
    const videoInput = document.getElementById("sl-video-file-input");
    document.getElementById("sl-pick-photos-btn").addEventListener("click", () => photoInput.click());
    document.getElementById("sl-pick-videos-btn").addEventListener("click", () => videoInput.click());

    photoInput.addEventListener("change", async () => {
      const files = Array.from(photoInput.files || []);
      photoInput.value = "";
      if (!files.length) return;
      for (let i = 0; i < files.length; i++) {
        if (composeDraftMedia.length >= 9) break;
        const f = files[i];
        try {
          const saved = await saveImageFileWithThumb(f, 1440, 420);
          const previewBlob = await renderFileToResizedBlob(f, 260, 0.72);
          composeDraftMedia.push({
            type: "image",
            ref: saved.ref,
            thumbRef: saved.thumbRef,
            previewUrl: URL.createObjectURL(previewBlob),
          });
          renderComposeDraftMediaGrid();
        } catch (err) {
          await notifyMessage("上传失败", err.message || "图片保存到本机失败");
          break;
        }
      }
    });

    videoInput.addEventListener("change", async () => {
      const file = videoInput.files && videoInput.files[0];
      videoInput.value = "";
      if (!file) return;
      if (composeDraftMedia.length >= 9) {
        await notifyMessage("提示", "单条随笔最多添加 9 项画面");
        return;
      }
      const saveBtn = document.getElementById("sl-compose-save-btn");
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "处理中";
      }
      try {
        const saved = await saveVideoFileWithPoster(file);
        const posterUrl = await resolveVaultRefTracked(saved.thumbRef);
        composeDraftMedia.push({
          type: "video",
          ref: saved.ref,
          thumbRef: saved.thumbRef,
          duration: saved.duration,
          previewUrl: posterUrl || getActiveThemeConfig().emptyPlate,
        });
        renderComposeDraftMediaGrid();
      } catch (err) {
        await notifyMessage("上传失败", err.message || "视频保存到本机失败");
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = "保存";
        }
      }
    });

    document.getElementById("sl-compose-save-btn").addEventListener("click", async () => {
      const text = document.getElementById("sl-post-text-input").value.trim();
      const dtVal = document.getElementById("sl-post-date-input").value;
      const checkedSnakes = Array.from(
        document.querySelectorAll('#sl-compose-snake-checks input[type="checkbox"]:checked')
      ).map((cb) => cb.value);

      if (!text && composeDraftMedia.length === 0) {
        await notifyMessage("提示", "请写点内容或添加照片视频再保存");
        return;
      }

      const dt = dtVal ? new Date(dtVal) : new Date();
      const ts = Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime();
      const cleanMedia = composeDraftMedia.map((m) => ({
        type: m.type,
        ref: m.ref,
        thumbRef: m.thumbRef,
        duration: m.duration || 0,
      }));

      state.posts.push({
        id: uid("post"),
        text,
        media: cleanMedia,
        snakeIds: checkedSnakes,
        timestamp: ts,
        dateKey: formatDateKey(ts),
      });
      await dbSet("posts", state.posts);
      closeComposeModal();
      spaceLoadedCount = Math.max(PAGE_SIZE, spaceLoadedCount);
      renderHeaderAndFilter();
      renderActiveTab();
    });

    document.getElementById("sl-snake-close-x").addEventListener("click", closeSnakeModal);
    document.getElementById("sl-snake-cancel-btn").addEventListener("click", closeSnakeModal);

    const avatarInput = document.getElementById("sl-snake-avatar-input");
    const openAvatarPicker = () => avatarInput.click();
    document.getElementById("sl-snake-avatar-pick-btn").addEventListener("click", openAvatarPicker);
    document.getElementById("sl-snake-avatar-btn").addEventListener("click", openAvatarPicker);

    avatarInput.addEventListener("change", async () => {
      const file = avatarInput.files && avatarInput.files[0];
      avatarInput.value = "";
      if (!file) return;
      try {
        const saved = await saveImageFileWithThumb(file, 520, 0);
        editingSnakeAvatarRef = saved.ref;
        const previewBlob = await renderFileToResizedBlob(file, 260, 0.8);
        if (editingSnakePreviewBlob && editingSnakePreviewBlob.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(editingSnakePreviewBlob);
          } catch (_) {}
        }
        editingSnakePreviewBlob = URL.createObjectURL(previewBlob);
        document.getElementById("sl-snake-avatar-preview").src = editingSnakePreviewBlob;
      } catch (err) {
        await notifyMessage("头像保存失败", err.message || "无法写入本机存储");
      }
    });

    document.getElementById("sl-snake-save-btn").addEventListener("click", async () => {
      const name = document.getElementById("sl-snake-name-input").value.trim();
      const morph = document.getElementById("sl-snake-morph-input").value.trim();
      const homeDate = document.getElementById("sl-snake-home-input").value || formatDateKey(new Date());
      const note = document.getElementById("sl-snake-note-input").value.trim();
      if (!name) {
        await notifyMessage("提示", "请输入名字");
        return;
      }

      if (editingSnakeId) {
        const target = getSnakeById(editingSnakeId);
        if (target) {
          target.name = name;
          target.morph = morph;
          target.homeDate = homeDate;
          target.note = note;
          target.avatarRef = editingSnakeAvatarRef;
        }
      } else {
        const nextIdx = state.meta.snakes.length;
        state.meta.snakes.push({
          id: uid("snake"),
          name,
          morph,
          avatarRef: editingSnakeAvatarRef,
          defaultAvatar: DEFAULT_AVATARS[nextIdx % DEFAULT_AVATARS.length],
          homeDate,
          note,
        });
      }

      await dbSet("meta", state.meta);
      closeSnakeModal();
      renderHeaderAndFilter();
      renderActiveTab();
    });

    document.getElementById("sl-viewer-close-btn").addEventListener("click", closeViewer);
    document.getElementById("sl-viewer-overlay").addEventListener("click", (ev) => {
      if (ev.target && ev.target.id === "sl-viewer-overlay") closeViewer();
    });
  }

  async function openScreen() {
    isScreenOpen = true;
    spaceLoadedCount = PAGE_SIZE;
    let initTheme = "crimson";
    try {
      initTheme = normalizeThemeId(localStorage.getItem(THEME_STORAGE_KEY) || "crimson");
    } catch (_) {}
    applyThemeToDom(initTheme);
    if (typeof window.showScreen === "function") {
      window.showScreen("snake-log-screen");
    }
    bindEventsOnce();
    try {
      await loadAllData();
      renderHeaderAndFilter();
      renderActiveTab();
    } catch (err) {
      console.error("打开记录页面失败:", err);
      await notifyMessage("加载失败", err.message || "无法读取记录数据");
    }
  }

  function onLeaveScreen() {
    if (!isScreenOpen) return;
    isScreenOpen = false;
    closeComposeModal();
    closeSnakeModal();
    const settingsModal = document.getElementById("sl-settings-modal");
    if (settingsModal && settingsModal.classList.contains("visible")) {
      settingsModal.classList.remove("visible");
      state.meta.theme = settingsOriginTheme;
      applyThemeToDom(settingsOriginTheme);
    }
    releaseAllTrackedMedia();
  }

  window.SnakeLogApp = {
    openScreen,
    onLeaveScreen,
  };
})();
