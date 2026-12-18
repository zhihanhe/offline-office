/* Live edits: apply a new set of documents the way a collaborator would —
   incrementally, in place, without losing where you are. Slides being written
   are locked so you cannot fight the writer for the same object, and any click,
   keypress or undo takes control back immediately. */
(function () {
  /* Per-document editor state (current slide, cursor, scroll) so a re-render
     never throws you back to the first slide. */
  Zen.uiState = Zen.uiState || {};
  Zen.rememberUi = function (docId, patch) {
    if (!docId) return;
    Zen.uiState[docId] = Object.assign({}, Zen.uiState[docId], patch);
  };
  Zen.recallUi = function (docId) { return Zen.uiState[docId] || {}; };

  /* What is currently being written, and by whom. */
  Zen.live = {
    lock: null,        // { docId, slideId, by, label }
    running: false,
    aborted: false,
    by: 'AI',
  };

  Zen.isLocked = function (docId, slideId) {
    const l = Zen.live.lock;
    return !!(l && l.docId === docId && (slideId === undefined || l.slideId === slideId));
  };

  Zen.stopLive = function (reason) {
    if (!Zen.live.running) return false;
    Zen.live.aborted = true;
    Zen.live.lock = null;
    Zen.toast(reason || 'Stopped — you have control');
    return true;
  };

  /* Any real user interaction while a live edit runs takes over. */
  function watchForTakeover() {
    const stop = e => {
      if (!Zen.live.running) return;
      // ignore clicks on the stop button itself; it calls stopLive directly
      if (e.target && e.target.closest && e.target.closest('[data-live-stop]')) return;
      Zen.stopLive('You took over — the rest was not applied');
    };
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('keydown', stop, true);
    return () => {
      window.removeEventListener('pointerdown', stop, true);
      window.removeEventListener('keydown', stop, true);
    };
  }

  const clone = v => JSON.parse(JSON.stringify(v));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* Build the ordered list of steps needed to turn current docs into nextDocs. */
  function planSteps(curDocs, nextDocs) {
    const steps = [];
    const curById = new Map(curDocs.map(d => [d.id, d]));
    const nextById = new Map(nextDocs.map(d => [d.id, d]));

    for (const nd of nextDocs) {
      const cd = curById.get(nd.id);
      if (!cd) { steps.push({ kind: 'add-doc', doc: nd, label: 'New ' + (Zen.docTypeLabel[nd.type] || nd.type) + ' “' + nd.name + '”' }); continue; }
      if (same(cd, nd)) continue;
      if (cd.type === 'slides' && nd.type === 'slides') {
        if (cd.name !== nd.name) steps.push({ kind: 'doc-meta', docId: nd.id, name: nd.name, label: 'Rename to “' + nd.name + '”' });
        const curSlides = cd.slides || [], nextSlides = nd.slides || [];
        const curIds = new Set(curSlides.map(s => s.id));
        nextSlides.forEach((ns, i) => {
          const cs = curSlides.find(s => s.id === ns.id);
          if (!cs) steps.push({ kind: 'add-slide', docId: nd.id, slide: ns, at: i, label: 'Add slide ' + (i + 1) });
          else if (!same(cs, ns)) steps.push({ kind: 'set-slide', docId: nd.id, slide: ns, label: 'Rewrite slide ' + (i + 1) });
        });
        for (const cs of curSlides) {
          if (!nextSlides.some(s => s.id === cs.id)) steps.push({ kind: 'del-slide', docId: nd.id, slideId: cs.id, label: 'Remove a slide' });
        }
        // final ordering pass, in case the model reordered things
        if (!same(curSlides.map(s => s.id), nextSlides.map(s => s.id))) {
          steps.push({ kind: 'order', docId: nd.id, order: nextSlides.map(s => s.id), label: 'Reorder slides' });
        }
      } else {
        steps.push({ kind: 'set-doc', doc: nd, label: 'Update “' + nd.name + '”' });
      }
    }
    for (const cd of curDocs) {
      if (!nextById.has(cd.id)) steps.push({ kind: 'del-doc', docId: cd.id, label: 'Remove “' + cd.name + '”' });
    }
    return steps;
  }

  /* Apply the plan step by step, showing each change where it happens. */
  Zen.applyDocsLive = async function (nextDocs, opts) {
    opts = opts || {};
    const pace = opts.pace == null ? 420 : opts.pace;
    const steps = planSteps(Zen.state.ws.docs, nextDocs);
    if (!steps.length) { Zen.toast('Nothing to change'); return { applied: 0, total: 0 }; }

    Zen.history.flushPending();
    Zen.live.running = true;
    Zen.live.aborted = false;
    Zen.live.by = opts.by || 'AI';
    const unwatch = watchForTakeover();
    const bar = liveBar(steps.length);
    let applied = 0;

    try {
      for (const step of steps) {
        if (Zen.live.aborted) break;
        const docs = Zen.state.ws.docs;
        const idx = docs.findIndex(d => d.id === (step.docId || (step.doc && step.doc.id)));

        // Show the user where the change is about to land, then make it.
        if (step.kind === 'set-slide' || step.kind === 'add-slide') {
          const doc = docs[idx];
          if (doc) {
            Zen.live.lock = { docId: doc.id, slideId: step.slide.id, by: Zen.live.by, label: step.label };
            if (Zen.state.view.name !== 'doc' || Zen.state.view.id !== doc.id) Zen.open(doc.id);
            const at = step.kind === 'add-slide' ? step.at : (doc.slides || []).findIndex(s => s.id === step.slide.id);
            Zen.rememberUi(doc.id, { cur: Math.max(0, at) });
            bar.update(applied, step.label);
            Zen.render();
            await wait(Math.min(pace, 260));
            if (Zen.live.aborted) break;
          }
        } else {
          bar.update(applied, step.label);
        }

        switch (step.kind) {
          case 'add-doc': Zen.state.ws.docs.push(clone(step.doc)); break;
          case 'del-doc': Zen.state.ws.docs = docs.filter(d => d.id !== step.docId); break;
          case 'set-doc': if (idx >= 0) docs[idx] = clone(step.doc); break;
          case 'doc-meta': if (idx >= 0) docs[idx].name = step.name; break;
          case 'add-slide': {
            const doc = docs[idx];
            if (doc) { doc.slides = doc.slides || []; doc.slides.splice(step.at, 0, clone(step.slide)); }
            break;
          }
          case 'set-slide': {
            const doc = docs[idx];
            if (doc) {
              const i = (doc.slides || []).findIndex(s => s.id === step.slide.id);
              if (i >= 0) doc.slides[i] = clone(step.slide); else doc.slides.push(clone(step.slide));
            }
            break;
          }
          case 'del-slide': {
            const doc = docs[idx];
            if (doc) doc.slides = (doc.slides || []).filter(s => s.id !== step.slideId);
            break;
          }
          case 'order': {
            const doc = docs[idx];
            if (doc) {
              const byId = new Map((doc.slides || []).map(s => [s.id, s]));
              doc.slides = step.order.map(id => byId.get(id)).filter(Boolean);
            }
            break;
          }
        }
        applied++;
        Zen.state.dirty = true;
        Zen.live.lock = null;
        Zen.render();
        bar.update(applied, step.label);
        if (applied < steps.length) await wait(pace);
      }
    } finally {
      Zen.live.lock = null;
      Zen.live.running = false;
      unwatch();
      bar.done(applied, steps.length, Zen.live.aborted);
      Zen.markDirty();
      Zen.render();
    }
    return { applied, total: steps.length, aborted: Zen.live.aborted };
  };

  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* Progress strip with a stop button. */
  function liveBar(total) {
    document.querySelectorAll('.live-bar').forEach(n => n.remove());
    const label = Zen.el('span', { class: 'live-label' }, 'Starting…');
    const fill = Zen.el('span', { class: 'live-fill' });
    const bar = Zen.el('div', { class: 'live-bar' },
      Zen.el('span', { class: 'live-dot' }),
      Zen.el('b', null, Zen.live.by + ' is editing'),
      label,
      Zen.el('span', { class: 'live-track' }, fill),
      Zen.el('button', { class: 'btn', 'data-live-stop': '1', onclick: () => Zen.stopLive('Stopped — you have control') }, '停止'),
      Zen.el('span', { class: 'live-hint' }, 'or just click anywhere to take over'));
    document.body.append(bar);
    return {
      update(done, text) {
        label.textContent = text || '';
        fill.style.width = Math.round(done / total * 100) + '%';
      },
      done(done, all, aborted) {
        label.textContent = aborted ? 'stopped after ' + done + ' of ' + all : 'done — ' + done + ' change' + (done === 1 ? '' : 's');
        fill.style.width = '100%';
        bar.classList.add('finished');
        setTimeout(() => bar.remove(), aborted ? 2600 : 1800);
      },
    };
  }

  /* Read a user-selected file handle only. Never fetch the page URL. */
  let watched, lastRead, watchTimer;
  async function chooseFile() {
    if (!window.showOpenFilePicker) throw new Error('此浏览器不支持持续读取，请使用单次检查。');
    [watched] = await window.showOpenFilePicker({
      types: [{ description: 'Offline Office', accept: { 'text/html': ['.html'] } }],
    });
    lastRead = null;
  }
  Zen.checkFileForChanges = async function (silent) {
    try {
      if (!silent && !watchTimer && window.showOpenFilePicker) await chooseFile();
      const file = watched ? await watched.getFile() : await Zen.pickFile('.html');
      if (!file || (silent && lastRead === file.lastModified)) return;
      lastRead = file.lastModified;
      const text = await file.text();
      const tag = '<scr' + 'ipt type="application/json" id="zenoffice-data">';
      const a = text.indexOf(tag);
      if (a < 0) throw new Error('no data block');
      const b = text.indexOf('<\/script>', a);
      const onDisk = Zen.validateWorkspace(JSON.parse(text.slice(a + tag.length, b)));
      const here = clone(Zen.state.ws);
      delete here.__autosave; delete here.__loadError;
      if (same(onDisk.docs, here.docs)) {
        if (!silent) Zen.toast('文件没有变化');
        return false;
      }
      Zen.dialog({
        title: '本地文件有改动',
        body: Zen.el('div', null,
          Zen.el('p', { style: { marginBottom: '10px' } },
            'Something (probably an AI agent) edited this file while you had it open. Bring those changes in without losing your place?'),
          Zen.el('p', { style: { fontSize: '12.5px', color: 'var(--ink-2)' } },
            'Your current state stays in undo history, so you can always press ' + Zen.keyLabel('mod+z') + '.')),
        actions: [
          { label: '忽略' },
          { label: '合并改动', primary: true, onclick: close => { close(); Zen.applyDocsLive(onDisk.docs, { by: 'The file', pace: 320 }); } },
        ],
      });
      return true;
    } catch (e) {
      if (!silent) Zen.toast('Could not re-read the file: ' + e.message);
      return false;
    }
  };

  Zen.toggleFileWatch = async function () {
    if (watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
      Zen.toast('Stopped watching the file');
      return false;
    }
    try { await chooseFile(); } catch (err) { if (err.name !== 'AbortError') Zen.toast(err.message); return false; }
    watchTimer = setInterval(() => { if (!Zen.live.running && !Zen.state.dirty) Zen.checkFileForChanges(true); }, 3000);
    Zen.toast('Watching the file — agent edits will offer to merge in');
    return true;
  };

  Zen.command({ id: 'live-check', title: '检查本地 HTML 文件的改动', group: 'AI', run: () => Zen.checkFileForChanges() });
  Zen.command({ id: 'live-watch', title: '开始或停止监听本地文件', group: 'AI', run: () => Zen.toggleFileWatch() });
  Zen.command({ id: 'live-stop', title: '停止 AI 修改', group: 'AI', keys: 'escape', hidden: true, when: () => Zen.live.running, run: () => Zen.stopLive() });
})();
