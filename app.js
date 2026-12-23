const STORAGE_KEY = 'notey_state_v1';
let swRegistration = null;

const EVENT_TYPES = NOTEY_EVENT_TYPES; // defined in summary.js (shared with the service worker)

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let updateReady = false;
if ('serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { updateReady = true; });
  window.addEventListener('load', async () => {
    try {
      swRegistration = await navigator.serviceWorker.register('./sw.js');
    } catch (err) {
      console.warn('Service Worker registration failed:', err);
    }
  });

  navigator.serviceWorker.addEventListener('message', (event) => {
    const m = event.data;
    if (!m) return;
    if (m.type === 'UNPINNED' || (m.type === 'PENDING' && m.unpinned)) {
      state.settings.pinned = false; saveState(); applyTheme(); syncBackgroundRefresh();
    }
    if (m.type === 'PENDING') applyPending(m.doneIds || [], m.fired || []);
    else if (m.type === 'COMPLETE_TASK') applyPending([m.id], []);
    else if (m.type === 'UPDATE_READY') (updateReady = true), showToast('Update downloaded. Apply it in Settings.');
  });
}

let lastKb = -1, kbRaf = 0;
function updateKeyboardOffset() {
  if (!window.visualViewport) return;
  const vv = window.visualViewport;
  const kbHeight = Math.round(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
  if (kbHeight === lastKb) return;
  lastKb = kbHeight;
  document.documentElement.style.setProperty('--kb-offset', kbHeight + 'px');
}
function scheduleKb() { if (!kbRaf) kbRaf = requestAnimationFrame(() => { kbRaf = 0; updateKeyboardOffset(); }); }
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', scheduleKb);
  window.visualViewport.addEventListener('scroll', scheduleKb);
}

const defaultState = {
  notes: [
    {
      id: 'n1',
      title: 'Welcome to Notey',
      html: 'Tap <b>+</b> to create a new note, or use the bottom toolbar for <b>Voice Typing</b>, <b>Free Images</b>, <b>Checklists</b>, and <b>Highlights</b>.',
      images: [],
      folderId: '',
      updatedAt: Date.now()
    }
  ],
  noteFolders: [],
  taskFolders: [],
  tasks: [],
  events: [],
  firedReminders: [],
  settings: {
    dark: true,
    accent: 'ocean',
    accentV2: true,
    notifications: false,
    pinned: false,
    keepRatio: false,
    live: false
  }
};

function cloneObj(o) {
  try { return structuredClone(o); } catch { return JSON.parse(JSON.stringify(o)); }
}

let saveBlocked = false; // true when saved data can't be read and couldn't be copied aside
let state = loadState();
// ask the browser not to evict our data when the device runs low on space
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
let activeTab = 'notes';
let activeNoteFolder = 'all';
let taskFilter = 'all';
let folderModalTarget = 'notes';
let editingTaskFolderId = null;
let editingNoteId = null;
let currentImages = [];
let selectedImgId = null;
let calDate = new Date();
calDate.setDate(1);   // otherwise "next month" from the 31st skips a month
let pickerYear = calDate.getFullYear();
let selectedDateStr = toDateStr(new Date());

let hlActive = false;
let hlColor = '#fff176';
let currentBullet = '•';

let recognition = null;
let voiceLang = 'en-US';
let isListening = false;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneObj(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...cloneObj(defaultState),
      ...parsed,
      notes: Array.isArray(parsed.notes) ? parsed.notes.map(n => ({ ...n, folderId: n.folderId || '', html: n.html || '' })) : cloneObj(defaultState.notes),
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks.map(t => ({ ...t, folderId: t.folderId || '' })) : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
      noteFolders: Array.isArray(parsed.noteFolders) ? parsed.noteFolders : [],
      taskFolders: Array.isArray(parsed.taskFolders) ? parsed.taskFolders : [],
      firedReminders: Array.isArray(parsed.firedReminders) ? parsed.firedReminders : [],
      settings: (() => {
        const st = { ...defaultState.settings, ...(parsed.settings || {}) };
        if (!st.accentV2) { if (st.accent === 'amber') st.accent = 'ocean'; st.accentV2 = true; }
        return st;
      })()
    };
  } catch (err) {
    // never let the starter content overwrite data we failed to read: keep a copy first
    console.error('Could not read saved data:', err);
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localStorage.setItem(STORAGE_KEY + '_recovery_' + Date.now(), raw);
    } catch { saveBlocked = true; }
    return cloneObj(defaultState);
  }
}

function saveState() {
  if (saveBlocked) return false;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
  catch { showToast('Storage is full. Changes are not saved: remove some images.'); return false; }
}

function toDateStr(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatRelativeDate(dateStr, timeStr) {
  const now = new Date();
  const todayStr = toDateStr(now);
  const tmr = new Date(now);
  tmr.setDate(tmr.getDate() + 1);
  const tomorrowStr = toDateStr(tmr);

  let label = dateStr;
  if (dateStr === todayStr) label = 'Today';
  else if (dateStr === tomorrowStr) label = 'Tomorrow';
  else {
    const [y, m, d] = dateStr.split('-').map(Number);
    label = new Date(y, m - 1, d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  }
  return timeStr ? `${label} at ${timeStr}` : label;
}

function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function getContrastColor(hex) {
  if (!hex || !hex.startsWith('#') || hex.length < 7) return '#111111';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.55 ? '#111111' : '#ffffff';
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.dark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-accent', state.settings.accent || 'ocean');
  const rs = document.documentElement.style, c = state.settings.accentCustom || '#e91e63';
  if (state.settings.accent === 'custom') {
    rs.setProperty('--accent', c);
    rs.setProperty('--accent-soft', c + '33');
    rs.setProperty('--on-accent', getContrastColor(c));
  } else ['--accent', '--accent-soft', '--on-accent'].forEach(p => rs.removeProperty(p));
  document.getElementById('accentCustom').value = c;
  document.getElementById('setDarkMode').checked = !!state.settings.dark;
  document.getElementById('setNotifications').checked = !!state.settings.notifications;
  document.documentElement.classList.toggle('fx-live', !!state.settings.live);
  document.getElementById('setLive').checked = !!state.settings.live;
  document.getElementById('setPinned').checked = !!state.settings.pinned;
  document.querySelector('meta[name="theme-color"]').content = state.settings.dark ? '#000000' : '#f4f4f7';
  document.querySelectorAll('#accentDots .accent-dot').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.accent === state.settings.accent);
  });
}

async function ensureNotifPermission() {
  if (!('Notification' in window)) {
    showToast('Notifications not supported on this browser');
    return false;
  }
  if (Notification.permission === 'granted') return true;
  const res = await Notification.requestPermission();
  return res === 'granted';
}

async function postToSW(msg) {
  try {
    if (!('serviceWorker' in navigator)) return false;
    const reg = swRegistration || (await navigator.serviceWorker.ready.catch(() => null));
    const target = (reg && reg.active) || navigator.serviceWorker.controller;
    if (!target) return false;
    target.postMessage(msg);
    return true;
  } catch { return false; }
}

// Mirror the data the service worker needs, so it can keep the notification fresh while the app is closed.
let lastSyncJson = '';
function syncToSW(force = false, pinReset = false) {
  const msg = {
    type: 'SYNC_DATA',
    tasks: deadlineItems().map(t => ({ id: t.id, title: t.title, date: t.date || '', time: t.time || '', done: !!t.done })),
    events: state.events.map(e => ({ id: e.id, repeat: e.repeat, type: e.type, title: e.title, date: e.date, time: e.time || '', reminder: e.reminder })),
    fired: state.firedReminders.slice(-400),
    settings: {
      notifications: !!state.settings.notifications,
      pinned: !!state.settings.pinned
    },
    pinReset,
    force
  };
  const json = JSON.stringify({ ...msg, force: false });
  if (!force && json === lastSyncJson) return;   // nothing changed → don't wake the worker
  lastSyncJson = json;
  postToSW(msg);
}

function pullPending() { postToSW({ type: 'PULL_PENDING' }); }

function applyPending(doneIds, fired) {
  let changed = false;
  doneIds.forEach(id => {
    if (String(id).startsWith('folder-')) {
      const fid = String(id).slice(7);
      state.tasks.forEach(t => { if (t.folderId === fid && !t.done) { t.done = true; changed = true; } });
      return;
    }
    const t = state.tasks.find(x => x.id === id);
    if (t && !t.done) { t.done = true; changed = true; }
  });
  fired.forEach(id => {
    if (!state.firedReminders.includes(id)) { state.firedReminders.push(id); changed = true; }
  });
  if (changed) {
    saveState();
    if (activeTab === 'tasks') renderTasks();
    syncReminders();
  }
}

// Lets Android wake the service worker now and then (installed PWAs only; Chrome decides how often).
async function syncBackgroundRefresh() {
  try {
    const reg = swRegistration || (await navigator.serviceWorker.ready);
    if (!reg || !('periodicSync' in reg)) return;
    const wanted = state.settings.notifications || state.settings.pinned;
    if (wanted) {
      const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
      if (st.state === 'granted') await reg.periodicSync.register('notey-refresh', { minInterval: 60 * 60 * 1000 });
    } else {
      await reg.periodicSync.unregister('notey-refresh');
    }
  } catch {}
}

async function pushReminderToAndroid(title, body, tag, taskId = '') {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const ok = await postToSW({ type: 'SHOW_REMINDER', title, body, tag, taskId });
  if (!ok) { try { new Notification(title, { body, tag }); } catch {} }
}

// keeps the service worker's copy of tasks/events current (needed for reminders)
function syncReminders() { syncToSW(false); }

const LATE_WINDOW_MS = 12 * 3600 * 1000; // missed while the phone was asleep? still tell me (up to 12 h)

function checkReminders() {
  if (!state.settings.notifications) return;
  const now = Date.now();

  deadlineItems().forEach(t => {
    if (t.done || !t.date || !t.time) return;
    const id = `task-${t.id}-${t.date}-${t.time}`;
    if (state.firedReminders.includes(id)) return;
    const target = new Date(`${t.date}T${t.time}`).getTime();
    if (now >= target && now - target < LATE_WINDOW_MS) {
      state.firedReminders.push(id);
      saveState();
      pushReminderToAndroid('Notey Task Reminder', t.title, id, t.id);
      showToast(`Task due: ${t.title}`);
    }
  });

  state.events.flatMap(ev => ev.date ? NoteySummary.dates(ev).map(date => ({ ...ev, date })) : []).forEach(e => {
    if (e.reminder === 'none' || !e.date || !e.time) return;
    const offsetMs = Number(e.reminder || 0) * 60000;
    const id = `ev-${e.id}-${e.date}-${e.time}-${e.reminder}`;
    if (state.firedReminders.includes(id)) return;
    const target = new Date(`${e.date}T${e.time}`).getTime() - offsetMs;
    if (now >= target && now - target < LATE_WINDOW_MS) {
      state.firedReminders.push(id);
      saveState();
      const meta = EVENT_TYPES[e.type] || EVENT_TYPES.event;
      pushReminderToAndroid(`Notey ${meta.label}`, `${e.title} at ${e.time}`, id);
      showToast(`Upcoming: ${e.title}`);
    }
  });

  if (state.firedReminders.length > 400) { state.firedReminders = state.firedReminders.slice(-400); saveState(); }
}

const TAB_ORDER = ['notes', 'tasks', 'calendar'];

function positionNavIndicator() {
  const nav = document.querySelector('.bottom-nav');
  const btn = nav && nav.querySelector('.nav-btn.active');
  if (!btn) return;
  nav.style.setProperty('--ix', btn.offsetLeft + 'px');
  nav.style.setProperty('--iw', btn.offsetWidth + 'px');
}

function staggerIn() {
  const c = document.querySelector('.view-container');
  if (!c) return;
  c.classList.remove('stagger'); void c.offsetWidth; c.classList.add('stagger');
  clearTimeout(c._stagger);
  c._stagger = setTimeout(() => c.classList.remove('stagger'), 1200);
}

function popTask(id) {
  document.querySelectorAll(`#tasksList [data-id="${id}"]`).forEach(el => {
    el.classList.add('just-toggled');
    setTimeout(() => el.classList.remove('just-toggled'), 700);
  });
}

function switchTab(tab) {
  const prev = activeTab;
  const dir = TAB_ORDER.indexOf(tab) - TAB_ORDER.indexOf(prev);
  if (tab !== prev) {
    exitSelect();
    if (calPicked) { calPicked = null; renderCalendar(); }
  }
  activeTab = tab;
  document.getElementById('btnSelect').style.display = tab === 'calendar' ? 'none' : '';
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active', 'enter'));
  const nextView = document.getElementById(`view-${tab}`);
  nextView.style.setProperty('--vx', (dir > 0 ? 30 : dir < 0 ? -30 : 0) + 'px');
  nextView.classList.add('active');
  nextView.classList.toggle('enter', tab !== prev);
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  const title = document.getElementById('pageTitle');
  title.textContent = tab === 'notes' ? 'Notey' : tab === 'tasks' ? 'Tasks' : 'Calendar';
  positionNavIndicator();
  if (tab !== prev) {
    staggerIn();
    try {
      title.animate(
        [{ opacity: 0, transform: `translateX(${dir > 0 ? 14 : -14}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 480, easing: 'cubic-bezier(.22,1,.36,1)' }
      );
      const ind = document.querySelector('.nav-indicator');
      ind && ind.animate(
        [{ scale: '1 1' }, { scale: '1.24 0.9', offset: 0.35 }, { scale: '1 1' }],
        { duration: 560, easing: 'ease-out' }
      );
    } catch {}
  }
  if (tab === 'notes') renderNotes();
  if (tab === 'tasks') renderTasks();
  if (tab === 'calendar') renderCalendar();
}

function initGlassNav() {
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return;
  positionNavIndicator();
  requestAnimationFrame(() => requestAnimationFrame(() => nav.classList.add('ready')));
  window.addEventListener('resize', positionNavIndicator);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(positionNavIndicator);

  // press & drag across the bar, like iOS 26
  const btns = [...nav.querySelectorAll('.nav-btn')];
  const release = () => nav.classList.remove('pressed');
  let rects = [];
  nav.addEventListener('pointerdown', () => { rects = btns.map(b => b.getBoundingClientRect()); nav.classList.add('pressed'); });
  nav.addEventListener('pointermove', (e) => {
    if (!nav.classList.contains('pressed')) return;
    const i = rects.findIndex(r => e.clientX >= r.left && e.clientX < r.right);
    const hit = i >= 0 ? btns[i] : null;
    if (hit && hit.dataset.tab !== activeTab) switchTab(hit.dataset.tab);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => nav.addEventListener(t, release));
}

function renderNoteFoldersBar() {
  const bar = document.getElementById('noteFolderBar');
  if (!bar) return;
  const chips = [
    `<button class="chip ${activeNoteFolder === 'all' ? 'active' : ''}" data-nf="all">All (${state.notes.length})</button>`,
    ...state.noteFolders.map(f => {
      const cnt = state.notes.filter(n => n.folderId === f.id).length;
      return `<button class="chip ${activeNoteFolder === f.id ? 'active' : ''}" data-nf="${f.id}">
        <span class="material-symbols-rounded" style="font-size:15px">folder</span>
        ${escapeHtml(f.name)} (${cnt})
        ${activeNoteFolder === f.id ? `<span class="material-symbols-rounded" data-del-nf="${f.id}" title="Delete folder" style="font-size:18px;margin:-3px -6px -3px 2px;padding:3px;border-radius:50%;background:rgba(0,0,0,0.18)">delete</span>` : ''}
      </button>`;
    }),
    `<button class="chip add-folder" id="btnAddNoteFolder">
      <span class="material-symbols-rounded" style="font-size:16px">create_new_folder</span> Folder
    </button>`
  ];
  bar.innerHTML = chips.join('');
}

async function onFolderBarClick(e) {
  const del = e.target.closest('[data-del-nf]');
  if (del) {
    const f = state.noteFolders.find(x => x.id === del.dataset.delNf);
    if (!f) return;
    const ok = await askConfirm('Delete folder?', `"${f.name}" will be removed. Its notes are kept and move to "All".`);
    if (!ok) return;
    state.notes.forEach(n => { if (n.folderId === f.id) n.folderId = ''; });
    state.noteFolders = state.noteFolders.filter(x => x.id !== f.id);
    activeNoteFolder = 'all';
    saveState(); renderNotes();
    showToast('Folder deleted');
    return;
  }
  if (e.target.closest('#btnAddNoteFolder')) return openFolderModal('notes');
  const chip = e.target.closest('[data-nf]');
  if (chip) { activeNoteFolder = chip.dataset.nf; renderNotes(); }
}

function renderNotes() {
  renderNoteFoldersBar();
  const q = (document.getElementById('noteSearch').value || '').trim().toLowerCase();
  const grid = document.getElementById('notesGrid');
  const list = state.notes
    .filter(n => activeNoteFolder === 'all' || n.folderId === activeNoteFolder)
    .filter(n => !q || ((n.title || '') + ' ' + notePlain(n)).toLowerCase().includes(q))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  if (!list.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">${emptyIcon(q ? 'search' : 'edit_note')}${q ? 'No notes match your search.' : 'No notes here yet. Tap <strong>+</strong> to create one.'}</div>`;
    return;
  }

  grid.innerHTML = list.map(n => {
    const plain = notePlain(n);
    const dt = new Date(n.updatedAt || Date.now()).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const folder = state.noteFolders.find(f => f.id === n.folderId);
    return `
      <div class="note-card${selMode && selected.has(n.id) ? ' selected' : ''}" data-id="${n.id}">
        <div class="note-card-title">${escapeHtml(n.title || 'Untitled')}</div>
        <div class="note-card-preview">${escapeHtml(plain || 'Empty note')}</div>
        <div class="note-card-footer">
          <div class="note-card-date">${dt}</div>
          ${n.type === 'board' ? '<button class="icon-btn" data-del title="Delete whiteboard" style="width:30px;height:30px"><span class="material-symbols-rounded" style="font-size:18px;color:var(--danger)">delete</span></button>' : ''}
          ${folder && activeNoteFolder === 'all' ? `<span class="note-folder-tag">${escapeHtml(folder.name)}</span>` : ''}
        </div>
      </div>`;
  }).join('');

  refreshSel();
}

function initNoteGrid() {
  const grid = document.getElementById('notesGrid');
  let timer = null, x = 0, y = 0, longPressed = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  grid.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.note-card');
    stop(); longPressed = false;
    if (!card) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => {
      longPressed = true;
      if (navigator.vibrate) navigator.vibrate(20);
      if (!selMode) enterSelect(card.dataset.id); else toggleSel(card.dataset.id);
    }, 450);
  });
  grid.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => grid.addEventListener(t, stop));
  grid.addEventListener('contextmenu', (e) => e.preventDefault());
  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.note-card');
    if (!card) return;
    if (longPressed) { longPressed = false; return; }
    if (selMode) return toggleSel(card.dataset.id);
    if (e.target.closest('[data-del]')) NoteyBoard.remove(card.dataset.id); else openNoteEditor(card.dataset.id);
  });
}

const ENTITIES = { nbsp: ' ', lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };
const emptyIcon = (name) => `<span class="material-symbols-rounded">${name}</span>`;

// plain-text preview, cached per note version (keeps search + render cheap)
function notePlain(n) {
  if (n._pk !== n.updatedAt || n._ph !== (n.html || '').length) {
    Object.defineProperty(n, '_pt', { value: String(n.html || '').replace(/<[^>]+>/g, ' ').replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (_, k) => ENTITIES[k]).replace(/[\s\u200B]+/g, ' ').trim(), writable: true, configurable: true, enumerable: false });
    Object.defineProperty(n, '_pk', { value: n.updatedAt, writable: true, configurable: true, enumerable: false });
    Object.defineProperty(n, '_ph', { value: (n.html || '').length, writable: true, configurable: true, enumerable: false });
  }
  return n._pt;
}

// ---------- multi-select (notes + tasks) ----------
let selMode = false;
const selected = new Set();
const SEL_SELECTOR = '#notesGrid .note-card, #tasksList .task-item[data-id], #tasksList .task-tree-item[data-id], #tasksList .task-folder-block';
const selKey = (el) => el.dataset.tf || el.dataset.id;

function refreshSel() {
  document.querySelectorAll(SEL_SELECTOR).forEach(el => el.classList.toggle('selected', selMode && selected.has(selKey(el))));
  const c = document.getElementById('selCount');
  if (c) c.textContent = selected.size ? `${selected.size} selected` : 'Select items';
}
function enterSelect(id) {
  if (activeTab === 'calendar') return;
  selMode = true; selected.clear();
  if (id) selected.add(id);
  document.getElementById('app').classList.add('selecting');
  refreshSel();
}
function exitSelect() {
  if (!selMode) return;
  selMode = false; selected.clear();
  document.getElementById('app').classList.remove('selecting');
  refreshSel();
}
function toggleSel(id) {
  if (selected.has(id)) selected.delete(id); else selected.add(id);
  refreshSel();
}
function selectAllToggle() {
  const keys = [...document.querySelectorAll(SEL_SELECTOR)].filter(el => el.offsetParent !== null).map(selKey);
  const all = keys.length && keys.every(k => selected.has(k));
  selected.clear();
  if (!all) keys.forEach(k => selected.add(k));
  refreshSel();
}
async function deleteSelected() {
  const n = selected.size;
  if (!n) return showToast('Nothing selected');
  if (activeTab === 'notes') {
    const ok = await askConfirm(`Delete ${n} note${n > 1 ? 's' : ''}?`, 'They will move to Trash.');
    if (!ok) return;
    state.notes = state.notes.filter(x => !selected.has(x.id));
    saveState(); exitSelect(); renderNotes();
    showToast(`${n} note${n > 1 ? 's' : ''} deleted`);
  } else {
    const fids = state.taskFolders.filter(f => selected.has(f.id)).map(f => f.id);
    const tcount = state.tasks.filter(t => selected.has(t.id)).length;
    const parts = [];
    if (tcount) parts.push(`${tcount} task${tcount > 1 ? 's' : ''}`);
    if (fids.length) parts.push(`${fids.length} folder${fids.length > 1 ? 's' : ''}`);
    const ok = await askConfirm(`Delete ${parts.join(' and ')}?`, fids.length ? 'Tasks inside a deleted folder are kept and move out of it, unless you selected them too.' : 'This cannot be undone.');
    if (!ok) return;
    state.tasks = state.tasks.filter(t => !selected.has(t.id));
    state.tasks.forEach(t => { if (fids.includes(t.folderId)) t.folderId = ''; });
    state.taskFolders = state.taskFolders.filter(f => !fids.includes(f.id));
    saveState(); exitSelect(); renderTasks(); syncReminders();
    showToast('Deleted');
  }
}

function renderSingleTaskHtml(t, isTreeChild = false) {
  const cls = isTreeChild ? 'task-tree-item' : 'task-item';
  return `
    <div class="${cls} ${t.done ? 'done' : ''}" data-id="${t.id}">
      <button class="task-check" data-toggle="${t.id}">
        ${t.done ? '<span class="material-symbols-rounded" style="font-size:15px">check</span>' : ''}
      </button>
      <div class="task-body">
        <div class="task-title">${escapeHtml(t.title)}</div>
        <div class="task-meta">
          <span class="badge ${t.priority}">${t.priority}</span>
          ${t.date ? `<span class="meta-item${!t.done && t.date < toDateStr(new Date()) ? ' overdue' : ''}"><span class="material-symbols-rounded">event</span>${NoteySummary.when(t.date, '')}</span>` : ''}
          ${t.time ? `<span class="meta-item"><span class="material-symbols-rounded">schedule</span>${t.time}</span>` : ''}
        </div>
        ${t.sub?.length ? `<button class="sub-head" data-subopen="${t.id}" aria-expanded="${!t.subHide}">
          <span class="sub-bar"><i style="width:${100 * t.sub.filter(s => s.done).length / t.sub.length}%"></i></span>
          ${t.sub.filter(s => s.done).length} of ${t.sub.length} subtasks ${t.subHide ? '▸' : '▾'}</button>
        ${t.subHide ? '' : `<div class="sub-list">${t.sub.map((s, i) => `<button class="sub-row${s.done ? ' on' : ''}" data-sub="${i}" data-id="${t.id}"><span class="sub-dot">${s.done ? '✓' : ''}</span><span>${escapeHtml(s.t)}</span></button>`).join('')}</div>`}` : ''}
      </div>
      <button class="icon-btn" data-edit-task="${t.id}" aria-label="Edit task" style="width:30px;height:30px">
        <span class="material-symbols-rounded" style="font-size:18px;color:var(--text-muted)">edit</span>
      </button>
      <button class="icon-btn" data-del-task="${t.id}" style="width:30px;height:30px">
        <span class="material-symbols-rounded" style="font-size:18px;color:var(--text-muted)">delete</span>
      </button>
    </div>`;
}

function folderDeadlineHtml(folder, allDone) {
  if (!folder.date) return '';
  const target = new Date(`${folder.date}T${folder.time || '23:59'}`).getTime();
  if (isNaN(target)) return '';
  const now = Date.now();
  const cls = allDone ? 'done' : target < now ? 'overdue' : (target - now < 24 * 3600 * 1000 ? 'soon' : '');
  const label = NoteySummary.when(folder.date, folder.time || '', now);
  return `<div class="task-folder-deadline ${cls}"><span class="material-symbols-rounded" style="font-size:14px">${cls === 'overdue' ? 'warning' : 'schedule'}</span>${escapeHtml(label)}</div>`;
}

// Folder deadlines behave like tasks for reminders, the summary and the notification.
function deadlineItems() {
  const folderItems = state.taskFolders.filter(f => f.date).map(f => {
    const ts = state.tasks.filter(t => t.folderId === f.id);
    return { id: 'folder-' + f.id, title: f.name, date: f.date, time: f.time || '', done: ts.length > 0 && ts.every(t => t.done), priority: 'medium', folderId: '' };
  });
  return [...state.tasks, ...folderItems];
}

function renderTasks() {
  const listEl = document.getElementById('tasksList');
  const filtered = state.tasks.filter(t => {
    if (taskFilter === 'active') return !t.done;
    if (taskFilter === 'done') return t.done;
    return true;
  });

  const hasFolders = state.taskFolders.length > 0;
  document.getElementById('dragHint').style.display = state.tasks.length || hasFolders ? '' : 'none';
  if (!filtered.length && !hasFolders) {
    listEl.innerHTML = `<div class="empty-state">${emptyIcon('checklist')}No tasks here. Tap <strong>+</strong> to add one.</div>`;
    return;
  }

  const parts = [];
  const folderHtml = {};

  state.taskFolders.forEach(folder => {
    const folderTasks = filtered.filter(t => t.folderId === folder.id);
    const allFolderTasks = state.tasks.filter(t => t.folderId === folder.id);
    const doneCount = allFolderTasks.filter(t => t.done).length;
    const allDone = allFolderTasks.length > 0 && doneCount === allFolderTasks.length;
    const partial = doneCount > 0 && doneCount < allFolderTasks.length;

    folderHtml[folder.id] = (`
      <div class="task-folder-block ${folder.collapsed ? 'collapsed' : ''}" data-tf="${folder.id}">
        <div class="task-folder-header" data-toggle-collapse="${folder.id}">
          <button class="task-folder-box ${allDone ? 'all-done' : partial ? 'partial' : ''}" data-toggle-folder="${folder.id}" title="Toggle all tasks">
            ${allDone ? '<span class="material-symbols-rounded" style="font-size:16px">check</span>' : ''}
          </button>
          <div class="task-folder-titlewrap">
            <div class="task-folder-title">
              <span>${escapeHtml(folder.name)}</span>
              <span class="task-folder-count">${doneCount}/${allFolderTasks.length}</span>
            </div>
            ${folderDeadlineHtml(folder, allDone)}
          </div>
          <button class="icon-btn" data-edit-tf="${folder.id}" style="width:30px;height:30px" title="Rename / set deadline">
            <span class="material-symbols-rounded" style="font-size:18px;color:var(--text-muted)">edit</span>
          </button>
          <button class="icon-btn" data-add-tf="${folder.id}" style="width:30px;height:30px" title="Add task to this folder">
            <span class="material-symbols-rounded" style="font-size:20px;color:var(--text-muted)">add</span>
          </button>
          <button class="icon-btn" data-del-tf="${folder.id}" style="width:30px;height:30px" title="Delete folder">
            <span class="material-symbols-rounded" style="font-size:18px;color:var(--text-muted)">delete</span>
          </button>
          <span class="material-symbols-rounded" style="font-size:20px;color:var(--text-muted)">
            ${folder.collapsed ? 'expand_more' : 'expand_less'}
          </span>
        </div>
        <div class="task-folder-children">
          ${folderTasks.length
            ? folderTasks.map(t => renderSingleTaskHtml(t, true)).join('')
            : `<div class="task-tree-item" style="color:var(--text-muted);font-size:13px;padding:8px 12px">No tasks in this folder</div>`}
        </div>
      </div>
    `);
  });

  // Folders and loose tasks share one list; a folder sits right before the task it is anchored to.
  const allUngrouped = state.tasks.filter(t => !t.folderId || !state.taskFolders.some(f => f.id === t.folderId));
  const visibleSet = new Set(filtered.map(t => t.id));
  const buckets = {};
  let prevPos = 0;
  state.taskFolders.forEach(f => {
    let pos = 0;
    if (f.before === 'END') pos = allUngrouped.length;
    else if (f.before) {
      const i = allUngrouped.findIndex(t => t.id === f.before);
      pos = i >= 0 ? i : Math.min(f.slot || 0, allUngrouped.length);
    }
    pos = Math.max(pos, prevPos); prevPos = pos;
    (buckets[pos] = buckets[pos] || []).push(folderHtml[f.id]);
  });
  allUngrouped.forEach((t, i) => {
    if (buckets[i]) parts.push(...buckets[i]);
    if (visibleSet.has(t.id)) parts.push(renderSingleTaskHtml(t, false));
  });
  if (buckets[allUngrouped.length]) parts.push(...buckets[allUngrouped.length]);
  parts.push('<div id="ungroupedZone"></div>');

  listEl.innerHTML = parts.join('');
  refreshSel();

}

async function onTaskClick(e) {
  const hitEl = e.target.closest('[data-toggle],[data-del-task],[data-toggle-folder],[data-edit-tf],[data-add-tf],[data-del-tf],[data-toggle-collapse]');
  if (!hitEl) return;
  const d = hitEl.dataset;
  if (d.toggle) {
    const task = state.tasks.find(x => x.id === d.toggle);
    if (task) { task.done = !task.done; saveState(); renderTasks(); popTask(task.id); syncReminders(); }
  } else if (d.delTask) {
    state.tasks = state.tasks.filter(x => x.id !== d.delTask);
    saveState(); renderTasks(); syncReminders();
  } else if (d.toggleFolder) {
    const inside = state.tasks.filter(t => t.folderId === d.toggleFolder);
    if (!inside.length) return;
    const done = !inside.every(t => t.done);
    inside.forEach(t => { t.done = done; });
    saveState(); renderTasks(); syncReminders();
  } else if (d.editTf) openFolderModal('tasks', d.editTf);
  else if (d.addTf) openTaskModal(d.addTf);
  else if (d.delTf) {
    const folder = state.taskFolders.find(f => f.id === d.delTf);
    if (!folder) return;
    const ok = await askConfirm('Delete folder?', `"${folder.name}" will be removed. Its tasks are kept and move out of the folder.`);
    if (!ok) return;
    state.taskFolders = state.taskFolders.filter(f => f.id !== folder.id);
    state.tasks.forEach(t => { if (t.folderId === folder.id) t.folderId = ''; });
    saveState(); renderTasks(); syncReminders();
  } else {
    const folder = state.taskFolders.find(f => f.id === d.toggleCollapse);
    if (folder) { folder.collapsed = !folder.collapsed; saveState(); renderTasks(); }
  }
}

function askConfirm(title, text, okLabel = 'Delete') {
  return new Promise(resolve => {
    const m = document.getElementById('confirmModal');
    const yes = document.getElementById('confirmYes');
    const no = document.getElementById('confirmNo');
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmText').textContent = text;
    yes.textContent = okLabel;
    const done = (v) => {
      m.classList.remove('open');
      yes.onclick = no.onclick = m.onclick = null;
      resolve(v);
    };
    yes.onclick = () => done(true);
    no.onclick = () => done(false);
    m.onclick = (e) => { if (e.target === m) done(false); };
    m.classList.add('open');
  });
}

let editTaskId = null, editEventId = null, calView = 'day', calPicked = null, shownEventIds = [];
const el = (id) => document.getElementById(id);

function setModalMode(modal, title, button) {
  document.querySelector(`#${modal} .modal-title span`).textContent = title;
  document.querySelector(`#${modal} .btn-primary`).textContent = button;
}

function openTaskModal(folderId = '', task = null) {
  if (task || editTaskId) {
    el('taskTitleInput').value = task ? task.title : '';
    el('taskPriorityInput').value = task?.priority || 'medium';
    el('taskTimeInput').value = task?.time || '';
  }
  editTaskId = task ? task.id : null;
  document.getElementById('taskRepeatInput').value = task?.repeat || '';
  document.getElementById('taskSubInput').value = (task?.sub || []).map(s => s.t).join('\n');
  window.renderSubs?.();
  setModalMode('taskModal', task ? 'Edit Task' : 'New Task', task ? 'Save Changes' : 'Save Task');
  populateTaskFolderSelect();
  document.getElementById('taskFolderInput').value = folderId || '';
  document.getElementById('taskDateInput').value = task ? (task.date || '') : toDateStr(new Date());
  document.getElementById('taskModal').classList.add('open');
}

// seq = top-level order as shown on screen: [{type:'folder'|'task', id}]. Saves folder order + anchors.
function applySequence(seq) {
  const byId = new Map(state.taskFolders.map(f => [f.id, f]));
  const allUngrouped = state.tasks.filter(t => !t.folderId || !byId.has(t.folderId));
  const ordered = [];
  seq.forEach((item, i) => {
    if (item.type !== 'folder') return;
    const f = byId.get(item.id);
    if (!f) return;
    const next = seq.slice(i + 1).find(x => x.type === 'task');
    f.before = next ? next.id : 'END';
    const idx = next ? allUngrouped.findIndex(t => t.id === next.id) : -1;
    f.slot = idx >= 0 ? idx : allUngrouped.length;
    ordered.push(f);
  });
  if (ordered.length === state.taskFolders.length) state.taskFolders = ordered;
}

let justDragged = false;
function initTaskDrag() {
  const listEl = document.getElementById('tasksList');
  const scroller = document.querySelector('.view-container');
  const HOLD_MS = 1000, SLOP = 10;
  const ITEM_SEL = '.task-item[data-id], .task-tree-item[data-id]';
  const FOLDER_HEAD_SEL = '.task-folder-header';
  const topLevelEls = () => [...listEl.children].filter(c => c.matches('.task-folder-block, .task-item[data-id]'));
  const elToSeq = (c) => c.classList.contains('task-folder-block') ? { type: 'folder', id: c.dataset.tf } : { type: 'task', id: c.dataset.id };
  function resequenceTask(refId, after) {
    if (taskFilter !== 'all') return;
    const seq = topLevelEls().filter(c => c !== drag.el).map(elToSeq);
    let at = seq.length;
    if (refId) {
      at = seq.findIndex(x => x.type === 'task' && x.id === refId);
      if (at < 0) return;
      if (after) at++;
    }
    seq.splice(at, 0, { type: 'task', id: drag.id });
    applySequence(seq);
  }
  let timer = null, srcEl = null, startPt = null, lastPt = { x: 0, y: 0 }, drag = null, raf = null;

  const getPt = (e) => {
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
    return { x: t.clientX, y: t.clientY };
  };

  function cancelHold() {
    clearTimeout(timer); timer = null;
    if (srcEl) srcEl.classList.remove('hold-pending');
    srcEl = null;
  }

  function clearMarks() {
    listEl.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach(el =>
      el.classList.remove('drop-before', 'drop-after', 'drop-into'));
  }

  function beginDrag(el, p) {
    timer = null;
    el.classList.remove('hold-pending');
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.classList.remove('drag-source');
    ghost.style.width = r.width + 'px';
    ghost.style.left = r.left + 'px';
    ghost.style.top = r.top + 'px';
    document.body.appendChild(ghost);
    el.classList.add('drag-source');
    listEl.classList.add('dragging');
    const isFolder = el.classList.contains('task-folder-block');
    drag = { kind: isFolder ? 'folder' : 'task', id: isFolder ? el.dataset.tf : el.dataset.id, el, ghost, offX: p.x - r.left, offY: p.y - r.top, target: null };
    if (navigator.vibrate) navigator.vibrate(35);
    lastPt = p;
    loop();
  }

  function updateTarget(p) {
    if (!drag) return;
    drag.ghost.style.left = (p.x - drag.offX) + 'px';
    drag.ghost.style.top = (p.y - drag.offY) + 'px';
    clearMarks();
    drag.target = null;
    const under = document.elementFromPoint(p.x, p.y);
    if (!under) return;
    if (drag.kind === 'folder') {
      const els = topLevelEls().filter(c => c !== drag.el);
      if (!els.length) return;
      let el = under.closest('.task-folder-block, .task-item[data-id]');
      if (!el || !els.includes(el)) {
        el = null;
        let best = 1e9;
        els.forEach(c => {
          const r = c.getBoundingClientRect();
          const d = Math.abs(p.y - (r.top + r.height / 2));
          if (d < best) { best = d; el = c; }
        });
      }
      if (!el) return;
      const r = el.getBoundingClientRect();
      const after = p.y > r.top + r.height / 2;
      drag.target = { kind: 'folder-pos', type: el.classList.contains('task-folder-block') ? 'folder' : 'task', id: el.dataset.tf || el.dataset.id, after };
      el.classList.add(after ? 'drop-after' : 'drop-before');
      return;
    }
    const taskEl = under.closest(ITEM_SEL);
    if (taskEl) {
      if (taskEl === drag.el) return;
      const r = taskEl.getBoundingClientRect();
      const after = p.y > r.top + r.height / 2;
      drag.target = { kind: 'task', id: taskEl.dataset.id, after };
      taskEl.classList.add(after ? 'drop-after' : 'drop-before');
      return;
    }
    const folderEl = under.closest('.task-folder-block');
    if (folderEl) {
      drag.target = { kind: 'folder', id: folderEl.dataset.tf };
      folderEl.classList.add('drop-into');
      return;
    }
    const zone = under.closest('#ungroupedZone');
    if (zone) {
      drag.target = { kind: 'ungrouped' };
      zone.classList.add('drop-into');
    }
  }

  function loop() {
    if (!drag) return;
    const r = scroller.getBoundingClientRect();
    const topEdge = r.top + 80, bottomEdge = r.bottom - 150;
    let dy = 0;
    if (lastPt.y < topEdge) dy = -Math.min(18, (topEdge - lastPt.y) / 4 + 3);
    else if (lastPt.y > bottomEdge) dy = Math.min(18, (lastPt.y - bottomEdge) / 4 + 3);
    if (dy) scroller.scrollTop += dy;
    updateTarget(lastPt);
    raf = requestAnimationFrame(loop);
  }

  function commit(t) {
    if (drag.kind === 'folder') {
      const seq = topLevelEls().filter(c => c !== drag.el).map(elToSeq);
      const at = seq.findIndex(x => x.type === t.type && x.id === t.id);
      if (at < 0) return false;
      seq.splice(t.after ? at + 1 : at, 0, { type: 'folder', id: drag.id });
      applySequence(seq);
      return true;
    }
    const idx = state.tasks.findIndex(x => x.id === drag.id);
    if (idx < 0) return false;
    const [task] = state.tasks.splice(idx, 1);
    if (t.kind === 'task') {
      const ref = state.tasks.find(x => x.id === t.id);
      if (!ref) { state.tasks.splice(idx, 0, task); return false; }
      task.folderId = state.taskFolders.some(f => f.id === ref.folderId) ? ref.folderId : '';
      const ri = state.tasks.indexOf(ref);
      state.tasks.splice(t.after ? ri + 1 : ri, 0, task);
      if (!task.folderId) resequenceTask(t.id, t.after);
    } else if (t.kind === 'folder') {
      task.folderId = t.id;
      let last = -1;
      state.tasks.forEach((x, i) => { if (x.folderId === t.id) last = i; });
      if (last >= 0) state.tasks.splice(last + 1, 0, task); else state.tasks.push(task);
    } else {
      task.folderId = '';
      state.tasks.push(task);
      resequenceTask(null);
    }
    return true;
  }

  function endDrag(cancelled) {
    cancelAnimationFrame(raf);
    const d = drag; drag = null;
    d.ghost.remove();
    d.el.classList.remove('drag-source');
    listEl.classList.remove('dragging');
    clearMarks();
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 350);
    drag = d;
    let changed = false;
    if (!cancelled && d.target) changed = commit(d.target);
    drag = null;
    saveState(); renderTasks(); syncReminders();
    if (changed) showToast(d.kind === 'folder' ? 'Folder moved' : 'Task moved');
  }

  function onStart(e) {
    if (drag || selMode) return;
    if (e.type === 'mousedown' && e.button !== 0) return;
    const el = e.target.closest(ITEM_SEL) || (e.target.closest(FOLDER_HEAD_SEL) && e.target.closest('.task-folder-block'));
    if (!el || e.target.closest('button')) return;
    cancelHold();
    const p = getPt(e);
    startPt = p; lastPt = p; srcEl = el;
    el.classList.add('hold-pending');
    timer = setTimeout(() => { if (srcEl) beginDrag(srcEl, lastPt); }, HOLD_MS);
  }

  function onMove(e) {
    const p = getPt(e);
    if (drag) {
      if (e.cancelable) e.preventDefault();
      lastPt = p;
      return;
    }
    if (timer) {
      lastPt = p;
      if (Math.hypot(p.x - startPt.x, p.y - startPt.y) > SLOP) cancelHold();
    }
  }

  function onEnd(e) {
    if (drag) { if (e.cancelable) e.preventDefault(); endDrag(e.type === 'touchcancel'); return; }
    cancelHold();
  }

  listEl.addEventListener('touchstart', onStart, { passive: true });
  listEl.addEventListener('mousedown', onStart);
  listEl.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('mousemove', onMove);
  document.addEventListener('touchend', onEnd, { passive: false });
  document.addEventListener('touchcancel', onEnd);
  document.addEventListener('mouseup', onEnd);
  listEl.addEventListener('contextmenu', (e) => {
    if (e.target.closest(ITEM_SEL) || e.target.closest(FOLDER_HEAD_SEL)) e.preventDefault();
  });
  listEl.addEventListener('click', (e) => {
    if (justDragged) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  listEl.addEventListener('click', (e) => {
    if (!selMode) return;
    const el = e.target.closest('.task-item[data-id], .task-tree-item[data-id], .task-folder-block');
    if (!el) return;
    e.stopPropagation(); e.preventDefault();
    toggleSel(selKey(el));
  }, true);
}

function openFolderModal(target, folderId = null) {
  folderModalTarget = target;
  editingTaskFolderId = target === 'tasks' ? folderId : null;
  const f = editingTaskFolderId ? state.taskFolders.find(x => x.id === editingTaskFolderId) : null;
  document.getElementById('folderModalTitle').textContent = target === 'notes' ? 'New Note Folder' : (f ? 'Edit Task Folder' : 'New Task Folder');
  document.getElementById('btnSaveFolder').textContent = f ? 'Save Folder' : 'Create Folder';
  document.getElementById('folderDeadlineFields').style.display = target === 'tasks' ? 'block' : 'none';
  document.getElementById('folderDateInput').value = f ? (f.date || '') : '';
  document.getElementById('folderTimeInput').value = f ? (f.time || '') : '';
  document.getElementById('folderNameInput').value = f ? f.name : '';
  document.getElementById('folderModal').classList.add('open');
  setTimeout(() => document.getElementById('folderNameInput').focus(), 100);
}

function renderMonthYearPicker() {
  document.getElementById('pickerYearLabel').textContent = pickerYear;
  const grid = document.getElementById('pickerMonthGrid');
  const currentM = calDate.getMonth();
  const currentY = calDate.getFullYear();

  grid.innerHTML = MONTHS_SHORT.map((name, idx) => `
    <button class="month-btn ${idx === currentM && pickerYear === currentY ? 'active' : ''}" data-month="${idx}">${name}</button>
  `).join('');

}

function renderCalendar() {
  const y = calDate.getFullYear();
  const m = calDate.getMonth();
  document.getElementById('calMonthLabel').textContent = calDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const todayStr = toDateStr(new Date());

  const dows = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  let html = dows.map(d => `<div class="cal-dow">${d}</div>`).join('');
  for (let i = 0; i < firstDay; i++) html += `<div class="cal-day empty"></div>`;

  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const hasEvent = state.events.some(e => NoteySummary.occursOn(e, ds));
    const hasTask = state.tasks.some(t => t.date === ds) || state.taskFolders.some(f => f.date === ds);
    html += `
      <button class="cal-day ${ds === todayStr ? 'today' : ''} ${ds === selectedDateStr ? 'selected' : ''}" data-ds="${ds}">
        <span>${d}</span>
        <span class="cal-dots">
          ${hasEvent ? '<span class="cal-dot"></span>' : ''}
          ${hasTask ? '<span class="cal-dot" style="opacity:0.65"></span>' : ''}
        </span>
      </button>`;
  }

  const grid = document.getElementById('calGrid');
  grid.innerHTML = html;
  renderAgenda();
}

const pen = (kind, id) => `<button class="icon-btn" data-edit="${kind}" data-id="${id}" aria-label="Edit"><span class="material-symbols-rounded">edit</span></button>`;

// One pass over everything, keeping the dates that start with `prefix` (day, month or year).
function agendaRows(prefix) {
  const year = prefix.slice(0, 4), rows = [];
  const add = (date, order, time, title, sub, buttons, eventId) => {
    if (!date || !date.startsWith(prefix)) return;
    const when = calView === 'day' ? '' : new Date(date + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' }) + ' • ';
    const picking = calPicked !== null, picked = picking && calPicked.has(eventId);
    const pickAttr = picking && eventId ? `data-pick="${eventId}" role="checkbox" tabindex="0" aria-checked="${picked}"` : '';
    if (picking) buttons = eventId ? `<span class="material-symbols-rounded">${picked ? 'check_box' : 'check_box_outline_blank'}</span>` : '';
    rows.push({ date, eventId, key: date + order + (time || ''), html: `
      <div class="agenda-item ${picking && eventId ? 'pick' : ''} ${picked ? 'picked' : ''}" ${pickAttr}>
        <div ${calView === 'day' || picking ? '' : `data-go="${date}"`}>
          <strong>${title}</strong>
          <div style="font-size:12px;color:var(--text-muted)">${when}${sub}</div>
        </div>${buttons}
      </div>` });
  };
  state.events.forEach(e => {
    let date = e.date;
    if (e.repeat === 'yearly') {
      date = year + e.date.slice(4);
      if (!NoteySummary.occursOn(e, date)) date = year + '-02-28';
    }
    const meta = EVENT_TYPES[e.type] || EVENT_TYPES.event;
    add(date, 0, e.time, `${NOTEY_ICONS.svg(e.type)} ${escapeHtml(e.title)}`,
      `${meta.label}${e.born ? ' • ' + (Number(year) - e.born) + ' years' : ''} • ${NOTEY_ICONS.svg('clock')} ${e.time}${e.reminder !== 'none' ? ' • ' + NOTEY_ICONS.svg('bell') : ''}`,
      pen('event', e.id), e.id);
  });
  state.taskFolders.forEach(f => add(f.date, 1, f.time, `${NOTEY_ICONS.svg('folder')} ${escapeHtml(f.name)}`,
    `Folder deadline${f.time ? ' • ' + f.time : ''}`, pen('folder', f.id)));
  state.tasks.forEach(t => add(t.date, 2, t.time, escapeHtml(t.title),
    `Task${t.time ? ' • ' + t.time : ''} • ${t.done ? 'Done' : 'Pending'}`, pen('task', t.id)));
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}

function renderAgenda() {
  const y = calDate.getFullYear(), m = calDate.getMonth();
  const isYear = calView === 'year';
  el('calGrid').style.display = isYear ? 'none' : '';
  if (isYear) el('calMonthLabel').textContent = y;
  document.querySelectorAll('#calBar [data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === calView));
  const monthName = (i) => new Date(y, i, 1).toLocaleDateString('en-US', { month: 'long' });
  const [sy, sm, sd] = selectedDateStr.split('-').map(Number);
  el('agendaDateLabel').textContent = isYear ? `Everything in ${y}`
    : calView === 'month' ? `${monthName(m)} ${y}`
    : new Date(sy, sm - 1, sd).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const rows = agendaRows(isYear ? `${y}-` : calView === 'month' ? `${y}-${String(m + 1).padStart(2, '0')}-` : selectedDateStr);
  shownEventIds = rows.map(r => r.eventId).filter(Boolean);
  const picking = calPicked !== null;
  if (picking) calPicked = new Set(shownEventIds.filter(id => calPicked.has(id)));
  el('calSelBar').hidden = !picking;
  el('calSelect').innerHTML = NOTEY_ICONS.svg(picking ? 'close' : 'select', '18');
  el('calSelect').title = picking ? 'Cancel' : 'Select';
  el('calSelect').setAttribute('aria-label', el('calSelect').title);
  el('calSelect').classList.toggle('active', picking);
  if (picking) {
    el('calSelCount').textContent = `${calPicked.size} selected`;
    el('calSelEdit').disabled = el('calSelDelete').disabled = !calPicked.size;
  }
  let month = '';
  el('agendaList').innerHTML = rows.map(r => {
    const mm = r.date.slice(5, 7);
    const head = isYear && mm !== month ? `<h4 class="cal-group">${monthName(Number(mm) - 1)}</h4>` : '';
    month = mm;
    return head + r.html;
  }).join('') || `<div class="empty-state" style="padding:24px 0">${emptyIcon('event')}Nothing scheduled for this ${calView}.</div>`;
}

function openEventModal(ev = null) {
  if (ev || editEventId) {
    el('eventTitleInput').value = ev ? ev.title : '';
    el('eventTimeInput').value = ev?.time || '09:00';
    window.setReminder(ev ? ev.reminder : '0');
  }
  editEventId = ev ? ev.id : null;
  el('eventTypeInput').value = ev?.type || 'event';
  el('eventTypeInput').onchange = () => { el('eventTypeIcon').innerHTML = NOTEY_ICONS.svg(el('eventTypeInput').value, '18px'); };
  el('eventTypeInput').onchange();
  el('eventDateInput').value = ev ? ev.date : selectedDateStr;
  el('btnDelEvent').hidden = !ev;
  setModalMode('eventModal', ev ? 'Edit Event' : 'New Calendar Event', ev ? 'Save Changes' : 'Save Event');
  el('eventModal').classList.add('open');
}

function initCalendarClicks() {
  el('calBar').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'calToday') {
      const now = new Date();
      calDate = new Date(now.getFullYear(), now.getMonth(), 1);
      selectedDateStr = toDateStr(now);
      calView = 'day';
    } else if (b.id === 'calSelect') calPicked = calPicked ? null : new Set();
    else calView = b.dataset.view;
    renderCalendar();
  });
  document.getElementById('calGrid').addEventListener('click', (e) => {
    const day = e.target.closest('.cal-day[data-ds]');
    if (day) { calView = 'day'; selectedDateStr = day.dataset.ds; renderCalendar(); }
  });
  document.getElementById('agendaList').addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      const { edit: kind, id } = edit.dataset;
      if (kind === 'event') openEventModal(state.events.find(x => x.id === id));
      else if (kind === 'folder') openFolderModal('tasks', id);
      else { const t = state.tasks.find(x => x.id === id); openTaskModal(t.folderId, t); }
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) {
      selectedDateStr = go.dataset.go;
      const [y, m] = selectedDateStr.split('-').map(Number);
      calDate = new Date(y, m - 1, 1);
      calView = 'day';
      return renderCalendar();
    }
    const row = e.target.closest('[data-pick]');
    if (row) {
      const id = row.dataset.pick;
      if (!calPicked.delete(id)) calPicked.add(id);
      renderCalendar();
    }
  });
  el('agendaList').addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.pick) { e.preventDefault(); e.target.click(); }
  });

  const removeEvents = async (ids, question) => {
    if (!await askConfirm(question, 'They move to Trash. Repeating events are removed for every year.')) return false;
    state.events = state.events.filter(x => !ids.has(x.id));
    saveState(); syncReminders();
    return true;
  };
  el('btnDelEvent').addEventListener('click', async () => {
    const ev = state.events.find(x => x.id === editEventId);
    if (!ev || !await removeEvents(new Set([ev.id]), `Delete "${ev.title}"?`)) return;
    el('eventModal').classList.remove('open');
    renderCalendar();
  });
  el('calSelAll').addEventListener('click', () => {
    calPicked = new Set(calPicked.size === new Set(shownEventIds).size ? [] : shownEventIds);
    renderCalendar();
  });
  el('calSelDelete').addEventListener('click', async () => {
    const n = calPicked.size;
    if (!await removeEvents(calPicked, `Delete ${n} event${n > 1 ? 's' : ''}?`)) return;
    calPicked = null;
    renderCalendar();
  });
  el('calSelEdit').addEventListener('click', () => {
    const keep = '<option value="">Keep as is</option>';
    el('bulkType').innerHTML = keep + el('eventTypeInput').innerHTML.replace(/ selected(="")?/g, '');
    el('bulkReminder').innerHTML = keep + el('eventReminderInput').innerHTML.replace(/ selected(="")?/g, '').replace(/<option value="custom">[^<]*<\/option>/, '');
    el('bulkDate').value = el('bulkTime').value = '';
    el('bulkModal').classList.add('open');
  });
  el('btnSaveBulk').addEventListener('click', () => {
    const changes = {};
    for (const [key, id] of [['type', 'bulkType'], ['date', 'bulkDate'], ['time', 'bulkTime'], ['reminder', 'bulkReminder']]) {
      if (el(id).value) changes[key] = el(id).value;
    }
    if (!Object.keys(changes).length) return showToast('Nothing to change');
    state.events.forEach(ev => {
      if (!calPicked.has(ev.id)) return;
      if (changes.date && ev.born && changes.date !== ev.date) ev.born = Number(changes.date.slice(0, 4));
      Object.assign(ev, changes);
    });
    el('bulkModal').classList.remove('open');
    calPicked = null;
    saveState(); renderCalendar(); syncReminders();
  });
  document.getElementById('pickerMonthGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('.month-btn');
    if (!btn) return;
    calDate.setFullYear(pickerYear, Number(btn.dataset.month), 1);
    document.getElementById('monthYearModal').classList.remove('open');
    renderCalendar();
  });
}

function setupBirthdays() {
  const $ = (id) => document.getElementById(id);
  const body = $('noteBody'), pop = $('bdayPop'), all = $('bdayAll');
  const options = Object.entries(EVENT_TYPES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  all.innerHTML = options; all.value = 'birthday';
  let parsed = { found: [], skipped: [] };
  const squash = (s) => s.replace(/[\s\u200B•]/g, '');

  // Show the popup only while the whole note text is selected.
  document.addEventListener('selectionchange', () => {
    const sel = getSelection();
    let show = false;
    if ($('noteEditor').classList.contains('open') && sel.rangeCount && !sel.isCollapsed
        && body.contains(sel.anchorNode)) {
      parsed = NoteyBirthdays.parseLines(squash(sel.toString()).includes(squash(body.innerText)) ? body.innerText : sel.toString());
      show = parsed.found.length > 0;
    }
    pop.classList.toggle('show', show);
    if (show) pop.querySelector('span').textContent = parsed.found.length > 1 ? `Add events (${parsed.found.length})` : 'Add event';
  });

  pop.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  pop.addEventListener('click', () => {
    const guess = (n) => /birthday|b-?day|narodenin/i.test(n) ? 'birthday' : /name ?day|meniny/i.test(n) ? 'nameday'
      : /anniversary/i.test(n) ? 'anniversary' : /meeting|call/i.test(n) ? 'meeting' : /holiday|vacation/i.test(n) ? 'holiday' : 'event';
    $('bdayList').innerHTML = parsed.found.map((p, i) => `
      <div class="bday-row">
        <input type="checkbox" data-i="${i}" checked />
        <strong>${escapeHtml(p.name)}</strong>
        <small>${p.d} ${MONTHS_SHORT[p.mo - 1]}${p.y ? ' ' + p.y : ''}${p.time ? ' ' + p.time : ''}</small>
        <select data-type="${i}">${options}</select>
      </div>`).join('');
    $('bdayList').querySelectorAll('select').forEach(s => { s.value = guess(parsed.found[s.dataset.type].name); });
    all.value = '';
    $('bdaySkipped').textContent = parsed.skipped.length ? 'Not recognised: ' + parsed.skipped.join(' | ') : '';
    body.blur(); getSelection().removeAllRanges(); pop.classList.remove('show');
    $('bdayModal').classList.add('open');
  });

  all.addEventListener('change', () => $('bdayList').querySelectorAll('select').forEach(s => { s.value = all.value; }));

  $('bdaySave').addEventListener('click', () => {
    const picked = [...$('bdayList').querySelectorAll('input:checked')];
    if (!picked.length) return showToast('Tick at least one name');
    let added = 0;
    picked.forEach(box => {
      const i = box.dataset.i, p = parsed.found[i];
      const type = $('bdayList').querySelector(`[data-type="${i}"]`).value;
      const yearly = ['birthday', 'nameday', 'anniversary', 'holiday'].includes(type);
      const now = new Date();
      let year = yearly && p.y ? p.y : now.getFullYear();
      // One-off events without a year go to the next time that date comes.
      if (!yearly) year = p.y || (new Date(year, p.mo - 1, p.d + 1) <= now ? year + 1 : year);
      const two = (n) => String(n).padStart(2, '0');
      const date = `${year}-${two(p.mo)}-${two(p.d)}`;
      if (state.events.some(e => e.type === type && e.title === p.name && e.date.slice(5) === date.slice(5))) return;
      state.events.push({
        id: 'e' + Date.now() + '-' + i, type, title: p.name, date, time: p.time || '09:00', reminder: '0',
        repeat: yearly ? 'yearly' : '', born: (type === 'birthday' || type === 'anniversary') ? p.y : null
      });
      added++;
    });
    $('bdayModal').classList.remove('open');
    saveState(); renderCalendar(); syncReminders();
    showToast(added ? `Added ${added} to calendar` : 'Already in your calendar');
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));
}

function populateNoteFolderSelect(selectedId = '') {
  const sel = document.getElementById('noteFolderSelect');
  sel.innerHTML = [
    `<option value="">No folder</option>`,
    ...state.noteFolders.map(f => `<option value="${f.id}">${escapeHtml(f.name)}</option>`)
  ].join('');
  sel.value = selectedId || '';
}

function populateTaskFolderSelect() {
  const sel = document.getElementById('taskFolderInput');
  sel.innerHTML = [
    `<option value="">No folder</option>`,
    ...state.taskFolders.map(f => `<option value="${f.id}">${escapeHtml(f.name)}</option>`)
  ].join('');
}

function openNoteEditor(id = null) {
  const existing = state.notes.find(n => n.id === id);
  if (existing && existing.type === 'board') { NoteyBoard.open(id); return; }
  editingNoteId = id;
  document.getElementById('noteTitleInput').value = existing ? existing.title : '';
  document.getElementById('noteBody').innerHTML = existing ? existing.html : '';
  const defaultFolder = existing ? (existing.folderId || '') : (activeNoteFolder !== 'all' ? activeNoteFolder : '');
  populateNoteFolderSelect(defaultFolder);
  currentImages = existing && Array.isArray(existing.images) ? cloneObj(existing.images) : [];
  selectedImgId = null;
  updateNoteMeta();
  document.getElementById('bulletTray').classList.remove('open');
  document.getElementById('textTray').classList.remove('open');
  document.getElementById('imgControls').classList.remove('open');
  document.getElementById('noteEditor').classList.add('open');
  renderFreeImages();
  updateKeyboardOffset();
}

function saveCurrentNote() {
  const title = document.getElementById('noteTitleInput').value.trim();
  const html = document.getElementById('noteBody').innerHTML;
  const folderId = document.getElementById('noteFolderSelect').value || '';
  const plain = html.replace(/<[^>]+>/g, '').trim();
  if (!title && !plain && currentImages.length === 0) {
    if (editingNoteId) {
      state.notes = state.notes.filter(n => n.id !== editingNoteId);
      saveState();
    }
    return;
  }
  if (editingNoteId) {
    const n = state.notes.find(x => x.id === editingNoteId);
    if (n && (n.title !== title || n.html !== html || (n.folderId || '') !== folderId || JSON.stringify(n.images || []) !== JSON.stringify(currentImages))) { n.title = title; n.html = html; n.folderId = folderId; n.images = cloneObj(currentImages); n.updatedAt = Date.now(); }
    else return;
  } else {
    const id = 'n' + Date.now();
    editingNoteId = id;
    state.notes.unshift({ id, title, html, folderId, images: cloneObj(currentImages), updatedAt: Date.now() });
  }
  saveState();
  renderNotes();
}

function closeNoteEditor() {
  stopVoice();
  saveCurrentNote();
  document.getElementById('noteEditor').classList.remove('open');
  document.getElementById('imgControls').classList.remove('open');
  document.documentElement.style.setProperty('--kb-offset', '0px'); lastKb = 0;
}

let metaRaf = 0;
function updateNoteMeta() {
  if (!metaRaf) metaRaf = requestAnimationFrame(writeNoteMeta);
}
function writeNoteMeta() {
  metaRaf = 0;
  const text = document.getElementById('noteBody').innerText || '';
  const chars = text.replace(/\u200B/g, '').length;
  const nowStr = new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  document.getElementById('noteMeta').textContent = `${nowStr} | ${chars} characters`;
}

const imgMode = (img) => (img.mode === 'side' || img.avoid ? 'side' : 'free');

function syncWrapButton() {
  const btn = document.getElementById('imgWrap');
  const img = currentImages.find(i => i.id === selectedImgId);
  if (btn) btn.classList.toggle('active', !!(img && imgMode(img) === 'side'));
}

// notes saved with the removed "both sides" mode: drop its invisible spots and treat the image as free
function stripLegacySlots() {
  document.querySelectorAll('#noteBody .img-slot').forEach(el => el.remove());
  currentImages.forEach(i => { if (i.mode === 'inline') { i.mode = 'free'; i.avoid = false; } });
}

// "Text stays beside the image": invisible floats in front of the text push it out of the image's way.
function updateWrapFloats() {
  const layer = document.getElementById('wrapLayer');
  const canvas = document.getElementById('noteCanvas');
  if (!layer || !canvas) return;
  layer.innerHTML = '';
  const W = canvas.clientWidth;
  if (!W) return;
  const GAP = 12, GAP_B = 8;
  const boxes = [];
  canvas.querySelectorAll('.free-img-wrap').forEach(w => {
    const img = w._img;
    if (!img || imgMode(img) !== 'side' || !w.offsetHeight) return;
    const left = (img.x + w.offsetWidth / 2) < W / 2;
    boxes.push({
      side: left ? 'left' : 'right',
      top: img.y,
      bottom: img.y + w.offsetHeight + GAP_B,
      width: Math.min(W, left ? img.x + w.offsetWidth + GAP : (W - img.x) + GAP)
    });
  });
  const merged = [];
  ['left', 'right'].forEach(side => {
    const list = boxes.filter(b => b.side === side).sort((x, y) => x.top - y.top);
    list.forEach(b => {
      const last = merged.filter(m => m.side === side).pop();
      if (last && b.top <= last.bottom) { last.bottom = Math.max(last.bottom, b.bottom); last.width = Math.max(last.width, b.width); }
      else merged.push({ ...b });
    });
  });
  merged.sort((x, y) => x.top - y.top).forEach(m => {
    const f = document.createElement('div');
    f.className = 'wrap-float';
    f.style.cssText = `float:${m.side};width:${m.width}px;height:${m.bottom - m.top}px;margin-top:${m.top}px;`;
    layer.appendChild(f);
  });
}

// Photos are stored inside the note, so keep them small (a raw phone photo can fill the whole storage).
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/webp', 0.82);
}

function renderFreeImages() {
  const canvas = document.getElementById('noteCanvas');
  canvas.querySelectorAll('.free-img-wrap').forEach(el => el.remove());
  stripLegacySlots();

  currentImages.forEach(imgData => {
    const wrap = document.createElement('div');
    wrap.className = 'free-img-wrap' + (imgData.id === selectedImgId ? ' selected' : '');
    wrap.style.left = imgData.x + 'px';
    wrap.style.top = imgData.y + 'px';
    wrap.style.width = imgData.w + 'px';
    wrap.style.zIndex = imgData.z || 5;
    wrap.innerHTML = `<img src="${imgData.src}" alt="" /><span class="img-handle" title="Drag to resize"></span>`;
    wrap._img = imgData;

    const scroller = document.getElementById('editorScroll');
    let startX, startY, origX, origY, startScroll = 0, lastX = 0, lastY = 0, dragging = false, raf = null, frozenH = null;
    const apply = () => {
      imgData.x = origX + (lastX - startX);
      imgData.y = origY + (lastY - startY) + (scroller.scrollTop - startScroll);
      clampImage(imgData, wrap, frozenH);
      updateWrapFloats();
    };
    // scroll the note while dragging near its top / bottom edge (long notes)
    const loop = () => {
      if (!dragging) return;
      const r = scroller.getBoundingClientRect();
      let dy = 0;
      if (lastY > r.bottom - 56) dy = Math.min(16, (lastY - (r.bottom - 56)) / 4 + 2);
      else if (lastY < r.top + 56) dy = -Math.min(16, ((r.top + 56) - lastY) / 4 + 2);
      if (dy) { scroller.scrollTop += dy; apply(); }
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      if (!dragging) return;
      dragging = false; frozenH = null; cancelAnimationFrame(raf);
      fitCanvasToImages(); updateWrapFloats();
    };
    wrap.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      selectedImgId = imgData.id;
      document.querySelectorAll('.free-img-wrap').forEach(el => el.classList.remove('selected'));
      wrap.classList.add('selected');
      document.getElementById('imgControls').classList.add('open');
      document.getElementById('imgSizeRange').value = imgData.w;
      syncWrapButton();
      dragging = true;
      // the bottom limit is frozen for the drag so wrapped text can't make the page grow under your finger
      frozenH = canvas.clientHeight;
      startX = lastX = e.clientX; startY = lastY = e.clientY;
      origX = imgData.x; origY = imgData.y; startScroll = scroller.scrollTop;
      wrap.setPointerCapture(e.pointerId);
      cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      lastX = e.clientX; lastY = e.clientY;
      apply();
    });
    wrap.addEventListener('pointerup', stop);
    wrap.addEventListener('pointercancel', stop);

    // ---- corner dot: drag to scale (bottom-left corner stays put) ----
    const handle = wrap.querySelector('.img-handle');
    let hd = null;
    handle.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      hd = { sx: e.clientX, sy: e.clientY, w: wrap.offsetWidth, h: wrap.offsetHeight, x: imgData.x, bottom: imgData.y + wrap.offsetHeight };
      wrap.classList.add('scaling');
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!hd) return;
      const W = canvas.clientWidth;
      const ratio = hd.h / hd.w;
      const dx = e.clientX - hd.sx, dy = e.clientY - hd.sy;
      let nw = hd.w + (dx + (-dy) / ratio) / 2;
      nw = Math.min(nw, W - hd.x, hd.bottom / ratio);
      nw = Math.max(40, nw);
      imgData.w = Math.round(nw);
      wrap.style.width = imgData.w + 'px';
      imgData.x = hd.x;
      imgData.y = Math.max(0, hd.bottom - wrap.offsetHeight);
      wrap.style.left = imgData.x + 'px';
      wrap.style.top = imgData.y + 'px';
      document.getElementById('imgSizeRange').value = imgData.w;
      updateWrapFloats();
    });
    const endScale = () => {
      if (!hd) return;
      hd = null; wrap.classList.remove('scaling');
      fitCanvasToImages(); clampImage(imgData, wrap); updateWrapFloats();
    };
    handle.addEventListener('pointerup', endScale);
    handle.addEventListener('pointercancel', endScale);

    const im = wrap.querySelector('img');
    im.addEventListener('load', () => { fitCanvasToImages(); clampImage(imgData, wrap); updateWrapFloats(); });

    canvas.appendChild(wrap);
    fitCanvasToImages();
    clampImage(imgData, wrap);
  });
  updateWrapFloats();
  syncWrapButton();
}

// Keep every image fully inside the note: left, right and bottom edges all stop at the border.
function clampImage(imgData, wrap, frozenH = null) {
  const canvas = document.getElementById('noteCanvas');
  if (!canvas || !wrap) return;
  // editor hidden (or image not measured yet): never touch the saved position
  if (!canvas.clientWidth || !wrap.offsetWidth || !wrap.offsetHeight) return;
  const H = frozenH || canvas.clientHeight;
  const padB = imgMode(imgData) === 'side' ? 8 : 0;
  const maxX = Math.max(0, canvas.clientWidth - wrap.offsetWidth);
  const maxY = Math.max(0, H - wrap.offsetHeight - padB);
  imgData.x = Math.min(Math.max(0, imgData.x), maxX);
  imgData.y = Math.min(Math.max(0, imgData.y), maxY);
  wrap.style.left = imgData.x + 'px';
  wrap.style.top = imgData.y + 'px';
}

// Canvas never shrinks below the lowest image, so images are never pushed or cut off.
function fitCanvasToImages() {
  const canvas = document.getElementById('noteCanvas');
  if (!canvas) return;
  if (!canvas.clientWidth) return;
  let need = 0;
  canvas.querySelectorAll('.free-img-wrap').forEach(w => { need = Math.max(need, w.offsetTop + w.offsetHeight); });
  canvas.style.minHeight = need ? need + 'px' : '';
}

function clampAllImages() {
  document.querySelectorAll('.free-img-wrap').forEach(w => { if (w._img) clampImage(w._img, w); });
}

function insertCheckRow(text = '') {
  const body = document.getElementById('noteBody');
  const row = document.createElement('div');
  row.className = 'note-check-row';
  row.innerHTML = `<span class="note-check-box" contenteditable="false"></span><span class="note-row-text">${escapeHtml(text)}</span>`;
  body.appendChild(row);
  placeCaretAtEnd(row.querySelector('.note-row-text'));
  updateNoteMeta();
}

function insertBulletRow(marker = currentBullet, text = '') {
  const body = document.getElementById('noteBody');
  const row = document.createElement('div');
  row.className = 'note-bullet-row';
  row.dataset.marker = marker;
  row.innerHTML = `<span class="note-bullet-marker" contenteditable="false">${marker}</span><span class="note-row-text">${escapeHtml(text)}</span>`;
  body.appendChild(row);
  placeCaretAtEnd(row.querySelector('.note-row-text'));
  updateNoteMeta();
}

function placeCaretAtEnd(el) {
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function escapeHighlightAtCaret() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  let node = range.startContainer;
  const hlSpan = node.nodeType === 1 ? node.closest?.('span.notey-hl') : node.parentElement?.closest('span.notey-hl');
  if (hlSpan && hlSpan.parentNode) {
    const anchor = document.createTextNode('\u200B');
    hlSpan.parentNode.insertBefore(anchor, hlSpan.nextSibling);
    const newRange = document.createRange();
    newRange.setStart(anchor, 1);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }
}

function cleanFillers(text) {
  return text
    .replace(/\b(um+|uh+|hm+|hmm+|er+|ah+|ehm+|you know|like,)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function startVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { showToast('Voice typing not supported in this browser'); return; }
  if (isListening) { stopVoice(); return; }
  recognition = new SR();
  recognition.lang = voiceLang;
  recognition.continuous = true;
  recognition.interimResults = false;
  recognition.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) {
        const cleaned = cleanFillers(e.results[i][0].transcript);
        if (cleaned) {
          document.execCommand('insertText', false, cleaned + ' ');
          updateNoteMeta();
        }
      }
    }
  };
  recognition.onend = () => { if (isListening) { try { recognition.start(); } catch {} } };
  recognition.onerror = () => stopVoice();
  isListening = true;
  document.getElementById('voiceBanner').classList.add('open');
  document.getElementById('tbVoice').classList.add('active');
  try { recognition.start(); } catch {}
}

function stopVoice() {
  isListening = false;
  if (recognition) { try { recognition.stop(); } catch {} recognition = null; }
  document.getElementById('voiceBanner').classList.remove('open');
  document.getElementById('tbVoice').classList.remove('active');
}

document.addEventListener('DOMContentLoaded', () => {
  try { applyTheme(); } catch (e) { console.error(e); }
  initNoteGrid(); initCalendarClicks();
  document.getElementById('noteFolderBar').addEventListener('click', onFolderBarClick);

  try { renderNotes(); } catch (e) { console.error(e); }
  try { syncReminders(); } catch (e) { console.error(e); }
  try { pullPending(); syncBackgroundRefresh(); } catch (e) { console.error(e); }

  setInterval(() => {
    try { checkReminders(); syncReminders(); } catch {}
  }, 15000);

  // Android can kill a backgrounded app at any time: keep the open note safe.
  const autosave = () => {
    if (!document.getElementById('noteEditor').classList.contains('open')) return;
    const has = document.getElementById('noteTitleInput').value.trim() || document.getElementById('noteBody').textContent.trim() || currentImages.length;
    if (has) saveCurrentNote();
  };
  window.addEventListener('pagehide', autosave);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) autosave();
    if (!document.hidden) {
      try { pullPending(); checkReminders(); syncToSW(true); } catch {}
    } else {
      try { syncToSW(true); } catch {}   // leaving the app: make sure the pinned notification is fresh
    }
  });

  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  try { initGlassNav(); } catch (e) { console.error(e); }

  initTaskDrag();   // first, so its capture handlers can block clicks after a drag or while selecting
  document.getElementById('tasksList').addEventListener('click', onTaskClick);

  document.getElementById('fabAdd').addEventListener('click', () => {
    if (activeTab === 'notes') NoteyBoard.choose();
    else if (activeTab === 'tasks') {
      openTaskModal('');
    } else {
      openEventModal();
    }
  });

  let searchT = 0;
  document.getElementById('noteSearch').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(renderNotes, 120); });

  document.getElementById('btnSelect').addEventListener('click', () => enterSelect(null));
  document.getElementById('selClose').addEventListener('click', exitSelect);
  document.getElementById('selAll').addEventListener('click', selectAllToggle);
  document.getElementById('selDelete').addEventListener('click', deleteSelected);
  document.getElementById('btnSelect').style.display = activeTab === 'calendar' ? 'none' : '';

  el('accentCustom').addEventListener('input', (e) => {
    state.settings.accent = 'custom';
    state.settings.accentCustom = e.target.value;
    applyTheme();
  });
  el('accentCustom').addEventListener('change', () => saveState());

  el('btnUpdate').addEventListener('click', async () => {
    const btn = el('btnUpdate');
    const done = (msg) => { btn.disabled = false; btn.textContent = 'Check for updates'; if (msg) showToast(msg); };
    if (updateReady) return location.reload();
    btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const reg = swRegistration || await navigator.serviceWorker.getRegistration();
      if (!reg) return done('Updates are not available here');
      await reg.update();
      const w = reg.installing || reg.waiting;
      if (!w) return updateReady ? location.reload() : done('You have the latest version');
      btn.textContent = 'Updating…';
      const check = () => {
        if (w.state === 'activated') location.reload();
        else if (w.state === 'redundant') done('Update failed. Try again.');
      };
      w.addEventListener('statechange', check);
      check();
    } catch { done('Could not check. Are you online?'); }
  });

  document.getElementById('setLive').addEventListener('change', (e) => {
    state.settings.live = e.target.checked; saveState(); applyTheme();
  });

  document.getElementById('btnAddTaskFolder').addEventListener('click', () => openFolderModal('tasks'));
  document.getElementById('btnClearFolderDeadline').addEventListener('click', () => {
    document.getElementById('folderDateInput').value = '';
    document.getElementById('folderTimeInput').value = '';
  });

  document.getElementById('btnSaveFolder').addEventListener('click', () => {
    const name = document.getElementById('folderNameInput').value.trim();
    if (!name) return showToast('Enter a folder name');
    if (folderModalTarget === 'notes') {
      const id = 'nf' + Date.now();
      state.noteFolders.push({ id, name });
      activeNoteFolder = id;
      saveState(); renderNotes();
    } else {
      const date = document.getElementById('folderDateInput').value || '';
      const time = date ? (document.getElementById('folderTimeInput').value || '') : '';
      if (editingTaskFolderId) {
        const f = state.taskFolders.find(x => x.id === editingTaskFolderId);
        if (f) { f.name = name; f.date = date; f.time = time; }
      } else {
        state.taskFolders.push({ id: 'tf' + Date.now(), name, collapsed: false, date, time });
      }
      editingTaskFolderId = null;
      saveState(); renderTasks(); renderCalendar(); syncReminders();
    }
    document.getElementById('folderModal').classList.remove('open');
  });

  document.querySelectorAll('#taskFilters .chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#taskFilters .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      taskFilter = chip.dataset.filter;
      renderTasks();
    });
  });

  document.getElementById('btnSaveTask').addEventListener('click', () => {
    const title = document.getElementById('taskTitleInput').value.trim();
    if (!title) return showToast('Enter a task title');
    const data = {
      title,
      folderId: document.getElementById('taskFolderInput').value || '',
      priority: document.getElementById('taskPriorityInput').value,
      date: document.getElementById('taskDateInput').value,
      time: document.getElementById('taskTimeInput').value,
      repeat: document.getElementById('taskRepeatInput').value
    };
    const oldSubs = [...(state.tasks.find(x => x.id === editTaskId)?.sub || [])];
    data.sub = document.getElementById('taskSubInput').value.split('\n').map(s => s.trim()).filter(Boolean).map(t => {
      const i = oldSubs.findIndex(s => s.t === t);
      return { t, done: i >= 0 && oldSubs.splice(i, 1)[0].done };
    });
    if (data.repeat && !data.date) data.date = new Date().toLocaleDateString('sv');
    if (data.date !== state.tasks.find(x => x.id === editTaskId)?.date) data.repeatDay = 0;
    const old = state.tasks.find(x => x.id === editTaskId);
    if (old) Object.assign(old, data);
    else state.tasks.unshift({ id: 't' + Date.now(), ...data, done: false });
    document.getElementById('taskTitleInput').value = '';
    document.getElementById('taskModal').classList.remove('open');
    saveState(); renderTasks(); renderCalendar(); syncReminders();
  });

  document.getElementById('calPrev').addEventListener('click', () => { calDate = new Date(calDate.getFullYear(), calDate.getMonth() - (calView === 'year' ? 12 : 1), 1); renderCalendar(); });
  document.getElementById('calNext').addEventListener('click', () => { calDate = new Date(calDate.getFullYear(), calDate.getMonth() + (calView === 'year' ? 12 : 1), 1); renderCalendar(); });

  document.getElementById('calMonthBtn').addEventListener('click', () => {
    pickerYear = calDate.getFullYear();
    renderMonthYearPicker();
    document.getElementById('monthYearModal').classList.add('open');
  });
  document.getElementById('pickerYearPrev').addEventListener('click', () => { pickerYear--; renderMonthYearPicker(); });
  document.getElementById('pickerYearNext').addEventListener('click', () => { pickerYear++; renderMonthYearPicker(); });

  document.getElementById('btnSaveEvent').addEventListener('click', () => {
    const title = document.getElementById('eventTitleInput').value.trim();
    const date = document.getElementById('eventDateInput').value;
    const type = document.getElementById('eventTypeInput').value;
    if (!title || !date) return showToast('Enter event title and date');
    const old = state.events.find(x => x.id === editEventId);
    const data = {
      type,
      title,
      date,
      time: document.getElementById('eventTimeInput').value || '09:00',
      reminder: document.getElementById('eventReminderInput').value || old?.reminder || 'none'
    };
    if (old) {
      if (old.born && date !== old.date) data.born = Number(date.slice(0, 4));
      Object.assign(old, data);
    } else state.events.push({ id: 'e' + Date.now(), ...data });
    document.getElementById('eventTitleInput').value = '';
    document.getElementById('eventModal').classList.remove('open');
    saveState(); renderCalendar(); syncReminders();
  });

  setupBirthdays();

  document.getElementById('btnSettings').addEventListener('click', () => {
    document.getElementById('settingsModal').classList.add('open');
  });
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.remove('open'));
  });
  document.querySelectorAll('.overlay').forEach(ov => {
    ov.addEventListener('click', (e) => { if (e.target === ov) ov.classList.remove('open'); });
  });

  document.getElementById('setDarkMode').addEventListener('change', (e) => {
    state.settings.dark = e.target.checked; saveState(); applyTheme();
  });
  document.querySelectorAll('#accentDots .accent-dot').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.accent === 'custom') document.getElementById('accentCustom').click();
      state.settings.accent = btn.dataset.accent; saveState(); applyTheme();
    });
  });
  document.getElementById('setNotifications').addEventListener('change', async (e) => {
    if (e.target.checked) {
      const ok = await ensureNotifPermission();
      if (!ok) { e.target.checked = false; return; }
    }
    state.settings.notifications = e.target.checked; saveState();
    syncToSW(true); syncBackgroundRefresh();
  });

  document.getElementById('setPinned').addEventListener('change', async (e) => {
    if (e.target.checked) {
      const ok = await ensureNotifPermission();
      if (!ok) { e.target.checked = false; return; }
    }
    state.settings.pinned = e.target.checked; saveState();
    syncToSW(true, true); syncBackgroundRefresh();
  });

  document.getElementById('edBack').addEventListener('click', closeNoteEditor);
  document.getElementById('edSave').addEventListener('click', () => { saveCurrentNote(); showToast('Note saved'); });
  document.getElementById('edUndo').addEventListener('click', () => document.execCommand('undo'));
  document.getElementById('edRedo').addEventListener('click', () => document.execCommand('redo'));
  document.getElementById('edDelete').addEventListener('click', () => {
    if (editingNoteId) { state.notes = state.notes.filter(n => n.id !== editingNoteId); saveState(); }
    editingNoteId = null;
    document.getElementById('noteEditor').classList.remove('open');
    document.documentElement.style.setProperty('--kb-offset', '0px'); lastKb = 0;
    renderNotes();
  });

  const noteBody = document.getElementById('noteBody');
  noteBody.addEventListener('input', updateNoteMeta);
  noteBody.addEventListener('click', (e) => {
    if (e.target.classList.contains('note-check-box')) {
      e.target.closest('.note-check-row').classList.toggle('checked');
    }
    document.getElementById('imgControls').classList.remove('open');
    selectedImgId = null;
    document.querySelectorAll('.free-img-wrap').forEach(el => el.classList.remove('selected'));
  });

  // tapping the empty page below the text puts the cursor back in the note
  document.getElementById('noteCanvas').addEventListener('click', (e) => {
    if (e.target.id !== 'noteCanvas') return;
    document.getElementById('imgControls').classList.remove('open');
    selectedImgId = null;
    document.querySelectorAll('.free-img-wrap').forEach(el => el.classList.remove('selected'));
    placeCaretAtEnd(document.getElementById('noteBody'));
  });

  noteBody.addEventListener('beforeinput', (e) => {
    if (hlActive && e.inputType === 'insertText' && e.data) {
      e.preventDefault();
      const span = document.createElement('span');
      span.className = 'notey-hl';
      span.style.backgroundColor = hlColor;
      span.style.color = getContrastColor(hlColor);
      span.textContent = e.data;
      const sel = window.getSelection();
      if (sel.rangeCount) {
        const r = sel.getRangeAt(0);
        r.deleteContents();
        r.insertNode(span);
        r.setStartAfter(span);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      updateNoteMeta();
    }
  });

  noteBody.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
    const checkRow = el?.closest('.note-check-row');
    const bulletRow = el?.closest('.note-bullet-row');

    if (checkRow) {
      e.preventDefault();
      const txt = checkRow.querySelector('.note-row-text').innerText.replace(/\u200B/g, '').trim();
      if (!txt) { checkRow.remove(); document.execCommand('insertParagraph'); }
      else insertCheckRow('');
    } else if (bulletRow) {
      e.preventDefault();
      const txt = bulletRow.querySelector('.note-row-text').innerText.replace(/\u200B/g, '').trim();
      if (!txt) { bulletRow.remove(); document.execCommand('insertParagraph'); }
      else {
        const marker = bulletRow.dataset.marker === '1.' ? '1.' : (bulletRow.dataset.marker || currentBullet);
        insertBulletRow(marker, '');
      }
    }
  });

  document.getElementById('tbVoice').addEventListener('click', startVoice);
  document.getElementById('btnVoiceStop').addEventListener('click', stopVoice);
  document.getElementById('btnVoiceLang').addEventListener('click', () => {
    voiceLang = voiceLang === 'en-US' ? 'sk-SK' : 'en-US';
    document.getElementById('voiceLangLabel').textContent = voiceLang === 'en-US' ? 'EN' : 'SK';
    if (isListening) { stopVoice(); startVoice(); }
  });

  document.getElementById('tbImage').addEventListener('click', () => document.getElementById('imageFileInput').click());
  document.getElementById('imageFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const src = await shrinkImage(file);
      currentImages.push({ id: 'img' + Date.now(), src, x: 20, y: 120, w: 180, z: 5 + currentImages.length });
      renderFreeImages();
    } catch { showToast('Could not add that image'); }
  });

  window.addEventListener('resize', () => { fitCanvasToImages(); clampAllImages(); updateWrapFloats(); });
  document.getElementById('imgSizeRange').addEventListener('input', (e) => {
    const img = currentImages.find(i => i.id === selectedImgId);
    if (!img) return;
    img.w = Number(e.target.value);
    const wrap = [...document.querySelectorAll('.free-img-wrap')].find(w => w._img === img);
    if (!wrap) return;
    wrap.style.width = img.w + 'px';
    fitCanvasToImages(); clampImage(img, wrap); updateWrapFloats();
  });
  document.getElementById('imgWrap').addEventListener('click', () => {
    const img = currentImages.find(i => i.id === selectedImgId);
    if (!img) return;
    const side = imgMode(img) !== 'side';
    img.mode = side ? 'side' : 'free';
    img.avoid = side;
    renderFreeImages();
    showToast(side ? 'Text now stays beside this image' : 'Text can go under this image');
  });
  document.getElementById('imgFront').addEventListener('click', () => {
    const img = currentImages.find(i => i.id === selectedImgId);
    if (img) { img.z = Math.max(5, ...currentImages.map(i => i.z || 5)) + 1; renderFreeImages(); }
  });
  document.getElementById('imgRemove').addEventListener('click', () => {
    currentImages = currentImages.filter(i => i.id !== selectedImgId);
    selectedImgId = null;
    document.getElementById('imgControls').classList.remove('open');
    renderFreeImages();
  });

  document.getElementById('tbCheck').addEventListener('click', () => insertCheckRow(''));
  document.getElementById('tbBullet').addEventListener('click', () => {
    document.getElementById('textTray').classList.remove('open');
    document.getElementById('bulletTray').classList.toggle('open');
  });
  document.getElementById('tbText').addEventListener('click', () => {
    document.getElementById('bulletTray').classList.remove('open');
    document.getElementById('textTray').classList.toggle('open');
  });

  document.querySelectorAll('#bulletTray [data-bullet]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentBullet = btn.dataset.bullet;
      insertBulletRow(currentBullet, '');
    });
  });

  document.querySelectorAll('#textTray [data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.execCommand(btn.dataset.cmd, false, null);
      noteBody.focus();
    });
  });
  document.getElementById('btnClearFmt').addEventListener('click', () => {
    document.execCommand('removeFormat', false, null);
    hlActive = false;
    document.getElementById('btnHlToggle').classList.remove('on');
    document.getElementById('btnHlToggle').textContent = 'HL: OFF';
    escapeHighlightAtCaret();
  });

  const hlToggleBtn = document.getElementById('btnHlToggle');
  hlToggleBtn.addEventListener('click', () => {
    hlActive = !hlActive;
    hlToggleBtn.classList.toggle('on', hlActive);
    hlToggleBtn.textContent = hlActive ? 'HL: ON' : 'HL: OFF';
    if (!hlActive) escapeHighlightAtCaret();
    noteBody.focus();
  });

  document.querySelectorAll('#textTray [data-hl]').forEach(sw => {
    sw.addEventListener('click', () => {
      hlColor = sw.dataset.hl;
      hlActive = true;
      hlToggleBtn.classList.add('on');
      hlToggleBtn.textContent = 'HL: ON';
      document.querySelectorAll('#textTray [data-hl]').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
      applyHighlightToSelection(hlColor);
    });
  });

  document.getElementById('btnHlCustom').addEventListener('click', () => document.getElementById('hlColorInput').click());
  document.getElementById('hlColorInput').addEventListener('input', (e) => {
    hlColor = e.target.value;
    hlActive = true;
    hlToggleBtn.classList.add('on');
    hlToggleBtn.textContent = 'HL: ON';
    document.getElementById('btnHlCustom').style.color = hlColor;
    applyHighlightToSelection(hlColor);
  });

  document.getElementById('btnHlNone').addEventListener('click', () => {
    hlActive = false;
    hlToggleBtn.classList.remove('on');
    hlToggleBtn.textContent = 'HL: OFF';
    escapeHighlightAtCaret();
    noteBody.focus();
  });

  function applyHighlightToSelection(color) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const span = document.createElement('span');
    span.className = 'notey-hl';
    span.style.backgroundColor = color;
    span.style.color = getContrastColor(color);
    try {
      span.appendChild(range.extractContents());
      range.insertNode(span);
      sel.removeAllRanges();
    } catch {}
  }

  document.querySelectorAll('#textTray [data-fg]').forEach(sw => {
    sw.addEventListener('click', () => {
      document.execCommand('foreColor', false, sw.dataset.fg);
      noteBody.focus();
    });
  });
  document.getElementById('btnFgCustom').addEventListener('click', () => document.getElementById('fgColorInput').click());
  document.getElementById('fgColorInput').addEventListener('input', (e) => {
    document.getElementById('btnFgCustom').style.color = e.target.value;
    document.execCommand('foreColor', false, e.target.value);
  });
  document.getElementById('btnFgReset').addEventListener('click', () => {
    document.execCommand('foreColor', false, state.settings.dark ? '#f5f5f7' : '#111114');
  });
});
