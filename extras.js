/* Backup, search, quick add, repeating tasks, share to Notey. Loaded after app.js. */
(() => {
  const $ = (id) => document.getElementById(id);
  const iso = (d) => d.toLocaleDateString('sv');

  for (const [btn, p] of [['btnSaveTask', 'task'], ['btnSaveEvent', 'event']]) {
    $(btn).addEventListener('click', () => {
      const q = quickParse($(p + 'TitleInput').value);
      $(p + 'TitleInput').value = q.title;
      if (q.date) $(p + 'DateInput').value = q.date;
      if (q.time) $(p + 'TimeInput').value = q.time;
    }, true);   // runs before the normal save
  }

  /* Repeating tasks: ticking one off creates the next one. */
  function nextDate(t) {
    const d = new Date((t.date || iso(new Date())) + 'T12:00'), today = iso(new Date());
    const day = t.repeatDay || d.getDate();
    do {
      if (t.repeat === 'daily') d.setDate(d.getDate() + 1);
      else if (t.repeat === 'weekly') d.setDate(d.getDate() + 7);
      else {
        d.setDate(1);
        d.setMonth(d.getMonth() + (t.repeat === 'yearly' ? 12 : 1));
        d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      }
    } while (iso(d) < today);
    return { date: iso(d), repeatDay: day };
  }
  const save = window.saveState;
  window.saveState = function () {
    for (const t of [...state.tasks]) if (t.done && t.repeat && !t.rolled) {
      t.rolled = true;
      state.tasks.unshift({ ...t, ...nextDate(t), id: 't' + Date.now() + Math.random().toString(36).slice(2, 6), done: false, rolled: false, sub: (t.sub || []).map((s) => ({ t: s.t, done: false })) });
    }
    return save.apply(this, arguments);
  };

  /* Backup and restore */
  function backup() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'notey', state })], { type: 'application/json' }));
    a.download = `notey-backup-${iso(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function restore(file) {
    try {
      const s = JSON.parse(await file.text()).state;
      if (!['notes', 'tasks', 'events'].every((k) => Array.isArray(s?.[k]))) throw 0;
      if (!await askConfirm('Restore backup?', 'Everything now in Notey will be replaced by the backup.')) return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      location.reload();
    } catch { showToast('Could not restore that file'); }
  }
  $('btnBackup').addEventListener('click', backup);
  $('btnRestore').addEventListener('click', () => $('restoreFile').click());
  $('restoreFile').addEventListener('change', (e) => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; });

  /* Search everything */
  const plain = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent;
  let hits = [];
  function search() {
    const q = $('allQuery').value.trim().toLowerCase();
    const has = (s) => s.toLowerCase().includes(q);
    hits = !q ? [] : [
      ...state.notes.filter((n) => has(`${n.title} ${plain(n.html)}`)).map((n) => ['Note', n.title || plain(n.html).slice(0, 40), () => n.type === 'board' ? NoteyBoard.open(n.id) : openNoteEditor(n.id)]),
      ...state.tasks.filter((t) => has(t.title)).map((t) => [t.done ? 'Done task' : 'Task', t.title, () => openTaskModal(t.folderId, t)]),
      ...state.events.filter((e) => has(e.title)).map((e) => ['Event', `${e.title} · ${e.date}`, () => openEventModal(e)])
    ].slice(0, 50);
    $('allResults').innerHTML = hits.map(([kind, name], i) => `<button class="btn-secondary" data-hit="${i}" style="display:block;width:100%;margin-top:8px;text-align:left"><small style="color:var(--text-muted)">${kind}</small><br>${escapeHtml(name)}</button>`).join('') || (q ? '<p>No matches</p>' : '');
  }
  $('btnSearchAll').addEventListener('click', () => { $('searchModal').classList.add('open'); $('allQuery').value = ''; search(); $('allQuery').focus(); });
  $('allQuery').addEventListener('input', search);
  $('allResults').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hit]');
    if (b) { $('searchModal').classList.remove('open'); hits[b.dataset.hit][2](); }
  });

  /* Share to Notey: text and links shared from other apps become a note. */
  addEventListener('DOMContentLoaded', () => {
    const p = new URLSearchParams(location.search);
    const text = [...new Set([p.get('text'), p.get('url')].filter(Boolean))].join('\n');
    const title = p.get('title') || '';
    if (!text && !title) return;
    state.notes.unshift({ id: 'n' + Date.now(), title, html: escapeHtml(text).replace(/\n/g, '<br>'), folderId: '', images: [], updatedAt: Date.now() });
    saveState(); renderNotes(); history.replaceState(null, '', location.pathname);
    showToast('Saved to Notes');
  });
})();

/* Trash with undo, subtasks, task edit button. */
(() => {
  const $ = (id) => document.getElementById(id);
  const TRASH = 'notey_trash', KINDS = ['notes', 'tasks', 'events'];
  const read = () => {
    try { return JSON.parse(localStorage.getItem(TRASH) || '[]').filter((x) => Date.now() - x.at < 30 * 864e5); } catch { return []; }
  };
  const write = (list) => { try { localStorage.setItem(TRASH, JSON.stringify(list.slice(0, 100))); return true; } catch { return false; } };
  const redraw = () => { renderNotes(); renderTasks(); renderCalendar(); syncReminders(); };

  function bringBack(ids) {
    const list = read(), back = list.filter((x) => ids.includes(x.item.id));
    back.forEach((x) => { if (!state[x.kind].some((i) => i.id === x.item.id)) state[x.kind].unshift(x.item); });
    saveState(); write(list.filter((x) => !ids.includes(x.item.id))); redraw();
  }

  let timer;
  function offerUndo(ids) {
    $('undoBar').hidden = false;
    $('undoText').textContent = ids.length > 1 ? `${ids.length} deleted` : 'Deleted';
    $('undoBtn').onclick = () => { $('undoBar').hidden = true; bringBack(ids); };
    clearTimeout(timer); timer = setTimeout(() => { $('undoBar').hidden = true; }, 6000);
  }

  // Whatever was in the last saved copy and is gone now was deleted, whichever screen did it.
  const save = window.saveState;
  window.saveState = function () {
    let gone = [];
    try {
      const old = JSON.parse(localStorage.getItem(STORAGE_KEY));
      for (const kind of KINDS) {
        const now = new Set(state[kind].map((i) => i.id));
        gone.push(...(old?.[kind] || []).filter((i) => !now.has(i.id)).map((item) => ({ kind, item, at: Date.now() })));
      }
    } catch {}
    const ok = save.apply(this, arguments);
    if (gone.length) {
      if (write([...gone, ...read()])) offerUndo(gone.map((x) => x.item.id));
      else showToast('Trash is full: deleted for good');
    }
    return ok;
  };

  function showTrash() {
    $('trashList').innerHTML = read().map((x) => `<button class="btn-secondary" data-restore="${x.item.id}" style="display:block;width:100%;margin-top:8px;text-align:left"><small style="color:var(--text-muted)">${x.kind.slice(0, -1)} · tap to restore</small><br>${escapeHtml(x.item.title || 'Untitled')}</button>`).join('') || '<p>Trash is empty</p>';
  }
  $('btnTrash').addEventListener('click', () => { $('settingsModal').classList.remove('open'); showTrash(); $('trashModal').classList.add('open'); });
  $('trashList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-restore]');
    if (b) { bringBack([b.dataset.restore]); showTrash(); }
  });

  $('tasksList').addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit-task]'), sub = e.target.closest('[data-sub]');
    const id = edit?.dataset.editTask || sub?.dataset.id;
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    if (edit) return openTaskModal(t.folderId, t);
    t.sub[sub.dataset.sub].done = !t.sub[sub.dataset.sub].done;
    saveState(); renderTasks();
  });
})();

/* Subtask editor in the task window. The hidden #taskSubInput holds one subtask per line. */
(() => {
  const $ = (id) => document.getElementById(id);
  const store = $('taskSubInput'), input = $('subNew');
  const lines = () => store.value.split('\n').filter(Boolean);
  window.renderSubs = () => {
    input.value = '';
    $('subList').innerHTML = lines().map((s, i, all) => `<div class="sub-edit"><span class="sub-dot"></span><span>${escapeHtml(s)}</span><button type="button" data-mv="${i}" data-by="-1" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button><button type="button" data-mv="${i}" data-by="1" aria-label="Move down" ${i < all.length - 1 ? '' : 'disabled'}>↓</button><button type="button" data-rm="${i}" aria-label="Remove subtask">✕</button></div>`).join('');
  };
  const add = () => {
    const v = input.value.trim();
    if (v) { store.value = [...lines(), v].join('\n'); renderSubs(); }
  };
  $('subAdd').addEventListener('click', () => { add(); input.focus(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  $('btnSaveTask').addEventListener('click', add, true);   // keep a step that was typed but not added
  $('subList').addEventListener('click', (e) => {
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const list = lines(), i = Number(mv.dataset.mv), j = i + Number(mv.dataset.by);
      [list[i], list[j]] = [list[j], list[i]];
      store.value = list.join('\n');
      const typed = input.value; renderSubs(); input.value = typed;
    }
    const b = e.target.closest('[data-rm]');
    if (b) { store.value = lines().filter((_, i) => i !== Number(b.dataset.rm)).join('\n'); renderSubs(); }
  });
  $('tasksList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-subopen]'), t = b && state.tasks.find((x) => x.id === b.dataset.subopen);
    if (t) { t.subHide = !t.subHide; saveState(); renderTasks(); }
  });
})();

/* Quick add parser (English + Slovak, date before or after the name) and the Speak buttons. */
(() => {
  const $ = (id) => document.getElementById(id);
  const fold = (s) => [...s].map((c) => c.normalize('NFD')[0]).join('').toLowerCase();
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, jeden: 1, dva: 2, dve: 2, tri: 3, styri: 4, pat: 5, sest: 6, sedem: 7 };
  const N = `\\d{1,3}|${Object.keys(NUM).join('|')}`;
  const WEEK = ['nedel[au]|sunday', 'pondelok|monday', 'utorok|tuesday', 'stred[au]|wednesday', 'stvrtok|thursday', 'piatok|friday', 'sobot[au]|saturday'];
  const MONTH = '(?:jan|feb|mar|apr|ma[yj]|jun|jul|aug|sep|o[ck]t|nov|dec)[a-z]*';
  const DATE = [
    ['day after tomorrow|pozajtra', () => 2],
    ['today|dnes', () => 0],
    ['tomorrow|zajtra', () => 1],
    [`(?:in|o) (${N}) (?:days?|dni|den)`, (m) => NUM[m[1]] || Number(m[1])],
    ['in a week|next week|o tyzden|buduci tyzden', () => 7],
    [`(?:(?:on|next|v|vo|buduc[a-z]*) )*(${WEEK.join('|')})`, (m, d) => (WEEK.findIndex((w) => new RegExp(`^(?:${w})$`).test(m[1])) - d.getDay() + 7) % 7 || 7]
  ];
  const EXPLICIT = `(?:(?:on|na) )?(\\d{1,2}\\. ?\\d{1,2}\\.(?: ?\\d{4})?|\\d{1,2}(?:st|nd|rd|th|\\.)? ?${MONTH}(?: \\d{4})?|${MONTH} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?)`;
  const AP = '([ap]\\.?m\\.?)';
  const TIME = [
    `(?:at|o) (\\d{1,2})(?:[:.](\\d\\d))?(?: ?${AP})?(?: ?hod[a-z]*)?`,
    `()(\\d{1,2}):(\\d\\d)(?: ?${AP})?`,
    `()()(\\d{1,2}) ?${AP}`,
    `()()()(?:time|cas) (\\d{1,2})(?:[ :.](\\d\\d))?`,
    `()()()()(\\d{1,2})(?: (\\d\\d))? ?hod[a-z]*`
  ];

  /* Spoken wording -> the written form the patterns below understand. */
  const EN = ['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
  const SK = ['jednej','druhej','tretej','stvrtej','piatej','siestej','siedmej','osmej','deviatej','desiatej','jedenastej','dvanastej'];
  const HOUR = `\\d{1,2}|${EN.join('|')}|${SK.join('|')}`;
  const hour = (w) => Number(w) || (EN.indexOf(w) + 1 || SK.indexOf(w) + 1);
  const swap = (text, pattern, fn) => {
    const m = fold(text).match(new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`));
    return m ? text.slice(0, m.index) + fn(m) + text.slice(m.index + m[0].length) : text;
  };
  const clean = (s) => s.replace(/\s+/g, ' ').replace(/ ([,.!])/g, '$1').replace(/([,.])(?:\s*[,.])+/g, '$1').replace(/^[\s,.:-]+|[\s,.:-]+$/g, '');

  // anywhere = spoken input: date and time may sit in the middle of the sentence.
  window.quickParse = (text, anywhere = false) => {
    let title = text.trim(), date = '', time = '', part = '';
    if (anywhere) {
      title = swap(title, `(?:(?:at|o) )?(?:half past (${HOUR}))`, (m) => `at ${hour(m[1])}:30`);
      title = swap(title, `(?:(?:at|o) )?quarter past (${HOUR})`, (m) => `at ${hour(m[1])}:15`);
      title = swap(title, `(?:(?:at|o) )?quarter to (${HOUR})`, (m) => `at ${(hour(m[1]) + 22) % 12 + 1}:45`);
      title = swap(title, `(?:o )?pol (${SK.join('|')})`, (m) => `o ${(hour(m[1]) + 10) % 12 + 1}:30`);
      title = swap(title, `(at|o|time|cas) (${EN.join('|')}|${SK.join('|')})`, (m) => `${m[1] === 'o' || m[1] === 'cas' ? 'o' : 'at'} ${hour(m[2])}`);
      title = swap(title, `(\\d{1,2})(?:st|nd|rd|th) of`, (m) => m[1]);
    }
    // Typed titles: only the end or the start. Spoken: anywhere.
    const take = (pattern, use) => {
      const p = `(?:(?:date|datum|dna|on|na) )?(?:${pattern})`;
      for (const re of anywhere ? [`(?<![a-z0-9])(?:${p})(?![a-z0-9])`]
        : [`(?:^|[\\s,])(?:${p})[\\s,.!]*$`, `^(?:${p})(?![a-z0-9])[\\s,.:-]*`]) {
        const m = fold(title).match(new RegExp(re));
        if (m && use(m)) {
          title = clean(title.slice(0, m.index) + ' ' + title.slice(m.index + m[0].length));
          return true;
        }
      }
      return false;
    };
    for (let pass = 0; pass < 2; pass++) {
      for (const [p, days] of DATE) if (!date) take(p, (m) => {
        const d = new Date(); d.setDate(d.getDate() + days(m, d)); date = d.toLocaleDateString('sv'); return true;
      });
      if (!date) take(EXPLICIT, (m) => {
        const p = NoteyBirthdays.parseDate(m[1]);
        if (!p) return false;
        const now = new Date(), y = p.y || now.getFullYear() + (new Date(now.getFullYear(), p.mo - 1, p.d + 1) <= now ? 1 : 0);
        date = new Date(y, p.mo - 1, p.d).toLocaleDateString('sv'); return true;
      });
      TIME.forEach((p, kind) => { if (!time) take(p, (m) => {
        const [h0, min, ap] = m.slice(kind + 1);
        let h = Number(h0);
        if (ap) h = h % 12 + (ap[0] === 'p' ? 12 : 0);
        if (h > 23 || Number(min || 0) > 59) return false;
        time = `${String(h).padStart(2, '0')}:${min || '00'}`; return true;
      }); });
    }
    if (anywhere && time) {
      title = swap(title, 'in the evening|in the afternoon|tonight|vecer|poobede|popoludni', () => { part = 'pm'; return ''; });
      title = swap(title, 'in the morning|rano|dopoludnia', () => '');
      if (part && Number(time.slice(0, 2)) < 12) time = (Number(time.slice(0, 2)) + 12) + time.slice(2);
    }
    let kind = '';
    if (anywhere) {
      const K = '(?:(?:add|new|create|pridaj|nova|novu) )?(task|uloha|ulohu|event|udalost)';
      for (const re of [`^${K}(?![a-z])`, `(?<![a-z])${K}[\\s.!]*$`]) {
        const m = !kind && fold(clean(title)).match(new RegExp(re));
        if (m) { title = clean(title); kind = /task|uloh/.test(m[1]) ? 'task' : 'event'; title = title.slice(0, m.index) + title.slice(m.index + m[0].length); }
      }
    }
    title = clean(title);
    const name = title ? title[0].toUpperCase() + title.slice(1) : '';
    if (anywhere) return { title: name, date, time, kind };
    return name ? { title: name, date, time } : { title: text.trim(), date: '', time: '' };
  };

  /* Header mic: works from any tab. Calendar adds an event, other tabs a task; saying "task"/"event" first overrides. */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let lang = localStorage.getItem('notey_speak_lang') || 'sk-SK', rec = null;
  const stop = () => { const r = rec; rec = null; r?.abort(); $('speakModal').classList.remove('open'); };
  function fill(said) {
    const q = quickParse(said, true);
    const kind = q.kind || (activeTab === 'calendar' ? 'event' : 'task');
    if (kind === 'task') openTaskModal(''); else openEventModal();
    $(kind + 'TitleInput').value = q.title;
    if (q.date) $(kind + 'DateInput').value = q.date;
    if (q.time) $(kind + 'TimeInput').value = q.time;
  }
  function listen() {
    stop();
    $('speakLang').textContent = lang === 'sk-SK' ? 'SK' : 'EN';
    $('speakModal').classList.add('open');
    const r = rec = new SR();
    r.lang = lang;
    r.onresult = (e) => { if (rec !== r) return; const said = e.results[0][0].transcript; stop(); fill(said); };
    r.onerror = (e) => { if (rec === r) showToast(e.error === 'not-allowed' ? 'Allow the microphone first' : 'Did not catch that. Try again'); };
    r.onend = () => { if (rec === r) stop(); };
    r.start();
  }
  $('btnSpeak').addEventListener('click', () => SR ? listen() : showToast('Speech is not supported in this browser'));
  $('speakLang').addEventListener('click', () => { lang = lang === 'sk-SK' ? 'en-US' : 'sk-SK'; localStorage.setItem('notey_speak_lang', lang); listen(); });
  $('speakCancel').addEventListener('click', stop);
  $('speakModal').addEventListener('click', (e) => { if (e.target.id === 'speakModal') stop(); });
})();

/* Event reminders: days before, or any custom amount. Stored as minutes, like the built-in choices. */
(() => {
  const $ = (id) => document.getElementById(id);
  const sel = $('eventReminderInput'), row = $('customReminder'), num = $('customNum'), unit = $('customUnit');
  const label = (min) => {
    const [size, word] = [[10080, 'week'], [1440, 'day'], [60, 'hour'], [1, 'minute']].find(([s]) => min % s === 0);
    return `${min / size} ${word}${min / size === 1 ? '' : 's'} before`;
  };
  window.setReminder = (v) => {
    if (v !== 'none' && ![...sel.options].some((o) => o.value === String(v))) sel.add(new Option(label(Number(v)), v), sel.querySelector('[value=custom]'));
    sel.value = v; row.hidden = true;
  };
  sel.addEventListener('change', () => { row.hidden = sel.value !== 'custom'; if (!row.hidden) num.focus(); });
  $('btnSaveEvent').addEventListener('click', () => {
    if (sel.value === 'custom') setReminder(String(Math.max(1, Math.round(Number(num.value) || 1)) * Number(unit.value)));
  }, true);
})();
