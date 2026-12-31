/* 密友与联机群聊专属独立模块 */

(function () {
  const CLOUD_MQTT_BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt"
  ];
  const TOPIC_PREFIX = "tukey_ephone_peer_v2/";

  const MIC_BTN_SVG = `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display: block !important; width: 22px !important; height: 22px !important; color: var(--text-primary) !important; stroke: currentColor !important;">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
      <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
      <line x1="12" y1="19" x2="12" y2="23"></line>
      <line x1="8" y1="23" x2="16" y2="23"></line>
    </svg>
  `;

  const PeerManager = {
    ws: null,
    mqttClient: null,
    mqttClients: [],
    bc: null,
    myPeerCode: null,
    tabId: null,
    reconnectTimer: null,
    pollTimer: null,
    heartbeatTimer: null,
    outboxTimer: null,
    noticeTimer: null,
    peerLastSeen: {},
    seenEventIds: new Set(),
    pendingIncomingQueue: [],
    isFlushingQueue: false,
    mediaRecorder: null,
    recordedChunks: [],
    recordStartTime: 0,
    recordTimerInterval: null,
    recordedDataUrl: "",
    recordedDuration: 0,
    isRecording: false,
    currentPlayingAudio: null,
    currentPlayingBubble: null,

    getDeviceClientSuffix: function () {
      if (!this._tabClientSuffix) {
        let devId = localStorage.getItem("tukey_mqtt_device_id");
        if (!devId) {
          devId = Math.random().toString(36).slice(2, 7);
          localStorage.setItem("tukey_mqtt_device_id", devId);
        }
        this._tabClientSuffix = devId + "_" + Math.random().toString(36).slice(2, 6);
      }
      return this._tabClientSuffix;
    },

    generateRandomCode: function () {
      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let part1 = "";
      let part2 = "";
      for (let i = 0; i < 4; i++) {
        part1 += chars.charAt(Math.floor(Math.random() * chars.length));
        part2 += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return "TK-" + part1 + "-" + part2;
    },

    getOrCreateMyPeerCode: function () {
      if (this.myPeerCode && !this._generatedBeforeDbReady) {
        return this.myPeerCode;
      }

      try {
        sessionStorage.removeItem("tukey_tab_peer_code");
      } catch (e) {}

      let savedCode = localStorage.getItem("tukey_my_peer_code");
      if (
        window.state &&
        window.state.globalSettings &&
        window.state.globalSettings.myPeerCode
      ) {
        const gsCode = this.normalizePeerCode(window.state.globalSettings.myPeerCode);
        if (gsCode && (!savedCode || this._generatedBeforeDbReady)) {
          savedCode = gsCode;
          localStorage.setItem("tukey_my_peer_code", savedCode);
          this._generatedBeforeDbReady = false;
        }
      }
      if (!savedCode && window.state && window.state.chats) {
        for (const c of Object.values(window.state.chats)) {
          if (c && c.myPeerCode) {
            const cCode = this.normalizePeerCode(c.myPeerCode);
            if (cCode) {
              savedCode = cCode;
              localStorage.setItem("tukey_my_peer_code", savedCode);
              this._generatedBeforeDbReady = false;
              break;
            }
          }
        }
      }

      if (savedCode) {
        this.myPeerCode = savedCode;
        return savedCode;
      }

      if (this.myPeerCode) {
        return this.myPeerCode;
      }

      const newCode = this.generateRandomCode();
      this.myPeerCode = newCode;
      if (this.isAppDbReady()) {
        localStorage.setItem("tukey_my_peer_code", newCode);
        this._generatedBeforeDbReady = false;
      } else {
        this._generatedBeforeDbReady = true;
      }
      return newCode;
    },

    getDeletedPeerCodes: function () {
      try {
        const raw = localStorage.getItem("tukey_deleted_peer_codes");
        if (!raw) return [];
        const arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr : [];
      } catch (e) {
        return [];
      }
    },

    isPeerDeletedByUser: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return false;
      const list = this.getDeletedPeerCodes();
      return list.includes(norm) || list.includes(peerCode);
    },

    markPeerDeletedByUser: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      try {
        const list = this.getDeletedPeerCodes();
        if (!list.includes(norm)) {
          list.push(norm);
        }
        if (peerCode !== norm && !list.includes(peerCode)) {
          list.push(peerCode);
        }
        localStorage.setItem("tukey_deleted_peer_codes", JSON.stringify(list));

        const backup = this.getSavedFriendsBackup();
        if (backup[norm] || backup[peerCode]) {
          delete backup[norm];
          delete backup[peerCode];
          localStorage.setItem("tukey_peer_friends_backup", JSON.stringify(backup));
        }

        const outMap = this.getOutgoingRequests();
        if (outMap[norm] || outMap[peerCode]) {
          delete outMap[norm];
          delete outMap[peerCode];
          const myCode = this.getOrCreateMyPeerCode();
          localStorage.setItem("tukey_peer_out_reqs_" + myCode, JSON.stringify(outMap));
        }

        const inList = this.getIncomingRequests();
        const filteredIn = inList.filter((r) => r && this.normalizePeerCode(r.fromCode) !== norm);
        if (filteredIn.length !== inList.length) {
          this.saveIncomingRequests(filteredIn);
        }
      } catch (e) {}
    },

    unmarkPeerDeletedByUser: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      try {
        const list = this.getDeletedPeerCodes().filter((c) => c !== norm && c !== peerCode);
        localStorage.setItem("tukey_deleted_peer_codes", JSON.stringify(list));
      } catch (e) {}
    },

    notifyAndRemovePeerFriend: async function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      this.markPeerDeletedByUser(norm);
      if (norm !== myCode) {
        const rmPayload = {
          type: "friend_remove",
          eventId: "evt_rm_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),
          fromCode: myCode,
          toCode: norm,
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(norm, rmPayload, "/api/peer/send", false);
      }
      await this.persistPeerIdentityToGlobalSettings();
    },

    receiveFriendRemove: async function (data) {
      const fromCode = this.normalizePeerCode(data && (data.fromCode || data.peerCode));
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (!fromCode || fromCode === myCode) return;

      this.markPeerDeletedByUser(fromCode);
      const peerChat = await this.findPeerChatByCodeAsync(fromCode);
      if (peerChat) {
        if (window.state && window.state.chats) {
          delete window.state.chats[peerChat.id];
          delete window.state.chats[String(peerChat.id)];
        }
        if (window.state && String(window.state.activeChatId) === String(peerChat.id)) {
          window.state.activeChatId = null;
          if (typeof window.showScreen === "function") {
            window.showScreen("chat-list-screen");
          }
        }
        if (window.db && window.db.chats) {
          try {
            await window.db.chats.delete(peerChat.id);
          } catch (e) {}
        }
      }
      await this.persistPeerIdentityToGlobalSettings();
      await this.refreshAppChatAndContactsUI();
    },

    persistPeerIdentityToGlobalSettings: async function () {
      try {
        const myCode = this.getOrCreateMyPeerCode();
        if (window.state && window.state.globalSettings) {
          window.state.globalSettings.myPeerCode = myCode;
          window.state.globalSettings.peerFriendsBackup = this.getSavedFriendsBackup();
          window.state.globalSettings.deletedPeerCodes = this.getDeletedPeerCodes();
        }
        if (window.db && window.db.globalSettings) {
          const existingDbSettings = await window.db.globalSettings.get("main");
          const mainSettings =
            (existingDbSettings && typeof existingDbSettings === "object" ? existingDbSettings : null) ||
            (window.state && window.state.globalSettings && typeof window.state.globalSettings === "object"
              ? Object.assign({ id: "main" }, window.state.globalSettings)
              : { id: "main" });
          if (
            window.state &&
            window.state.globalSettings &&
            window.state.globalSettings.widgetData &&
            (!mainSettings.widgetData || Object.keys(mainSettings.widgetData).length === 0)
          ) {
            mainSettings.widgetData = window.state.globalSettings.widgetData;
          }
          mainSettings.id = "main";
          mainSettings.myPeerCode = myCode;
          mainSettings.peerFriendsBackup = this.getSavedFriendsBackup();
          mainSettings.deletedPeerCodes = this.getDeletedPeerCodes();
          await window.db.globalSettings.put(mainSettings);
        }
      } catch (e) {}
    },

    getSavedFriendsBackup: function () {
      try {
        const raw = localStorage.getItem("tukey_peer_friends_backup");
        if (!raw) return {};
        const map = JSON.parse(raw);
        return map && typeof map === "object" ? map : {};
      } catch (e) {
        return {};
      }
    },

    saveFriendToBackup: function (chat) {
      if (!chat || chat.roleType !== "peer" || chat.isGroup || !chat.peerCode) return;
      try {
        const map = this.getSavedFriendsBackup();
        const prev = map[chat.peerCode] || {};
        const isGenericName = (n) => !n || n === "我" || n === "密友" || n === "你的昵称" || n === "点击修改昵称";
        const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
        const isRealAva = (a) =>
          Boolean(
            a &&
              typeof a === "string" &&
              !a.startsWith("blob:") &&
              !a.startsWith("data:image/gif;base64,R0lGODlhAQAB") &&
              !a.startsWith("data:image/svg+xml") &&
              !a.includes("lucide:user") &&
              a !== defaultAva &&
              a !== "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg" &&
              a !== "https://i.postimg.cc/qRqpK5kP/anime-avatar.jpg" &&
              a !== "https://i.postimg.cc/y8xWzCqj/anime-boy.jpg"
          );
        const curName = !isGenericName(chat.name) ? chat.name : (!isGenericName(prev.name) ? prev.name : (chat.name || prev.name || "密友"));
        const rawRemark = chat.settings && chat.settings.remarkName;
        const hasCustomRemark = Boolean(chat.settings && chat.settings.hasCustomRemark && rawRemark && !isGenericName(rawRemark) && rawRemark.trim() !== curName);
        const curRemark = hasCustomRemark ? rawRemark.trim() : "";
        const rawAva = chat.settings && chat.settings.aiAvatar;
        const curAva = isRealAva(rawAva) ? rawAva : (isRealAva(prev.avatar) ? prev.avatar : (rawAva || prev.avatar || ""));
        const rawFrame = chat.settings && chat.settings.aiAvatarFrame;
        const cleanFrame = rawFrame && typeof rawFrame === "string" && !rawFrame.startsWith("blob:") ? rawFrame : "";
        map[chat.peerCode] = {
          peerCode: chat.peerCode,
          name: curName,
          remarkName: curRemark,
          hasCustomRemark: hasCustomRemark,
          avatar: curAva,
          avatarFrame: cleanFrame || prev.avatarFrame || "",
          groupId: chat.groupId || prev.groupId || null
        };
        localStorage.setItem("tukey_peer_friends_backup", JSON.stringify(map));
      } catch (e) {}
    },

    loadSeenEventIds: function () {
      const myCode = this.getOrCreateMyPeerCode();
      try {
        const raw = localStorage.getItem("tukey_peer_seen_evts_" + myCode);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) {
            arr.forEach((id) => this.seenEventIds.add(id));
          }
        }
      } catch (e) {}
    },

    persistSeenEventIds: function () {
      const myCode = this.getOrCreateMyPeerCode();
      try {
        const arr = Array.from(this.seenEventIds).slice(-800);
        localStorage.setItem("tukey_peer_seen_evts_" + myCode, JSON.stringify(arr));
      } catch (e) {}
    },

    markEventIdSeen: function (eventId, skipPersist) {
      if (!eventId) return;
      this.seenEventIds.add(eventId);
      if (skipPersist) return;
      this.persistSeenEventIds();
    },

    getOutboxQueue: function () {
      const myCode = this.getOrCreateMyPeerCode();
      try {
        const raw = localStorage.getItem("tukey_peer_outbox_" + myCode);
        if (!raw) return [];
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
      } catch (e) {
        return [];
      }
    },

    saveOutboxQueue: function (list) {
      const myCode = this.getOrCreateMyPeerCode();
      const trimmed = (list || []).slice(-120);
      try {
        localStorage.setItem("tukey_peer_outbox_" + myCode, JSON.stringify(trimmed));
      } catch (e) {}
      if (trimmed.length > 0) {
        if (!this.outboxTimer) {
          this.outboxTimer = setInterval(() => {
            this.retryOutboxPackets();
          }, 5000);
        }
      } else if (this.outboxTimer) {
        clearInterval(this.outboxTimer);
        this.outboxTimer = null;
      }
    },

    publishRetainedMailboxForTarget: function (targetCode, specificClient) {
      const normTarget = this.normalizePeerCode(targetCode);
      if (!normTarget) return;
      const clients = specificClient ? [specificClient] : this.mqttClients || [];
      if (clients.length === 0) return;

      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const list = this.getOutboxQueue();
      const targetItems = [];
      let totalLen = 0;
      const candidates = list.filter(
        (item) => item && this.normalizePeerCode(item.targetCode) === normTarget && item.payload
      );
      for (let i = candidates.length - 1; i >= 0 && targetItems.length < 6; i--) {
        const p = candidates[i].payload;
        try {
          const s = JSON.stringify(p);
          if (s.length <= 14000 && totalLen + s.length <= 48000) {
            targetItems.unshift(p);
            totalLen += s.length;
          }
        } catch (e) {}
      }

      const topic = TOPIC_PREFIX + "mailbox/" + normTarget + "/" + myCode;
      const pktStr =
        targetItems.length > 0
          ? JSON.stringify({
              type: "mailbox_bundle",
              fromCode: myCode,
              toCode: normTarget,
              events: targetItems,
              timestamp: Date.now()
            })
          : "";

      clients.forEach((c) => {
        if (c && c.connected) {
          try {
            c.publish(topic, pktStr, { qos: 0, retain: true });
          } catch (e) {}
        }
      });
    },

    publishAllRetainedMailboxes: function (specificClient) {
      const list = this.getOutboxQueue();
      const targets = new Set();
      list.forEach((item) => {
        if (item && item.targetCode) targets.add(this.normalizePeerCode(item.targetCode));
      });
      targets.forEach((targetCode) => {
        this.publishRetainedMailboxForTarget(targetCode, specificClient);
      });
    },

    addToOutboxQueue: function (targetCode, payload, apiPath) {
      const normTarget = this.normalizePeerCode(targetCode);
      if (!normTarget || !payload || !payload.eventId) return;
      try {
        const serializedLen = JSON.stringify(payload).length;
        if (serializedLen > 120000) {
          return;
        }
      } catch (e) {
        return;
      }
      let list = this.getOutboxQueue();
      if (list.some((item) => item && item.eventId === payload.eventId)) return;
      if (payload.type === "group_member_update" && payload.groupId) {
        list = list.filter(
          (item) =>
            !(
              item &&
              this.normalizePeerCode(item.targetCode) === normTarget &&
              item.payload &&
              item.payload.type === "group_member_update" &&
              String(item.payload.groupId) === String(payload.groupId)
            )
        );
      } else if (payload.type === "profile_update") {
        list = list.filter(
          (item) =>
            !(
              item &&
              this.normalizePeerCode(item.targetCode) === normTarget &&
              item.payload &&
              item.payload.type === "profile_update"
            )
        );
      } else if (payload.type === "tavern_game_sync") {
        list = list.filter(
          (item) =>
            !(
              item &&
              this.normalizePeerCode(item.targetCode) === normTarget &&
              item.payload &&
              item.payload.type === "tavern_game_sync" &&
              String(item.payload.groupId || "") === String(payload.groupId || "")
            )
        );
      }
      list.push({
        eventId: payload.eventId,
        targetCode: normTarget,
        payload: payload,
        apiPath: apiPath || "/api/peer/send",
        createdAt: Date.now(),
        lastTriedAt: Date.now()
      });
      this.saveOutboxQueue(list);
      this.publishRetainedMailboxForTarget(normTarget);
    },

    removeFromOutboxQueue: function (eventId) {
      if (!eventId) return;
      const list = this.getOutboxQueue();
      const removedTargets = new Set();
      const next = list.filter((item) => {
        if (item && item.eventId === eventId) {
          if (item.targetCode) removedTargets.add(this.normalizePeerCode(item.targetCode));
          return false;
        }
        return true;
      });
      if (next.length !== list.length) {
        this.saveOutboxQueue(next);
        removedTargets.forEach((tCode) => {
          this.publishRetainedMailboxForTarget(tCode);
        });
      }
    },

    retryOutboxPackets: function (specificTargetCode) {
      const list = this.getOutboxQueue();
      if (list.length === 0) {
        if (this.outboxTimer) {
          clearInterval(this.outboxTimer);
          this.outboxTimer = null;
        }
        return;
      }
      const now = Date.now();
      let changed = false;
      const remaining = [];

      for (const item of list) {
        if (!item || !item.eventId || !item.payload) continue;
        if (now - (item.createdAt || 0) > 7 * 24 * 3600 * 1000) {
          changed = true;
          continue;
        }
        const shouldSend =
          (specificTargetCode && item.targetCode === specificTargetCode) ||
          now - (item.lastTriedAt || 0) >= 4500;
        if (shouldSend) {
          item.lastTriedAt = now;
          changed = true;
          this.transmitPacketRaw(item.targetCode, item.payload, item.apiPath || "/api/peer/send", false);
        }
        remaining.push(item);
      }

      if (changed) {
        this.saveOutboxQueue(remaining);
      }
    },

    ackEventsToServer: function (eventIds) {
      if (!Array.isArray(eventIds) || eventIds.length === 0) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(JSON.stringify({ type: "ack", peerCode: myCode, eventIds: eventIds }));
        } catch (e) {}
      }
      if (!this.hasBackendRelayServer()) return;
      fetch(this.getApiUrl("/api/peer/ack"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peerCode: myCode, eventIds: eventIds })
      }).catch(() => {});
    },

    sendPeerAck: function (toCode, ackEventId) {
      if (!toCode || !ackEventId) return;
      if (!this._recentAckSentMap) {
        this._recentAckSentMap = new Map();
      }
      const dedupKey = String(toCode) + "|" + String(ackEventId);
      const now = Date.now();
      const prevTs = this._recentAckSentMap.get(dedupKey);
      if (prevTs && now - prevTs < 5000) return;
      this._recentAckSentMap.set(dedupKey, now);
      if (this._recentAckSentMap.size > 400) {
        const firstKey = this._recentAckSentMap.keys().next().value;
        if (firstKey !== undefined) this._recentAckSentMap.delete(firstKey);
      }
      const myCode = this.getOrCreateMyPeerCode();
      const ackPacket = {
        type: "peer_ack",
        eventId: "ack_" + ackEventId + "_" + myCode,
        ackEventId: ackEventId,
        fromCode: myCode,
        toCode: toCode,
        timestamp: now
      };
      this.transmitPacketRaw(toCode, ackPacket, "/api/peer/send", false);
    },

    isPlaceholderAvatar: function (ava) {
      if (!ava || typeof ava !== "string") return true;
      const s = ava.trim();
      if (!s) return true;
      if (s.startsWith("blob:")) return true;
      if (s.startsWith("data:image/gif;base64,R0lGODlhAQAB")) return true;
      if (s.startsWith("data:image/svg+xml")) return true;
      if (s.includes("lucide:user")) return true;
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
      if (
        s === defaultAva ||
        s === "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg" ||
        s === window.defaultGroupMemberAvatar ||
        s === window.defaultMyGroupAvatar ||
        s === window.defaultGroupAvatar ||
        s === "https://api.iconify.design/lucide:user.svg?color=%23888888" ||
        s === "https://i.postimg.cc/cLPP10Vm/4.jpg" ||
        s === "https://i.postimg.cc/G25t1278/20240613112641.jpg" ||
        s === "https://i.postimg.cc/qRqpK5kP/anime-avatar.jpg" ||
        s === "https://i.postimg.cc/y8xWzCqj/anime-boy.jpg" ||
        s === "https://i.postimg.cc/T1GyPB3K/default-group-avatar.jpg"
      ) {
        return true;
      }
      return false;
    },

    isGenericPeerName: function (n) {
      if (!n || typeof n !== "string") return true;
      const t = n.trim();
      if (!t) return true;
      return ["我", "密友", "未知成员", "你的昵称", "点击修改昵称", "成员", "玩家", "User", "user"].includes(t);
    },

    getMyProfile: function () {
      const profileAvatarEl = document.getElementById("profile-avatar-img");
      const profileNameEl = document.getElementById("profile-username");
      const profileFrameEl = document.getElementById("profile-avatar-frame");
      const defaultAva =
        window.defaultAvatar ||
        "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";

      let name = "我";
      let avatar = defaultAva;
      let myAvatarFrame = "";

      if (window.state && window.state.globalSettings) {
        const gs = window.state.globalSettings;
        if (gs.widgetData) {
          if (gs.widgetData["profile-username"] && !this.isGenericPeerName(gs.widgetData["profile-username"])) {
            name = gs.widgetData["profile-username"].trim();
          }
          if (gs.widgetData["profile-avatar-img"] && !this.isPlaceholderAvatar(gs.widgetData["profile-avatar-img"])) {
            avatar = gs.widgetData["profile-avatar-img"];
          }
        }
        if (gs.homeAvatarFrame && typeof gs.homeAvatarFrame === "string" && !gs.homeAvatarFrame.startsWith("blob:")) {
          myAvatarFrame = gs.homeAvatarFrame;
        }
      }

      if (
        profileNameEl &&
        profileNameEl.textContent &&
        !this.isGenericPeerName(profileNameEl.textContent)
      ) {
        name = profileNameEl.textContent.trim();
      }
      if (profileAvatarEl && profileAvatarEl.src) {
        const vRef = profileAvatarEl.getAttribute("data-vault-ref") || (window.blobUrlToVaultRefMap && window.blobUrlToVaultRefMap.get(profileAvatarEl.src));
        if (vRef && vRef.startsWith("vault://")) {
          avatar = vRef;
        } else if (
          !profileAvatarEl.hasAttribute("data-vault-pending") &&
          profileAvatarEl.getAttribute("data-avatar-fallback-active") !== "1" &&
          !this.isPlaceholderAvatar(profileAvatarEl.src)
        ) {
          avatar = profileAvatarEl.src;
        }
      }
      if (profileFrameEl && profileFrameEl.style.display !== "none") {
        const rawFrameAttr = profileFrameEl.getAttribute("src") || "";
        const fVaultRef =
          profileFrameEl.getAttribute("data-vault-ref") ||
          (window.blobUrlToVaultRefMap && (window.blobUrlToVaultRefMap.get(rawFrameAttr) || window.blobUrlToVaultRefMap.get(profileFrameEl.src)));
        if (fVaultRef && fVaultRef.startsWith("vault://")) {
          myAvatarFrame = fVaultRef;
        } else if (
          rawFrameAttr &&
          !profileFrameEl.hasAttribute("data-vault-pending") &&
          !rawFrameAttr.startsWith("blob:") &&
          !rawFrameAttr.startsWith("data:image/gif;base64,R0lGODlhAQAB")
        ) {
          myAvatarFrame = rawFrameAttr;
        }
      }

      return { name, avatar, myAvatarFrame };
    },

    resolveBestMyName: function (chat) {
      if (chat && chat.settings) {
        if (chat.isGroup && chat.settings.myNickname && !this.isGenericPeerName(chat.settings.myNickname)) {
          return chat.settings.myNickname.trim();
        }
        if (chat.settings.myName && !this.isGenericPeerName(chat.settings.myName)) {
          return chat.settings.myName.trim();
        }
      }
      const mp = this.getMyProfile();
      if (mp.name && !this.isGenericPeerName(mp.name)) {
        return mp.name;
      }
      return (chat && chat.settings && (chat.isGroup ? (chat.settings.myNickname || chat.settings.myName) : chat.settings.myName)) || mp.name || "我";
    },

    resolveBestMyAvatar: function (chat) {
      if (chat && chat.settings && chat.settings.myAvatar && !this.isPlaceholderAvatar(chat.settings.myAvatar)) {
        return chat.settings.myAvatar;
      }
      const mp = this.getMyProfile();
      if (mp.avatar && !this.isPlaceholderAvatar(mp.avatar)) {
        return mp.avatar;
      }
      return (chat && chat.settings && chat.settings.myAvatar) || mp.avatar || window.defaultMyGroupAvatar || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
    },

    resolvePeerDisplayInfo: function (peerCode, incomingName, incomingAvatar, existingMember) {
      const normCode = this.normalizePeerCode(peerCode);
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";

      let pChat = null;
      if (normCode && window.state && window.state.chats) {
        for (const c of Object.values(window.state.chats)) {
          if (c && c.roleType === "peer" && !c.isGroup && this.normalizePeerCode(c.peerCode) === normCode) {
            pChat = c;
            break;
          }
        }
      }
      const backupMap = this.getSavedFriendsBackup();
      const backupInfo = normCode ? (backupMap[normCode] || backupMap[peerCode]) : null;
      const outMap = this.getOutgoingRequests();
      const outInfo = normCode ? (outMap[normCode] || outMap[peerCode]) : null;
      const inList = this.getIncomingRequests();
      const inInfo = normCode ? inList.find((r) => r && this.normalizePeerCode(r.fromCode) === normCode) : null;

      let bestName = "";
      const nameCandidates = [
        !this.isGenericPeerName(incomingName) ? incomingName : "",
        existingMember && !this.isGenericPeerName(existingMember.groupNickname) ? existingMember.groupNickname : "",
        existingMember && !this.isGenericPeerName(existingMember.originalName) ? existingMember.originalName : "",
        pChat && !this.isGenericPeerName(pChat.name) ? pChat.name : "",
        backupInfo && !this.isGenericPeerName(backupInfo.name) ? backupInfo.name : "",
        inInfo && !this.isGenericPeerName(inInfo.fromName) ? inInfo.fromName : "",
        outInfo && !this.isGenericPeerName(outInfo.remarkName) ? outInfo.remarkName : ""
      ];
      for (const cand of nameCandidates) {
        if (cand && typeof cand === "string" && cand.trim()) {
          bestName = cand.trim();
          break;
        }
      }
      if (!bestName) {
        bestName = (pChat && pChat.name) || (backupInfo && backupInfo.name) || "密友";
        if (bestName === "我") bestName = "密友";
      }

      let bestAvatar = "";
      const avaCandidates = [
        !this.isPlaceholderAvatar(incomingAvatar) ? incomingAvatar : "",
        existingMember && !this.isPlaceholderAvatar(existingMember.avatar) ? existingMember.avatar : "",
        pChat && pChat.settings && !this.isPlaceholderAvatar(pChat.settings.aiAvatar) ? pChat.settings.aiAvatar : "",
        pChat && !this.isPlaceholderAvatar(pChat.avatar) ? pChat.avatar : "",
        backupInfo && !this.isPlaceholderAvatar(backupInfo.avatar) ? backupInfo.avatar : "",
        inInfo && !this.isPlaceholderAvatar(inInfo.fromAvatar) ? inInfo.fromAvatar : ""
      ];
      for (const cand of avaCandidates) {
        if (cand && typeof cand === "string" && cand.trim()) {
          bestAvatar = cand.trim();
          break;
        }
      }
      if (!bestAvatar) {
        bestAvatar =
          (existingMember && existingMember.avatar) ||
          (pChat && pChat.settings && pChat.settings.aiAvatar) ||
          (backupInfo && backupInfo.avatar) ||
          incomingAvatar ||
          defaultAva;
      }

      return { name: bestName, avatar: bestAvatar };
    },

    repairAllPeerGroupMembersAndHistory: async function () {
      if (!window.state || !window.state.chats) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      for (const chat of Object.values(window.state.chats)) {
        if (!chat || !chat.isGroup) continue;
        let chatModified = false;
        const memberByCode = new Map();
        if (Array.isArray(chat.members)) {
          for (const m of chat.members) {
            if (!m || !(m.isPeerMember || m.roleType === "peer" || m.peerCode)) continue;
            const mCode = this.normalizePeerCode(m.peerCode);
            if (!mCode || mCode === myCode) continue;
            const resolved = this.resolvePeerDisplayInfo(mCode, m.groupNickname || m.originalName, m.avatar, m);
            if (m.groupNickname === "我" || this.isGenericPeerName(m.groupNickname)) {
              if (m.groupNickname !== resolved.name) {
                m.groupNickname = resolved.name;
                chatModified = true;
              }
            }
            if (m.originalName === "我" || this.isGenericPeerName(m.originalName)) {
              if (m.originalName !== resolved.name) {
                m.originalName = resolved.name;
                chatModified = true;
              }
            }
            if (this.isPlaceholderAvatar(m.avatar) && !this.isPlaceholderAvatar(resolved.avatar)) {
              m.avatar = resolved.avatar;
              chatModified = true;
            }
            memberByCode.set(mCode, m);
          }
        }
        const fixHistList = (histArr) => {
          if (!Array.isArray(histArr)) return;
          for (const msg of histArr) {
            if (!msg) continue;
            const msgCode = this.normalizePeerCode(msg.senderPeerCode);
            const isPeerMsg = Boolean(msg.isPeerUserMessage || (msgCode && msgCode !== myCode));
            if (!isPeerMsg) continue;
            const mem = msgCode ? memberByCode.get(msgCode) : null;
            const resolved = this.resolvePeerDisplayInfo(msgCode, msg.senderName || msg.sender, msg.senderAvatar, mem);
            if (msg.role === "user") {
              msg.role = "assistant";
              msg.isPeerUserMessage = true;
              chatModified = true;
            }
            if (!msg.senderName || msg.senderName === "我" || this.isGenericPeerName(msg.senderName)) {
              if (msg.senderName !== resolved.name) {
                msg.senderName = resolved.name;
                msg.sender = resolved.name;
                chatModified = true;
              }
            }
            if (this.isPlaceholderAvatar(msg.senderAvatar) && !this.isPlaceholderAvatar(resolved.avatar)) {
              msg.senderAvatar = resolved.avatar;
              chatModified = true;
            }
          }
        };
        fixHistList(chat.history);
        fixHistList(chat.mainLineHistory);
        if (chatModified && window.db && window.db.chats) {
          try {
            await window.db.chats.put(chat);
          } catch (_) {}
        }
      }
    },

    compressAvatarForWire: function (src, customMaxDim, customQuality) {
      const self = this;
      return new Promise(async (resolve) => {
        if (!src || typeof src !== "string") {
          resolve("");
          return;
        }
        const maxDim = Number(customMaxDim) > 0 ? Number(customMaxDim) : 512;
        const quality = Number(customQuality) > 0 ? Number(customQuality) : 0.90;
        const cacheKey = (src.length <= 256 ? src : (src.slice(0, 128) + "|" + src.length + "|" + src.slice(-64))) + "|" + maxDim + "|" + quality;
        if (!self._wireAvatarCache) {
          self._wireAvatarCache = new Map();
        }
        if (self._wireAvatarCache.has(cacheKey)) {
          resolve(self._wireAvatarCache.get(cacheKey));
          return;
        }
        const finishWithCache = (resultVal) => {
          if (resultVal && typeof resultVal === "string") {
            if (self._wireAvatarCache.size >= 60) {
              const firstKey = self._wireAvatarCache.keys().next().value;
              if (firstKey !== undefined) self._wireAvatarCache.delete(firstKey);
            }
            self._wireAvatarCache.set(cacheKey, resultVal);
          }
          resolve(resultVal);
        };
        let loadSrc = src;
        if (src.startsWith("vault://")) {
          if (typeof window.resolveVaultRefToDataUrl === "function") {
            try {
              const dataUrl = await window.resolveVaultRefToDataUrl(src);
              if (dataUrl && dataUrl.startsWith("data:image")) {
                loadSrc = dataUrl;
              }
            } catch (_) {}
          }
          if (loadSrc.startsWith("vault://") && typeof window.resolveVaultRefToUrl === "function") {
            try {
              const resolved = await window.resolveVaultRefToUrl(src);
              if (resolved && !resolved.startsWith("vault://")) {
                loadSrc = resolved;
              }
            } catch (_) {}
          }
        }
        const isVaultOrBlob = src.startsWith("vault://") || src.startsWith("blob:") || loadSrc.startsWith("blob:");
        if (!loadSrc.startsWith("data:image") && !isVaultOrBlob) {
          finishWithCache(src);
          return;
        }
        const rawThreshold = customMaxDim ? 450000 : 250000;
        const isGifSource =
          loadSrc.startsWith("data:image/gif") ||
          /\.gif(?:[?#]|$)/i.test(src) ||
          /\.gif(?:[?#]|$)/i.test(loadSrc);
        if (isGifSource) {
          if (loadSrc.startsWith("data:image/gif")) {
            finishWithCache(loadSrc);
            return;
          }
          try {
            const gifRes = await fetch(loadSrc);
            if (gifRes.ok) {
              const gifBlob = await gifRes.blob();
              const gifDataUrl = await new Promise((r) => {
                const fr = new FileReader();
                fr.onload = () => r(typeof fr.result === "string" ? fr.result : "");
                fr.onerror = () => r("");
                fr.readAsDataURL(gifBlob);
              });
              if (gifDataUrl && gifDataUrl.startsWith("data:image/gif")) {
                finishWithCache(gifDataUrl);
                return;
              }
            }
          } catch (_) {}
          resolve(isVaultOrBlob ? "" : src);
          return;
        }
        if (!isVaultOrBlob && loadSrc.length < rawThreshold) {
          finishWithCache(loadSrc);
          return;
        }
        const img = new Image();
        if (!loadSrc.startsWith("data:") && !loadSrc.startsWith("blob:")) {
          img.crossOrigin = "anonymous";
        }
        img.onload = function () {
          try {
            const canvas = document.createElement("canvas");
            let w = img.width || maxDim;
            let h = img.height || maxDim;
            if (w > h) {
              if (w > maxDim) {
                h = Math.round((h * maxDim) / w);
                w = maxDim;
              }
            } else {
              if (h > maxDim) {
                w = Math.round((w * maxDim) / h);
                h = maxDim;
              }
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, 0, 0, w, h);
            }
            const out = canvas.toDataURL("image/jpeg", quality);
            if (isVaultOrBlob) {
              finishWithCache(out || (loadSrc.startsWith("data:image") ? loadSrc : ""));
            } else {
              finishWithCache(out && out.length < loadSrc.length ? out : loadSrc);
            }
          } catch (e) {
            resolve(loadSrc.startsWith("data:image") ? loadSrc : (isVaultOrBlob ? "" : src));
          }
        };
        img.onerror = function () {
          resolve(loadSrc.startsWith("data:image") ? loadSrc : (isVaultOrBlob ? "" : src));
        };
        img.src = loadSrc;
      });
    },

    compressAvatarFrameForWire: async function (src) {
      if (!src || typeof src !== "string") return "";
      const trimmed = src.trim();
      if (!trimmed || trimmed.startsWith("data:image/gif;base64,R0lGODlhAQAB")) return "";
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
        return trimmed;
      }
      if (!this._wireFrameCache) {
        this._wireFrameCache = new Map();
      }
      if (this._wireFrameCache.has(trimmed)) {
        return this._wireFrameCache.get(trimmed);
      }

      let loadSrc = trimmed;
      if (loadSrc.startsWith("blob:") && window.blobUrlToVaultRefMap && window.blobUrlToVaultRefMap.has(loadSrc)) {
        loadSrc = window.blobUrlToVaultRefMap.get(loadSrc);
      }
      if (loadSrc.startsWith("vault://")) {
        if (typeof window.resolveVaultRefToDataUrl === "function") {
          try {
            const dataUrl = await window.resolveVaultRefToDataUrl(loadSrc);
            if (dataUrl && dataUrl.startsWith("data:image")) {
              loadSrc = dataUrl;
            }
          } catch (_) {}
        }
        if (loadSrc.startsWith("vault://") && typeof window.resolveVaultRefToUrl === "function") {
          try {
            const resolved = await window.resolveVaultRefToUrl(loadSrc);
            if (resolved && !resolved.startsWith("vault://")) {
              loadSrc = resolved;
            }
          } catch (_) {}
        }
      }
      if (loadSrc.startsWith("blob:")) {
        try {
          const res = await fetch(loadSrc);
          if (res && res.ok) {
            const blob = await res.blob();
            const dUrl = await new Promise((r) => {
              const fr = new FileReader();
              fr.onload = () => r(typeof fr.result === "string" ? fr.result : "");
              fr.onerror = () => r("");
              fr.readAsDataURL(blob);
            });
            if (dUrl && dUrl.startsWith("data:image")) {
              loadSrc = dUrl;
            }
          }
        } catch (_) {}
      }
      if (!loadSrc.startsWith("data:image")) {
        return "";
      }

      const saveCache = (val) => {
        if (!val) return "";
        if (this._wireFrameCache.size >= 24) {
          const firstKey = this._wireFrameCache.keys().next().value;
          if (firstKey !== undefined) this._wireFrameCache.delete(firstKey);
        }
        this._wireFrameCache.set(trimmed, val);
        return val;
      };

      if (loadSrc.startsWith("data:image/gif")) {
        return saveCache(loadSrc);
      }

      if (loadSrc.length < 150000) {
        return saveCache(loadSrc);
      }

      const encoded = await new Promise((resolve) => {
        const img = new Image();
        img.onload = function () {
          try {
            const maxDim = 320;
            let w = img.naturalWidth || img.width || maxDim;
            let h = img.naturalHeight || img.height || maxDim;
            if (w > maxDim || h > maxDim) {
              if (w >= h) {
                h = Math.max(1, Math.round((h * maxDim) / w));
                w = maxDim;
              } else {
                w = Math.max(1, Math.round((w * maxDim) / h));
                h = maxDim;
              }
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.clearRect(0, 0, w, h);
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, 0, 0, w, h);
            }
            let out = "";
            try {
              const webpOut = canvas.toDataURL("image/webp", 0.88);
              if (webpOut && webpOut.startsWith("data:image/webp")) {
                out = webpOut;
              }
            } catch (_) {}
            if (!out) {
              out = canvas.toDataURL("image/png");
            }
            canvas.width = 0;
            canvas.height = 0;
            resolve(out && out.length < loadSrc.length ? out : loadSrc);
          } catch (_) {
            resolve(loadSrc);
          }
        };
        img.onerror = function () {
          resolve(loadSrc);
        };
        img.src = loadSrc;
      });
      return saveCache(encoded || loadSrc);
    },

    normalizeIncomingPeerMedia: async function (rawVal, kind) {
      if (!rawVal || typeof rawVal !== "string") return "";
      const s = rawVal.trim();
      if (!s) return "";
      if (s.startsWith("blob:") || s.startsWith("data:image/gif;base64,R0lGODlhAQAB")) {
        return "";
      }
      if (kind === "avatar" && (s.includes("lucide:user") || s.startsWith("data:image/svg+xml"))) {
        return "";
      }
      if (s.startsWith("vault://")) {
        const cached = typeof window.getCachedVaultBlobUrl === "function" ? window.getCachedVaultBlobUrl(s) : null;
        if (cached) return s;
        if (typeof window.resolveVaultRefToUrl === "function") {
          try {
            const resolved = await window.resolveVaultRefToUrl(s);
            if (resolved && resolved !== s && !resolved.startsWith("vault://")) {
              return s;
            }
          } catch (_) {}
        }
        return "";
      }
      if (s.startsWith("data:image/")) {
        if (!this._incomingVaultRefCache) {
          this._incomingVaultRefCache = new Map();
        }
        const fp = s.length + "_" + s.slice(0, 48) + "_" + s.slice(-32);
        if (this._incomingVaultRefCache.has(fp)) {
          return this._incomingVaultRefCache.get(fp);
        }
        if (typeof window.saveStickerToLocalVault === "function") {
          try {
            const vRef = await window.saveStickerToLocalVault(s, false);
            if (vRef && typeof vRef === "string" && vRef.startsWith("vault://")) {
              if (this._incomingVaultRefCache.size >= 60) {
                const firstKey = this._incomingVaultRefCache.keys().next().value;
                if (firstKey !== undefined) this._incomingVaultRefCache.delete(firstKey);
              }
              this._incomingVaultRefCache.set(fp, vRef);
              return vRef;
            }
          } catch (_) {}
        }
        return s;
      }
      return s;
    },

    sanitizeCocPanelForPeerUI: function (cocPanel) {
      if (typeof window.cloneAndNormalizeCocData === "function") {
        return window.cloneAndNormalizeCocData(cocPanel);
      }
      const def = typeof window.getDefaultCocData === "function"
        ? window.getDefaultCocData()
        : {
            stats: { str: 50, dex: 50, con: 50, pow: 50, siz: 50, edu: 50, app: 50, int: 50, luk: 50 },
            calculated: { hp: 10, maxHp: 10, mp: 10, maxMp: 10, san: 50, maxSan: 99, db: "0", build: 0 },
            skills: {},
            customSkills: [],
            totalPoints: 0,
            rulebook: "coc7"
          };
      if (!cocPanel || typeof cocPanel !== "object") {
        return {
          stats: { ...def.stats },
          calculated: { ...def.calculated },
          skills: { ...(def.skills || {}) },
          customSkills: [],
          totalPoints: 0,
          rulebook: "coc7"
        };
      }
      const stats = cocPanel.stats ? { ...def.stats, ...cocPanel.stats } : { ...def.stats };
      const calculated = typeof window.calculateCocStats === "function"
        ? window.calculateCocStats(stats, cocPanel.calculated || {})
        : (cocPanel.calculated ? { ...def.calculated, ...cocPanel.calculated } : { ...def.calculated });
      const skills = { ...(def.skills || {}), ...(cocPanel.skills || {}) };
      const customSkills = Array.isArray(cocPanel.customSkills) ? [...cocPanel.customSkills] : [];
      return {
        stats: stats,
        calculated: calculated,
        skills: skills,
        customSkills: customSkills,
        totalPoints: Number(cocPanel.totalPoints) || 0,
        rulebook: cocPanel.rulebook || "coc7"
      };
    },

    ensureNotificationPermission: function () {
      try {
        if ("Notification" in window && Notification.permission === "default") {
          Notification.requestPermission().catch(() => {});
        }
      } catch (e) {}
    },

    getApiBase: function () {
      if (typeof window.API_BASE_URL === "string" && window.API_BASE_URL.trim()) {
        return window.API_BASE_URL.trim().replace(/\/+$/, "");
      }
      try {
        const savedBase = localStorage.getItem("ephone_custom_peer_relay_url");
        if (savedBase && savedBase.trim()) {
          return savedBase.trim().replace(/\/+$/, "");
        }
      } catch (e) {}
      return "";
    },

    hasBackendRelayServer: function () {
      const base = this.getApiBase();
      if (base) return true;
      if (this._backendRelayUnsupported) return false;
      const proto = (typeof window !== "undefined" && window.location && window.location.protocol)
        ? String(window.location.protocol).toLowerCase()
        : "";
      const host = (typeof window !== "undefined" && window.location && window.location.hostname)
        ? window.location.hostname.toLowerCase()
        : "";
      const isCapacitorOrApk = Boolean(
        (typeof window !== "undefined" && (window.Capacitor || window.cordova || window.AndroidBridge)) ||
        proto === "file:" ||
        proto === "capacitor:" ||
        proto === "ionic:" ||
        proto === "app:"
      );
      if (
        isCapacitorOrApk ||
        !host ||
        host.endsWith(".github.io") ||
        host.endsWith(".pages.dev") ||
        host.endsWith(".netlify.app") ||
        host.endsWith(".vercel.app")
      ) {
        return false;
      }
      return true;
    },

    getApiUrl: function (path) {
      const base = this.getApiBase();
      return base ? base + path : path;
    },

    ensureMqttScriptLoaded: function () {
      if (typeof window.mqtt !== "undefined") {
        return Promise.resolve(window.mqtt);
      }
      if (this._mqttLoadingPromise) {
        return this._mqttLoadingPromise;
      }
      const urls = [
        "https://unpkg.com/mqtt@5.3.5/dist/mqtt.min.js",
        "https://cdn.jsdelivr.net/npm/mqtt@5.3.5/dist/mqtt.min.js",
        "https://cdnjs.cloudflare.com/ajax/libs/mqtt/5.3.5/mqtt.min.js"
      ];
      this._mqttLoadingPromise = new Promise((resolve) => {
        let idx = 0;
        const tryNext = () => {
          if (typeof window.mqtt !== "undefined") {
            resolve(window.mqtt);
            return;
          }
          if (idx >= urls.length) {
            resolve(null);
            return;
          }
          const script = document.createElement("script");
          script.src = urls[idx++];
          script.async = true;
          script.onload = () => {
            if (typeof window.mqtt !== "undefined") {
              resolve(window.mqtt);
            } else {
              tryNext();
            }
          };
          script.onerror = () => {
            tryNext();
          };
          document.head.appendChild(script);
        };
        tryNext();
      });
      return this._mqttLoadingPromise;
    },

    connectNetwork: function () {
      this.getOrCreateMyPeerCode();

      this.initBroadcastChannel();
      this.connectMqttBroker();
      this.connectWebSocket();

      if (!this.outboxTimer && this.getOutboxQueue().length > 0) {
        this.outboxTimer = setInterval(() => {
          this.retryOutboxPackets();
        }, 5000);
      }

      if (!this.heartbeatTimer) {
        this.heartbeatTimer = setInterval(() => {
          this.syncAllPeerPresenceUI();
        }, 12000);
      }
    },

    wakeUpAndSyncNow: function () {
      this.flushIncomingQueue();
      if (this.hasBackendRelayServer()) {
        this.pollOnce();
        if (!this.ws || this.ws.readyState > 1) {
          this.connectWebSocket();
        }
      }
      if (!this.mqttClients || this.mqttClients.length === 0) {
        this.connectMqttBroker();
      } else {
        this.subscribeAllKnownFriendsMqtt();
        this.publishMyRetainedPresence("online");
        this.publishMyRetainedProfile();
        this.publishAllRetainedMailboxes();
      }
      this.retryOutboxPackets();
      this.sendOnlinePingToFriends();
      this.syncAllSinglePeerChatProfiles();
      this.syncAllPeerPresenceUI();
      if (
        window.state &&
        window.state.activeChatId &&
        document.getElementById("chat-interface-screen") &&
        document.getElementById("chat-interface-screen").classList.contains("active") &&
        typeof window.renderChatInterfaceProxy === "function"
      ) {
        const activeChat = window.state.chats && window.state.chats[window.state.activeChatId];
        const msgBox = document.getElementById("chat-messages");
        if (activeChat && (activeChat.roleType === "peer" || activeChat.isPeerGroup) && msgBox) {
          const lastHist = Array.isArray(activeChat.history) && activeChat.history.length > 0
            ? activeChat.history[activeChat.history.length - 1]
            : null;
          if (lastHist && lastHist.timestamp && !msgBox.querySelector(`[data-timestamp="${lastHist.timestamp}"]`)) {
            window.renderChatInterfaceProxy(activeChat.id);
          }
        }
      }
    },

    normalizePeerCode: function (code) {
      return code ? String(code).trim().toUpperCase() : "";
    },

    getChatPeerCode: function (chat) {
      if (!chat) return "";
      return this.normalizePeerCode(chat.peerCode || (chat.settings && chat.settings.peerCode) || "");
    },

    getAllKnownPeerCodes: function () {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const codes = new Set();
      if (window.state && window.state.chats) {
        for (const chat of Object.values(window.state.chats)) {
          const cCode = this.getChatPeerCode(chat);
          if (chat && chat.roleType === "peer" && cCode && cCode !== myCode) {
            codes.add(cCode);
          }
          if (chat && chat.isGroup && chat.isPeerGroup && Array.isArray(chat.members)) {
            chat.members.forEach((m) => {
              const mCode = this.normalizePeerCode(m && m.peerCode);
              if (mCode && mCode !== myCode) codes.add(mCode);
            });
          }
        }
      }
      const outMap = this.getOutgoingRequests();
      Object.keys(outMap).forEach((c) => {
        const norm = this.normalizePeerCode(c);
        if (norm && norm !== myCode) codes.add(norm);
      });
      const backupMap = this.getSavedFriendsBackup();
      Object.keys(backupMap).forEach((c) => {
        const norm = this.normalizePeerCode(c);
        if (norm && norm !== myCode) codes.add(norm);
      });
      return Array.from(codes);
    },

    isPeerOnline: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm || !this.peerLastSeen) return false;
      const last = this.peerLastSeen[norm] || this.peerLastSeen[peerCode] || 0;
      return last > 0 && Date.now() - last < 25000;
    },

    isOnlineSoundEnabled: function () {
      return localStorage.getItem("tukey_peer_online_sound_enabled_v1") !== "false";
    },

    toggleOnlineSoundEnabled: function () {
      const next = !this.isOnlineSoundEnabled();
      localStorage.setItem("tukey_peer_online_sound_enabled_v1", next ? "true" : "false");
      this.refreshOnlineSoundSettingsUI();
    },

    isPhoneSoundEnabled: function () {
      return localStorage.getItem("tukey_peer_phone_sound_enabled_v1") !== "false";
    },

    togglePhoneSoundEnabled: function () {
      const next = !this.isPhoneSoundEnabled();
      localStorage.setItem("tukey_peer_phone_sound_enabled_v1", next ? "true" : "false");
      this.refreshOnlineSoundSettingsUI();
    },

    playPeerOnlineSound: function (forcePlay) {
      if (!forcePlay) {
        if (!this.isOnlineSoundEnabled()) return;
        if (document.hidden) return;
      }
      try {
        const customDataUrl = localStorage.getItem("tukey_peer_online_custom_sound_v1") || "";
        if (customDataUrl && customDataUrl.startsWith("data:audio")) {
          const audio = new Audio(customDataUrl);
          audio.volume = 0.225;
          audio.play().catch(() => {});
          return;
        }
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!this._onlineAudioCtx) {
          this._onlineAudioCtx = new AudioCtx();
        }
        const ctx = this._onlineAudioCtx;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        // 第一声“叮”
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = "sine";
        osc1.frequency.setValueAtTime(880, now);
        gain1.gain.setValueAtTime(0.001, now);
        gain1.gain.linearRampToValueAtTime(0.07, now + 0.015);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.23);

        // 第二声“咚”
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(1174.66, now + 0.14);
        gain2.gain.setValueAtTime(0.001, now + 0.14);
        gain2.gain.linearRampToValueAtTime(0.08, now + 0.155);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.14);
        osc2.stop(now + 0.48);
      } catch (e) {}
    },

    playPeerPhoneSound: function (forcePlay) {
      if (!forcePlay) {
        if (!this.isPhoneSoundEnabled()) return;
        if (document.hidden) return;
      }
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!this._onlineAudioCtx) {
          this._onlineAudioCtx = new AudioCtx();
        }
        const ctx = this._onlineAudioCtx;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = "sine";
        osc1.frequency.setValueAtTime(880, now);
        gain1.gain.setValueAtTime(0.001, now);
        gain1.gain.linearRampToValueAtTime(0.07, now + 0.015);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.23);

        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = "sine";
        osc2.frequency.setValueAtTime(1174.66, now + 0.14);
        gain2.gain.setValueAtTime(0.001, now + 0.14);
        gain2.gain.linearRampToValueAtTime(0.08, now + 0.155);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.14);
        osc2.stop(now + 0.48);
      } catch (e) {}
    },

    refreshOnlineSoundSettingsUI: function () {
      const statusText = document.getElementById("peer-online-sound-status-text");
      const clearBtn = document.getElementById("peer-online-clear-sound-btn");
      const toggleBtn = document.getElementById("peer-online-toggle-sound-btn");
      const enabled = this.isOnlineSoundEnabled();
      const customDataUrl = localStorage.getItem("tukey_peer_online_custom_sound_v1") || "";
      const customName = localStorage.getItem("tukey_peer_online_custom_sound_name_v1") || "自定义音频";
      if (statusText) {
        statusText.textContent = enabled ? (customDataUrl ? customName : "默认叮咚") : "已关闭";
      }
      if (toggleBtn) {
        toggleBtn.textContent = enabled ? "开启" : "关闭";
      }
      if (clearBtn) {
        clearBtn.style.display = customDataUrl ? "inline-flex" : "none";
      }

      const phoneStatusText = document.getElementById("peer-phone-sound-status-text");
      const phoneToggleBtn = document.getElementById("peer-phone-toggle-sound-btn");
      const phoneEnabled = this.isPhoneSoundEnabled();
      if (phoneStatusText) {
        phoneStatusText.textContent = phoneEnabled ? "短信叮咚" : "已关闭";
      }
      if (phoneToggleBtn) {
        phoneToggleBtn.textContent = phoneEnabled ? "开启" : "关闭";
      }
    },

    handleOnlineSoundUpload: function (inputEl) {
      const file = inputEl && inputEl.files && inputEl.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const res = e.target && e.target.result;
        if (typeof res === "string" && res.startsWith("data:audio")) {
          try {
            localStorage.setItem("tukey_peer_online_custom_sound_v1", res);
            localStorage.setItem("tukey_peer_online_custom_sound_name_v1", file.name || "自定义音频");
            this.refreshOnlineSoundSettingsUI();
            this.playPeerOnlineSound(true);
          } catch (err) {
            alert("音频文件过大，请选择较短的提示音文件");
          }
        }
      };
      reader.readAsDataURL(file);
      inputEl.value = "";
    },

    clearCustomOnlineSound: function () {
      localStorage.removeItem("tukey_peer_online_custom_sound_v1");
      localStorage.removeItem("tukey_peer_online_custom_sound_name_v1");
      this.refreshOnlineSoundSettingsUI();
    },

    markPeerOnline: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      const wasOnline = this.isPeerOnline(norm);
      if (!this.peerLastSeen) this.peerLastSeen = {};
      if (!this.peerOfflineLockUntil) this.peerOfflineLockUntil = {};
      if (!this.peerLastOnlineNoticeAt) this.peerLastOnlineNoticeAt = {};
      this.peerOfflineLockUntil[norm] = 0;
      this.peerLastSeen[norm] = Date.now();
      if (peerCode !== norm) {
        this.peerOfflineLockUntil[peerCode] = 0;
        this.peerLastSeen[peerCode] = Date.now();
      }
      if (window.state && window.state.chats) {
        for (const chat of Object.values(window.state.chats)) {
          if (chat && chat.roleType === "peer" && !chat.isGroup && this.getChatPeerCode(chat) === norm) {
            chat.status = { text: "在线", isBusy: false };
            const isSpecial = Boolean(
              chat.isSpecialAttention ||
              chat.settings?.isSpecialAttention ||
              chat.isPinned ||
              chat.settings?.isPinned
            );
            const nowTs = Date.now();
            const lastNoticeTs = this.peerLastOnlineNoticeAt[norm] || 0;
            const bootGracePassed = !this._initTimestamp || (nowTs - this._initTimestamp > 6000);
            if (!wasOnline && isSpecial && bootGracePassed && nowTs - lastNoticeTs > 20000) {
              this.peerLastOnlineNoticeAt[norm] = nowTs;
              if (!document.hidden) {
                this.playPeerOnlineSound(false);
              }
            }
          }
        }
      }
      this.syncAllPeerPresenceUI();
    },

    markPeerOffline: function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      if (!this.peerLastSeen) this.peerLastSeen = {};
      if (!this.peerOfflineLockUntil) this.peerOfflineLockUntil = {};
      this.peerOfflineLockUntil[norm] = Date.now() + 2500;
      this.peerLastSeen[norm] = 0;
      if (peerCode !== norm) {
        this.peerOfflineLockUntil[peerCode] = Date.now() + 2500;
        this.peerLastSeen[peerCode] = 0;
      }
      if (window.state && window.state.chats) {
        for (const chat of Object.values(window.state.chats)) {
          if (chat && chat.roleType === "peer" && !chat.isGroup && this.getChatPeerCode(chat) === norm) {
            chat.status = { text: "离线", isBusy: true };
          }
        }
      }
      this.syncAllPeerPresenceUI();
    },

    syncAllPeerPresenceUI: function () {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!window.state || !window.state.chats) return;
      const allChats = Object.values(window.state.chats);
      let hasPeerChat = false;
      for (let i = 0; i < allChats.length; i++) {
        if (allChats[i] && !allChats[i].isGroup && allChats[i].roleType === "peer") {
          hasPeerChat = true;
          break;
        }
      }
      if (!hasPeerChat) return;
      for (const chat of allChats) {
        const cCode = this.getChatPeerCode(chat);
        if (!chat || chat.isGroup || chat.roleType !== "peer" || !cCode) continue;
        if (!chat.peerCode) chat.peerCode = cCode;
        const online = this.isPeerOnline(cCode);
        const statusText = online ? "在线" : "离线";
        chat.status = { text: statusText, isBusy: !online };

        const listItems = document.querySelectorAll(`[data-chat-id="${chat.id}"] .last-msg`);
        listItems.forEach((listItem) => {
          const curText = listItem.textContent || "";
          const updatedText = /^\[(在线|离线)\]/.test(curText)
            ? curText.replace(/^\[(在线|离线)\]/, `[${statusText}]`)
            : curText
              ? `[${statusText}] ${curText}`
              : `[${statusText}]`;
          if (listItem.textContent !== updatedText) {
            listItem.textContent = updatedText;
          }
        });

        const contactStatusEls = document.querySelectorAll(`[data-peer-status-chat-id="${chat.id}"]`);
        contactStatusEls.forEach((el) => {
          if (el.textContent !== statusText) {
            el.textContent = statusText;
          }
        });
      }
      this.refreshActivePeerHeaderStatus();
    },

    refreshActivePeerHeaderStatus: function () {
      if (!window.state || !window.state.activeChatId || !window.state.chats) return;
      const activeChat = window.state.chats[window.state.activeChatId];
      if (!activeChat || activeChat.roleType !== "peer" || activeChat.isGroup) return;
      const cCode = this.getChatPeerCode(activeChat);
      const online = this.isPeerOnline(cCode);
      activeChat.status = { text: online ? "在线" : "离线", isBusy: !online };
      const statusContainer = document.getElementById("chat-header-status");
      if (statusContainer) {
        const statusTextEl = statusContainer.querySelector(".status-text");
        if (statusTextEl) {
          statusTextEl.textContent = online ? "在线" : "离线";
        }
        statusContainer.classList.toggle("busy", !online);
      }
    },

    transmitPresencePacket: function (targetCode, payload) {
      const normTarget = this.normalizePeerCode(targetCode);
      if (!normTarget || !payload) return;
      const jsonStr = JSON.stringify(payload);
      if (this.bc) {
        try {
          this.bc.postMessage(payload);
        } catch (e) {}
      }
      try {
        localStorage.setItem("tukey_peer_local_bus_pkt", jsonStr);
      } catch (e) {}
      if (this.mqttClients && this.mqttClients.length > 0) {
        this.mqttClients.forEach((c) => {
          if (c) {
            try {
              c.publish(TOPIC_PREFIX + "inbox/" + normTarget, jsonStr, {
                qos: 0,
                retain: false
              });
            } catch (e) {}
          }
        });
      }
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(jsonStr);
        } catch (e) {}
      }
      if (!this.hasBackendRelayServer()) return;
      if (
        payload.type === "offline_ping" &&
        typeof navigator !== "undefined" &&
        typeof navigator.sendBeacon === "function"
      ) {
        try {
          const blob = new Blob([jsonStr], { type: "application/json" });
          navigator.sendBeacon(this.getApiUrl("/api/peer/send"), blob);
        } catch (e) {}
      }
      fetch(this.getApiUrl("/api/peer/send"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: jsonStr,
        keepalive: payload.type === "offline_ping"
      }).catch(() => {});
    },

    publishMyRetainedPresence: function (status, specificClient) {
      const clients = specificClient ? [specificClient] : this.mqttClients || [];
      if (clients.length === 0) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (!myCode) return;
      const pkt = JSON.stringify({
        type: "peer_presence",
        status: status || "online",
        peerCode: myCode,
        timestamp: Date.now()
      });
      clients.forEach((c) => {
        if (c && c.connected) {
          try {
            c.publish(TOPIC_PREFIX + "presence/" + myCode, pkt, { qos: 0, retain: true });
          } catch (e) {}
        }
      });
    },

    sendOnlinePingToPeer: function (friendCode) {
      const normFriend = this.normalizePeerCode(friendCode);
      if (!normFriend) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (normFriend === myCode) return;
      const pingPkt = {
        type: "online_ping",
        eventId: "ping_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        fromCode: myCode,
        toCode: normFriend,
        timestamp: Date.now()
      };
      this.transmitPresencePacket(normFriend, pingPkt);
    },

    sendOnlinePongToPeer: function (friendCode) {
      const normFriend = this.normalizePeerCode(friendCode);
      if (!normFriend) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (normFriend === myCode) return;
      const pongPkt = {
        type: "online_pong",
        eventId: "pong_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
        fromCode: myCode,
        toCode: normFriend,
        timestamp: Date.now()
      };
      this.transmitPresencePacket(normFriend, pongPkt);
    },

    sendOfflinePingToFriends: function () {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      this.publishMyRetainedPresence("offline");
      const codes = this.getAllKnownPeerCodes();
      codes.forEach((friendCode) => {
        const offPkt = {
          type: "offline_ping",
          eventId: "off_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          fromCode: myCode,
          toCode: friendCode,
          timestamp: Date.now()
        };
        this.transmitPresencePacket(friendCode, offPkt);
      });
    },

    sendOnlinePingToFriends: function () {
      const codes = this.getAllKnownPeerCodes();
      codes.forEach((friendCode) => {
        this.sendOnlinePingToPeer(friendCode);
      });
    },

    initBroadcastChannel: function () {
      if (this.bc) return;
      try {
        if (typeof BroadcastChannel !== "undefined") {
          this.bc = new BroadcastChannel("tukey_peer_local_bus");
          this.bc.onmessage = (ev) => {
            if (ev && ev.data) {
              this.enqueueIncomingEvent(ev.data);
            }
          };
        }
      } catch (e) {}
    },

    subscribePeerTopicsOnClient: function (client, peerCode, isSelf) {
      const normCode = this.normalizePeerCode(peerCode);
      if (!client || !normCode) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      try {
        client.subscribe(TOPIC_PREFIX + "inbox/" + normCode, { qos: 1 });
        if (isSelf) {
          client.subscribe(TOPIC_PREFIX + "mailbox/" + normCode + "/+", { qos: 1 });
        } else {
          client.subscribe(TOPIC_PREFIX + "profile/" + normCode, { qos: 1 });
          client.subscribe(TOPIC_PREFIX + "presence/" + normCode, { qos: 0 });
          client.subscribe(TOPIC_PREFIX + "mailbox/" + myCode + "/" + normCode, { qos: 1 });
        }
      } catch (e) {}
    },

    subscribeAllKnownFriendsMqtt: function (targetClient) {
      const clients = targetClient ? [targetClient] : this.mqttClients || [];
      if (clients.length === 0) return;

      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const codes = new Set(this.getAllKnownPeerCodes());

      clients.forEach((c) => {
        if (!c) return;
        this.subscribePeerTopicsOnClient(c, myCode, true);
        codes.forEach((peerCode) => {
          this.subscribePeerTopicsOnClient(c, peerCode, false);
        });
      });
    },

    connectMqttBroker: async function () {
      if (this.mqttClients && this.mqttClients.length > 0) return;
      const mqttLib = await this.ensureMqttScriptLoaded();
      if (!mqttLib || typeof mqttLib.connect !== "function") return;

      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const devSuffix = this.getDeviceClientSuffix();
      this.mqttClients = [];

      CLOUD_MQTT_BROKERS.forEach((brokerUrl, idx) => {
        try {
          const clientId =
            "tukey_" +
            myCode.replace(/[^a-zA-Z0-9]/g, "") +
            "_" +
            idx +
            "_" +
            devSuffix;

          const client = mqttLib.connect(brokerUrl, {
            clientId: clientId,
            clean: false,
            keepalive: 30,
            reconnectPeriod: 2500,
            connectTimeout: 10000,
            will: {
              topic: TOPIC_PREFIX + "presence/" + myCode,
              payload: JSON.stringify({
                type: "peer_presence",
                status: "offline",
                peerCode: myCode,
                timestamp: Date.now()
              }),
              qos: 0,
              retain: true
            }
          });

          client.on("connect", () => {
            this.subscribeAllKnownFriendsMqtt(client);
            this.publishMyRetainedPresence("online", client);
            this.publishMyRetainedProfile(client);
            this.publishAllRetainedMailboxes(client);
            const nowTs = Date.now();
            if (!this._lastGlobalConnectSyncTs || nowTs - this._lastGlobalConnectSyncTs > 4000) {
              this._lastGlobalConnectSyncTs = nowTs;
              this.retryOutboxPackets();
              this.sendOnlinePingToFriends();
              this.syncAllSinglePeerChatProfiles();
            }
          });

          client.on("message", (topic, messageBuffer) => {
            try {
              const rawStr = messageBuffer.toString();
              if (!rawStr) return;
              const data = JSON.parse(rawStr);
              this.enqueueIncomingEvent(data);
            } catch (e) {}
          });

          client.on("error", () => {});
          this.mqttClients.push(client);
          if (idx === 0) this.mqttClient = client;
        } catch (e) {}
      });
    },

    publishMyRetainedProfile: async function (specificClient) {
      if (!this.isAppDbReady()) return;
      const clients = specificClient ? [specificClient] : this.mqttClients || [];
      if (clients.length === 0) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const profile = this.getMyProfile();
      let pubName = profile.name && !this.isGenericPeerName(profile.name) ? profile.name : "";
      let pubAva = profile.avatar && !this.isPlaceholderAvatar(profile.avatar) ? profile.avatar : "";
      let pubFrame = profile.myAvatarFrame || "";
      if ((!pubName || !pubAva) && window.state && window.state.chats) {
        for (const c of Object.values(window.state.chats)) {
          if (c && c.roleType === "peer" && !c.isGroup && c.settings) {
            if (!pubName && c.settings.myName && !this.isGenericPeerName(c.settings.myName)) {
              pubName = c.settings.myName.trim();
            }
            if (!pubAva && c.settings.myAvatar && !this.isPlaceholderAvatar(c.settings.myAvatar)) {
              pubAva = c.settings.myAvatar;
            }
            if (!pubFrame && c.settings.myAvatarFrame) {
              pubFrame = c.settings.myAvatarFrame;
            }
            if (pubName && pubAva) break;
          }
        }
      }
      const smallAva = await this.compressAvatarForWire(pubAva || profile.avatar);
      const wireFrame = await this.compressAvatarFrameForWire(pubFrame);
      const profilePayload = {
        type: "profile_update",
        isRetainedProfile: true,
        eventId: "prof_ret_" + myCode + "_" + Date.now(),
        peerCode: myCode,
        name: pubName || undefined,
        avatar: smallAva || undefined,
        myAvatarFrame: wireFrame,
        timestamp: Date.now()
      };
      if (!profilePayload.name && !profilePayload.avatar && !profilePayload.myAvatarFrame) return;
      const pkt = JSON.stringify(profilePayload);

      clients.forEach((c) => {
        if (c && c.connected) {
          try {
            c.publish(TOPIC_PREFIX + "profile/" + myCode, pkt, { qos: 1, retain: true });
          } catch (e) {}
        }
      });
    },

    transmitPacketRaw: function (targetCode, payload, apiPath, retainOnInbox) {
      const normTarget = this.normalizePeerCode(targetCode);
      if (!normTarget || !payload) return;
      const jsonStr = JSON.stringify(payload);

      if (this.bc) {
        try {
          this.bc.postMessage(payload);
        } catch (e) {}
      } else {
        const isNativeAppEnv = Boolean(
          window.EPhoneNativeBridge ||
          (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()) ||
          /Capacitor/i.test(navigator.userAgent || "")
        );
        if (!isNativeAppEnv) {
          try {
            localStorage.setItem("tukey_peer_local_bus_pkt", jsonStr);
          } catch (e) {}
        }
      }

      if (this.mqttClients && this.mqttClients.length > 0) {
        this.mqttClients.forEach((c) => {
          if (c) {
            try {
              c.publish(TOPIC_PREFIX + "inbox/" + normTarget, jsonStr, {
                qos: 1,
                retain: false
              });
            } catch (e) {}
          }
        });
      }

      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(jsonStr);
        } catch (e) {}
      }

      if (apiPath && this.hasBackendRelayServer()) {
        fetch(this.getApiUrl(apiPath), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: jsonStr
        }).catch(() => {});
      }
    },

    dispatchPacketToNetwork: function (targetCode, payload, apiPath, retainOnInbox) {
      const normTarget = this.normalizePeerCode(targetCode);
      if (!normTarget || !payload) return;
      this.transmitPacketRaw(normTarget, payload, apiPath, false);
      if (
        payload.type !== "peer_ack" &&
        payload.type !== "online_ping" &&
        payload.type !== "online_pong" &&
        payload.type !== "offline_ping" &&
        payload.type !== "peer_presence" &&
        payload.type !== "group_typing_status" &&
        payload.eventId
      ) {
        this.addToOutboxQueue(normTarget, payload, apiPath);
      }
    },

    connectWebSocket: function () {
      if (!this.hasBackendRelayServer()) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const profile = this.getMyProfile();

      this.registerViaHttp();
      this.startPollingFallback();

      try {
        const base = this.getApiBase();
        let wsUrl;
        if (base && base.startsWith("http")) {
          wsUrl = base.replace(/^http/, "ws");
        } else {
          const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
          wsUrl = protocol + "//" + window.location.host;
        }
        const ws = new WebSocket(wsUrl);
        this.ws = ws;

        ws.onopen = async () => {
          const smallAva = await this.compressAvatarForWire(profile.avatar);
          const wireFrame = await this.compressAvatarFrameForWire(profile.myAvatarFrame || "");
          ws.send(
            JSON.stringify({
              type: "register",
              peerCode: myCode,
              name: profile.name,
              avatar: smallAva,
              myAvatarFrame: wireFrame
            })
          );
          this.retryOutboxPackets();
          this.sendOnlinePingToFriends();
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            this.enqueueIncomingEvent(data);
          } catch (e) {}
        };

        ws.onclose = () => {
          this.ws = null;
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          if (!this.hasBackendRelayServer()) return;
          this.reconnectTimer = setTimeout(() => {
            this.connectWebSocket();
          }, 3000);
        };

        ws.onerror = () => {};
      } catch (e) {}
    },

    registerViaHttp: async function () {
      if (!this.hasBackendRelayServer()) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const profile = this.getMyProfile();
      const smallAva = await this.compressAvatarForWire(profile.avatar);
      const wireFrame = await this.compressAvatarFrameForWire(profile.myAvatarFrame || "");
      fetch(this.getApiUrl("/api/peer/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          peerCode: myCode,
          name: profile.name,
          avatar: smallAva,
          myAvatarFrame: wireFrame
        })
      })
        .then((res) => {
          if (res && (res.status === 404 || res.status === 405)) {
            this._backendRelayUnsupported = true;
          }
        })
        .catch(() => {});
    },

    startPollingFallback: function () {
      if (!this.hasBackendRelayServer()) return;
      if (this.isPollingActive) return;
      this.isPollingActive = true;
      this.pollOnce();
    },

    pollOnce: function () {
      if (!this.hasBackendRelayServer()) {
        this._isPollingNow = false;
        this.isPollingActive = false;
        return;
      }
      if (this._isPollingNow) return;
      this._isPollingNow = true;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const peersList = this.getAllKnownPeerCodes();
      const peersQuery = peersList.length > 0 ? "&peers=" + encodeURIComponent(peersList.join(",")) : "";

      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const abortTimer = controller ? setTimeout(() => controller.abort(), 28000) : null;

      fetch(this.getApiUrl("/api/peer/poll?code=" + encodeURIComponent(myCode) + peersQuery), {
        signal: controller ? controller.signal : undefined
      })
        .then((res) => {
          if (res && (res.status === 404 || res.status === 405)) {
            this._backendRelayUnsupported = true;
            return null;
          }
          return res && res.ok ? res.json() : null;
        })
        .then((data) => {
          if (abortTimer) clearTimeout(abortTimer);
          if (!this.hasBackendRelayServer()) {
            this._isPollingNow = false;
            this.isPollingActive = false;
            return;
          }
          if (data && data.onlinePeers && typeof data.onlinePeers === "object") {
            for (const [pCode, isOn] of Object.entries(data.onlinePeers)) {
              const norm = this.normalizePeerCode(pCode);
              if (isOn && norm) {
                const lockedUntil = (this.peerOfflineLockUntil && this.peerOfflineLockUntil[norm]) || 0;
                if (Date.now() > lockedUntil) {
                  this.markPeerOnline(norm);
                }
              }
            }
            this.syncAllPeerPresenceUI();
          }
          let nextPollDelay = 60;
          if (data && Array.isArray(data.events) && data.events.length > 0) {
            const batchAckIds = data.events
              .map((evt) => (evt && evt.eventId ? evt.eventId : null))
              .filter(Boolean);
            if (batchAckIds.length > 0) {
              this.ackEventsToServer(batchAckIds);
            }
            data.events.forEach((evt) => this.enqueueIncomingEvent(evt));
            nextPollDelay = 450;
          }
          this._isPollingNow = false;
          setTimeout(() => {
            this.pollOnce();
          }, nextPollDelay);
        })
        .catch(() => {
          if (abortTimer) clearTimeout(abortTimer);
          this._isPollingNow = false;
          if (!this.hasBackendRelayServer()) {
            this.isPollingActive = false;
            return;
          }
          setTimeout(() => {
            this.pollOnce();
          }, 1500);
        });
    },

    isAppDbReady: function () {
      return Boolean(
        window.__tukeyDbLoaded &&
          window.state &&
          window.state.chats &&
          window.db &&
          window.db.chats
      );
    },

    onAppDbLoaded: async function () {
      let recoveredCode = "";
      if (
        window.state &&
        window.state.globalSettings &&
        window.state.globalSettings.myPeerCode
      ) {
        recoveredCode = this.normalizePeerCode(window.state.globalSettings.myPeerCode);
      }
      if (!recoveredCode && window.state && window.state.chats) {
        for (const c of Object.values(window.state.chats)) {
          if (c && c.myPeerCode) {
            recoveredCode = this.normalizePeerCode(c.myPeerCode);
            if (recoveredCode) break;
          }
        }
      }
      if (recoveredCode && (this._generatedBeforeDbReady || !localStorage.getItem("tukey_my_peer_code") || recoveredCode !== this.myPeerCode)) {
        const hadTempDiff = this.myPeerCode && this.myPeerCode !== recoveredCode;
        this.myPeerCode = recoveredCode;
        this._generatedBeforeDbReady = false;
        localStorage.setItem("tukey_my_peer_code", recoveredCode);
        if (hadTempDiff) {
          this.loadSeenEventIds();
          if (this.mqttClients && this.mqttClients.length > 0) {
            this.mqttClients.forEach((client) => {
              try { client.end(true); } catch (e) {}
            });
            this.mqttClients = [];
            this.mqttClient = null;
          }
          this.connectMqttBroker();
        }
      } else if (this.myPeerCode) {
        this._generatedBeforeDbReady = false;
        localStorage.setItem("tukey_my_peer_code", this.myPeerCode);
      }

      if (window.state && window.state.globalSettings) {
        if (
          window.state.globalSettings.peerFriendsBackup &&
          typeof window.state.globalSettings.peerFriendsBackup === "object"
        ) {
          const curBackup = this.getSavedFriendsBackup();
          const mergedBackup = { ...window.state.globalSettings.peerFriendsBackup, ...curBackup };
          localStorage.setItem("tukey_peer_friends_backup", JSON.stringify(mergedBackup));
        }
        if (Array.isArray(window.state.globalSettings.deletedPeerCodes)) {
          const curDel = new Set(this.getDeletedPeerCodes());
          window.state.globalSettings.deletedPeerCodes.forEach((c) => {
            if (c) curDel.add(c);
          });
          localStorage.setItem("tukey_deleted_peer_codes", JSON.stringify(Array.from(curDel)));
        }
      }
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      try {
        if (window.state && window.state.chats) {
          const seenChatObjs = new Set();
          let addedAnySeen = false;
          for (const c of Object.values(window.state.chats)) {
            if (!c || typeof c !== "object" || seenChatObjs.has(c)) continue;
            seenChatObjs.add(c);
            const lists = [c.history, c.mainLineHistory];
            for (const arr of lists) {
              if (!Array.isArray(arr)) continue;
              for (const m of arr) {
                if (m && m.eventId && !this.seenEventIds.has(m.eventId)) {
                  this.seenEventIds.add(m.eventId);
                  addedAnySeen = true;
                }
              }
            }
          }
          if (addedAnySeen) {
            this.persistSeenEventIds();
          }
        }
      } catch (_) {}
      await this.persistPeerIdentityToGlobalSettings();
      await this.deduplicatePeerChatsInDb();
      await this.refreshAppChatAndContactsUI();
      this.subscribeAllKnownFriendsMqtt();
      this.publishMyRetainedPresence("online");
      this.publishMyRetainedProfile();
      this.syncAllSinglePeerChatProfiles();
      this.flushIncomingQueue();
      this.retryOutboxPackets();
      this.pollOnce();
      this.sendOnlinePingToFriends();
      this.syncAllPeerPresenceUI();
    },

    handleImmediatePresenceEvent: function (data) {
      if (!data || !data.type) return false;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const toCode = this.normalizePeerCode(data.toCode);
      if (toCode && toCode !== myCode) return true;
      if (Array.isArray(data.targetCodes) && !data.targetCodes.map((c) => this.normalizePeerCode(c)).includes(myCode)) {
        return true;
      }

      if (data.type === "peer_ack") {
        const fromCode = this.normalizePeerCode(data.fromCode);
        if (fromCode && fromCode !== myCode) {
          this.markPeerOnline(fromCode);
        }
        if (data.ackEventId) {
          this.removeFromOutboxQueue(data.ackEventId);
        }
        if (data.eventId) {
          this.ackEventsToServer([data.eventId]);
        }
        return true;
      }

      if (data.type === "online_ping") {
        const fromCode = this.normalizePeerCode(data.fromCode);
        if (fromCode && fromCode !== myCode) {
          if (!data.timestamp || Date.now() - data.timestamp < 30000) {
            this.markPeerOnline(fromCode);
            this.sendOnlinePongToPeer(fromCode);
            if (this.isAppDbReady()) {
              this.retryOutboxPackets(fromCode);
              this.publishRetainedMailboxForTarget(fromCode);
              this.syncSinglePeerChatProfileByCode(fromCode);
            }
          }
        }
        if (data.eventId) this.ackEventsToServer([data.eventId]);
        return true;
      }

      if (data.type === "online_pong") {
        const fromCode = this.normalizePeerCode(data.fromCode);
        if (fromCode && fromCode !== myCode) {
          if (!data.timestamp || Date.now() - data.timestamp < 30000) {
            this.markPeerOnline(fromCode);
            if (this.isAppDbReady()) {
              this.syncSinglePeerChatProfileByCode(fromCode);
            }
          }
        }
        if (data.eventId) this.ackEventsToServer([data.eventId]);
        return true;
      }

      if (data.type === "offline_ping") {
        const fromCode = this.normalizePeerCode(data.fromCode);
        if (fromCode && fromCode !== myCode) {
          if (!data.timestamp || Date.now() - data.timestamp < 30000) {
            this.markPeerOffline(fromCode);
          }
        }
        if (data.eventId) this.ackEventsToServer([data.eventId]);
        return true;
      }

      if (data.type === "peer_presence") {
        const pCode = this.normalizePeerCode(data.peerCode || data.fromCode);
        if (pCode && pCode !== myCode) {
          const isFresh = !data.timestamp || Date.now() - data.timestamp < 25000;
          if (data.status === "offline") {
            if (isFresh) this.markPeerOffline(pCode);
          } else if (data.status === "online") {
            if (isFresh) {
              this.markPeerOnline(pCode);
            } else {
              this.sendOnlinePingToPeer(pCode);
            }
          }
        }
        return true;
      }

      return false;
    },

    enqueueSingleEvent: function (evt) {
      if (!evt || !evt.type) return;
      if (this.handleImmediatePresenceEvent(evt)) return;

      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const toCode = this.normalizePeerCode(evt.toCode);
      if (toCode && toCode !== myCode) {
        if (evt.eventId) this.ackEventsToServer([evt.eventId]);
        return;
      }
      if (Array.isArray(evt.targetCodes) && !evt.targetCodes.map((c) => this.normalizePeerCode(c)).includes(myCode)) {
        if (evt.eventId) this.ackEventsToServer([evt.eventId]);
        return;
      }

      const incomingSender = this.normalizePeerCode(evt.fromCode || evt.peerCode);
      const isFreshPacket = !evt.timestamp || Date.now() - evt.timestamp < 25000;
      if (
        incomingSender &&
        incomingSender !== myCode &&
        !evt.isRetainedProfile &&
        isFreshPacket &&
        evt.type !== "offline_ping" &&
        !(evt.type === "peer_presence" && evt.status === "offline")
      ) {
        this.markPeerOnline(incomingSender);
      }

      if (evt.eventId) {
        this.ackEventsToServer([evt.eventId]);
        if (evt.fromCode || evt.peerCode) {
          this.sendPeerAck(evt.fromCode || evt.peerCode, evt.eventId);
        }
        if (this.seenEventIds.has(evt.eventId)) {
          return;
        }
        if (this.pendingIncomingQueue.some((q) => q && q.eventId === evt.eventId)) {
          return;
        }
      }

      if (evt.type === "group_member_update" && evt.groupId) {
        this.pendingIncomingQueue = this.pendingIncomingQueue.filter(
          (q) => !(q && q.type === "group_member_update" && String(q.groupId) === String(evt.groupId))
        );
      } else if (evt.type === "group_typing_status") {
        this.pendingIncomingQueue = this.pendingIncomingQueue.filter(
          (q) => !(q && q.type === "group_typing_status" && q.fromCode === evt.fromCode)
        );
      }

      const isUrgentChatEvt =
        evt.type === "message" ||
        evt.type === "group_message" ||
        evt.type === "group_typing_status" ||
        evt.type === "msg_edit" ||
        evt.type === "msg_delete";

      if (isUrgentChatEvt) {
        let insertIdx = this.pendingIncomingQueue.findIndex(
          (q) =>
            q &&
            (q.type === "group_member_update" ||
              q.type === "group_module_image" ||
              q.type === "profile_update")
        );
        if (insertIdx === -1) {
          this.pendingIncomingQueue.push(evt);
        } else {
          this.pendingIncomingQueue.splice(insertIdx, 0, evt);
        }
      } else {
        this.pendingIncomingQueue.push(evt);
      }
    },

    enqueueIncomingEvent: function (data) {
      if (!data || !data.type) return;
      if (this.handleImmediatePresenceEvent(data)) {
        return;
      }
      if (data.type === "mailbox_bundle" && Array.isArray(data.events)) {
        data.events.forEach((evt) => {
          this.enqueueSingleEvent(evt);
        });
      } else {
        this.enqueueSingleEvent(data);
      }
      if (this.isAppDbReady()) {
        this.flushIncomingQueue();
      }
    },

    flushIncomingQueue: async function () {
      if (this.isFlushingQueue) return;
      if (!this.isAppDbReady()) return;
      this.isFlushingQueue = true;
      try {
        while (this.pendingIncomingQueue.length > 0) {
          const evt = this.pendingIncomingQueue.shift();
          try {
            await this.handleIncomingEvent(evt);
          } catch (innerErr) {
            console.error("处理单条联机事件异常:", innerErr);
          }
        }
      } finally {
        this.isFlushingQueue = false;
        if (this.pendingIncomingQueue.length > 0 && this.isAppDbReady()) {
          this.flushIncomingQueue();
        }
      }
    },

    handleIncomingEvent: async function (data) {
      if (!data || !data.type) return;
      if (this.handleImmediatePresenceEvent(data)) return;
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const toCode = this.normalizePeerCode(data.toCode);

      if (toCode && toCode !== myCode) return;
      if (Array.isArray(data.targetCodes) && !data.targetCodes.map((c) => this.normalizePeerCode(c)).includes(myCode)) return;

      if (data.eventId) {
        if (this.seenEventIds.has(data.eventId)) {
          this.ackEventsToServer([data.eventId]);
          if (data.fromCode || data.peerCode) {
            this.sendPeerAck(data.fromCode || data.peerCode, data.eventId);
          }
          return;
        }
        this.markEventIdSeen(data.eventId);
        this.ackEventsToServer([data.eventId]);
        if (data.fromCode || data.peerCode) {
          this.sendPeerAck(data.fromCode || data.peerCode, data.eventId);
        }
      }

      if (data.type === "message") {
        await this.receivePeerMessage(data);
      } else if (data.type === "profile_update") {
        await this.receivePeerProfileUpdate(data);
      } else if (data.type === "friend_request") {
        await this.receiveFriendRequest(data);
      } else if (data.type === "friend_accept") {
        await this.receiveFriendAccept(data);
      } else if (data.type === "friend_remove") {
        await this.receiveFriendRemove(data);
      } else if (data.type === "group_invite") {
        await this.receiveGroupInvite(data);
      } else if (data.type === "group_join_accept") {
        await this.receiveGroupJoinAccept(data);
      } else if (data.type === "group_member_update") {
        await this.receiveGroupMemberUpdate(data);
      } else if (data.type === "group_message") {
        await this.receiveGroupMessage(data);
      } else if (data.type === "msg_edit") {
        await this.receiveMessageEdit(data);
      } else if (data.type === "msg_delete") {
        await this.receiveMessageDelete(data);
      } else if (data.type === "group_typing_status") {
        await this.receiveTypingStatus(data);
      } else if (data.type === "group_module_image") {
        await this.receiveGroupModuleImage(data);
      } else if (data.type === "peer_presence") {
        this.handleImmediatePresenceEvent(data);
      } else if (data.type === "tavern_game_sync") {
        await this.receiveTavernGameSync(data);
      }

      const senderPeer = data.fromCode || data.peerCode;
      if (senderPeer && senderPeer !== myCode) {
        this.retryOutboxPackets(senderPeer);
      }
    },

    _memIncomingReqs: null,
    _memIncomingGroupInvs: null,
    _memOutgoingReqs: null,

    getIncomingRequests: function () {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (Array.isArray(this._memIncomingReqs)) {
        return this._memIncomingReqs.slice();
      }
      try {
        const raw =
          localStorage.getItem("tukey_peer_in_reqs_" + myCode) ||
          localStorage.getItem("tukey_peer_in_reqs_" + this.getOrCreateMyPeerCode());
        if (!raw) {
          this._memIncomingReqs = [];
          return [];
        }
        const list = JSON.parse(raw);
        this._memIncomingReqs = Array.isArray(list) ? list : [];
        return this._memIncomingReqs.slice();
      } catch (e) {
        this._memIncomingReqs = [];
        return [];
      }
    },

    saveIncomingRequests: function (list) {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const safeList = Array.isArray(list) ? list.slice() : [];
      this._memIncomingReqs = safeList;
      const compactList = safeList.map((item) => {
        if (!item || typeof item !== "object") return item;
        const copy = Object.assign({}, item);
        if (typeof copy.fromAvatar === "string" && copy.fromAvatar.startsWith("data:") && copy.fromAvatar.length > 2048) {
          if (copy.fromCode && this.peerAvatarCache) {
            this.peerAvatarCache.set(this.normalizePeerCode(copy.fromCode), copy.fromAvatar);
          }
          copy.fromAvatar = "";
        }
        return copy;
      });
      try {
        localStorage.setItem("tukey_peer_in_reqs_" + myCode, JSON.stringify(compactList));
      } catch (e) {}
      this.updatePeerRequestBadges();
    },

    getIncomingGroupInvites: function () {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (Array.isArray(this._memIncomingGroupInvs)) {
        return this._memIncomingGroupInvs.slice();
      }
      try {
        const raw =
          localStorage.getItem("tukey_peer_grp_invs_" + myCode) ||
          localStorage.getItem("tukey_peer_grp_invs_" + this.getOrCreateMyPeerCode());
        if (!raw) {
          this._memIncomingGroupInvs = [];
          return [];
        }
        const list = JSON.parse(raw);
        this._memIncomingGroupInvs = Array.isArray(list) ? list : [];
        return this._memIncomingGroupInvs.slice();
      } catch (e) {
        this._memIncomingGroupInvs = [];
        return [];
      }
    },

    saveIncomingGroupInvites: function (list) {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const safeList = Array.isArray(list) ? list.slice() : [];
      this._memIncomingGroupInvs = safeList;
      const compactList = safeList.map((inv) => {
        if (!inv || typeof inv !== "object") return inv;
        const copy = Object.assign({}, inv);
        if (typeof copy.fromAvatar === "string" && copy.fromAvatar.startsWith("data:") && copy.fromAvatar.length > 2048) {
          copy.fromAvatar = "";
        }
        if (typeof copy.groupAvatar === "string" && copy.groupAvatar.startsWith("data:") && copy.groupAvatar.length > 2048) {
          copy.groupAvatar = "";
        }
        if (Array.isArray(copy.humanPeers)) {
          copy.humanPeers = copy.humanPeers.map((hp) => {
            if (!hp || typeof hp !== "object") return hp;
            const hpCopy = Object.assign({}, hp);
            if (typeof hpCopy.avatar === "string" && hpCopy.avatar.startsWith("data:") && hpCopy.avatar.length > 2048) {
              hpCopy.avatar = "";
            }
            return hpCopy;
          });
        }
        if (Array.isArray(copy.aiMembers)) {
          copy.aiMembers = copy.aiMembers.map((ai) => {
            if (!ai || typeof ai !== "object") return ai;
            const aiCopy = Object.assign({}, ai);
            if (typeof aiCopy.avatar === "string" && aiCopy.avatar.startsWith("data:") && aiCopy.avatar.length > 2048) {
              aiCopy.avatar = "";
            }
            return aiCopy;
          });
        }
        return copy;
      });
      try {
        localStorage.setItem("tukey_peer_grp_invs_" + myCode, JSON.stringify(compactList));
      } catch (e) {}
      this.updatePeerRequestBadges();
    },

    getOutgoingRequests: function () {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (this._memOutgoingReqs && typeof this._memOutgoingReqs === "object") {
        return Object.assign({}, this._memOutgoingReqs);
      }
      try {
        const raw =
          localStorage.getItem("tukey_peer_out_reqs_" + myCode) ||
          localStorage.getItem("tukey_peer_out_reqs_" + this.getOrCreateMyPeerCode());
        if (!raw) {
          this._memOutgoingReqs = {};
          return {};
        }
        const map = JSON.parse(raw);
        this._memOutgoingReqs = map && typeof map === "object" ? map : {};
        return Object.assign({}, this._memOutgoingReqs);
      } catch (e) {
        this._memOutgoingReqs = {};
        return {};
      }
    },

    saveOutgoingRequest: function (toCode, info) {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const normTo = this.normalizePeerCode(toCode);
      const map = this.getOutgoingRequests();
      map[normTo] = info;
      if (toCode && toCode !== normTo) {
        map[toCode] = info;
      }
      this._memOutgoingReqs = map;
      try {
        localStorage.setItem("tukey_peer_out_reqs_" + myCode, JSON.stringify(map));
      } catch (e) {}
    },

    ensurePeerModalHoisted: function () {
      const modal = document.getElementById("contact-peer-modal");
      if (!modal) return null;
      const host = document.getElementById("phone-screen") || document.body;
      if (host && modal.parentNode !== host) {
        host.appendChild(modal);
      }
      modal.style.zIndex = "20000";
      return modal;
    },

    updatePeerRequestBadges: function () {
      const total = this.getIncomingRequests().length + this.getIncomingGroupInvites().length;
      const applyBadge = (targetEl, badgeId, topPx, rightPx) => {
        if (!targetEl) return;
        let badge = document.getElementById(badgeId);
        if (total <= 0) {
          if (badge) badge.style.display = "none";
          return;
        }
        const computedPos = window.getComputedStyle(targetEl).position;
        if (!computedPos || computedPos === "static") {
          targetEl.style.position = "relative";
        }
        if (!badge) {
          badge = document.createElement("span");
          badge.id = badgeId;
          badge.style.cssText =
            "position:absolute;top:" +
            topPx +
            ";right:" +
            rightPx +
            ";min-width:16px;height:16px;padding:0 4px;border-radius:8px;background:var(--accent-color);color:var(--card-bg);font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;line-height:1;pointer-events:none;z-index:5;";
          targetEl.appendChild(badge);
        }
        badge.textContent = String(total);
        badge.style.display = "inline-flex";
      };
      applyBadge(document.getElementById("add-chat-btn"), "peer-req-badge-plus", "-2px", "-2px");
      applyBadge(document.getElementById("dropdown-choice-peer-btn"), "peer-req-badge-dropdown", "6px", "8px");
      const quickEntries = document.querySelectorAll(".contact-quick-entry");
      if (quickEntries && quickEntries[0]) {
        applyBadge(quickEntries[0], "peer-req-badge-newfriend", "6px", "6px");
      }
    },

    playNoticeAlertSound: function () {
      try {
        const soundPlayer = document.getElementById("notification-sound-player");
        const soundUrl =
          window.state &&
          window.state.globalSettings &&
          window.state.globalSettings.notificationSoundUrl;
        if (soundPlayer && soundUrl) {
          soundPlayer.src = soundUrl;
          soundPlayer.currentTime = 0;
          soundPlayer.play().catch(() => {});
        }
      } catch (e) {}
    },

    triggerMobileSystemNotification: async function (title, body, avatarUrl, meta) {
      try {
        const tag = (meta && meta.tag) || "peer_msg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
        const chatIdStr = (meta && meta.chatId) || (meta && meta.openRequests ? "__PEER_OPEN_REQUESTS__" : "");
        if (
          window.EPhoneNativeBridge &&
          typeof window.EPhoneNativeBridge.showNativeNotification === "function"
        ) {
          try {
            const ok = window.EPhoneNativeBridge.showNativeNotification(
              String(title || "新消息"),
              String(body || "收到一条新消息"),
              String(chatIdStr),
              String(tag)
            );
            if (ok !== false) return true;
          } catch (_) {}
        }
        if (!("Notification" in window)) return false;
        if (Notification.permission === "default") {
          try { await Notification.requestPermission(); } catch (_) {}
        }
        if (Notification.permission !== "granted") return false;

        const safeIcon = "./icon-192.png";
        const notifData = {
          chatId: (meta && meta.chatId) || "",
          openRequests: Boolean(meta && meta.openRequests)
        };
        const notifOpts = {
          body: body,
          icon: safeIcon,
          badge: "./icon-192.png",
          tag: tag,
          renotify: true,
          silent: false,
          vibrate: [200, 100, 200],
          data: notifData
        };
        const minimalOpts = {
          body: body,
          icon: safeIcon,
          tag: tag,
          data: notifData
        };

        let shown = false;
        if ("serviceWorker" in navigator) {
          const cachedReg = this._cachedSwReg || window.__cachedSwReg;
          if (cachedReg && typeof cachedReg.showNotification === "function") {
            try {
              await cachedReg.showNotification(title, notifOpts);
              shown = true;
            } catch (_) {
              try {
                await cachedReg.showNotification(title, minimalOpts);
                shown = true;
              } catch (_2) {}
            }
          }
          if (!shown) {
            try {
              const reg = await navigator.serviceWorker.getRegistration();
              if (reg && typeof reg.showNotification === "function") {
                this._cachedSwReg = reg;
                window.__cachedSwReg = reg;
                try {
                  await reg.showNotification(title, notifOpts);
                  shown = true;
                } catch (_) {
                  await reg.showNotification(title, minimalOpts);
                  shown = true;
                }
              }
            } catch (_) {}
          }
          if (!shown && navigator.serviceWorker.controller) {
            try {
              navigator.serviceWorker.controller.postMessage({
                type: "SHOW_PEER_NOTIFICATION",
                title: title,
                body: body,
                icon: safeIcon,
                tag: tag,
                chatId: notifData.chatId,
                openRequests: notifData.openRequests
              });
              shown = true;
            } catch (_) {}
          }
        }
        if (!shown) {
          try {
            const n = new Notification(title, minimalOpts);
            const self = this;
            n.onclick = function () {
              try { window.focus(); } catch (_) {}
              if (notifData.openRequests) {
                try { self.openPeerModal(); } catch (_) {}
              } else if (notifData.chatId && typeof window.openChat === "function") {
                try { window.openChat(notifData.chatId); } catch (_) {}
              }
              try { n.close(); } catch (_) {}
            };
            shown = true;
          } catch (_) {}
        }
        return shown;
      } catch (e) {
        return false;
      }
    },

    showPeerNotice: function (titleOrText, onClick, options) {
      const opts = options || {};
      const title = opts.title || "密友通知";
      const message = opts.message || titleOrText || "";
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
      const avatarUrl = opts.avatar || defaultAva;

      const isViewingThisChat =
        Boolean(
          opts.chatId &&
            document.getElementById("chat-interface-screen") &&
            document.getElementById("chat-interface-screen").classList.contains("active") &&
            window.state &&
            String(window.state.activeChatId) === String(opts.chatId)
        );

      const isBgNow = Boolean(
        document.hidden ||
        (typeof window.isEPhoneAppInBackground === "function" && window.isEPhoneAppInBackground())
      );

      const renderInAppBanner = () => {
        if (isViewingThisChat) {
          return;
        }
        this.playNoticeAlertSound();

        const bar = document.getElementById("notification-bar");
        const avatarImg = document.getElementById("notification-avatar");
        const contentDiv = document.getElementById("notification-content");

        if (bar && contentDiv) {
          if (avatarImg) {
            avatarImg.removeAttribute("data-vault-ref");
            avatarImg.removeAttribute("data-vault-hydrated-src");
            avatarImg.removeAttribute("data-vault-pending");
            if (typeof avatarUrl === "string" && avatarUrl.startsWith("vault://")) {
              avatarImg.setAttribute("data-vault-ref", avatarUrl);
              avatarImg.setAttribute("data-vault-pending", "1");
              avatarImg.setAttribute("src", avatarUrl);
            } else {
              avatarImg.src = avatarUrl;
            }
          }
          const nameEl = contentDiv.querySelector(".name");
          const msgEl = contentDiv.querySelector(".message");
          if (nameEl) nameEl.textContent = title;
          if (msgEl) msgEl.textContent = message;

          bar.classList.remove("visible", "notif-anim-replay");
          const newBar = bar.cloneNode(true);
          newBar.classList.remove("visible", "notif-anim-replay");
          newBar.style.zIndex = "20005";
          newBar.style.pointerEvents = "auto";
          newBar.style.cursor = "pointer";
          bar.parentNode.replaceChild(newBar, bar);

          if (typeof window.hydrateDomVaultImages === "function") {
            window.hydrateDomVaultImages(newBar);
          }

          let handledTap = false;
          const triggerBarAction = (ev) => {
            if (handledTap) return;
            handledTap = true;
            if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
            newBar.classList.remove("visible", "notif-anim-replay");
            if (typeof onClick === "function") {
              try { onClick(); } catch (_) {}
            } else if (opts.openRequests) {
              try { this.openPeerModal(); } catch (_) {}
            } else if (opts.chatId && typeof window.openChat === "function") {
              try { window.openChat(opts.chatId); } catch (_) {}
            }
          };

          newBar.addEventListener("click", triggerBarAction);

          void newBar.offsetWidth;
          newBar.classList.add("visible", "notif-anim-replay");
          if (this.noticeTimer) clearTimeout(this.noticeTimer);
          const holdMs = opts.openRequests ? 10000 : 4500;
          this.noticeTimer = setTimeout(() => {
            newBar.classList.remove("visible", "notif-anim-replay");
          }, holdMs);
        }
      };

      if (isBgNow) {
        this.playNoticeAlertSound();
        this.triggerMobileSystemNotification(title, message, avatarUrl, opts);
        return;
      }

      if (typeof window.probeIsEPhoneAppInBackgroundAsync === "function") {
        window.probeIsEPhoneAppInBackgroundAsync().then((bgConfirmed) => {
          if (bgConfirmed) {
            this.playNoticeAlertSound();
            this.triggerMobileSystemNotification(title, message, avatarUrl, opts);
          } else {
            renderInAppBanner();
          }
        }).catch(() => {
          renderInAppBanner();
        });
        return;
      }

      renderInAppBanner();
    },

    ensureDefaultGroupId: async function () {
      if (typeof window.ensureDefaultContactGroup === "function") {
        try {
          return await window.ensureDefaultContactGroup();
        } catch (e) {}
      }
      if (!window.db || !window.db.qzoneGroups) return 1;
      try {
        const groups = await window.db.qzoneGroups.toArray();
        if (groups.length === 0) {
          return await window.db.qzoneGroups.add({ name: "我的好友", order: 0 });
        }
        const def = groups.find((g) => g.name === "我的好友") || groups[0];
        return def.id;
      } catch (e) {
        return 1;
      }
    },

    refreshAppChatAndContactsUI: async function () {
      if (this._refreshAppUITimer) {
        clearTimeout(this._refreshAppUITimer);
      }
      return new Promise((resolve) => {
        this._refreshAppUITimer = setTimeout(async () => {
          this._refreshAppUITimer = null;
          if (typeof window.renderChatListProxy === "function") {
            try {
              await window.renderChatListProxy();
            } catch (e) {}
          } else if (typeof window.renderChatList === "function") {
            try {
              await window.renderChatList();
            } catch (e) {}
          }
          const contactsView = document.getElementById("contacts-view");
          const contactsScreen = document.getElementById("contacts-screen");
          const isContactsActive = Boolean(
            (contactsView && contactsView.classList.contains("active")) ||
            (contactsScreen && contactsScreen.classList.contains("active"))
          );
          if (isContactsActive) {
            if (typeof window.renderContactsScreen === "function") {
              try {
                await window.renderContactsScreen();
              } catch (e) {}
            }
          }
          this.syncAllPeerPresenceUI();
          resolve();
        }, 120);
      });
    },

    deduplicatePeerChatsInDb: async function () {
      if (!window.db || !window.db.chats) return;
      try {
        const myCode = this.getOrCreateMyPeerCode();
        const allChats = await window.db.chats.toArray();
        const byPeerCode = new Map();
        const byGroupId = new Map();

        for (const c of allChats) {
          if (!c) continue;
          if (c.roleType === "peer" && !c.isGroup && c.peerCode) {
            if (!byPeerCode.has(c.peerCode)) byPeerCode.set(c.peerCode, []);
            byPeerCode.get(c.peerCode).push(c);
          } else if (c.isGroup) {
            const hasRealPeer =
              Boolean(c.isPeerGroup) ||
              Boolean(c.peerGroupId) ||
              (Array.isArray(c.members) &&
                c.members.some((m) => m && (m.isPeerMember || m.roleType === "peer" || Boolean(m.peerCode)))) ||
              (Array.isArray(c.settings?.peerMembers) && c.settings.peerMembers.length > 0) ||
              Boolean(c.settings?.soloLineConfig);
            if (hasRealPeer) {
              c.isPeerGroup = true;
              if (c.peerGroupId) {
                if (!byGroupId.has(c.peerGroupId)) byGroupId.set(c.peerGroupId, []);
                byGroupId.get(c.peerGroupId).push(c);
              }
            }
          }
        }

        let changed = false;

        const mergeChatHistories = (memHist, dbHist, chatObj) => {
          const delSet = new Set(
            Array.isArray(chatObj?.settings?.deletedMessageTimestamps)
              ? chatObj.settings.deletedMessageTimestamps.map((t) => String(t))
              : []
          );
          const clearedAt = Number(chatObj?.settings?.historyClearedAt) || 0;
          const isMsgValid = (m) => {
            if (!m) return false;
            if (delSet.has(String(m.timestamp))) return false;
            if (clearedAt > 0 && (Number(m.timestamp) || 0) <= clearedAt) return false;
            return true;
          };
          const a = Array.isArray(memHist) ? memHist.filter(isMsgValid) : [];
          const b = Array.isArray(dbHist) ? dbHist.filter(isMsgValid) : [];
          if (a.length === 0) return b;
          if (b.length === 0) return a;
          const map = new Map();
          const getKey = (m) => {
            if (!m) return "";
            if (m.eventId) return "evt_" + m.eventId;
            const cStr = typeof m.content === "string" ? m.content.slice(0, 120) : JSON.stringify(m.content || "").slice(0, 120);
            return `${m.role}_${m.timestamp}_${m.type || ""}_${cStr}`;
          };
          for (const m of b) {
            if (m) map.set(getKey(m), m);
          }
          for (const m of a) {
            if (m) map.set(getKey(m), m);
          }
          return Array.from(map.values()).sort((x, y) => (x.timestamp || 0) - (y.timestamp || 0));
        };

        const groupNamesByPeer = new Map();
        const groupAvasByPeer = new Map();
        for (const c of allChats) {
          if (!c || !c.isGroup || !Array.isArray(c.members)) continue;
          for (const m of c.members) {
            if (!m || !(m.isPeerMember || m.roleType === "peer" || m.peerCode)) continue;
            const mCode = this.normalizePeerCode(m.peerCode);
            if (!mCode || mCode === this.normalizePeerCode(myCode)) continue;
            if (!groupNamesByPeer.has(mCode)) groupNamesByPeer.set(mCode, new Set());
            if (!groupAvasByPeer.has(mCode)) groupAvasByPeer.set(mCode, new Set());
            if (m.groupNickname && !this.isGenericPeerName(m.groupNickname)) {
              groupNamesByPeer.get(mCode).add(m.groupNickname.trim());
            }
            if (m.avatar && !this.isPlaceholderAvatar(m.avatar)) {
              groupAvasByPeer.get(mCode).add(m.avatar);
            }
          }
        }
        const outMapForRepair = this.getOutgoingRequests();
        const inListForRepair = this.getIncomingRequests();

        for (const [peerCode, list] of byPeerCode.entries()) {
          if (list.length <= 1) {
            const only = list[0];
            if (only) {
              let itemChanged = false;
              const normPCode = this.normalizePeerCode(peerCode);
              if (only.myPeerCode !== myCode) {
                only.myPeerCode = myCode;
                itemChanged = true;
              }
              if (only.inMessageList === undefined) {
                only.inMessageList = true;
                itemChanged = true;
              }
              const existingMem = window.state && window.state.chats && (window.state.chats[only.id] || window.state.chats[String(only.id)]);
              if (existingMem && Array.isArray(existingMem.history) && existingMem.history.length > 0) {
                const merged = mergeChatHistories(existingMem.history, only.history, existingMem || only);
                if (merged.length > (only.history || []).length) {
                  only.history = merged;
                  itemChanged = true;
                }
              }

              const grpNamesSet = groupNamesByPeer.get(normPCode) || new Set();
              const grpAvasSet = groupAvasByPeer.get(normPCode) || new Set();
              const outRec = outMapForRepair[normPCode] || outMapForRepair[peerCode] || null;
              const inRec = inListForRepair.find((r) => r && this.normalizePeerCode(r.fromCode) === normPCode) || null;

              let singleHistName = "";
              let singleHistAva = "";
              if (Array.isArray(only.history)) {
                for (let hi = only.history.length - 1; hi >= 0; hi--) {
                  const hm = only.history[hi];
                  if (!hm || hm.role !== "assistant") continue;
                  const candN = (hm.senderName || hm.sender || "").trim();
                  if (!singleHistName && candN && !this.isGenericPeerName(candN) && !grpNamesSet.has(candN)) {
                    singleHistName = candN;
                  }
                  const candA = hm.senderAvatar || "";
                  if (!singleHistAva && candA && !this.isPlaceholderAvatar(candA) && !grpAvasSet.has(candA)) {
                    singleHistAva = candA;
                  }
                  if (singleHistName && singleHistAva) break;
                }
              }
              const initFriendName =
                (inRec && !this.isGenericPeerName(inRec.fromName) ? inRec.fromName.trim() : "") ||
                (outRec && !this.isGenericPeerName(outRec.remarkName) ? outRec.remarkName.trim() : "");
              const initFriendAva =
                inRec && !this.isPlaceholderAvatar(inRec.fromAvatar) ? inRec.fromAvatar : "";

              const recovered1v1Name = singleHistName || initFriendName;
              if (recovered1v1Name && (this.isGenericPeerName(only.name) || grpNamesSet.has((only.name || "").trim())) && only.name !== recovered1v1Name) {
                only.name = recovered1v1Name;
                itemChanged = true;
              }
              if (!only.settings) only.settings = {};
              const recovered1v1Ava = singleHistAva || initFriendAva;
              if (recovered1v1Ava && (this.isPlaceholderAvatar(only.settings.aiAvatar) || grpAvasSet.has(only.settings.aiAvatar)) && only.settings.aiAvatar !== recovered1v1Ava) {
                only.settings.aiAvatar = recovered1v1Ava;
                itemChanged = true;
              }
              if (only.settings.remarkName) {
                const remTrim = only.settings.remarkName.trim();
                if (!only.settings.hasCustomRemark || remTrim === only.name || this.isGenericPeerName(remTrim) || grpNamesSet.has(remTrim)) {
                  only.settings.remarkName = "";
                  only.settings.hasCustomRemark = false;
                  itemChanged = true;
                }
              }
              if (Array.isArray(only.history)) {
                for (const hm of only.history) {
                  if (hm && hm.role === "assistant") {
                    if (only.name && !this.isGenericPeerName(only.name) && hm.senderName !== only.name) {
                      hm.senderName = only.name;
                      hm.sender = only.name;
                      itemChanged = true;
                    }
                    if (only.settings.aiAvatar && !this.isPlaceholderAvatar(only.settings.aiAvatar) && hm.senderAvatar !== only.settings.aiAvatar) {
                      hm.senderAvatar = only.settings.aiAvatar;
                      itemChanged = true;
                    }
                  }
                }
              }

              if (window.state && window.state.chats) {
                window.state.chats[only.id] = only;
                window.state.chats[String(only.id)] = only;
              }
              this.saveFriendToBackup(only);
              if (itemChanged) {
                changed = true;
                await window.db.chats.put(only);
              }
            }
            continue;
          }

          changed = true;
          list.sort((a, b) => {
            const lenA = Array.isArray(a.history) ? a.history.length : 0;
            const lenB = Array.isArray(b.history) ? b.history.length : 0;
            if (lenA !== lenB) return lenB - lenA;
            return (a.createdAt || 0) - (b.createdAt || 0);
          });

          const primary = list[0];
          primary.myPeerCode = myCode;
          primary.inMessageList = true;
          const mergedHistory = [];
          const seenKeys = new Set();

          for (const chatItem of list) {
            const memPeer = window.state && window.state.chats && (window.state.chats[chatItem.id] || window.state.chats[String(chatItem.id)]);
            const combinedItemHist = memPeer ? mergeChatHistories(memPeer.history, chatItem.history, memPeer || chatItem) : (chatItem.history || []);
            for (const msg of combinedItemHist) {
              if (!msg) continue;
              const key = msg.eventId || `${msg.role}_${msg.timestamp}_${msg.content}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                mergedHistory.push(msg);
              }
            }
          }
          mergedHistory.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
          primary.history = mergedHistory;

          await window.db.chats.put(primary);
          if (window.state && window.state.chats) {
            window.state.chats[primary.id] = primary;
            window.state.chats[String(primary.id)] = primary;
          }
          this.saveFriendToBackup(primary);

          for (let i = 1; i < list.length; i++) {
            const dup = list[i];
            if (dup && dup.id !== primary.id) {
              await window.db.chats.delete(dup.id);
              if (window.state && window.state.chats) {
                delete window.state.chats[dup.id];
              }
            }
          }
        }

        const backupFriends = this.getSavedFriendsBackup();
        for (const [peerCode, info] of Object.entries(backupFriends)) {
          if (!peerCode || peerCode === myCode || this.isPeerDeletedByUser(peerCode)) continue;
          if (!byPeerCode.has(peerCode)) {
            await this.createOrUpdatePeerChatSession(
              peerCode,
              info.name || "密友",
              info.avatar || "",
              info.groupId || null,
              info.hasCustomRemark ? (info.remarkName || "") : "",
              info.avatarFrame || ""
            );
            changed = true;
          }
        }

        for (const [pGroupId, list] of byGroupId.entries()) {
          if (list.length <= 1) {
            const onlyGrp = list[0];
            if (onlyGrp && window.state && window.state.chats) {
              const existingGrpMem = window.state.chats[onlyGrp.id] || window.state.chats[String(onlyGrp.id)];
              if (existingGrpMem) {
                const memReadTs = Math.max(Number(existingGrpMem.lastReadTimestamp) || 0, Number(existingGrpMem.settings && existingGrpMem.settings.lastReadTimestamp) || 0);
                const dbReadTs = Math.max(Number(onlyGrp.lastReadTimestamp) || 0, Number(onlyGrp.settings && onlyGrp.settings.lastReadTimestamp) || 0);
                if (memReadTs > dbReadTs) {
                  onlyGrp.lastReadTimestamp = memReadTs;
                  if (onlyGrp.settings) onlyGrp.settings.lastReadTimestamp = memReadTs;
                }
                if (existingGrpMem.unreadCount === 0 && (onlyGrp.unreadCount || 0) > 0) {
                  const dbHistLen = Array.isArray(onlyGrp.history) ? onlyGrp.history.length : 0;
                  const memHistLen = Array.isArray(existingGrpMem.history) ? existingGrpMem.history.length : 0;
                  if (dbHistLen <= memHistLen) {
                    onlyGrp.unreadCount = 0;
                  }
                }
                if (existingGrpMem.activeLineMode === "solo") {
                  onlyGrp.activeLineMode = existingGrpMem.activeLineMode;
                  onlyGrp.isWatchingSoloLine = existingGrpMem.isWatchingSoloLine;
                  onlyGrp.viewingPeerSoloThread = existingGrpMem.viewingPeerSoloThread;
                  onlyGrp.mainGroupName = existingGrpMem.mainGroupName || onlyGrp.mainGroupName || onlyGrp.name;
                  onlyGrp.mainLineHistory = Array.isArray(existingGrpMem.mainLineHistory) ? existingGrpMem.mainLineHistory : onlyGrp.mainLineHistory;
                  onlyGrp.history = Array.isArray(existingGrpMem.history) ? existingGrpMem.history : onlyGrp.history;
                  if (existingGrpMem.settings && existingGrpMem.settings.soloLineConfig) {
                    if (!onlyGrp.settings) onlyGrp.settings = {};
                    onlyGrp.settings.soloLineConfig = existingGrpMem.settings.soloLineConfig;
                  }
                } else if (Array.isArray(existingGrpMem.history) && existingGrpMem.history.length > 0) {
                  const merged = mergeChatHistories(existingGrpMem.history, onlyGrp.history, existingGrpMem || onlyGrp);
                  if (merged.length > (onlyGrp.history || []).length) {
                    onlyGrp.history = merged;
                    try { await window.db.chats.put(onlyGrp); } catch (_) {}
                  }
                }
              }
              if (typeof window.reconcileChatUnreadWithReadState === "function") {
                window.reconcileChatUnreadWithReadState(onlyGrp);
              }
              window.state.chats[onlyGrp.id] = onlyGrp;
              window.state.chats[String(onlyGrp.id)] = onlyGrp;
            }
            continue;
          }
          changed = true;
          list.sort((a, b) => {
            const lenA = Array.isArray(a.history) ? a.history.length : 0;
            const lenB = Array.isArray(b.history) ? b.history.length : 0;
            return lenB - lenA;
          });
          const primary = list[0];
          primary.myPeerCode = myCode;
          const existingPrimaryMem = window.state && window.state.chats && (window.state.chats[primary.id] || window.state.chats[String(primary.id)]);
          const mergedHistory = [];
          const seenKeys = new Set();
          let maxLastReadTs = Math.max(Number(primary.lastReadTimestamp) || 0, Number(primary.settings && primary.settings.lastReadTimestamp) || 0);
          let anyMarkedRead = primary.unreadCount === 0 || (existingPrimaryMem && existingPrimaryMem.unreadCount === 0);
          for (const chatItem of list) {
            const memGrp = window.state && window.state.chats && (window.state.chats[chatItem.id] || window.state.chats[String(chatItem.id)]);
            maxLastReadTs = Math.max(
              maxLastReadTs,
              Number(chatItem.lastReadTimestamp) || 0,
              Number(chatItem.settings && chatItem.settings.lastReadTimestamp) || 0,
              Number(memGrp && memGrp.lastReadTimestamp) || 0,
              Number(memGrp && memGrp.settings && memGrp.settings.lastReadTimestamp) || 0
            );
            if (chatItem.unreadCount === 0 || (memGrp && memGrp.unreadCount === 0)) {
              anyMarkedRead = true;
            }
            const baseHist = (memGrp && memGrp.activeLineMode === "solo" && Array.isArray(memGrp.mainLineHistory))
              ? memGrp.mainLineHistory
              : (memGrp ? memGrp.history : []);
            const itemHist = (chatItem.activeLineMode === "solo" && Array.isArray(chatItem.mainLineHistory))
              ? chatItem.mainLineHistory
              : (chatItem.history || []);
            const combinedGrpHist = mergeChatHistories(baseHist, itemHist, memGrp || chatItem);
            for (const msg of combinedGrpHist) {
              if (!msg) continue;
              const key = msg.eventId || `${msg.role}_${msg.timestamp}_${msg.content}`;
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                mergedHistory.push(msg);
              }
            }
          }
          mergedHistory.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
          if (maxLastReadTs > 0) {
            primary.lastReadTimestamp = maxLastReadTs;
            if (!primary.settings) primary.settings = {};
            primary.settings.lastReadTimestamp = maxLastReadTs;
          }
          if (anyMarkedRead) {
            primary.unreadCount = 0;
          }
          if (existingPrimaryMem && existingPrimaryMem.activeLineMode === "solo") {
            primary.activeLineMode = existingPrimaryMem.activeLineMode;
            primary.isWatchingSoloLine = existingPrimaryMem.isWatchingSoloLine;
            primary.viewingPeerSoloThread = existingPrimaryMem.viewingPeerSoloThread;
            primary.mainGroupName = existingPrimaryMem.mainGroupName || primary.mainGroupName || primary.name;
            primary.mainLineHistory = mergedHistory;
            primary.history = Array.isArray(existingPrimaryMem.history) ? existingPrimaryMem.history : primary.history;
          } else {
            primary.history = mergedHistory;
          }
          if (typeof window.reconcileChatUnreadWithReadState === "function") {
            window.reconcileChatUnreadWithReadState(primary);
          }
          await window.db.chats.put(primary);
          if (window.state && window.state.chats) {
            window.state.chats[primary.id] = primary;
            window.state.chats[String(primary.id)] = primary;
          }
          for (let i = 1; i < list.length; i++) {
            const dup = list[i];
            if (dup && dup.id !== primary.id) {
              await window.db.chats.delete(dup.id);
              if (window.state && window.state.chats) {
                delete window.state.chats[dup.id];
              }
            }
          }
        }

        await this.repairAllPeerGroupMembersAndHistory();
        if (changed) {
          await this.refreshAppChatAndContactsUI();
        }
      } catch (e) {}
    },

    findPeerChatByCodeAsync: async function (peerCode) {
      if (!peerCode) return null;
      const matches = [];
      if (window.state && window.state.chats) {
        for (const chat of Object.values(window.state.chats)) {
          if (chat && chat.roleType === "peer" && !chat.isGroup && chat.peerCode === peerCode) {
            matches.push(chat);
          }
        }
      }
      if (matches.length > 0) {
        matches.sort((a, b) => ((b.history || []).length - (a.history || []).length));
        return matches[0];
      }
      if (window.db && window.db.chats) {
        try {
          const allDbChats = await window.db.chats.toArray();
          const dbMatches = allDbChats.filter(
            (c) => c && c.roleType === "peer" && !c.isGroup && c.peerCode === peerCode
          );
          if (dbMatches.length > 0) {
            dbMatches.sort((a, b) => ((b.history || []).length - (a.history || []).length));
            const found = dbMatches[0];
            if (!window.state) window.state = {};
            if (!window.state.chats) window.state.chats = {};
            window.state.chats[found.id] = found;
            return found;
          }
        } catch (e) {}
      }
      return null;
    },

    findPeerGroupChatByIdAsync: async function (groupId) {
      if (!groupId && groupId !== 0) return null;
      const groupIdStr = String(groupId);
      const localId = this.getLocalGroupChatId(groupId);
      if (window.state && window.state.chats) {
        if (window.state.chats[localId]) return window.state.chats[localId];
        if (window.state.chats[groupId]) return window.state.chats[groupId];
        for (const chat of Object.values(window.state.chats)) {
          if (
            chat &&
            chat.isGroup &&
            (String(chat.peerGroupId) === groupIdStr ||
              String(chat.id) === groupIdStr ||
              String(chat.id) === String(localId))
          ) {
            return chat;
          }
        }
      }
      if (window.db && window.db.chats) {
        try {
          const allDbChats = await window.db.chats.toArray();
          const found = allDbChats.find(
            (c) =>
              c &&
              c.isGroup &&
              (String(c.peerGroupId) === groupIdStr ||
                String(c.id) === groupIdStr ||
                String(c.id) === String(localId))
          );
          if (found) {
            if (!window.state) window.state = {};
            if (!window.state.chats) window.state.chats = {};
            window.state.chats[found.id] = found;
            window.state.chats[String(found.id)] = found;
            return found;
          }
        } catch (e) {}
      }
      return null;
    },

    getLocalGroupChatId: function (sharedGroupId) {
      return String(sharedGroupId);
    },

    createOrUpdatePeerChatSession: async function (
      peerCode,
      peerName,
      peerAvatar,
      groupId,
      remarkName,
      peerAvatarFrame
    ) {
      const myCode = this.getOrCreateMyPeerCode();
      const existing = await this.findPeerChatByCodeAsync(peerCode);
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
      const myProfile = this.getMyProfile();
      const isGeneric = (n) => !n || n === "我" || n === "密友" || n === "你的昵称" || n === "点击修改昵称";
      const cleanPeerName = peerName && !isGeneric(peerName) ? peerName.trim() : "";
      const cleanRemark = remarkName && !isGeneric(remarkName) ? remarkName.trim() : "";
      const finalName = cleanPeerName || cleanRemark || peerName || remarkName || "密友";
      const finalRemark = cleanRemark && cleanRemark !== finalName ? cleanRemark : "";
      const normalizedPeerAva = await this.normalizeIncomingPeerMedia(peerAvatar, "avatar");
      const normalizedPeerFrame = await this.normalizeIncomingPeerMedia(peerAvatarFrame, "frame");
      const finalAva = normalizedPeerAva || defaultAva;
      const finalGroupId = groupId || (await this.ensureDefaultGroupId());

      this.unmarkPeerDeletedByUser(peerCode);

      if (existing) {
        const isPlaceholderAva = (a) => this.isPlaceholderAvatar(a);
        if (cleanPeerName) {
          existing.name = cleanPeerName;
        } else if (cleanRemark && isGeneric(existing.name)) {
          existing.name = cleanRemark;
        }
        if (!existing.settings) existing.settings = {};
        if (cleanRemark && cleanRemark !== existing.name) {
          existing.settings.remarkName = cleanRemark;
        } else if (!existing.settings.hasCustomRemark) {
          existing.settings.remarkName = "";
        }
        if (normalizedPeerAva && (!isPlaceholderAva(normalizedPeerAva) || !existing.settings.aiAvatar || isPlaceholderAva(existing.settings.aiAvatar))) {
          existing.settings.aiAvatar = normalizedPeerAva;
        } else if (!existing.settings.aiAvatar || isPlaceholderAva(existing.settings.aiAvatar)) {
          existing.settings.aiAvatar = defaultAva;
        }
        if (normalizedPeerFrame) {
          existing.settings.aiAvatarFrame = normalizedPeerFrame;
        }
        if (groupId) existing.groupId = groupId;
        existing.myPeerCode = myCode;
        existing.inMessageList = true;
        if (!window.state) window.state = {};
        if (!window.state.chats) window.state.chats = {};
        window.state.chats[existing.id] = existing;
        if (window.db && window.db.chats) {
          await window.db.chats.put(existing);
        }
        this.saveFriendToBackup(existing);
        await this.refreshAppChatAndContactsUI();
        return existing;
      }

      const safeTarget = peerCode.replace(/[^a-zA-Z0-9]/g, "");
      const newId = "chat_peer_" + safeTarget;

      const newPeerChat = {
        id: newId,
        name: finalName,
        roleType: "peer",
        isGroup: false,
        isPinned: false,
        groupId: finalGroupId,
        inMessageList: true,
        peerCode: peerCode,
        myPeerCode: myCode,
        unreadCount: 0,
        createdAt: Date.now(),
        history: [],
        settings: {
          remarkName: finalRemark,
          hasCustomRemark: false,
          aiAvatar: finalAva,
          aiAvatarFrame: normalizedPeerFrame || "",
          aiCocPanel: this.sanitizeCocPanelForPeerUI(null),
          myName: myProfile.name,
          myAvatar: myProfile.avatar,
          myAvatarFrame: myProfile.myAvatarFrame || "",
          background: "",
          theme: "default",
          fontSize: 13,
          customCss: ""
        }
      };

      if (!window.state) window.state = {};
      if (!window.state.chats) window.state.chats = {};
      window.state.chats[newId] = newPeerChat;

      if (window.db && window.db.chats) {
        await window.db.chats.put(newPeerChat);
      }

      this.saveFriendToBackup(newPeerChat);
      await this.refreshAppChatAndContactsUI();
      return newPeerChat;
    },

    receiveFriendRequest: async function (data) {
      const fromCode = this.normalizePeerCode(data && data.fromCode);
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      if (!fromCode || fromCode === myCode) return;

      const list = this.getIncomingRequests();
      const existingIdx = list.findIndex((r) => this.normalizePeerCode(r.fromCode) === fromCode);
      const cleanFromAva = await this.normalizeIncomingPeerMedia(data.fromAvatar, "avatar");
      const cleanFromFrame = await this.normalizeIncomingPeerMedia(data.fromAvatarFrame, "frame");
      const reqItem = {
        fromCode: fromCode,
        fromName: data.fromName || "密友",
        fromAvatar:
          cleanFromAva ||
          (this.peerAvatarCache && this.peerAvatarCache.get(fromCode)) ||
          window.defaultAvatar ||
          "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
        fromAvatarFrame: cleanFromFrame || "",
        timestamp: data.timestamp || Date.now()
      };
      if (existingIdx >= 0) {
        list[existingIdx] = reqItem;
      } else {
        list.unshift(reqItem);
      }
      this.saveIncomingRequests(list);
      this.renderFriendRequestsUI();

      this.showPeerNotice(
        "请求添加你为密友，点击处理",
        () => {
          this.openPeerModal();
        },
        {
          title: reqItem.fromName,
          message: "请求添加你为密友，点击处理",
          avatar: reqItem.fromAvatar,
          openRequests: true,
          tag: "peer_req_" + fromCode
        }
      );

      const isFreshReq = !data.timestamp || Math.abs(Date.now() - Number(data.timestamp)) < 120000;
      const modal = this.ensurePeerModalHoisted();
      if (isFreshReq && (!modal || !modal.classList.contains("visible"))) {
        await this.openPeerModal();
      }
    },

    acceptFriendRequest: async function (fromCode) {
      const normFrom = this.normalizePeerCode(fromCode);
      if (!normFrom) return;
      this.ensureNotificationPermission();

      const list = this.getIncomingRequests();
      const reqItem = list.find((r) => this.normalizePeerCode(r.fromCode) === normFrom);
      const remaining = list.filter((r) => this.normalizePeerCode(r.fromCode) !== normFrom);
      this.saveIncomingRequests(remaining);
      this.renderFriendRequestsUI();

      const groupSelect = document.getElementById("peer-friend-group-select");
      let selectedGroupId = null;
      if (groupSelect && groupSelect.value) {
        selectedGroupId = parseInt(groupSelect.value, 10) || null;
      }
      if (!selectedGroupId) {
        selectedGroupId = await this.ensureDefaultGroupId();
      }

      const nameInput = document.getElementById("peer-friend-name-input");
      const customRemark = nameInput && nameInput.value.trim() ? nameInput.value.trim() : "";

      const friendName = (reqItem && reqItem.fromName) || "密友";
      const friendAvatar = reqItem && reqItem.fromAvatar ? reqItem.fromAvatar : "";
      const friendFrame = reqItem && reqItem.fromAvatarFrame ? reqItem.fromAvatarFrame : "";

      const peerChat = await this.createOrUpdatePeerChatSession(
        fromCode,
        friendName,
        friendAvatar,
        selectedGroupId,
        customRemark,
        friendFrame
      );

      const myCode = this.getOrCreateMyPeerCode();
      const myProfile = this.getMyProfile();
      const smallAva = await this.compressAvatarForWire(myProfile.avatar);
      const wireFrame = await this.compressAvatarFrameForWire(myProfile.myAvatarFrame || "");

      const acceptPayload = {
        type: "friend_accept",
        eventId: "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),
        fromCode: myCode,
        toCode: fromCode,
        fromName: myProfile.name,
        fromAvatar: smallAva,
        fromAvatarFrame: wireFrame,
        timestamp: Date.now()
      };

      this.dispatchPacketToNetwork(fromCode, acceptPayload, "/api/peer/request", true);

      if (remaining.length === 0 && this.getIncomingGroupInvites().length === 0) {
        this.closePeerModal();
      }
      this.showPeerNotice(
        "已同意 " + friendName + " 的好友申请",
        () => {
          if (peerChat && typeof window.openChat === "function") {
            window.openChat(peerChat.id);
          }
        },
        {
          title: friendName,
          message: "已成为你的密友，点击发起聊天",
          avatar: friendAvatar,
          chatId: peerChat ? peerChat.id : ""
        }
      );
    },

    rejectFriendRequest: function (fromCode) {
      const normFrom = this.normalizePeerCode(fromCode);
      if (!normFrom) return;
      const list = this.getIncomingRequests().filter((r) => this.normalizePeerCode(r.fromCode) !== normFrom);
      this.saveIncomingRequests(list);
      this.renderFriendRequestsUI();
    },

    receiveFriendAccept: async function (data) {
      const fromCode = data.fromCode;
      const myCode = this.getOrCreateMyPeerCode();
      if (!fromCode || fromCode === myCode) return;

      const outMap = this.getOutgoingRequests();
      const savedOut = outMap[fromCode];
      if (!savedOut && this.isPeerDeletedByUser(fromCode)) return;
      const safeOut = savedOut || {};
      const peerName = data.fromName || safeOut.remarkName || "密友";
      const remarkName = safeOut.remarkName || "";
      const groupId = safeOut.groupId || (await this.ensureDefaultGroupId());

      const peerChat = await this.createOrUpdatePeerChatSession(
        fromCode,
        peerName,
        data.fromAvatar,
        groupId,
        remarkName,
        data.fromAvatarFrame || ""
      );

      this.showPeerNotice(
        "已同意你的好友申请",
        () => {
          if (peerChat && typeof window.openChat === "function") {
            window.openChat(peerChat.id);
          }
        },
        {
          title: remarkName || peerName,
          message: "已同意你的密友申请，点击开始聊天",
          avatar: data.fromAvatar,
          chatId: peerChat ? peerChat.id : "",
          tag: "peer_accept_" + fromCode
        }
      );
    },

    openPeerGroupCreator: function () {
      if (typeof window.openContactPickerForGroupCreate === "function") {
        window.openContactPickerForGroupCreate(true);
      }
    },

    buildGroupSyncSnapshot: async function (groupChat) {
      const myCode = this.getOrCreateMyPeerCode();
      const sharedGroupId = groupChat.peerGroupId || groupChat.id;
      groupChat.peerGroupId = sharedGroupId;
      groupChat.myPeerCode = myCode;
      groupChat.isPeerGroup = true;

      const myNick = this.resolveBestMyName(groupChat);
      const myAva = await this.compressAvatarForWire(this.resolveBestMyAvatar(groupChat));
      const myWireFrame = await this.compressAvatarFrameForWire((groupChat.settings && groupChat.settings.myAvatarFrame) || "");
      const grpAva = await this.compressAvatarForWire(
        (groupChat.settings && groupChat.settings.groupAvatar) || window.defaultGroupAvatar || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg"
      );

      const humanPeers = [
        {
          peerCode: myCode,
          originalName: myNick,
          groupNickname: myNick,
          avatar: myAva,
          avatarFrame: myWireFrame,
          age: (groupChat.settings && groupChat.settings.myAge) || "",
          birthday: (groupChat.settings && groupChat.settings.myBirthday) || "",
          gender: (groupChat.settings && groupChat.settings.myGender) || "",
          genderNote: (groupChat.settings && groupChat.settings.myGenderNote) || "",
          cocPanel: this.sanitizeCocPanelForPeerUI(groupChat.settings && groupChat.settings.myCocPanel),
          secretPersona: (groupChat.settings && groupChat.settings.myPersona) || "",
          inventory: Array.isArray(groupChat.inventory) ? JSON.parse(JSON.stringify(groupChat.inventory)) : []
        }
      ];

      const aiMembers = [];
      for (const m of groupChat.members || []) {
        if (m.isPeerMember || m.roleType === "peer" || m.peerCode) {
          if (m.peerCode && m.peerCode !== myCode) {
            const resolvedPeer = this.resolvePeerDisplayInfo(m.peerCode, m.groupNickname || m.originalName, m.avatar, m);
            const cAva = await this.compressAvatarForWire(resolvedPeer.avatar);
            const cFrame = await this.compressAvatarFrameForWire(m.avatarFrame || "");
            humanPeers.push({
              peerCode: m.peerCode,
              originalName: resolvedPeer.name,
              groupNickname: resolvedPeer.name,
              avatar: cAva || resolvedPeer.avatar,
              avatarFrame: cFrame,
              age: m.age || "",
              birthday: m.birthday || "",
              gender: m.gender || "",
              genderNote: m.genderNote || "",
              cocPanel: this.sanitizeCocPanelForPeerUI(m.cocPanel),
              secretPersona: m.secretPersona || "",
              inventory: Array.isArray(m.inventory) ? JSON.parse(JSON.stringify(m.inventory)) : []
            });
          }
        } else {
          const isMashuMem = Boolean(
            m.isMashuAuthor ||
            m.roleType === "mashu" ||
            (window.MASHU_COMPANION_ID && String(m.id) === String(window.MASHU_COMPANION_ID)) ||
            m.originalName === "麻薯"
          );
          const cAiAva = isMashuMem
            ? (window.MASHU_AVATAR_URL || await this.compressAvatarForWire(m.avatar))
            : await this.compressAvatarForWire(m.avatar);
          const cAiFrame = await this.compressAvatarFrameForWire(m.avatarFrame || "");
          aiMembers.push({
            id: m.id,
            originalName: m.originalName || m.groupNickname || "角色",
            groupNickname: m.groupNickname || m.originalName || "角色",
            avatar: cAiAva,
            avatarFrame: cAiFrame,
            persona: m.persona || "",
            age: m.age || "",
            birthday: m.birthday || "",
            gender: m.gender || "",
            genderNote: m.genderNote || "",
            roleType: isMashuMem ? "mashu" : (m.roleType || ""),
            isMashuAuthor: isMashuMem || undefined,
            triggerMode: m.triggerMode || "always",
            addedByPeerCode: m.addedByPeerCode || groupChat.ownerPeerCode || myCode,
            isPrivate: Boolean(m.isPrivate),
            settings: m.settings ? JSON.parse(JSON.stringify(m.settings)) : undefined,
            cocPanel: m.cocPanel ? JSON.parse(JSON.stringify(m.cocPanel)) : null
          });
        }
      }

      const summaries = typeof window.getEffectiveChatSummaries === "function"
        ? window.getEffectiveChatSummaries(groupChat)
        : (Array.isArray(groupChat.history)
            ? groupChat.history.filter((msg) => msg && msg.type === "summary")
            : []);

      const sharedModulesSanitized = [];
      if (Array.isArray(groupChat.settings?.sharedModules)) {
        for (const sm of groupChat.settings.sharedModules) {
          let locNav = Array.isArray(sm.locationNav) ? sm.locationNav : [];
          if (locNav.length === 0 && sm.module && sm.module.id && window.db && window.db.moduleLocationNav) {
            try {
              locNav = await window.db.moduleLocationNav.where("moduleId").equals(sm.module.id).toArray();
              if (locNav.length === 0 && !isNaN(Number(sm.module.id))) {
                locNav = await window.db.moduleLocationNav.where("moduleId").equals(Number(sm.module.id)).toArray();
              }
              if (locNav.length === 0) {
                locNav = await window.db.moduleLocationNav.where("moduleId").equals(String(sm.module.id)).toArray();
              }
            } catch (e) {}
          }
          let cleanMod = sm.module;
          if (cleanMod && (cleanMod.chapters || cleanMod.items || cleanMod.images)) {
            cleanMod = Object.assign({}, cleanMod);
            delete cleanMod.chapters;
            delete cleanMod.items;
            delete cleanMod.images;
          }
          sharedModulesSanitized.push({
            module: cleanMod,
            chapters: sm.chapters || [],
            items: sm.items || [],
            locationNav: locNav
          });
        }
      }

      let activeModuleLocationNav = [];
      if (groupChat.activeModuleId && window.db && window.db.moduleLocationNav) {
        try {
          activeModuleLocationNav = await window.db.moduleLocationNav.where("moduleId").equals(groupChat.activeModuleId).toArray();
          if (activeModuleLocationNav.length === 0 && !isNaN(Number(groupChat.activeModuleId))) {
            activeModuleLocationNav = await window.db.moduleLocationNav.where("moduleId").equals(Number(groupChat.activeModuleId)).toArray();
          }
          if (activeModuleLocationNav.length === 0) {
            activeModuleLocationNav = await window.db.moduleLocationNav.where("moduleId").equals(String(groupChat.activeModuleId)).toArray();
          }
        } catch (e) {}
      }

      const mapSyncData = {
        useModuleMap: true,
        deletedLocationNames: Array.isArray(groupChat.settings?.deletedLocationNames) ? groupChat.settings.deletedLocationNames : [],
        customLocations: Array.isArray(groupChat.settings?.customLocations) ? groupChat.settings.customLocations : [],
        temporaryLocations: Array.isArray(groupChat.settings?.temporaryLocations) ? groupChat.settings.temporaryLocations : [],
        currentLocation: groupChat.settings?.currentLocation || "",
        peerPlayerLocations: groupChat.settings?.peerPlayerLocations ? JSON.parse(JSON.stringify(groupChat.settings.peerPlayerLocations)) : {},
        moduleMiniMaps: groupChat.settings?.moduleMiniMaps ? JSON.parse(JSON.stringify(groupChat.settings.moduleMiniMaps)) : {},
        miniMapSvg: groupChat.settings?.miniMapSvg || null,
        miniMapStyle: groupChat.settings?.miniMapStyle || "自适应",
        peerGroupMapLocationEffect: groupChat.settings?.peerGroupPlayerCustomIcons?.[myCode]?.effect || groupChat.settings?.peerGroupMapLocationEffect,
        peerGroupMapLocationColor: groupChat.settings?.peerGroupPlayerCustomIcons?.[myCode]?.color || groupChat.settings?.peerGroupMapLocationColor,
        peerGroupMapLocationGlowSpeed: groupChat.settings?.peerGroupMapLocationGlowSpeed,
        peerGroupMapLocationGlowBrightness: groupChat.settings?.peerGroupMapLocationGlowBrightness,
        peerGroupMapLocationCustomIcon: groupChat.settings?.peerGroupPlayerCustomIcons?.[myCode]?.icon !== undefined ? groupChat.settings.peerGroupPlayerCustomIcons[myCode].icon : groupChat.settings?.peerGroupMapLocationCustomIcon,
        peerGroupMapLocationCustomGlow: groupChat.settings?.peerGroupPlayerCustomIcons?.[myCode]?.glow !== undefined ? groupChat.settings.peerGroupPlayerCustomIcons[myCode].glow : groupChat.settings?.peerGroupMapLocationCustomGlow,
        peerGroupMapLocationCustomScale: groupChat.settings?.peerGroupPlayerCustomIcons?.[myCode]?.scale !== undefined ? groupChat.settings.peerGroupPlayerCustomIcons[myCode].scale : groupChat.settings?.peerGroupMapLocationCustomScale,
        peerGroupPlayerCustomIcons: groupChat.settings?.peerGroupPlayerCustomIcons || {}
      };

      const selectedChapIds = Array.isArray(groupChat.selectedModuleChapterIds)
        ? groupChat.selectedModuleChapterIds
        : (Array.isArray(groupChat.activeModuleChapterIds) ? groupChat.activeModuleChapterIds : []);

      return {
        sharedGroupId: sharedGroupId,
        groupName: groupChat.mainGroupName || groupChat.name || "我们的群聊",
        groupAvatar: grpAva,
        humanPeers: humanPeers,
        aiMembers: aiMembers,
        aiMemberIds: aiMembers.map((a) => a.id),
        summarySettings: groupChat.settings?.summary
          ? JSON.parse(JSON.stringify(groupChat.settings.summary))
          : null,
        maxMemory: groupChat.settings?.maxMemory || 10,
        summaries: summaries,
        sharedWorldBooks: Array.isArray(groupChat.settings?.sharedWorldBooks)
          ? groupChat.settings.sharedWorldBooks
          : [],
        linkedWorldBookIds: Array.isArray(groupChat.settings?.linkedWorldBookIds)
          ? groupChat.settings.linkedWorldBookIds
          : [],
        sharedModules: sharedModulesSanitized,
        activeModuleId: groupChat.activeModuleId || null,
        activeModuleLocationNav: activeModuleLocationNav,
        mapSyncData: mapSyncData,
        activeModuleChapterIds: selectedChapIds,
        selectedModuleChapterIds: selectedChapIds,
        moduleAiScopeChapterIds: Array.isArray(groupChat.moduleAiScopeChapterIds) ? groupChat.moduleAiScopeChapterIds : [],
        loadModuleToc: Boolean(groupChat.loadModuleToc),
        loadModuleImages: Boolean(groupChat.loadModuleImages),
        moduleSwitchMode: groupChat.moduleSwitchMode || "semi",
        sharedThoughtChains: Array.isArray(groupChat.settings?.sharedThoughtChains)
          ? groupChat.settings.sharedThoughtChains
          : [],
        thoughtChainEnabled: groupChat.thoughtChainEnabled !== false,
        thoughtChainId: groupChat.thoughtChainId || null,
        thoughtChainEnableCoc: groupChat.thoughtChainEnableCoc !== false,
        thoughtChainLocks: groupChat.settings?.thoughtChainLocks && typeof groupChat.settings.thoughtChainLocks === "object"
          ? { ...groupChat.settings.thoughtChainLocks }
          : {},
        trpgRoleMap: groupChat.settings?.trpgRoleMap && typeof groupChat.settings.trpgRoleMap === "object"
          ? { ...groupChat.settings.trpgRoleMap }
          : {},
        keeperSettings: {
          keeperForcedDraw: Boolean(groupChat.settings?.keeperForcedDraw),
          keeperPromptEnabled: groupChat.settings?.keeperPromptEnabled !== false,
          keeperMaxMemory: groupChat.settings?.keeperMaxMemory,
          keeperPrompt: groupChat.settings?.keeperPrompt,
          keeperTargetId: groupChat.settings?.keeperTargetId,
          keeperCharPrompts: groupChat.settings?.keeperCharPrompts || {},
          keeperActivePresetId: groupChat.settings?.keeperActivePresetId || ""
        },
        sharedKeeperPresets: typeof window.getKeeperPresets === "function" ? window.getKeeperPresets() : [],
        tavernGameState: groupChat.tavernGameState
          ? (function () {
              try {
                const clone = JSON.parse(JSON.stringify(groupChat.tavernGameState));
                delete clone.preAiSnapshot;
                return clone;
              } catch (e) {
                return null;
              }
            })()
          : null
      };
    },

    onPeerGroupCreated: async function (groupChat, invitedPeerMembers) {
      if (!groupChat || !groupChat.isGroup) return;
      const myCode = this.getOrCreateMyPeerCode();
      const snap = await this.buildGroupSyncSnapshot(groupChat);
      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }
      this.subscribeAllKnownFriendsMqtt();

      const peerTargets = Array.isArray(invitedPeerMembers)
        ? invitedPeerMembers.filter((m) => m && m.peerCode && m.peerCode !== myCode)
        : (groupChat.members || []).filter(
            (m) => (m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode
          );
      const myNick = this.resolveBestMyName(groupChat);
      const myAva = await this.compressAvatarForWire(this.resolveBestMyAvatar(groupChat));

      for (const pm of peerTargets) {
        const invitePayload = {
          type: "group_invite",
          eventId: "ginv_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          fromCode: myCode,
          toCode: pm.peerCode,
          fromName: myNick,
          fromAvatar: myAva,
          groupId: snap.sharedGroupId,
          groupName: snap.groupName,
          groupAvatar: snap.groupAvatar,
          humanPeers: snap.humanPeers,
          aiMembers: snap.aiMembers,
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(pm.peerCode, invitePayload, "/api/peer/send", false);
      }
    },

    onMembersAddedToPeerGroup: async function (groupChat, newlyAddedMembers, invitedPeerMembers) {
      if (!groupChat || !groupChat.isGroup) return;
      groupChat.isPeerGroup = true;
      const myCode = this.getOrCreateMyPeerCode();
      const snap = await this.buildGroupSyncSnapshot(groupChat);
      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }
      this.subscribeAllKnownFriendsMqtt();

      const myNick = this.resolveBestMyName(groupChat);
      const myAva = await this.compressAvatarForWire(this.resolveBestMyAvatar(groupChat));

      const inviteList = Array.isArray(invitedPeerMembers) ? invitedPeerMembers : (newlyAddedMembers || []);
      const newlyInvitedPeerCodes = new Set();
      for (const m of inviteList) {
        if (!m) continue;
        const resolvedCode = this.normalizePeerCode(m.peerCode || (this.getChatPeerCode ? this.getChatPeerCode(m) : ""));
        if ((m.isPeerMember || m.roleType === "peer" || resolvedCode) && resolvedCode && resolvedCode !== this.normalizePeerCode(myCode)) {
          m.peerCode = resolvedCode;
          newlyInvitedPeerCodes.add(resolvedCode);
          const invitePayload = {
            type: "group_invite",
            eventId: "ginv_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
            fromCode: myCode,
            toCode: resolvedCode,
            fromName: myNick,
            fromAvatar: myAva,
            groupId: snap.sharedGroupId,
            groupName: snap.groupName,
            groupAvatar: snap.groupAvatar,
            humanPeers: snap.humanPeers,
            aiMembers: snap.aiMembers,
            timestamp: Date.now()
          };
          this.dispatchPacketToNetwork(resolvedCode, invitePayload, "/api/peer/send", false);
        }
      }

      // 仅向已经在群里的其他密友同步成员变动，不要立刻向刚刚受邀、尚未点击同意进群的密友发送巨型 group_member_update 包，以免覆盖或阻塞 group_invite 邀请包（受邀密友点击加入后会在 receiveGroupJoinAccept 中收到完整设置同步）
      await this.syncGroupSettingsToPeers(groupChat, newlyInvitedPeerCodes);
    },

    receiveGroupInvite: async function (data) {
      const myCode = this.normalizePeerCode(this.getOrCreateMyPeerCode());
      const fromCode = this.normalizePeerCode(data && data.fromCode);
      if (!data || !data.groupId || !fromCode || fromCode === myCode) return;

      const list = this.getIncomingGroupInvites();
      const idx = list.findIndex((item) => String(item.groupId) === String(data.groupId));
      const inviteItem = {
        groupId: data.groupId,
        groupName: data.groupName || "联机群聊",
        groupAvatar: (await this.normalizeIncomingPeerMedia(data.groupAvatar, "avatar")) || window.defaultGroupAvatar || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
        fromCode: fromCode,
        fromName: data.fromName || "密友",
        fromAvatar:
          (await this.normalizeIncomingPeerMedia(data.fromAvatar, "avatar")) ||
          (this.peerAvatarCache && this.peerAvatarCache.get(fromCode)) ||
          window.defaultAvatar ||
          "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
        humanPeers: Array.isArray(data.humanPeers) ? data.humanPeers : [],
        aiMembers: Array.isArray(data.aiMembers) ? data.aiMembers : [],
        timestamp: data.timestamp || Date.now()
      };
      if (idx >= 0) {
        list[idx] = inviteItem;
      } else {
        list.unshift(inviteItem);
      }
      this.saveIncomingGroupInvites(list);
      this.renderFriendRequestsUI();

      this.showPeerNotice(
        "邀请你加入群聊 " + inviteItem.groupName + "，点击处理",
        () => {
          this.openPeerModal();
        },
        {
          title: inviteItem.fromName,
          message: "邀请你加入群聊 " + inviteItem.groupName + "，点击处理",
          avatar: inviteItem.fromAvatar,
          openRequests: true,
          tag: "peer_ginv_" + inviteItem.groupId
        }
      );

      const isFreshInv = !data.timestamp || Math.abs(Date.now() - Number(data.timestamp)) < 120000;
      const modal = this.ensurePeerModalHoisted();
      if (isFreshInv && (!modal || !modal.classList.contains("visible"))) {
        await this.openPeerModal();
      }
    },

    acceptGroupInvite: async function (sharedGroupId) {
      if (!sharedGroupId) return;
      const list = this.getIncomingGroupInvites();
      const invite = list.find((item) => String(item.groupId) === String(sharedGroupId));
      const remaining = list.filter((item) => String(item.groupId) !== String(sharedGroupId));
      this.saveIncomingGroupInvites(remaining);
      this.renderFriendRequestsUI();
      if (!invite) return;

      const myCode = this.getOrCreateMyPeerCode();
      const myProfile = this.getMyProfile();
      const localChatId = this.getLocalGroupChatId(sharedGroupId);
      let groupChat = await this.findPeerGroupChatByIdAsync(sharedGroupId);

      const builtMembers = [];
      for (const hp of invite.humanPeers || []) {
        if (!hp || !hp.peerCode || hp.peerCode === myCode) continue;
        const cleanHpAva = await this.normalizeIncomingPeerMedia(hp.avatar, "avatar");
        const cleanHpFrame = await this.normalizeIncomingPeerMedia(hp.avatarFrame, "frame");
        const resolvedHp = this.resolvePeerDisplayInfo(hp.peerCode, hp.groupNickname || hp.originalName, cleanHpAva, null);
        builtMembers.push({
          id: "peer_mem_" + hp.peerCode.replace(/[^a-zA-Z0-9]/g, ""),
          peerCode: hp.peerCode,
          isPeerMember: true,
          roleType: "peer",
          isInvestigatorLocked: true,
          originalName: resolvedHp.name,
          groupNickname: resolvedHp.name,
          avatar: resolvedHp.avatar,
          avatarFrame: cleanHpFrame || "",
          persona: "",
          secretPersona: hp.secretPersona || "",
          age: hp.age || "",
          birthday: hp.birthday || "",
          gender: hp.gender || "",
          genderNote: hp.genderNote || "",
          cocPanel: this.sanitizeCocPanelForPeerUI(hp.cocPanel),
          inventory: Array.isArray(hp.inventory) ? hp.inventory : [],
          isAdmin: false,
          groupTitle: ""
        });
      }

      for (const am of invite.aiMembers || []) {
        if (!am) continue;
        const cleanAmAva = await this.normalizeIncomingPeerMedia(am.avatar, "avatar");
        const cleanAmFrame = await this.normalizeIncomingPeerMedia(am.avatarFrame, "frame");
        builtMembers.push({
          id: am.id || "ai_mem_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          originalName: am.originalName || am.groupNickname || "角色",
          groupNickname: am.groupNickname || am.originalName || "角色",
          avatar: cleanAmAva || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
          avatarFrame: cleanAmFrame || "",
          persona: am.persona || "",
          age: am.age || "",
          birthday: am.birthday || "",
          gender: am.gender || "",
          genderNote: am.genderNote || "",
          roleType: am.roleType || "",
          triggerMode: am.triggerMode || "always",
          addedByPeerCode: am.addedByPeerCode || invite.fromCode || "",
          isPrivate: Boolean(am.isPrivate),
          settings: am.settings ? JSON.parse(JSON.stringify(am.settings)) : undefined,
          cocPanel: am.cocPanel || (typeof window.getDefaultCocData === "function" ? window.getDefaultCocData() : null),
          isAdmin: false,
          groupTitle: ""
        });
      }

      if (groupChat) {
        groupChat.name = invite.groupName || groupChat.name;
        groupChat.isPeerGroup = true;
        groupChat.peerGroupId = sharedGroupId;
        groupChat.myPeerCode = myCode;
        groupChat.members = builtMembers;
      } else {
        const defaultCoc = typeof window.getDefaultCocData === "function" ? window.getDefaultCocData() : null;
        groupChat = {
          id: localChatId,
          peerGroupId: sharedGroupId,
          myPeerCode: myCode,
          name: invite.groupName || "联机群聊",
          isGroup: true,
          isPeerGroup: true,
          ownerId: "peer_owner",
          members: builtMembers,
          unreadCount: 0,
          history: [
            {
              role: "system",
              type: "pat_message",
              content: `你已加入群聊“${invite.groupName || "联机群聊"}”`,
              timestamp: Date.now()
            }
          ],
          musicData: { totalTime: 0 },
          settings: {
            myPersona: "",
            myNickname: myProfile.name || "我",
            myName: myProfile.name || "我",
            myCocPanel: defaultCoc,
            maxMemory: 10,
            groupAvatar: invite.groupAvatar || window.defaultGroupAvatar || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
            myAvatar: myProfile.avatar || window.defaultMyGroupAvatar || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
            myAvatarFrame: myProfile.myAvatarFrame || "",
            background: "",
            theme: "default",
            fontSize: 13,
            customCss: "",
            linkedWorldBookIds: [],
            stickerLibrary: [],
            linkedMemories: [],
            isUserAdmin: false,
            myGroupTitle: "",
            affectionEnabled: false,
            voiceMode: "manual",
            summary: {
              enabled: true,
              mode: "auto",
              count: 20,
              prompt: "请你以第三人称的视角，客观、冷静、不带任何感情色彩地总结以下对话的核心事件和信息。禁止进行任何角色扮演或添加主观评论。",
              lastSummaryIndex: -1
            }
          }
        };
      }

      if (!window.state) window.state = {};
      if (!window.state.chats) window.state.chats = {};
      window.state.chats[groupChat.id] = groupChat;
      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }

      this.subscribeAllKnownFriendsMqtt();
      await this.refreshAppChatAndContactsUI();

      const bestMyNick = this.resolveBestMyName(groupChat);
      const smallMyAva = await this.compressAvatarForWire(this.resolveBestMyAvatar(groupChat));
      const wireMyFrame = await this.compressAvatarFrameForWire(groupChat.settings.myAvatarFrame || "");
      const notifyPeerCodes = new Set();
      if (invite.fromCode && invite.fromCode !== myCode) {
        notifyPeerCodes.add(invite.fromCode);
      }
      for (const m of builtMembers) {
        if (m.peerCode && m.peerCode !== myCode) {
          notifyPeerCodes.add(m.peerCode);
        }
      }
      for (const targetPeerCode of notifyPeerCodes) {
        const joinPkt = {
          type: "group_join_accept",
          eventId: "gjoin_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          fromCode: myCode,
          toCode: targetPeerCode,
          groupId: sharedGroupId,
          memberProfile: {
            peerCode: myCode,
            originalName: bestMyNick,
            groupNickname: bestMyNick,
            avatar: smallMyAva,
            avatarFrame: wireMyFrame,
            age: groupChat.settings.myAge || "",
            birthday: groupChat.settings.myBirthday || "",
            gender: groupChat.settings.myGender || "",
            genderNote: groupChat.settings.myGenderNote || "",
            cocPanel: this.sanitizeCocPanelForPeerUI(groupChat.settings.myCocPanel),
            secretPersona: groupChat.settings.myPersona || ""
          },
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(targetPeerCode, joinPkt, "/api/peer/send", false);
      }

      if (remaining.length === 0 && this.getIncomingRequests().length === 0) {
        this.closePeerModal();
      }
      if (typeof window.openChat === "function") {
        window.openChat(groupChat.id);
      }
    },

    rejectGroupInvite: function (sharedGroupId) {
      if (!sharedGroupId) return;
      const remaining = this.getIncomingGroupInvites().filter((i) => i.groupId !== sharedGroupId);
      this.saveIncomingGroupInvites(remaining);
      this.renderFriendRequestsUI();
    },

    receiveGroupJoinAccept: async function (data) {
      if (!data || !data.groupId || !data.memberProfile) return;
      const myCode = this.getOrCreateMyPeerCode();
      const mp = data.memberProfile;
      if (!mp.peerCode || mp.peerCode === myCode) return;

      const groupChat = await this.findPeerGroupChatByIdAsync(data.groupId);
      if (!groupChat) return;

      groupChat.isPeerGroup = true;
      if (!Array.isArray(groupChat.members)) groupChat.members = [];
      let member = groupChat.members.find((m) => this.normalizePeerCode(m.peerCode) === this.normalizePeerCode(mp.peerCode));
      const cleanMpAva = await this.normalizeIncomingPeerMedia(mp.avatar, "avatar");
      const cleanMpFrame = await this.normalizeIncomingPeerMedia(mp.avatarFrame, "frame");
      const resolvedMp = this.resolvePeerDisplayInfo(mp.peerCode, mp.groupNickname || mp.originalName, cleanMpAva, member);
      if (!member) {
        member = {
          id: "peer_mem_" + mp.peerCode.replace(/[^a-zA-Z0-9]/g, ""),
          peerCode: mp.peerCode,
          isPeerMember: true,
          roleType: "peer",
          isInvestigatorLocked: true,
          originalName: resolvedMp.name,
          groupNickname: resolvedMp.name,
          avatar: resolvedMp.avatar,
          avatarFrame: cleanMpFrame || "",
          persona: "",
          secretPersona: mp.secretPersona || "",
          age: mp.age || "",
          birthday: mp.birthday || "",
          gender: mp.gender || "",
          genderNote: mp.genderNote || "",
          cocPanel: this.sanitizeCocPanelForPeerUI(mp.cocPanel),
          isAdmin: false,
          groupTitle: ""
        };
        groupChat.members.push(member);
      } else {
        member.isPeerMember = true;
        member.roleType = "peer";
        member.isInvestigatorLocked = true;
        member.groupNickname = resolvedMp.name;
        member.originalName = resolvedMp.name;
        member.avatar = resolvedMp.avatar;
        if (cleanMpFrame) {
          member.avatarFrame = cleanMpFrame;
        } else if (mp.avatarFrame === "") {
          member.avatarFrame = "";
        }
        member.cocPanel = this.sanitizeCocPanelForPeerUI(mp.cocPanel);
        member.secretPersona = mp.secretPersona || "";
      }

      const sysMsg = {
        role: "system",
        type: "pat_message",
        content: `“${member.groupNickname || "密友"}”已确认加入群聊`,
        timestamp: Date.now()
      };
      groupChat.history.push(sysMsg);

      if (window.state && window.state.chats) {
        window.state.chats[groupChat.id] = groupChat;
      }
      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }
      if (window.state && String(window.state.activeChatId) === String(groupChat.id)) {
        if (typeof window.appendMessage === "function") {
          window.appendMessage(sysMsg, groupChat);
        }
        if (typeof window.renderGroupMemberSettings === "function") {
          window.renderGroupMemberSettings(groupChat.members);
        }
        if (typeof window.updateTavernGameUI === "function") {
          window.updateTavernGameUI(groupChat.id);
        }
      }
      this.showPeerNotice(
        `“${member.groupNickname || "密友"}”已同意加入群聊“${groupChat.name || "群聊"}”`,
        () => {
          if (typeof window.openChat === "function") {
            window.openChat(groupChat.id);
          }
        },
        {
          title: groupChat.name || "群聊",
          message: `${member.groupNickname || "密友"} 已加入群聊`,
          avatar: member.avatar || groupChat.settings?.groupAvatar,
          chatId: groupChat.id,
          tag: "peer_gjoin_" + groupChat.id + "_" + mp.peerCode
        }
      );
      await this.syncGroupSettingsToPeers(groupChat);
      await this.refreshAppChatAndContactsUI();
    },

    _syncGroupSettingsTimers: new Map(),

    syncGroupSettingsToPeers: function (groupChat, excludePeerCodes) {
      if (!groupChat || !groupChat.isGroup || !groupChat.isPeerGroup) return Promise.resolve();
      const key = String(groupChat.peerGroupId || groupChat.id || "default");
      if (!this._syncGroupSettingsTimers) {
        this._syncGroupSettingsTimers = new Map();
      }
      if (this._syncGroupSettingsTimers.has(key)) {
        clearTimeout(this._syncGroupSettingsTimers.get(key));
      }
      const self = this;
      return new Promise((resolve) => {
        const timerId = setTimeout(async () => {
          self._syncGroupSettingsTimers.delete(key);
          try {
            await self._doSyncGroupSettingsToPeers(groupChat, excludePeerCodes);
          } catch (e) {}
          resolve();
        }, 180);
        this._syncGroupSettingsTimers.set(key, timerId);
      });
    },

    _doSyncGroupSettingsToPeers: async function (groupChat, excludePeerCodes) {
      if (!groupChat || !groupChat.isGroup || !groupChat.isPeerGroup) return;
      const myCode = this.getOrCreateMyPeerCode();
      const snap = await this.buildGroupSyncSnapshot(groupChat);
      const excludeSet = excludePeerCodes instanceof Set
        ? excludePeerCodes
        : (Array.isArray(excludePeerCodes) ? new Set(excludePeerCodes.map((c) => this.normalizePeerCode(c))) : new Set());

      const peerMemberFrames = {};
      for (const m of groupChat.members || []) {
        if (m.peerCode) {
          peerMemberFrames[m.peerCode] = await this.compressAvatarFrameForWire(m.avatarFrame || "");
        }
      }

      for (const m of groupChat.members || []) {
        const normTargetCode = this.normalizePeerCode(m && m.peerCode);
        if ((m.isPeerMember || m.roleType === "peer" || normTargetCode) && normTargetCode && normTargetCode !== this.normalizePeerCode(myCode) && !excludeSet.has(normTargetCode)) {
          const pkt = {
            type: "group_member_update",
            eventId: "gmup_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
            fromCode: myCode,
            toCode: m.peerCode,
            groupId: snap.sharedGroupId,
            groupName: snap.groupName,
            groupAvatar: snap.groupAvatar,
            humanPeers: snap.humanPeers,
            aiMembers: snap.aiMembers,
            aiMemberIds: snap.aiMemberIds,
            syncMemberRemovals: true,
            peerMemberFrames: peerMemberFrames,
            summarySettings: snap.summarySettings,
            maxMemory: snap.maxMemory,
            summaries: snap.summaries,
            sharedWorldBooks: snap.sharedWorldBooks,
            linkedWorldBookIds: snap.linkedWorldBookIds,
            sharedModules: snap.sharedModules,
            activeModuleId: snap.activeModuleId,
            activeModuleLocationNav: snap.activeModuleLocationNav,
            mapSyncData: snap.mapSyncData,
            activeModuleChapterIds: snap.activeModuleChapterIds,
            selectedModuleChapterIds: snap.selectedModuleChapterIds,
            moduleAiScopeChapterIds: snap.moduleAiScopeChapterIds,
            loadModuleToc: snap.loadModuleToc,
            loadModuleImages: snap.loadModuleImages,
            moduleSwitchMode: snap.moduleSwitchMode,
            sharedThoughtChains: snap.sharedThoughtChains,
            thoughtChainEnabled: snap.thoughtChainEnabled,
            thoughtChainId: snap.thoughtChainId,
            thoughtChainEnableCoc: snap.thoughtChainEnableCoc,
            thoughtChainLocks: snap.thoughtChainLocks,
            trpgRoleMap: snap.trpgRoleMap,
            keeperSettings: snap.keeperSettings,
            sharedKeeperPresets: snap.sharedKeeperPresets,
            sharedSoloPayload: typeof window.buildMySharedSoloPayload === "function" ? window.buildMySharedSoloPayload(groupChat) : [],
            essenceMessages: Array.isArray(groupChat.settings?.essenceMessages) ? groupChat.settings.essenceMessages : undefined,
            peerPhoneData: groupChat.settings?.peerPhoneData ? JSON.parse(JSON.stringify(groupChat.settings.peerPhoneData)) : undefined,
            deletedMessageTimestamps: Array.isArray(groupChat.settings?.deletedMessageTimestamps) ? groupChat.settings.deletedMessageTimestamps : undefined,
            historyClearedAt: groupChat.settings?.historyClearedAt || undefined,
            timestamp: Date.now()
          };
          this.dispatchPacketToNetwork(m.peerCode, pkt, "/api/peer/send", false);
        }
      }
    },

    syncGroupUpdateToPeers: async function (groupChat) {
      return this.syncGroupSettingsToPeers(groupChat);
    },

    syncModuleImagesToPeers: async function (groupChat, moduleId, images) {
      if (!groupChat || !groupChat.isGroup || !groupChat.isPeerGroup || !Array.isArray(images)) return;
      const myCode = this.getOrCreateMyPeerCode();
      const sharedGroupId = groupChat.peerGroupId || groupChat.id;
      const peerTargets = (groupChat.members || []).filter(
        (m) => (m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode
      );
      for (const img of images) {
        if (!img || !img.dataUrl) continue;
        const compressedUrl = await this.compressAvatarForWire(img.dataUrl, 1440, 0.90);
        for (const pm of peerTargets) {
          const pkt = {
            type: "group_module_image",
            eventId: "gmodimg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
            fromCode: myCode,
            toCode: pm.peerCode,
            groupId: sharedGroupId,
            moduleId: moduleId,
            imageObj: {
              ...img,
              dataUrl: compressedUrl || img.dataUrl
            },
            timestamp: Date.now()
          };
          this.dispatchPacketToNetwork(pm.peerCode, pkt, "/api/peer/send", false);
        }
      }
    },

    receiveGroupModuleImage: async function (data) {
      if (!data || !data.imageObj || !data.moduleId) return;
      if (window.db && window.db.moduleImages) {
        try {
          await window.db.moduleImages.put(data.imageObj);
        } catch (e) {}
      }
    },

    receiveGroupMemberUpdate: async function (data) {
      if (!data || !data.groupId) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (data.fromCode === myCode) return;

      const groupChat = await this.findPeerGroupChatByIdAsync(data.groupId);
      if (!groupChat) return;

      if (data.groupName) {
        groupChat.mainGroupName = data.groupName;
        if (groupChat.activeLineMode !== "solo") {
          groupChat.name = data.groupName;
        }
        if (typeof window.updateSoloLineBannerUI === "function") {
          window.updateSoloLineBannerUI(groupChat);
        }
      }
      if (!groupChat.settings) groupChat.settings = {};
      if (data.groupAvatar) {
        const cleanGrpAva = await this.normalizeIncomingPeerMedia(data.groupAvatar, "avatar");
        if (cleanGrpAva) groupChat.settings.groupAvatar = cleanGrpAva;
      }

      if (data.peerMemberFrames && data.peerMemberFrames[myCode] !== undefined) {
        const cleanMyFrame = await this.normalizeIncomingPeerMedia(data.peerMemberFrames[myCode], "frame");
        if (cleanMyFrame) {
          groupChat.settings.myAvatarFrame = cleanMyFrame;
        } else if (data.peerMemberFrames[myCode] === "") {
          groupChat.settings.myAvatarFrame = "";
        }
      }

      if (!Array.isArray(groupChat.members)) groupChat.members = [];

      if (data.syncMemberRemovals && Array.isArray(data.aiMemberIds)) {
        const validAiIds = new Set(data.aiMemberIds.map((id) => String(id)));
        const validAiNames = new Set((data.aiMembers || []).map((am) => am && am.originalName).filter(Boolean));
        groupChat.members = groupChat.members.filter((m) => {
          if (m.isPeerMember || m.roleType === "peer" || m.peerCode) return true;
          return validAiIds.has(String(m.id)) || validAiNames.has(m.originalName);
        });
      }

      if (data.syncMemberRemovals && Array.isArray(data.humanPeers)) {
        const validPeerCodes = new Set(data.humanPeers.map((hp) => hp && hp.peerCode).filter(Boolean));
        groupChat.members = groupChat.members.filter((m) => {
          if (!(m.isPeerMember || m.roleType === "peer" || m.peerCode)) return true;
          if (m.peerCode === myCode) return true;
          return validPeerCodes.has(m.peerCode);
        });
      }

      for (const hp of data.humanPeers || []) {
        if (!hp || !hp.peerCode || hp.peerCode === myCode) continue;
        let existing = groupChat.members.find((m) => this.normalizePeerCode(m.peerCode) === this.normalizePeerCode(hp.peerCode));
        const cleanHpAva = await this.normalizeIncomingPeerMedia(hp.avatar, "avatar");
        const cleanHpFrame = await this.normalizeIncomingPeerMedia(hp.avatarFrame, "frame");
        const resolvedHp = this.resolvePeerDisplayInfo(hp.peerCode, hp.groupNickname || hp.originalName, cleanHpAva, existing);
        if (!existing) {
          existing = {
            id: "peer_mem_" + hp.peerCode.replace(/[^a-zA-Z0-9]/g, ""),
            peerCode: hp.peerCode,
            isPeerMember: true,
            roleType: "peer",
            isInvestigatorLocked: true,
            originalName: resolvedHp.name,
            groupNickname: resolvedHp.name,
            avatar: resolvedHp.avatar,
            avatarFrame: cleanHpFrame || "",
            persona: "",
            secretPersona: hp.secretPersona || "",
            age: hp.age || "",
            birthday: hp.birthday || "",
            gender: hp.gender || "",
            genderNote: hp.genderNote || "",
            cocPanel: this.sanitizeCocPanelForPeerUI(hp.cocPanel),
            inventory: Array.isArray(hp.inventory) ? hp.inventory : [],
            isAdmin: false,
            groupTitle: ""
          };
          groupChat.members.push(existing);
        } else {
          existing.isPeerMember = true;
          existing.roleType = "peer";
          existing.isInvestigatorLocked = true;
          existing.groupNickname = resolvedHp.name;
          existing.originalName = resolvedHp.name;
          existing.avatar = resolvedHp.avatar;
          if (hp.peerCode === data.fromCode) {
            if (cleanHpFrame) {
              existing.avatarFrame = cleanHpFrame;
            } else if (hp.avatarFrame === "") {
              existing.avatarFrame = "";
            }
            if (hp.age !== undefined) existing.age = hp.age;
            if (hp.birthday !== undefined) existing.birthday = hp.birthday;
            if (hp.gender !== undefined) existing.gender = hp.gender;
            if (hp.genderNote !== undefined) existing.genderNote = hp.genderNote;
            existing.cocPanel = this.sanitizeCocPanelForPeerUI(hp.cocPanel);
            existing.secretPersona = hp.secretPersona || "";
            existing.persona = "";
            if (Array.isArray(hp.inventory)) {
              existing.inventory = hp.inventory;
            }
          }
        }
      }

      for (const am of data.aiMembers || []) {
        if (!am) continue;
        const cleanAmAva = await this.normalizeIncomingPeerMedia(am.avatar, "avatar");
        const cleanAmFrame = await this.normalizeIncomingPeerMedia(am.avatarFrame, "frame");
        let existingAi = groupChat.members.find(
          (m) => !m.isPeerMember && (m.id === am.id || m.originalName === am.originalName)
        );
        if (!existingAi) {
          groupChat.members.push({
            id: am.id || "ai_mem_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
            originalName: am.originalName || am.groupNickname || "角色",
            groupNickname: am.groupNickname || am.originalName || "角色",
            avatar: cleanAmAva || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
            avatarFrame: cleanAmFrame || "",
            persona: am.persona || "",
            age: am.age || "",
            birthday: am.birthday || "",
            gender: am.gender || "",
            genderNote: am.genderNote || "",
            roleType: am.roleType || "",
            triggerMode: am.triggerMode || "always",
            addedByPeerCode: am.addedByPeerCode || data.fromCode || "",
            isPrivate: Boolean(am.isPrivate),
            settings: am.settings ? JSON.parse(JSON.stringify(am.settings)) : undefined,
            cocPanel: am.cocPanel || (typeof window.getDefaultCocData === "function" ? window.getDefaultCocData() : null),
            isAdmin: false,
            groupTitle: ""
          });
        } else {
          if (am.groupNickname) existingAi.groupNickname = am.groupNickname;
          if (cleanAmAva) existingAi.avatar = cleanAmAva;
          if (cleanAmFrame) {
            existingAi.avatarFrame = cleanAmFrame;
          } else if (am.avatarFrame === "") {
            existingAi.avatarFrame = "";
          }
          if (am.persona !== undefined) existingAi.persona = am.persona;
          if (am.roleType) existingAi.roleType = am.roleType;
          if (am.triggerMode) existingAi.triggerMode = am.triggerMode;
          if (am.addedByPeerCode !== undefined) existingAi.addedByPeerCode = am.addedByPeerCode;
          if (am.isPrivate !== undefined) existingAi.isPrivate = Boolean(am.isPrivate);
          if (am.cocPanel) existingAi.cocPanel = am.cocPanel;
          if (am.settings) existingAi.settings = am.settings;
        }
      }

      if (data.summarySettings) {
        groupChat.settings.summary = {
          ...(groupChat.settings.summary || {}),
          ...data.summarySettings
        };
      }
      if (data.maxMemory !== undefined) {
        groupChat.settings.maxMemory = data.maxMemory;
      }

      if (Array.isArray(data.deletedMessageTimestamps) && data.deletedMessageTimestamps.length > 0) {
        if (typeof window.purgeDeletedMessagesFromChat === "function") {
          window.purgeDeletedMessagesFromChat(groupChat, data.deletedMessageTimestamps);
        } else {
          const mergedDel = new Set([
            ...(groupChat.settings.deletedMessageTimestamps || []).map(String),
            ...data.deletedMessageTimestamps.map(String)
          ]);
          groupChat.settings.deletedMessageTimestamps = Array.from(mergedDel).slice(-2000);
        }
      }
      if (data.historyClearedAt) {
        groupChat.settings.historyClearedAt = Math.max(
          Number(groupChat.settings.historyClearedAt) || 0,
          Number(data.historyClearedAt) || 0
        );
      }
      const groupDelTsSet = new Set(
        Array.isArray(groupChat.settings.deletedMessageTimestamps)
          ? groupChat.settings.deletedMessageTimestamps.map((t) => String(t))
          : []
      );
      const groupClearedAt = Number(groupChat.settings.historyClearedAt) || 0;

      if (Array.isArray(data.sharedSoloPayload) && data.fromCode) {
        if (!groupChat.settings.sharedSoloRecords || typeof groupChat.settings.sharedSoloRecords !== "object") {
          groupChat.settings.sharedSoloRecords = {};
        }
        const existingList = Array.isArray(groupChat.settings.sharedSoloRecords[data.fromCode])
          ? groupChat.settings.sharedSoloRecords[data.fromCode]
          : [];
        const cfg = typeof window.ensureSoloLineConfig === "function" ? window.ensureSoloLineConfig(groupChat) : null;
        const mergedList = data.sharedSoloPayload.map((incomingT) => {
          if (!incomingT || !incomingT.id) return incomingT;
          const matchedExisting = existingList.find((ex) => ex && (ex.id === incomingT.id || ("solo_" + ex.id) === incomingT.id || ex.id === ("solo_" + incomingT.id)));
          const inHist = Array.isArray(incomingT.history) ? incomingT.history : (Array.isArray(incomingT.publicHistory) ? incomingT.publicHistory : []);
          const exHist = (matchedExisting && Array.isArray(matchedExisting.history) ? matchedExisting.history : []).filter(
            (m) => m && !groupDelTsSet.has(String(m.timestamp)) && (!groupClearedAt || (Number(m.timestamp) || 0) > groupClearedAt)
          );

          const normalizedIncomingHist = inHist
            .filter((m) => m && !groupDelTsSet.has(String(m.timestamp)) && (!groupClearedAt || (Number(m.timestamp) || 0) > groupClearedAt))
            .map((m) => {
              if (!m) return m;
              if (m.role === "user" && (!m.senderPeerCode || m.senderPeerCode !== myCode)) {
                const pCode = m.senderPeerCode || data.fromCode;
                const resolvedSoloSender = this.resolvePeerDisplayInfo(
                  pCode,
                  m.senderName || incomingT.ownerName || data.senderName,
                  m.senderAvatar || data.senderAvatar,
                  null
                );
                return {
                  ...m,
                  role: "assistant",
                  isPeerUserMessage: true,
                  senderPeerCode: pCode,
                  senderName: resolvedSoloSender.name,
                  senderAvatar: resolvedSoloSender.avatar
                };
              }
              return m;
            });

          const combined = [...exHist];
          normalizedIncomingHist.forEach((m) => {
            if (!m) return;
            const dup = combined.some((em) => (m.eventId && em.eventId === m.eventId) || (em.timestamp === m.timestamp && em.content === m.content));
            if (!dup) combined.push(m);
          });
          combined.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));

          if (cfg && Array.isArray(cfg.threads)) {
            const localT = cfg.threads.find((t) => t && (t.id === incomingT.id || ("solo_" + t.id) === incomingT.id || t.id === ("solo_" + incomingT.id)));
            if (localT) {
              if (!Array.isArray(localT.history)) localT.history = [];
              localT.history = localT.history.filter(
                (m) => m && !groupDelTsSet.has(String(m.timestamp)) && (!groupClearedAt || (Number(m.timestamp) || 0) > groupClearedAt)
              );
              normalizedIncomingHist.forEach((m) => {
                if (!m) return;
                const dup = localT.history.some((em) => (m.eventId && em.eventId === m.eventId) || (em.timestamp === m.timestamp && em.content === m.content));
                if (!dup) localT.history.push(m);
              });
              localT.history.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
              if (incomingT.ownerPeerCode === data.fromCode) {
                if (incomingT.name) localT.name = incomingT.name;
                if (incomingT.playerPeerCodes) localT.playerPeerCodes = incomingT.playerPeerCodes;
                if (incomingT.isPublic !== undefined) localT.isPublic = incomingT.isPublic;
              }
            }
          }

          const activeThread = typeof window.getActiveSoloThread === "function" ? window.getActiveSoloThread(groupChat) : null;
          const isViewingThis = groupChat.activeLineMode === "solo" && activeThread && (activeThread.id === incomingT.id || ("solo_" + activeThread.id) === incomingT.id || activeThread.id === ("solo_" + incomingT.id));
          if (isViewingThis && Array.isArray(groupChat.history)) {
            let changed = false;
            normalizedIncomingHist.forEach((m) => {
              if (!m) return;
              const dup = groupChat.history.some((em) => (m.eventId && em.eventId === m.eventId) || (em.timestamp === m.timestamp && em.content === m.content));
              if (!dup) {
                groupChat.history.push(m);
                changed = true;
              }
            });
            if (changed) {
              groupChat.history.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
              if (window.state && String(window.state.activeChatId) === String(groupChat.id)) {
                if (typeof window.refreshChatView === "function") {
                  window.refreshChatView(groupChat.id);
                }
              }
            }
          }

          return {
            ...incomingT,
            history: combined,
            publicHistory: combined
          };
        });
        groupChat.settings.sharedSoloRecords[data.fromCode] = mergedList;
      }
      if (Array.isArray(data.essenceMessages)) {
        groupChat.settings.essenceMessages = data.essenceMessages.filter(
          (em) => em && !groupDelTsSet.has(String(em.timestamp)) && (!groupClearedAt || (Number(em.timestamp) || 0) > groupClearedAt)
        );
        if (typeof window.renderGroupEssenceList === "function") {
          const activeId = window.state && window.state.activeChatId;
          if (String(activeId) === String(groupChat.id)) {
            window.renderGroupEssenceList(groupChat);
          }
        }
      }
      if (data.peerPhoneData && typeof data.peerPhoneData === "object") {
        if (typeof window.mergePeerPhoneDataFromPeer === "function") {
          try {
            window.mergePeerPhoneDataFromPeer(groupChat, data.peerPhoneData);
          } catch (e) {}
        }
      }

      if (Array.isArray(data.summaries)) {
        const validSummaries = data.summaries.filter(
          (s) => s && !groupDelTsSet.has(String(s.timestamp)) && (!groupClearedAt || (Number(s.timestamp) || 0) > groupClearedAt)
        );
        if (groupChat.activeLineMode === "solo") {
          if (!Array.isArray(groupChat.mainLineHistory)) groupChat.mainLineHistory = [];
          const nonSummariesMain = groupChat.mainLineHistory.filter((m) => m && m.type !== "summary" && !groupDelTsSet.has(String(m.timestamp)) && (!groupClearedAt || (Number(m.timestamp) || 0) > groupClearedAt));
          groupChat.mainLineHistory = [...nonSummariesMain, ...validSummaries].sort(
            (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
          );
        } else {
          if (!Array.isArray(groupChat.history)) groupChat.history = [];
          const nonSummaries = groupChat.history.filter((m) => m && m.type !== "summary" && !groupDelTsSet.has(String(m.timestamp)) && (!groupClearedAt || (Number(m.timestamp) || 0) > groupClearedAt));
          const combined = [...nonSummaries, ...validSummaries].sort(
            (a, b) => (a.timestamp || 0) - (b.timestamp || 0)
          );
          groupChat.history = combined;
          if (Array.isArray(groupChat.mainLineHistory)) {
            groupChat.mainLineHistory = [...combined];
          }
          const lastSum = [...validSummaries].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)).pop();
          if (groupChat.settings.summary) {
            if (lastSum) {
              const idxInHist = groupChat.history.findIndex((m) => m.timestamp === lastSum.timestamp);
              groupChat.settings.summary.lastSummaryIndex = idxInHist > 0 ? idxInHist - 1 : -1;
            } else {
              groupChat.settings.summary.lastSummaryIndex = -1;
            }
          }
        }
      }

      if (Array.isArray(data.sharedWorldBooks)) {
        groupChat.settings.sharedWorldBooks = data.sharedWorldBooks;
      }
      if (Array.isArray(data.linkedWorldBookIds)) {
        groupChat.settings.linkedWorldBookIds = data.linkedWorldBookIds;
      }

      if (Array.isArray(data.sharedModules)) {
        groupChat.settings.sharedModules = data.sharedModules;
        if (window.db) {
          for (const sm of data.sharedModules) {
            if (!sm || !sm.module) continue;
            try {
              if (Array.isArray(sm.chapters) && sm.chapters.length > 0 && window.db.moduleChapters) {
                await window.db.moduleChapters.bulkPut(sm.chapters);
              }
              if (Array.isArray(sm.items) && sm.items.length > 0 && window.db.moduleItems) {
                await window.db.moduleItems.bulkPut(sm.items);
              }
              if (Array.isArray(sm.locationNav) && sm.locationNav.length > 0 && window.db.moduleLocationNav) {
                await window.db.moduleLocationNav.bulkPut(sm.locationNav);
              }
            } catch (e) {}
          }
        }
      }
      if (Array.isArray(data.activeModuleLocationNav) && data.activeModuleLocationNav.length > 0 && window.db && window.db.moduleLocationNav) {
        try {
          await window.db.moduleLocationNav.bulkPut(data.activeModuleLocationNav);
        } catch (e) {}
      }
      if (data.activeModuleId !== undefined) {
        groupChat.activeModuleId = data.activeModuleId;
        groupChat.settings.useModuleMap = true;
      }
      if (data.mapSyncData && typeof data.mapSyncData === "object") {
        groupChat.settings.useModuleMap = true;
        if (Array.isArray(data.mapSyncData.deletedLocationNames)) {
          groupChat.settings.deletedLocationNames = data.mapSyncData.deletedLocationNames;
        }
        if (Array.isArray(data.mapSyncData.customLocations)) {
          groupChat.settings.customLocations = data.mapSyncData.customLocations;
        }
        if (Array.isArray(data.mapSyncData.temporaryLocations)) {
          groupChat.settings.temporaryLocations = data.mapSyncData.temporaryLocations;
        }
        if (data.mapSyncData.peerPlayerLocations && typeof data.mapSyncData.peerPlayerLocations === "object") {
          if (!groupChat.settings.peerPlayerLocations || typeof groupChat.settings.peerPlayerLocations !== "object") {
            groupChat.settings.peerPlayerLocations = {};
          }
          const myCodeForLoc = this.getOrCreateMyPeerCode();
          for (const [pCode, pRec] of Object.entries(data.mapSyncData.peerPlayerLocations)) {
            if (!pRec || typeof pRec !== "object") continue;
            const existing = groupChat.settings.peerPlayerLocations[pCode];
            if (!existing || (Number(pRec.timestamp) || 0) >= (Number(existing.timestamp) || 0)) {
              groupChat.settings.peerPlayerLocations[pCode] = { ...pRec };
              if (pCode === myCodeForLoc && pRec.location !== undefined) {
                groupChat.settings.currentLocation = pRec.location;
              }
            }
          }
        }
        if (data.mapSyncData.moduleMiniMaps && typeof data.mapSyncData.moduleMiniMaps === "object") {
          groupChat.settings.moduleMiniMaps = {
            ...(groupChat.settings.moduleMiniMaps || {}),
            ...data.mapSyncData.moduleMiniMaps
          };
        }
        if (data.mapSyncData.miniMapSvg !== undefined) {
          groupChat.settings.miniMapSvg = data.mapSyncData.miniMapSvg;
        }
        if (data.mapSyncData.miniMapStyle !== undefined) {
          groupChat.settings.miniMapStyle = data.mapSyncData.miniMapStyle;
        }
        if (data.mapSyncData.peerGroupPlayerCustomIcons && typeof data.mapSyncData.peerGroupPlayerCustomIcons === "object") {
          if (!groupChat.settings.peerGroupPlayerCustomIcons) groupChat.settings.peerGroupPlayerCustomIcons = {};
          for (const [code, pConf] of Object.entries(data.mapSyncData.peerGroupPlayerCustomIcons)) {
            if (code !== myCode && pConf) {
              groupChat.settings.peerGroupPlayerCustomIcons[code] = { ...pConf };
            }
          }
        }
        if (data.fromCode && data.mapSyncData.peerGroupMapLocationCustomIcon !== undefined) {
          if (!groupChat.settings.peerGroupPlayerCustomIcons) groupChat.settings.peerGroupPlayerCustomIcons = {};
          groupChat.settings.peerGroupPlayerCustomIcons[data.fromCode] = {
            icon: data.mapSyncData.peerGroupMapLocationCustomIcon || "",
            glow: !!data.mapSyncData.peerGroupMapLocationCustomGlow,
            scale: data.mapSyncData.peerGroupMapLocationCustomScale !== undefined ? data.mapSyncData.peerGroupMapLocationCustomScale : 2.0,
            effect: data.mapSyncData.peerGroupMapLocationEffect || (data.mapSyncData.peerGroupMapLocationCustomIcon ? "custom" : "pin")
          };
        }
      }
      if (Array.isArray(data.selectedModuleChapterIds)) {
        groupChat.selectedModuleChapterIds = data.selectedModuleChapterIds;
        groupChat.activeModuleChapterIds = data.selectedModuleChapterIds;
      } else if (Array.isArray(data.activeModuleChapterIds)) {
        groupChat.activeModuleChapterIds = data.activeModuleChapterIds;
        groupChat.selectedModuleChapterIds = data.activeModuleChapterIds;
      }
      if (Array.isArray(data.moduleAiScopeChapterIds)) {
        groupChat.moduleAiScopeChapterIds = data.moduleAiScopeChapterIds;
      }
      if (data.loadModuleToc !== undefined) {
        groupChat.loadModuleToc = data.loadModuleToc;
      }
      if (data.loadModuleImages !== undefined) {
        groupChat.loadModuleImages = data.loadModuleImages;
      }
      if (data.moduleSwitchMode !== undefined) {
        groupChat.moduleSwitchMode = data.moduleSwitchMode;
      }

      if (Array.isArray(data.sharedThoughtChains)) {
        const currentShared = Array.isArray(groupChat.settings.sharedThoughtChains)
          ? groupChat.settings.sharedThoughtChains
          : [];
        groupChat.settings.sharedThoughtChains = data.sharedThoughtChains.map((incomingTc) => {
          if (!incomingTc || !incomingTc.id) return incomingTc;
          const inName = String(incomingTc.name || "").trim();
          const existingTc = currentShared.find((ex) =>
            ex && (
              String(ex.id) === String(incomingTc.id) ||
              (inName && String(ex.name || "").trim() === inName)
            )
          );
          if (existingTc && (Number(existingTc.updatedAt) || 0) > (Number(incomingTc.updatedAt) || 0)) {
            return existingTc;
          }
          return incomingTc;
        });
        currentShared.forEach((ex) => {
          if (!ex || !ex.id) return;
          const exName = String(ex.name || "").trim();
          const existsInMerged = groupChat.settings.sharedThoughtChains.some((m) =>
            m && (
              String(m.id) === String(ex.id) ||
              (exName && String(m.name || "").trim() === exName)
            )
          );
          if (!existsInMerged) {
            groupChat.settings.sharedThoughtChains.push(ex);
          }
        });
      }
      if (data.thoughtChainEnabled !== undefined) {
        groupChat.thoughtChainEnabled = data.thoughtChainEnabled;
      }
      if (data.thoughtChainId !== undefined) {
        groupChat.thoughtChainId = data.thoughtChainId;
      }
      if (data.thoughtChainEnableCoc !== undefined) {
        groupChat.thoughtChainEnableCoc = data.thoughtChainEnableCoc;
      }
      if (data.thoughtChainLocks && typeof data.thoughtChainLocks === "object") {
        if (!groupChat.settings.thoughtChainLocks || typeof groupChat.settings.thoughtChainLocks !== "object") {
          groupChat.settings.thoughtChainLocks = {};
        }
        if (data.fromCode && data.thoughtChainLocks[data.fromCode] !== undefined) {
          groupChat.settings.thoughtChainLocks[data.fromCode] = Boolean(data.thoughtChainLocks[data.fromCode]);
        }
        for (const [k, v] of Object.entries(data.thoughtChainLocks)) {
          if (k !== myCode && (k === data.fromCode || groupChat.settings.thoughtChainLocks[k] === undefined)) {
            groupChat.settings.thoughtChainLocks[k] = Boolean(v);
          }
        }
      }
      if (data.trpgRoleMap && typeof data.trpgRoleMap === "object") {
        groupChat.settings.trpgRoleMap = { ...data.trpgRoleMap };
        if (myCode && data.trpgRoleMap[myCode] !== undefined) {
          groupChat.settings.myTrpgRole = data.trpgRoleMap[myCode];
        }
        const memberScreen = document.getElementById("member-management-screen");
        if (memberScreen && memberScreen.classList.contains("active") && typeof window.renderMemberManagementList === "function") {
          window.renderMemberManagementList();
        }
      }
      if (data.keeperSettings && typeof data.keeperSettings === "object") {
        if (data.keeperSettings.keeperForcedDraw !== undefined) {
          groupChat.settings.keeperForcedDraw = Boolean(data.keeperSettings.keeperForcedDraw);
        }
        if (data.keeperSettings.keeperPromptEnabled !== undefined) {
          groupChat.settings.keeperPromptEnabled = Boolean(data.keeperSettings.keeperPromptEnabled);
        }
        if (data.keeperSettings.keeperMaxMemory !== undefined) {
          groupChat.settings.keeperMaxMemory = data.keeperSettings.keeperMaxMemory;
        }
        if (data.keeperSettings.keeperPrompt !== undefined) {
          groupChat.settings.keeperPrompt = data.keeperSettings.keeperPrompt;
        }
        if (data.keeperSettings.keeperTargetId !== undefined) {
          groupChat.settings.keeperTargetId = data.keeperSettings.keeperTargetId;
        }
        if (data.keeperSettings.keeperCharPrompts && typeof data.keeperSettings.keeperCharPrompts === "object") {
          groupChat.settings.keeperCharPrompts = {
            ...(groupChat.settings.keeperCharPrompts || {}),
            ...data.keeperSettings.keeperCharPrompts
          };
        }
        if (data.keeperSettings.keeperActivePresetId !== undefined) {
          groupChat.settings.keeperActivePresetId = data.keeperSettings.keeperActivePresetId;
        }
      }
      if (Array.isArray(data.sharedKeeperPresets)) {
        groupChat.settings.sharedKeeperPresets = data.sharedKeeperPresets;
      }
      if (data.tavernGameState && typeof data.tavernGameState === "object") {
        const prevCollapsed = groupChat.tavernGameState ? Boolean(groupChat.tavernGameState.collapsed) : false;
        groupChat.tavernGameState = {
          ...data.tavernGameState,
          collapsed: prevCollapsed,
          showGamePicker: false,
          showOpponentPicker: false,
          showParticipantEditor: false
        };
      }

      if (window.state && window.state.chats) {
        window.state.chats[groupChat.id] = groupChat;
        window.state.chats[String(groupChat.id)] = groupChat;
      }
      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }
      if (window.state && String(window.state.activeChatId) === String(groupChat.id)) {
        const titleEl = document.getElementById("chat-header-title");
        if (titleEl && !titleEl.classList.contains("typing-status")) {
          titleEl.textContent = typeof window.getEffectiveChatDisplayTitle === "function"
            ? window.getEffectiveChatDisplayTitle(groupChat)
            : groupChat.name;
        }
        const soloModal = document.getElementById("solo-line-modal");
        if (soloModal && soloModal.classList.contains("visible") && typeof window.renderSoloLineModalContent === "function") {
          window.renderSoloLineModalContent(groupChat);
        }
        if (typeof window.renderGroupMemberSettings === "function") {
          window.renderGroupMemberSettings(groupChat.members);
        }
        if (typeof window.updateTavernGameUI === "function") {
          window.updateTavernGameUI(groupChat.id);
        }
        const modPickerModal = document.getElementById("chat-module-picker-modal");
        if (modPickerModal && modPickerModal.classList.contains("visible") && typeof window.renderChatModulePickerList === "function") {
          window.renderChatModulePickerList();
        }
        const tcBindModal = document.getElementById("thought-chain-bind-modal");
        if (tcBindModal && tcBindModal.classList.contains("visible") && typeof window.openThoughtChainBindModal === "function") {
          window.openThoughtChainBindModal();
        }
        const chatSettingsModal = document.getElementById("chat-settings-modal");
        if (chatSettingsModal && chatSettingsModal.classList.contains("visible")) {
          if (typeof window.reloadActiveChatWorldBooks === "function") {
            window.reloadActiveChatWorldBooks();
          }
          if (typeof window.renderSummaryPresetsUI === "function") {
            window.renderSummaryPresetsUI();
          }
          if (typeof window.renderMyThoughtChainLockUI === "function") {
            window.renderMyThoughtChainLockUI(groupChat);
          }
        }
        const sumModal = document.getElementById("summary-viewer-modal");
        if (sumModal && sumModal.classList.contains("visible") && typeof window.openSummaryViewer === "function") {
          window.openSummaryViewer();
        }
        const mapModal = document.getElementById("chat-map-modal");
        if (mapModal && mapModal.classList.contains("visible") && typeof window.renderChatMapList === "function") {
          window.renderChatMapList();
        }
        const miniMapModal = document.getElementById("chat-mini-map-modal");
        if (miniMapModal && miniMapModal.classList.contains("visible") && typeof window.renderChatMiniMap === "function") {
          window.renderChatMiniMap();
        }
        const chatScreenEl = document.getElementById("chat-interface-screen");
        const isViewingGroupNow = Boolean(chatScreenEl && chatScreenEl.classList.contains("active"));
        const isActivelyRenderingTurn = Boolean(
          (window.activeGeneratingChats && (window.activeGeneratingChats[groupChat.id] || window.activeGeneratingChats[String(groupChat.id)])) ||
          (window.chatTurnRenderPromise && window.chatTurnRenderPromise[String(groupChat.id)])
        );
        if (isViewingGroupNow && !isActivelyRenderingTurn) {
          const msgBox = document.getElementById("chat-messages");
          const lastHist = Array.isArray(groupChat.history) && groupChat.history.length > 0
            ? groupChat.history[groupChat.history.length - 1]
            : null;
          if (msgBox && lastHist && lastHist.timestamp && !msgBox.querySelector(`[data-timestamp="${lastHist.timestamp}"]`)) {
            if (typeof window.renderChatInterfaceProxy === "function") {
              window.renderChatInterfaceProxy(groupChat.id);
            }
          }
        }
      }
      await this.refreshAppChatAndContactsUI();
    },

    broadcastGroupMessage: async function (groupChat, msg, isFromLocalUser) {
      if (!groupChat || !groupChat.isGroup || !groupChat.isPeerGroup || !msg) return;
      let soloThreadId = msg.soloThreadId || null;
      if (!soloThreadId && groupChat.activeLineMode === "solo") {
        const activeThread = typeof window.getActiveSoloThread === "function"
          ? window.getActiveSoloThread(groupChat)
          : null;
        if (activeThread) {
          soloThreadId = activeThread.id;
        }
        this.syncGroupSettingsToPeers(groupChat);
      }
      const myCode = this.getOrCreateMyPeerCode();
      const sharedGroupId = groupChat.peerGroupId || groupChat.id;
      groupChat.peerGroupId = sharedGroupId;

      const myNick = isFromLocalUser ? this.resolveBestMyName(groupChat) : "";
      const myAva = isFromLocalUser ? await this.compressAvatarForWire(this.resolveBestMyAvatar(groupChat)) : "";
      const wireMsgSenderFrame = isFromLocalUser
        ? await this.compressAvatarFrameForWire((groupChat.settings && groupChat.settings.myAvatarFrame) || "")
        : await this.compressAvatarFrameForWire(msg.senderAvatarFrame || "");

      const baseEventId = msg.eventId || "gmsg_" + (msg.timestamp || Date.now()) + "_" + Math.random().toString(36).slice(2, 7);
      msg.eventId = baseEventId;

      let peerTargets = (groupChat.members || []).filter(
        (m) => (m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode
      );

      // 单线专属过滤：如果当前消息属于单线，仅发送给参与该单线的真人玩家
      if (soloThreadId) {
        const activeThread = typeof window.getActiveSoloThread === "function"
          ? window.getActiveSoloThread(groupChat)
          : null;
        const threadObj = activeThread && (activeThread.id === soloThreadId || ("solo_" + activeThread.id) === soloThreadId || activeThread.id === ("solo_" + soloThreadId))
          ? activeThread
          : (groupChat.settings?.soloLineConfig?.threads || []).find((t) => t && (t.id === soloThreadId || ("solo_" + t.id) === soloThreadId || t.id === ("solo_" + soloThreadId)));
        if (threadObj && !threadObj.isPublic && Array.isArray(threadObj.playerPeerCodes) && threadObj.playerPeerCodes.length > 0) {
          peerTargets = peerTargets.filter((m) => threadObj.playerPeerCodes.includes(m.peerCode));
        }
      }

      const normalizedMsg = { ...msg, eventId: baseEventId };
      if (normalizedMsg.quote && normalizedMsg.quote.senderName === "我" && isFromLocalUser && myNick && myNick !== "我") {
        normalizedMsg.quote = { ...normalizedMsg.quote, senderName: myNick };
      }

      for (const pm of peerTargets) {
        const pkt = {
          type: "group_message",
          eventId: baseEventId + "_" + pm.peerCode,
          msgEventId: baseEventId,
          fromCode: myCode,
          toCode: pm.peerCode,
          groupId: sharedGroupId,
          soloThreadId: soloThreadId,
          isFromHumanPeer: Boolean(isFromLocalUser),
          senderName: isFromLocalUser ? myNick : (msg.senderName || msg.sender || "角色"),
          senderAvatar: isFromLocalUser ? myAva : (msg.senderAvatar || ""),
          senderAvatarFrame: wireMsgSenderFrame,
          msgPayload: normalizedMsg,
          timestamp: msg.timestamp || Date.now()
        };
        this.dispatchPacketToNetwork(pm.peerCode, pkt, "/api/peer/send", false);
      }
    },

    receiveGroupMessage: async function (data) {
      if (!data || !data.groupId || !data.msgPayload) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (data.fromCode === myCode) return;

      const groupChat = await this.findPeerGroupChatByIdAsync(data.groupId);
      if (!groupChat) return;

      if (!Array.isArray(groupChat.history)) groupChat.history = [];
      const incomingRaw = data.msgPayload;
      const msgEvtId = data.msgEventId || incomingRaw.eventId || "";
      const cleanIncomingAva = await this.normalizeIncomingPeerMedia(data.senderAvatar || incomingRaw.senderAvatar, "avatar");
      const cleanIncomingFrame = await this.normalizeIncomingPeerMedia(data.senderAvatarFrame || incomingRaw.senderAvatarFrame, "frame");

      let resolvedHumanSender = null;
      if (data.isFromHumanPeer && data.fromCode) {
        if (!Array.isArray(groupChat.members)) groupChat.members = [];
        let peerMem = groupChat.members.find((m) => this.normalizePeerCode(m.peerCode) === this.normalizePeerCode(data.fromCode));
        resolvedHumanSender = this.resolvePeerDisplayInfo(
          data.fromCode,
          data.senderName || incomingRaw.senderName || incomingRaw.sender,
          cleanIncomingAva,
          peerMem
        );
        if (!peerMem) {
          peerMem = {
            id: "peer_mem_" + data.fromCode.replace(/[^a-zA-Z0-9]/g, ""),
            peerCode: data.fromCode,
            isPeerMember: true,
            roleType: "peer",
            isInvestigatorLocked: true,
            originalName: resolvedHumanSender.name,
            groupNickname: resolvedHumanSender.name,
            avatar: resolvedHumanSender.avatar,
            avatarFrame: cleanIncomingFrame || "",
            persona: "",
            secretPersona: "",
            cocPanel: this.sanitizeCocPanelForPeerUI(null),
            isAdmin: false,
            groupTitle: ""
          };
          groupChat.members.push(peerMem);
          this.subscribeAllKnownFriendsMqtt();
        } else {
          peerMem.groupNickname = resolvedHumanSender.name;
          peerMem.originalName = resolvedHumanSender.name;
          peerMem.avatar = resolvedHumanSender.avatar;
          if (cleanIncomingFrame) {
            peerMem.avatarFrame = cleanIncomingFrame;
          } else if (data.senderAvatarFrame === "") {
            peerMem.avatarFrame = "";
          }
        }
      }

      const finalSenderName = resolvedHumanSender
        ? resolvedHumanSender.name
        : (data.senderName || incomingRaw.senderName || incomingRaw.sender || "成员");
      const finalSenderAvatar = resolvedHumanSender
        ? resolvedHumanSender.avatar
        : (cleanIncomingAva || window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg");

      const rawIncomingContent = incomingRaw.content;
      if (msgEvtId) {
        this.markEventIdSeen(msgEvtId);
      }
      if (data.eventId) {
        this.markEventIdSeen(data.eventId);
      }

      const msgToInsert = {
        ...incomingRaw,
        eventId: msgEvtId,
        role: (incomingRaw.role === "system" || incomingRaw.type === "pat_message") ? "system" : "assistant",
        isPeerUserMessage: Boolean(data.isFromHumanPeer),
        senderPeerCode: data.isFromHumanPeer ? data.fromCode : undefined,
        sender: finalSenderName,
        senderName: finalSenderName,
        senderAvatar: finalSenderAvatar,
        senderAvatarFrame: cleanIncomingFrame || "",
        timestamp: incomingRaw.timestamp || data.timestamp || Date.now()
      };
      if (
        !msgToInsert.isPeerUserMessage &&
        !msgToInsert.senderPeerCode &&
        msgToInsert.role === "assistant" &&
        msgToInsert.type !== "system_status" &&
        msgToInsert.type !== "inventory_card" &&
        msgToInsert.type !== "naiimag" &&
        !msgToInsert._regexApplied &&
        typeof window.applyCustomRegexRules === "function"
      ) {
        if (typeof msgToInsert.content === "string" && msgToInsert.content) {
          msgToInsert.content = window.applyCustomRegexRules(msgToInsert.content, "chat");
        }
        if (msgToInsert.type === "quote_reply" && typeof msgToInsert.reply_content === "string" && msgToInsert.reply_content) {
          msgToInsert.reply_content = window.applyCustomRegexRules(msgToInsert.reply_content, "chat");
        }
        msgToInsert._regexApplied = true;
      }

      const isDupGroupMsg = (m) => {
        if (!m || typeof m !== "object") return false;
        if (msgEvtId && m.eventId === msgEvtId) return true;
        if (msgToInsert.id && m.id && m.id === msgToInsert.id) return true;
        if (m.timestamp && msgToInsert.timestamp && m.timestamp === msgToInsert.timestamp) {
          if (m.content === msgToInsert.content || m.content === rawIncomingContent) return true;
        }
        return false;
      };

      const applyNaiMsgUpdateIfPresent = (list) => {
        if (!Array.isArray(list) || msgToInsert.type !== "naiimag") return null;
        const found = list.find((m) => m && m.type === "naiimag" && m.timestamp === msgToInsert.timestamp);
        if (found) {
          if (msgToInsert.imageUrl) found.imageUrl = msgToInsert.imageUrl;
          if (msgToInsert.prompt) found.prompt = msgToInsert.prompt;
          if (msgToInsert.fullPrompt) found.fullPrompt = msgToInsert.fullPrompt;
          return found;
        }
        return null;
      };

      if (msgToInsert.type === "inventory_card" && msgToInsert.stolenItemId) {
        const stolenId = msgToInsert.stolenItemId;
        const stolenName = msgToInsert.item && msgToInsert.item.name;
        const removeFromList = (list) => {
          if (!Array.isArray(list)) return;
          let idx = list.findIndex((it) => it && it.id === stolenId);
          if (idx === -1 && stolenName) {
            idx = list.findIndex((it) => it && it.name === stolenName);
          }
          if (idx !== -1) list.splice(idx, 1);
        };
        if (msgToInsert.stealFromPeerCode && msgToInsert.stealFromPeerCode === myCode) {
          if (!Array.isArray(groupChat.inventory)) groupChat.inventory = [];
          removeFromList(groupChat.inventory);
          if (typeof window.renderInventoryList === "function") {
            try { window.renderInventoryList(); } catch (_) {}
          }
        } else if (msgToInsert.stealFromPeerCode && Array.isArray(groupChat.members)) {
          const vMem = groupChat.members.find((m) => m && m.peerCode === msgToInsert.stealFromPeerCode);
          if (vMem && Array.isArray(vMem.inventory)) {
            removeFromList(vMem.inventory);
          }
        }
        if (msgToInsert.stealToPeerCode && msgToInsert.stealToPeerCode === myCode && msgToInsert.item) {
          if (!Array.isArray(groupChat.inventory)) groupChat.inventory = [];
          if (!groupChat.inventory.some((it) => it && it.id === msgToInsert.item.id)) {
            groupChat.inventory.push(msgToInsert.item);
          }
          if (typeof window.renderInventoryList === "function") {
            try { window.renderInventoryList(); } catch (_) {}
          }
        } else if (msgToInsert.stealToPeerCode && msgToInsert.item && Array.isArray(groupChat.members)) {
          const aMem = groupChat.members.find((m) => m && m.peerCode === msgToInsert.stealToPeerCode);
          if (aMem) {
            if (!Array.isArray(aMem.inventory)) aMem.inventory = [];
            if (!aMem.inventory.some((it) => it && it.id === msgToInsert.item.id)) {
              aMem.inventory.push(msgToInsert.item);
            }
          }
        }
      }

      if (msgToInsert.type === "system_status" || msgToInsert.playerLocations) {
        if (!groupChat.settings) groupChat.settings = {};
        if (!groupChat.settings.peerPlayerLocations || typeof groupChat.settings.peerPlayerLocations !== "object") {
          groupChat.settings.peerPlayerLocations = {};
        }
        const byCode = msgToInsert.playerLocations && msgToInsert.playerLocations.byCode;
        const msgTs = Number(msgToInsert.timestamp) || Date.now();
        if (byCode && typeof byCode === "object") {
          for (const [pCode, pLoc] of Object.entries(byCode)) {
            if (!pLoc) continue;
            const prevRec = groupChat.settings.peerPlayerLocations[pCode];
            if (!prevRec || msgTs >= (Number(prevRec.timestamp) || 0)) {
              groupChat.settings.peerPlayerLocations[pCode] = {
                location: String(pLoc).trim(),
                timestamp: msgTs
              };
              if (pCode === myCode) {
                groupChat.settings.currentLocation = String(pLoc).trim();
              }
            }
          }
        }
        if (window.state && String(window.state.activeChatId) === String(groupChat.id)) {
          setTimeout(() => {
            if (typeof window.renderChatMapList === "function") {
              try { window.renderChatMapList(); } catch (_) {}
            }
            if (typeof window.renderChatMiniMap === "function") {
              try { window.renderChatMiniMap(); } catch (_) {}
            }
          }, 50);
        }
      }

      if (data.soloThreadId) {
        msgToInsert.soloThreadId = data.soloThreadId;
        const cfg = typeof window.ensureSoloLineConfig === "function" ? window.ensureSoloLineConfig(groupChat) : null;
        const localT = cfg && Array.isArray(cfg.threads) ? cfg.threads.find((t) => t.id === data.soloThreadId || ("solo_" + t.id) === data.soloThreadId || t.id === ("solo_" + data.soloThreadId)) : null;
        if (localT) {
          if (!Array.isArray(localT.history)) localT.history = [];
          const updatedLocal = applyNaiMsgUpdateIfPresent(localT.history);
          if (!updatedLocal) {
            const dupLocal = localT.history.some(isDupGroupMsg);
            if (!dupLocal) localT.history.push(msgToInsert);
          }
        }
        if (groupChat.settings?.sharedSoloRecords && typeof groupChat.settings.sharedSoloRecords === "object") {
          for (const sList of Object.values(groupChat.settings.sharedSoloRecords)) {
            if (!Array.isArray(sList)) continue;
            const peerT = sList.find((t) => t && (t.id === data.soloThreadId || ("solo_" + t.id) === data.soloThreadId || t.id === ("solo_" + data.soloThreadId)));
            if (peerT) {
              if (!Array.isArray(peerT.history)) peerT.history = [];
              const updatedPeer = applyNaiMsgUpdateIfPresent(peerT.history);
              if (!updatedPeer) {
                const dupPeer = peerT.history.some(isDupGroupMsg);
                if (!dupPeer) peerT.history.push(msgToInsert);
              }
              peerT.publicHistory = peerT.history;
            }
          }
        }
        if (groupChat.viewingPeerSoloThread && (groupChat.viewingPeerSoloThread.id === data.soloThreadId || ("solo_" + groupChat.viewingPeerSoloThread.id) === data.soloThreadId || groupChat.viewingPeerSoloThread.id === ("solo_" + data.soloThreadId))) {
          if (!Array.isArray(groupChat.viewingPeerSoloThread.history)) groupChat.viewingPeerSoloThread.history = [];
          const updatedView = applyNaiMsgUpdateIfPresent(groupChat.viewingPeerSoloThread.history);
          if (!updatedView) {
            const dupView = groupChat.viewingPeerSoloThread.history.some(isDupGroupMsg);
            if (!dupView) groupChat.viewingPeerSoloThread.history.push(msgToInsert);
          }
          groupChat.viewingPeerSoloThread.publicHistory = groupChat.viewingPeerSoloThread.history;
        }
        const activeThread = typeof window.getActiveSoloThread === "function" ? window.getActiveSoloThread(groupChat) : null;
        if (groupChat.activeLineMode === "solo" && activeThread && (activeThread.id === data.soloThreadId || ("solo_" + activeThread.id) === data.soloThreadId || activeThread.id === ("solo_" + data.soloThreadId))) {
          const updatedActive = applyNaiMsgUpdateIfPresent(groupChat.history);
          if (updatedActive) {
            if (typeof window.updateNaiBubbleInDom === "function") {
              window.updateNaiBubbleInDom(groupChat, updatedActive);
            }
          } else {
            const dupActive = groupChat.history.some(isDupGroupMsg);
            if (!dupActive) {
              groupChat.history.push(msgToInsert);
              if (window.state && String(window.state.activeChatId) === String(groupChat.id)) {
                if (typeof window.appendMessage === "function") {
                  window.appendMessage(msgToInsert, groupChat);
                } else if (typeof window.renderChatInterfaceProxy === "function") {
                  window.renderChatInterfaceProxy(groupChat.id);
                }
                if (groupChat.settings?.voiceMode === "auto" && typeof window.triggerAutoVoiceForPeerMessage === "function") {
                  setTimeout(() => window.triggerAutoVoiceForPeerMessage(msgToInsert, groupChat), 150);
                }
              }
            }
          }
        }
        if (typeof window.evaluatePeerPhonePendingMessages === "function") {
          try { window.evaluatePeerPhonePendingMessages(groupChat); } catch (e) {}
        }
        if (window.db && window.db.chats) {
          await window.db.chats.put(groupChat);
        }
        return;
      }

      if (groupChat.activeLineMode === "solo") {
        if (!Array.isArray(groupChat.mainLineHistory)) {
          groupChat.mainLineHistory = [];
        }
        const updatedMain = applyNaiMsgUpdateIfPresent(groupChat.mainLineHistory);
        if (updatedMain) {
          if (window.db && window.db.chats) await window.db.chats.put(groupChat);
          return;
        }
        const dupInMain = groupChat.mainLineHistory.some(isDupGroupMsg);
        if (dupInMain) return;
        groupChat.mainLineHistory.push(msgToInsert);
        groupChat.hasUnreadMainLineInSolo = true;
        if (typeof window.updateSoloLineBannerUI === "function") {
          window.updateSoloLineBannerUI(groupChat);
        }
      } else {
        const updatedHist = applyNaiMsgUpdateIfPresent(groupChat.history);
        if (updatedHist) {
          if (typeof window.updateNaiBubbleInDom === "function") {
            window.updateNaiBubbleInDom(groupChat, updatedHist);
          }
          if (window.db && window.db.chats) await window.db.chats.put(groupChat);
          return;
        }
        const isDup = groupChat.history.some(isDupGroupMsg) || (Array.isArray(groupChat.mainLineHistory) && groupChat.mainLineHistory.some(isDupGroupMsg));
        if (isDup) return;
        groupChat.history.push(msgToInsert);
        if (groupChat.activeLineMode !== "solo" && Array.isArray(groupChat.mainLineHistory)) {
          groupChat.mainLineHistory = [...groupChat.history];
        }
      }

      if (typeof window.evaluatePeerPhonePendingMessages === "function") {
        try { window.evaluatePeerPhonePendingMessages(groupChat); } catch (e) {}
      }

      if (window.state && window.state.chats) {
        window.state.chats[groupChat.id] = groupChat;
        window.state.chats[String(groupChat.id)] = groupChat;
      }

      const chatScreen = document.getElementById("chat-interface-screen");
      const isBgNow = Boolean(
        document.hidden ||
        (typeof window.isEPhoneAppInBackground === "function" && window.isEPhoneAppInBackground())
      );
      const isThisGroupLoadedInDom =
        window.state &&
        String(window.state.activeChatId) === String(groupChat.id);
      const isCurrentActive =
        isThisGroupLoadedInDom &&
        chatScreen &&
        chatScreen.classList.contains("active") &&
        !isBgNow;

      const isVisibleToMe =
        typeof window.isMessageVisibleToCurrentUser === "function"
          ? window.isMessageVisibleToCurrentUser(msgToInsert, groupChat)
          : true;

      const lastReadTs = Math.max(
        Number(groupChat.lastReadTimestamp) || 0,
        Number(groupChat.settings && groupChat.settings.lastReadTimestamp) || 0
      );
      const isAlreadyReadOldMsg = lastReadTs > 0 && Number(msgToInsert.timestamp) > 0 && Number(msgToInsert.timestamp) <= lastReadTs;

      if (!isCurrentActive && isVisibleToMe && !isAlreadyReadOldMsg) {
        groupChat.unreadCount = (groupChat.unreadCount || 0) + 1;
        if (typeof window.reconcileChatUnreadWithReadState === "function") {
          window.reconcileChatUnreadWithReadState(groupChat);
        }
      }

      if ((isCurrentActive || isThisGroupLoadedInDom) && groupChat.activeLineMode !== "solo") {
        if (typeof window.appendMessage === "function") {
          window.appendMessage(msgToInsert, groupChat);
        } else if (typeof window.renderChatInterfaceProxy === "function") {
          window.renderChatInterfaceProxy(groupChat.id);
        }
        if (isCurrentActive && groupChat.settings?.voiceMode === "auto" && typeof window.triggerAutoVoiceForPeerMessage === "function") {
          setTimeout(() => window.triggerAutoVoiceForPeerMessage(msgToInsert, groupChat), 150);
        }
      }

      if (window.db && window.db.chats) {
        await window.db.chats.put(groupChat);
      }

      if (isVisibleToMe) {
        const isGroupSticker =
          msgToInsert.type === "sticker" ||
          Boolean(msgToInsert.isPeerOnlySticker) ||
          Boolean(msgToInsert.meaning);
        const isGroupImage =
          !isGroupSticker &&
          (Array.isArray(msgToInsert.content) ||
            msgToInsert.type === "naiimag" ||
            msgToInsert.type === "nov" ||
            msgToInsert.type === "sd" ||
            msgToInsert.type === "image" ||
            msgToInsert.type === "realimag" ||
            msgToInsert.type === "novelai" ||
            msgToInsert.type === "nai_image" ||
            msgToInsert.type === "module_pure_image" ||
            msgToInsert.isModuleImageOnly ||
            Boolean(msgToInsert.imageUrl) ||
            Boolean(msgToInsert.image));
        const previewText =
          msgToInsert.type === "voice_message"
            ? "[语音]"
            : isGroupSticker
              ? `[表情: ${msgToInsert.meaning || "表情"}]`
              : isGroupImage
                ? "[图片]"
                : String(msgToInsert.content || "");

        this.showPeerNotice(
          `${msgToInsert.senderName}: ${previewText}`,
          () => {
            if (typeof window.openChat === "function") {
              window.openChat(groupChat.id);
            }
          },
          {
            title: groupChat.name || "群聊",
            message: `${msgToInsert.senderName}: ${previewText}`,
            avatar: groupChat.settings?.groupAvatar || msgToInsert.senderAvatar,
            chatId: groupChat.id,
            tag: "peer_gmsg_" + groupChat.id
          }
        );
      }

      await this.refreshAppChatAndContactsUI();
    },

    broadcastMessageEdit: function (chat, originalTimestamp, messagesToInsert) {
      if (!chat || !originalTimestamp || !Array.isArray(messagesToInsert)) return;
      const myCode = this.getOrCreateMyPeerCode();
      const targets = [];

      if (chat.isGroup && chat.isPeerGroup) {
        (chat.members || []).forEach((m) => {
          if ((m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode) {
            targets.push(m.peerCode);
          }
        });
      } else if (chat.roleType === "peer" && chat.peerCode) {
        targets.push(chat.peerCode);
      }

      const sharedGroupId = chat.isGroup ? (chat.peerGroupId || chat.id) : "";
      for (const peerCode of targets) {
        const pkt = {
          type: "msg_edit",
          eventId: "medit_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          fromCode: myCode,
          toCode: peerCode,
          isGroup: Boolean(chat.isGroup),
          groupId: sharedGroupId,
          originalTimestamp: originalTimestamp,
          messagesToInsert: messagesToInsert,
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(peerCode, pkt, "/api/peer/send", false);
      }
    },

    receiveMessageEdit: async function (data) {
      if (!data || !data.originalTimestamp || !Array.isArray(data.messagesToInsert)) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (data.fromCode === myCode) return;

      const chat = data.isGroup
        ? await this.findPeerGroupChatByIdAsync(data.groupId)
        : await this.findPeerChatByCodeAsync(data.fromCode);
      if (!chat || !Array.isArray(chat.history)) return;

      const idx = chat.history.findIndex((m) => m.timestamp === data.originalTimestamp);
      if (idx === -1) return;

      const origMsg = chat.history[idx];
      const mapped = data.messagesToInsert.map((nm) => ({
        ...origMsg,
        ...nm,
        role: origMsg.role,
        isPeerUserMessage: origMsg.isPeerUserMessage,
        senderPeerCode: origMsg.senderPeerCode
      }));

      chat.history.splice(idx, 1, ...mapped);
      let reassignTs = data.originalTimestamp;
      for (let i = idx; i < chat.history.length; i++) {
        chat.history[i].timestamp = reassignTs++;
      }

      if (window.db && window.db.chats) {
        await window.db.chats.put(chat);
      }
      if (window.state && String(window.state.activeChatId) === String(chat.id)) {
        if (typeof window.renderChatInterfaceProxy === "function") {
          window.renderChatInterfaceProxy(chat.id);
        }
      }
      await this.refreshAppChatAndContactsUI();
    },

    broadcastTypingStatus: function (chat, isTyping) {
      if (!chat) return;
      const myCode = this.getOrCreateMyPeerCode();
      const targetSet = new Set();
      let soloThreadId = null;

      if (chat.isGroup && (chat.isPeerGroup || (typeof window.isPeerGroupChat === "function" && window.isPeerGroupChat(chat)))) {
        if (chat.activeLineMode === "solo") {
          const activeThread = typeof window.getActiveSoloThread === "function"
            ? window.getActiveSoloThread(chat)
            : null;
          if (activeThread) {
            soloThreadId = activeThread.id;
            const participants = Array.isArray(activeThread.playerPeerCodes) && activeThread.playerPeerCodes.length > 0
              ? activeThread.playerPeerCodes
              : [activeThread.ownerPeerCode || myCode];
            participants.forEach((pCode) => {
              if (pCode && pCode !== myCode) targetSet.add(pCode);
            });
          }
        } else {
          (chat.members || []).forEach((m) => {
            if ((m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode) {
              targetSet.add(m.peerCode);
            }
          });
          if (chat.settings && Array.isArray(chat.settings.peerMembers)) {
            chat.settings.peerMembers.forEach((pm) => {
              const pCode = typeof pm === "string" ? pm : (pm && pm.peerCode);
              if (pCode && pCode !== myCode) {
                targetSet.add(pCode);
              }
            });
          }
        }
      } else if (chat.roleType === "peer" && chat.peerCode) {
        targetSet.add(chat.peerCode);
      }

      const sharedGroupId = chat.isGroup ? (chat.peerGroupId || chat.id) : "";
      for (const peerCode of targetSet) {
        const pkt = {
          type: "group_typing_status",
          eventId: "gtyp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          fromCode: myCode,
          toCode: peerCode,
          isGroup: Boolean(chat.isGroup),
          groupId: sharedGroupId,
          soloThreadId: soloThreadId,
          isTyping: Boolean(isTyping),
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(peerCode, pkt, "/api/peer/send", false);
      }
    },

    receiveTypingStatus: async function (data) {
      if (!data) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (data.fromCode === myCode) return;

      const chat = data.isGroup
        ? await this.findPeerGroupChatByIdAsync(data.groupId)
        : await this.findPeerChatByCodeAsync(data.fromCode);
      if (!chat) return;

      if (data.isGroup) {
        if (data.soloThreadId) {
          const activeThread = typeof window.getActiveSoloThread === "function" ? window.getActiveSoloThread(chat) : null;
          const isViewingThisSolo = chat.activeLineMode === "solo" && activeThread && (activeThread.id === data.soloThreadId || ("solo_" + activeThread.id) === data.soloThreadId || activeThread.id === ("solo_" + data.soloThreadId));
          if (!isViewingThisSolo) {
            return;
          }
        } else {
          if (chat.activeLineMode === "solo") {
            return;
          }
        }
      }

      window.remoteGeneratingChats = window.remoteGeneratingChats || {};
      const sharedGrpId = chat.peerGroupId || chat.id;
      if (data.isTyping) {
        window.remoteGeneratingChats[chat.id] = true;
        window.remoteGeneratingChats[String(chat.id)] = true;
        if (sharedGrpId) window.remoteGeneratingChats[String(sharedGrpId)] = true;
      } else {
        delete window.remoteGeneratingChats[chat.id];
        delete window.remoteGeneratingChats[String(chat.id)];
        if (sharedGrpId) delete window.remoteGeneratingChats[String(sharedGrpId)];
      }

      if (window.state && String(window.state.activeChatId) === String(chat.id)) {
        const typingInd = document.getElementById("typing-indicator");
        const chatHeaderTitle = document.getElementById("chat-header-title");
        const messagesContainer = document.getElementById("chat-messages");
        if (chat.isGroup) {
          if (typingInd) {
            if (data.isTyping) {
              const wasAtBottom = typeof window.isChatScrolledNearBottom === "function"
                ? window.isChatScrolledNearBottom(messagesContainer)
                : true;
              typingInd.textContent = "群成员正在回复中...";
              typingInd.style.display = "block";
              if (messagesContainer) {
                messagesContainer.appendChild(typingInd);
                if (wasAtBottom) {
                  messagesContainer.scrollTop = messagesContainer.scrollHeight;
                }
              }
            } else {
              const isLocalGen = !!(
                (window.activeGeneratingChats && (window.activeGeneratingChats[chat.id] || window.activeGeneratingChats[String(chat.id)])) ||
                (window.activeKeeperWaitingBubble && (window.activeKeeperWaitingBubble[chat.id] || window.activeKeeperWaitingBubble[String(chat.id)]))
              );
              if (!isLocalGen) {
                typingInd.style.display = "none";
              }
            }
          }
          if (chatHeaderTitle) {
            chatHeaderTitle.textContent = typeof window.getEffectiveChatDisplayTitle === "function"
              ? window.getEffectiveChatDisplayTitle(chat)
              : chat.name;
            chatHeaderTitle.classList.remove("typing-status");
          }
        } else {
          if (typingInd) {
            typingInd.style.display = "none";
          }
          if (chatHeaderTitle) {
            if (data.isTyping) {
              chatHeaderTitle.textContent = "对方正在输入中...";
              chatHeaderTitle.classList.add("typing-status");
            } else {
              const displayName = chat.settings?.remarkName ? chat.settings.remarkName : chat.name;
              chatHeaderTitle.textContent = displayName;
              chatHeaderTitle.classList.remove("typing-status");
            }
          }
        }
      }
    },

    broadcastMessageDelete: function (chat, deletedTimestamps, rerollAfterTimestamp, clearAll) {
      if (!chat) return;
      if ((!Array.isArray(deletedTimestamps) || deletedTimestamps.length === 0) && !rerollAfterTimestamp && !clearAll) return;
      const myCode = this.getOrCreateMyPeerCode();
      const targetSet = new Set();

      if (chat.isGroup && (chat.isPeerGroup || (typeof window.isPeerGroupChat === "function" && window.isPeerGroupChat(chat)))) {
        (chat.members || []).forEach((m) => {
          if ((m.isPeerMember || m.roleType === "peer") && m.peerCode && m.peerCode !== myCode) {
            targetSet.add(m.peerCode);
          }
        });
        if (chat.settings && Array.isArray(chat.settings.peerMembers)) {
          chat.settings.peerMembers.forEach((pm) => {
            const pCode = typeof pm === "string" ? pm : (pm && pm.peerCode);
            if (pCode && pCode !== myCode) {
              targetSet.add(pCode);
            }
          });
        }
      } else if (chat.roleType === "peer" && chat.peerCode) {
        targetSet.add(chat.peerCode);
      }
      const targets = Array.from(targetSet);

      const sharedGroupId = chat.isGroup ? (chat.peerGroupId || chat.id) : "";
      for (const peerCode of targets) {
        const pkt = {
          type: "msg_delete",
          eventId: "mdel_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
          fromCode: myCode,
          toCode: peerCode,
          isGroup: Boolean(chat.isGroup),
          groupId: sharedGroupId,
          deletedTimestamps: Array.isArray(deletedTimestamps) ? deletedTimestamps : [],
          rerollAfterTimestamp: rerollAfterTimestamp || null,
          clearAll: Boolean(clearAll),
          timestamp: Date.now()
        };
        this.dispatchPacketToNetwork(peerCode, pkt, "/api/peer/send", false);
      }
    },

    receiveMessageDelete: async function (data) {
      if (!data) return;
      const myCode = this.getOrCreateMyPeerCode();
      if (data.fromCode === myCode) return;

      const chat = data.isGroup
        ? await this.findPeerGroupChatByIdAsync(data.groupId)
        : await this.findPeerChatByCodeAsync(data.fromCode);
      if (!chat || !Array.isArray(chat.history)) return;

      let changed = false;
      if (data.clearAll) {
        const clearTs = Number(data.timestamp) || Date.now();
        chat.history = [];
        if (Array.isArray(chat.mainLineHistory)) chat.mainLineHistory = [];
        if (chat.innerVoiceHistory) chat.innerVoiceHistory = [];
        chat.latestInnerVoice = null;
        if (!chat.settings) chat.settings = {};
        chat.settings.historyClearedAt = Math.max(Number(chat.settings.historyClearedAt) || 0, clearTs);
        if (chat.settings.summary && typeof chat.settings.summary === "object") {
          chat.settings.summary.lastSummaryIndex = -1;
        }
        if (chat.settings.soloLineConfig && Array.isArray(chat.settings.soloLineConfig.threads)) {
          chat.settings.soloLineConfig.threads.forEach((t) => {
            if (t) {
              t.history = [];
              t.summaryText = "";
            }
          });
        }
        if (chat.settings.sharedSoloRecords && typeof chat.settings.sharedSoloRecords === "object") {
          chat.settings.sharedSoloRecords = {};
        }
        if (chat.viewingPeerSoloThread) {
          chat.viewingPeerSoloThread.history = [];
          chat.viewingPeerSoloThread.publicHistory = [];
        }
        if (Array.isArray(chat.settings.essenceMessages)) {
          chat.settings.essenceMessages = [];
        }
        if (chat.settings.peerPhoneData && typeof chat.settings.peerPhoneData === "object") {
          chat.settings.peerPhoneData.messages = [];
          chat.settings.peerPhoneData.clearedAt = clearTs;
        }
        if (typeof window.updatePeerPhoneBtnUI === "function") {
          window.updatePeerPhoneBtnUI(chat);
        }
        changed = true;
      } else {
        const delTsList = Array.isArray(data.deletedTimestamps) ? data.deletedTimestamps : [];
        const delSet = new Set(delTsList.map((t) => String(t)));
        const rerollAfterTs = data.rerollAfterTimestamp ? Number(data.rerollAfterTimestamp) : null;
        const beforeLen = chat.history.length;

        if (delTsList.length > 0 && typeof window.purgeDeletedMessagesFromChat === "function") {
          window.purgeDeletedMessagesFromChat(chat, delTsList);
          changed = true;
        }

        chat.history = chat.history.filter((m) => {
          if (!m) return false;
          if (delSet.has(String(m.timestamp))) return false;
          if (
            rerollAfterTs &&
            m.timestamp > rerollAfterTs &&
            m.type !== "summary" &&
            !m.isPeerUserMessage &&
            !m.isDiceMessage &&
            m.senderName !== "骰娘" &&
            m.sender !== "骰娘" &&
            m.role === "assistant"
          ) {
            return false;
          }
          return true;
        });

        if (chat.history.length !== beforeLen) {
          changed = true;
        }
      }

      if (changed) {
        if (window.state && window.state.chats) {
          window.state.chats[chat.id] = chat;
        }
        if (window.db && window.db.chats) {
          await window.db.chats.put(chat);
        }
        if (window.state && String(window.state.activeChatId) === String(chat.id)) {
          if (typeof window.renderChatInterfaceProxy === "function") {
            window.renderChatInterfaceProxy(chat.id);
          }
        }
        await this.refreshAppChatAndContactsUI();
      }
      await this.refreshAppChatAndContactsUI();
    },

    renderFriendRequestsUI: function () {
      this.updatePeerRequestBadges();
      const section = document.getElementById("peer-requests-section");
      const listEl = document.getElementById("peer-requests-list");
      if (!section || !listEl) return;

      const reqs = this.getIncomingRequests();
      const groupInvs = this.getIncomingGroupInvites();
      listEl.innerHTML = "";

      if (reqs.length === 0 && groupInvs.length === 0) {
        section.style.display = "none";
        return;
      }

      section.style.display = "flex";
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";

      groupInvs.forEach((inv) => {
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "8px";
        row.style.padding = "8px";
        row.style.background = "var(--secondary-bg)";
        row.style.border = "1px solid var(--border-color)";
        row.style.borderRadius = "8px";
        row.style.boxSizing = "border-box";
        row.style.width = "100%";

        const img = document.createElement("img");
        img.src = inv.fromAvatar || defaultAva;
        img.style.width = "34px";
        img.style.height = "34px";
        img.style.minWidth = "34px";
        img.style.flex = "0 0 34px";
        img.style.borderRadius = "50%";
        img.style.objectFit = "cover";
        img.style.border = "1px solid var(--border-color)";

        const infoCol = document.createElement("div");
        infoCol.style.flex = "1 1 auto";
        infoCol.style.minWidth = "0";
        infoCol.style.overflow = "hidden";
        infoCol.style.display = "flex";
        infoCol.style.flexDirection = "column";
        infoCol.style.gap = "2px";

        const nameSpan = document.createElement("span");
        nameSpan.textContent = "群聊邀请: " + (inv.groupName || "联机群聊");
        nameSpan.style.fontSize = "12.5px";
        nameSpan.style.fontWeight = "600";
        nameSpan.style.color = "var(--text-primary)";
        nameSpan.style.whiteSpace = "nowrap";
        nameSpan.style.overflow = "hidden";
        nameSpan.style.textOverflow = "ellipsis";

        const subSpan = document.createElement("span");
        subSpan.textContent = "来自: " + (inv.fromName || "密友");
        subSpan.style.fontSize = "11px";
        subSpan.style.color = "var(--text-secondary)";
        subSpan.style.whiteSpace = "nowrap";
        subSpan.style.overflow = "hidden";
        subSpan.style.textOverflow = "ellipsis";

        infoCol.appendChild(nameSpan);
        infoCol.appendChild(subSpan);

        const btnBox = document.createElement("div");
        btnBox.style.display = "flex";
        btnBox.style.gap = "6px";
        btnBox.style.flexShrink = "0";
        btnBox.style.marginLeft = "auto";
        btnBox.style.alignItems = "center";

        const acceptBtn = document.createElement("button");
        acceptBtn.type = "button";
        acceptBtn.className = "moe-btn";
        acceptBtn.textContent = "加入";
        acceptBtn.style.flex = "0 0 44px";
        acceptBtn.style.width = "44px";
        acceptBtn.style.minWidth = "44px";
        acceptBtn.style.maxWidth = "44px";
        acceptBtn.style.height = "28px";
        acceptBtn.style.padding = "0";
        acceptBtn.style.fontSize = "12px";
        acceptBtn.style.borderRadius = "6px";
        acceptBtn.style.background = "var(--accent-color)";
        acceptBtn.style.color = "var(--card-bg)";
        acceptBtn.style.border = "none";
        acceptBtn.style.display = "inline-flex";
        acceptBtn.style.alignItems = "center";
        acceptBtn.style.justifyContent = "center";
        acceptBtn.style.cursor = "pointer";
        acceptBtn.onclick = () => {
          this.acceptGroupInvite(inv.groupId);
        };

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "moe-btn";
        rejectBtn.textContent = "忽略";
        rejectBtn.style.flex = "0 0 44px";
        rejectBtn.style.width = "44px";
        rejectBtn.style.minWidth = "44px";
        rejectBtn.style.maxWidth = "44px";
        rejectBtn.style.height = "28px";
        rejectBtn.style.padding = "0";
        rejectBtn.style.fontSize = "12px";
        rejectBtn.style.borderRadius = "6px";
        rejectBtn.style.background = "var(--card-bg)";
        rejectBtn.style.color = "var(--text-secondary)";
        rejectBtn.style.border = "1px solid var(--border-color)";
        rejectBtn.style.display = "inline-flex";
        rejectBtn.style.alignItems = "center";
        rejectBtn.style.justifyContent = "center";
        rejectBtn.style.cursor = "pointer";
        rejectBtn.onclick = () => {
          this.rejectGroupInvite(inv.groupId);
        };

        btnBox.appendChild(acceptBtn);
        btnBox.appendChild(rejectBtn);

        row.appendChild(img);
        row.appendChild(infoCol);
        row.appendChild(btnBox);
        listEl.appendChild(row);
      });

      reqs.forEach((req) => {
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "8px";
        row.style.padding = "8px";
        row.style.background = "var(--secondary-bg)";
        row.style.border = "1px solid var(--border-color)";
        row.style.borderRadius = "8px";
        row.style.boxSizing = "border-box";
        row.style.width = "100%";

        const img = document.createElement("img");
        img.src = req.fromAvatar || defaultAva;
        img.style.width = "34px";
        img.style.height = "34px";
        img.style.minWidth = "34px";
        img.style.flex = "0 0 34px";
        img.style.borderRadius = "50%";
        img.style.objectFit = "cover";
        img.style.border = "1px solid var(--border-color)";

        const infoCol = document.createElement("div");
        infoCol.style.flex = "1 1 auto";
        infoCol.style.minWidth = "0";
        infoCol.style.overflow = "hidden";
        infoCol.style.display = "flex";
        infoCol.style.flexDirection = "column";
        infoCol.style.gap = "2px";

        const nameSpan = document.createElement("span");
        nameSpan.textContent = req.fromName || "密友";
        nameSpan.style.fontSize = "12.5px";
        nameSpan.style.fontWeight = "600";
        nameSpan.style.color = "var(--text-primary)";
        nameSpan.style.whiteSpace = "nowrap";
        nameSpan.style.overflow = "hidden";
        nameSpan.style.textOverflow = "ellipsis";

        const codeSpan = document.createElement("span");
        codeSpan.textContent = req.fromCode;
        codeSpan.style.fontSize = "11px";
        codeSpan.style.color = "var(--text-secondary)";
        codeSpan.style.whiteSpace = "nowrap";
        codeSpan.style.overflow = "hidden";
        codeSpan.style.textOverflow = "ellipsis";
        codeSpan.style.fontFamily = "monospace";

        infoCol.appendChild(nameSpan);
        infoCol.appendChild(codeSpan);

        const btnBox = document.createElement("div");
        btnBox.style.display = "flex";
        btnBox.style.gap = "6px";
        btnBox.style.flexShrink = "0";
        btnBox.style.marginLeft = "auto";
        btnBox.style.alignItems = "center";

        const acceptBtn = document.createElement("button");
        acceptBtn.type = "button";
        acceptBtn.className = "moe-btn";
        acceptBtn.textContent = "同意";
        acceptBtn.style.flex = "0 0 44px";
        acceptBtn.style.width = "44px";
        acceptBtn.style.minWidth = "44px";
        acceptBtn.style.maxWidth = "44px";
        acceptBtn.style.height = "28px";
        acceptBtn.style.padding = "0";
        acceptBtn.style.fontSize = "12px";
        acceptBtn.style.borderRadius = "6px";
        acceptBtn.style.background = "var(--accent-color)";
        acceptBtn.style.color = "var(--card-bg)";
        acceptBtn.style.border = "none";
        acceptBtn.style.display = "inline-flex";
        acceptBtn.style.alignItems = "center";
        acceptBtn.style.justifyContent = "center";
        acceptBtn.style.cursor = "pointer";
        acceptBtn.onclick = () => {
          this.acceptFriendRequest(req.fromCode);
        };

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "moe-btn";
        rejectBtn.textContent = "拒绝";
        rejectBtn.style.flex = "0 0 44px";
        rejectBtn.style.width = "44px";
        rejectBtn.style.minWidth = "44px";
        rejectBtn.style.maxWidth = "44px";
        rejectBtn.style.height = "28px";
        rejectBtn.style.padding = "0";
        rejectBtn.style.fontSize = "12px";
        rejectBtn.style.borderRadius = "6px";
        rejectBtn.style.background = "var(--card-bg)";
        rejectBtn.style.color = "var(--text-secondary)";
        rejectBtn.style.border = "1px solid var(--border-color)";
        rejectBtn.style.display = "inline-flex";
        rejectBtn.style.alignItems = "center";
        rejectBtn.style.justifyContent = "center";
        rejectBtn.style.cursor = "pointer";
        rejectBtn.onclick = () => {
          this.rejectFriendRequest(req.fromCode);
        };

        btnBox.appendChild(acceptBtn);
        btnBox.appendChild(rejectBtn);

        row.appendChild(img);
        row.appendChild(infoCol);
        row.appendChild(btnBox);
        listEl.appendChild(row);
      });
    },

    receivePeerMessage: async function (data) {
      const fromCode = data.fromCode;
      const content = data.content || (data.audioData ? "[语音消息]" : "");
      const myCode = this.getOrCreateMyPeerCode();
      if (!fromCode || (!content && !data.audioData) || fromCode === myCode) return;

      if (this.isPeerDeletedByUser(fromCode)) {
        const rmPayload = {
          type: "friend_remove",
          eventId: "evt_rm_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),
          fromCode: myCode,
          toCode: fromCode,
          timestamp: Date.now()
        };
        this.transmitPacketRaw(fromCode, rmPayload, "/api/peer/send", false);
        return;
      }

      const cleanSenderAva = await this.normalizeIncomingPeerMedia(data.senderAvatar, "avatar");
      const cleanSenderFrame = await this.normalizeIncomingPeerMedia(data.senderAvatarFrame, "frame");
      const cleanPeerFrame = await this.normalizeIncomingPeerMedia(data.peerAvatarFrame, "frame");

      let peerChat = await this.findPeerChatByCodeAsync(fromCode);
      if (!peerChat) {
        const backupMap = this.getSavedFriendsBackup();
        const outMap = this.getOutgoingRequests();
        const savedInfo = backupMap[fromCode] || outMap[fromCode];
        if (!savedInfo) {
          return;
        }
        peerChat = await this.createOrUpdatePeerChatSession(
          fromCode,
          data.senderName || savedInfo.name || "密友",
          cleanSenderAva || savedInfo.avatar || "",
          savedInfo.groupId || null,
          savedInfo.hasCustomRemark ? (savedInfo.remarkName || "") : "",
          cleanSenderFrame || savedInfo.avatarFrame || ""
        );
      }

      if (!peerChat) return;

      if (!peerChat.settings) peerChat.settings = {};
      const prevPeerName = peerChat.name;
      const prevAiFrame = peerChat.settings.aiAvatarFrame || "";
      const prevMyFrame = peerChat.settings.myAvatarFrame || "";
      if (data.senderName && !this.isGenericPeerName(data.senderName)) {
        peerChat.name = data.senderName.trim();
        if (
          !peerChat.settings.hasCustomRemark ||
          this.isGenericPeerName(peerChat.settings.remarkName) ||
          peerChat.settings.remarkName === prevPeerName
        ) {
          peerChat.settings.remarkName = "";
          peerChat.settings.hasCustomRemark = false;
        }
      }
      if (cleanSenderAva && !this.isPlaceholderAvatar(cleanSenderAva)) {
        peerChat.settings.aiAvatar = cleanSenderAva;
      } else if (!peerChat.settings.aiAvatar || this.isPlaceholderAvatar(peerChat.settings.aiAvatar)) {
        peerChat.settings.aiAvatar = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
      }
      if (cleanSenderFrame) {
        peerChat.settings.aiAvatarFrame = cleanSenderFrame;
      }
      if (cleanPeerFrame) {
        peerChat.settings.myAvatarFrame = cleanPeerFrame;
      }
      const frameChangedOnMsg =
        (peerChat.settings.aiAvatarFrame || "") !== prevAiFrame ||
        (peerChat.settings.myAvatarFrame || "") !== prevMyFrame;
      this.saveFriendToBackup(peerChat);

      if (!Array.isArray(peerChat.history)) {
        peerChat.history = [];
      }

      const isDup = peerChat.history.some(
        (m) =>
          (data.eventId && m.eventId === data.eventId) ||
          (m.role === "assistant" && m.timestamp === data.timestamp && m.content === content)
      );
      if (isDup) return;

      const isVoice = data.msgType === "voice_message" || Boolean(data.audioData);
      const isSticker = data.msgType === "sticker" || Boolean(data.isPeerOnlySticker) || Boolean(data.meaning);
      const isImageMsg = Array.isArray(content) && content[0] && content[0].type === "image_url";
      const incomingMsg = {
        role: "assistant",
        type: isVoice ? "voice_message" : (isSticker ? "sticker" : undefined),
        eventId: data.eventId || "",
        sender: peerChat.name,
        senderName: peerChat.name,
        senderAvatar:
          peerChat.settings?.aiAvatar ||
          window.defaultAvatar ||
          "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg",
        content: content,
        meaning: data.meaning || "",
        isPeerOnlySticker: isSticker,
        audioData: data.audioData || "",
        audioDuration: data.audioDuration || 0,
        ...(data.quote ? { quote: data.quote } : {}),
        timestamp: data.timestamp || Date.now()
      };

      peerChat.history.push(incomingMsg);

      const chatScreen = document.getElementById("chat-interface-screen");
      const isBgNow = Boolean(
        document.hidden ||
        (typeof window.isEPhoneAppInBackground === "function" && window.isEPhoneAppInBackground())
      );
      const isThisPeerLoadedInDom =
        window.state &&
        String(window.state.activeChatId) === String(peerChat.id);
      const isCurrentActive =
        isThisPeerLoadedInDom &&
        chatScreen &&
        chatScreen.classList.contains("active") &&
        !isBgNow;

      if (!isCurrentActive) {
        peerChat.unreadCount = (peerChat.unreadCount || 0) + 1;
      }

      if (window.state && window.state.chats) {
        window.state.chats[peerChat.id] = peerChat;
        window.state.chats[String(peerChat.id)] = peerChat;
      }

      if (isCurrentActive || isThisPeerLoadedInDom) {
        const titleEl = document.getElementById("chat-header-title");
        const showName = (peerChat.settings && peerChat.settings.remarkName) || peerChat.name;
        if (titleEl && showName) titleEl.textContent = showName;
        if (frameChangedOnMsg && typeof window.renderChatInterfaceProxy === "function") {
          window.renderChatInterfaceProxy(peerChat.id);
        } else if (typeof window.appendMessage === "function") {
          window.appendMessage(incomingMsg, peerChat);
        } else if (typeof window.renderChatInterfaceProxy === "function") {
          window.renderChatInterfaceProxy(peerChat.id);
        }
      }

      if (window.db && window.db.chats) {
        await window.db.chats.put(peerChat);
      }

      const displayTitle = peerChat.settings?.remarkName || peerChat.name || "密友";
      const previewText = isVoice
        ? "[语音]"
        : isSticker
          ? `[表情: ${data.meaning || "表情"}]`
          : isImageMsg
            ? "[图片]"
            : String(content || "");

      this.showPeerNotice(
        previewText,
        () => {
          if (typeof window.openChat === "function") {
            window.openChat(peerChat.id);
          }
        },
        {
          title: displayTitle,
          message: previewText,
          avatar: peerChat.settings?.aiAvatar,
          chatId: peerChat.id,
          tag: "peer_msg_" + peerChat.id
        }
      );

      await this.refreshAppChatAndContactsUI();
    },

    receivePeerProfileUpdate: async function (data) {
      const peerCode = data.peerCode;
      const newName = typeof data.name === "string" ? data.name.trim() : "";
      const newAvatar = await this.normalizeIncomingPeerMedia(data.avatar, "avatar");
      const newPeerOwnFrame = await this.normalizeIncomingPeerMedia(data.myAvatarFrame, "frame");
      const newFrameForMe = await this.normalizeIncomingPeerMedia(data.peerAvatarFrame, "frame");
      const myCode = this.getOrCreateMyPeerCode();
      if (!peerCode || peerCode === myCode) return;
      if (this.isPeerDeletedByUser(peerCode)) return;

      const isGenericName = (n) => !n || n === "我" || n === "密友" || n === "你的昵称" || n === "点击修改昵称";
      const defaultAva = window.defaultAvatar || "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
      const isPlaceholderAva = (a) => this.isPlaceholderAvatar(a);

      let chat = await this.findPeerChatByCodeAsync(peerCode);
      if (!chat) {
        const outMap = this.getOutgoingRequests();
        const backupMap = this.getSavedFriendsBackup();
        const savedInfo = backupMap[peerCode] || outMap[peerCode];
        if (!savedInfo) return;
        const safeName = !isGenericName(newName) ? newName : (savedInfo.name || savedInfo.remarkName || "密友");
        const safeAva = !isPlaceholderAva(newAvatar) ? newAvatar : (savedInfo.avatar || "");
        chat = await this.createOrUpdatePeerChatSession(
          peerCode,
          safeName,
          safeAva,
          savedInfo.groupId || null,
          savedInfo.hasCustomRemark ? (savedInfo.remarkName || "") : "",
          newPeerOwnFrame || savedInfo.avatarFrame || ""
        );
      }
      if (!chat) return;

      if (!chat.settings) chat.settings = {};
      const prevAiFrame = chat.settings.aiAvatarFrame || "";
      const prevMyFrame = chat.settings.myAvatarFrame || "";
      const isRetained = Boolean(data.isRetainedProfile && !data.isSingleChatProfile);
      const canOverwriteSingle = !isRetained || !chat.settings.hasSyncedSingleProfile;
      if (!isRetained) {
        chat.settings.hasSyncedSingleProfile = true;
      }
      const oldName = chat.name;
      if (newName && !isGenericName(newName) && (canOverwriteSingle || isGenericName(chat.name))) {
        chat.name = newName;
        if (!chat.settings.hasCustomRemark || isGenericName(chat.settings.remarkName) || chat.settings.remarkName === oldName) {
          chat.settings.remarkName = "";
          chat.settings.hasCustomRemark = false;
        }
      }
      if (newAvatar && !isPlaceholderAva(newAvatar) && (canOverwriteSingle || isPlaceholderAva(chat.settings.aiAvatar))) {
        chat.settings.aiAvatar = newAvatar;
      } else if (!chat.settings.aiAvatar || isPlaceholderAva(chat.settings.aiAvatar)) {
        chat.settings.aiAvatar = newAvatar || defaultAva;
      }
      if (newPeerOwnFrame) {
        chat.settings.aiAvatarFrame = newPeerOwnFrame;
      } else if (data.isSingleChatProfile && data.myAvatarFrame === "") {
        chat.settings.aiAvatarFrame = "";
      }
      if (newFrameForMe) {
        chat.settings.myAvatarFrame = newFrameForMe;
      } else if (data.isSingleChatProfile && data.peerAvatarFrame === "") {
        chat.settings.myAvatarFrame = "";
      }
      const frameChanged =
        (chat.settings.aiAvatarFrame || "") !== prevAiFrame ||
        (chat.settings.myAvatarFrame || "") !== prevMyFrame;
      if (Array.isArray(chat.history)) {
        for (const hm of chat.history) {
          if (hm && hm.role === "assistant") {
            if (chat.name && !isGenericName(chat.name)) {
              hm.senderName = chat.name;
              hm.sender = chat.name;
            }
            if (chat.settings.aiAvatar && !isPlaceholderAva(chat.settings.aiAvatar)) {
              hm.senderAvatar = chat.settings.aiAvatar;
            }
          }
        }
      }

      if (window.db && window.db.chats) {
        await window.db.chats.put(chat);
      }
      this.saveFriendToBackup(chat);

      const chatScreenEl = document.getElementById("chat-interface-screen");
      const isViewingThisChatNow = Boolean(
        chatScreenEl &&
        chatScreenEl.classList.contains("active") &&
        window.state &&
        String(window.state.activeChatId) === String(chat.id)
      );
      if (isViewingThisChatNow) {
        const titleEl = document.getElementById("chat-header-title");
        const showName = (chat.settings && chat.settings.hasCustomRemark && chat.settings.remarkName) || chat.name;
        if (titleEl && showName && !titleEl.classList.contains("typing-status")) {
          titleEl.textContent = showName;
        }
        const applyImgSafe = (imgEl, urlVal) => {
          if (!imgEl || !urlVal) return;
          imgEl.removeAttribute("data-avatar-fallback-active");
          imgEl.removeAttribute("data-bear-svg-fallback");
          imgEl.removeAttribute("data-original-failed-src");
          if (typeof window.setCleanPreviewImgSrc === "function") {
            window.setCleanPreviewImgSrc(imgEl, urlVal);
          } else {
            imgEl.src = urlVal;
          }
        };
        const chatAvatarEl = document.getElementById("chat-header-avatar");
        if (chatAvatarEl && chat.settings.aiAvatar) {
          applyImgSafe(chatAvatarEl, chat.settings.aiAvatar);
        }
        if (frameChanged && typeof window.renderChatInterfaceProxy === "function") {
          window.renderChatInterfaceProxy(chat.id);
        } else if (chat.settings.aiAvatar) {
          const msgBox = document.getElementById("chat-messages");
          if (msgBox) {
            msgBox.querySelectorAll(".message-wrapper.ai .message-avatar, .message-wrapper.ai .avatar, .message-wrapper.ai .avatar-img").forEach((imgEl) => {
              applyImgSafe(imgEl, chat.settings.aiAvatar);
            });
            if (typeof window.hydrateDomVaultImages === "function") {
              window.hydrateDomVaultImages(msgBox);
            }
          }
        }
      }

      await this.refreshAppChatAndContactsUI();
    },

    sendDirectPeerMessage: async function (chat, msg) {
      if (!chat || chat.roleType !== "peer" || !chat.peerCode) return;
      this.ensureNotificationPermission();

      const myCode = this.getOrCreateMyPeerCode();
      const myProfile = this.getMyProfile();
      const rawAva = chat.settings?.myAvatar || myProfile.avatar;
      const smallAva = await this.compressAvatarForWire(rawAva);
      const wireMyFrame = await this.compressAvatarFrameForWire(chat.settings?.myAvatarFrame || "");
      const wirePeerFrame = await this.compressAvatarFrameForWire(chat.settings?.aiAvatarFrame || "");
      const eventId = msg.eventId || "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);
      msg.eventId = eventId;
      const isSticker = msg.type === "sticker" || Boolean(msg.isPeerOnlySticker) || Boolean(msg.meaning);

      const payload = {
        type: "message",
        eventId: eventId,
        fromCode: myCode,
        toCode: chat.peerCode,
        content: msg.content || "[语音消息]",
        msgType: msg.type === "voice_message" ? "voice_message" : (isSticker ? "sticker" : "text"),
        meaning: msg.meaning || "",
        isPeerOnlySticker: isSticker,
        audioData: msg.audioData || "",
        audioDuration: msg.audioDuration || 0,
        senderName: (chat.settings?.myName && chat.settings.myName !== "我" ? chat.settings.myName : "") || myProfile.name || "我",
        senderAvatar: smallAva,
        senderAvatarFrame: wireMyFrame,
        peerAvatarFrame: wirePeerFrame,
        ...(msg.quote
          ? {
              quote:
                msg.quote.senderName === "我" && ((chat.settings?.myName && chat.settings.myName !== "我") || myProfile.name)
                  ? { ...msg.quote, senderName: (chat.settings?.myName && chat.settings.myName !== "我" ? chat.settings.myName : myProfile.name) }
                  : msg.quote
            }
          : {}),
        timestamp: msg.timestamp || Date.now()
      };

      this.dispatchPacketToNetwork(chat.peerCode, payload, "/api/peer/send", false);
    },

    syncSinglePeerChatProfile: async function (chat) {
      if (!chat || chat.roleType !== "peer" || chat.isGroup || !chat.peerCode) return;
      const myCode = this.getOrCreateMyPeerCode();
      const myProfile = this.getMyProfile();
      const rawName = (chat.settings && chat.settings.myName) || "";
      const name = (rawName && !this.isGenericPeerName(rawName) ? rawName.trim() : "") || (myProfile.name && !this.isGenericPeerName(myProfile.name) ? myProfile.name.trim() : "");
      const rawAvatar = (chat.settings && chat.settings.myAvatar) || "";
      const avatar = (rawAvatar && !this.isPlaceholderAvatar(rawAvatar) ? rawAvatar : "") || (!this.isPlaceholderAvatar(myProfile.avatar) ? myProfile.avatar : "");
      const rawMyFrame = (chat.settings && chat.settings.myAvatarFrame !== undefined) ? chat.settings.myAvatarFrame : (myProfile.myAvatarFrame || "");
      const rawPeerFrame = (chat.settings && chat.settings.aiAvatarFrame) || "";
      const smallAva = await this.compressAvatarForWire(avatar);
      const wireMyFrame = await this.compressAvatarFrameForWire(rawMyFrame);
      const wirePeerFrame = await this.compressAvatarFrameForWire(rawPeerFrame);
      if (!name && !smallAva && !wireMyFrame && !wirePeerFrame && rawMyFrame !== "") return;

      const payload = {
        type: "profile_update",
        isSingleChatProfile: true,
        eventId: "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9) + "_" + chat.peerCode,
        peerCode: myCode,
        toCode: chat.peerCode,
        name: name || undefined,
        avatar: smallAva || undefined,
        myAvatarFrame: wireMyFrame,
        peerAvatarFrame: wirePeerFrame,
        targetCodes: [chat.peerCode],
        timestamp: Date.now()
      };
      this.dispatchPacketToNetwork(chat.peerCode, payload, "/api/peer/profile", false);
    },

    syncSinglePeerChatProfileByCode: async function (peerCode) {
      const norm = this.normalizePeerCode(peerCode);
      if (!norm) return;
      if (!this._lastSingleProfileSyncAt) this._lastSingleProfileSyncAt = {};
      const now = Date.now();
      if (this._lastSingleProfileSyncAt[norm] && now - this._lastSingleProfileSyncAt[norm] < 15000) {
        return;
      }
      this._lastSingleProfileSyncAt[norm] = now;
      const chat = await this.findPeerChatByCodeAsync(norm);
      if (chat && !chat.isGroup) {
        await this.syncSinglePeerChatProfile(chat);
      }
    },

    syncAllSinglePeerChatProfiles: async function () {
      if (!window.state || !window.state.chats) return;
      for (const chat of Object.values(window.state.chats)) {
        if (chat && chat.roleType === "peer" && !chat.isGroup && chat.peerCode) {
          const norm = this.normalizePeerCode(chat.peerCode);
          if (!this._lastSingleProfileSyncAt) this._lastSingleProfileSyncAt = {};
          const now = Date.now();
          if (this._lastSingleProfileSyncAt[norm] && now - this._lastSingleProfileSyncAt[norm] < 12000) {
            continue;
          }
          this._lastSingleProfileSyncAt[norm] = now;
          await this.syncSinglePeerChatProfile(chat);
        }
      }
    },

    ensureVoiceRecordPanel: function () {
      const inputArea = document.getElementById("chat-input-area");
      if (!inputArea) return null;
      let panel = document.getElementById("peer-voice-record-panel");
      if (panel) return panel;

      panel = document.createElement("div");
      panel.id = "peer-voice-record-panel";
      panel.innerHTML = `
        <div class="peer-record-status-text" id="peer-record-status-text">点击下方麦克风开始录音</div>
        <div class="peer-record-mic-wrap">
          <div class="peer-record-mic-ring"></div>
          <button type="button" class="peer-record-mic-btn" id="peer-record-mic-btn" title="录音">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
              <line x1="12" y1="19" x2="12" y2="23"></line>
              <line x1="8" y1="23" x2="16" y2="23"></line>
            </svg>
          </button>
        </div>
        <div class="peer-record-actions-row">
          <button type="button" class="moe-btn" id="peer-record-cancel-btn" style="flex: 0 0 84px; width: 84px; height: 34px; padding: 0; font-size: 12.5px; border-radius: 8px; background: var(--secondary-bg); color: var(--text-primary); border: 1px solid var(--border-color); display: inline-flex; align-items: center; justify-content: center;">取消</button>
          <button type="button" class="moe-btn" id="peer-record-send-btn" style="flex: 0 0 84px; width: 84px; height: 34px; padding: 0; font-size: 12.5px; border-radius: 8px; background: var(--accent-color); color: var(--card-bg); border: none; display: inline-flex; align-items: center; justify-content: center;">发送</button>
        </div>
      `;
      inputArea.appendChild(panel);

      const micBtn = document.getElementById("peer-record-mic-btn");
      const cancelBtn = document.getElementById("peer-record-cancel-btn");
      const sendBtn = document.getElementById("peer-record-send-btn");

      if (micBtn) {
        micBtn.addEventListener("click", () => {
          if (this.isRecording) {
            this.stopVoiceRecordingOnly();
          } else {
            this.startVoiceRecording();
          }
        });
      }
      if (cancelBtn) {
        cancelBtn.addEventListener("click", () => {
          this.cancelVoiceRecording();
        });
      }
      if (sendBtn) {
        sendBtn.addEventListener("click", () => {
          this.stopAndSendVoiceRecording();
        });
      }

      return panel;
    },

    toggleVoiceRecordPanel: function () {
      const panel = this.ensureVoiceRecordPanel();
      if (!panel) return;
      if (panel.classList.contains("visible")) {
        this.cancelVoiceRecording();
        panel.classList.remove("visible");
      } else {
        this.recordedDataUrl = "";
        this.recordedDuration = 0;
        const statusEl = document.getElementById("peer-record-status-text");
        if (statusEl) statusEl.textContent = "点击下方麦克风开始录音";
        panel.classList.add("visible");
      }
    },

    formatSecToTimer: function (sec) {
      const s = Math.max(0, Math.floor(sec));
      const mm = String(Math.floor(s / 60)).padStart(2, "0");
      const ss = String(s % 60).padStart(2, "0");
      return mm + ":" + ss;
    },

    startVoiceRecording: async function () {
      if (this.isRecording) return;
      const statusEl = document.getElementById("peer-record-status-text");
      const panel = this.ensureVoiceRecordPanel();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (statusEl) statusEl.textContent = "当前浏览器不支持麦克风录音";
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.recordedChunks = [];
        this.recordedDataUrl = "";
        this.recordedDuration = 0;

        let options = { audioBitsPerSecond: 16000 };
        if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
          if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
            options.mimeType = "audio/webm;codecs=opus";
          } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
            options.mimeType = "audio/mp4";
          } else if (MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")) {
            options.mimeType = "audio/ogg;codecs=opus";
          }
        }

        let recorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch (e) {
          recorder = new MediaRecorder(stream);
        }

        this.mediaRecorder = recorder;
        this.isRecording = true;
        this.recordStartTime = Date.now();
        if (panel) panel.classList.add("recording");
        if (statusEl) statusEl.textContent = "正在录音 00:00";

        if (this.recordTimerInterval) clearInterval(this.recordTimerInterval);
        this.recordTimerInterval = setInterval(() => {
          const elapsed = Math.floor((Date.now() - this.recordStartTime) / 1000);
          if (statusEl) statusEl.textContent = "正在录音 " + this.formatSecToTimer(elapsed);
          if (elapsed >= 58) {
            this.stopVoiceRecordingOnly();
          }
        }, 300);

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.recordedChunks.push(ev.data);
          }
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
        };

        recorder.start(200);
      } catch (err) {
        if (statusEl) statusEl.textContent = "无法访问麦克风，请允许麦克风权限";
      }
    },

    stopVoiceRecordingOnly: function () {
      return new Promise((resolve) => {
        const panel = document.getElementById("peer-voice-record-panel");
        const statusEl = document.getElementById("peer-record-status-text");
        if (this.recordTimerInterval) {
          clearInterval(this.recordTimerInterval);
          this.recordTimerInterval = null;
        }
        if (panel) panel.classList.remove("recording");

        if (!this.mediaRecorder || !this.isRecording) {
          resolve(this.recordedDataUrl || "");
          return;
        }

        this.isRecording = false;
        const durationSec = Math.max(1, Math.round((Date.now() - this.recordStartTime) / 1000));
        this.recordedDuration = durationSec;

        const recorder = this.mediaRecorder;
        const prevStop = recorder.onstop;
        recorder.onstop = (ev) => {
          if (typeof prevStop === "function") prevStop(ev);
          const mimeType = recorder.mimeType || "audio/webm";
          const blob = new Blob(this.recordedChunks, { type: mimeType });
          const reader = new FileReader();
          reader.onloadend = () => {
            this.recordedDataUrl = typeof reader.result === "string" ? reader.result : "";
            if (statusEl) {
              statusEl.textContent = "录音就绪 " + this.formatSecToTimer(durationSec) + "，点击发送";
            }
            resolve(this.recordedDataUrl);
          };
          reader.onerror = () => resolve("");
          reader.readAsDataURL(blob);
        };

        try {
          recorder.stop();
        } catch (e) {
          resolve("");
        }
      });
    },

    cancelVoiceRecording: function () {
      const panel = document.getElementById("peer-voice-record-panel");
      const statusEl = document.getElementById("peer-record-status-text");
      if (this.recordTimerInterval) {
        clearInterval(this.recordTimerInterval);
        this.recordTimerInterval = null;
      }
      if (panel) {
        panel.classList.remove("recording", "visible");
      }
      if (this.mediaRecorder && this.isRecording) {
        try {
          this.mediaRecorder.stop();
        } catch (e) {}
      }
      this.isRecording = false;
      this.recordedChunks = [];
      this.recordedDataUrl = "";
      this.recordedDuration = 0;
      if (statusEl) statusEl.textContent = "点击下方麦克风开始录音";
    },

    stopAndSendVoiceRecording: async function () {
      const statusEl = document.getElementById("peer-record-status-text");
      let audioDataUrl = this.recordedDataUrl;
      if (this.isRecording) {
        audioDataUrl = await this.stopVoiceRecordingOnly();
      }
      if (!audioDataUrl) {
        if (statusEl) statusEl.textContent = "请先点击麦克风录制声音";
        return;
      }

      const activeChatId = window.state && window.state.activeChatId;
      const chat = activeChatId && window.state.chats ? window.state.chats[activeChatId] : null;
      if (!chat || chat.roleType !== "peer") return;

      const durationSec = Math.max(1, this.recordedDuration || 1);
      const msg = {
        role: "user",
        type: "voice_message",
        eventId: "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),
        content: "[语音消息]",
        audioData: audioDataUrl,
        audioDuration: durationSec,
        timestamp: Date.now()
      };
      if (typeof window.getCurrentReplyContext === "function" && window.getCurrentReplyContext()) {
        msg.quote = window.getCurrentReplyContext();
        if (typeof window.cancelReplyMode === "function") {
          window.cancelReplyMode();
        }
      }

      if (!Array.isArray(chat.history)) chat.history = [];
      chat.history.push(msg);
      if (window.db && window.db.chats) {
        await window.db.chats.put(chat);
      }
      if (typeof window.appendMessage === "function") {
        window.appendMessage(msg, chat);
      }
      await this.refreshAppChatAndContactsUI();
      await this.sendDirectPeerMessage(chat, msg);

      this.cancelVoiceRecording();
    },

    playRecordedVoiceBubble: function (bubble, chat) {
      if (!bubble || !chat) return;
      const ts = parseInt(bubble.dataset.timestamp, 10);
      const msg = (chat.history || []).find((m) => m.timestamp === ts && m.audioData);
      if (!msg || !msg.audioData) return;

      const waveform = bubble.querySelector(".voice-waveform");

      if (this.currentPlayingAudio && this.currentPlayingBubble === bubble) {
        this.currentPlayingAudio.pause();
        this.currentPlayingAudio = null;
        if (waveform) waveform.classList.remove("playing");
        bubble.classList.remove("playing");
        this.currentPlayingBubble = null;
        return;
      }

      if (this.currentPlayingAudio) {
        this.currentPlayingAudio.pause();
        if (this.currentPlayingBubble) {
          const prevWave = this.currentPlayingBubble.querySelector(".voice-waveform");
          if (prevWave) prevWave.classList.remove("playing");
          this.currentPlayingBubble.classList.remove("playing");
        }
      }

      const audio = new Audio(msg.audioData);
      this.currentPlayingAudio = audio;
      this.currentPlayingBubble = bubble;
      if (waveform) waveform.classList.add("playing");
      bubble.classList.add("playing");

      const cleanup = () => {
        if (waveform) waveform.classList.remove("playing");
        bubble.classList.remove("playing");
        if (this.currentPlayingBubble === bubble) {
          this.currentPlayingAudio = null;
          this.currentPlayingBubble = null;
        }
      };

      audio.onended = cleanup;
      audio.onerror = cleanup;
      audio.play().catch(cleanup);
    },

    applyPeerChatInputUI: function (chat) {
      const actionsTop = document.getElementById("chat-input-actions-top");
      const stickerBtn = document.getElementById("open-sticker-panel-btn");
      const rerollBtn = document.getElementById("reroll-btn");
      const timelineBtn = document.getElementById("timeline-branch-btn");
      const affectionBtn = document.getElementById("chat-affection-bottom-btn");
      const mapBtn = document.getElementById("chat-map-btn");
      const waitReplyBtn = document.getElementById("wait-reply-btn");
      const recordPanel = document.getElementById("peer-voice-record-panel");
      const stickerPanel = document.getElementById("sticker-panel");

      const isPeer = Boolean(
        chat &&
        !chat.isGroup &&
        (chat.roleType === "peer" || Boolean(chat.peerCode) || String(chat.id || "").startsWith("peer_"))
      );
      if (chat && isPeer && chat.roleType !== "peer") {
        chat.roleType = "peer";
      }
      const isPeerGroup = Boolean(
        chat &&
        chat.isGroup &&
        (Boolean(chat.isPeerGroup) ||
          Boolean(chat.peerGroupId) ||
          (Array.isArray(chat.members) &&
            chat.members.some((m) => m && (m.isPeerMember || m.roleType === "peer" || Boolean(m.peerCode)))) ||
          (Array.isArray(chat.settings?.peerMembers) && chat.settings.peerMembers.length > 0) ||
          Boolean(chat.settings?.soloLineConfig) ||
          chat.activeLineMode === "solo")
      );

      if (chat && chat.isGroup && isPeerGroup && !chat.isPeerGroup) {
        chat.isPeerGroup = true;
      }

      if (stickerBtn) {
        stickerBtn.style.display = (isPeer || isPeerGroup) ? "inline-flex" : "none";
      }
      if (!isPeer && !isPeerGroup && stickerPanel) {
        stickerPanel.classList.remove("visible");
      }
      const peerGameEntryBtn = document.getElementById("peer-game-entry-btn");
      if (peerGameEntryBtn) {
        peerGameEntryBtn.style.display = (isPeer || isPeerGroup) ? "inline-flex" : "none";
      }

      if (timelineBtn) {
        timelineBtn.style.display = "";
      }
      if (typeof window.updateTimelineOrOocBtnUI === "function") {
        window.updateTimelineOrOocBtnUI(chat);
      }
      const soloBtnEl = document.getElementById("group-solo-line-btn");
      if (soloBtnEl) {
        soloBtnEl.style.display = isPeerGroup ? "inline-flex" : "none";
      }

      if (actionsTop) {
        actionsTop.classList.toggle("peer-group-toolbar", Boolean(isPeerGroup));
        if (isPeerGroup) {
          actionsTop.scrollLeft = 0;
        }
      }

      if (isPeer) {
        if (rerollBtn) rerollBtn.style.display = "none";
        if (actionsTop) {
          actionsTop.style.justifyContent = "flex-start";
          actionsTop.style.gap = "8px";
        }
        if (affectionBtn) affectionBtn.style.display = "none";
        if (mapBtn) mapBtn.style.display = "none";
        if (waitReplyBtn) {
          waitReplyBtn.style.display = "flex";
          waitReplyBtn.style.visibility = "visible";
          waitReplyBtn.style.opacity = "1";
          waitReplyBtn.style.pointerEvents = "auto";
          waitReplyBtn.style.color = "";
          waitReplyBtn.style.backgroundImage = "";
          if (waitReplyBtn.dataset.origHtml) {
            waitReplyBtn.innerHTML = waitReplyBtn.dataset.origHtml;
            delete waitReplyBtn.dataset.origHtml;
          }
          waitReplyBtn.title = "发送语音";
        }
        this.ensureVoiceRecordPanel();
        this.refreshActivePeerHeaderStatus();
        if (chat.peerCode) {
          this.sendOnlinePingToPeer(chat.peerCode);
        }
      } else {
        if (rerollBtn) rerollBtn.style.display = isPeerGroup ? "none" : "";
        if (actionsTop) {
          actionsTop.style.justifyContent = isPeerGroup ? "center" : "";
          actionsTop.style.gap = "";
        }
        if (mapBtn) mapBtn.style.display = "";
        if (affectionBtn) {
          affectionBtn.style.display = chat && chat.isGroup ? "none" : "inline-flex";
        }
        if (waitReplyBtn) {
          waitReplyBtn.style.display = "flex";
          waitReplyBtn.style.visibility = "visible";
          waitReplyBtn.style.opacity = "1";
          waitReplyBtn.style.pointerEvents = "auto";
          waitReplyBtn.style.color = "";
          waitReplyBtn.style.backgroundImage = "";
          if (waitReplyBtn.dataset.origHtml) {
            waitReplyBtn.innerHTML = waitReplyBtn.dataset.origHtml;
            delete waitReplyBtn.dataset.origHtml;
          }
          waitReplyBtn.title = "等待回复";
        }
        if (recordPanel) {
          this.cancelVoiceRecording();
          recordPanel.classList.remove("visible");
        }
      }

      const chatInput = document.getElementById("chat-input");
      const sendBtn = document.getElementById("send-btn") || document.getElementById("chat-send-btn");
      if (chat && chat.isGroup && chat.activeLineMode === "solo") {
        const activeThread = typeof window.getActiveSoloThread === "function" ? window.getActiveSoloThread(chat) : null;
        const canSpeak = typeof window.canCurrentUserSpeakInSoloThread === "function" ? window.canCurrentUserSpeakInSoloThread(activeThread, chat) : true;
        if (!canSpeak) {
          if (chatInput) {
            chatInput.disabled = true;
            chatInput.readOnly = true;
            chatInput.placeholder = "仅观看模式，无发言权限";
          }
          if (sendBtn) {
            sendBtn.disabled = true;
            sendBtn.style.opacity = "0.45";
            sendBtn.style.pointerEvents = "none";
          }
          if (stickerBtn) stickerBtn.style.display = "none";
          if (waitReplyBtn) waitReplyBtn.style.display = "none";
        } else {
          if (chatInput && chatInput.placeholder === "仅观看模式，无发言权限") {
            chatInput.disabled = false;
            chatInput.readOnly = false;
            chatInput.placeholder = "输入消息...";
          }
          if (sendBtn && sendBtn.disabled && sendBtn.style.pointerEvents === "none") {
            sendBtn.disabled = false;
            sendBtn.style.opacity = "1";
            sendBtn.style.pointerEvents = "auto";
          }
        }
      } else {
        if (chatInput && chatInput.placeholder === "仅观看模式，无发言权限") {
          chatInput.disabled = false;
          chatInput.readOnly = false;
          chatInput.placeholder = "输入消息...";
        }
        if (sendBtn && sendBtn.disabled && sendBtn.style.pointerEvents === "none") {
          sendBtn.disabled = false;
          sendBtn.style.opacity = "1";
          sendBtn.style.pointerEvents = "auto";
        }
      }
    },

    openPeerModal: async function () {
      this.ensureNotificationPermission();
      const codeDisplay = document.getElementById("my-peer-code-display");
      const targetInput = document.getElementById("peer-target-code-input");
      const nameInput = document.getElementById("peer-friend-name-input");
      const groupSelect = document.getElementById("peer-friend-group-select");
      const copyBtn = document.getElementById("copy-my-peer-code-btn");
      const confirmBtn = document.getElementById("confirm-add-peer-btn");

      const myCode = this.getOrCreateMyPeerCode();
      if (codeDisplay) {
        codeDisplay.value = myCode;
      }
      if (targetInput) {
        targetInput.value = "";
      }
      if (nameInput) {
        nameInput.value = "";
      }
      if (copyBtn) {
        copyBtn.textContent = "复制";
      }
      if (confirmBtn) {
        confirmBtn.textContent = "连接";
      }

      this.renderFriendRequestsUI();

      const modal = this.ensurePeerModalHoisted();
      if (modal) {
        modal.classList.add("visible");
        modal.style.display = "flex";
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(myCode).catch(() => {});
      }

      if (groupSelect && window.db && window.db.qzoneGroups) {
        groupSelect.innerHTML = "";
        try {
          const groups = await window.db.qzoneGroups.toArray();
          groups.sort((a, b) => (a.order || 0) - (b.order || 0));
          if (groups.length === 0) {
            const opt = document.createElement("option");
            opt.value = "";
            opt.textContent = "我的好友";
            groupSelect.appendChild(opt);
          } else {
            groups.forEach((g) => {
              const opt = document.createElement("option");
              opt.value = g.id;
              opt.textContent = g.name;
              groupSelect.appendChild(opt);
            });
          }
        } catch (e) {
          const opt = document.createElement("option");
          opt.value = "";
          opt.textContent = "我的好友";
          groupSelect.appendChild(opt);
        }
      }
    },

    closePeerModal: function () {
      const modal = document.getElementById("contact-peer-modal");
      if (modal) {
        modal.classList.remove("visible");
        modal.style.display = "none";
      }
    },

    copyMyPeerCode: function () {
      const myCode = this.getOrCreateMyPeerCode();
      const copyBtn = document.getElementById("copy-my-peer-code-btn");
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(myCode)
          .then(() => {
            if (copyBtn) {
              copyBtn.textContent = "已复制";
              setTimeout(() => {
                if (copyBtn) copyBtn.textContent = "复制";
              }, 1500);
            }
          })
          .catch(() => {
            this.fallbackCopy(myCode, copyBtn);
          });
      } else {
        this.fallbackCopy(myCode, copyBtn);
      }
    },

    fallbackCopy: function (text, copyBtn) {
      try {
        const input = document.createElement("input");
        input.value = text;
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
        if (copyBtn) {
          copyBtn.textContent = "已复制";
          setTimeout(() => {
            if (copyBtn) copyBtn.textContent = "复制";
          }, 1500);
        }
      } catch (err) {}
    },

    applyNewMyPeerCode: async function (newCode) {
      const cleanCode = this.normalizePeerCode(newCode);
      if (!cleanCode) return false;
      const oldCode = this.myPeerCode || localStorage.getItem("tukey_my_peer_code") || "";

      this.myPeerCode = cleanCode;
      localStorage.setItem("tukey_my_peer_code", cleanCode);
      this.seenEventIds = new Set();
      this.loadSeenEventIds();

      const codeDisplay = document.getElementById("my-peer-code-display");
      if (codeDisplay) {
        codeDisplay.value = cleanCode;
      }

      if (window.db && window.db.chats) {
        try {
          const allChats = await window.db.chats.toArray();
          for (const c of allChats) {
            if (!c) continue;
            let modified = false;
            if (c.roleType === "peer" || c.isPeerGroup) {
              if (c.myPeerCode !== cleanCode) {
                c.myPeerCode = cleanCode;
                modified = true;
              }
              if (c.isPeerGroup && c.ownerPeerCode === oldCode && oldCode) {
                c.ownerPeerCode = cleanCode;
                modified = true;
              }
              if (
                c.isPeerGroup &&
                c.settings &&
                c.settings.thoughtChainLocks &&
                oldCode &&
                c.settings.thoughtChainLocks[oldCode] !== undefined
              ) {
                c.settings.thoughtChainLocks[cleanCode] = c.settings.thoughtChainLocks[oldCode];
                delete c.settings.thoughtChainLocks[oldCode];
                modified = true;
              }
            }
            if (modified) {
              await window.db.chats.put(c);
              if (window.state && window.state.chats) {
                window.state.chats[c.id] = c;
                window.state.chats[String(c.id)] = c;
              }
            }
          }
        } catch (e) {}
      }

      await this.persistPeerIdentityToGlobalSettings();
      await this.deduplicatePeerChatsInDb();

      if (this.mqttClients && this.mqttClients.length > 0) {
        this.mqttClients.forEach((client) => {
          try {
            client.end(true);
          } catch (e) {}
        });
        this.mqttClients = [];
        this.mqttClient = null;
      }
      await this.connectMqttBroker();

      if (this.ws) {
        try {
          this.ws.close();
        } catch (e) {}
      } else {
        this.connectWebSocket();
      }
      this.registerViaHttp();
      this.pollOnce();
      this.sendOnlinePingToFriends();
      await this.refreshAppChatAndContactsUI();
      return true;
    },

    saveCustomMyPeerCode: async function () {
      const codeDisplay = document.getElementById("my-peer-code-display");
      const saveBtn = document.getElementById("save-my-peer-code-btn");
      const rawVal = codeDisplay ? codeDisplay.value.trim() : "";
      if (!rawVal) {
        if (saveBtn) {
          saveBtn.textContent = "为空";
          setTimeout(() => {
            if (saveBtn) saveBtn.textContent = "固定";
          }, 1400);
        }
        return;
      }
      await this.applyNewMyPeerCode(rawVal);
      if (saveBtn) {
        saveBtn.textContent = "已定";
        setTimeout(() => {
          if (saveBtn) saveBtn.textContent = "固定";
        }, 1500);
      }
    },

    regenerateMyPeerCode: async function () {
      const newCode = this.generateRandomCode();
      const regenBtn = document.getElementById("regen-my-peer-code-btn");
      await this.applyNewMyPeerCode(newCode);
      if (regenBtn) {
        regenBtn.textContent = "已换";
        setTimeout(() => {
          if (regenBtn) regenBtn.textContent = "换码";
        }, 1500);
      }
    },

    buildPeerIdentityBackupData: function () {
      const myCode = this.getOrCreateMyPeerCode();
      return {
        type: "TukeyPeerIdentityBackup",
        version: 1,
        timestamp: Date.now(),
        myPeerCode: myCode,
        peerFriendsBackup: this.getSavedFriendsBackup(),
        deletedPeerCodes: this.getDeletedPeerCodes(),
        outgoingRequests: this.getOutgoingRequests(),
        incomingRequests: this.getIncomingRequests(),
        incomingGroupInvites: this.getIncomingGroupInvites()
      };
    },

    exportPeerIdentity: function () {
      const data = this.buildPeerIdentityBackupData();
      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "密友码与通讯录_" + (data.myPeerCode || "backup") + ".json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const expBtn = document.getElementById("export-peer-identity-btn");
      if (expBtn) {
        expBtn.textContent = "已导";
        setTimeout(() => {
          if (expBtn) expBtn.textContent = "导出";
        }, 1500);
      }
    },

    triggerImportPeerIdentity: function () {
      const fileInput = document.getElementById("import-peer-identity-file");
      if (fileInput) {
        fileInput.value = "";
        fileInput.click();
      }
    },

    handleImportPeerIdentityFile: async function (inputEl) {
      const file = inputEl && inputEl.files && inputEl.files[0];
      if (!file) return;
      const impBtn = document.getElementById("import-peer-identity-btn");
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const importedCode =
          data.myPeerCode ||
          (data.peerIdentityBackup && data.peerIdentityBackup.myPeerCode) ||
          (data.globalSettings && data.globalSettings.myPeerCode) ||
          "";
        const friendsMap =
          data.peerFriendsBackup ||
          (data.peerIdentityBackup && data.peerIdentityBackup.peerFriendsBackup) ||
          (data.globalSettings && data.globalSettings.peerFriendsBackup) ||
          null;
        const deletedArr =
          data.deletedPeerCodes ||
          (data.peerIdentityBackup && data.peerIdentityBackup.deletedPeerCodes) ||
          (data.globalSettings && data.globalSettings.deletedPeerCodes) ||
          null;

        if (friendsMap && typeof friendsMap === "object") {
          const curMap = this.getSavedFriendsBackup();
          const mergedMap = { ...curMap, ...friendsMap };
          localStorage.setItem("tukey_peer_friends_backup", JSON.stringify(mergedMap));
        }
        if (Array.isArray(deletedArr)) {
          localStorage.setItem("tukey_deleted_peer_codes", JSON.stringify(deletedArr));
        }
        if (importedCode) {
          await this.applyNewMyPeerCode(importedCode);
        } else {
          await this.deduplicatePeerChatsInDb();
          await this.refreshAppChatAndContactsUI();
        }
        if (impBtn) {
          impBtn.textContent = "成功";
          setTimeout(() => {
            if (impBtn) impBtn.textContent = "导入";
          }, 1500);
        }
      } catch (e) {
        if (impBtn) {
          impBtn.textContent = "失败";
          setTimeout(() => {
            if (impBtn) impBtn.textContent = "导入";
          }, 1500);
        }
      }
      inputEl.value = "";
    },

    confirmAddPeerFriend: async function () {
      this.ensureNotificationPermission();
      const targetInput = document.getElementById("peer-target-code-input");
      const nameInput = document.getElementById("peer-friend-name-input");
      const groupSelect = document.getElementById("peer-friend-group-select");
      const confirmBtn = document.getElementById("confirm-add-peer-btn");

      const targetCode = targetInput ? targetInput.value.trim() : "";
      const rawName = nameInput ? nameInput.value.trim() : "";
      const myCode = this.getOrCreateMyPeerCode();

      if (!targetCode) {
        if (confirmBtn) {
          confirmBtn.textContent = "请填密友码";
          setTimeout(() => {
            if (confirmBtn) confirmBtn.textContent = "连接";
          }, 1400);
        }
        return;
      }

      if (targetCode === myCode) {
        if (confirmBtn) {
          confirmBtn.textContent = "不能加自己";
          setTimeout(() => {
            if (confirmBtn) confirmBtn.textContent = "连接";
          }, 1400);
        }
        return;
      }

      let selectedGroupId = null;
      if (groupSelect && groupSelect.value) {
        selectedGroupId = parseInt(groupSelect.value, 10) || null;
      }
      if (!selectedGroupId) {
        selectedGroupId = await this.ensureDefaultGroupId();
      }

      this.unmarkPeerDeletedByUser(targetCode);

      this.saveOutgoingRequest(targetCode, {
        remarkName: rawName,
        groupId: selectedGroupId,
        timestamp: Date.now()
      });

      const myProfile = this.getMyProfile();
      const smallAva = await this.compressAvatarForWire(myProfile.avatar);
      const wireFrame = await this.compressAvatarFrameForWire(myProfile.myAvatarFrame || "");

      const reqPayload = {
        type: "friend_request",
        eventId: "evt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),
        fromCode: myCode,
        toCode: targetCode,
        fromName: myProfile.name,
        fromAvatar: smallAva,
        fromAvatarFrame: wireFrame,
        timestamp: Date.now()
      };

      this.dispatchPacketToNetwork(targetCode, reqPayload, "/api/peer/request", true);

      this.closePeerModal();
      this.showPeerNotice("好友申请已发送，等待对方同意", null, {
        title: "密友申请",
        message: "好友申请已发送，等待对方同意",
        avatar: myProfile.avatar
      });
    },

    applyPeerChatSettingsUI: function (chat) {
      if (!chat || chat.roleType !== "peer" || chat.isGroup) return;

      const aiPersonaCard = document.getElementById("ai-persona-card");
      if (aiPersonaCard) aiPersonaCard.style.display = "none";

      const myPersonaCard = document.getElementById("my-persona-card");
      if (myPersonaCard) myPersonaCard.style.display = "none";

      const groupMembersCard = document.getElementById("group-members-card");
      if (groupMembersCard) groupMembersCard.style.display = "none";

      const systemStatusCard = document.getElementById("system-status-settings-card");
      if (systemStatusCard) systemStatusCard.style.display = "none";

      const modBtn = document.getElementById("open-chat-module-btn");
      if (modBtn) modBtn.style.display = "none";

      const singleThoughtBtn = document.getElementById("open-thought-chain-bind-btn-single");
      if (singleThoughtBtn) singleThoughtBtn.style.display = "none";

      const groupThoughtBtn = document.getElementById("open-thought-chain-bind-btn-group");
      if (groupThoughtBtn) groupThoughtBtn.style.display = "none";

      const singleKeeperBtn = document.getElementById("open-keeper-panel-btn-single");
      if (singleKeeperBtn) singleKeeperBtn.style.display = "none";

      const groupKeeperBtn = document.getElementById("open-keeper-panel-btn-group");
      if (groupKeeperBtn) groupKeeperBtn.style.display = "none";

      const otherCard = document.getElementById("other-settings-card");
      if (otherCard) otherCard.style.display = "none";

      const offlineSection = document.getElementById("offline-mode-section");
      if (offlineSection) {
        const gameplayCard = offlineSection.closest(".settings-group-card");
        if (gameplayCard) gameplayCard.style.display = "none";
      }

      const voiceIdGroup = document.getElementById("minimax-voice-id-group");
      if (voiceIdGroup) {
        const voiceCard = voiceIdGroup.closest(".settings-group-card");
        if (voiceCard) voiceCard.style.display = "none";
      }

      const invBtn = document.getElementById("manage-ai-inventory-btn");
      if (invBtn) invBtn.style.display = "none";

      const naiCharGroup = document.getElementById("nai-character-settings-group");
      if (naiCharGroup) naiCharGroup.style.display = "none";

      const naiGrpGroup = document.getElementById("group-nai-settings-group");
      if (naiGrpGroup) naiGrpGroup.style.display = "none";

      const coupleGroup = document.getElementById("couple-avatar-group");
      if (coupleGroup) coupleGroup.style.display = "none";

      const groupAvatarGroup = document.getElementById("group-avatar-group");
      if (groupAvatarGroup) groupAvatarGroup.style.display = "none";

      const chatNameGroup = document.getElementById("chat-name-group");
      if (chatNameGroup) {
        chatNameGroup.style.display = "block";
        const lbl = chatNameGroup.querySelector("label");
        if (lbl) lbl.textContent = "对方昵称";
        const inp = document.getElementById("chat-name-input");
        if (inp) {
          inp.readOnly = true;
          inp.value = chat.name || "密友";
        }
      }

      const chatRemarkGroup = document.getElementById("chat-remark-group");
      if (chatRemarkGroup) {
        chatRemarkGroup.style.display = "block";
        const lbl = chatRemarkGroup.querySelector("label");
        if (lbl) lbl.textContent = "备注名";
        const remInp = document.getElementById("chat-remark-input");
        if (remInp) {
          remInp.value = (chat.settings && chat.settings.remarkName) || "";
        }
      }

      const myProfile = this.getMyProfile();
      const resolvedMyNick =
        (chat.settings && !this.isGenericPeerName(chat.settings.myName) ? chat.settings.myName : "") ||
        myProfile.name ||
        "我";
      const myGroupNick = document.getElementById("my-group-nickname-group");
      if (myGroupNick) {
        myGroupNick.style.display = "block";
        const lbl = myGroupNick.querySelector("label");
        if (lbl) lbl.textContent = "我的昵称";
        const myNickInput = document.getElementById("my-group-nickname-input");
        if (myNickInput) {
          myNickInput.value = resolvedMyNick;
        }
      }
      const myNameInput = document.getElementById("my-name-input");
      if (myNameInput) {
        myNameInput.value = resolvedMyNick;
      }

      const assignGroupSection = document.getElementById("assign-group-section");
      if (assignGroupSection) assignGroupSection.style.display = "block";

      const aiAvatarGroup = document.getElementById("ai-avatar-group");
      if (aiAvatarGroup) {
        aiAvatarGroup.style.display = "block";
        const btnStack = aiAvatarGroup.querySelector(".btn-stack");
        if (btnStack) {
          btnStack.style.display = "";
          Array.from(btnStack.children).forEach((btn) => {
            if (btn.classList && btn.classList.contains("change-frame-btn")) {
              btn.style.display = "";
            } else {
              btn.style.display = "none";
            }
          });
        }
      }

      const myAvatarGroup = document.getElementById("my-avatar-group");
      if (myAvatarGroup) {
        myAvatarGroup.style.display = "block";
        const myAvaPreview = document.getElementById("my-avatar-preview");
        const resolvedMyAva =
          (chat.settings && !this.isPlaceholderAvatar(chat.settings.myAvatar) ? chat.settings.myAvatar : "") ||
          myProfile.avatar ||
          window.defaultAvatar ||
          "https://i.postimg.cc/PxZrFFFL/o-o-1.jpg";
        if (myAvaPreview && resolvedMyAva) {
          if (typeof window.setCleanPreviewImgSrc === "function") {
            window.setCleanPreviewImgSrc(myAvaPreview, resolvedMyAva);
          } else {
            myAvaPreview.src = resolvedMyAva;
          }
        }
      }

      const visualBeautifyCard = document.getElementById("visual-beautify-card");
      if (visualBeautifyCard) visualBeautifyCard.style.display = "block";

      const visualBeautifyDetails = document.getElementById("visual-beautify-details-group");
      if (visualBeautifyDetails) visualBeautifyDetails.style.display = "block";

      const visualBeautifySwitch = document.getElementById("visual-beautify-switch");
      if (visualBeautifySwitch) visualBeautifySwitch.checked = true;
    },

    resetPeerChatSettingsUI: function (currentChat) {
      const isMashu = Boolean(currentChat && (currentChat.id === window.MASHU_COMPANION_ID || currentChat.isMashuAuthor));

      const aiPersonaCard = document.getElementById("ai-persona-card");
      if (aiPersonaCard && (!currentChat || (!currentChat.isGroup && !isMashu))) {
        aiPersonaCard.style.display = "block";
      }

      const myPersonaCard = document.getElementById("my-persona-card");
      if (myPersonaCard) myPersonaCard.style.display = "block";

      const chatNameGroup = document.getElementById("chat-name-group");
      if (chatNameGroup) {
        const lbl = chatNameGroup.querySelector("label");
        if (lbl) lbl.textContent = currentChat && currentChat.isGroup ? "群名" : "备注名";
        const inp = document.getElementById("chat-name-input");
        if (inp) inp.readOnly = false;
      }

      const chatRemarkGroup = document.getElementById("chat-remark-group");
      if (chatRemarkGroup) {
        chatRemarkGroup.style.display = currentChat && currentChat.isGroup ? "none" : "block";
        const remInp = document.getElementById("chat-remark-input");
        if (remInp) remInp.readOnly = false;
      }

      const myGroupNick = document.getElementById("my-group-nickname-group");
      if (myGroupNick) {
        const lbl = myGroupNick.querySelector("label");
        if (lbl) lbl.textContent = "我的群昵称";
      }

      const aiAvatarGroup = document.getElementById("ai-avatar-group");
      if (aiAvatarGroup) {
        const btnStack = aiAvatarGroup.querySelector(".btn-stack");
        if (btnStack) {
          btnStack.style.display = "";
          Array.from(btnStack.children).forEach((btn) => {
            if (btn.id === "mashu-cloud-sticker-entry-btn") {
              btn.style.display = isMashu ? "inline-flex" : "none";
            } else {
              btn.style.display = "";
            }
          });
        }
      }

      const modBtn = document.getElementById("open-chat-module-btn");
      if (modBtn) modBtn.style.display = "";

      const singleThoughtBtn = document.getElementById("open-thought-chain-bind-btn-single");
      if (singleThoughtBtn) singleThoughtBtn.style.display = "";

      const groupThoughtBtn = document.getElementById("open-thought-chain-bind-btn-group");
      if (groupThoughtBtn) groupThoughtBtn.style.display = "";

      const singleKeeperBtn = document.getElementById("open-keeper-panel-btn-single");
      if (singleKeeperBtn) singleKeeperBtn.style.display = "";

      const groupKeeperBtn = document.getElementById("open-keeper-panel-btn-group");
      if (groupKeeperBtn) groupKeeperBtn.style.display = "";

      const isDiceOrStatus = Boolean(
        currentChat &&
        (currentChat.isDiceBot ||
          currentChat.roleType === "system_status" ||
          currentChat.roleType === "dice" ||
          currentChat.isDice)
      );
      const invBtn = document.getElementById("manage-ai-inventory-btn");
      if (invBtn) {
        invBtn.style.display = currentChat && (currentChat.isGroup || isDiceOrStatus) ? "none" : "";
      }

      const offlineSection = document.getElementById("offline-mode-section");
      if (offlineSection) {
        const gameplayCard = offlineSection.closest(".settings-group-card");
        if (gameplayCard) gameplayCard.style.display = "";
      }

      const voiceIdGroup = document.getElementById("minimax-voice-id-group");
      if (voiceIdGroup) {
        const voiceCard = voiceIdGroup.closest(".settings-group-card");
        if (voiceCard) voiceCard.style.display = "";
      }

      const otherCard = document.getElementById("other-settings-card");
      if (otherCard) otherCard.style.display = "block";

      if (isMashu && typeof window.applyMashuChatSettingsUI === "function") {
        window.applyMashuChatSettingsUI(currentChat);
      }
    },

    init: function () {
      this.getOrCreateMyPeerCode();
      this.loadSeenEventIds();
      this.ensurePeerModalHoisted();
      this.renderFriendRequestsUI();
      this.connectNetwork();

      if (this.isAppDbReady()) {
        this.onAppDbLoaded();
      }

      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
          this.wakeUpAndSyncNow();
        }
      });
      window.addEventListener("focus", () => {
        this.wakeUpAndSyncNow();
      });
      window.addEventListener("pageshow", () => {
        this.wakeUpAndSyncNow();
      });
      window.addEventListener("online", () => {
        this.wakeUpAndSyncNow();
      });
      window.addEventListener("pagehide", () => {
        this.sendOfflinePingToFriends();
      });
      window.addEventListener("beforeunload", () => {
        this.sendOfflinePingToFriends();
      });

      window.addEventListener("storage", (ev) => {
        if (ev.key === "tukey_peer_local_bus_pkt" && ev.newValue) {
          try {
            const data = JSON.parse(ev.newValue);
            this.enqueueIncomingEvent(data);
          } catch (e) {}
        }
      });

      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.addEventListener("message", (ev) => {
          const msg = ev.data;
          if (!msg || msg.type !== "PEER_NOTIFICATION_CLICK") return;
          if (msg.openRequests) {
            this.openPeerModal();
          } else if (msg.chatId && typeof window.openChat === "function") {
            window.openChat(msg.chatId);
          }
        });
      }

      const choicePeerBtn = document.getElementById("add-choice-peer-btn");
      if (choicePeerBtn) {
        choicePeerBtn.addEventListener("click", () => {
          const choiceModal = document.getElementById("add-contact-choice-modal");
          if (choiceModal) choiceModal.classList.remove("visible");
          this.openPeerModal();
        });
      }

      const dropdownPeerBtn = document.getElementById("dropdown-choice-peer-btn");
      if (dropdownPeerBtn) {
        dropdownPeerBtn.addEventListener("click", () => {
          const dropdown = document.getElementById("add-contact-dropdown");
          if (dropdown) dropdown.style.display = "none";
          this.openPeerModal();
        });
      }

      const peerModalEl = document.getElementById("contact-peer-modal");
      if (peerModalEl) {
        peerModalEl.addEventListener("click", (e) => {
          if (e.target === peerModalEl) {
            this.closePeerModal();
          }
        });
      }

      const chatSettingsBtn = document.getElementById("chat-settings-btn");
      if (chatSettingsBtn) {
        chatSettingsBtn.addEventListener("click", () => {
          setTimeout(() => {
            if (!window.state || !window.state.activeChatId) return;
            const currentChat = window.state.chats[window.state.activeChatId];
            const modalEl = document.getElementById("chat-settings-modal");
            if (modalEl && modalEl.dataset.peerUiAppliedFor === String(currentChat?.id || "")) {
              return;
            }
            if (currentChat && currentChat.roleType === "peer" && !currentChat.isGroup) {
              PeerManager.applyPeerChatSettingsUI(currentChat);
            } else if (currentChat && (currentChat.id === window.MASHU_COMPANION_ID || currentChat.isMashuAuthor)) {
              if (typeof window.applyMashuChatSettingsUI === "function") {
                window.applyMashuChatSettingsUI(currentChat);
              }
            } else {
              PeerManager.resetPeerChatSettingsUI(currentChat);
            }
          }, 50);
        });
      }

      const saveSettingsBtn = document.getElementById("save-chat-settings-btn");
      if (saveSettingsBtn) {
        saveSettingsBtn.addEventListener("click", async () => {
          if (!window.state || !window.state.activeChatId) return;
          const currentChat = window.state.chats[window.state.activeChatId];
          if (!currentChat) return;

          if (currentChat.roleType === "peer" && !currentChat.isGroup) {
            const assignSelect = document.getElementById("assign-group-select");
            if (assignSelect) {
              currentChat.groupId = parseInt(assignSelect.value, 10) || null;
            }
            const myProfile = PeerManager.getMyProfile();
            const myAvatarEl = document.getElementById("my-avatar-preview");
            const myNickEl = document.getElementById("my-group-nickname-input");
            const myNameEl = document.getElementById("my-name-input");
            let newAva = myAvatarEl
              ? (typeof window.getCleanPreviewImgSrc === "function"
                  ? window.getCleanPreviewImgSrc(myAvatarEl)
                  : myAvatarEl.src)
              : currentChat.settings?.myAvatar;
            if (!newAva || String(newAva).startsWith("data:image/gif;base64,R0lGODlhAQAB")) {
              newAva = currentChat.settings?.myAvatar || myProfile.avatar;
            }
            const inputNick = (myNickEl && myNickEl.value.trim()) || (myNameEl && myNameEl.value.trim()) || "";
            const newName =
              (inputNick && inputNick !== "我" ? inputNick : "") ||
              (currentChat.settings?.myName && currentChat.settings.myName !== "我" ? currentChat.settings.myName : "") ||
              myProfile.name ||
              "我";

            if (!currentChat.settings) currentChat.settings = {};
            currentChat.settings.myName = newName;
            currentChat.settings.myAvatar = newAva;
            if (myNameEl) myNameEl.value = newName;

            if (window.db && window.db.chats) {
              await window.db.chats.put(currentChat);
            }
            PeerManager.saveFriendToBackup(currentChat);
            await PeerManager.refreshAppChatAndContactsUI();
            await PeerManager.syncSinglePeerChatProfile(currentChat);
          } else if (currentChat.isGroup && currentChat.isPeerGroup) {
            setTimeout(async () => {
              await PeerManager.syncGroupSettingsToPeers(currentChat);
            }, 80);
          }
        });
      }

      const originalOpenContactCard = window.openContactCardModal;
      if (typeof originalOpenContactCard === "function") {
        window.openContactCardModal = async function (chatId) {
          await originalOpenContactCard(chatId);
          const currentChat =
            window.state &&
            window.state.chats &&
            (window.state.chats[chatId] ||
              Object.values(window.state.chats).find((c) => String(c.id) === String(chatId)));
          const statsGrid = document.getElementById("contact-card-stats-grid");
          const valuesGrid = document.getElementById("contact-card-values-grid");
          const skillsBtn = document.getElementById("contact-card-skills-toggle-btn");
          const skillsContainer = document.getElementById("contact-card-skills-container");
          const attrTitle = statsGrid ? statsGrid.previousElementSibling : null;

          if (currentChat && currentChat.roleType === "peer") {
            if (statsGrid) statsGrid.style.display = "grid";
            if (valuesGrid) valuesGrid.style.display = "grid";
            if (attrTitle) attrTitle.style.display = "flex";
            if (skillsBtn) skillsBtn.style.display = "none";
            if (skillsContainer) skillsContainer.style.display = "none";
          } else {
            if (statsGrid) statsGrid.style.display = "grid";
            if (valuesGrid) valuesGrid.style.display = "grid";
            if (skillsBtn) skillsBtn.style.display = "inline-flex";
            if (attrTitle) attrTitle.style.display = "flex";
          }
        };
      }
      this._initTimestamp = Date.now();
      this.refreshOnlineSoundSettingsUI();
    },

    broadcastTavernGameState: function (chat, actionType) {
      if (!chat || !chat.tavernGameState) return;
      const myCode = this.getOrCreateMyPeerCode();
      let cleanState = null;
      try {
        cleanState = JSON.parse(JSON.stringify(chat.tavernGameState));
        delete cleanState.preAiSnapshot;
        cleanState.showGamePicker = false;
        cleanState.showOpponentPicker = false;
        cleanState.showParticipantEditor = false;
      } catch (e) {
        return;
      }
      const baseEventId = "tgame_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      if (chat.isGroup && this.isPeerGroupChat(chat)) {
        const groupId = chat.peerGroupId || chat.id;
        const peerMembers = this.collectAllGroupPeerMembers(chat).filter(
          (m) => m && m.peerCode && this.normalizePeerCode(m.peerCode) !== myCode
        );
        peerMembers.forEach((m, idx) => {
          const targetCode = this.normalizePeerCode(m.peerCode);
          if (!targetCode) return;
          this.dispatchEventToTarget(
            targetCode,
            {
              type: "tavern_game_sync",
              eventId: baseEventId + "_" + idx,
              fromCode: myCode,
              targetCode: targetCode,
              isGroup: true,
              groupId: groupId,
              chatId: chat.id,
              actionType: actionType || "sync",
              gameState: cleanState,
              timestamp: Date.now()
            },
            "/api/peer/send"
          );
        });
      } else if (!chat.isGroup && (chat.roleType === "peer" || chat.peerCode || String(chat.id || "").startsWith("peer_"))) {
        const targetCode = this.normalizePeerCode(chat.peerCode || String(chat.id || "").replace(/^peer_/, ""));
        if (!targetCode || targetCode === myCode) return;
        this.dispatchEventToTarget(
          targetCode,
          {
            type: "tavern_game_sync",
            eventId: baseEventId,
            fromCode: myCode,
            targetCode: targetCode,
            isGroup: false,
            chatId: chat.id,
            actionType: actionType || "sync",
            gameState: cleanState,
            timestamp: Date.now()
          },
          "/api/peer/send"
        );
      }
    },

    receiveTavernGameSync: async function (data) {
      if (!data || !data.gameState || typeof data.gameState !== "object") return;
      const fromCode = this.normalizePeerCode(data.fromCode || data.peerCode);
      if (!fromCode) return;
      let targetChat = null;
      if (data.isGroup && data.groupId) {
        targetChat = await this.findPeerGroupChat(data.groupId);
      } else {
        targetChat = await this.findPeerChatByCode(fromCode);
      }
      if (!targetChat) return;

      const incoming = data.gameState;
      const wasActive = Boolean(targetChat.tavernGameState && targetChat.tavernGameState.active);
      const prevCollapsed = targetChat.tavernGameState ? Boolean(targetChat.tavernGameState.collapsed) : false;
      const prevBroadcastId = targetChat.tavernGameState ? String(targetChat.tavernGameState.lastBroadcastId || "") : "";

      targetChat.tavernGameState = {
        ...incoming,
        collapsed: !wasActive && incoming.active ? false : prevCollapsed,
        showGamePicker: false,
        showOpponentPicker: false,
        showParticipantEditor: false
      };

      if (
        incoming.lastBroadcastId &&
        String(incoming.lastBroadcastId) !== prevBroadcastId &&
        incoming.lastBroadcastText &&
        typeof window.appendTavernGameBroadcast === "function"
      ) {
        window.appendTavernGameBroadcast(
          targetChat,
          String(incoming.lastBroadcastText),
          String(incoming.lastBroadcastId)
        );
      }

      if (window.state && window.state.chats) {
        window.state.chats[targetChat.id] = targetChat;
        window.state.chats[String(targetChat.id)] = targetChat;
      }
      if (window.db && window.db.chats) {
        try {
          await window.db.chats.put(targetChat);
        } catch (e) {}
      }

      if (window.state && String(window.state.activeChatId) === String(targetChat.id)) {
        if (typeof window.updateTavernGameUI === "function") {
          window.updateTavernGameUI(targetChat.id);
        }
      }
    }
  };

  window.PeerManager = PeerManager;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      PeerManager.init();
    });
  } else {
    PeerManager.init();
  }
})();
