importScripts('./summary.js');

const CACHE_NAME = 'notey-cache-v26';
const DATA_CACHE = 'notey-data';          // never wiped on update: holds the notification snapshot
const DATA_KEY = './__notey_data.json';
const OLD_STATIC_TAG = 'notey-static-summary';   // removed feature: close any leftover one
const LATE_WINDOW = 12 * 3600 * 1000;     // still fire a reminder up to 12 h after it was due
const ASSETS = ['./', './index.html', './manifest.json', './summary.js', './birthdays.js', './whiteboard.js', './icon-192.png', './icon-512.png', './icon-badge.png'];

/* ---------- install / update ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(ASSETS.map((a) => cache.add(a).catch(() => {}))))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE).map((k) => caches.delete(k)))
    )
  );
  event.waitUntil(clearOldStatic());
  self.clients.claim();
});

/* Stale-while-revalidate for our own files: the app opens instantly from cache, and a fresh copy is fetched in
   the background for next time. If index.html changed, the page is told so it can show a small toast. */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(event.request, { ignoreSearch: true });
      const isDoc = event.request.mode === 'navigate' || /\/(index\.html)?$/.test(url.pathname);
      const refresh = fetch(event.request).then(async (res) => {
        if (res && res.ok) {
          if (cached && isDoc) {
            try {
              const [a, b] = await Promise.all([cached.clone().text(), res.clone().text()]);
              if (a !== b) broadcast({ type: 'UPDATE_READY' });
            } catch {}
          }
          await cache.put(event.request, res.clone());
        }
        return res;
      }).catch(() => null);
      if (cached) { event.waitUntil(refresh); return cached; }
      return (await refresh) || (await cache.match('./index.html')) || Response.error();
    })());
  } else {
    event.respondWith(caches.match(event.request).then((c) => c || fetch(event.request)));
  }
});

/* ---------- stored snapshot of the app data ---------- */
const emptyData = () => ({
  tasks: [], events: [], fired: [], pendingDone: [], pendingFired: [],
  settings: { notifications: false }
});

async function readData() {
  try {
    const c = await caches.open(DATA_CACHE);
    const r = await c.match(DATA_KEY);
    if (!r) return emptyData();
    return { ...emptyData(), ...(await r.json()) };
  } catch { return emptyData(); }
}

async function writeData(d) {
  const c = await caches.open(DATA_CACHE);
  await c.put(DATA_KEY, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } }));
}

const canNotify = () => !!self.Notification && Notification.permission === 'granted';

async function broadcast(msg) {
  const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  cs.forEach((c) => c.postMessage(msg));
}

/* The pinned summary notification was removed: clear one that an older version may have left behind. */
async function clearOldStatic() {
  try { (await self.registration.getNotifications({ tag: OLD_STATIC_TAG })).forEach((n) => n.close()); } catch {}
}

/* ---------- reminders ---------- */
async function showReminder({ title, body, tag, taskId }) {
  if (!canNotify()) return;
  await self.registration.showNotification(title || 'Notey', {
    body: body || '',
    tag: tag || 'notey-reminder-' + Date.now(),
    renotify: true,
    requireInteraction: false,
    vibrate: [150, 80, 150],
    icon: './icon-192.png',
    badge: './icon-badge.png',
    actions: taskId ? [{ action: 'done', title: 'Done ✓' }] : [],
    data: { url: './index.html', kind: 'reminder', taskId: taskId || '' }
  });
}

/* Runs when the app is closed (periodic background sync). While the app is visible the page handles it itself. */
async function checkDueReminders(d) {
  if (!d.settings.notifications || !canNotify()) return false;
  const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (cs.some((c) => c.visibilityState === 'visible')) return false;

  const now = Date.now();
  let changed = false;
  const fire = async (id, title, body, taskId) => {
    d.fired.push(id); d.pendingFired.push(id); changed = true;
    await showReminder({ title, body, tag: id, taskId });
  };

  for (const t of d.tasks) {
    if (t.done || !t.date || !t.time) continue;
    const id = `task-${t.id}-${t.date}-${t.time}`;
    if (d.fired.includes(id)) continue;
    const target = new Date(`${t.date}T${t.time}`).getTime();
    if (now >= target && now - target < LATE_WINDOW) await fire(id, 'Notey Task Reminder', t.title, t.id);
  }
  for (const ev of d.events) for (const date of (ev.date ? NoteySummary.dates(ev) : [])) {
    const e = { ...ev, date };
    if (e.reminder === 'none' || !e.date || !e.time) continue;
    const id = `ev-${e.id}-${e.date}-${e.time}-${e.reminder}`;
    if (d.fired.includes(id)) continue;
    const target = new Date(`${e.date}T${e.time}`).getTime() - Number(e.reminder || 0) * 60000;
    if (now >= target && now - target < LATE_WINDOW) {
      const meta = NOTEY_EVENT_TYPES[e.type] || NOTEY_EVENT_TYPES.event;
      await fire(id, `Notey ${meta.label}`, `${meta.icon} ${e.title} at ${e.time}`, '');
    }
  }
  d.fired = d.fired.slice(-400);
  return changed;
}

async function backgroundTick() {
  const d = await readData();
  await checkDueReminders(d);
  await writeData(d);
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'notey-refresh') event.waitUntil(backgroundTick());
});

/* ---------- messages from the page ---------- */
async function onSync(m) {
  const d = await readData();
  d.tasks = (m.tasks || []).map((t) => (d.pendingDone.includes(t.id) ? { ...t, done: true } : t));
  d.events = m.events || [];
  d.settings = { ...d.settings, ...(m.settings || {}) };
  d.fired = [...new Set([...(d.fired || []), ...(m.fired || [])])].slice(-400);
  await writeData(d);
  await clearOldStatic();
}

async function onPull(source) {
  const d = await readData();
  const payload = { type: 'PENDING', doneIds: d.pendingDone, fired: d.pendingFired };
  d.pendingDone = []; d.pendingFired = [];
  await writeData(d);
  if (source && source.postMessage) source.postMessage(payload); else await broadcast(payload);
}

async function markDone(id) {
  const d = await readData();
  const t = d.tasks.find((x) => x.id === id);
  if (t) t.done = true;
  if (!d.pendingDone.includes(id)) d.pendingDone.push(id);
  await writeData(d);
  await broadcast({ type: 'COMPLETE_TASK', id });
  return d;
}

self.addEventListener('message', (event) => {
  const m = event.data;
  if (!m || !m.type) return;
  if (m.type === 'SYNC_DATA') event.waitUntil(onSync(m));
  else if (m.type === 'PULL_PENDING') event.waitUntil(onPull(event.source));
  else if (m.type === 'SHOW_REMINDER') event.waitUntil(showReminder(m));
});

/* ---------- user interaction ---------- */
async function focusOrOpen(url) {
  const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of cs) {
    if ('focus' in c) return c.focus();
  }
  return self.clients.openWindow(url || './index.html');
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const info = n.data || {};
  event.waitUntil((async () => {
    n.close();
    if (event.action === 'done' && info.taskId) await markDone(info.taskId);
    else await focusOrOpen(info.url);
  })());
});
