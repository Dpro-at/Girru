'use strict';
// BROWSER-IN-01 (board BR4, Agents and work): the owner's Browser rules for each Girru agent. Kept in the
// Browser profile (agent-rules.json), keyed by the Girru agent id. Defaults are safe: the agent may use
// Browser, keeps its own sign-ins, may open all public sites, and asks before sending forms, paying or posting.
const fs = require('node:fs/promises');
const path = require('node:path');

const SIGNINS = ['own', 'team', 'owner'];
const AFTER = ['keep', 'clear'];
const KEY = /^[A-Za-z0-9_-]{1,80}$/;
const DEFAULT = Object.freeze({ use: true, signins: 'own', sites: 'all', siteList: [], ask: { form: true, pay: true, post: true }, afterTask: 'keep' });

/** A host the owner typed ("mail.google.com", "https://notion.so/x") as a bare lower-case host, or null. */
function siteHost(raw) {
  const text = String(raw || '').trim().toLowerCase();
  if (!text || text.length > 253) return null;
  try { const u = new URL(/^https?:\/\//.test(text) ? text : 'https://' + text); return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(u.hostname) ? u.hostname.replace(/^www\./, '') : null; } catch { return null; }
}

/** Rules in their exact shape; anything else falls back to the safe default. */
function cleanRules(v) {
  const r = v && typeof v === 'object' ? v : {};
  const siteList = [...new Set((Array.isArray(r.siteList) ? r.siteList : []).slice(0, 100).map(siteHost).filter(Boolean))];
  const signins = SIGNINS.includes(r.signins) ? r.signins : DEFAULT.signins;
  // Your sign-ins are lent only for the sites you list, one by one.
  const sites = signins === 'owner' ? 'only' : r.sites === 'only' ? 'only' : 'all';
  const ask = r.ask && typeof r.ask === 'object' ? r.ask : {};
  return { use: r.use !== false, signins, sites, siteList, ask: { form: ask.form !== false, pay: ask.pay !== false, post: ask.post !== false }, afterTask: AFTER.includes(r.afterTask) ? r.afterTask : DEFAULT.afterTask };
}

/** Whether rules allow this address (after the public-address guard already passed). */
function siteAllowed(rules, url) {
  if (rules.sites !== 'only') return true;
  let host; try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; }
  return rules.siteList.some(s => host === s || host.endsWith('.' + s));
}

const PAY = /\b(pay|buy|purchase|checkout|check out|place (your )?order|order now|complete (order|purchase)|subscribe|donate|add payment|confirm payment)\b/i;
const POST = /\b(post|publish|tweet|share|reply|comment|send( message)?|go live|upload)\b/i;
const FORM = /\b(submit|send|save|continue|sign up|register|apply|confirm|create account|next)\b/i;
/** What pressing this control would do that the owner may want to approve: 'pay', 'post', 'form' or null. */
function classify(role, name, submitting = false) {
  const label = String(name || '');
  const pressable = ['button', 'link', 'menuitem', 'checkbox', 'switch'].includes(role) || submitting;
  if (!pressable) return null;
  if (PAY.test(label)) return 'pay';
  if (POST.test(label)) return 'post';
  if (submitting || (role === 'button' && FORM.test(label))) return 'form';
  return null;
}
const ACTION_WORDS = { pay: 'pay or buy', post: 'post or publish', form: 'send a form' };

/** Plain words an agent can read about its own rules. */
function describeRules(rules, name) {
  if (!rules.use) return `${name} may not use the Browser.`;
  const signins = { own: 'its own sign-ins, apart from everyone else', team: 'sign-ins shared with its team', owner: 'the owner’s sign-ins, for the listed sites only' }[rules.signins];
  const sites = rules.sites === 'only' ? `only these sites: ${rules.siteList.join(', ') || 'none yet'}` : 'all public sites';
  const asks = Object.entries(rules.ask).filter(([, on]) => on).map(([k]) => ACTION_WORDS[k]);
  return [`${name} uses ${signins}.`, `It may open ${sites}.`, asks.length ? `The owner is asked before it tries to ${asks.join(', ')}.` : 'It does not need to ask before forms, payments or posts.', rules.afterTask === 'clear' ? 'Its sign-ins and site data are cleared when its tab closes.' : 'Its sign-ins and site data are kept.', 'Only the owner can change these rules, in Settings › Apps › Browser › Agents and work.'].join(' ');
}

function createRulesStore(profileDir) {
  const file = path.join(profileDir, 'agent-rules.json');
  let data = null, loading = null;
  async function load() {
    if (data) return data;
    loading ??= fs.readFile(file, 'utf8').then(raw => { const v = JSON.parse(raw), out = {}; for (const [k, r] of Object.entries(v || {})) if (KEY.test(k)) out[k] = cleanRules(r); return out; }).catch(() => ({}));
    data = await loading;
    return data;
  }
  return {
    async get(key) { const d = await load(); return KEY.test(String(key)) && d[key] ? { ...d[key], ask: { ...d[key].ask }, siteList: [...d[key].siteList] } : cleanRules(DEFAULT); },
    async all() { const d = await load(); return JSON.parse(JSON.stringify(d)); },
    async set(key, rules) {
      if (!KEY.test(String(key))) throw Error('Unknown agent');
      const d = await load();
      d[key] = cleanRules(rules);
      await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(d), { mode: 0o600 });
      await fs.rename(tmp, file);
      return { ...d[key] };
    },
  };
}

module.exports = { createRulesStore, cleanRules, siteAllowed, classify, describeRules, siteHost, DEFAULT, ACTION_WORDS };
