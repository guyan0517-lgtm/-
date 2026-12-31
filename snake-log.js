(function () {
  "use strict";

  const DB_NAME = "EPhoneSnakeJournalDB_v1";
  const DB_VERSION = 1;
  const STORE_NAME = "kv";
  const PAGE_SIZE = 8;
  const MAX_POST_MEDIA = 20;

  const THEME_STORAGE_KEY = "sl_theme_pref_v1";
  const APPLE_REMOTE_URLS = [
    "https://iili.io/Ceme7yJ.jpg",
    "https://iili.io/C16NZzJ.png",
    "https://iili.io/CeS6ZVj.png",
    "https://iili.io/C1rL3xI.png",
    "https://iili.io/C1rLKiX.png",
    "https://iili.io/CebImSj.png",
    "https://iili.io/CeLzNta.png",
    "https://iili.io/C4GbHCB.png",
    "https://iili.io/CeuZb2f.png",
    "https://iili.io/C4MDtRa.png",
    "https://iili.io/CjO7Ndg.jpg",
    "https://iili.io/CjO6yMv.webp",
  ];

  let useRemoteAppleAssets = false;
  let appleAssetProbed = false;

  const THEME_CONFIG = {
    crimson: {
      className: "sl-theme-crimson",
      cover: "assets/serpent/crimson/hero_collage.jpg?v=461",
      emptyPlate: "assets/serpent/crimson/empty_art.jpg?v=461",
    },
    apple: {
      className: "sl-theme-apple",
      cover: "assets/serpent/apple/C16NZzJ.png?v=461",
      coverRemote: "https://iili.io/C16NZzJ.png",
      emptyPlate: "assets/serpent/apple/C4GbHCB.png?v=461",
      emptyPlateRemote: "https://iili.io/C4GbHCB.png",
    },
  };

  const DEFAULT_AVATARS = [
    "assets/serpent/avatar_01.jpg?v=459",
    "assets/serpent/avatar_02.jpg?v=459",
  ];
  const MONTH_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

  const PREY_OPTIONS = ["开口", "红皮", "粉皮", "白霜", "跳跳", "小毛", "大毛", "亚成", "成体", "大白", "其他"];
  const FEED_RESULT_OPTIONS = ["正常进食", "拒食", "少量进食", "吐食"];

  const SVG_ICONS = {
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
    edit: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>',
    play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>',
    next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>',
    feed: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21c4.5 0 8-3.2 8-7.5S16.5 6 12 6 4 9.2 4 13.5 7.5 21 12 21z"></path><path d="M12 6V3"></path></svg>',
    shed: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C7 7 5 11 5 15a7 7 0 0 0 14 0c0-4-2-8-7-13z"></path></svg>',
    weight: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 17 9 11 13 15 21 7"></polyline></svg>',
    post: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M8 9h8"></path><path d="M8 14h5"></path></svg>',
    plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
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
      title: "我的空间",
      theme: "crimson",
      coverRef: "",
      ownerAvatarRef: "",
      snakes: [],
    },
    posts: [],
    feedings: [],
    sheds: [],
    weights: [],
  };

  let composeDraftMedia = [];
  let editingPostId = null;
  let editingSnakeId = null;
  let editingSnakeAvatarRef = "";
  let editingSnakePreviewBlob = "";
  let settingsOriginTheme = "crimson";
  let mediaObserver = null;
  let activeVaultRefs = new Set();
  let viewerActiveVaultRef = "";
  let viewerMediaList = [];
  let viewerMediaIdx = 0;
  let viewerScale = 1;
  let viewerTx = 0;
  let viewerTy = 0;
  let viewerLastTapTime = 0;
  let viewerLastTapX = 0;
  let viewerLastTapY = 0;
  let viewerSingleTapTimer = null;
  let viewerLastTouchEndTime = 0;
  let viewerBlockClickUntil = 0;
  let isLoadingMore = false;
  let draftDragFromIdx = -1;
  let draftDragTimer = null;
  let draftDragStartX = 0;
  let draftDragStartY = 0;

  function normalizeThemeId(id) {
    return id === "apple" ? "apple" : "crimson";
  }

  function getActiveThemeConfig(themeOverride) {
    const id = normalizeThemeId(themeOverride || (state.meta && state.meta.theme));
    const base = THEME_CONFIG[id];
    if (id === "apple" && useRemoteAppleAssets) {
      return {
        className: base.className,
        cover: base.coverRemote,
        emptyPlate: base.emptyPlateRemote,
      };
    }
    return base;
  }

  function getThemeTargetEls() {
    return [
      document.getElementById("snake-log-screen"),
      document.getElementById("sl-compose-modal"),
      document.getElementById("sl-snake-modal"),
      document.getElementById("sl-settings-modal"),
      document.getElementById("sl-viewer-overlay"),
    ];
  }

  function applyThemeToDom(themeId) {
    const id = normalizeThemeId(themeId);
    const cfg = THEME_CONFIG[id];
    getThemeTargetEls().forEach((el) => {
      if (!el) return;
      el.classList.remove("sl-theme-crimson", "sl-theme-apple");
      el.classList.add(cfg.className);
      el.classList.toggle("sl-apple-remote", useRemoteAppleAssets);
    });
  }

  function probeAppleLocalAssetsOnce() {
    if (appleAssetProbed) return;
    appleAssetProbed = true;
    const img = new Image();
    img.onload = () => {
      useRemoteAppleAssets = false;
    };
    img.onerror = () => {
      useRemoteAppleAssets = true;
      getThemeTargetEls().forEach((el) => {
        if (el) el.classList.add("sl-apple-remote");
      });
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: "CACHE_THEME_IMAGE_URLS",
            urls: APPLE_REMOTE_URLS,
          });
        }
      } catch (_) {}
      if (isScreenOpen && normalizeThemeId(state.meta.theme) === "apple") {
        renderHeaderAndFilter();
        renderActiveTab();
      }
    };
    img.src = "assets/serpent/apple/C4MDtRa.png?v=461";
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
      if (!state.meta.title || state.meta.title === "绯笺手账") {
        state.meta.title = "我的空间";
      }
      if (typeof state.meta.ownerAvatarRef !== "string") {
        state.meta.ownerAvatarRef = "";
      }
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
        title: "我的空间",
        theme: normalizeThemeId(pref),
        coverRef: "",
        ownerAvatarRef: "",
        snakes: [
          {
            id: "snake_1",
            name: "小一",
            morph: "",
            avatarRef: "",
            defaultAvatar: DEFAULT_AVATARS[0],
            homeDate: todayStr,
            note: "",
          },
          {
            id: "snake_2",
            name: "小二",
            morph: "",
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

  async function readFileToArrayBufferSafe(file) {
    if (!file) throw new Error("未选择有效文件");
    if (typeof file.arrayBuffer === "function") {
      try {
        const ab = await file.arrayBuffer();
        if (ab && ab.byteLength > 0) return ab;
      } catch (_) {}
    }
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result && reader.result.byteLength > 0) resolve(reader.result);
        else reject(new Error("所选文件内容为空"));
      };
      reader.onerror = () => reject(reader.error || new Error("读取文件权限失败，请重新选择"));
      reader.readAsArrayBuffer(file);
    });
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

  async function renderBlobToResizedBlob(blob, maxEdge, quality) {
    const tempUrl = URL.createObjectURL(blob);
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
      let outBlob = null;
      try {
        outBlob = await canvasToBlobAsync(canvas, "image/webp", quality);
        if (!outBlob || outBlob.type !== "image/webp") {
          outBlob = await canvasToBlobAsync(canvas, "image/jpeg", quality);
        }
      } catch (_) {
        outBlob = await canvasToBlobAsync(canvas, "image/jpeg", quality);
      }
      canvas.width = 0;
      canvas.height = 0;
      return outBlob;
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  async function saveImageBlobWithThumb(safeBlob, fileName, fullMaxEdge, thumbMaxEdge) {
    if (typeof window.storeLocalMediaBlobInVault !== "function") {
      throw new Error("本机媒体写入接口未就绪");
    }
    const safeName = fileName || "photo.webp";
    const fullBlob = await renderBlobToResizedBlob(safeBlob, fullMaxEdge || 1440, 0.84);
    const fullRef = await window.storeLocalMediaBlobInVault(fullBlob, "img", safeName, true);
    if (!thumbMaxEdge) {
      return { ref: fullRef, thumbRef: fullRef };
    }
    const thumbBlob = await renderBlobToResizedBlob(safeBlob, thumbMaxEdge, 0.76);
    const thumbRef = await window.storeLocalMediaBlobInVault(thumbBlob, "img", "thumb_" + safeName, true);
    return { ref: fullRef, thumbRef: thumbRef };
  }

  async function captureVideoPosterBlob(safeBlob) {
    const tempUrl = URL.createObjectURL(safeBlob);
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

  async function saveVideoBytesWithPoster(rawBytes, mimeType, fileName) {
    if (typeof window.storeLocalMediaBlobInVault !== "function") {
      throw new Error("本机视频写入接口未就绪");
    }
    const videoRef = await window.storeLocalMediaBlobInVault(rawBytes, "vid", fileName || "clip.mp4", true);
    let posterRef = "";
    let duration = 0;
    let previewUrl = "";
    try {
      const safeBlob = new Blob([rawBytes], { type: mimeType || "video/mp4" });
      const res = await captureVideoPosterBlob(safeBlob);
      duration = Math.round(res.duration || 0);
      if (res.posterBlob) {
        posterRef = await window.storeLocalMediaBlobInVault(res.posterBlob, "img", "vposter.webp", true);
        previewUrl = URL.createObjectURL(res.posterBlob);
      }
    } catch (posterErr) {
      console.warn("视频缩略图截取失败，已保留原视频:", posterErr);
    }
    return { ref: videoRef, thumbRef: posterRef, duration, previewUrl };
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

    const ownerAvatarImg = document.getElementById("sl-owner-avatar-img");
    hydrateDirectImg(ownerAvatarImg, state.meta.ownerAvatarRef, DEFAULT_AVATARS[0]);

    const titleEl = document.getElementById("sl-journal-title");
    if (titleEl) titleEl.textContent = state.meta.title || "我的空间";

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
    const timeStr = formatReadableTime(post.timestamp);
    const media = Array.isArray(post.media) ? post.media : [];
    const displayMedia = media.slice(0, 9);
    const extraCount = media.length > 9 ? media.length - 9 : 0;
    const colCls =
      displayMedia.length === 1
        ? "cols-1"
        : displayMedia.length === 2 || displayMedia.length === 4
          ? "cols-2"
          : "cols-3";

    let mediaHtml = "";
    if (displayMedia.length > 0) {
      const tiles = displayMedia
        .map((m, idx) => {
          const thumbRef = m.thumbRef || (m.type === "video" ? "" : m.ref) || "";
          const isVideo = m.type === "video";
          const imgTag = thumbRef.startsWith("vault://")
            ? '<img data-vault-ref="' + escapeHtml(thumbRef) + '" data-loaded="0" alt="画面" />'
            : thumbRef
              ? '<img src="' + escapeHtml(thumbRef) + '" data-loaded="1" alt="画面" />'
              : '<div style="width:100%;height:100%;background:#1e1e1e;"></div>';
          const videoOverlay = isVideo
            ? '<div class="sl-video-play-badge"><span class="sl-video-play-circle">' +
              SVG_ICONS.play +
              "</span></div>" +
              (m.duration ? '<span class="sl-video-duration-tag">' + escapeHtml(formatDuration(m.duration)) + "</span>" : "")
            : "";
          const moreMask =
            extraCount > 0 && idx === 8
              ? '<div class="sl-media-more-mask">+' + extraCount + "</div>"
              : "";
          return (
            '<div class="sl-media-tile" data-open-media-idx="' +
            idx +
            '">' +
            imgTag +
            videoOverlay +
            moreMask +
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

    const bubbleTitle = state.meta.title || "我的空间";
    const bubbleAvatarFallback = DEFAULT_AVATARS[0];
    const bubbleAvatarRef = state.meta.ownerAvatarRef;

    const card = document.createElement("article");
    card.className = "sl-post-card";
    card.setAttribute("data-post-id", post.id);
    card.innerHTML =
      '<div class="sl-post-apple-avatar"><img data-apple-post-avatar="1" src="' +
      escapeHtml(bubbleAvatarFallback) +
      '" alt="头像" /></div>' +
      '<div class="sl-post-apple-cap" aria-hidden="true"></div>' +
      '<div class="sl-post-head">' +
      '<div class="sl-post-meta">' +
      '<div class="sl-post-title-line">' +
      escapeHtml(bubbleTitle) +
      "</div>" +
      '<div class="sl-post-time-line">' +
      escapeHtml(timeStr) +
      "</div>" +
      "</div>" +
      '<button type="button" class="sl-post-edit-btn" data-edit-post="' +
      escapeHtml(post.id) +
      '" title="编辑" aria-label="编辑">' +
      SVG_ICONS.edit +
      "</button>" +
      "</div>" +
      '<div class="sl-post-body-wrap">' +
      (post.text ? '<div class="sl-post-text">' + escapeHtml(post.text) + "</div>" : "") +
      mediaHtml +
      (tagsHtml
        ? '<div class="sl-post-footer"><div class="sl-tag-list">' + tagsHtml + "</div></div>"
        : "") +
      "</div>" +
      '<div class="sl-post-ornament" aria-hidden="true"></div>';

    const appleAvatarImg = card.querySelector('img[data-apple-post-avatar="1"]');
    if (appleAvatarImg && bubbleAvatarRef) {
      hydrateDirectImg(appleAvatarImg, bubbleAvatarRef, bubbleAvatarFallback);
    }

    state.meta.snakes.forEach((s, idx) => {
      if (!s.avatarRef) return;
      card.querySelectorAll('img[data-tag-avatar="' + s.id + '"]').forEach((imgEl) => {
        hydrateDirectImg(imgEl, s.avatarRef, getSnakeDefaultAvatar(s, idx));
      });
    });

    card.querySelectorAll("[data-open-media-idx]").forEach((tile) => {
      tile.addEventListener("click", () => {
        const idx = Number(tile.getAttribute("data-open-media-idx")) || 0;
        if (media.length > 0) openMediaViewer(media, idx);
      });
    });

    const editBtn = card.querySelector("[data-edit-post]");
    if (editBtn) {
      editBtn.addEventListener("click", () => {
        openComposeModal(null, post.id);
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
        '" alt="空页" />' +
        '<div class="sl-empty-title">暂无记录</div>' +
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
          escapeHtml((sn ? sn.name : "个体") + " · 蜕皮") +
          "</div>" +
          '<div class="sl-row-sub">' +
          escapeHtml(s.note || dk) +
          "</div>" +
          "</div>" +
          '<div class="sl-row-right"><span class="sl-badge-soft">蜕皮</span></div>' +
          "</div>"
      );
    });

    const card = document.createElement("div");
    card.className = "sl-card";
    card.innerHTML =
      '<div class="sl-card-head">' +
      '<div class="sl-card-title-group"><span class="sl-card-title">' +
      escapeHtml(dk) +
      "</span></div>" +
      '<button type="button" class="sl-btn mini soft" id="sl-cal-add-post-btn">补录</button>' +
      "</div>" +
      (items.length > 0
        ? '<div class="sl-list">' + items.join("") + "</div>"
        : dayPosts.length === 0
        ? '<div class="sl-load-hint" style="padding: 12px 0;">暂无记录</div>'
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
          '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">喂食登记</span></div></div>' +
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
          '<div class="sl-field"><label class="sl-label" for="sl-feed-amount">数量克重</label><input type="text" id="sl-feed-amount" class="sl-input" maxlength="20" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-feed-time">喂食时间</label><input type="datetime-local" id="sl-feed-time" class="sl-input" value="' +
          nowVal +
          '" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-feed-note">备注</label><input type="text" id="sl-feed-note" class="sl-input" maxlength="80" /></div>' +
          "</div>" +
          '<button type="button" class="sl-btn primary" id="sl-save-feed-btn" style="width:100%;">保存</button>' +
          "</div>"
        : '<div class="sl-card">' +
          '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">蜕皮</span></div></div>' +
          '<div class="sl-form-grid">' +
          '<div class="sl-field"><label class="sl-label" for="sl-shed-snake">个体</label><select id="sl-shed-snake" class="sl-select">' +
          snakeOptions +
          "</select></div>" +
          '<div class="sl-field"><label class="sl-label" for="sl-shed-date">日期</label><input type="date" id="sl-shed-date" class="sl-input" value="' +
          todayVal +
          '" /></div>' +
          '<div class="sl-field is-full"><label class="sl-label" for="sl-shed-note">备注</label><input type="text" id="sl-shed-note" class="sl-input" maxlength="80" /></div>' +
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
        '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">喂食明细</span></div><span class="sl-load-hint">' +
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
            escapeHtml((sn ? sn.name : "个体") + " · 蜕皮") +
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
        '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">蜕皮明细</span></div><span class="sl-load-hint">' +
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
          status: "蜕皮",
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
      '<div class="sl-card-title-group"><span class="sl-card-title">' +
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
        : '<div class="sl-load-hint" style="padding:36px 0;">暂无数据</div>') +
      "</div>" +
      "</div>" +
      '<div class="sl-card">' +
      '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">称重登记</span></div></div>' +
      '<div class="sl-form-grid">' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-snake">个体</label><select id="sl-weight-snake" class="sl-select">' +
      snakeOptions +
      "</select></div>" +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-grams">克重</label><input type="number" step="0.1" min="0" id="sl-weight-grams" class="sl-input" /></div>' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-date">日期</label><input type="date" id="sl-weight-date" class="sl-input" value="' +
      formatDateKey(new Date()) +
      '" /></div>' +
      '<div class="sl-field"><label class="sl-label" for="sl-weight-note">备注</label><input type="text" id="sl-weight-note" class="sl-input" maxlength="40" /></div>' +
      "</div>" +
      '<button type="button" class="sl-btn primary" id="sl-save-weight-btn" style="width:100%;">保存</button>' +
      "</div>" +
      '<div class="sl-card">' +
      '<div class="sl-card-head"><div class="sl-card-title-group"><span class="sl-card-title">体重明细</span></div><span class="sl-load-hint">' +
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
          escapeHtml((s.morph && s.morph !== "待补充品种" ? s.morph + " · " : "") + togetherText) +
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
      '<div class="sl-card-title-group"><span class="sl-card-title">我的蛇档案</span></div>' +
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

  function resetDraftDragState() {
    if (draftDragTimer) {
      clearTimeout(draftDragTimer);
      draftDragTimer = null;
    }
    draftDragFromIdx = -1;
    const grid = document.getElementById("sl-draft-media-grid");
    if (grid) {
      grid.querySelectorAll(".is-dragging, .is-drag-target").forEach((el) => {
        el.classList.remove("is-dragging", "is-drag-target");
      });
    }
  }

  function clearComposeDraftPreviewUrls() {
    resetDraftDragState();
    composeDraftMedia.forEach((m) => {
      if (m.previewUrl && m.previewUrl.startsWith("blob:") && m.ownsPreviewBlob) {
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

    const tilesHtml = composeDraftMedia
      .map((m, idx) => {
        const imgTag = m.previewUrl
          ? '<img src="' + escapeHtml(m.previewUrl) + '" alt="画面" draggable="false" />'
          : m.thumbRef && m.thumbRef.startsWith("vault://")
            ? '<img data-draft-thumb="' + idx + '" alt="画面" draggable="false" />'
            : '<div style="width:100%;height:100%;background:#1e1e1e;"></div>';
        return (
          '<div class="sl-draft-media-item' +
          (draftDragFromIdx === idx ? " is-dragging" : "") +
          '" data-draft-idx="' +
          idx +
          '">' +
          imgTag +
          (m.type === "video"
            ? '<span class="sl-draft-video-mark">' + SVG_ICONS.play + "</span>"
            : "") +
          '<button type="button" class="sl-draft-remove-btn" data-rm-draft="' +
          idx +
          '" aria-label="移除">' +
          SVG_ICONS.close +
          "</button>" +
          "</div>"
        );
      })
      .join("");

    const addTileHtml =
      composeDraftMedia.length < MAX_POST_MEDIA
        ? '<button type="button" class="sl-draft-add-tile" id="sl-draft-add-btn" aria-label="打开相册">' +
          SVG_ICONS.plus +
          "<span>" +
          composeDraftMedia.length +
          "/" +
          MAX_POST_MEDIA +
          "</span></button>"
        : "";

    grid.innerHTML = tilesHtml + addTileHtml;

    composeDraftMedia.forEach((m, idx) => {
      if (!m.previewUrl && m.thumbRef && m.thumbRef.startsWith("vault://")) {
        const img = grid.querySelector('img[data-draft-thumb="' + idx + '"]');
        if (img) {
          resolveVaultRefTracked(m.thumbRef)
            .then((url) => {
              if (url && document.body.contains(img)) {
                m.previewUrl = url;
                img.src = url;
              }
            })
            .catch(() => {});
        }
      }
    });

    const addBtn = document.getElementById("sl-draft-add-btn");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        const saveBtn = document.getElementById("sl-compose-save-btn");
        if (saveBtn && saveBtn.disabled) return;
        const remaining = Math.max(1, MAX_POST_MEDIA - composeDraftMedia.length);
        if (window.EPhoneNativeBridge && typeof window.EPhoneNativeBridge.armNextVisualMediaPicker === "function") {
          try {
            window.EPhoneNativeBridge.armNextVisualMediaPicker(remaining);
          } catch (_) {}
        }
        const input = document.getElementById("sl-media-file-input");
        if (input) input.click();
      });
    }

    grid.querySelectorAll("[data-rm-draft]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        resetDraftDragState();
        const idx = Number(btn.getAttribute("data-rm-draft"));
        const removed = composeDraftMedia.splice(idx, 1)[0];
        if (removed && removed.previewUrl && removed.previewUrl.startsWith("blob:") && removed.ownsPreviewBlob) {
          try {
            URL.revokeObjectURL(removed.previewUrl);
          } catch (_) {}
        }
        renderComposeDraftMediaGrid();
      });
    });
  }

  function openComposeModal(presetDateKey, postIdToEdit) {
    clearComposeDraftPreviewUrls();
    editingPostId = postIdToEdit || null;
    const existingPost = editingPostId ? state.posts.find((p) => p.id === editingPostId) || null : null;

    const modalTitle = document.getElementById("sl-compose-modal-title");
    if (modalTitle) modalTitle.textContent = existingPost ? "编辑随笔" : "发布随笔";

    const delBtn = document.getElementById("sl-compose-delete-btn");
    const footerEl = document.getElementById("sl-compose-footer");
    if (delBtn) delBtn.style.display = existingPost ? "" : "none";
    if (footerEl) footerEl.classList.toggle("has-delete", Boolean(existingPost));

    const dateInput = document.getElementById("sl-post-date-input");
    const textInput = document.getElementById("sl-post-text-input");
    if (existingPost) {
      if (dateInput) dateInput.value = formatDateTimeLocalValue(new Date(existingPost.timestamp));
      if (textInput) textInput.value = existingPost.text || "";
      const existingMedia = Array.isArray(existingPost.media) ? existingPost.media : [];
      composeDraftMedia = existingMedia.map((m) => ({
        type: m.type || "image",
        ref: m.ref || "",
        thumbRef: m.thumbRef || (m.type === "video" ? "" : m.ref) || "",
        duration: m.duration || 0,
        previewUrl: "",
        ownsPreviewBlob: false,
      }));
    } else {
      if (dateInput) {
        if (presetDateKey) {
          const now = new Date();
          dateInput.value = presetDateKey + "T" + pad2(now.getHours()) + ":" + pad2(now.getMinutes());
        } else {
          dateInput.value = formatDateTimeLocalValue(new Date());
        }
      }
      if (textInput) textInput.value = "";
    }

    renderComposeDraftMediaGrid();

    const selectedSet = existingPost
      ? new Set(Array.isArray(existingPost.snakeIds) ? existingPost.snakeIds : [])
      : new Set(selectedSnakeId === "all" ? [] : [selectedSnakeId]);

    const checksBox = document.getElementById("sl-compose-snake-checks");
    if (checksBox) {
      checksBox.innerHTML = state.meta.snakes
        .map((s) => {
          const checked = selectedSet.has(s.id);
          return (
            '<label class="sl-check-chip' +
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
          const lbl = cb.closest(".sl-check-chip");
          if (lbl) lbl.classList.toggle("is-checked", cb.checked);
        });
      });
    }

    const modal = document.getElementById("sl-compose-modal");
    if (modal) modal.classList.add("visible");
  }

  function closeComposeModal() {
    editingPostId = null;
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
    if (titleInput) titleInput.value = state.meta.title || "我的空间";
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

  function getViewerActiveImg() {
    const box = document.getElementById("sl-viewer-media-box");
    return box ? box.querySelector("img") : null;
  }

  function applyViewerTransform(imgEl, animate) {
    const img = imgEl || getViewerActiveImg();
    if (!img) return;
    if (viewerScale <= 1.01) {
      viewerScale = 1;
      viewerTx = 0;
      viewerTy = 0;
    } else {
      const vw = window.innerWidth || 360;
      const vh = window.innerHeight || 640;
      const baseW = img.offsetWidth || vw;
      const baseH = img.offsetHeight || vh;
      const maxX = Math.max(0, (baseW * viewerScale - vw) / 2);
      const maxY = Math.max(0, (baseH * viewerScale - vh) / 2);
      if (viewerTx > maxX) viewerTx = maxX;
      if (viewerTx < -maxX) viewerTx = -maxX;
      if (viewerTy > maxY) viewerTy = maxY;
      if (viewerTy < -maxY) viewerTy = -maxY;
    }
    img.style.transition = animate ? "transform 0.2s ease" : "none";
    img.style.transform =
      "translate3d(" + viewerTx.toFixed(1) + "px, " + viewerTy.toFixed(1) + "px, 0) scale(" + viewerScale.toFixed(3) + ")";
  }

  function resetViewerZoom(animate) {
    if (viewerSingleTapTimer) {
      clearTimeout(viewerSingleTapTimer);
      viewerSingleTapTimer = null;
    }
    viewerScale = 1;
    viewerTx = 0;
    viewerTy = 0;
    applyViewerTransform(null, Boolean(animate));
  }

  function toggleViewerZoomAt(clientX, clientY) {
    const img = getViewerActiveImg();
    if (!img) return;
    if (viewerScale > 1.05) {
      resetViewerZoom(true);
      return;
    }
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const targetScale = 2.5;
    const relX = clientX - vw / 2;
    const relY = clientY - vh / 2;
    viewerTx = relX - relX * targetScale;
    viewerTy = relY - relY * targetScale;
    viewerScale = targetScale;
    applyViewerTransform(img, true);
  }

  async function renderViewerAtCurrentIndex() {
    const overlay = document.getElementById("sl-viewer-overlay");
    const box = document.getElementById("sl-viewer-media-box");
    const counter = document.getElementById("sl-viewer-counter");
    const prevBtn = document.getElementById("sl-viewer-prev-btn");
    const nextBtn = document.getElementById("sl-viewer-next-btn");
    if (!overlay || !box || !viewerMediaList.length) return;

    resetViewerZoom(false);
    const total = viewerMediaList.length;
    viewerMediaIdx = ((viewerMediaIdx % total) + total) % total;
    const mediaItem = viewerMediaList[viewerMediaIdx];

    if (counter) {
      counter.textContent = total > 1 ? viewerMediaIdx + 1 + " / " + total : "";
      counter.style.display = total > 1 ? "" : "none";
    }
    if (prevBtn) prevBtn.classList.toggle("is-visible", total > 1);
    if (nextBtn) nextBtn.classList.toggle("is-visible", total > 1);

    const oldVid = box.querySelector("video");
    if (oldVid) {
      try {
        oldVid.pause();
        oldVid.removeAttribute("src");
        oldVid.load();
      } catch (_) {}
    }
    if (viewerActiveVaultRef) {
      releaseVaultRefSafe(viewerActiveVaultRef);
      viewerActiveVaultRef = "";
    }

    box.innerHTML = '<div style="color:var(--sl-ink-soft, #5c5856);font-size:13px;">正在读取</div>';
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
        v.setAttribute("playsinline", "");
        v.setAttribute("webkit-playsinline", "");
        v.src = url;
        box.appendChild(v);
      } else {
        box.innerHTML = "";
        const img = document.createElement("img");
        img.src = url;
        img.alt = "大图";
        img.draggable = false;
        box.appendChild(img);
        applyViewerTransform(img, false);
      }
    } catch (err) {
      box.innerHTML =
        '<div style="color:var(--sl-ink, #2b2928);font-size:13px;">' + escapeHtml(err.message || "加载失败") + "</div>";
    }
  }

  async function openMediaViewer(mediaOrList, startIdx) {
    const overlay = document.getElementById("sl-viewer-overlay");
    if (!overlay) return;
    closeViewer();
    viewerMediaList = Array.isArray(mediaOrList) ? mediaOrList.slice() : mediaOrList ? [mediaOrList] : [];
    if (!viewerMediaList.length) return;
    viewerMediaIdx = Number(startIdx) || 0;
    applyThemeToDom(state.meta.theme);
    overlay.classList.add("is-open");
    if (typeof window.pushMobileBackGuard === "function") {
      try {
        window.pushMobileBackGuard("sl-viewer");
      } catch (_) {}
    }
    await renderViewerAtCurrentIndex();
  }

  function closeViewer() {
    resetViewerZoom(false);
    const overlay = document.getElementById("sl-viewer-overlay");
    const wasOpen = Boolean(overlay && overlay.classList.contains("is-open"));
    if (wasOpen) {
      viewerBlockClickUntil = Date.now() + 450;
    }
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
    viewerMediaList = [];
    viewerMediaIdx = 0;
  }

  function bindEventsOnce() {
    if (initializedEvents) return;
    initializedEvents = true;

    document.addEventListener(
      "click",
      (ev) => {
        if (Date.now() < viewerBlockClickUntil) {
          ev.preventDefault();
          ev.stopPropagation();
          if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
        }
      },
      true
    );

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

    const settingsSaveBtn = document.getElementById("sl-settings-save-btn");
    if (settingsSaveBtn) {
      settingsSaveBtn.addEventListener("click", async () => {
        const nextTheme = normalizeThemeId(document.getElementById("sl-setting-theme").value);
        const nextTitle = document.getElementById("sl-setting-title").value.trim() || "我的空间";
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

    // 点击封面直接更换背景
    const coverWrap = document.getElementById("sl-cover-media-wrap");
    const coverInput = document.getElementById("sl-cover-file-input");
    if (coverWrap && coverInput) {
      coverWrap.addEventListener("click", (ev) => {
        if (ev.target === coverInput) return;
        coverInput.click();
      });
      coverInput.addEventListener("change", async () => {
        const file = coverInput.files && coverInput.files[0];
        if (!file) return;
        try {
          const ab = await readFileToArrayBufferSafe(file);
          const safeBlob = new Blob([ab], { type: file.type || "image/jpeg" });
          const saved = await saveImageBlobWithThumb(safeBlob, file.name, 1600, 0);
          state.meta.coverRef = saved.ref;
          await dbSet("meta", state.meta);
          renderHeaderAndFilter();
        } catch (err) {
          await notifyMessage("换图失败", err.message || "保存背景失败");
        } finally {
          coverInput.value = "";
        }
      });
    }

    // 点击左侧我的头像直接更换个人头像
    const ownerAvatarBtn = document.getElementById("sl-owner-avatar-btn");
    const ownerAvatarInput = document.getElementById("sl-owner-avatar-input");
    if (ownerAvatarBtn && ownerAvatarInput) {
      ownerAvatarBtn.addEventListener("click", () => ownerAvatarInput.click());
      ownerAvatarInput.addEventListener("change", async () => {
        const file = ownerAvatarInput.files && ownerAvatarInput.files[0];
        if (!file) return;
        try {
          const ab = await readFileToArrayBufferSafe(file);
          const safeBlob = new Blob([ab], { type: file.type || "image/jpeg" });
          const saved = await saveImageBlobWithThumb(safeBlob, file.name, 520, 0);
          state.meta.ownerAvatarRef = saved.ref;
          await dbSet("meta", state.meta);
          renderHeaderAndFilter();
          if (activeTab === "space" || activeTab === "calendar") renderActiveTab();
        } catch (err) {
          await notifyMessage("换图失败", err.message || "保存头像失败");
        } finally {
          ownerAvatarInput.value = "";
        }
      });
    }

    document.getElementById("sl-compose-close-x").addEventListener("click", closeComposeModal);
    document.getElementById("sl-compose-cancel-btn").addEventListener("click", closeComposeModal);

    // 持久化在容器与窗口上的长按拖拽换位，重绘宫格不中断触摸手势
    const draftGrid = document.getElementById("sl-draft-media-grid");
    if (draftGrid) {
      draftGrid.addEventListener("contextmenu", (ev) => {
        if (ev.target && ev.target.closest(".sl-draft-media-item")) {
          ev.preventDefault();
        }
      });
      draftGrid.addEventListener("pointerdown", (ev) => {
        const tile = ev.target && ev.target.closest ? ev.target.closest(".sl-draft-media-item") : null;
        if (!tile || (ev.target && ev.target.closest && ev.target.closest("[data-rm-draft]"))) return;
        const idx = Number(tile.getAttribute("data-draft-idx"));
        if (Number.isNaN(idx) || idx < 0 || idx >= composeDraftMedia.length) return;
        resetDraftDragState();
        draftDragStartX = ev.clientX;
        draftDragStartY = ev.clientY;
        draftDragTimer = setTimeout(() => {
          draftDragTimer = null;
          draftDragFromIdx = idx;
          const curTile = draftGrid.querySelector('.sl-draft-media-item[data-draft-idx="' + idx + '"]');
          if (curTile) curTile.classList.add("is-dragging");
          try {
            if (navigator.vibrate) navigator.vibrate(15);
          } catch (_) {}
        }, 230);
      });
      draftGrid.addEventListener(
        "touchmove",
        (ev) => {
          if (draftDragFromIdx >= 0) {
            ev.preventDefault();
          }
        },
        { passive: false }
      );
      window.addEventListener("pointermove", (ev) => {
        if (draftDragFromIdx < 0) {
          if (
            draftDragTimer &&
            (Math.abs(ev.clientX - draftDragStartX) > 10 || Math.abs(ev.clientY - draftDragStartY) > 10)
          ) {
            clearTimeout(draftDragTimer);
            draftDragTimer = null;
          }
          return;
        }
        const overEl = document.elementFromPoint(ev.clientX, ev.clientY);
        const targetTile = overEl && overEl.closest ? overEl.closest("#sl-draft-media-grid .sl-draft-media-item") : null;
        draftGrid.querySelectorAll(".is-drag-target").forEach((el) => el.classList.remove("is-drag-target"));
        if (targetTile) {
          const toIdx = Number(targetTile.getAttribute("data-draft-idx"));
          if (!Number.isNaN(toIdx) && toIdx !== draftDragFromIdx && toIdx >= 0 && toIdx < composeDraftMedia.length) {
            const moved = composeDraftMedia.splice(draftDragFromIdx, 1)[0];
            composeDraftMedia.splice(toIdx, 0, moved);
            draftDragFromIdx = toIdx;
            renderComposeDraftMediaGrid();
          } else if (toIdx !== draftDragFromIdx) {
            targetTile.classList.add("is-drag-target");
          }
        }
      });
      window.addEventListener("pointerup", () => {
        if (draftDragTimer || draftDragFromIdx >= 0) resetDraftDragState();
      });
      window.addEventListener("pointercancel", () => {
        if (draftDragTimer || draftDragFromIdx >= 0) resetDraftDragState();
      });
    }

    // 统一相册入口同时选择照片和视频，单条最多 20 项，先安全读入内存字节防安卓权限失效
    let isPickingMedia = false;
    const handlePickedMediaFiles = async (inputEl) => {
      if (!inputEl || isPickingMedia) return;
      const files = Array.from(inputEl.files || []);
      if (!files.length) return;
      isPickingMedia = true;
      const saveBtn = document.getElementById("sl-compose-save-btn");
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "处理中";
      }
      try {
        for (let i = 0; i < files.length; i++) {
          const composeModal = document.getElementById("sl-compose-modal");
          if (composeModal && !composeModal.classList.contains("visible")) {
            break;
          }
          if (composeDraftMedia.length >= MAX_POST_MEDIA) {
            await notifyMessage("提示", "单条随笔最多添加 " + MAX_POST_MEDIA + " 项");
            break;
          }
          const f = files[i];
          const isVideo =
            (f.type && f.type.startsWith("video/")) ||
            /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(f.name || "");
          try {
            const ab = await readFileToArrayBufferSafe(f);
            const bytes = new Uint8Array(ab);
            if (isVideo) {
              const saved = await saveVideoBytesWithPoster(bytes, f.type || "video/mp4", f.name);
              const modalNow = document.getElementById("sl-compose-modal");
              if (modalNow && !modalNow.classList.contains("visible")) break;
              composeDraftMedia.push({
                type: "video",
                ref: saved.ref,
                thumbRef: saved.thumbRef,
                duration: saved.duration,
                previewUrl: saved.previewUrl || "",
                ownsPreviewBlob: Boolean(saved.previewUrl && saved.previewUrl.startsWith("blob:")),
              });
            } else {
              const safeBlob = new Blob([bytes], { type: f.type || "image/jpeg" });
              const saved = await saveImageBlobWithThumb(safeBlob, f.name, 1440, 420);
              const previewBlob = await renderBlobToResizedBlob(safeBlob, 260, 0.74);
              const modalNow = document.getElementById("sl-compose-modal");
              if (modalNow && !modalNow.classList.contains("visible")) break;
              composeDraftMedia.push({
                type: "image",
                ref: saved.ref,
                thumbRef: saved.thumbRef,
                duration: 0,
                previewUrl: URL.createObjectURL(previewBlob),
                ownsPreviewBlob: true,
              });
            }
            renderComposeDraftMediaGrid();
          } catch (err) {
            await notifyMessage("上传失败", err.message || "保存到本机失败");
            break;
          }
        }
      } finally {
        isPickingMedia = false;
        inputEl.value = "";
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = "保存";
        }
      }
    };

    const mediaInput = document.getElementById("sl-media-file-input");
    if (mediaInput) {
      mediaInput.addEventListener("change", () => handlePickedMediaFiles(mediaInput));
    }

    const composeDeleteBtn = document.getElementById("sl-compose-delete-btn");
    if (composeDeleteBtn) {
      composeDeleteBtn.addEventListener("click", async () => {
        if (!editingPostId) return;
        const ok = await askConfirm("删除随笔", "确定删除这条随笔记录吗？");
        if (!ok) return;
        const targetId = editingPostId;
        state.posts = state.posts.filter((p) => p.id !== targetId);
        await dbSet("posts", state.posts);
        closeComposeModal();
        renderHeaderAndFilter();
        renderActiveTab();
      });
    }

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
        thumbRef: m.thumbRef || "",
        duration: m.duration || 0,
      }));

      if (editingPostId) {
        const target = state.posts.find((p) => p.id === editingPostId);
        if (target) {
          target.text = text;
          target.media = cleanMedia;
          target.snakeIds = checkedSnakes;
          target.timestamp = ts;
          target.dateKey = formatDateKey(ts);
        }
      } else {
        state.posts.push({
          id: uid("post"),
          text,
          media: cleanMedia,
          snakeIds: checkedSnakes,
          timestamp: ts,
          dateKey: formatDateKey(ts),
        });
      }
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
      if (!file) return;
      try {
        const ab = await readFileToArrayBufferSafe(file);
        const safeBlob = new Blob([ab], { type: file.type || "image/jpeg" });
        const saved = await saveImageBlobWithThumb(safeBlob, file.name, 520, 0);
        editingSnakeAvatarRef = saved.ref;
        const previewBlob = await renderBlobToResizedBlob(safeBlob, 260, 0.8);
        if (editingSnakePreviewBlob && editingSnakePreviewBlob.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(editingSnakePreviewBlob);
          } catch (_) {}
        }
        editingSnakePreviewBlob = URL.createObjectURL(previewBlob);
        document.getElementById("sl-snake-avatar-preview").src = editingSnakePreviewBlob;
      } catch (err) {
        await notifyMessage("头像保存失败", err.message || "无法写入本机存储");
      } finally {
        avatarInput.value = "";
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

    const viewerOverlay = document.getElementById("sl-viewer-overlay");
    const viewerBox = document.getElementById("sl-viewer-media-box");
    const viewerPrevBtn = document.getElementById("sl-viewer-prev-btn");
    const viewerNextBtn = document.getElementById("sl-viewer-next-btn");
    if (viewerPrevBtn) {
      viewerPrevBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (viewerMediaList.length > 1) {
          viewerMediaIdx -= 1;
          renderViewerAtCurrentIndex();
        }
      });
    }
    if (viewerNextBtn) {
      viewerNextBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (viewerMediaList.length > 1) {
          viewerMediaIdx += 1;
          renderViewerAtCurrentIndex();
        }
      });
    }
    if (viewerOverlay) {
      const vGesture = {
        mode: "none",
        startX: 0,
        startY: 0,
        startTx: 0,
        startTy: 0,
        startDist: 0,
        startScale: 1,
        startMidX: 0,
        startMidY: 0,
        moved: false,
      };
      const vMouse = {
        active: false,
        startX: 0,
        startY: 0,
        startTx: 0,
        startTy: 0,
        moved: false,
      };

      const isViewerControlTarget = (target) => {
        if (!target || !target.closest) return false;
        return Boolean(target.closest("button") || target.closest("video"));
      };

      viewerOverlay.addEventListener(
        "touchstart",
        (ev) => {
          if (isViewerControlTarget(ev.target)) {
            vGesture.mode = "none";
            return;
          }
          const img = getViewerActiveImg();
          if (ev.touches.length === 2 && img) {
            ev.preventDefault();
            if (viewerSingleTapTimer) {
              clearTimeout(viewerSingleTapTimer);
              viewerSingleTapTimer = null;
            }
            const t0 = ev.touches[0];
            const t1 = ev.touches[1];
            const vw = window.innerWidth || 360;
            const vh = window.innerHeight || 640;
            vGesture.mode = "pinch";
            vGesture.moved = true;
            vGesture.startDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) || 1;
            vGesture.startScale = viewerScale;
            vGesture.startTx = viewerTx;
            vGesture.startTy = viewerTy;
            vGesture.startMidX = (t0.clientX + t1.clientX) / 2 - vw / 2;
            vGesture.startMidY = (t0.clientY + t1.clientY) / 2 - vh / 2;
            return;
          }
          if (ev.touches.length === 1) {
            const t = ev.touches[0];
            vGesture.startX = t.clientX;
            vGesture.startY = t.clientY;
            vGesture.startTx = viewerTx;
            vGesture.startTy = viewerTy;
            vGesture.moved = false;
            vGesture.mode = img && viewerScale > 1.02 ? "pan" : "swipe";
          }
        },
        { passive: false }
      );

      viewerOverlay.addEventListener(
        "touchmove",
        (ev) => {
          if (vGesture.mode === "none") return;
          const img = getViewerActiveImg();
          if (vGesture.mode === "pinch" && ev.touches.length === 2 && img) {
            ev.preventDefault();
            const t0 = ev.touches[0];
            const t1 = ev.touches[1];
            const vw = window.innerWidth || 360;
            const vh = window.innerHeight || 640;
            const curDist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            const curMidX = (t0.clientX + t1.clientX) / 2 - vw / 2;
            const curMidY = (t0.clientY + t1.clientY) / 2 - vh / 2;
            const nextScale = Math.max(1, Math.min(4, vGesture.startScale * (curDist / Math.max(10, vGesture.startDist))));
            viewerTx = curMidX - ((vGesture.startMidX - vGesture.startTx) / vGesture.startScale) * nextScale;
            viewerTy = curMidY - ((vGesture.startMidY - vGesture.startTy) / vGesture.startScale) * nextScale;
            viewerScale = nextScale;
            applyViewerTransform(img, false);
            return;
          }
          if (vGesture.mode === "pan" && ev.touches.length === 1 && img) {
            ev.preventDefault();
            const t = ev.touches[0];
            const dx = t.clientX - vGesture.startX;
            const dy = t.clientY - vGesture.startY;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) vGesture.moved = true;
            viewerTx = vGesture.startTx + dx;
            viewerTy = vGesture.startTy + dy;
            applyViewerTransform(img, false);
            return;
          }
          if (vGesture.mode === "swipe" && ev.touches.length === 1) {
            const t = ev.touches[0];
            const dx = t.clientX - vGesture.startX;
            const dy = t.clientY - vGesture.startY;
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) vGesture.moved = true;
            if (img && viewerMediaList.length > 1 && Math.abs(dx) > Math.abs(dy)) {
              ev.preventDefault();
              img.style.transition = "none";
              img.style.transform = "translate3d(" + (dx * 0.35).toFixed(1) + "px, 0, 0) scale(1)";
            }
          }
        },
        { passive: false }
      );

      viewerOverlay.addEventListener(
        "touchend",
        (ev) => {
          viewerLastTouchEndTime = Date.now();
          const img = getViewerActiveImg();
          if (vGesture.mode === "pinch") {
            if (ev.touches.length === 1 && img && viewerScale > 1.02) {
              vGesture.mode = "pan";
              vGesture.startX = ev.touches[0].clientX;
              vGesture.startY = ev.touches[0].clientY;
              vGesture.startTx = viewerTx;
              vGesture.startTy = viewerTy;
              vGesture.moved = true;
              return;
            }
            if (viewerScale <= 1.02) resetViewerZoom(true);
            vGesture.mode = "none";
            return;
          }

          if (vGesture.mode === "pan") {
            if (!vGesture.moved && ev.changedTouches && ev.changedTouches[0]) {
              const t = ev.changedTouches[0];
              if (ev.target === viewerOverlay || ev.target === viewerBox) {
                if (ev.cancelable) ev.preventDefault();
                ev.stopPropagation();
                vGesture.mode = "none";
                closeViewer();
                return;
              }
              if (img) {
                const now = Date.now();
                const isDoubleTap =
                  now - viewerLastTapTime < 280 &&
                  Math.hypot(t.clientX - viewerLastTapX, t.clientY - viewerLastTapY) < 38;
                if (isDoubleTap) {
                  viewerLastTapTime = 0;
                  toggleViewerZoomAt(t.clientX, t.clientY);
                } else {
                  viewerLastTapTime = now;
                  viewerLastTapX = t.clientX;
                  viewerLastTapY = t.clientY;
                }
              }
            }
            vGesture.mode = "none";
            return;
          }

          if (vGesture.mode === "swipe") {
            vGesture.mode = "none";
            const t = ev.changedTouches && ev.changedTouches[0];
            if (!t) return;
            const dx = t.clientX - vGesture.startX;
            const dy = t.clientY - vGesture.startY;
            if (vGesture.moved) {
              if (Math.abs(dy) > 65 && Math.abs(dy) > Math.abs(dx) * 1.35) {
                if (ev.cancelable) ev.preventDefault();
                ev.stopPropagation();
                closeViewer();
                return;
              }
              if (viewerMediaList.length > 1 && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                viewerMediaIdx += dx < 0 ? 1 : -1;
                renderViewerAtCurrentIndex();
              } else if (img) {
                applyViewerTransform(img, true);
              }
              return;
            }
            if (isViewerControlTarget(ev.target)) return;
            if (ev.target === viewerOverlay || ev.target === viewerBox) {
              if (ev.cancelable) ev.preventDefault();
              ev.stopPropagation();
              if (viewerSingleTapTimer) {
                clearTimeout(viewerSingleTapTimer);
                viewerSingleTapTimer = null;
              }
              closeViewer();
              return;
            }
            const now = Date.now();
            const isDoubleTap =
              img &&
              now - viewerLastTapTime < 280 &&
              Math.hypot(t.clientX - viewerLastTapX, t.clientY - viewerLastTapY) < 38;
            if (isDoubleTap) {
              viewerLastTapTime = 0;
              if (viewerSingleTapTimer) {
                clearTimeout(viewerSingleTapTimer);
                viewerSingleTapTimer = null;
              }
              toggleViewerZoomAt(t.clientX, t.clientY);
              return;
            }
            viewerLastTapTime = now;
            viewerLastTapX = t.clientX;
            viewerLastTapY = t.clientY;
            if (viewerSingleTapTimer) clearTimeout(viewerSingleTapTimer);
            viewerSingleTapTimer = setTimeout(() => {
              viewerSingleTapTimer = null;
              if (viewerScale <= 1.02) closeViewer();
            }, 250);
          }
        },
        { passive: false }
      );

      viewerOverlay.addEventListener(
        "touchcancel",
        () => {
          vGesture.mode = "none";
          if (viewerScale <= 1.02) resetViewerZoom(true);
        },
        { passive: true }
      );

      viewerOverlay.addEventListener(
        "wheel",
        (ev) => {
          const img = getViewerActiveImg();
          if (!img) return;
          ev.preventDefault();
          const factor = ev.deltaY < 0 ? 1.18 : 0.85;
          const nextScale = Math.max(1, Math.min(4, viewerScale * factor));
          if (nextScale <= 1.01) {
            resetViewerZoom(false);
          } else {
            const vw = window.innerWidth || 360;
            const vh = window.innerHeight || 640;
            const relX = ev.clientX - vw / 2;
            const relY = ev.clientY - vh / 2;
            viewerTx = relX - ((relX - viewerTx) / viewerScale) * nextScale;
            viewerTy = relY - ((relY - viewerTy) / viewerScale) * nextScale;
            viewerScale = nextScale;
            applyViewerTransform(img, false);
          }
        },
        { passive: false }
      );

      viewerOverlay.addEventListener("mousedown", (ev) => {
        if (ev.button !== 0 || isViewerControlTarget(ev.target)) return;
        const img = getViewerActiveImg();
        if (!img || viewerScale <= 1.02) return;
        ev.preventDefault();
        vMouse.active = true;
        vMouse.moved = false;
        vMouse.startX = ev.clientX;
        vMouse.startY = ev.clientY;
        vMouse.startTx = viewerTx;
        vMouse.startTy = viewerTy;
      });

      window.addEventListener("mousemove", (ev) => {
        if (!vMouse.active) return;
        const img = getViewerActiveImg();
        if (!img) return;
        const dx = ev.clientX - vMouse.startX;
        const dy = ev.clientY - vMouse.startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) vMouse.moved = true;
        viewerTx = vMouse.startTx + dx;
        viewerTy = vMouse.startTy + dy;
        applyViewerTransform(img, false);
      });

      window.addEventListener("mouseup", () => {
        if (vMouse.active) {
          vMouse.active = false;
          setTimeout(() => {
            vMouse.moved = false;
          }, 40);
        }
      });

      viewerOverlay.addEventListener("dblclick", (ev) => {
        if (Date.now() - viewerLastTouchEndTime < 500) return;
        if (isViewerControlTarget(ev.target)) return;
        const img = getViewerActiveImg();
        if (!img) return;
        ev.preventDefault();
        if (viewerSingleTapTimer) {
          clearTimeout(viewerSingleTapTimer);
          viewerSingleTapTimer = null;
        }
        toggleViewerZoomAt(ev.clientX, ev.clientY);
      });

      viewerOverlay.addEventListener("click", (ev) => {
        if (isViewerControlTarget(ev.target)) return;
        if (Date.now() - viewerLastTouchEndTime < 500) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        if (vMouse.moved) return;
        if (ev.target === viewerOverlay || ev.target === viewerBox) {
          ev.preventDefault();
          ev.stopPropagation();
          closeViewer();
          return;
        }
        const img = getViewerActiveImg();
        if (img && ev.target === img && viewerScale <= 1.02) {
          ev.preventDefault();
          ev.stopPropagation();
          if (viewerSingleTapTimer) clearTimeout(viewerSingleTapTimer);
          viewerSingleTapTimer = setTimeout(() => {
            viewerSingleTapTimer = null;
            if (viewerScale <= 1.02) closeViewer();
          }, 250);
        }
      });
    }
  }

  async function openScreen() {
    isScreenOpen = true;
    spaceLoadedCount = PAGE_SIZE;
    probeAppleLocalAssetsOnce();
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
    closeViewer();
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
    closeViewer,
  };
})();
