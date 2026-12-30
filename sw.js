/**
 * Objetivo de este archivo: Implementar el Service Worker offline-first de Mnemosine
 * para que la PWA instalada en iPhone abra y renderice fórmulas KaTeX al instante
 * incluso con el PC apagado y sin conexión a internet.
 */

const CACHE_NAME = "mnemosine-pwa-v4";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./fsrs.js",
  "./offline_store.js",
  "./cloud_sync.js",
  "./challenge_engine.js",
  "./evaluator.js",
  "./app.js",
  "./manifest.webmanifest",
  "./assets/apple-touch-icon.png",
  "./assets/icono_mnemosine.png",
  "./assets/icono_mnemosine.ico",
  "./vendor/katex/katex.min.css",
  "./vendor/katex/katex.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        CORE_ASSETS.map((url) =>
          cache.add(url).catch(() => {
            // Ignora silenciosamente si un recurso opcional aún no existe
          })
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Nunca cachear llamadas a la API local ni a GitHub API
  if (url.pathname.includes("/api/") || url.hostname === "api.github.com" || url.hostname === "gist.githubusercontent.com") {
    return;
  }

  // Estrategia stale-while-revalidate para recursos propios (y caché automática de fuentes KaTeX)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req, { ignoreSearch: true });
        const networkPromise = fetch(req)
          .then((resp) => {
            if (resp && resp.ok) {
              cache.put(req, resp.clone()).catch(() => {});
            }
            return resp;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const netResp = await networkPromise;
        if (netResp) return netResp;
        // Fallback a index.html para navegación offline
        if (req.mode === "navigate") {
          const fallback = await cache.match("./index.html");
          if (fallback) return fallback;
        }
        return new Response("Mnemosine offline", { status: 503 });
      })
    );
  }
});
