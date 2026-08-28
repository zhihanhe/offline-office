/* Boot: snapshot our own source BEFORE any rendering mutates the DOM, then start. */
window.__ZEN_SRC__ = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
Zen.setTheme(Zen.currentTheme());
Zen.loadWorkspace();
Zen.history.reset();
const __changes = Zen.restoreSession();
Zen.render();
Zen.setStatus('');
Zen.announceChanges(__changes);
