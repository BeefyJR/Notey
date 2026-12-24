/* Shared by index.html and sw.js: event types + friendly date labels. */
(function (root) {
  const EVENT_TYPES = {
    event: { label: 'Event' },
    birthday: { label: 'Birthday' },
    nameday: { label: 'Name Day' },
    holiday: { label: 'Holiday' },
    meeting: { label: 'Meeting' },
    anniversary: { label: 'Anniversary' },
    other: { label: 'Other' }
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

  root.NOTEY_EVENT_TYPES = EVENT_TYPES;
  // The dates an event falls on in one year (29 Feb moves to 28 Feb in normal years).
  function inYear(e, y) {
    const [, m, d] = e.date.split('-').map(Number);
    return `${y}-${pad(m)}-${pad(Math.min(d, new Date(y, m, 0).getDate()))}`;
  }
  const occursOn = (e, ds) => e.repeat === 'yearly' ? inYear(e, Number(ds.slice(0, 4))) === ds : e.date === ds;
  const dates = (e) => {
    if (e.repeat !== 'yearly') return [e.date];
    const y = new Date().getFullYear();
    return [inYear(e, y), inYear(e, y + 1)];
  };

  // Lines for the pinned notification: overdue tasks, then the next 7 days, then undated tasks.
  // Real dates rather than "Today", because the notification may not be refreshed at midnight.
  function week(tasks, events, nowMs) {
    const now = new Date(nowMs || Date.now());
    const today = dStr(now);
    const end = dStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6));
    const day = (ds) => {
      const [y, m, d] = ds.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    };
    const open = tasks.filter((t) => !t.done);
    // Notifications are plain text, so a coloured dot marks the type: red overdue, blue task, purple event, orange birthday or name day.
    const task = (t, head) => [head + t.title, ...(t.sub || []).filter((s) => !s.done).slice(0, 3).map((s) => '      ↳ ' + s.t)].join('\n');
    const items = [];
    for (const t of open) if (t.date && t.date <= end) {
      items.push({ key: t.date + (t.time || '99:99'), text: task(t, `${t.date < today ? '🔴' : '🔵'} ${day(t.date)}${t.time ? ' ' + t.time : ''} · `) });
    }
    for (const e of events) for (const ds of (e.date ? dates(e) : [])) if (ds >= today && ds <= end) {
      const dot = e.type === 'birthday' || e.type === 'nameday' ? '🟠' : '🟣';
      items.push({ key: ds + (e.time || '00:00'), text: `${dot} ${day(ds)}${e.time ? ' ' + e.time : ''} · ${e.title}` });
    }
    items.sort((a, b) => a.key.localeCompare(b.key));
    return [...items.map((i) => i.text), ...open.filter((t) => !t.date).map((t) => task(t, '🔵 '))];
  }

  root.NoteySummary = { when, occursOn, dates, week };
})(typeof self !== 'undefined' ? self : this);
