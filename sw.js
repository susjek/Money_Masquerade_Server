'use strict';
// Service worker de Money Masquerade. Qué hace:
//  · Guarda la "cáscara" de la app (página, manifiesto, íconos) para que se abra SIN conexión: el modo contra bots funciona sin internet.
//  · Páginas (navegación): primero la red (así siempre ves la versión más nueva cuando hay internet); si no hay red, la copia guardada.
//  · Íconos y manifiesto: primero la copia guardada.
//  · No toca nada más: ni el WebSocket de las salas online, ni /health, ni peticiones que no sean GET.
const VERSION = '7f63ffbdb4c7';           // la construcción pone aquí la huella del juego: cada versión nueva usa un caché nuevo
const CACHE = 'mm-' + VERSION;
const SHELL = ['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-48.png'];
const NET_TIMEOUT = 4000;

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('mm-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const shellKey = () => new URL('./', self.registration.scope).href;
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const resp = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('sin respuesta')), NET_TIMEOUT))]);
    if (resp && resp.ok && /text\/html/.test(resp.headers.get('content-type') || '')) cache.put(shellKey(), resp.clone());
    return resp;
  } catch (err) {
    const hit = await cache.match(shellKey());
    return hit || new Response('Sin conexión y la app aún no está guardada en este aparato.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}
async function cacheFirst(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(req);
  if (hit) return hit;
  const resp = await fetch(req);
  if (resp && resp.ok) cache.put(req, resp.clone());
  return resp;
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.endsWith('/health')) return;
  if (req.mode === 'navigate') return e.respondWith(networkFirst(req));
  if (/\.(png|ico|svg|webmanifest)$/.test(u.pathname)) return e.respondWith(cacheFirst(req));
});
