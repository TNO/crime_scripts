const scope = new URL(self.registration.scope);
const CACHE_PREFIX = `pax-standalone-shell-v1-${encodeURIComponent(scope.pathname)}-`;
const CACHE_NAME = CACHE_PREFIX + __PAX_CACHE_VERSION__;
const PRECACHE = __PAX_PRECACHE__;
const shell = new URL('index.html', scope).href;
const allowed = new Set(PRECACHE.map((path) => new URL(path, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) =>
    cache.addAll([...allowed].map((url) => new Request(url, {
      credentials: 'omit',
      cache: 'reload',
      redirect: 'error',
    })))
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key))
  )));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || url.search) return;
  const target = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.href === shell) ? shell : url.href;
  if (!allowed.has(target)) return;
  event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
    await cache.match(target) ?? fetch(request)
  ));
});
