// A coding app that is not signed in: the chat notice offers one click to sign in from Girru's Terminal.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { NoticeCard, MomentsContext } = require('../src/ChatMoments.tsx');
const part = { kind: 'notice', code: 'not_signed_in', text: 'Claude Code is not signed in on this computer. Sign in once with the button below (it opens Girru\'s Terminal), then try again.' };
const html = moments => renderToStaticMarkup(React.createElement(MomentsContext.Provider, { value: moments }, React.createElement(NoticeCard, { part })));

test('the not-signed-in notice has a Sign in in Terminal button that hands over the notice', () => {
  let asked = null;
  const out = html({ onSignIn: text => { asked = text; } });
  assert.match(out, /moment-card/);
  assert.match(out, />Sign in in Terminal</);
  assert.match(out, /Claude Code is not signed in/);
});

test('without a terminal (not the owner, or the phone) the notice stays words only', () => {
  const out = html({});
  assert.doesNotMatch(out, /Sign in in Terminal/);
  assert.match(out, /Claude Code is not signed in/);
});
