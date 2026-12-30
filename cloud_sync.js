/**
 * Objetivo de este archivo: Gestionar la sincronización bidireccional automática desde
 * el iPhone (PWA offline) con GitHub Gist privado, lectura del enlace rápido #sync=...,
 * cola de reintentos al recuperar conexión y fusión segura con MnemosineOfflineStore.
 */

(function (global) {
  "use strict";

  const LS_SYNC_CFG = "mnemosine_sync_cfg_v1";
  const GIST_FILENAME = "mnemosine_sync.json";
  const GITHUB_API = "https://api.github.com";

  let pushTimer = null;
  let syncInFlight = false;
  let onStatusChangeCb = null;

  function loadConfig() {
    const base = {
      token: "",
      gist_id: "",
      last_sync_at: null,
      last_status: "unconfigured",
      last_error: "",
      pending_push: false,
    };
    try {
      const raw = localStorage.getItem(LS_SYNC_CFG);
      if (!raw) return base;
      return Object.assign(base, JSON.parse(raw) || {});
    } catch (_) {
      return base;
    }
  }

  function saveConfig(patch) {
    const next = Object.assign(loadConfig(), patch || {});
    localStorage.setItem(LS_SYNC_CFG, JSON.stringify(next));
    if (typeof onStatusChangeCb === "function") onStatusChangeCb(getStatus());
    return next;
  }

  function isConfigured() {
    const cfg = loadConfig();
    return Boolean(cfg.token && cfg.gist_id);
  }

  function getStatus() {
    const cfg = loadConfig();
    const token = cfg.token || "";
    const masked = token.length > 12 ? `${token.slice(0, 6)}…${token.slice(-4)}` : token ? "••••" : "";
    return {
      configured: Boolean(cfg.token && cfg.gist_id),
      gist_id: cfg.gist_id || "",
      token_masked: masked,
      last_sync_at: cfg.last_sync_at,
      last_status: cfg.last_status || "unconfigured",
      last_error: cfg.last_error || "",
      pending_push: Boolean(cfg.pending_push),
      online: navigator.onLine !== false,
    };
  }

  function checkMagicHash() {
    const hash = String(window.location.hash || "");
    if (!hash.startsWith("#sync=")) return false;
    try {
      let b64 = hash.slice("#sync=".length).replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4 !== 0) b64 += "=";
      const decoded = atob(b64);
      const parsed = JSON.parse(decoded);
      if (parsed && parsed.t && parsed.g) {
        saveConfig({
          token: String(parsed.t).trim(),
          gist_id: String(parsed.g).trim(),
          last_status: "configured",
          last_error: "",
        });
        // Limpiar el fragmento de la URL para que no quede visible
        history.replaceState(null, "", window.location.pathname + window.location.search);
        return true;
      }
    } catch (_) {
      // Ignorar hash inválido
    }
    return false;
  }

  async function githubFetch(method, path, token, payload = null) {
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
    };
    if (payload !== null) {
      headers["Content-Type"] = "application/json; charset=utf-8";
    }
    const res = await fetch(`${GITHUB_API}${path}`, {
      method,
      headers,
      body: payload !== null ? JSON.stringify(payload) : undefined,
      cache: "no-store",
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("Token de GitHub no válido o caducado (401).");
      if (res.status === 404) throw new Error("Gist privado no encontrado (404).");
      throw new Error(`Error GitHub HTTP ${res.status}`);
    }
    return res.json();
  }

  async function extractGistPayload(gistResp) {
    const files = (gistResp && gistResp.files) || {};
    let fileObj = files[GIST_FILENAME];
    if (!fileObj) {
      const vals = Object.values(files);
      fileObj = vals[0];
    }
    if (!fileObj) return { catalog: [], state: {} };
    let content = fileObj.content || "";
    if (fileObj.truncated && fileObj.raw_url) {
      const r = await fetch(fileObj.raw_url, { cache: "no-store" });
      content = await r.text();
    }
    if (!content.trim()) return { catalog: [], state: {} };
    try {
      const parsed = JSON.parse(content);
      return {
        catalog: Array.isArray(parsed.catalog) ? parsed.catalog : [],
        state: parsed.state && typeof parsed.state === "object" ? parsed.state : {},
      };
    } catch (_) {
      return { catalog: [], state: {} };
    }
  }

  function packGistContent(catalog, state) {
    return JSON.stringify({
      version: 1,
      updated_at: global.MnemosineFSRS.nowIso(),
      catalog,
      state,
    });
  }

  async function configure(token, gistId = "") {
    const cleanToken = String(token || "").trim();
    let cleanGist = String(gistId || "").trim();
    if (!cleanToken) throw new Error("Introduce tu Token personal de GitHub.");

    if (!cleanGist) {
      const store = global.MnemosineOfflineStore;
      const resp = await githubFetch("POST", "/gists", cleanToken, {
        description: "Mnemosine Sync (Privado · PC <-> iPhone)",
        public: false,
        files: {
          [GIST_FILENAME]: { content: packGistContent(store.loadCatalog(), store.loadState()) },
        },
      });
      cleanGist = String(resp.id || "");
      if (!cleanGist) throw new Error("No se recibió el ID del Gist privado.");
    }

    saveConfig({ token: cleanToken, gist_id: cleanGist, last_status: "configured", last_error: "" });
    return syncNow();
  }

  async function syncNow() {
    if (syncInFlight) return { ok: false, skipped: true };
    const cfg = loadConfig();
    if (!cfg.token || !cfg.gist_id) {
      return { ok: false, configured: false, status: "unconfigured" };
    }
    if (navigator.onLine === false) {
      saveConfig({ last_status: "offline", pending_push: true });
      return { ok: false, configured: true, status: "offline", error: "Sin conexión (guardado en local)." };
    }

    syncInFlight = true;
    saveConfig({ last_status: "syncing", last_error: "" });

    try {
      const store = global.MnemosineOfflineStore;
      const gistResp = await githubFetch("GET", `/gists/${cfg.gist_id}`, cfg.token);
      const remote = await extractGistPayload(gistResp);

      const merged = store.mergeSyncData(
        store.loadCatalog(),
        store.loadState(),
        remote.catalog,
        remote.state
      );

      store.saveCatalog(merged.catalog);
      store.saveState(merged.state);

      await githubFetch("PATCH", `/gists/${cfg.gist_id}`, cfg.token, {
        files: {
          [GIST_FILENAME]: { content: packGistContent(merged.catalog, merged.state) },
        },
      });

      const ts = global.MnemosineFSRS.nowIso();
      saveConfig({ last_sync_at: ts, last_status: "ok", last_error: "", pending_push: false });
      return { ok: true, configured: true, status: "ok", last_sync_at: ts, atoms_total: merged.catalog.length };
    } catch (err) {
      const msg = err && err.message ? err.message : "Error de sincronización";
      saveConfig({ last_status: "error", last_error: msg, pending_push: true });
      return { ok: false, configured: true, status: "error", error: msg };
    } finally {
      syncInFlight = false;
    }
  }

  function schedulePush(delayMs = 2500) {
    if (!isConfigured()) return;
    saveConfig({ pending_push: true });
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      if (navigator.onLine !== false) {
        syncNow();
      }
    }, delayMs);
  }

  function initAutoListeners(onChange) {
    onStatusChangeCb = onChange;
    window.addEventListener("online", () => {
      const cfg = loadConfig();
      if (cfg.token && cfg.gist_id) {
        syncNow().then((res) => {
          if (res && res.ok && typeof global.refreshAfterCloudSync === "function") {
            global.refreshAfterCloudSync();
          }
        });
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && isConfigured() && navigator.onLine !== false) {
        syncNow().then((res) => {
          if (res && res.ok && typeof global.refreshAfterCloudSync === "function") {
            global.refreshAfterCloudSync();
          }
        });
      }
    });
  }

  global.MnemosineCloudSync = {
    loadConfig,
    saveConfig,
    isConfigured,
    getStatus,
    checkMagicHash,
    configure,
    syncNow,
    schedulePush,
    initAutoListeners,
  };
})(window);
