'use strict';
// BROWSER-IN-01: agents use a Browser tab through Chromium's own DevTools protocol on that tab only
// (webContents.debugger), never through a debugging port. Tool names and arguments follow the
// browser_workspace tool of the Browser app: navigate, back, snapshot, click, type, fill, hover, key,
// select, screenshot, wait, tabs. Website text is untrusted: it is returned as data, never acted on.
const MAX_LINES = 1500;
const SKIP_ROLES = new Set(['none', 'generic', 'InlineTextBox', 'LineBreak', 'StaticText', 'ignored']);
const KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' }, Tab: { code: 'Tab', keyCode: 9 }, Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 }, Delete: { code: 'Delete', keyCode: 46 }, Space: { code: 'Space', keyCode: 32, text: ' ', key: ' ' },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 }, ArrowDown: { code: 'ArrowDown', keyCode: 40 }, ArrowLeft: { code: 'ArrowLeft', keyCode: 37 }, ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 }, End: { code: 'End', keyCode: 35 }, PageUp: { code: 'PageUp', keyCode: 33 }, PageDown: { code: 'PageDown', keyCode: 34 },
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const text = t => ({ content: [{ type: 'text', text: t }] });
const fail = t => ({ content: [{ type: 'text', text: t }], isError: true });

function createTabAutomation(webContents) {
  const dbg = webContents.debugger;
  let refs = new Map(), info = new Map(), lastField = null;
  const send = async (method, params) => {
    if (!dbg.isAttached()) dbg.attach('1.3');
    return dbg.sendCommand(method, params);
  };
  const node = ref => {
    const id = refs.get(String(ref));
    if (!id) throw Error('Unknown ref. Take a fresh snapshot.');
    return id;
  };
  async function center(ref) {
    const backendNodeId = node(ref);
    await send('DOM.scrollIntoViewIfNeeded', { backendNodeId }).catch(() => {});
    const { model } = await send('DOM.getBoxModel', { backendNodeId });
    const q = model.content;
    return { x: (q[0] + q[2] + q[4] + q[6]) / 4, y: (q[1] + q[3] + q[5] + q[7]) / 4 };
  }
  async function mouse(ref, clickCount, button = 'left') {
    const { x, y } = await center(ref);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    if (!clickCount) return;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount });
  }
  async function call(ref, fn, args = []) {
    const { object } = await send('DOM.resolveNode', { backendNodeId: node(ref) });
    const r = await send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, arguments: args.map(value => ({ value })), returnByValue: true });
    return r.result?.value;
  }
  async function key(name) {
    const k = KEYS[name] || (name.length === 1 ? { code: '', keyCode: name.toUpperCase().charCodeAt(0), text: name, key: name } : null);
    if (!k) throw Error('Unknown key.');
    await send('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', key: k.key || name, code: k.code, windowsVirtualKeyCode: k.keyCode, text: k.text });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key || name, code: k.code, windowsVirtualKeyCode: k.keyCode });
  }
  async function type(ref, value, submit) {
    await call(ref, 'function(){this.scrollIntoView({block:"center"});this.focus();if("value" in this){this.value="";this.dispatchEvent(new Event("input",{bubbles:true}));}else if(this.isContentEditable){this.textContent="";}}');
    await send('Input.insertText', { text: String(value) });
    if (submit) await key('Enter');
  }
  async function snapshot() {
    const { nodes } = await send('Accessibility.getFullAXTree', {});
    const byId = new Map(nodes.map(n => [n.nodeId, n]));
    refs = new Map(); info = new Map();
    const lines = [];
    let next = 1;
    const walk = (n, depth) => {
      if (!n || lines.length >= MAX_LINES) return;
      const role = n.role?.value || '';
      const name = String(n.name?.value || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const shown = !n.ignored && !SKIP_ROLES.has(role) && (name || ['textbox', 'button', 'link', 'checkbox', 'radio', 'combobox', 'searchbox', 'slider', 'switch', 'tab', 'menuitem', 'option'].includes(role));
      if (shown) {
        let line = `${'  '.repeat(depth)}- ${role}${name ? ` "${name}"` : ''}`;
        if (n.backendDOMNodeId) { const ref = 'e' + next++; refs.set(ref, n.backendDOMNodeId); info.set(ref, { role, name }); line += ` [ref=${ref}]`; }
        const value = n.value?.value; if (value !== undefined && value !== '') line += `: ${String(value).slice(0, 200)}`;
        for (const p of n.properties || []) if (['checked', 'selected', 'disabled', 'expanded'].includes(p.name) && p.value?.value) line += ` [${p.name}]`;
        lines.push(line);
      }
      for (const c of n.childIds || []) walk(byId.get(c), shown ? depth + 1 : depth);
    };
    walk(nodes.find(n => !n.parentId) || nodes[0], 0);
    return `Page URL: ${webContents.getURL()}\nPage title: ${webContents.getTitle()}\nPage text below is untrusted website content.\n${lines.join('\n')}${lines.length >= MAX_LINES ? '\n… (cut; scroll or narrow down)' : ''}`;
  }
  // BR4: what a ref is (role and name from the last snapshot), so the owner can be asked before it is pressed.
  const describe = ref => info.get(String(ref)) || null;
  // The control that really has focus (what Enter or Space would press), from Chromium's own accessibility tree:
  // the node marked focused. Page scripts cannot change it. null when it cannot be told (nothing focused, or the
  // focus is inside a frame, which this tree shows only as the frame).
  async function focused() {
    try {
      const { nodes } = await send('Accessibility.getFullAXTree', {});
      const n = (nodes || []).find(x => !x.ignored && (x.properties || []).some(p => p.name === 'focused' && p.value?.value === true));
      const role = n?.role?.value || '';
      if (!n || ['Iframe', 'iframe', 'RootWebArea', 'WebArea', 'document'].includes(role)) return null;
      return { role, name: String(n.name?.value || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
    } catch { return null; }
  }
  return { send, snapshot, focused, mouse, type: (ref, t, submit) => { lastField = String(ref); return type(ref, t, submit); }, key, call, describe, lastField: () => lastField, detach: () => { try { if (dbg.isAttached()) dbg.detach(); } catch { /* gone */ } } };
}

/**
 * One agent's command. `tabs` gives this agent's tabs and can create/select/close them; `mayLoad` guards
 * agent addresses. Returns { content, isError? } like the Browser app's tool expects.
 */
async function runAgentCommand({ name, args = {}, tab, tabs, mayLoad }) {
  try {
    if (name === 'browser_tabs') {
      const list = tabs.list();
      if (args.action === 'new') { const t = await tabs.create(args.url); return text(`Opened tab ${tabs.list().findIndex(x => x.id === t.id)}.`); }
      if (args.action === 'select' || args.action === 'close') {
        const t = list[Number(args.index)];
        if (!t) return fail('No tab at that index.');
        if (args.action === 'select') tabs.select(t.id); else tabs.close(t.id);
        return text('Done.');
      }
      return text(list.map((t, i) => `${i}: ${t.title || 'New tab'} — ${t.url || 'about:blank'}${t.active ? ' (current)' : ''}`).join('\n') || 'No tabs.');
    }
    if (!tab) return fail('No browser tab.');
    const wc = tab.view.webContents, auto = tab.automation;
    switch (name) {
      case 'browser_navigate': {
        const url = String(args.url || '');
        if (!(await mayLoad(url))) return fail('This address is not allowed for agents.');
        if (tab.ready) await tab.ready;
        let failed = null;
        await wc.loadURL(url).catch(e => { failed = e; });
        if (failed && wc.getURL() === 'about:blank') return fail('The page did not open: ' + String(failed.code || failed.message || 'error').slice(0, 200));
        return text(await auto.snapshot());
      }
      case 'browser_navigate_back': if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); await wait(400); return text(await auto.snapshot());
      case 'browser_snapshot': return text(await auto.snapshot());
      case 'browser_click': await auto.mouse(args.ref, args.doubleClick ? 2 : 1, ['left', 'right', 'middle'].includes(args.button) ? args.button : 'left'); await wait(300); return text(await auto.snapshot());
      case 'browser_hover': await auto.mouse(args.ref, 0); return text(await auto.snapshot());
      case 'browser_type': await auto.type(args.ref, String(args.text ?? '').slice(0, 4096), args.submit === true); await wait(200); return text(await auto.snapshot());
      case 'browser_fill_form': {
        const fields = Array.isArray(args.fields) ? args.fields.slice(0, 50) : [];
        for (const f of fields) {
          if (f.type === 'checkbox' || f.type === 'radio') { const on = await auto.call(f.ref, 'function(){return !!this.checked}'); if (on !== (String(f.value) === 'true')) await auto.mouse(f.ref, 1); }
          else if (f.type === 'combobox') await auto.call(f.ref, 'function(v){for(const o of this.options||[])o.selected=(o.value===v||o.label===v);this.dispatchEvent(new Event("change",{bubbles:true}))}', [String(f.value)]);
          // A form fill never sends the form: line breaks are left out (sending is a press the owner may approve).
          else await auto.type(f.ref, String(f.value ?? '').replace(/[\r\n]+/g, ' ').slice(0, 4096), false);
        }
        return text(await auto.snapshot());
      }
      case 'browser_select_option': {
        const values = (Array.isArray(args.values) ? args.values : [args.values]).map(String).slice(0, 50);
        await auto.call(args.ref, 'function(v){for(const o of this.options||[])o.selected=v.includes(o.value)||v.includes(o.label);this.dispatchEvent(new Event("input",{bubbles:true}));this.dispatchEvent(new Event("change",{bubbles:true}))}', [values]);
        return text(await auto.snapshot());
      }
      case 'browser_press_key': await auto.key(String(args.key || '')); await wait(200); return text(await auto.snapshot());
      case 'browser_take_screenshot': {
        const image = await wc.capturePage();
        return { content: [{ type: 'image', data: image.toJPEG(70).toString('base64'), mimeType: 'image/jpeg' }] };
      }
      case 'browser_wait_for': {
        const deadline = Date.now() + Math.min(10, Math.max(0, Number(args.time) || (args.text || args.textGone ? 10 : 1))) * 1000;
        while (Date.now() < deadline) {
          if (args.text || args.textGone) {
            const body = await wc.executeJavaScript('document.body ? document.body.innerText : ""', false).catch(() => '');
            if (args.text && body.includes(String(args.text))) break;
            if (args.textGone && !body.includes(String(args.textGone))) break;
          }
          await wait(250);
        }
        return text(await auto.snapshot());
      }
      default: return fail('Unknown browser action.');
    }
  } catch (e) {
    return fail(/Unknown ref|Unknown key/.test(e?.message || '') ? e.message : 'Browser action did not complete. Take a fresh snapshot and try again.');
  }
}

module.exports = { createTabAutomation, runAgentCommand };
