// JavaScript for Automation. osascript receives one request on stdin from
// the local process. Only return tab metadata for the requested provider.
ObjC.import('Foundation');
function run() {
  var input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  var req = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)));
  var safari = req.browser === 'safari';
  var name = { chrome: 'Google Chrome', edge: 'Microsoft Edge', safari: 'Safari' }[req.browser];
  var app = Application(name);
  var result = [];
  if (!app.running()) return JSON.stringify({ error: 'notRunning' });
  var windows = app.windows();
  var matches = new RegExp(req.match, 'i');
  for (var w = 0; w < windows.length; w++) {
    var win = windows[w], windowId = String(win.id());
    if (req.tab && windowId !== req.tab.windowId) continue;
    var tabs = win.tabs();
    for (var t = 0; t < tabs.length; t++) {
      var tab = tabs[t], id, url;
      try {
        id = safari ? String(t) : String(tab.id());
        if (req.tab && id !== req.tab.id) continue;
        url = tab.url();
        if (!url || !matches.test(url)) continue;
        if (!req.tab) {
          result.push({ id: id, windowId: windowId, url: url, title: safari ? tab.name() : tab.title() });
          continue;
        }
      } catch (_) { continue; }
      if (url !== req.tab.url) return JSON.stringify({ error: 'changed' });
      if (req.show) {
        if (safari) win.currentTab = tab;
        else win.activeTabIndex = t + 1;
        win.index = 1;
        app.activate();
        return '{}';
      }
      function execute(code) {
        if (tab.url() !== req.tab.url) throw Error('changed');
        return safari ? app.doJavaScript(code, { in: tab }) : tab.execute({ javascript: code });
      }
      // Apple events cannot await a Promise. Poll a short-lived, per-read
      // result and use bounded chunks for boards and binary attachments.
      try {
        if (execute(req.start) !== 'ok') return JSON.stringify({ error: 'permission' });
        var deadline = Date.now() + 44000, raw = '';
        while (Date.now() < deadline) {
          var part = execute(req.next);
          if (part === 'wait') { delay(0.08); continue; }
          if (!part || (part[0] !== '+' && part[0] !== '=')) return JSON.stringify({ error: 'changed' });
          raw += part.slice(1);
          if (raw.length > 48 * 1024 * 1024) break;
          if (part[0] === '=') return raw;
        }
        return JSON.stringify({ error: 'timeout' });
      } catch (e) {
        return JSON.stringify({ error: e.message === 'changed' ? 'changed' : 'permission' });
      } finally {
        try { execute(req.clear); } catch (_) {}
      }
    }
  }
  return JSON.stringify(req.tab ? { error: 'changed' } : result);
}
