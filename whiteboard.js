/* Infinite whiteboard notes — Paint-style ribbon, mobile only.
   Uses state, saveState, renderNotes, askConfirm, showToast, escapeHtml from index.html. */
(() => {
  const $ = (s) => root.querySelector(s);
  const icon = (n) => `<span class="material-symbols-rounded">${n}</span>`;
  const btn = (a, i, t, label, extra = '') => `<button data-a="${a}" title="${t}" ${extra}>${icon(i)}${label ? `<small>${t}</small>` : ''}</button>`;

  const BRUSHES = { marker: ['brush', 'Marker'], calligraphy: ['stylus', 'Calligraphy'], spray: ['grain', 'Spray'] };
  const SHAPE_SVG = {
    line: '<path d="M4 20L20 4"/>',
    arrow: '<path d="M4 20L20 4M10 4h10v10"/>',
    rect: '<rect x="4" y="6" width="16" height="12"/>',
    roundrect: '<rect x="4" y="6" width="16" height="12" rx="4"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="6"/>',
    triangle: '<path d="M12 4L21 20H3Z"/>',
    rtriangle: '<path d="M5 4V20H21Z"/>',
    diamond: '<path d="M12 3L21 12L12 21L3 12Z"/>',
    pentagon: '<path d="M12 3L21 10L17.5 20.5H6.5L3 10Z"/>',
    hexagon: '<path d="M7 4H17L22 12L17 20H7L2 12Z"/>',
    star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6L3.3 9.3l6.1-.7z"/>',
    heart: '<path d="M12 20S4 14.5 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5.5-8 11-8 11z"/>'
  };
  const SHAPE_LIST = Object.keys(SHAPE_SVG);
  const FONTS = { Sans: 'Inter, sans-serif', Serif: 'Georgia, serif', Mono: 'monospace', Hand: 'cursive' };
  // Paint-like palette (2 rows) + a third row of recently used custom colours
  const PALETTE = ['auto', '#7f7f7f', '#880015', '#ed1c24', '#ff7f27', '#fff200', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4',
                   '#ffffff', '#c3c3c3', '#b97a57', '#ffaec9', '#ffc90e', '#efe4b0', '#b5e61d', '#99d9ea', '#7092be', '#c8bfe7'];
  const swBg = (c) => c === 'auto' ? 'linear-gradient(135deg,#fff 50%,#000 50%)' : c;
  const dpr = () => Math.min(devicePixelRatio || 1, 2);   // 3x phone screens are costly and 2x is plenty for strokes

  const css = document.createElement('style');
  css.textContent = `
  #wb{position:fixed;inset:0;z-index:2500;display:none;touch-action:none;background:#000;color:var(--text);font-family:var(--font);user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
  #wb.open{display:block} #wb.light{background:#fff}
  #wb canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
  /* solid glass: the canvas under these changes every frame, so no live backdrop blur here */
  .wbs{background:var(--glass-sheet-solid);box-shadow:var(--glass-hi),var(--glass-shadow)}
  #wb button{border:0;background:none;color:inherit;font:inherit;border-radius:14px;min-width:40px;height:40px;flex:none;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;transition:transform .2s var(--ease-out),background .15s}
  #wb button:active{transform:scale(.88)} #wb button.on{background:var(--accent);color:var(--on-accent)}
  #wb button.dis{opacity:.32;pointer-events:none}
  #wb small{font-size:9.5px;font-weight:600;line-height:1}
  .wbtop{position:absolute;left:8px;right:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:3;display:flex;align-items:center;gap:2px;padding:5px;border-radius:22px}
  #wbtitle{flex:1;min-width:0;background:none;border:0;color:inherit;font:700 17px var(--font);outline:0;user-select:text;padding:0 6px}
  #wbbottom{position:absolute;left:0;right:0;bottom:0;z-index:3;display:flex;flex-direction:column;gap:6px;padding:0 6px calc(6px + env(safe-area-inset-bottom,0px));pointer-events:none}
  #wbbottom>*{pointer-events:auto}
  #wb .grab{align-self:center;width:64px;min-width:64px;height:22px;border-radius:12px;flex-direction:row}
  #wb .grab .material-symbols-rounded{font-size:20px}
  #wb .grab i{width:12px;height:12px;border-radius:50%;margin-left:4px;border:1.5px solid var(--glass-field-border)}
  #wbpanel{border-radius:20px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;max-height:34vh;overflow:auto}
  #wbpanel:empty{display:none}
  .wbrow{display:flex;gap:4px;align-items:center;overflow-x:auto;flex:none;scrollbar-width:none;font-size:12px}
  .wbrow::-webkit-scrollbar{display:none}
  .wbrow.duo{flex-direction:column;align-items:stretch;gap:2px;overflow:visible}
  .rg{flex:1;min-width:0;display:flex;align-items:center;gap:6px}
  .rg span{color:var(--text-muted);font-size:11.5px;font-weight:600;width:44px;flex:none}
  #wb .rs{min-width:30px;width:30px;height:30px;border-radius:50%;color:var(--text-muted)}
  #wb .rs .material-symbols-rounded{font-size:19px}
  .rg input[type=range]{flex:1;min-width:50px;accent-color:var(--accent)}
  .rg b{width:36px;text-align:right;font-size:11.5px;font-variant-numeric:tabular-nums;flex:none}
  #wb .seg button{flex-direction:row;gap:6px;padding:0 14px;height:34px;border:1px solid var(--glass-field-border);font-size:12.5px;font-weight:600}
  #wb .opt{min-width:56px;height:46px}
  #wb .emo{flex-wrap:wrap;max-height:26vh;overflow:auto} #wb .emo button{font-size:26px;min-width:42px;height:42px}
  .wbribbon{border-radius:24px;display:flex;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;padding:6px 2px 5px}
  .wbribbon::-webkit-scrollbar{display:none}
  .wbg2{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:0 8px;border-right:1px solid var(--glass-field-border)}
  .wbg2:last-child{border-right:0}
  .wbg2 .gi{display:grid;grid-auto-flow:column;grid-template-rows:repeat(2,40px);gap:2px;align-content:center;flex:1}
  .wbg2 h6{margin:3px 0 0;font:600 10px var(--font);color:var(--text-muted);white-space:nowrap}
  #wb .gi .big{grid-row:span 2;width:58px;height:82px;gap:4px}
  #wb .gi .big .material-symbols-rounded{font-size:30px}
  #wb .gi svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
  .colgrp{display:flex!important;grid-template-rows:none;align-items:center;gap:8px!important}
  .ccs{display:flex;flex-direction:column;gap:6px}
  #wb .cc{width:34px;min-width:34px;height:34px;border-radius:50%;border:2px solid var(--glass-field-border);position:relative}
  #wb .cc.on{outline:3px solid var(--accent);outline-offset:1px;background-clip:padding-box}
  .pal{display:grid;grid-template-columns:repeat(10,26px);grid-auto-rows:26px;gap:4px;align-content:center}
  #wb .pal button{min-width:26px;width:26px;height:26px;border-radius:50%;border:1.5px solid var(--glass-field-border)}
  #wb .pal button.on{outline:2.5px solid var(--accent);outline-offset:1px}
  #wb .pal button.ph{border-style:dashed;opacity:.5;pointer-events:none}
  #wb .wheel{width:36px;min-width:36px;height:36px;border-radius:50%;background:conic-gradient(red,#ff0,lime,cyan,blue,#f0f,red);border:2px solid var(--glass-field-border)}
  #wb.fold #wbpanel,#wb.fold .wbribbon{display:none}
  #wb textarea{position:absolute;z-index:1;background:transparent;border:1px dashed var(--accent);line-height:1.25;padding:0;min-width:180px;min-height:2.5em;white-space:pre;outline:0;user-select:text}`;
  document.head.appendChild(css);

  const group = (id, label, inner, cls = '') => `<section class="wbg2" data-g="${id}"><div class="gi ${cls}">${inner}</div><h6>${label}</h6></section>`;
  const shapeBtn = (k) => `<button data-a="t:${k}" title="${k}"><svg viewBox="0 0 24 24">${SHAPE_SVG[k]}</svg></button>`;
  const ribbon = [
    group('select', 'Selection', btn('t:select', 'arrow_selector_tool', 'Select') + btn('t:hand', 'pan_tool', 'Pan')),
    group('image', 'Image', btn('image', 'add_photo_alternate', 'Insert image') + btn('emoji', 'add_reaction', 'Icons')
      + btn('rl', 'rotate_left', 'Rotate left', false, 'data-sel') + btn('rr', 'rotate_right', 'Rotate right', false, 'data-sel')),
    group('tools', 'Tools', btn('t:pen', 'edit', 'Pencil') + btn('t:highlighter', 'ink_highlighter', 'Highlighter') + btn('t:fill', 'format_color_fill', 'Fill') + btn('t:text', 'title', 'Text')
      + btn('t:eraser', 'ink_eraser', 'Eraser') + btn('t:picker', 'colorize', 'Colour picker') + btn('t:zoom', 'zoom_in', 'Magnifier')),
    group('brushes', 'Brushes', `<button class="big" data-a="brushes" title="Brushes"><span class="material-symbols-rounded" id="brushIc">ink_highlighter</span><small>Brush ▾</small></button>`),
    group('shapes', 'Shapes', SHAPE_LIST.map(shapeBtn).join('')),
    group('colours', 'Colours', `<div class="ccs"><button class="cc" id="cc1" data-a="tgt:1" title="Colour 1 (outline, ink)"></button><button class="cc" id="cc2" data-a="tgt:2" title="Colour 2 (shape fill)"></button></div>`
      + `<div class="pal" id="pal">${PALETTE.map(c => `<button data-c="${c}" title="${c}" style="background:${swBg(c)}"></button>`).join('')}<span id="rec" style="display:contents"></span></div>`
      + `<button class="wheel" data-a="wheel" title="Custom colour"></button><input type="color" id="wbwheel" data-i="wheel" hidden>`, 'colgrp'),
    group('layers', 'Layers', btn('front', 'flip_to_front', 'Bring to front', false, 'data-sel') + btn('backz', 'flip_to_back', 'Send to back', false, 'data-sel')
      + btn('dup', 'content_copy', 'Duplicate', false, 'data-sel'))
  ].join('');

  const root = document.createElement('div');
  root.id = 'wb';
  root.innerHTML = `<canvas></canvas>
  <div class="wbtop wbs">${btn('back', 'arrow_back', 'Back')}<input id="wbtitle" placeholder="Untitled board">${btn('undo', 'undo', 'Undo')}${btn('redo', 'redo', 'Redo')}${btn('del', 'delete', 'Delete selected', false, 'data-sel')}${btn('more', 'more_horiz', 'Board options')}</div>
  <div id="wbbottom">
    <button class="grab wbs" data-a="fold" title="Hide or show tools">${icon('expand_more')}<i id="grabDot"></i></button>
    <div id="wbpanel" class="wbs"></div>
    <div class="wbribbon wbs">${ribbon}</div>
  </div>
  <input type="file" accept="image/*" multiple hidden>`;
  document.body.appendChild(root);

  let cv = $('canvas'), ctx = cv.getContext('2d');
  const cache = new Map();
  let note, items, cam, light, tool = 'pen', color = 'auto', fcolor = 'auto', tgt = 1, brush = 'marker', size = 4, filled = false;
  let popup = null, font = 'Sans', bold = false, alpha = 1, zoomOut = false, sel = null, drag = null, pinch = null, editor = null, past = [], future = [], timer;
  const locked = () => !!state.settings.keepRatio;
  // Shift-drag behaviour: equal width and height; lines and arrows snap to 45° steps.
  const constrain = (s, dx, dy) => {
    if (s === 'line' || s === 'arrow') {
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy);
      return [l * Math.cos(a), l * Math.sin(a)];
    }
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    return [dx < 0 ? -m : m, dy < 0 ? -m : m];
  };
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('notey_wb_recent') || '[]').slice(0, 10); } catch {}
  const pointers = new Map();
  let base = null, spare = null, raf = 0;

  const ink = (c) => c === 'auto' ? (light ? '#111111' : '#ffffff') : c;
  const world = (e) => [(e.clientX - cam.x) / cam.z, (e.clientY - cam.y) / cam.z];
  const snap = () => items.map(o => ({ ...o }));
  const remember = () => { past.push(snap()); if (past.length > 60) past.shift(); future = []; };
  const changed = () => { draw(); clearTimeout(timer); timer = setTimeout(save, 600); };
  const isBrush = (t) => t in BRUSHES;
  const isShape = (t) => SHAPE_LIST.includes(t);

  function box(o) {
    if (o.t === 'path') {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [px, py] of o.pts) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
      return { x: x0 + o.x - o.w, y: y0 + o.y - o.w, w: x1 - x0 + o.w * 2, h: y1 - y0 + o.w * 2 };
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
      if (o.tool === 'highlighter') {
        ctx.globalAlpha *= 0.4; ctx.lineWidth = o.w * 3.5; ctx.lineCap = 'square'; ctx.lineJoin = 'bevel';
        if (light) ctx.globalCompositeOperation = 'multiply';
      }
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
      else if (o.s === 'roundrect') {
        const X = Math.min(x, x + w), Y = Math.min(y, y + h), W = Math.abs(w), H = Math.abs(h);
        if (ctx.roundRect) ctx.roundRect(X, Y, W, H, Math.min(W, H) * 0.25); else ctx.rect(X, Y, W, H);
      }
      else if (o.s === 'ellipse') ctx.ellipse(cx, cy, Math.abs(w / 2), Math.abs(h / 2), 0, 0, 7);
      else if (o.s === 'triangle') { poly([[.5,0],[1,1],[0,1]]); ctx.closePath(); }
      else if (o.s === 'rtriangle') { poly([[0,0],[1,1],[0,1]]); ctx.closePath(); }
      else if (o.s === 'diamond') { poly([[.5,0],[1,.5],[.5,1],[0,.5]]); ctx.closePath(); }
      else if (o.s === 'pentagon') { poly([[.5,0],[1,.38],[.81,1],[.19,1],[0,.38]]); ctx.closePath(); }
      else if (o.s === 'hexagon') { poly([[.25,0],[.75,0],[1,.5],[.75,1],[.25,1],[0,.5]]); ctx.closePath(); }
      else if (o.s === 'star') {
        poly([...Array(10)].map((_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? .21 : .5; return [.5 + r * Math.cos(a), .5 + r * Math.sin(a)]; }));
        ctx.closePath();
      } else {
        ctx.moveTo(cx, y + h);
        ctx.bezierCurveTo(x - w * .25, y + h * .45, x + w * .15, y - h * .2, cx, y + h * .25);
        ctx.bezierCurveTo(x + w * .85, y - h * .2, x + w * 1.25, y + h * .45, cx, y + h);
      }
      if (o.fill && o.s !== 'line' && o.s !== 'arrow') { if (o.fc && o.fc !== 'auto') ctx.fillStyle = ink(o.fc); ctx.fill(); }
      ctx.stroke();
    }
    ctx.restore();
  }

  function sizeCanvas() {
    const d = dpr(), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return d;
  }

  // Frames are batched with requestAnimationFrame (many pointer events per frame → one repaint).
  function draw() { if (!raf) raf = requestAnimationFrame(render); }

  function render() {
    raf = 0;
    if (!items) return;
    const d = sizeCanvas();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    if (base && drag && drag.kind === 'draw' && base.width === cv.width && base.height === cv.height) {
      // while drawing, everything already on the board is a cached bitmap: only the live stroke is re-painted
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
      paint(drag.o);
    } else {
      ctx.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
      items.forEach(o => { if (!editor || editor.obj !== o) paint(o); });
    }
    if (sel && items.includes(sel)) {
      const b = box(sel), h = 18 / cam.z;
      ctx.save(); turn(sel);
      ctx.strokeStyle = ctx.fillStyle = '#64b5f6'; ctx.lineWidth = 1.5 / cam.z;
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      if (sel.t !== 'path') ctx.fillRect(b.x + b.w - h / 2, b.y + b.h - h / 2, h, h);
      // rotate handle: tap = +45°, drag = free rotate
      const hr = 14 / cam.z, hx = b.x + b.w / 2, hy = b.y - 32 / cam.z;
      ctx.beginPath(); ctx.moveTo(hx, b.y); ctx.lineTo(hx, hy + hr); ctx.stroke();
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.fill();
      ctx.strokeStyle = ctx.fillStyle = '#0d2b45'; ctx.lineWidth = 2 / cam.z; ctx.lineCap = 'round';
      const ar = hr * 0.5, ea = 4.5;
      ctx.beginPath(); ctx.arc(hx, hy, ar, -0.5, ea); ctx.stroke();
      const ex = hx + ar * Math.cos(ea), ey = hy + ar * Math.sin(ea), tx = -Math.sin(ea), ty = Math.cos(ea);
      ctx.beginPath();
      ctx.moveTo(ex + tx * hr * 0.4, ey + ty * hr * 0.4);
      ctx.lineTo(ex - ty * hr * 0.3, ey + tx * hr * 0.3);
      ctx.lineTo(ex + ty * hr * 0.3, ey - tx * hr * 0.3);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function makeBase(except) {
    const d = sizeCanvas();
    const main = ctx;
    base = spare || (spare = document.createElement('canvas'));   // reuse: allocating a screen-sized bitmap per stroke is slow
    base.width = cv.width; base.height = cv.height;                // (also clears it)
    ctx = base.getContext('2d');
    ctx.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
    items.forEach(o => { if (o !== except && (!editor || editor.obj !== o)) paint(o); });
    ctx = main;
  }

  const hit = ([px, py]) => [...items].reverse().find(o => {
    if (o.tool === 'eraser') return false;
    const b = box(o), m = 8 / cam.z, [x, y] = local(o, [px, py]);
    return x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m;
  });

  const rng = (k, label, min, max, v, unit = '') => `<div class="rg"><span>${label}</span><input type="range" data-i="${k}" min="${min}" max="${max}" value="${Math.round(v)}"><b class="v" data-u="${unit}">${Math.round(v)}${unit}</b><button class="rs" data-reset="${k}" title="Reset to default">${icon('restart_alt')}</button></div>`;
  const ratioRow = () => `<div class="wbrow seg"><button data-a="ratio" class="${locked() ? 'on' : ''}" aria-pressed="${locked()}">${icon(locked() ? 'check_box' : 'check_box_outline_blank')}Keep proportions</button></div>`;
  const DEFAULTS = { size: 4, al: 100, tsize: 24, rot: 0 };
  const fontRow = (f, b) => `<div class="wbrow">${Object.keys(FONTS).map(n => `<button data-a="f:${n}" class="${n === f ? 'on' : ''}" style="font-family:${FONTS[n]};padding:0 12px">${n}</button>`).join('')}<button data-a="bold" class="${b ? 'on' : ''}"><b>B</b></button></div>`;
  const seg = (on, a, b) => `<div class="wbrow seg"><button data-a="fillOff" class="${on ? '' : 'on'}">${icon('check_box_outline_blank')}Outline</button><button data-a="fillOn" class="${on ? 'on' : ''}">${icon('square')}Filled</button></div>`;

  function panelHtml() {
    if (popup === 'emoji') return `<div class="wbrow emo">${NOTEY_ICONS.STICKERS.map(n => `<button data-s="${n}" aria-label="${n}">${NOTEY_ICONS.svg(n, '24px')}</button>`).join('')}</div>`;
    if (popup === 'brushes') return `<div class="wbrow">${Object.entries(BRUSHES).map(([k, [i, t]]) => `<button class="opt ${tool === k ? 'on' : ''}" data-a="t:${k}" title="${t}">${icon(i)}<small>${t}</small></button>`).join('')}</div>`
      + rng('size', 'Size', 1, 60, size) + rng('al', 'Opacity', 10, 100, alpha * 100, '%');
    if (sel) {
      let h = '';
      if (sel.t === 'text') h += fontRow(sel.f || 'Sans', sel.b) + rng('tsize', 'Size', 8, 200, sel.size);
      if (sel.t === 'shape') h += seg(sel.fill) + ratioRow();
      h += `<div class="wbrow duo">${rng('rot', 'Rotate', -180, 180, ((((sel.r || 0) * 180 / Math.PI + 180) % 360) + 360) % 360 - 180, '°')}${rng('al', 'Opacity', 10, 100, (sel.al ?? 1) * 100, '%')}</div>`;
      return h;
    }
    if (tool === 'pen' || tool === 'highlighter' || isBrush(tool)) return `<div class="wbrow duo">${rng('size', 'Size', 1, 60, size)}${rng('al', 'Opacity', 10, 100, alpha * 100, '%')}</div>`;
    if (tool === 'eraser') return rng('size', 'Size', 1, 60, size);
    if (isShape(tool)) return seg(filled) + ratioRow() + `<div class="wbrow duo">${rng('size', 'Outline', 1, 40, size)}${rng('al', 'Opacity', 10, 100, alpha * 100, '%')}</div>`;
    if (tool === 'text') return fontRow(font, bold) + rng('size', 'Size', 1, 60, size);
    if (tool === 'zoom') return `<div class="wbrow seg"><button data-a="zin" class="${zoomOut ? '' : 'on'}">${icon('zoom_in')}Zoom in</button><button data-a="zout" class="${zoomOut ? 'on' : ''}">${icon('zoom_out')}Zoom out</button><button data-a="fit">${icon('center_focus_strong')}Fit</button></div>`;
    return '';
  }

  let lastPanel = '';
  function activeColor() {
    if (sel) return tgt === 2 && sel.t === 'shape' ? (sel.fc || 'auto') : sel.c;
    return tgt === 2 ? fcolor : color;
  }
  function renderRecents() {
    $('#rec').innerHTML = [...Array(10)].map((_, i) => recent[i]
      ? `<button data-c="${recent[i]}" style="background:${recent[i]}" title="${recent[i]}"></button>` : `<button class="ph" disabled></button>`).join('');
  }

  function setUI() {
    const h = panelHtml();
    if (h !== lastPanel) { $('#wbpanel').innerHTML = h; lastPanel = h; }
    root.querySelectorAll('.wbribbon [data-a], .wbtop [data-a]').forEach(b => {
      const a = b.dataset.a;
      b.classList.toggle('on', a === 't:' + tool || (a === 'brushes' && isBrush(tool)) || (a === 'emoji' && popup === 'emoji') || (a === 'tgt:' + tgt));
    });
    $('#brushIc').textContent = BRUSHES[isBrush(tool) ? tool : brush][0];
    root.querySelectorAll('[data-sel]').forEach(b => b.classList.toggle('dis', !sel));
    const ac = activeColor();
    root.querySelectorAll('#pal [data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === ac));
    $('#cc1').style.background = swBg(sel ? sel.c : color);
    $('#cc2').style.background = swBg(sel && sel.t === 'shape' ? (sel.fc || 'auto') : fcolor);
    $('#grabDot').style.background = swBg(sel ? sel.c : color);
    root.querySelector('.grab .material-symbols-rounded').textContent = root.classList.contains('fold') ? 'expand_less' : 'expand_more';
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
    items.push(o); sel = o; tool = 'select'; popup = null; setUI(); changed();
  }

  function pickColor(c) {
    if (sel) {
      if (sel.t === 'img') return;
      if (tgt === 2 && sel.t === 'shape') restyle({ fc: c, fill: true }); else restyle({ c });
    } else if (tgt === 2) fcolor = c; else color = c;
    setUI();
  }

  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (editor) { commitText(); return; }
    cv.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    if (pointers.size === 2) {
      // second finger: cancel the stroke in progress and pinch/pan instead
      if (drag && drag.made) items.pop();
      drag = null; base = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, cam: { ...cam } };
      return draw();
    }
    if (pointers.size > 2) return;
    if (popup) { popup = null; setUI(); }
    const p = world(e);
    if (tool === 'hand' || e.button === 1) drag = { kind: 'pan', sx: e.clientX - cam.x, sy: e.clientY - cam.y };
    else if (tool === 'select') {
      const b = sel && items.includes(sel) && box(sel), r = 18 / cam.z;
      let rh = false;
      if (b) {
        const lp = local(sel, p);
        if (Math.hypot(lp[0] - (b.x + b.w / 2), lp[1] - (b.y - 32 / cam.z)) < 24 / cam.z) {
          const [cx, cy] = mid(sel);
          rh = true; drag = { kind: 'rot', a0: Math.atan2(p[1] - cy, p[0] - cx), r0: sel.r || 0, before: snap(), o: { ...sel } };
        }
      }
      if (rh) { /* rotate handle grabbed */ }
      else if (b && sel.t !== 'path' && Math.hypot(local(sel, p)[0] - b.x - b.w, local(sel, p)[1] - b.y - b.h) < r) drag = { kind: 'size', p, o: { ...sel }, before: snap() };
      else { sel = hit(p) || null; if (sel) drag = { kind: 'move', p, o: { ...sel }, before: snap() }; else drag = { kind: 'pan', sx: e.clientX - cam.x, sy: e.clientY - cam.y }; }
      setUI();
    } else if (tool === 'text') {
      const o = hit(p);
      sel = o && o.t === 'text' ? o : null;
      if (sel) editText(sel, false);
      else editText({ t: 'text', x: p[0], y: p[1], text: '', c: color, size: 16 + size * 2, f: font, b: bold, al: alpha }, true);
    } else if (tool === 'fill') {
      const o = hit(p);
      if (o && o.t !== 'img') { remember(); Object.assign(o, o.t === 'shape' ? { fill: true, fc: color } : { c: color }); changed(); }
    } else if (tool === 'picker') {
      const d = dpr(), q = ctx.getImageData(Math.round(e.clientX * d), Math.round(e.clientY * d), 1, 1).data;
      if (q[3]) { const c = '#' + [q[0], q[1], q[2]].map(v => v.toString(16).padStart(2, '0')).join(''); if (tgt === 2) fcolor = c; else color = c; tool = 'pen'; setUI(); }
    } else if (tool === 'zoom') {
      zoom(cam, zoomOut ? 0.5 : 2, e.clientX, e.clientY, e.clientX, e.clientY);
    } else {
      remember(); sel = null;
      const o = isShape(tool)
        ? { t: 'shape', s: tool, x: p[0], y: p[1], w: 0, h: 0, c: color, fc: fcolor, lw: size, fill: filled, al: alpha }
        : { t: 'path', tool, x: 0, y: 0, pts: [p], c: color, w: size, al: alpha };
      items.push(o); drag = { kind: 'draw', made: true, o };
      makeBase(o);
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
    else if (drag.kind === 'draw') { if (o.t === 'path') o.pts.push(p); else { const dx = p[0] - o.x, dy = p[1] - o.y; [o.w, o.h] = locked() ? constrain(o.s, dx, dy) : [dx, dy]; } }
    else if (drag.kind === 'rot') {
      const [cx, cy] = mid(drag.o);
      let r = drag.r0 + Math.atan2(p[1] - cy, p[0] - cx) - drag.a0;
      if (Math.abs(r - drag.r0) > 0.05) drag.moved = true;
      const st = Math.PI / 12, k = Math.round(r / st) * st;
      if (Math.abs(r - k) < 0.07) r = k;
      if (drag.moved) sel.r = r;
    }
    else if (drag.kind === 'move') { sel.x = o.x + p[0] - drag.p[0]; sel.y = o.y + p[1] - drag.p[1]; drag.moved = true; }
    else {
      const [cx, cy] = mid(o), a = local(o, drag.p), q = local(o, p);
      if (o.t === 'shape' && !locked()) {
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
      if (drag.kind === 'rot' && !drag.moved) { past.push(drag.before); future = []; sel.r = (drag.r0 || 0) + Math.PI / 4; }
      else if (drag.moved) { past.push(drag.before); future = []; }
      drag = null;
    }
    base = null;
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
    const z = Math.min(1, (innerWidth - 40) / w, (innerHeight - 260) / h);
    cam = { z, x: (innerWidth - w * z) / 2 - x * z, y: (innerHeight - h * z) / 2 - y * z };
    draw();
  }

  function save() {
    if (!note) return;
    clearTimeout(timer);
    const title = $('#wbtitle').value.trim(), folderId = note.folderId;
    const exists = state.notes.some(n => n === note);
    if (!exists && !items.length && !title) return;
    const next = { title, folderId, board: { items, cam, light }, html: escapeHtml(items.filter(o => o.t === 'text').map(o => o.text).join(' ')) || 'Whiteboard' };
    if (JSON.stringify(next) === JSON.stringify({ title: note.title, folderId: note.folderId, board: note.board, html: note.html })) return;
    Object.assign(note, next, { updatedAt: Date.now() });
    if (!exists) state.notes.unshift(note);
    try { if (!saveBlocked) localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { showToast('Storage full: board not saved. Remove some images.'); }
    renderNotes();
  }

  function close() { commitText(); save(); note = items = null; base = spare = null; cache.clear(); root.classList.remove('open'); }

  function sheet(html, onPick) {
    const d = document.createElement('div');
    d.className = 'overlay'; d.style.zIndex = 2600;
    d.innerHTML = `<div class="modal-sheet">${html}</div>`;
    const shut = () => { d.classList.remove('open'); setTimeout(() => d.remove(), 380); };
    d.onclick = (e) => { const k = e.target.closest('[data-k]'); if (k || e.target === d) shut(); if (k) onPick(k.dataset.k); };
    document.body.appendChild(d);
    requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('open')));
  }
  const row = (k, i, t, sub, danger) => `<button class="btn-secondary" data-k="${k}" style="display:flex;align-items:center;gap:14px;width:100%;margin-top:8px;text-align:left;${danger ? 'color:var(--danger)' : ''}">${icon(i)}<span style="flex:1"><b>${t}</b>${sub ? `<br><span style="font-size:12px;color:var(--text-muted)">${sub}</span>` : ''}</span></button>`;

  async function remove(n) {
    if (!await askConfirm('Delete whiteboard?', `"${n.title || 'Untitled board'}" will move to Trash.`)) return false;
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
  const addRecent = (c) => {
    if (!c || PALETTE.includes(c)) return;
    recent = [c, ...recent.filter(x => x !== c)].slice(0, 10);
    try { localStorage.setItem('notey_wb_recent', JSON.stringify(recent)); } catch {}
    renderRecents();
  };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const { a = '', c, s: sticker } = t.dataset;
    if (t.dataset.reset) {
      const k = t.dataset.reset, inp = root.querySelector(`input[data-i="${k}"]`);
      if (inp) { inp.value = DEFAULTS[k]; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (a !== 'wheel') commitText();
    if (c) { pickColor(c); return; }
    if (sticker) {
      const ink = color === 'auto' ? '#7c83f7' : color;
      place({ t: 'img', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(NOTEY_ICONS.svg(sticker, '256', ink)), x: 0, y: 0, w: 80, h: 80 }); return;
    }
    if (a.startsWith('tgt:')) { tgt = +a.slice(4); setUI(); }
    else if (a === 'wheel') $('#wbwheel').click();
    else if (a === 'fold') { root.classList.toggle('fold'); setUI(); }
    else if (a === 'brushes') { popup = popup === 'brushes' ? null : 'brushes'; if (popup && !isBrush(tool)) { tool = brush; sel = null; } setUI(); draw(); }
    else if (a === 'emoji') { popup = popup === 'emoji' ? null : 'emoji'; setUI(); }
    else if (a.startsWith('t:')) {
      const k = a.slice(2);
      tool = k;
      if (k === 'highlighter' && color === 'auto') color = '#fff200';
      if (isBrush(k)) brush = k; else popup = null;
      if (k !== 'select') sel = null;
      setUI(); draw();
    }
    else if (a.startsWith('f:')) { if (sel) restyle({ f: a.slice(2) }); else { font = a.slice(2); setUI(); } }
    else if (a === 'bold') { if (sel) restyle({ b: !sel.b }); else { bold = !bold; setUI(); } }
    else if (a === 'fillOn' || a === 'fillOff') { const v = a === 'fillOn'; if (sel && sel.t === 'shape') restyle({ fill: v }); else { filled = v; setUI(); } }
    else if (a === 'ratio') { state.settings.keepRatio = !locked(); saveState(); setUI(); }
    else if (a === 'zin' || a === 'zout') { zoomOut = a === 'zout'; setUI(); }
    else if (a === 'fit') fit();
    else if (a === 'back') close();
    else if (a === 'undo' && past.length) { future.push(snap()); items = past.pop(); sel = null; setUI(); changed(); }
    else if (a === 'redo' && future.length) { past.push(snap()); items = future.pop(); sel = null; setUI(); changed(); }
    else if (a === 'more') more();
    else if (a === 'image') $('input[type=file]').click();
    else if (sel && (a === 'rl' || a === 'rr')) restyle({ r: (sel.r || 0) + (a === 'rl' ? -1 : 1) * Math.PI / 4 });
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
    if (k === 'wheel') { addRecent(v); pickColor(v); return; }
    const out = e.target.parentElement.querySelector('.v');
    if (out) out.textContent = Math.round(v) + (out.dataset.u || '');
    if (sel) {
      if (!held) { remember(); held = true; }
      if (k === 'tsize') sel.size = +v; else if (k === 'rot') sel.r = v * Math.PI / 180; else if (k === 'al') sel.al = v / 100;
      lastPanel = panelHtml();   // keep the slider the finger is on (no rebuild while dragging)
      changed();
    } else if (k === 'size') size = +v; else if (k === 'al') alpha = v / 100;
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
    past = []; future = []; tool = 'pen'; popup = null; tgt = 1; base = null; lastPanel = ''; sel = drag = pinch = null; pointers.clear();
    root.classList.remove('fold');
    $('#wbtitle').value = note.title;
    renderRecents();
    root.classList.add('open'); setUI(); draw();
    $('.wbribbon').scrollLeft = 0;
  }

  function choose() {
    sheet('<div class="modal-title">Create</div>' + row('note', 'edit_note', 'Note', 'Text, checklists and images') + row('board', 'draw', 'Whiteboard', 'Infinite canvas to sketch and plan'),
      (k) => k === 'note' ? openNoteEditor(null) : open(null));
  }

  window.NoteyBoard = { open, choose, remove: (id) => remove(state.notes.find(n => n.id === id)) };
})();
