'use strict';
const { desktopText } = require('./page-text.cjs');
/**
 * The system folder chooser for "Choose a folder" and "Continue in another folder…".
 *
 *  - The Girru window comes to the front first, so the chooser opens on the screen the person is
 *    looking at, never on another desktop or behind other windows.
 *  - Only one chooser at a time: asking again while one is open brings that one back to the front
 *    and gives the same answer, instead of a second chooser that may open out of sight.
 */
function createFolderPicker({ dialog, app }) {
  let open = null;

  function toFront(win) {
    try { if (win.isMinimized()) win.restore(); } catch { /* window gone */ }
    try { win.show(); } catch { /* window gone */ }
    try { app.focus({ steal: true }); } catch { /* not on this system */ }
    try { win.focus(); } catch { /* window gone */ }
  }

  /** The chosen folders (at most 8), or [] when the person cancels. */
  function choose(win, { multiple }) {
    toFront(win);
    if (open) return open;
    open = dialog.showOpenDialog(win, {
      title: multiple ? desktopText('desktop.chooseProjectFolders') : desktopText('desktop.chooseAProjectFolder'),
      properties: multiple ? ['openDirectory', 'multiSelections'] : ['openDirectory'],
    }).then(result => (result.canceled ? [] : result.filePaths.slice(0, 8)), () => [])
      .finally(() => { open = null; });
    return open;
  }

  /** Pictures or films (at most 10) for a planned post; only their paths go to the page. */
  function chooseMedia(win) {
    toFront(win);
    if (open) return open;
    open = dialog.showOpenDialog(win, {
      title: desktopText('desktop.choosePicturesOrFilms'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: desktopText('desktop.picturesAndFilms'), extensions: ['mp4', 'm4v', 'mov', 'webm', 'png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    }).then(result => (result.canceled ? [] : result.filePaths.slice(0, 10)), () => [])
      .finally(() => { open = null; });
    return open;
  }

  return { choose, chooseMedia, isOpen: () => open !== null };
}

module.exports = { createFolderPicker };
