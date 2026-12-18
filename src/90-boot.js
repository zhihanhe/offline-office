/* Boot: snapshot our own source BEFORE any rendering mutates the DOM, then start. */
window.__ZEN_SRC__ = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
Zen.setTheme(Zen.currentTheme());
Zen.loadWorkspace();
function startEditor() {
  Zen.history.reset();
  const __changes = Zen.restoreSession();
  Zen.render();
  Zen.setStatus('');
  Zen.announceChanges(__changes);
  const entry = new URLSearchParams(location.search).get('extensions');
  if (entry === '1') Zen.openExtensions();
  if (entry === 'youdao') Zen.openWebMigration('youdao');
}
const ready = Zen.prepareInbox();
if (ready) ready.then(startEditor);
else startEditor();
