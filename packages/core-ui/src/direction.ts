/** True where the window runs from right to left, as in Arabic. What sits at the end of a line is on the left there. */
export function isRtl(el: Element): boolean {
  return el.ownerDocument.defaultView?.getComputedStyle(el).direction === 'rtl';
}
