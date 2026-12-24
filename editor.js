/* Note editor: open, save, images, checklists, highlights. */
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

