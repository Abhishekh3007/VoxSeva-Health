// shortcut: network-first runtime cache (offline works after a second online visit); add a
// precache manifest when offline visit capture is built.
const CACHE = "voxseva-shell-v1";

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Only this app's own files are cached. Supabase and other origins go to the network.
  if (request.method !== "GET" || url.origin !== location.origin) return;

  const key = request.mode === "navigate" ? "/" : request;
  event.respondWith(
    fetch(request)
      .then((response) => {
        // Only an HTML page may be stored as the app page.
        const isPage = response.headers.get("content-type")?.includes("text/html");
        if (response.ok && (key !== "/" || isPage)) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}));
        }
        return response;
      })
      .catch(async () => (await caches.match(key)) ?? Response.error()),
  );
});
