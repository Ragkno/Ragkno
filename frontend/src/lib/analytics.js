// Optional Minilytics integration (https://github.com/surendrapandar/minilytics).
//
// The tracking script loads only when VITE_MINILYTICS_SITE_ID and
// VITE_MINILYTICS_HOST are set at build time, so forks and local development
// send nothing unless they configure their own dashboard. Calls made before the
// deferred script has loaded are queued and replayed once it is ready. Analytics
// must never break the app, so every call is best-effort.

const SITE_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/

let pending = []
let loaded = false

export function analyticsConfig(env = import.meta.env) {
  const siteId = String(env?.VITE_MINILYTICS_SITE_ID || '').trim()
  const rawHost = String(env?.VITE_MINILYTICS_HOST || '').trim()
  if (!siteId || !rawHost || !SITE_ID_PATTERN.test(siteId)) return null
  let host
  try {
    host = new URL(rawHost)
  } catch {
    return null
  }
  if (host.protocol !== 'https:') return null
  return { siteId, scriptUrl: `${host.origin}/js/script.js` }
}

function send(args) {
  const tracker = typeof window !== 'undefined' ? window.minilytics : undefined
  if (loaded && typeof tracker === 'function') {
    try {
      tracker(...args)
    } catch {
      // Ignore analytics failures.
    }
    return
  }
  if (pending.length < 50) pending.push(args)
}

function flush() {
  loaded = true
  const queued = pending
  pending = []
  queued.forEach(send)
}

export function loadAnalytics({ doc = typeof document !== 'undefined' ? document : null, env } = {}) {
  const config = analyticsConfig(env)
  if (!config || !doc) return false
  if (doc.querySelector('script[data-ragkno-analytics]')) return true
  const script = doc.createElement('script')
  script.defer = true
  script.src = config.scriptUrl
  script.dataset.websiteId = config.siteId
  script.dataset.ragknoAnalytics = 'minilytics'
  script.addEventListener('load', flush, { once: true })
  doc.head.appendChild(script)
  return true
}

export function trackGoal(name, properties) {
  if (!name) return
  send(properties ? ['goal', name, properties] : ['goal', name])
}

// Links a signed-in visitor's journey to their RagKno account by internal ID
// only. Email addresses and names are not sent to the analytics service.
export function identifyUser(user) {
  const userId = user?.id ? String(user.id) : ''
  if (!userId) return
  send(['identify', { user_id: userId }])
}

export function resetAnalyticsForTests() {
  pending = []
  loaded = false
}
