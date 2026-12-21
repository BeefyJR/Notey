importScripts('./summary.js');

const CACHE_NAME = 'notey-cache-v19';
const DATA_CACHE = 'notey-data';          // never wiped on update: holds the notification snapshot
const DATA_KEY = './__notey_data.json';
const STATIC_TAG = 'notey-static-summary';
const LATE_WINDOW = 12 * 3600 * 1000;     // still fire a reminder up to 12 h after it was due
const ASSETS = ['./', './index.html', './manifest.json', './summary.js', './whiteboard.js', './icon-192.png', './icon-512.png', './icon-badge.png'];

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
  self.clients.claim();
});

/* Network-first for our own files (updates arrive without bumping the cache), cache fallback offline. */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))
        )
    );
  } else {
    event.respondWith(caches.match(event.request).then((c) => c || fetch(event.request)));
  }
});

/* ---------- stored snapshot of the app data ---------- */
const emptyData = () => ({
  tasks: [], events: [], fired: [], pendingDone: [], pendingFired: [],
  settings: { notifications: false, staticNotification: false, staticPinned: true },
  lastStaticKey: '', lastStaticAt: 0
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

/* ---------- static (pinned) summary ---------- */
async function showStatic(d, force) {
  const existing = await self.registration.getNotifications({ tag: STATIC_TAG });
  if (!d.settings.staticNotification || !canNotify()) {
    existing.forEach((n) => n.close());
    return;
  }
  const s = NoteySummary.build(d, Date.now());
  if (!force && existing.length && d.lastStaticKey === s.key) return;   // nothing changed → don't touch it

  d.lastStaticKey = s.key;
  d.lastStaticAt = Date.now();
  await writeData(d);
  const actions = s.firstTaskId
    ? [{ action: 'done', title: 'Done ✓' }, { action: 'open', title: 'Open' }]
    : [{ action: 'open', title: 'Open' }];
  await self.registration.showNotification(s.title, {
    body: s.body,
    tag: STATIC_TAG,
    renotify: false,
    silent: true,
    requireInteraction: true,
    icon: './icon-192.png',
    badge: './icon-badge.png',
    actions,
    data: { url: './index.html', kind: 'static', taskId: s.firstTaskId }
  });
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
  for (const e of d.events) {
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
  await showStatic(d, false);   // also rolls "Today/Tomorrow" over at midnight and drops past items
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
  await showStatic(d, !!m.force);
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
    let d;
    if (event.action === 'done' && info.taskId) d = await markDone(info.taskId);
    else await focusOrOpen(info.url);
    d = d || (await readData());
    // Android removes a web notification when it is tapped, so put the pinned summary straight back.
    await showStatic(d, info.kind === 'static' || event.action === 'done');
  })());
});

/* Swiped away? Re-pin it (unless the user turned pinning off). */
self.addEventListener('notificationclose', (event) => {
  if (event.notification.tag !== STATIC_TAG) return;
  event.waitUntil((async () => {
    const d = await readData();
    if (!d.settings.staticNotification || d.settings.staticPinned === false) return;
    if (Date.now() - (d.lastStaticAt || 0) < 1500) return;   // closed because we just replaced it
    await showStatic(d, true);
  })());
});
