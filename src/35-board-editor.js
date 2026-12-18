/* Model-space edits. A drag is one undo step. Unchanged objects are shared
   across local undo steps, including the scene's embedded image files. */
(function () {
  const B = Zen.board, el = Zen.el;
  const tools = [
    ['select', '选择与移动', '<path d="M4 3l16 10-7 1-4 7z"/>'],
    ['pan', '平移画布', '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M5 9l-3 3 3 3M9 19l3 3 3-3M19 9l3 3-3 3"/>'],
    ['rectangle', '矩形', '<rect x="3" y="5" width="18" height="14" rx="2"/>'],
    ['ellipse', '椭圆', '<ellipse cx="12" cy="12" rx="9" ry="8"/>'],
    ['diamond', '菱形', '<path d="M12 2L22 12 12 22 2 12z"/>'],
    ['arrow', '箭头', '<path d="M4 20L20 4M9 4h11v11"/>'],
    ['line', '直线', '<path d="M4 20L20 4"/>'],
    ['freedraw', '画笔', '<path d="M4 15L16 3l5 5L9 20l-6 1zM13 6l5 5"/>'],
    ['text', '文字', '<path d="M4 8V4h16v4M12 4v16M8 20h8"/>'],
  ];
  const nonce = () => Math.floor(Math.random() * 2147483646) + 1;
  const blank = (type, x, y, strokeColor, strokeWidth) => ({
    id: Zen.uid('shape'), type, x, y, width: 0, height: 0, angle: 0, strokeColor, strokeWidth,
    strokeStyle: 'solid', backgroundColor: 'transparent', fillStyle: 'solid', opacity: 100,
    roughness: 1, strokeSharpness: 'sharp', roundness: null, groupIds: [], frameId: null,
    seed: nonce(), version: 1, versionNonce: nonce(), updated: Date.now(), boundElements: null,
    isDeleted: false, locked: false, link: null,
  });
  const changed = (e, patch) => ({ ...e, ...patch, updated: Date.now(),
    version: B.num(e.version, 0, 0, 1e9) + 1, versionNonce: nonce() });
  const mutable = e => B.drawable(e) && !e.locked;
  function hit(e, x, y, pad) {
    const [l, t, r, b] = B.localBox(e);
    const cx = (l + r) / 2, cy = (t + b) / 2, a = -B.angle(e);
    const u = cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
    const v = cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
    if (u < l - pad || u > r + pad || v < t - pad || v > b + pad) return false;
    if (!['freedraw', 'line', 'arrow', 'draw'].includes(e.type)) return true;
    const px = u - e.x, py = v - e.y;
    return e.points.some(([x1, y1], i) => {
      const [x2, y2] = e.points[i + 1] || [x1, y1], dx = x2 - x1, dy = y2 - y1;
      const k = Zen.clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      return Math.hypot(px - x1 - k * dx, py - y1 - k * dy) <= pad + B.num(e.strokeWidth, 1, 0, 100);
    });
  }
  function related(list, picked) {
    const ids = new Set([picked.id, picked.containerId].filter(Boolean));
    const group = Array.isArray(picked.groupIds) && picked.groupIds.at(-1);
    if (group) for (const e of list) if (Array.isArray(e?.groupIds) && e.groupIds.includes(group)) ids.add(e.id);
    return list.filter(e => mutable(e) && (e === picked || ids.has(e.id) || ids.has(e.containerId)));
  }

  B.edit = (file, scene, original, save) => {
    Zen.history.flushPending();
    const dlg = el('dialog', { class: 'board-editor', 'aria-label': '编辑白板' });
    const canvas = el('canvas', { tabindex: 0, 'aria-label': '编辑画布' });
    const editLabel = el('button', { class: 'board-edit-label', hidden: true, onclick: () => {
      const i = textIndex(selected);
      if (i >= 0) editText(null, i);
    } }, '改文字');
    const stage = el('div', { class: 'board-stage' }, canvas, editLabel);
    const ctx = canvas.getContext('2d'), paint = B.painter(canvas, scene, redraw);
    const toolbar = el('div', { class: 'board-tools', role: 'group', 'aria-label': '绘图工具' });
    const zoomLabel = el('button', { title: '适应画布', 'aria-label': '适应画布', onclick: fit });
    const hint = el('span', { class: 'board-hint' });
    const cancel = el('button', { class: 'btn subtle', onclick: close }, '取消');
    const done = el('button', { class: 'btn primary', onclick: finish }, '保存白板');
    const input = el('input', { type: 'color', title: '线条颜色', 'aria-label': '线条颜色', value: '#202124' });
    const width = el('select', { title: '线条粗细', 'aria-label': '线条粗细' },
      [1, 2, 4, 6].map(n => el('option', { value: n }, n + ' px')));
    let elements = original, selected = -1, tool = 'select', gesture, textBox, confirmClose = false;
    let camera, ratio, w, h, space = false;
    const undo = [], redo = [];
    const icon = (label, path, onclick) => el('button', { type: 'button', title: label,
      'aria-label': label, onclick }, typeof path === 'string' ? Zen.svg(path) : path);
    const back = icon('撤销白板操作', '<path d="M9 5L3 11l6 6M3 11h12a6 6 0 0 1 5 9"/>', () => travel(undo, redo));
    const forward = icon('重做白板操作', '<path d="M15 5l6 6-6 6M21 11H9a6 6 0 0 0-5 9"/>', () => travel(redo, undo));
    const del = icon('删除所选', Zen.icons.trash(), remove);
    const toolButtons = tools.map(([key, label, svg]) => icon(label, svg, () => choose(key)));
    const divider = () => el('i');
    toolbar.append(...toolButtons, divider(), input, width, divider(), del, back, forward);
    const controls = el('div', { class: 'board-zoom' },
      icon('缩小画布', '<path d="M5 12h14"/>', () => zoom(.8)), zoomLabel,
      icon('放大画布', Zen.icons.plus(), () => zoom(1.25)),
      icon('显示全部图形', '<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>', fit));
    dlg.append(el('header', null, el('strong', null, file.name), cancel, done), toolbar, stage,
      el('footer', null, controls, hint, el('button', { class: 'btn subtle',
        onclick: () => B.download(file, scene, elements) }, '导出 .excalidraw')));
    document.body.append(dlg);
    dlg.showModal();
    const dirty = () => elements !== original;
    const guard = e => { if (dirty() || textBox) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    dlg.oncancel = e => { e.preventDefault(); close(); };
    dlg.onclose = () => {
      observer.disconnect();
      window.removeEventListener('beforeunload', guard);
      dlg.remove();
    };
    function close() {
      if (textBox) { textBox.remove(); textBox = null; return; }
      if (dirty() && !confirmClose) {
        confirmClose = true;
        cancel.textContent = '放弃修改';
        hint.textContent = '还没保存，确定放弃修改吗？';
        return;
      }
      dlg.close();
    }
    function finish() {
      textBox?.blur();
      if (gesture) return;
      if (dirty()) save(elements);
      dlg.close();
    }
    function screenBox(e) {
      const [l, t, r, b] = B.bounds([e]), { x, y, z } = camera;
      return [x + z * l - 5, y + z * t - 5, x + z * r + 5, y + z * b + 5];
    }
    function redraw() {
      if (!camera) return;
      const visible = B.visible(elements);
      const missing = paint(visible, camera, ratio);
      const current = elements[selected];
      if (mutable(current)) {
        const [l, t, r, b] = screenBox(current);
        ctx.save();
        ctx.strokeStyle = '#316cbb'; ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 3]); ctx.strokeRect(l, t, r - l, b - t);
        ctx.setLineDash([]); ctx.fillStyle = '#fff';
        ctx.fillRect(r - 5, b - 5, 10, 10); ctx.strokeRect(r - 5, b - 5, 10, 10);
        ctx.restore();
      }
      back.disabled = !undo.length; forward.disabled = !redo.length;
      del.disabled = !mutable(current);
      editLabel.hidden = !Zen.mobile.active || textIndex(selected) < 0 || !!textBox;
      zoomLabel.textContent = Math.max(.1, Math.round(camera.z * 100)) + '%';
      if (confirmClose) return;
      const partial = missing || elements.some(e => !e?.isDeleted && !B.drawable(e));
      hint.textContent = partial ? '部分元素未显示，保存时保留原数据' :
        dirty() ? '修改待保存 · 原件保留在附件中' : '拖动图形，双击修改文字 · 滚轮缩放';
    }
    function fit() { camera = B.fit(B.visible(elements), w, h); redraw(); }
    function resize() {
      const oldW = w, oldH = h;
      w = stage.clientWidth; h = stage.clientHeight;
      ratio = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(12e6 / Math.max(1, w * h)));
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      if (textBox) textBox.style.top = Math.max(0, Math.min(parseFloat(textBox.style.top), h - textBox.offsetHeight - 4)) + 'px';
      if (!camera) return fit();
      camera.x += (w - oldW) / 2; camera.y += (h - oldH) / 2;
      redraw();
    }
    function zoom(factor, sx = w / 2, sy = h / 2) {
      if (gesture || textBox) return;
      const z = Zen.clamp(camera.z * factor, .000001, 24);
      camera.x = sx - (sx - camera.x) * z / camera.z;
      camera.y = sy - (sy - camera.y) * z / camera.z;
      camera.z = z;
      redraw();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    function choose(next, index = -1) {
      tool = next; selected = index;
      toolButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(tools[i][0] === next)));
      canvas.style.cursor = next === 'pan' ? 'grab' : next === 'text' ? 'text' : next === 'select' ? 'default' : 'crosshair';
      confirmClose = false; cancel.textContent = '取消';
      redraw();
    }
    function commit(before, after, index = selected) {
      if (before !== after) {
        undo.push(before); redo.length = 0;
        if (undo.length > 50) undo.shift();
      }
      elements = after;
      choose('select', index);
    }
    function travel(from, to) {
      if (!from.length || gesture) return;
      to.push(elements); elements = from.pop();
      choose('select');
    }
    function remove() {
      const e = elements[selected];
      if (!mutable(e) || gesture) return;
      const deleting = new Set(related(elements, e));
      const ids = new Set([...deleting].map(e => e.id).filter(Boolean));
      commit(elements, elements.map(item => {
        if (deleting.has(item)) return changed(item, { isDeleted: true });
        if (!item) return item;
        const patch = {};
        if (Array.isArray(item.boundElements) && item.boundElements.some(b => ids.has(b?.id)))
          patch.boundElements = item.boundElements.filter(b => !ids.has(b?.id));
        for (const side of ['startBinding', 'endBinding']) if (ids.has(item[side]?.elementId)) patch[side] = null;
        return Object.keys(patch).length ? changed(item, patch) : item;
      }), -1);
    }
    function style(patch) {
      if (!mutable(elements[selected])) return;
      const after = elements.slice();
      after[selected] = changed(after[selected], patch);
      commit(elements, after);
    }
    input.onchange = () => style({ strokeColor: input.value });
    width.onchange = () => style({ strokeWidth: Number(width.value) });
    function point(ev) {
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left, sy = ev.clientY - rect.top;
      return { sx, sy, x: (sx - camera.x) / camera.z, y: (sy - camera.y) / camera.z };
    }
    const at = p => elements.findLastIndex(e => mutable(e) && hit(e, p.x, p.y, 6 / camera.z));
    function editText(p, index) {
      if (textBox) return;
      const e = elements[index] || { ...blank('text', p.x, p.y, input.value, 1), fontSize: 20, fontFamily: 1,
        textAlign: 'left', verticalAlign: 'top', lineHeight: 1.25, containerId: null, text: '' };
      const size = B.num(e.fontSize, 20, 1, 4096);
      const box = textBox = el('textarea', { 'aria-label': '白板文字', maxlength: 50000, style: {
        left: Zen.clamp(camera.x + e.x * camera.z - 5, 0, Math.max(0, w - 220)) + 'px',
        top: Zen.clamp(camera.y + e.y * camera.z - 5, 0, Math.max(0, h - 85)) + 'px',
        width: Math.min(w, Math.max(210, e.width * camera.z + 24)) + 'px',
        fontFamily: B.font(e), fontSize: Zen.clamp(size * camera.z, 16, 50) + 'px',
      } });
      box.value = e.text;
      box.onkeydown = ev => {
        ev.stopPropagation();
        if (ev.isComposing) return;
        if (ev.key === 'Escape') { ev.preventDefault(); textBox = null; box.remove(); canvas.focus(); }
        if (ev.key === 'Enter' && !ev.shiftKey || (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
          ev.preventDefault(); box.blur();
          if (ev.key !== 'Enter') finish();
        }
      };
      box.onblur = () => {
        if (textBox !== box) return;
        textBox = null;
        const text = box.value;
        editLabel.hidden = !Zen.mobile.active || textIndex(selected) < 0;
        box.remove();
        if (text === e.text || !text.trim()) return;
        ctx.font = size + 'px ' + B.font(e);
        const lines = text.split('\n');
        const width = Math.ceil(Math.max(1, ...lines.map(s => ctx.measureText(s).width)));
        const height = Math.ceil(size * B.num(e.lineHeight, 1.25, .5, 5) * lines.length);
        const offset = e.textAlign === 'center' ? .5 : e.textAlign === 'right' ? 1 : 0;
        const next = changed(e, { text, originalText: text, width, height, baseline: height - size * .3,
          x: e.x + offset * (e.width - width), y: e.y + (e.containerId ? (e.height - height) / 2 : 0) });
        const after = elements.slice(), pos = index < 0 ? elements.length : index;
        after[pos] = next;
        commit(elements, after, pos);
      };
      editLabel.hidden = true;
      stage.append(box); box.focus(); box.select();
    }
    function textIndex(i) {
      const target = elements[i];
      return target?.type === 'text' ? i : target?.id ?
        elements.findIndex(e => mutable(e) && e.type === 'text' && e.containerId === target.id) : -1;
    }
    canvas.ondblclick = ev => {
      if (tool !== 'select' || textBox || Zen.mobile.active) return;
      const p = point(ev);
      editText(p, textIndex(at(p)));
    };
    // On the second contact discard any provisional ink or drag. Keep the
    // original point under the moving midpoint until both fingers lift.
    const touches = new Map();
    let pinch;
    function pair() {
      const [a, b] = touches.values();
      return { x: (a.sx + b.sx) / 2, y: (a.sy + b.sy) / 2,
        distance: Math.max(1, Math.hypot(a.sx - b.sx, a.sy - b.sy)) };
    }
    function release(ev) {
      touches.delete(ev.pointerId);
      if (touches.size === 0) pinch = null;
    }
    canvas.onpointerdown = ev => {
      if (ev.pointerType === 'touch') {
        canvas.setPointerCapture(ev.pointerId);
        touches.set(ev.pointerId, point(ev));
        if (touches.size > 1) {
          if (gesture) { elements = gesture.before; gesture = null; }
          pinch = { ...pair(), camera: { ...camera } };
          redraw();
          return;
        }
      }
      if (gesture || ev.button > 1) return;
      canvas.focus();
      const p = point(ev);
      if (tool === 'text') {
        if (ev.pointerType !== 'touch') { choose('select'); editText(p, -1); }
        else gesture = { mode: 'label', id: ev.pointerId, before: elements, start: p };
        return;
      }
      let mode = space || ev.button === 1 ? 'pan' : tool;
      if (mode === 'select') {
        const e = elements[selected];
        const box = mutable(e) && screenBox(e);
        if (box && Math.hypot(p.sx - box[2], p.sy - box[3]) < 13) mode = 'resize';
        else {
          selected = at(p);
          if (selected < 0) mode = 'pan';
          else {
            const item = elements[selected];
            if (/^#[a-f0-9]{6}$/i.test(item.strokeColor)) input.value = item.strokeColor;
            if ([1, 2, 4, 6].includes(item.strokeWidth)) width.value = item.strokeWidth;
          }
        }
      }
      canvas.setPointerCapture(ev.pointerId);
      const creating = !['select', 'resize', 'pan'].includes(mode);
      gesture = { mode, start: p, id: ev.pointerId, before: elements, camera: { ...camera },
        part: selected >= 0 ? new Set(related(elements, elements[selected])) : new Set(),
        shape: creating && blank(mode, p.x, p.y, input.value, Number(width.value)), points: [[0, 0]] };
      if (creating) selected = -1;
      redraw();
    };
    canvas.onpointermove = ev => {
      if (touches.has(ev.pointerId)) touches.set(ev.pointerId, point(ev));
      if (pinch) {
        if (touches.size !== 2) return;
        const now = pair(), from = pinch.camera;
        const z = Zen.clamp(from.z * now.distance / pinch.distance, .000001, 24);
        camera = { z, x: now.x - (pinch.x - from.x) * z / from.z, y: now.y - (pinch.y - from.y) * z / from.z };
        redraw();
        return;
      }
      const g = gesture;
      if (g?.mode === 'label') return;
      if (!g || ev.pointerId !== g.id) return;
      const p = point(ev), s = g.start;
      if (g.mode === 'pan') {
        camera.x = g.camera.x + p.sx - s.sx; camera.y = g.camera.y + p.sy - s.sy;
        redraw(); return;
      }
      if (!g.moved && Math.hypot(p.sx - s.sx, p.sy - s.sy) < (ev.pointerType === 'touch' ? 5 : 2)) return;
      g.moved = true;
      const dx = p.x - s.x, dy = p.y - s.y;
      if (g.shape) {
        let shape = { ...g.shape, width: Math.abs(dx), height: Math.abs(dy) };
        if (g.mode === 'line' || g.mode === 'arrow') {
          Object.assign(shape, { points: [[0, 0], [dx, dy]], startBinding: null, endBinding: null,
            startArrowhead: null, endArrowhead: g.mode === 'arrow' ? 'arrow' : null, lastCommittedPoint: null });
        } else if (g.mode === 'freedraw') {
          g.points.push([dx, dy]);
          shape.points = g.points; shape.pressures = []; shape.simulatePressure = true; shape.lastCommittedPoint = null;
          const [l, t, r, b] = B.localBox(shape); shape.width = r - l; shape.height = b - t;
        } else {
          shape.x = Math.min(p.x, s.x); shape.y = Math.min(p.y, s.y);
          shape.width ||= 1; shape.height ||= 1;
        }
        elements = [...g.before, shape];
      } else if (g.mode === 'resize') {
        const [l, t, r, b] = B.bounds([g.before[selected]]);
        let sx = Zen.clamp(1 + dx / Math.max(1, r - l), .03, 100);
        let sy = Zen.clamp(1 + dy / Math.max(1, b - t), .03, 100);
        if (ev.shiftKey || ['text', 'image'].includes(g.before[selected].type)) sx = sy = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy;
        elements = g.before.map(e => {
          if (!g.part.has(e)) return e;
          const patch = { x: l + (e.x - l) * sx, y: t + (e.y - t) * sy, width: e.width * sx, height: e.height * sy };
          if (['line', 'arrow', 'freedraw', 'draw'].includes(e.type)) patch.points = e.points.map(([x, y]) => [x * sx, y * sy]);
          if (e.type === 'text') {
            patch.fontSize = B.num(e.fontSize, 20, 1, 4096) * sy;
            patch.baseline = (e.baseline || e.height) * sy;
          }
          return changed(e, patch);
        });
      } else {
        elements = g.before.map(e => g.part.has(e) ? changed(e, { x: e.x + dx, y: e.y + dy }) : e);
      }
      redraw();
    };
    canvas.onpointercancel = ev => {
      release(ev);
      if (gesture?.id === ev.pointerId) { elements = gesture.before; gesture = null; redraw(); }
    };
    canvas.onpointerup = ev => {
      release(ev);
      if (!gesture || ev.pointerId !== gesture.id) return;
      const g = gesture;
      gesture = null;
      if (g.mode === 'label') { choose('select'); editText(g.start, -1); return; }
      if (g.moved) commit(g.before, elements, g.shape ? elements.length - 1 : selected);
    };
    canvas.onwheel = ev => {
      ev.preventDefault();
      const p = point(ev);
      zoom(Math.exp(-Zen.clamp(ev.deltaY, -300, 300) * .002), p.sx, p.sy);
    };
    dlg.onkeydown = ev => {
      ev.stopPropagation();
      if (ev.isComposing || ev.target === textBox) return;
      const key = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
      if (mod && key === 's') finish();
      else if (mod && key === 'z') ev.shiftKey ? travel(redo, undo) : travel(undo, redo);
      else if (mod && key === 'y') travel(redo, undo);
      else if (ev.target !== canvas) return;
      else if (key === 'delete' || key === 'backspace') remove();
      else if (key === ' ') space = true;
      else if (key === 'escape' && (selected >= 0 || tool !== 'select')) choose('select');
      else if (!mod && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key) && mutable(elements[selected])) {
        const step = ev.shiftKey ? 10 : 1, part = related(elements, elements[selected]);
        commit(elements, elements.map(e => part.includes(e) ? changed(e, {
          x: e.x + (key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0),
          y: e.y + (key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0),
        }) : e));
      } else return;
      ev.preventDefault();
    };
    dlg.onkeyup = ev => { if (ev.key === ' ') space = false; };
    canvas.onblur = () => { space = false; };
    resize(); choose('select'); canvas.focus();
  };
})();
