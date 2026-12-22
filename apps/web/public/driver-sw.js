// The web's Driver App is gone (ADR-0014). A phone that opened it still runs
// its service worker, which keeps the old pages, and the browser asks this
// address for a newer one. This is that newer one: it drops the kept pages and
// removes itself. It never touches IndexedDB, where a phone may still hold
// actions it had not sent.
const SHELL_PREFIX = "waste-driver-shell-"

self.addEventListener("install", () => self.skipWaiting())

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(SHELL_PREFIX)).map((key) => caches.delete(key))))
      .then(() => self.registration.unregister()),
  )
})
