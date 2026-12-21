/* Infinite whiteboard notes. Uses state, saveState, renderNotes, askConfirm, showToast, escapeHtml from index.html. */
(() => {
  const $ = (s) => root.querySelector(s);
  const icon = (n) => `<span class="material-symbols-rounded">${n}</span>`;
  const btn = (a, i, t, label) => `<button data-a="${a}" title="${t}">${icon(i)}${label ? `<small>${t}</small>` : ''}</button>`;
  const MOVE = [['select','arrow_selector_tool','Select'],['hand','pan_tool','Pan']];
  const DRAW = [['pen','edit','Pen'],['marker','ink_highlighter','Marker'],['calligraphy','stylus','Calligraphy'],['spray','grain','Spray'],['eraser','ink_eraser','Eraser'],['fill','format_color_fill','Fill'],['picker','colorize','Picker']];
  const CATS = [['move','arrow_selector_tool','Move'],['draw','brush','Draw'],['shape','category','Shapes'],['text','title','Text'],['insert','add_circle','Insert']];
  const FONTS = { Sans: 'Inter, sans-serif', Serif: 'Georgia, serif', Mono: 'monospace', Hand: 'cursive' };
  const SHAPES = { line:'╱', arrow:'➝', rect:'▭', ellipse:'◯', triangle:'△', diamond:'◇', star:'☆', heart:'♡' };
  const COLORS = ['auto','#e53935','#fb8c00','#fdd835','#43a047','#00acc1','#1e88e5','#8e24aa','#ec407a','#795548','#9e9e9e'];
  const EMOJI = [...'😀😂😊😍😎🤔😢😡👍👎👏🙏💪👀🔥✨⭐💡✅❌❓❗🎉🎯📌📎📅⏰💰📚✏🚀🌈🌞🌙🍎🍕☕🐶🐱🌸🏠🚗💻📱🎵⚽'];

  const css = document.createElement('style');
  css.textContent = `
  #wb{position:fixed;inset:0;z-index:2500;display:none;touch-action:none;background:#000;color:var(--text);font-family:var(--font);user-select:none;-webkit-user-select:none}
  #wb.open{display:block} #wb.light{background:#fff}
  #wb canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
  .wbg{background:var(--glass-sheet);-webkit-backdrop-filter:blur(24px) saturate(190%);backdrop-filter:blur(24px) saturate(190%);box-shadow:var(--glass-hi),var(--glass-shadow);border-radius:26px}
  #wb button{border:0;background:none;color:inherit;font:inherit;border-radius:18px;min-width:40px;height:40px;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:scale .25s var(--spring),background .2s}
  #wb button:active{scale:.86} #wb button.on{background:var(--accent);color:var(--on-accent)}
  #wb small{font-size:10px;font-weight:600}
  .wbtop,.wbdock,#wbpanel{position:absolute;left:50%;translate:-50% 0;width:calc(100% - 16px);max-width:560px;box-sizing:border-box;z-index:2;display:flex;padding:6px;gap:4px}
  .wbtop{top:calc(8px + env(safe-area-inset-top,0px));align-items:center}
  #wbtitle{flex:1;min-width:0;background:none;border:0;color:inherit;font:700 17px var(--font);outline:0;user-select:text}
  .wbdock{bottom:calc(8px + env(safe-area-inset-bottom,0px));justify-content:space-around}
  #wb .wbdock button{flex:1;height:50px}
  #wbpanel{bottom:calc(78px + env(safe-area-inset-bottom,0px));flex-direction:column;gap:8px;padding:10px;max-height:45vh;overflow:auto}
  #wbpanel:empty{display:none}
  .wbrow{display:flex;gap:4px;align-items:center;overflow-x:auto;flex:none;padding:3px;font-size:12px}
  #wb .wbrow>button{min-width:52px;height:48px}
  #wb .wbrow>button.sw{min-width:28px;height:28px;border-radius:50%;border:2px solid var(--glass-field-border)}
  #wb .wbrow>button.rst{min-width:32px;height:32px}
  #wb .sw.on{outline:3px solid var(--accent)}
  .wbrow input[type=color]{flex:none;width:32px;height:32px;border:0;background:none;padding:0}
  .wbrow input[type=range]{flex:1;min-width:80px;accent-color:var(--accent)} .wbrow span.l{width:62px;flex:none;color:var(--text-muted)}
  #wb .emo{flex-wrap:wrap;max-height:28vh;overflow:auto} #wb .emo button{font-size:26px;min-width:42px;height:42px}
  #wb textarea{position:absolute;z-index:1;background:transparent;border:1px dashed var(--accent);line-height:1.25;padding:0;min-width:180px;min-height:2.5em;white-space:pre;outline:0;user-select:text}`;
  document.head.appendChild(css);

  const root = document.createElement('div');
  root.id = 'wb';
  root.innerHTML = `<canvas></canvas>
  <div class="wbtop wbg">${btn('back','arrow_back','Back')}<input id="wbtitle" placeholder="Untitled board">${btn('undo','undo','Undo')}${btn('redo','redo','Redo')}${btn('more','more_horiz','Board options')}</div>
  <div id="wbpanel" class="wbg"></div>
  <div class="wbdock wbg">${CATS.map(([k,i,t]) => btn('cat:' + k, i, t, true)).join('')}</div>
  <input type="file" accept="image/*" multiple hidden>`;
  document.body.appendChild(root);

  const cv = $('canvas'), ctx = cv.getContext('2d');
  const cache = new Map();
  let note, items, cam, light, tool = 'pen', color = 'auto', size = 4, filled = false;
  let cat = 'draw', shown = true, alpha = 1, font = 'Sans', bold = false, last = { draw: 'pen', shape: 'rect', move: 'select' }, sel = null, drag = null, pinch = null, editor = null, past = [], future = [], timer;
  const pointers = new Map();

  const ink = (c) => c === 'auto' ? (light ? '#111111' : '#ffffff') : c;
  const world = (e) => [(e.clientX - cam.x) / cam.z, (e.clientY - cam.y) / cam.z];
  const snap = () => items.map(o => ({ ...o }));
  const remember = () => { past.push(snap()); if (past.length > 60) past.shift(); future = []; };
  const changed = () => { draw(); clearTimeout(timer); timer = setTimeout(save, 600); };

  function box(o) {
    if (o.t === 'path') {
      const xs = o.pts.map(p => p[0]), ys = o.pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
      return { x: x + o.x - o.w, y: y + o.y - o.w, w: Math.max(...xs) - x + o.w * 2, h: Math.max(...ys) - y + o.w * 2 };
    }
    if (o.t === 'text') {
      ctx.font = fontOf(o);
      const l = o.text.split('\n');
      return { x: o.x, y: o.y, w: Math.max(...l.map(s => ctx.measureText(s).width)), h: l.length * o.size * 1.25 };
    }
    return { x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) };
  }

  const fontOf = (o) => `${o.b ? 'bold ' : ''}${o.size}px ${FONTS[o.f] || FONTS.Sans}`;
  const mid = (o) => { const b = box(o); return [b.x + b.w / 2, b.y + b.h / 2]; };
  const local = (o, [x, y]) => { const [cx, cy] = mid(o), c = Math.cos(-(o.r || 0)), n = Math.sin(-(o.r || 0)); return [cx + (x - cx) * c - (y - cy) * n, cy + (x - cx) * n + (y - cy) * c]; };
  const turn = (o) => { if (!o.r) return; const [x, y] = mid(o); ctx.translate(x, y); ctx.rotate(o.r); ctx.translate(-x, -y); };

  function paint(o) {
    ctx.save();
    turn(o);
    ctx.globalAlpha = o.al ?? 1;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = ink(o.c);
    if (o.t === 'path') {
      ctx.translate(o.x, o.y);
      ctx.lineWidth = o.w;
      if (o.tool === 'eraser') { ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = o.w * 4; }
      if (o.tool === 'marker') { ctx.globalAlpha *= 0.4; ctx.lineWidth = o.w * 4; }
      if (o.tool === 'spray') {
        o.pts.forEach(([x, y], i) => {
          for (let k = 0; k < 14; k++) {
            const a = (i * 37 + k) * 2.399, r = ((i * 13 + k * 29) % 100) / 100 * o.w * 3;
            ctx.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r, 1.4, 1.4);
          }
        });
      } else if (o.tool === 'calligraphy') {
        ctx.lineWidth = 1;
        o.pts.slice(1).forEach(([x, y], i) => {
          const [px, py] = o.pts[i], d = o.w;
          ctx.beginPath(); ctx.moveTo(px - d, py + d); ctx.lineTo(px + d, py - d); ctx.lineTo(x + d, y - d); ctx.lineTo(x - d, y + d); ctx.closePath(); ctx.fill(); ctx.stroke();
        });
      } else {
        ctx.beginPath();
        o.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        if (o.pts.length === 1) ctx.lineTo(o.pts[0][0] + 0.1, o.pts[0][1]);
        ctx.stroke();
      }
    } else if (o.t === 'text') {
      ctx.font = fontOf(o); ctx.textBaseline = 'top';
      o.text.split('\n').forEach((l, i) => ctx.fillText(l, o.x, o.y + i * o.size * 1.25 + o.size * 0.1));
    } else if (o.t === 'img') {
      let im = cache.get(o.src);
      if (!im) { im = new Image(); im.onload = draw; im.src = o.src; cache.set(o.src, im); }
      if (im.complete && im.naturalWidth) ctx.drawImage(im, o.x, o.y, o.w, o.h);
    } else {
      const { x, y, w, h } = o, cx = x + w / 2, cy = y + h / 2;
      const poly = (p) => p.forEach(([a, b], i) => i ? ctx.lineTo(x + a * w, y + b * h) : ctx.moveTo(x + a * w, y + b * h));
      ctx.lineWidth = o.lw;
      ctx.beginPath();
      if (o.s === 'line' || o.s === 'arrow') {
        ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
        if (o.s === 'arrow') {
          const a = Math.atan2(h, w), r = 10 + o.lw * 3;
          for (const d of [-0.5, 0.5]) { ctx.moveTo(x + w, y + h); ctx.lineTo(x + w - r * Math.cos(a + d), y + h - r * Math.sin(a + d)); }
        }
      } else if (o.s === 'rect') ctx.rect(x, y, w, h);
      else if (o.s === 'ellipse') ctx.ellipse(cx, cy, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 7);
      else if (o.s === 'triangle') { poly([[.5,0],[1,1],[0,1]]); ctx.closePath(); }
      else if (o.s === 'diamond') { poly([[.5,0],[1,.5],[.5,1],[0,.5]]); ctx.closePath(); }
      else if (o.s === 'star') {
        poly([...Array(10)].map((_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? .21 : .5; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }));
        ctx.closePath();
      } else {
        ctx.moveTo(cx, y + h);
        ctx.bezierCurveTo(x - w * .25, y + h * .45, x + w * .15, y - h * .2, cx, y + h * .25);
        ctx.bezierCurveTo(x + w * .85, y - h * .2, x + w * 1.25, y + h * .45, cx, y + h);
      }
      if (o.fill && o.s !== 'line' && o.s !== 'arrow') ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function draw() {
    if (!items) return;
    const d = devicePixelRatio || 1;
    if (cv.width !== Math.round(innerWidth * d) || cv.height !== Math.round(innerHeight * d)) { cv.width = Math.round(innerWidth * d); cv.height = Math.round(innerHeight * d); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
    items.forEach(o => { if (!editor || editor.obj !== o) paint(o); });
    if (sel && items.includes(sel)) {
      const b = box(sel), h = 18 / cam.z;
      ctx.save(); turn(sel);
      ctx.strokeStyle = ctx.fillStyle = '#64b5f6'; ctx.lineWidth = 1.5 / cam.z;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      if (sel.t !== 'path') ctx.fillRect(b.x + b.w - h / 2, b.y + b.h - h / 2, h, h);
      ctx.restore();
    }
  }

  const hit = ([px, py]) => [...items].reverse().find(o => {
    if (o.tool === 'eraser') return false;
    const b = box(o), m = 8 / cam.z, [x, y] = local(o, [px, py]);
    return x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
  });

  const toolBtns = (list) => `<div class="wbrow">${list.map(([t,i,l]) => btn('t:' + t, i, l, true)).join('')}</div>`;
  const colors = () => `<div class="wbrow">${COLORS.map(c => `<button class="sw" data-c="${c}" title="${c}" style="background:${c === 'auto' ? 'linear-gradient(135deg,#fff 50%,#000 50%)' : c}"></button>`).join('')}<input type="color" data-i="color" title="Custom colour"></div>`;
  const slider = (k, label, min, max, v) => `<div class="wbrow"><span class="l">${label}</span><input type="range" data-i="${k}" min="${min}" max="${max}" value="${v}"><button class="rst" data-reset="${k}" title="Reset ${label.toLowerCase()}">${icon('restart_alt')}</button></div>`;

  const fontRow = (cur) => `<div class="wbrow">${Object.keys(FONTS).map(f => `<button data-a="f:${f}" style="font-family:${FONTS[f]}">${f}</button>`).join('')}<button data-a="bold"><b>B</b></button></div>`;

  function setUI() {
    let h = '';
    if (sel) {
      h = `<div class="wbrow">${btn('rl','rotate_left','Left',true)}${btn('rr','rotate_right','Right',true)}${btn('dup','content_copy','Copy',true)}${btn('front','flip_to_front','Front',true)}${btn('backz','flip_to_back','Back',true)}${btn('del','delete','Delete',true)}</div>`
        + (sel.t === 'text' ? `<div class="wbrow">${btn('edit','edit_note','Edit text',true)}</div>` + fontRow() + slider('tsize', 'Size', 8, 200, Math.round(sel.size)) : '')
        + slider('rot', 'Rotate', -180, 180, Math.round((sel.r || 0) * 180 / Math.PI)) + slider('al', 'Opacity', 10, 100, (sel.al ?? 1) * 100) + (sel.t === 'img' ? '' : colors());
    } else if (shown) {
      if (cat === 'move') h = toolBtns(MOVE);
      else if (cat === 'draw') h = toolBtns(DRAW) + colors() + slider('size', 'Size', 1, 60, size) + slider('al', 'Opacity', 10, 100, alpha * 100);
      else if (cat === 'shape') h = `<div class="wbrow">${Object.entries(SHAPES).map(([k,g]) => `<button data-a="t:${k}" title="${k}" style="font-size:22px">${g}</button>`).join('')}</div>` + colors() + slider('size', 'Outline', 1, 40, size) + slider('al', 'Opacity', 10, 100, alpha * 100) + `<div class="wbrow">${btn('filled','format_color_fill','Filled',true)}</div>`;
      else if (cat === 'text') h = fontRow() + colors() + slider('size', 'Size', 1, 60, size);
      else h = `<div class="wbrow">${btn('image','image','Image',true)}</div><div class="wbrow emo">${EMOJI.map(e => `<button data-e="${e}">${e}</button>`).join('')}</div>`;
    }
    $('#wbpanel').innerHTML = h;
    const st = sel && sel.t === 'text' ? { f: sel.f || 'Sans', b: sel.b } : { f: font, b: bold };
    const on = ['t:' + tool, 'cat:' + cat, 'f:' + st.f, filled && 'filled', st.b && 'bold'];
    root.querySelectorAll('[data-a]').forEach(b => b.classList.toggle('on', on.includes(b.dataset.a)));
    root.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === (sel ? sel.c : color)));
    root.classList.toggle('light', light);
    root.dataset.theme = state.settings.dark ? 'dark' : 'light';
  }

  function commitText() {
    if (!editor) return;
    const { el, obj, isNew } = editor;
    editor = null;
    const text = el.value.replace(/\s+$/, '');
    el.remove();
    if (text !== obj.text || isNew) {
      if (text || !isNew) remember();
      const i = items.indexOf(obj);
      if (!text) { if (i >= 0) items.splice(i, 1); if (sel === obj) { sel = null; setUI(); } }
      else { obj.text = text; if (i < 0) items.push(obj); }
    }
    changed();
  }

  function editText(obj, isNew) {
    commitText();
    const el = document.createElement('textarea');
    el.value = obj.text;
    el.style.cssText = `left:${obj.x * cam.z + cam.x}px;top:${obj.y * cam.z + cam.y}px;font:${obj.b ? 'bold ' : ''}${obj.size * cam.z}px ${FONTS[obj.f] || FONTS.Sans};color:${ink(obj.c)}`;
    root.appendChild(el);
    editor = { el, obj, isNew };
    el.onblur = commitText;
    el.focus();
    setTimeout(() => el.focus(), 30);
    draw();
  }

  function place(o) {
    remember();
    const b = box(o);
    o.x = (innerWidth / 2 - cam.x) / cam.z - b.w / 2; o.y = (innerHeight / 2 - cam.y) / cam.z - b.h / 2;
    items.push(o); sel = o; tool = 'select'; cat = 'move'; setUI(); changed();
  }

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (editor) { commitText(); return; }
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    if (pointers.size === 2) {
      // second finger: cancel the stroke in progress and pinch/pan instead
      if (drag && drag.made) items.pop();
      drag = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, cam: { ...cam } };
      return draw();
    }
    if (pointers.size > 2) return;
    const p = world(e);
    if (tool === 'hand' || e.button === 1) drag = { kind: 'pan', sx: e.clientX - cam.x, sy: e.clientY - cam.y };
    else if (tool === 'select') {
      const b = sel && items.includes(sel) && box(sel), r = 18 / cam.z;
      if (b && sel.t !== 'path' && Math.hypot(local(sel, p)[0] - b.x - b.w, local(sel, p)[1] - b.y - b.h) < r) drag = { kind: 'size', p, o: { ...sel }, before: snap() };
      else { sel = hit(p) || null; if (sel) drag = { kind: 'move', p, o: { ...sel }, before: snap() }; else drag = { kind: 'pan', sx: e.clientX - cam.x, sy: e.clientY - cam.y }; }
    } else if (tool === 'text') {
      const o = hit(p);
      sel = o && o.t === 'text' ? o : null;
      if (sel) editText(sel, false);
      else editText({ t: 'text', x: p[0], y: p[1], text: '', c: color, size: 16 + size * 2, f: font, b: bold, al: alpha }, true);
    } else if (tool === 'fill') {
      const o = hit(p);
      if (o && o.t !== 'img') { remember(); Object.assign(o, { c: color }, o.t === 'shape' ? { fill: true } : {}); changed(); }
    } else if (tool === 'picker') {
      const d = devicePixelRatio || 1, q = ctx.getImageData(e.clientX * d, e.clientY * d, 1, 1).data;
      if (q[3]) { color = '#' + [q[0], q[1], q[2]].map(v => v.toString(16).padStart(2, '0')).join(''); tool = 'pen'; setUI(); }
    } else {
      remember(); sel = null;
      const o = SHAPES[tool]
        ? { t: 'shape', s: tool, x: p[0], y: p[1], w: 0, h: 0, c: color, lw: size, fill: filled, al: alpha }
        : { t: 'path', tool, x: 0, y: 0, pts: [p], c: color, w: size, al: alpha };
      items.push(o); drag = { kind: 'draw', made: true, o };
    }
    draw();
  });

  cv.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, e);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      zoom(pinch.cam, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, pinch.mx, pinch.my, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      return;
    }
    if (!drag) return;
    const p = world(e), o = drag.o;
    if (drag.kind === 'pan') { cam.x = e.clientX - drag.sx; cam.y = e.clientY - drag.sy; }
    else if (drag.kind === 'draw') { if (o.t === 'path') o.pts.push(p); else { o.w = p[0] - o.x; o.h = p[1] - o.y; } }
    else if (drag.kind === 'move') { sel.x = o.x + p[0] - drag.p[0]; sel.y = o.y + p[1] - drag.p[1]; drag.moved = true; }
    else {
      const [cx, cy] = mid(o), a = local(o, drag.p), q = local(o, p);
      if (o.t === 'shape') {
        const kx = Math.abs(a[0] - cx) > 1 ? (q[0] - cx) / (a[0] - cx) : 1, ky = Math.abs(a[1] - cy) > 1 ? (q[1] - cy) / (a[1] - cy) : 1;
        Object.assign(sel, { w: o.w * kx, h: o.h * ky, x: cx - o.w * kx / 2, y: cy - o.h * ky / 2 });
      } else {
        const k = Math.max(0.1, Math.hypot(q[0] - cx, q[1] - cy) / (Math.hypot(a[0] - cx, a[1] - cy) || 1));
        if (sel.t === 'text') { sel.size = o.size * k; const b = box(sel); sel.x = cx - b.w / 2; sel.y = cy - b.h / 2; }
        else Object.assign(sel, { w: o.w * k, h: o.h * k, x: cx - o.w * k / 2, y: cy - o.h * k / 2 });
      }
      drag.moved = true;
    }
    draw();
  });

  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag) {
      if (drag.moved) { past.push(drag.before); future = []; }
      drag = null;
    }
    setUI(); changed();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('dblclick', (e) => { const o = tool === 'select' && hit(world(e)); if (o && o.t === 'text') editText(o, false); });

  function zoom(from, k, ox, oy, nx, ny) {
    const z = Math.min(8, Math.max(0.05, from.z * k)), r = z / from.z;
    cam = { z, x: nx - (ox - from.x) * r, y: ny - (oy - from.y) * r };
    draw();
  }
  cv.addEventListener('wheel', (e) => {
    e.preventDefault(); commitText();
    if (e.ctrlKey || e.metaKey) zoom(cam, Math.exp(-e.deltaY / 200), e.clientX, e.clientY, e.clientX, e.clientY);
    else { cam.x -= e.deltaX; cam.y -= e.deltaY; draw(); }
  }, { passive: false });

  function fit() {
    if (!items.length) { cam = { x: 0, y: 0, z: 1 }; return draw(); }
    const bs = items.map(box), x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
    const w = Math.max(...bs.map(b => b.x + b.w)) - x || 1, h = Math.max(...bs.map(b => b.y + b.h)) - y || 1;
    const z = Math.min(1, (innerWidth - 40) / w, (innerHeight - 200) / h);
    cam = { z, x: (innerWidth - w * z) / 2 - x * z, y: (innerHeight - h * z) / 2 - y * z };
    draw();
  }

  function save() {
    if (!note) return;
    clearTimeout(timer);
    const title = $('#wbtitle').value.trim(), folderId = note.folderId;
    const exists = state.notes.some(n => n === note);
    if (!exists && !items.length && !title) return;
    const next = { title, folderId, board: { items, cam, light }, html: escapeHtml(items.filter(o => o.t === 'text').map(o => o.text).join(' ')) || '🎨 Whiteboard' };
    if (JSON.stringify(next) === JSON.stringify({ title: note.title, folderId: note.folderId, board: note.board, html: note.html })) return;
    Object.assign(note, next, { updatedAt: Date.now() });
    if (!exists) state.notes.unshift(note);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { showToast('Storage full: board not saved. Remove some images.'); }
    renderNotes();
  }

  function close() { commitText(); save(); note = items = null; cache.clear(); root.classList.remove('open'); }

  function sheet(html, onPick) {
    const d = document.createElement('div');
    d.className = 'overlay open'; d.style.zIndex = 2600;
    d.innerHTML = `<div class="modal-sheet">${html}</div>`;
    d.onclick = (e) => { const k = e.target.closest('[data-k]'); if (k || e.target === d) d.remove(); if (k) onPick(k.dataset.k); };
    document.body.appendChild(d);
  }
  const row = (k, i, t, sub, danger) => `<button class="btn-secondary" data-k="${k}" style="display:flex;align-items:center;gap:14px;width:100%;margin-top:8px;text-align:left;${danger ? 'color:var(--danger)' : ''}">${icon(i)}<span style="flex:1"><b>${t}</b>${sub ? `<br><span style="font-size:12px;color:var(--text-muted)">${sub}</span>` : ''}</span></button>`;

  async function remove(n) {
    if (!await askConfirm('Delete whiteboard?', `"${n.title || 'Untitled board'}" will be permanently deleted.`)) return false;
    state.notes = state.notes.filter(x => x.id !== n.id); saveState(); renderNotes();
    return true;
  }

  function more() {
    const folders = [{ id: '', name: 'No folder' }, ...state.noteFolders];
    sheet('<div class="modal-title">Board options</div>'
      + row('theme', 'contrast', light ? 'Black board' : 'White board')
      + row('fit', 'center_focus_strong', 'Fit everything on screen')
      + row('folder', 'folder', 'Folder: ' + escapeHtml(folders.find(f => f.id === note.folderId)?.name || 'No folder'), 'Tap to move to the next folder')
      + row('delete', 'delete', 'Delete whiteboard', '', true), async (k) => {
        if (k === 'theme') { light = !light; setUI(); changed(); }
        if (k === 'fit') fit();
        if (k === 'folder') { note.folderId = folders[(folders.findIndex(f => f.id === note.folderId) + 1) % folders.length].id; if (state.notes.includes(note)) saveState(); renderNotes(); more(); }
        if (k === 'delete' && await remove(note)) { clearTimeout(timer); note = items = null; root.classList.remove('open'); }
      });
  }

  const restyle = (patch) => { remember(); Object.assign(sel, patch); changed(); setUI(); };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const { a, c, e: emo, reset } = t.dataset;
    commitText();
    if (reset) {
      if (sel) restyle({ tsize: { size: 24 }, rot: { r: 0 }, al: { al: 1 } }[reset]);
      else { if (reset === 'size') size = 4; else alpha = 1; setUI(); }
      return;
    }
    if (c) { if (sel) restyle({ c }); else { color = c; setUI(); } }
    else if (emo) place({ t: 'text', text: emo, x: 0, y: 0, c: 'auto', size: 64 });
    else if (a.startsWith('cat:')) {
      const k = a.slice(4);
      shown = k !== cat || !shown || !!sel; cat = k; sel = null;
      tool = k === 'text' ? 'text' : last[k] || 'select';
      setUI(); draw();
    }
    else if (a.startsWith('t:')) { tool = last[cat] = a.slice(2); if (cat === 'draw' || cat === 'move') shown = cat === 'draw'; setUI(); }
    else if (a.startsWith('f:')) { if (sel) restyle({ f: a.slice(2) }); else { font = a.slice(2); setUI(); } }
    else if (a === 'bold') { if (sel) restyle({ b: !sel.b }); else { bold = !bold; setUI(); } }
    else if (a === 'edit' && sel) editText(sel, false);
    else if (a === 'filled') { filled = !filled; setUI(); }
    else if (a === 'back') close();
    else if (a === 'undo' && past.length) { future.push(snap()); items = past.pop(); sel = null; setUI(); changed(); }
    else if (a === 'redo' && future.length) { past.push(snap()); items = future.pop(); sel = null; setUI(); changed(); }
    else if (a === 'more') more();
    else if (a === 'image') $('input[type=file]').click();
    else if (sel && (a === 'rl' || a === 'rr')) restyle({ r: (sel.r || 0) + (a === 'rl' ? -1 : 1) * Math.PI / 2 });
    else if (sel && ['del', 'front', 'backz', 'dup'].includes(a)) {
      remember();
      if (a === 'dup') { sel = { ...sel, x: sel.x + 24, y: sel.y + 24 }; items.push(sel); }
      else { items.splice(items.indexOf(sel), 1); if (a === 'front') items.push(sel); else if (a === 'backz') items.unshift(sel); else sel = null; }
      setUI(); changed();
    }
  });

  let held = false;
  root.addEventListener('input', (e) => {
    const k = e.target.dataset.i, v = e.target.value;
    if (!k) return;
    if (sel) {
      if (!held) { remember(); held = true; }
      if (k === 'tsize') sel.size = +v; else if (k === 'rot') sel.r = v * Math.PI / 180; else if (k === 'al') sel.al = v / 100; else if (k === 'color') sel.c = v;
      changed();
    } else if (k === 'size') size = +v; else if (k === 'al') alpha = v / 100; else color = v;
  });
  root.addEventListener('change', () => { held = false; });
  $('#wbtitle').onchange = save;

  $('input[type=file]').onchange = async (e) => {
    for (const f of e.target.files) {
      try {
        const bmp = await createImageBitmap(f), k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const w = Math.min(c.width, innerWidth * 0.7) / cam.z;
        place({ t: 'img', src: c.toDataURL('image/webp', 0.8), x: 0, y: 0, w, h: w * c.height / c.width });
      } catch { showToast('Could not add that image'); }
    }
    e.target.value = '';
  };

  addEventListener('resize', draw);
  addEventListener('pagehide', () => { commitText(); save(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
  addEventListener('keydown', (e) => {
    if (!note || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); $(`[data-a="${k === 'y' || e.shiftKey ? 'redo' : 'undo'}"]`).click(); }
    else if (k === 'delete' || k === 'backspace') $('[data-a="del"]').click();
  });

  function open(id) {
    note = state.notes.find(n => n.id === id) || { id: 'n' + Date.now(), type: 'board', title: '', folderId: activeNoteFolder === 'all' ? '' : activeNoteFolder, html: '' };
    const b = note.board ? cloneObj(note.board) : {};
    items = b.items || []; cam = b.cam || { x: 0, y: 0, z: 1 }; light = b.light ?? !state.settings.dark;
    past = []; future = []; cat = 'draw'; tool = last.draw; shown = false; sel = drag = pinch = null; pointers.clear();
    $('#wbtitle').value = note.title;
    root.classList.add('open'); setUI(); draw();
  }

  function choose() {
    sheet('<div class="modal-title">Create</div>' + row('note', 'edit_note', 'Note', 'Text, checklists and images') + row('board', 'draw', 'Whiteboard', 'Infinite canvas to sketch and plan'),
      (k) => k === 'note' ? openNoteEditor(null) : open(null));
  }

  window.NoteyBoard = { open, choose, remove: (id) => remove(state.notes.find(n => n.id === id)) };
})();
