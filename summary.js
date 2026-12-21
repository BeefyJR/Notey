/* Shared by index.html and sw.js: event types + friendly date labels. */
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

  root.NOTEY_EVENT_TYPES = EVENT_TYPES;
  root.NoteySummary = { when };
})(typeof self !== 'undefined' ? self : this);
