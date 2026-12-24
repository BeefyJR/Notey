/* Advanced voice quick add: live text, several items per go, editable preview. Loaded after extras.js. */
(() => {
  const $ = (id) => document.getElementById(id);
  const fold = (s) => [...s].map((c) => c.normalize('NFD')[0]).join('').toLowerCase();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let lang = localStorage.getItem('notey_speak_lang') || 'sk-SK', rec = null, items = [];

  /* Find a phrase (accents ignored), cut it out of o.s and return the match. */
  const cut = (o, pattern) => {
    const m = fold(o.s).match(new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`));
    if (m) { m.raw = o.s.slice(m.index, m.index + m[0].length); o.s = o.s.slice(0, m.index) + ' ' + o.s.slice(m.index + m[0].length); }
    return m;
  };

  function parse(text) {
    const o = { s: text };
    const it = { kind: '', priority: 'medium', repeat: '', reminder: '0', folderId: '', sub: [] };
    const head = cut(o, '^\\s*(?:(?:add|new|pridaj|nova|novu) )?(note|poznamka|poznamku|list|shopping list|zoznam|nakupny zoznam|task|uloha|ulohu|event|udalost)');
    if (head) it.kind = /note|pozn/.test(head[1]) ? 'note' : /list|zoznam/.test(head[1]) ? 'list' : /task|uloh/.test(head[1]) ? 'task' : 'event';
    cut(o, '^\\s*(?:remind me to|remember to|pripomen mi)');

    for (const f of it.kind === 'note' || it.kind === 'list' ? state.noteFolders || [] : state.taskFolders || []) {
      const name = fold(f.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (name && cut(o, `(?:(?:in|to|do|v) )?(?:folder|priecinok|priecinka|priecinku) ${name}`)) { it.folderId = f.id; break; }
    }
    const steps = fold(o.s).match(/(?<![a-z])(?:with steps|with items|kroky|polozky)(?![a-z])/);
    if (steps || it.kind === 'list') {
      const rest = steps ? o.s.slice(steps.index + steps[0].length) : o.s;
      it.sub = rest.split(/,|;| and | a /i).map((s) => s.replace(/^[\s:]+|[\s.]+$/g, '')).filter(Boolean);
      o.s = steps ? o.s.slice(0, steps.index) : '';
    }
    if (it.kind === 'note') { it.title = o.s.trim().replace(/^[:,\s]+/, ''); return it; }
    if (it.kind === 'list') { it.title = lang === 'sk-SK' ? 'Zoznam' : 'List'; return it; }

    if (cut(o, 'high priority|urgent(?:ly)?|vysoka priorita|surne')) it.priority = 'high';
    else if (cut(o, 'low priority|nizka priorita')) it.priority = 'low';

    const before = cut(o, '(?:(?:remind me|pripomen(?: mi)?) )?(?:(\\d+) ?)?(minutes?|mins?|minut[uy]?|hours?|hodin[uy]?|days?|dni|den) (?:before|earlier|vopred|predtym|skor)');
    if (before) it.reminder = String(Number(before[1] || 1) * (/^(h)/.test(before[2]) ? 60 : /^d/.test(before[2]) ? 1440 : 1));

    if (cut(o, 'every day|daily|kazdy den|denne')) it.repeat = 'daily';
    else if (cut(o, 'every month|monthly|kazdy mesiac|mesacne')) it.repeat = 'monthly';
    else if (cut(o, 'every year|yearly|kazdy rok|rocne')) it.repeat = 'yearly';
    else if (cut(o, 'every week|weekly|kazdy tyzden|tyzdenne')) it.repeat = 'weekly';
    else if (/(?<![a-z])(every|kazd[yu])(?![a-z])/.test(fold(o.s))) { cut(o, 'every|kazdy|kazdu'); it.repeat = 'weekly'; }

    const q = quickParse(o.s, true);
    Object.assign(it, { title: q.title, date: q.date, time: q.time });
    it.kind = it.kind || q.kind || (it.repeat || it.sub.length ? 'task' : before || activeTab === 'calendar' ? 'event' : 'task');
    it.date = it.date || (it.kind === 'event' && activeTab === 'calendar' ? selectedDateStr : toDateStr(new Date()));
    if (it.kind === 'event' && !it.time) it.time = '09:00';
    return it;
  }

  const split = (t) => t.split(/\n|(?<![\p{L}])(?:and then|then|next item|new item|a potom|potom|ďalšia vec|nová položka)(?![\p{L}])/iu)
    .map((s) => s.replace(/^[\s,.]+|[\s,.]+$/g, '')).filter(Boolean);

  function preview() {
    items = split($('speakText').value).map(parse);
    const opt = (v, label, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label}</option>`;
    $('speakItems').innerHTML = items.map((it, i) => {
      const extra = [it.priority !== 'medium' && `${it.priority} priority`, it.repeat && `repeats ${it.repeat}`, it.kind === 'event' && it.reminder !== '0' && `remind ${it.reminder} min before`, it.sub.length && it.sub.join(', ')].filter(Boolean).join(' · ');
      return `<div class="field" data-i="${i}">
        <div style="display:flex;gap:6px"><select data-f="kind" style="width:auto">${opt('task', 'Task', it.kind)}${opt('event', 'Event', it.kind)}${opt('note', 'Note', it.kind)}${opt('list', 'List', it.kind)}</select>
        <input type="text" data-f="title" value="${escapeHtml(it.title).replace(/"/g, '&quot;')}" aria-label="Title"><button class="btn-secondary" data-drop aria-label="Remove">✕</button></div>
        ${it.kind === 'task' || it.kind === 'event' ? `<div style="display:flex;gap:6px;margin-top:6px"><input type="date" data-f="date" value="${it.date}"><input type="time" data-f="time" value="${it.time}"></div>` : ''}
        <small style="color:var(--text-muted)">${escapeHtml(extra)}</small></div>`;
    }).join('');
    $('speakSave').textContent = items.length > 1 ? `Save ${items.length} items` : 'Save';
    $('speakSave').disabled = !items.length;
  }

  function status() {
    $('speakStatus').textContent = rec ? 'Listening…' : 'Quick add';
    $('speakMic').textContent = rec ? 'Pause' : 'Speak';
  }
  function pause() { const r = rec; rec = null; r?.abort(); status(); }

  function listen() {
    pause();
    if (!SR) return showToast('Speech is not supported here. You can type instead');
    const base = $('speakText').value.trim();
    let done = '', quiet = 0;
    const run = () => {
      // One phrase per session, then restart: continuous mode repeats words on many Android phones.
      const r = rec = new SR();
      r.lang = lang; r.interimResults = true;
      let heard = '';
      r.onresult = (e) => {
        if (rec !== r) return;
        heard = [...e.results].map((x) => x[0].transcript).join('');
        quiet = 0;
        $('speakText').value = [base, done, heard].filter(Boolean).join(' ');
        preview();
      };
      r.onerror = (e) => {
        if (rec !== r || e.error === 'no-speech') return;
        pause();
        showToast(e.error === 'not-allowed' ? 'Allow the microphone first' : e.error === 'network' ? 'Speech needs internet' : 'Microphone stopped');
      };
      r.onend = () => {
        if (rec !== r) return;
        done = [done, heard].filter(Boolean).join(' ');
        if (!heard && ++quiet > 1) return pause();
        run();
      };
      try { r.start(); } catch { rec = null; }
      status();
    };
    run();
  }

  const close = () => { pause(); $('speakModal').classList.remove('open'); };
  function save() {
    pause();
    items.forEach((it, i) => {
      const id = Date.now() + '-' + i, title = it.title || 'Untitled';
      if (it.kind === 'task') state.tasks.unshift({ id: 't' + id, title, priority: it.priority, date: it.date, time: it.time || '', repeat: it.repeat, folderId: it.folderId, sub: it.sub.map((t) => ({ t, done: false })), done: false });
      else if (it.kind === 'event') state.events.push({ id: 'e' + id, type: 'event', title, date: it.date, time: it.time || '09:00', reminder: it.reminder, repeat: it.repeat === 'yearly' ? 'yearly' : '' });
      else state.notes.unshift({ id: 'n' + id, title: it.kind === 'list' ? title : '', html: it.kind === 'list' ? it.sub.map((s) => `<div>• ${escapeHtml(s)}</div>`).join('') : escapeHtml(title), folderId: it.folderId, images: [], updatedAt: Date.now() });
    });
    saveState(); renderNotes(); renderTasks(); renderCalendar(); syncReminders();
    showToast(`Saved ${items.length}`);
    close();
  }

  $('speakItems').addEventListener('change', (e) => {
    const box = e.target.closest('[data-i]'), f = e.target.dataset.f;
    if (!box || !f) return;
    const it = items[box.dataset.i];
    it[f] = e.target.value;
    if (f === 'kind') {
      it.date = it.date || toDateStr(new Date()); it.time = it.time || '';
      if (it.kind === 'list' && !it.sub.length) it.sub = it.title.split(/,| and | a /).filter(Boolean);
      const d = box.querySelector('[data-f="date"]');
      if (d) d.parentElement.hidden = it.kind === 'note' || it.kind === 'list';
    }
    pause(); // keep hand edits from being overwritten by more speech
  });
  $('speakItems').addEventListener('focusin', pause);
  $('speakItems').addEventListener('click', (e) => {
    const b = e.target.closest('[data-drop]');
    if (!b) return;
    const i = Number(b.closest('[data-i]').dataset.i);
    const parts = split($('speakText').value); parts.splice(i, 1);
    $('speakText').value = parts.join('\n');
    pause(); preview();
  });
  $('speakText').addEventListener('focus', pause);
  $('speakText').addEventListener('input', preview);
  $('btnSpeak').addEventListener('click', () => { $('speakText').value = ''; preview(); $('speakLang').textContent = lang === 'sk-SK' ? 'SK' : 'EN'; $('speakModal').classList.add('open'); status(); listen(); });
  $('speakMic').addEventListener('click', () => rec ? pause() : listen());
  $('speakLang').addEventListener('click', () => { lang = lang === 'sk-SK' ? 'en-US' : 'sk-SK'; localStorage.setItem('notey_speak_lang', lang); $('speakLang').textContent = lang === 'sk-SK' ? 'SK' : 'EN'; if (rec) listen(); });
  $('speakSave').addEventListener('click', save);
  $('speakCancel').addEventListener('click', close);
  $('speakModal').addEventListener('click', (e) => { if (e.target.id === 'speakModal') close(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
})();
