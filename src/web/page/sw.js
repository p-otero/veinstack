const SHELL_CACHE = 'vstack-shell-v1'
const ASSET_CACHE = 'vstack-assets-v1'
const NAV_TIMEOUT_MS = 800

self.addEventListener('install', event => {
  if (typeof event.addRoutes === 'function') {
    event.addRoutes([
      { condition: { urlPattern: '/api/*' }, source: 'network' },
      { condition: { urlPattern: '/artifacts/*' }, source: 'network' },
    ])
  }
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(n => n !== SHELL_CACHE && n !== ASSET_CACHE).map(n => caches.delete(n)))
  })())
})

self.addEventListener('message', event => {
  const data = event.data
  if (data?.type !== 'warm' || !Array.isArray(data.urls)) return
  event.waitUntil((async () => {
    const assets = await caches.open(ASSET_CACHE)
    for (const href of data.urls) {
      const url = new URL(href, self.location.origin)
      if (url.origin !== self.location.origin || !url.searchParams.has('v')) continue
      if (await assets.match(url.href)) continue
      try {
        const res = await fetch(url.href)
        if (res.ok) {
          await assets.put(url.href, res)
          await pruneOlder(assets, url)
        }
      } catch {}
    }
    const shell = await caches.open(SHELL_CACHE)
    if (!(await shell.match('/'))) {
      try {
        const res = await fetch('/', { cache: 'no-store' })
        if (res.ok) await shell.put('/', res)
      } catch {}
    }
  })())
})

const pruneOlder = async (cache, url) => {
  const keys = await cache.keys()
  const path = url.pathname, full = url.href
  await Promise.all(keys.filter(req => {
    const u = new URL(req.url)
    return u.pathname === path && u.href !== full
  }).map(req => cache.delete(req)))
}

const handleAsset = async request => {
  const cache = await caches.open(ASSET_CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) {
    const copy = res.clone()
    await cache.put(request, copy)
    pruneOlder(cache, new URL(request.url)).catch(() => {})
  }
  return res
}

const handleNavigation = async request => {
  const cache = await caches.open(SHELL_CACHE)
  const key = new URL(request.url).pathname
  const cached = await cache.match(key)
  const network = fetch(request, { cache: 'no-store' }).then(async res => {
    if (res.ok) await cache.put(key, res.clone())
    return res
  })
  if (!cached) return network
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(cached)
    }, NAV_TIMEOUT_MS)
    network.then(res => {
      clearTimeout(timer)
      if (!settled) { settled = true; resolve(res) }
    }, err => {
      clearTimeout(timer)
      if (!settled) { settled = true; resolve(cached) }
      else reject(err)
    })
  })
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/artifacts/') || url.pathname === '/sw.js') return
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }
  if (url.searchParams.has('v')) {
    event.respondWith(handleAsset(request))
  }
})
