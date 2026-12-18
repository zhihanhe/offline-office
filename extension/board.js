// Only for a Youdao board the user chose to migrate. The editor's export
// function is exposed in the page world. No extension state is passed to it.
function currentBoard(expectedRoute) {
  if (location.origin !== 'https://note.youdao.com' || location.pathname !== '/web/' ||
      location.hash.split('?')[0] !== expectedRoute) return null;
  const frames = [...document.querySelectorAll('iframe')].filter(frame => {
    try {
      const rect = frame.getBoundingClientRect();
      const doc = frame.contentDocument;
      return rect.width && rect.height && rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth &&
        rect.top < innerHeight && (!frame.checkVisibility || frame.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) &&
        doc?.location.origin === location.origin && /^\/excalidraw\/(?:index\.html)?$/i.test(doc.location.pathname) &&
        doc.querySelector('canvas.excalidraw__canvas');
    } catch { return false; }
  });
  if (frames.length !== 1) return null;
  const raw = frames[0].contentWindow.editorApi?.getContent?.();
  return typeof raw === 'string' && raw.length <= 12 * 1024 * 1024 ? raw : null;
}
