// Offline first: the app always starts from the saved copy, so a bad connection
// never slows it down. The browser then checks this file for changes; a new
// version is downloaded in the background and used on the next launch.
// IMPORTANT: bump VERSION whenever any file below changes.
const VERSION = 'glitchcam-14';
const FILES = [
  './',
  'style.css',
  'js/tilt.js',
  'js/filters.js',
  'js/renderer.js',
  'js/camera.js',
  'js/recorder.js',
  'js/gif.js',
  'js/gif-worker.js',
  'js/app.js',
  'manifest.webmanifest',
  'apple-touch-icon.png?v=2'
];

self.addEventListener('install', (e) => e.waitUntil(
  caches.open(VERSION)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting())
));

self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
    .then(() => self.clients.claim())
));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const saved = await cache.match(request) || (request.mode === 'navigate' && await cache.match('./'));
    return saved || fetch(request);
  }));
});
