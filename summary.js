/* Shared by index.html and sw.js so the in-app pill and the phone notification always agree. */
(function (root) {
  const EVENT_TYPES = {
    event: { label: 'Event', icon: '📅' },
    birthday: { label: 'Birthday', icon: '🎂' },
    nameday: { label: 'Name Day', icon: '🎉' },
    holiday: { label: 'Holiday', icon: '🎄' },
    meeting: { label: 'Meeting', icon: '🤝' },
    anniversary: { label: 'Anniversary', icon: '💍' },
    other: { label: 'Other', icon: '📌' }
  };

  const pad = (n) => String(n).padStart(2, '0');
  const dStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function when(dateStr, timeStr, nowMs) {
    const now = new Date(nowMs || Date.now());
    const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1);
    const yst = new Date(now); yst.setDate(yst.getDate() - 1);
    let label;
    if (dateStr === dStr(now)) label = 'Today';
    else if (dateStr === dStr(tmr)) label = 'Tomorrow';
    else if (dateStr === dStr(yst)) label = 'Yesterday';
    else {
      const [y, m, d] = dateStr.split('-').map(Number);
      label = new Date(y, m - 1, d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    }
    return timeStr ? `${label} at ${timeStr}` : label;
  }

  const plural = (n) => (n === 1 ? 'task' : 'tasks');
  // Cut by whole characters (graphemes), never through the middle of an emoji.
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  const chars = (s) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s));
  const clip = (s, n = 42) => {
    s = String(s || '').trim();
    const c = chars(s);
    return c.length > n ? c.slice(0, n - 1).join('').trimEnd() + '…' : s;
  };

  function build(data, nowMs) {
    const now = nowMs || Date.now();
    const tasks = (data.tasks || []).filter((t) => !t.done);
    const dated = tasks
      .filter((t) => t.date)
      .map((t) => ({ ...t, ts: new Date(`${t.date}T${t.time || '23:59'}`).getTime() }))
      .filter((t) => !isNaN(t.ts))
      .sort((a, b) => a.ts - b.ts);
    const undated = tasks.filter((t) => !t.date);
    const overdue = dated.filter((t) => t.ts < now).length;

    const lines = [];
    let firstTaskId = '';
    const shown = [...dated, ...undated].slice(0, 4);
    shown.forEach((t, i) => {
      if (i === 0) firstTaskId = t.id;
      if (t.date) {
        const late = t.ts < now;
        lines.push(`${late ? '🔴' : '⬜'} ${clip(t.title)} — ${when(t.date, t.time || '', now)}`);
      } else {
        lines.push(`⬜ ${clip(t.title)}`);
      }
    });

    const events = (data.events || [])
      .filter((e) => e.date)
      .map((e) => ({
        ...e,
        ts: new Date(`${e.date}T${e.time || '23:59'}`).getTime()
      }))
      .filter((e) => !isNaN(e.ts) && e.ts >= now - 3600000)
      .sort((a, b) => a.ts - b.ts)
      .slice(0, 2);
    events.forEach((e) => {
      const meta = EVENT_TYPES[e.type] || EVENT_TYPES.event;
      lines.push(`${meta.icon} ${clip(e.title)} — ${when(e.date, e.time || '', now)}`);
    });

    const count = tasks.length;
    const em = ((data.settings && data.settings.emoji) || '').trim();
    let title = count > 0 ? `Notey • ${count} ${plural(count)}` : 'Notey • All done ✅';
    if (overdue) title += ` • ${overdue} overdue`;
    if (em) title = `${em} ${title}`;
    const body = lines.length ? lines.join('\n') : 'No upcoming tasks or events.';
    return { title, body, firstTaskId, key: `${title}\n${body}\n${firstTaskId}` };
  }

  root.NOTEY_EVENT_TYPES = EVENT_TYPES;
  root.NoteySummary = { build, when, plural };
})(typeof self !== 'undefined' ? self : this);
