'use strict';
// I18N-01: puts this page's words in the chosen language. The main process sends
// `{ lang, dir, messages }` (English underneath) through the preload; the page keeps
// its English text if nothing arrives. Load this before the page's own script.
//   data-t="desktop.<key>"                 → the element's text
//   data-t-attr="aria-label:desktop.<key>" → attributes (several joined with ;)
//   data-t-var-<name>="value"            → fills {name} in that element's text
(() => {
  const given = window.girruPageText;
  const text = given && typeof given === 'object' && given.messages && typeof given.messages === 'object' ? given : { lang: 'en', dir: 'ltr', messages: {} };
  const lang = typeof text.lang === 'string' ? text.lang : 'en';
  const plural = count => { try { return new Intl.PluralRules(lang).select(count); } catch { return count === 1 ? 'one' : 'other'; } };
  const t = (key, vars) => {
    let value;
    if (vars && typeof vars.count === 'number') value = text.messages[`${key}_${plural(vars.count)}`] ?? text.messages[`${key}_other`];
    value ??= text.messages[key] ?? key;
    if (!vars) return value;
    return value.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name) => {
      const v = vars[name];
      return v === undefined ? whole : typeof v === 'number' ? v.toLocaleString(lang) : String(v);
    });
  };
  window.girruT = t;
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.documentElement.lang = lang;
  document.documentElement.dir = text.dir === 'rtl' ? 'rtl' : 'ltr';
  const varsOf = el => {
    const vars = {};
    for (const [name, value] of Object.entries(el.dataset || {})) if (name.startsWith('tVar')) vars[name.slice(4, 5).toLowerCase() + name.slice(5)] = value;
    return vars;
  };
  for (const el of document.querySelectorAll('[data-t]')) {
    const key = el.getAttribute('data-t');
    if (key in text.messages) el.textContent = t(key, varsOf(el));
  }
  for (const el of document.querySelectorAll('[data-t-attr]')) {
    for (const pair of el.getAttribute('data-t-attr').split(';')) {
      const [attr, key] = pair.split(':').map(s => s.trim());
      if (attr && key && key in text.messages) el.setAttribute(attr, t(key));
    }
  }
})();
