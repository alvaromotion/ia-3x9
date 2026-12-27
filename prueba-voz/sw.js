/* Agrega las cabeceras de aislamiento (COOP y COEP) que GitHub Pages no deja configurar. Con ellas el navegador permite varios hilos.
   Su alcance es SOLO la carpeta donde está este archivo. No guarda nada. Misma idea que coi-serviceworker (MIT), escrita aparte. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (!r.status) return r;
    const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
  }));
});
