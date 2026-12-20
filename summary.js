/* Shared by index.html and sw.js so the in-app pill and the phone notification always agree. */
(function (root) {
  const EVENT_TYPES = {
    event: { label: 'Udalosť', icon: '📅' },
    birthday: { label: 'Narodeniny', icon: '🎂' },
    nameday: { label: 'Meniny', icon: '🎉' },
    holiday: { label: 'Sviatok', icon: '🎄' },
    meeting: { label: 'Stretnutie', icon: '🤝' },
    anniversary: { label: 'Výročie', icon: '💍' },
    other: { label: 'Iné', icon: '📌' }
  };

  const pad = (n) => String(n).padStart(2, '0');
  const dStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function when(dateStr, timeStr, nowMs) {
    const now = new Date(nowMs || Date.now());
    const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1);
    const yst = new Date(now); yst.setDate(yst.getDate() - 1);
    let label;
    if (dateStr === dStr(now)) label = 'Dnes';
    else if (dateStr === dStr(tmr)) label = 'Zajtra';
    else if (dateStr === dStr(yst)) label = 'Včera';
    else {
      const [y, m, d] = dateStr.split('-').map(Number);
      label = new Date(y, m - 1, d).toLocaleDateString('sk-SK', { day: 'numeric', month: 'short' });
    }
    return timeStr ? `${label} o ${timeStr}` : label;
  }

  const plural = (n) => (n === 1 ? 'úloha' : n >= 2 && n <= 4 ? 'úlohy' : 'úloh');
  const clip = (s, n = 42) => { s = String(s || '').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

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
    const shown = [...dated, ...undated].slice(0, 2);
    shown.forEach((t, i) => {
      if (i === 0) firstTaskId = t.id;
      if (t.date) {
        const late = t.ts < now;
        lines.push(`${late ? '⚠' : '☐'} ${clip(t.title)} — ${when(t.date, t.time || '', now)}`);
      } else {
        lines.push(`☐ ${clip(t.title)}`);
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
    let title = count > 0 ? `Notey • ${count} ${plural(count)}` : 'Notey • Všetko hotové';
    if (overdue) title += ` • ${overdue} po termíne`;
    const body = lines.length ? lines.join('\n') : 'Žiadne nadchádzajúce úlohy ani udalosti.';
    return { title, body, firstTaskId, key: `${title}\n${body}\n${firstTaskId}` };
  }

  root.NOTEY_EVENT_TYPES = EVENT_TYPES;
  root.NoteySummary = { build, when, plural };
})(typeof self !== 'undefined' ? self : this);
