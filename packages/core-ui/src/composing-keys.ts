/**
 * In Japanese, Chinese, Korean and some other languages people press Enter, Escape and the arrows to choose a word
 * while they are still writing it. Those keys belong to the keyboard's own word list, so the app doesn't act on them:
 * without this, Enter adds a task or renames a chat with half a word. 229 is the code for a key the word list used.
 * The terminal (xterm) reads these keys itself to write such words, so it still gets them.
 */
export function keepComposingKeys(target: Pick<Window, 'addEventListener'>): void {
  target.addEventListener('keydown', e => {
    if ((e.isComposing || e.keyCode === 229) && !(e.target as Element | null)?.closest?.('.xterm')) e.stopImmediatePropagation();
  }, true);
}
