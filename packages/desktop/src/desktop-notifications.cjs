'use strict';
const { desktopText } = require('./page-text.cjs');
// Electron owns native authorization. A submitted test is not proof of OS permission.
function createDesktopNotifications({ Notification, optedIn = false, saveOptIn = () => {}, now = Date.now }) {
  let state = 'not-requested', lastSent = -Infinity;
  const active = new Set();
  function view() { return { notifications: state }; }
  function send(test) {
    if (!Notification.isSupported()) { state = 'unavailable'; return false; }
    if (!test && (!optedIn || now() - lastSent < 30000)) return false;
    try {
      const notice = new Notification({ title: 'Girru', body: test ? desktopText('desktop.notificationsAreReadyYouCan') : desktopText('desktop.yourWorkInGirruHas'), silent: false });
      active.add(notice);
      notice.once('show', () => { if (test) state = 'sent'; });
      notice.once('failed', () => { if (test) state = 'failed'; active.delete(notice); });
      notice.once('close', () => active.delete(notice));
      if (test) { state = 'requested'; saveOptIn(); optedIn = true; }
      lastSent = now(); notice.show(); return true;
    } catch { if (test) state = 'failed'; return false; }
  }
  // NOTIFY-01: a side card shown while Girru is in the background also shows as a system notification
  // (after the person allowed system notifications). Security cards are not spaced out; others wait 5 s.
  let lastCard = -Infinity;
  function card(title, body, security, onClick) {
    if (!optedIn || !Notification.isSupported()) return false;
    if (typeof title !== 'string' || !title.trim() || title.length > 120 || (body !== undefined && (typeof body !== 'string' || body.length > 300))) return false;
    if (!security && now() - lastCard < 5000) return false;
    try {
      const notice = new Notification({ title: title.trim(), body: body ?? '', silent: false });
      active.add(notice);
      notice.once('click', () => { try { onClick?.(); } catch { /* window gone */ } });
      notice.once('failed', () => active.delete(notice));
      notice.once('close', () => active.delete(notice));
      lastCard = now(); notice.show(); return true;
    } catch { return false; }
  }
  return { view, test: () => { send(true); return view(); }, done: () => send(false), card };
}
module.exports = { createDesktopNotifications };
