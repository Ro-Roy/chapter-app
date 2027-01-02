const BASE = "/chapter-app/";
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; img-src 'self' blob:; media-src blob:; font-src 'self'; manifest-src 'self'; connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co wss://0.peerjs.com; base-uri 'none'; form-action 'none'";
const SHELL = ["/chapter-app/index.html","/chapter-app/manifest.webmanifest","/chapter-app/icon-180.png","/chapter-app/icon-192.png","/chapter-app/icon-512.png","/chapter-app/assets/decode-CJQNRDKt.js","/chapter-app/assets/decoder.worker-CJ4H6rP1.js","/chapter-app/assets/dm-sans-latin-wght-normal-Xz1IZZA0.woff2","/chapter-app/assets/epub.worker-DYaXCqRr.js","/chapter-app/assets/index-C-PoIkLh.js","/chapter-app/assets/index-YpA0rD4z.css","/chapter-app/assets/mp3-encode-XP1420vN.js","/chapter-app/assets/mp3.worker-CC9pJHbi.js","/chapter-app/assets/newsreader-latin-wght-normal-CCVVNp6i.woff2","/chapter-app/assets/ort-wasm-simd-threaded-BQGMBC8e.wasm","/chapter-app/assets/ort-wasm-simd-threaded-r47i0x1P.mjs","/chapter-app/assets/pdf-kQvuZnua.js","/chapter-app/assets/pdf.worker.min-CIqJB0yW.mjs","/chapter-app/assets/pocket.worker-VbUzmoYD.js"];
const VERSION = '02540bafed6b1fc2';
const NOTES = ["Les nouveaux passages sont stockés en compressé quand vous choisissez le MP3, si votre navigateur le permet.","Dans les réglages de stockage, vous pouvez compresser l’audio d’un seul livre déjà généré.","Avant une mise à jour, Chapter montre ce qui change."];
// BASE, POLICY, SHELL, VERSION and NOTES are injected by the Vite build.
const shellCache = `booklisten-shell-${VERSION}`

// Static hosts cannot send these headers. The first two isolate the origin, which WASM threads require.
// Worker scripts need them too: an isolated page refuses to start its workers without them,
// and a worker follows the policy of its own script instead of the one in the page.
function isolate(response, policy = POLICY) {
  if (!response.ok) return response
  const headers = new Headers(response.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  headers.set('Content-Security-Policy', `${policy}; frame-ancestors 'none'`)
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(shellCache).then((cache) =>
    cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })))))
})

// The page asks what this version brings, then for the switch once the user accepts it.
self.addEventListener('message', ({ data, ports }) => {
  if (data === 'notes') ports[0]?.postMessage(NOTES)
  if (data === 'activate') self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Another tab may still run the previous version and load its remaining files later.
    // Its cache then goes away with the next version.
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (tabs.length < 2) {
      const names = await caches.keys()
      await Promise.all(names.filter((name) => name.startsWith('booklisten-shell-') && name !== shellCache)
        .map((name) => caches.delete(name)))
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate' || SHELL.includes(url.pathname) || url.pathname.startsWith(`${BASE}assets/`)
    || url.pathname.startsWith(`${BASE}pdf-assets/`)) {
    event.respondWith((async () => {
      const cache = await caches.open(shellCache)
      const path = request.mode === 'navigate' ? `${BASE}index.html` : url.pathname
      // Only the MP3 worker needs to fetch its embedded WASM data URL.
      const mp3 = /^assets\/mp3\.worker-[\w-]+\.js$/.test(path.slice(BASE.length))
      const policy = mp3 ? POLICY.replace(/connect-src[^;]*/, "connect-src 'self' data:") : POLICY
      const cached = await cache.match(path) ?? await caches.match(path)
      if (cached) return isolate(cached, policy)
      const response = await fetch(request)
      if (response.ok && url.pathname.startsWith(`${BASE}pdf-assets/`)) {
        await cache.put(path, response.clone()).catch(() => undefined)
      }
      return isolate(response, policy)
    })())
  }
})
