// Makes the app open without internet. Only same-origin GETs are handled;
// Google Sheet requests (POST, other origin) always go straight to the network.
//
// Pages: network first, so a new deploy shows up as soon as there's signal;
// the cached copy is used when offline. Built files (assets/…) have a hash in
// their name, so a cached copy is always correct: cache first.
const CACHE = "gd-staff-v1";
const SHELL = ["./", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Drop built files the latest page no longer uses, so the cache doesn't grow forever.
async function prune(html) {
  const used = new Set([...html.matchAll(/assets\/[\w.-]+/g)].map((m) => m[0]));
  if (!used.size) return;
  const c = await caches.open(CACHE);
  for (const req of await c.keys()) {
    const m = new URL(req.url).pathname.match(/assets\/[\w.-]+$/);
    if (m && !used.has(m[0])) await c.delete(req);
  }
}

async function page(req) {
  const c = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) {
      await c.put("./", res.clone());
      res.clone().text().then(prune).catch(() => {});
    }
    return res;
  } catch {
    return (await c.match("./")) || Response.error();
  }
}

async function asset(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(req.mode === "navigate" ? page(req) : asset(req));
});
