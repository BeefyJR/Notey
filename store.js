/* Saved data lives in IndexedDB (far more room than localStorage), with a copy in memory so the
   rest of the app can read and write it directly. Loads the data first, then starts the app. */
(() => {
  const KEYS = ['notey_state_v1', 'notey_trash'], FLAG = 'notey_in_idb';
  const cache = new Map();
  let db = null, last = Promise.resolve();

  const put = (key, value) => {
    last = new Promise((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
    last.catch(() => window.showToast?.('Could not save: phone storage may be full'));
  };
  window.NoteyStore = {
    getItem: (k) => cache.get(k) ?? null,
    setItem(k, v) {
      cache.set(k, v);
      // small copy of the settings, so the theme is right before the data has loaded
      if (k === KEYS[0]) try { localStorage.setItem('notey_ui', JSON.stringify({ settings: JSON.parse(v).settings })); } catch {}
      if (db) put(k, v); else localStorage.setItem(k, v); },
    flush: () => last
  };

  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function load() {
    try {
      const open = indexedDB.open('notey-store', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('kv');
      db = await req(open);
      for (const k of KEYS) {
        let v = await req(db.transaction('kv').objectStore('kv').get(k));
        // First run after the update: copy the old data over. The old copy is left in place as a fallback.
        if (v === undefined) { v = localStorage.getItem(k); if (v !== null) { put(k, v); await last; } }
        if (v != null) cache.set(k, v);
      }
      localStorage.setItem(FLAG, '1');
      navigator.storage?.persist?.();
    } catch (err) {
      console.error(err);
      // After the move, the localStorage copy is out of date: never start on top of it.
      if (localStorage.getItem(FLAG)) { document.body.textContent = 'Notey could not open its storage. Close the app and open it again.'; return false; }
      db = null;
      KEYS.forEach((k) => { const v = localStorage.getItem(k); if (v !== null) cache.set(k, v); });
    }
    return true;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    if (!await load()) return;
    const files = ['app', 'editor', 'calendar', 'dictation', 'extras', 'voice', 'whiteboard'];
    let left = files.length;
    for (const f of files) {
      const s = document.createElement('script');
      s.src = `./${f}.js`; s.async = false;
      s.onload = () => {
        if (--left) return;
        // The app's startup listeners were added after the real events fired, so send them again.
        document.dispatchEvent(new Event('DOMContentLoaded'));
        if (document.readyState === 'complete') window.dispatchEvent(new Event('load'));
      };
      document.body.appendChild(s);
    }
  }, { once: true });
})();
