importScripts('./summary.js');

const CACHE_NAME = 'notey-cache-v46';
const DATA_CACHE = 'notey-data';          // never wiped on update: holds the notification snapshot
const DATA_KEY = './__notey_data.json';
const OLD_STATIC_TAG = 'notey-static-summary';   // removed feature: close any leftover one
const PIN_TAG = 'notey-pinned';
const PIN_LINES = 6;
const LATE_WINDOW = 12 * 3600 * 1000;     // still fire a reminder up to 12 h after it was due
const ASSETS = ['./', './index.html', './manifest.json', './app.js', './extras.js', './voice.js', './store.js', './editor.js', './calendar.js', './dictation.js', './styles.css', './summary.js', './icons.js', './birthdays.js', './whiteboard.js', './icon-192.png', './icon-512.png', './icon-badge.png',
  './fonts/icons.woff2', './fonts/inter-latin.woff2', './fonts/inter-latin-ext.woff2'];

/* ---------- install / update ----------
   Everything is cached up front and served straight from the cache: instant, offline, and no network work on launch.
   IMPORTANT: bump CACHE_NAME whenever you change any file, otherwise phones keep the old version. */
self.addEventListener('install', (event) => {
  // all or nothing, bypassing the HTTP cache, so versions never get mixed
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k !== CACHE_NAME && k !== DATA_CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await clearOldStatic();
    await updatePinned(await readData());
    await self.clients.claim();
    if (old.length) await broadcast({ type: 'UPDATE_READY' });
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try { return await fetch(req); }
    catch { return (req.mode === 'navigate' && await cache.match('./index.html')) || Response.error(); }
  })());
});

/* ---------- stored snapshot of the app data ---------- */
const emptyData = () => ({
  tasks: [], events: [], fired: [], pendingDone: [], pendingFired: [],
  settings: { notifications: false, pinned: false }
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

/* ---------- pinned "next 7 days" notification ----------
   A web app cannot make a notification unswipeable, so it is posted again whenever it is dismissed. */
async function updatePinned(d) {
  try {
    if (!d.settings.pinned || !canNotify()) {
      (await self.registration.getNotifications({ tag: PIN_TAG })).forEach((n) => n.close());
      return;
    }
    const lines = NoteySummary.week(d.tasks, d.events);
    const shown = lines.slice(0, PIN_LINES);
    if (lines.length > PIN_LINES) shown.push(`+${lines.length - PIN_LINES} more`);
    await self.registration.showNotification('Notey · next 7 days', {
      body: shown.join('\n') || 'Nothing planned',
      tag: PIN_TAG,
      renotify: false,
      silent: true,
      requireInteraction: true,
      icon: './icon-192.png',
      badge: './icon-badge.png',
      actions: [{ action: 'unpin', title: 'Unpin' }],
      data: { url: './index.html', kind: 'pinned' }
    });
  } catch {}
}

async function unpin() {
  const d = await readData();
  d.settings.pinned = false;
  d.pendingUnpin = true;
  await writeData(d);
  await updatePinned(d);
  await broadcast({ type: 'UNPINNED' });
}

/* One change to the stored data at a time, so two events cannot overwrite each other. */
let queue = Promise.resolve();
const inTurn = (job) => (queue = queue.then(job, job));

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
    actions: taskId ? [{ action: 'done', title: 'Done' }] : [],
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
      await fire(id, `Notey ${meta.label}`, `${e.title} at ${e.time}`, '');
    }
  }
  d.fired = d.fired.slice(-400);
  return changed;
}

async function backgroundTick() {
  const d = await readData();
  await checkDueReminders(d);
  await writeData(d);
  await updatePinned(d);
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'notey-refresh') event.waitUntil(inTurn(backgroundTick));
});

/* ---------- messages from the page ---------- */
async function onSync(m) {
  const d = await readData();
  d.tasks = (m.tasks || []).map((t) => (d.pendingDone.includes(t.id) ? { ...t, done: true } : t));
  d.events = m.events || [];
  d.settings = { ...d.settings, ...(m.settings || {}) };
  d.fired = [...new Set([...(d.fired || []), ...(m.fired || [])])].slice(-400);
  if (m.pinReset) d.pendingUnpin = false;
  else if (d.pendingUnpin) d.settings.pinned = false;   // "Unpin" was tapped and the page does not know yet
  await writeData(d);
  await clearOldStatic();
  await updatePinned(d);
}

async function onPull(source) {
  const d = await readData();
  const payload = { type: 'PENDING', doneIds: d.pendingDone, fired: d.pendingFired, unpinned: !!d.pendingUnpin };
  d.pendingDone = []; d.pendingFired = []; d.pendingUnpin = false;
  await writeData(d);
  if (source && source.postMessage) source.postMessage(payload); else await broadcast(payload);
}

async function markDone(id) {
  const d = await readData();
  const t = d.tasks.find((x) => x.id === id);
  if (t) t.done = true;
  if (!d.pendingDone.includes(id)) d.pendingDone.push(id);
  await writeData(d);
  await updatePinned(d);
  await broadcast({ type: 'COMPLETE_TASK', id });
  return d;
}

self.addEventListener('message', (event) => {
  const m = event.data;
  if (!m || !m.type) return;
  if (m.type === 'SYNC_DATA') event.waitUntil(inTurn(() => onSync(m)));
  else if (m.type === 'PULL_PENDING') event.waitUntil(inTurn(() => onPull(event.source)));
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
    if (info.kind === 'pinned') {
      if (event.action === 'unpin') await inTurn(unpin);
      else await focusOrOpen(info.url);   // stays pinned
      return;
    }
    n.close();
    if (event.action === 'done' && info.taskId) await inTurn(() => markDone(info.taskId));
    else await focusOrOpen(info.url);
  })());
});

// Swiped away (not closed by the app itself): put it back.
self.addEventListener('notificationclose', (event) => {
  if (event.notification.tag !== PIN_TAG) return;
  event.waitUntil(inTurn(async () => updatePinned(await readData())));
});
