/* Excalidraw attachments stay byte-for-byte intact. An edited element list
   is stored separately from the original bytes and the embedded images. No scene text, link or SVG becomes DOM. */
(function () {
  const B = Zen.board = {}, el = Zen.el;
  const supported = new Set(['rectangle', 'ellipse', 'diamond', 'text', 'line', 'arrow', 'freedraw', 'draw', 'image', 'frame']);
  const paths = new Set(['line', 'arrow', 'freedraw', 'draw']);
  const finite = n => Number.isFinite(n) && Math.abs(n) <= 1e8;
  const color = B.color = (value, fallback) => typeof value === 'string' &&
    /^(?:#[a-f\d]{3,8}|[a-z]{1,24}|(?:rgb|hsl)a?\([\d.,% +\-]+\))$/i.test(value) && CSS.supports('color', value) ? value : fallback;
  const num = B.num = (v, fallback, low, high) => Number.isFinite(v) ? Zen.clamp(v, low, high) : fallback;
  B.isBoard = file => /\.excalidraw$/i.test(file.name);
  B.parse = bytes => {
    if (bytes.length > 24 * 1024 * 1024) throw Error('白板超过 24 MiB，请下载原件查看。');
    let scene;
    try { scene = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch {}
    if (scene?.type !== 'excalidraw' || !Array.isArray(scene.elements))
      throw Error('附件中没有可识别的 Excalidraw 图形数据。请下载原件核对，或从有道重新迁移。');
    return scene;
  };
  B.drawable = e => !!e && !e.isDeleted && supported.has(e.type) &&
    [e.x, e.y, e.width, e.height].every(finite) &&
    (e.type !== 'text' || typeof e.text === 'string') &&
    (!paths.has(e.type) || (Array.isArray(e.points) && e.points.length &&
      e.points.every(p => Array.isArray(p) && finite(p[0]) && finite(p[1]))));
  B.visible = elements => elements.filter(B.drawable);
  B.localBox = e => {
    if (!paths.has(e.type)) return [e.x, e.y, e.x + e.width, e.y + e.height];
    let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity;
    for (const [a, c] of e.points) {
      x = Math.min(x, a); y = Math.min(y, c);
      r = Math.max(r, a); b = Math.max(b, c);
    }
    return [x + e.x, y + e.y, r + e.x, b + e.y];
  };
  const angle = B.angle = e => finite(e.angle) ? e.angle : 0;
  B.bounds = elements => {
    let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity;
    for (const e of elements) {
      const [l, t, right, bottom] = B.localBox(e);
      const a = Math.abs(Math.cos(angle(e))), c = Math.abs(Math.sin(angle(e)));
      const w = Math.abs(right - l), h = Math.abs(bottom - t);
      const dx = (a * w + c * h) / 2, dy = (c * w + a * h) / 2;
      const cx = (l + right) / 2, cy = (t + bottom) / 2;
      x = Math.min(x, cx - dx); y = Math.min(y, cy - dy);
      r = Math.max(r, cx + dx); b = Math.max(b, cy + dy);
    }
    return [x, y, r, b];
  };
  B.fit = (elements, width, height, maxZoom = 2) => {
    if (!elements.length) return { x: width / 2, y: height / 2, z: 1 };
    const [l, t, r, b] = B.bounds(elements);
    const z = Math.min(maxZoom, width * .82 / Math.max(1, r - l), height * .78 / Math.max(1, b - t));
    return { x: (width - (l + r) * z) / 2, y: (height - (t + b) * z) / 2, z };
  };
  B.font = e => (e.fontFamily === 3 ? 'monospace' : e.fontFamily === 1 ?
    '"Virgil","Comic Sans MS","Kaiti SC","KaiTi",cursive,sans-serif' : 'Arial,sans-serif');
  function drawText(ctx, e, ink) {
    const lines = e.text.split('\n');
    const size = num(e.fontSize, 20, 1, 4096);
    const line = num(e.lineHeight, (e.height / lines.length / size) || 1.25, .5, 5) * size;
    const align = ['center', 'right'].includes(e.textAlign) ? e.textAlign : 'left';
    ctx.font = size + 'px ' + B.font(e);
    ctx.fillStyle = ink;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const x = align === 'center' ? e.width / 2 : align === 'right' ? e.width : 0;
    lines.forEach((s, n) => ctx.fillText(s, x, line * (n + .5), Math.max(1, e.width)));
  }
  function arrowhead(ctx, head, tail, kind, width) {
    if (!kind) return;
    const len = Math.min(17 + width, Math.hypot(tail[0] - head[0], tail[1] - head[1]) * .42);
    ctx.save();
    ctx.translate(head[0], head[1]);
    ctx.rotate(Math.atan2(tail[1] - head[1], tail[0] - head[0]));
    ctx.setLineDash([]);
    ctx.beginPath();
    if (kind === 'dot' || kind === 'circle') ctx.arc(0, 0, width * 2 + 2, 0, Math.PI * 2);
    else {
      const offset = kind === 'bar' ? 0 : len;
      ctx.moveTo(offset, -len * .42); ctx.lineTo(0, 0); ctx.lineTo(offset, len * .42);
    }
    if (['dot', 'circle', 'triangle'].includes(kind)) ctx.fill(); else ctx.stroke();
    ctx.restore();
  }
  // Limit image sources to raster data already embedded in this file.
  function localImage(scene, id) {
    if (typeof id !== 'string' || !scene.files || !Object.hasOwn(scene.files, id)) return null;
    const data = scene.files[id]?.dataURL;
    return typeof data === 'string' && /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,/i.test(data) ? data : null;
  }
  B.painter = (canvas, scene, repaint) => {
    const ctx = canvas.getContext('2d');
    const generator = Zen.boardInk.generator(), painter = Zen.boardInk.canvas(canvas);
    const cache = new WeakMap(), images = new Map();
    const background = color(scene.appState?.viewBackgroundColor, '#ffffff');
    function imageOf(e) {
      if (!images.has(e.fileId)) {
        const data = localImage(scene, e.fileId);
        if (!data) return;
        const image = new Image();
        images.set(e.fileId, image);
        image.onload = () => { if (canvas.isConnected) repaint(); };
        image.src = data;
      }
      const image = images.get(e.fileId);
      if (image?.naturalWidth) return image;
    }
    function shape(e, stroke, width, dash) {
      if (cache.has(e)) return cache.get(e);
      const w = e.width, h = e.height;
      const fill = color(e.backgroundColor, 'transparent');
      const o = {
        seed: num(e.seed, 1, -2147483647, 2147483647) || 1, stroke, strokeWidth: width,
        roughness: num(e.roughness, 1, 0, 3), strokeLineDash: dash,
        disableMultiStroke: dash.length > 0, fillWeight: width / 2, hachureGap: Math.max(width * 4, 3),
        fillStyle: ['hachure', 'cross-hatch', 'zigzag'].includes(e.fillStyle) && Math.abs(w) + Math.abs(h) < 5000 ? e.fillStyle : 'solid',
      };
      if (fill !== 'transparent' && !paths.has(e.type)) o.fill = fill;
      let result;
      if (e.type === 'ellipse') result = generator.ellipse(w / 2, h / 2, w, h, { ...o, curveFitting: 1 });
      else if (e.type === 'diamond') result = generator.polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], o);
      else if (paths.has(e.type)) {
        const points = e.points.map(([x, y]) => [x, y]);
        result = points.length > 2 && (e.roundness || e.strokeSharpness === 'round')
          ? generator.curve(points, o) : generator.linearPath(points, o);
      } else result = generator.rectangle(0, 0, w, h, o);
      cache.set(e, result);
      return result;
    }
    function draw(e) {
      const [l, t, r, b] = B.localBox(e), cx = (l + r) / 2, cy = (t + b) / 2;
      ctx.translate(cx, cy); ctx.rotate(angle(e)); ctx.translate(e.x - cx, e.y - cy);
      ctx.globalAlpha = num(e.opacity, 100, 0, 100) / 100;
      const ink = color(e.strokeColor, '#1e1e1e'), width = num(e.strokeWidth, 1, .25, 100);
      const dash = e.strokeStyle === 'dashed' ? [8, 8 + width] : e.strokeStyle === 'dotted' ? [1, 5 + width] : [];
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = ctx.fillStyle = ink;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      if (e.type === 'text') drawText(ctx, e, ink);
      else if (e.type === 'image') {
        const image = imageOf(e);
        if (image) {
          const sx = e.scale?.[0] === -1 ? -1 : 1, sy = e.scale?.[1] === -1 ? -1 : 1;
          ctx.translate(sx < 0 ? e.width : 0, sy < 0 ? e.height : 0);
          ctx.scale(sx, sy);
          ctx.drawImage(image, 0, 0, e.width, e.height);
        } else {
          ctx.fillStyle = '#efebe5'; ctx.fillRect(0, 0, e.width, e.height);
          ctx.fillStyle = '#806956'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('图片未载入', e.width / 2, e.height / 2, Math.max(1, e.width));
        }
      } else if (e.type === 'frame') {
        ctx.strokeStyle = '#a8a8a8'; ctx.strokeRect(0, 0, e.width, e.height);
      } else if (e.type === 'freedraw' || e.type === 'draw' || e.points?.length > 2000) {
        ctx.beginPath(); ctx.lineWidth = width * 2;
        for (const [x, y] of e.points) ctx.lineTo(x, y);
        if (e.points.length === 1) ctx.lineTo(e.points[0][0] + .01, e.points[0][1]);
        ctx.stroke();
      } else {
        painter.draw(shape(e, ink, width, dash));
        if (e.type === 'arrow' && e.points.length > 1) {
          arrowhead(ctx, e.points[0], e.points[1], e.startArrowhead, width);
          arrowhead(ctx, e.points.at(-1), e.points.at(-2), e.endArrowhead === undefined ? 'arrow' : e.endArrowhead, width);
        }
      }
    }
    return (elements, camera, ratio = 1) => {
      ctx.resetTransform();
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(ratio, ratio);
      ctx.save();
      ctx.translate(camera.x, camera.y); ctx.scale(camera.z, camera.z);
      let missing = 0;
      for (const e of elements) {
        ctx.save();
        try {
          draw(e);
          if (e.type === 'image' && !images.get(e.fileId)?.naturalWidth) missing++;
        } catch { missing++; }
        finally { ctx.restore(); }
      }
      ctx.restore();
      return missing;
    };
  };

  B.download = (file, scene, elements) => {
    const name = Zen.notes.filename(file.name).replace(/\.excalidraw$/i, '');
    const blob = new Blob([JSON.stringify({ ...scene, elements }, null, 2)], { type: 'application/json' });
    Zen.download(name + '-编辑版.excalidraw', blob);
  };
  B.preview = file => {
    const card = el('section', { class: 'board-card', 'aria-label': '白板预览' });
    let scene;
    try {
      const bytes = Zen.b64ToBytes(file.data);
      if (file.size !== bytes.length) throw Error('附件大小异常，请下载原件核对。');
      scene = B.parse(bytes);
    } catch (e) {
      card.append(el('div', { class: 'board-alert' }, '无法预览白板 · ' + e.message));
      return card;
    }
    let elements = Array.isArray(file.boardElements) ? file.boardElements : scene.elements;
    const canvas = el('canvas', { width: 1440, height: 800, role: 'img', 'aria-label': '白板图形' });
    const info = el('strong'), warning = el('div', { class: 'board-alert' });
    const paint = B.painter(canvas, scene, show);
    function show() {
      const visible = B.visible(elements);
      const skipped = elements.filter(e => !e?.isDeleted).length - visible.length;
      const missing = paint(visible, B.fit(visible, canvas.width, canvas.height, 6));
      info.textContent = '白板 · ' + visible.length + ' 个元素' + (file.boardElements ? ' · 已编辑' : '');
      warning.textContent = skipped + missing ? (skipped + missing) + ' 个元素未能显示，原始数据仍保留在附件中。' :
        !visible.length ? '没有可见图形。可以打开编辑器绘制，也可以核对下方原件。' : '';
      canvas.setAttribute('aria-label', '白板图形 · ' + visible.filter(e => e.type === 'text').map(e => e.text.slice(0, 60)).slice(0, 10).join(' '));
    }
    const edit = () => B.edit(file, scene, elements, next => {
      elements = next;
      file.boardElements = next;
      Zen.markDirty();
      Zen.history.flushPending();
      show();
    });
    card.append(el('button', { class: 'board-view', title: '点击编辑白板', 'aria-label': '打开白板', onclick: edit }, canvas),
      el('div', { class: 'board-bar' }, info,
        el('button', { class: 'btn subtle', onclick: () => B.download(file, scene, elements) }, '导出 .excalidraw'),
        el('button', { class: 'btn primary', onclick: edit }, '编辑白板')), warning);
    show();
    return card;
  };
})();
