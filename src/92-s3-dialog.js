/* Only an explicit button click starts a request. The dialog owns its credentials
   and aborts any outstanding operation when dismissed, including via Escape. */
(function () {
  const el = Zen.el;
  const size = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const option = (value, label) => el('option', { value }, label);
  const button = (text, onclick, cls = '') => el('button', { type: 'button', class: 'btn ' + cls, onclick }, text);
  const field = (text, node, cls = '') => el('label', { class: 's3-field ' + cls }, text, node);
  const input = (name, placeholder, type = 'text') => el('input', { name, placeholder, type,
    autocomplete: type === 'password' ? 'new-password' : 'off', spellcheck: 'false', autocapitalize: 'off' });
  let lastAddress = { endpoint: '', bucket: '', region: 'us-east-1', virtual: false };

  Zen.openS3 = function () {
    if (document.querySelector('.s3-dialog')) return;
    const modal = el('dialog', { class: 's3-dialog', 'aria-labelledby': 's3-title' });
    const status = el('div', { role: 'status' });
    const form = el('fieldset');
    const endpoint = input('endpoint', 'https://s3.us-east-1.amazonaws.com');
    const region = input('region', 'us-east-1 或 auto');
    const bucket = input('bucket', 'my-bucket');
    const address = el('select', { name: 'address' }, option('path', '路径式  /bucket/key'), option('virtual', '域名式  bucket.host/key'));
    endpoint.value = lastAddress.endpoint;
    region.value = lastAddress.region;
    bucket.value = lastAddress.bucket;
    address.value = lastAddress.virtual ? 'virtual' : 'path';
    const access = input('access', 'Access Key ID');
    const secret = input('secret', 'Secret Access Key', 'password');
    const token = input('token', 'Session Token', 'password');
    const key = input('key', '如 工作资料/报告.docx，或填写前缀后浏览');
    const results = el('div', { class: 's3-results' });
    const docs = Zen.state.ws.docs.slice();
    const source = el('select', { name: 'source' }, option('', '完整工作区（含全部文档和版本）'),
      docs.map((d, i) => option(String(i), d.name + ' · ' + Zen.docTypeLabel[d.type])));
    const current = Zen.currentDoc();
    if (current) source.value = String(docs.indexOf(current));
    const format = el('select', { name: 'format' });
    const overwrite = el('input', { type: 'checkbox', name: 'overwrite' });
    let sending = false, active = null, readKey = '', writeKey = '';
    const readTab = button('从 S3 导入', () => mode(false));
    const writeTab = button('上传至 S3', () => mode(true));
    const browse = button('浏览', () => list(''), 'bordered');
    const from = el('div', { class: 's3-grid' }, field('上传内容', source), field('文件格式', format));
    const warning = el('label', { class: 's3-check' }, overwrite, '允许覆盖同名对象');
    const action = button('', () => sending ? upload() : download(false), 'primary');
    const raw = button('下载原件', () => download(true), 'bordered');
    const note = el('p', { class: 's3-note' });
    const close = button('关闭', () => modal.close());
    const stop = button('中止传输', () => active?.abort());
    stop.hidden = true;

    function config() {
      const location = { endpoint: endpoint.value.trim(), region: region.value.trim(),
        bucket: bucket.value.trim(), virtual: address.value === 'virtual' };
      Zen.s3.destination(location);
      lastAddress = location;
      return { ...location, access: access.value.trim(), secret: secret.value.trim(), token: token.value.trim() };
    }
    function report(text, kind = '') {
      status.className = kind;
      status.textContent = text;
    }
    function mode(write) {
      if (sending) writeKey = key.value; else readKey = key.value;
      sending = write;
      readTab.setAttribute('aria-pressed', !write);
      writeTab.setAttribute('aria-pressed', write);
      from.hidden = warning.hidden = !write;
      results.hidden = browse.hidden = raw.hidden = write;
      overwrite.checked = false;
      key.value = write ? writeKey : readKey;
      key.placeholder = write ? '完整路径，含文件扩展名' : '输入完整对象键，或输入前缀后点浏览';
      action.textContent = write ? '确认上传' : '导入到本地';
      note.textContent = write ? '上传的是明文文件。默认使用条件写入，避免覆盖已有对象。' : '可直接按键读取，无需列表权限。只打开可信来源的文件。';
      report('');
    }
    const getDoc = () => source.value === '' ? null : docs[Number(source.value)];
    function suggestKey() {
      const doc = getDoc();
      const base = (doc ? doc.name : Zen.state.ws.title || 'workspace').replace(/[\\/\x00-\x1f]/g, '_');
      writeKey = base + '.' + (format.value === 'pdf-file' ? 'pdf' : format.value);
      if (sending) key.value = writeKey;
      overwrite.checked = false;
    }
    function formats() {
      const doc = getDoc();
      format.replaceChildren(...(doc ? Zen.exportTargets[doc.type].map(t => option(t, Zen.exportLabel[t])) : [option('json', '工作区 (.json)')]));
      suggestKey();
    }
    formats();
    source.onchange = formats;
    format.onchange = suggestKey;
    mode(false);
    form.oninput = e => {
      if (e.target !== overwrite) overwrite.checked = false;
      if (e.target !== overwrite && e.target !== format && e.target !== source) results.replaceChildren();
      report('');
    };

    async function run(message, task) {
      if (active) return;
      active = new AbortController();
      const { signal } = active;
      const timeout = setTimeout(() => active?.abort(), 120000);
      form.disabled = raw.disabled = action.disabled = true;
      stop.hidden = false;
      report(message);
      try {
        await task(config(), signal);
      } catch (err) {
        report(signal.aborted ? '传输已中止或超时。如已发起上传，请检查远端对象。' : err.message, 'error');
      } finally {
        clearTimeout(timeout);
        active = null;
        form.disabled = raw.disabled = action.disabled = false;
        stop.hidden = true;
      }
    }
    function list(token) {
      run('正在读取对象列表…', async (cfg, signal) => {
        const { files, next } = await Zen.s3.list(cfg, key.value, token, signal);
        if (signal.aborted) return;
        results.replaceChildren(...files.map(f => {
          const row = button(f.key, () => {
            key.value = f.key;
            results.replaceChildren();
            report('已选择对象。点击导入或下载原件。');
          });
          row.append(el('small', null, size(f.size)));
          return row;
        }));
        if (next) results.append(button('下一页 →', () => list(next)));
        report(files.length ? '本页 ' + files.length + ' 个对象，点击名称选择。' : '没有匹配的对象。');
        results.scrollTop = 0;
      });
    }
    function download(saveOnly) {
      run('正在读取对象…', async (cfg, signal) => {
        const name = key.value.split('/').pop();
        if (!name) throw new Error('请输入完整的对象键。');
        const blob = await Zen.s3.get(cfg, key.value, signal);
        if (signal.aborted) return;
        if (saveOnly) {
          Zen.download(name, blob);
          report('已交给浏览器下载，' + size(blob.size) + '。', 'success');
        } else {
          const file = new File([blob], name);
          const data = await Zen.parseFile(file);
          if (signal.aborted) return;
          modal.close();
          Zen.acceptImport(data);
        }
      });
    }
    function upload() {
      run('正在准备上传…', async (cfg, signal) => {
        const doc = getDoc();
        const name = key.value;
        const ext = format.value === 'pdf-file' ? 'pdf' : format.value;
        const { origin } = Zen.s3.destination(cfg, name);
        if (!name.toLowerCase().endsWith('.' + ext)) throw new Error('请将对象键的扩展名设为 .' + ext);
        if (overwrite.checked && !window.confirm('允许覆盖以下对象？\n' + origin + '\n' + cfg.bucket + ' / ' + name)) {
          report('已取消。');
          return;
        }
        if (doc?.type === 'pdf' && doc.annotations?.length &&
            !window.confirm('批注版 PDF 会重新生成，包括解锁后的内容，且不保留原密码保护。确认上传吗？')) {
          report('已取消。');
          return;
        }
        const body = doc ? (await Zen.exportFile(doc, format.value)).blob : new Blob([Zen.serialize()], { type: 'application/json' });
        report('正在上传 ' + size(body.size) + '…');
        await Zen.s3.put(cfg, name, body, overwrite.checked, signal);
        readKey = name;
        results.replaceChildren();
        overwrite.checked = false;
        report('上传完成 · ' + name + ' · ' + size(body.size) + '。本地文件未变。', 'success');
      });
    }

    form.append(el('div', { class: 's3-tabs' }, readTab, writeTab),
      el('div', { class: 's3-grid' },
        field('服务地址 Endpoint', endpoint), field('区域 Region', region),
        field('存储桶 Bucket', bucket), field('寻址方式', address),
        field('访问密钥 ID', access), field('私密密钥', secret)),
      el('details', null, el('summary', null, '临时令牌（可选）'), field('Session Token', token)),
      from,
      el('div', { class: 's3-path' }, field('对象键 Key', key), browse), results, warning, note);
    modal.append(el('header', null, Zen.icons.cloud(), el('h2', { id: 's3-title' }, 'S3 对象存储')),
      el('p', { class: 's3-note' }, '仅手动传输。关闭窗口后清除凭据，不写入文件或浏览器存储。'),
      form, status, el('footer', null, close, stop, el('span', { class: 'spacer' }), raw, action));
    modal.addEventListener('keydown', e => e.stopPropagation());
    modal.addEventListener('close', () => {
      active?.abort();
      access.value = secret.value = token.value = '';
      modal.remove();
    });
    document.body.append(modal);
    modal.showModal();
  };
  Zen.command({ id: 's3', title: 'S3 对象存储 · 导入、下载与上传', group: '文件', run: Zen.openS3 });
})();
