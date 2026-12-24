/* Calendar, agenda, event window and birthdays. */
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

