/* Paint values (solid or gradient) and entrance animations for slides.
   A paint is either a CSS colour string or
     { gradient: { angle: 135, stops: [ ["#0b1220", 0], ["#1e3a8a", 1] ] } }
   Angle is in degrees, 0 = left→right, 90 = top→bottom (CSS convention minus 90). */
(function () {
  const isGrad = v => v && typeof v === 'object' && v.gradient;

  Zen.paintCss = function (v, fallback) {
    if (!v) return fallback || 'transparent';
    if (typeof v === 'string') return v;
    if (isGrad(v)) {
      const g = v.gradient;
      const stops = (g.stops || []).map(s => s[0] + ' ' + Math.round((s[1] != null ? s[1] : 0) * 100) + '%').join(', ');
      if (g.type === 'radial') return 'radial-gradient(circle at ' + (g.cx != null ? g.cx * 100 : 50) + '% ' + (g.cy != null ? g.cy * 100 : 50) + '%, ' + stops + ')';
      return 'linear-gradient(' + ((g.angle == null ? 135 : g.angle)) + 'deg, ' + stops + ')';
    }
    return fallback || 'transparent';
  };

  /* Canvas fill style for a box, used by thumbnails and PDF/PPTX rasterisation. */
  Zen.paintCanvas = function (ctx, v, x, y, w, h, fallback) {
    if (!v) return fallback || 'transparent';
    if (typeof v === 'string') return v;
    if (isGrad(v)) {
      const g = v.gradient;
      let grad;
      if (g.type === 'radial') {
        const cx = x + (g.cx == null ? 0.5 : g.cx) * w;
        const cy = y + (g.cy == null ? 0.5 : g.cy) * h;
        grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * (g.r || 0.75));
      } else {
        // CSS angle: 0deg points up, increasing clockwise
        const a = ((g.angle == null ? 135 : g.angle) - 90) * Math.PI / 180;
        const cx = x + w / 2, cy = y + h / 2;
        const len = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a));
        grad = ctx.createLinearGradient(cx - Math.cos(a) * len / 2, cy - Math.sin(a) * len / 2,
          cx + Math.cos(a) * len / 2, cy + Math.sin(a) * len / 2);
      }
      for (const s of g.stops || []) {
        try { grad.addColorStop(Math.max(0, Math.min(1, s[1] == null ? 0 : s[1])), s[0]); } catch (e) {}
      }
      return grad;
    }
    return fallback || 'transparent';
  };

  /* First colour of a paint — for exporters that only take a flat fill. */
  Zen.paintSolid = function (v, fallback) {
    if (typeof v === 'string') return v;
    if (isGrad(v) && v.gradient.stops && v.gradient.stops.length) return v.gradient.stops[0][0];
    return fallback || '#000000';
  };
  Zen.isGradient = isGrad;

  /* ---------- animations ----------
     element.anim = { type, delay (ms), duration (ms) }
     slide.transition = 'fade' | 'slideL' | 'slideR' | 'zoom' | 'none' */
  Zen.animTypes = {
    none: null,
    fade: { name: 'zenFade', dur: 600 },
    fadeUp: { name: 'zenFadeUp', dur: 700 },
    fadeDown: { name: 'zenFadeDown', dur: 700 },
    slideL: { name: 'zenSlideL', dur: 700 },
    slideR: { name: 'zenSlideR', dur: 700 },
    zoom: { name: 'zenZoom', dur: 650 },
    pop: { name: 'zenPop', dur: 620 },
    blurIn: { name: 'zenBlurIn', dur: 800 },
    wipe: { name: 'zenWipe', dur: 750 },
    glow: { name: 'zenGlowIn', dur: 900 },
  };

  /* Apply an element's entrance animation to a DOM node (present mode). */
  Zen.applyAnim = function (node, el) {
    const a = el && el.anim;
    if (!a || !a.type || a.type === 'none') return;
    const def = Zen.animTypes[a.type];
    if (!def) return;
    const dur = a.duration || def.dur;
    const delay = a.delay || 0;
    node.style.animation = def.name + ' ' + dur + 'ms cubic-bezier(.22,.9,.28,1) ' + delay + 'ms both';
  };

  /* Apply a slide transition to the stage element. */
  Zen.applyTransition = function (stage, slide) {
    const t = (slide && slide.transition) || 'fade';
    const map = { fade: 'zenFade', slideL: 'zenSlideL', slideR: 'zenSlideR', zoom: 'zenZoom', none: null };
    const name = map[t];
    stage.style.animation = name ? name + ' 450ms ease both' : '';
  };

  /* Longest time until every element on a slide has finished appearing. */
  Zen.slideAnimLength = function (slide) {
    let max = 0;
    for (const el of (slide.elements || [])) {
      const a = el.anim;
      if (!a || !a.type || a.type === 'none') continue;
      const def = Zen.animTypes[a.type];
      max = Math.max(max, (a.delay || 0) + (a.duration || (def ? def.dur : 600)));
    }
    return max;
  };
})();
