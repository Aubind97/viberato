// Offline-first service worker: stale-while-revalidate for same-origin GETs (app shell, hashed assets,
// sample MIDI) plus the Android share target for .mid files. Piano samples are cached by smplr itself.
const APP = 'viberato-app-v1';
const SHARE = 'viberato-share';
const scope = new URL(self.registration.scope);

self.addEventListener('install', (e) => {
	e.waitUntil(caches.open(APP).then((c) => c.addAll([scope.pathname, `${scope.pathname}404.html`])));
	self.skipWaiting();
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
	const url = new URL(e.request.url);

	if (e.request.method === 'POST' && url.pathname === `${scope.pathname}share`) {
		e.respondWith(
			(async () => {
				const form = await e.request.formData();
				const cache = await caches.open(SHARE);
				await Promise.all(
					form
						.getAll('midi')
						.map((f, i) => cache.put(`/shared/${i}/${encodeURIComponent(f.name)}`, new Response(f)))
				);
				return Response.redirect(`${scope.pathname}?shared=1`, 303);
			})()
		);
		return;
	}

	if (
		e.request.method !== 'GET' ||
		url.origin !== scope.origin ||
		url.pathname.startsWith(`${scope.pathname}api/`)
	)
		return;

	e.respondWith(
		(async () => {
			const cache = await caches.open(APP);
			const isPage = e.request.mode === 'navigate';
			const cached =
				(await cache.match(e.request)) ??
				(isPage ? await cache.match(`${scope.pathname}404.html`) : undefined);
			const network = fetch(e.request)
				.then((res) => {
					if (res.ok) void cache.put(e.request, res.clone());
					return res;
				})
				.catch(() => cached);
			return cached ?? network;
		})()
	);
});
