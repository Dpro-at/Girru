#!/usr/bin/env node
/**
 * Moves a screen's hard-coded English into its language file and puts `tr()` calls in its place.
 *
 *   node scripts/i18n/move-text.cjs --area chat packages/core-ui/src/ChatView.tsx [more files…]
 *   node scripts/i18n/move-text.cjs --dry --area chat packages/core-ui/src/ChatView.tsx   (shows, writes nothing)
 *
 * The English on screen stays exactly the same: JSX whitespace rules are kept, numbers and values
 * are given as text (`String(x)`, like a template literal), and a sentence with a link or a bold
 * word inside stays one sentence for translators (`trn('chat.key', { link: <a…>…</a> })`).
 * What it moves (the same things `find-hardcoded.cjs` reports): JSX text, text attributes,
 * strings shown in JSX, user-facing object fields and messages given to setError/toast/confirm….
 * Module-level object fields become getters (`get label() { return tr('…'); }`) so they read the
 * language when they are shown. It leaves alone, for a person to move: strings compared in code
 * (`=== 'Chat'`), module-level constants and text built with `+`.
 *
 * Interface code only (packages/core-ui/src). Run the type check and the tests afterwards.
 */
const fs = require('node:fs');
const path = require('node:path');
const { words } = require('./find-hardcoded.cjs');

const repo = path.resolve(__dirname, '..', '..');
const ts = require(require.resolve('typescript', { paths: [path.join(repo, 'packages', 'core-ui'), repo] }));
const UI_SRC = path.join(repo, 'packages', 'core-ui', 'src');
const LOCALES_EN = path.join(repo, 'locales', 'en');

const TEXT_ATTRS = new Set(['aria-label', 'aria-description', 'aria-placeholder', 'aria-roledescription', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label', 'description', 'hint', 'emptyText', 'empty', 'helpText', 'help', 'tooltip', 'subtitle', 'heading', 'caption', 'confirmLabel', 'cancelLabel', 'actionLabel', 'buttonLabel', 'message', 'detail', 'summary', 'note', 'text', 'labelText']);
const TEXT_FIELDS = new Set(['label', 'title', 'description', 'placeholder', 'hint', 'message', 'detail', 'summary', 'tooltip', 'subtitle', 'heading', 'caption', 'emptyText', 'helpText', 'help', 'confirmLabel', 'cancelLabel', 'actionLabel', 'buttonLabel', 'body', 'note', 'blurb', 'tagline', 'lead', 'question', 'explanation', 'reason', 'warning']);
const TEXT_CALLS = new Set(['setError', 'setMessage', 'setNotice', 'setStatus', 'setInfo', 'setWarning', 'setHint', 'setToast', 'showToast', 'toast', 'notify', 'alert', 'confirm', 'prompt', 'setFeedback', 'setBanner', 'announce', 'setResult', 'setProblem', 'setSaved', 'flash']);
const BLOCK_TAGS = new Set(['div', 'p', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'form', 'fieldset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'details', 'summary', 'dl', 'dt', 'dd', 'pre', 'blockquote', 'figure', 'label', 'button', 'select', 'option', 'textarea', 'input', 'svg']);
const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", middot: '·', hellip: '…', rarr: '→', larr: '←', mdash: '—', ndash: '–', times: '×', copy: '©', bull: '•', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', check: '✓' };
const decode = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ENTITIES[n] ?? m);

/** JSX text as React shows it (the same rule as the JSX compiler). */
function cleanJsx(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  lines.forEach((l, i) => { if (/[^ \t]/.test(l)) lastNonEmpty = i; });
  let out = '';
  lines.forEach((line, i) => {
    let t = line.replace(/\t/g, ' ');
    if (i !== 0) t = t.replace(/^[ ]+/, '');
    if (i !== lines.length - 1) t = t.replace(/[ ]+$/, '');
    if (t) { if (i !== lastNonEmpty) t += ' '; out += t; }
  });
  return decode(out);
}

/* ---------- the English file of an area ---------- */

function areaFile(area) { return path.join(LOCALES_EN, `${area}.json`); }
function loadArea(area) { try { return JSON.parse(fs.readFileSync(areaFile(area), 'utf8')); } catch { return {}; } }

function keyFor(table, text) {
  for (const [k, v] of Object.entries(table)) if (v === text) return k;
  const parts = text.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, ' ').normalize('NFKD').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5);
  let base = parts.map((w, i) => i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join('') || 'text';
  if (/^[0-9]/.test(base)) base = `n${base}`;
  base = base.replace(/_(?:zero|one|two|few|many|other)$/, '');
  let key = base, n = 2;
  while (key in table && table[key] !== text) key = `${base}${n++}`;
  table[key] = text;
  return key;
}

/* ---------- one file ---------- */

const isCli = file => /packages\/cli\/src\/.+\.ts$/.test(file.split(path.sep).join('/'));
const CLI_CALLS = new Set(['log', 'error', 'warn', 'info', 'write', 'description', 'option', 'requiredOption', 'argument', 'success', 'fail', 'succeed', 'start', 'text', 'note', 'outro', 'intro', 'cancel', 'message', 'stop']);
const isDesktop = file => /packages\/desktop\/src\/[^/]+\.cjs$/.test(file.split(path.sep).join('/'));

function moveFile(file, area, table, { dry = false } = {}) {
  let text = fs.readFileSync(file, 'utf8');
  const tsx = file.endsWith('.tsx');
  const desktop = isDesktop(file);
  const cli = isCli(file);
  let moved = 0;
  // Several passes: an inner element given whole to trn() is moved on the next pass.
  for (let pass = 0; pass < 6; pass++) {
    const { edits, count } = planEdits(file, text, tsx, area, table, desktop, cli);
    if (!edits.length) break;
    edits.sort((a, b) => b.start - a.start);
    let lastStart = Infinity;
    for (const e of edits) {
      if (e.end > lastStart) continue; // overlaps a later edit; next pass
      text = text.slice(0, e.start) + e.text + text.slice(e.end);
      lastStart = e.start;
    }
    moved += count;
  }
  if (moved) text = desktop ? addRequire(text) : cli ? addCliImport(file, text) : addImport(file, text);
  if (!dry && moved) fs.writeFileSync(file, text);
  return { moved, text };
}

function planEdits(file, text, tsx, area, table, desktop = false, cli = false) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : desktop ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const ignore = new Set();
  text.split('\n').forEach((l, i) => { if (l.includes('i18n-ignore')) { ignore.add(i + 1); ignore.add(i + 2); } });
  const lineOf = n => source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1;
  const edits = [];
  let count = 0;
  const claimed = [];
  const free = (s, e) => !claimed.some(([a, b]) => s < b && e > a);
  const edit = (start, end, replacement) => { if (!free(start, end)) return false; claimed.push([start, end]); edits.push({ start, end, text: replacement }); count++; return true; };
  const names = { tr: 'tr', trn: 'trn' };
  const call = (fn, key, vars) => `${desktop ? 'desktopText' : cli ? 'cliText' : names[fn]}('${area}.${key}'${vars ? `, ${vars}` : ''})`;

  // Strings that are compared somewhere in this file are logic, not only text.
  const compared = new Set();
  const collectCompared = node => {
    if (ts.isBinaryExpression(node) && /^(?:===|!==|==|!=)$/.test(node.operatorToken.getText(source))) for (const side of [node.left, node.right]) if (ts.isStringLiteral(side)) compared.add(side.text);
    if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) compared.add(node.expression.text);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ['includes', 'indexOf', 'startsWith', 'endsWith', 'has', 'get'].includes(node.expression.name.text)) for (const a of node.arguments) if (ts.isStringLiteral(a)) compared.add(a.text);
    ts.forEachChild(node, collectCompared);
  };
  collectCompared(source);

  const englishOnly = node => {
    for (let n = node; n; n = n.parent) {
      const attributes = ts.isJsxElement(n) ? n.openingElement.attributes : ts.isJsxSelfClosingElement(n) ? n.attributes : null;
      if (attributes?.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(source) === 'lang' && a.initializer && ts.isStringLiteral(a.initializer) && a.initializer.text === 'en')) return true;
      if (ts.isJsxElement(n) && ['code', 'pre', 'kbd', 'samp', 'style', 'script'].includes(n.openingElement.tagName.getText(source))) return true;
    }
    return false;
  };
  const inFunction = node => { for (let n = node.parent; n; n = n.parent) if (ts.isFunctionLike(n)) return true; return false; };
  // Text inside an element handed to tr/trn as a value is shown on its own, so it is moved too.
  const inTranslate = node => { for (let n = node; n && !ts.isSourceFile(n); n = n.parent) if (ts.isJsxElement(n) || ts.isJsxFragment(n)) return false; else if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^(?:tr|trn|t|tn|i18nTr|i18nTrn|desktopText|cliText)$/.test(n.expression.text)) return true; return false; };
  const skip = node => ignore.has(lineOf(node)) || englishOnly(node) || inTranslate(node);

  /** A placeholder name for an expression: `agent.name` → name. */
  const usedNames = new Set();
  const nameFor = (expr, fallback = 'value') => {
    let n = fallback;
    let e = expr;
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    if (ts.isIdentifier(e)) n = e.text;
    else if (ts.isPropertyAccessExpression(e)) n = e.name.text;
    else if (ts.isCallExpression(e) && ts.isIdentifier(e.expression)) n = e.expression.text;
    else if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) n = e.expression.name.text === 'toLocaleString' || e.expression.name.text === 'toFixed' ? nameFor(e.expression.expression, fallback) : e.expression.name.text;
    else if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e)) { const tag = (ts.isJsxElement(e) ? e.openingElement.tagName : e.tagName).getText(source); n = tag === 'a' ? 'link' : tag.replace(/\W/g, ''); n = n[0].toLowerCase() + n.slice(1); }
    n = n.replace(/[^A-Za-z0-9_]/g, '') || fallback;
    if (!/^[A-Za-z]/.test(n)) n = `v${n}`;
    let out = n, i = 2;
    while (usedNames.has(out)) out = `${n}${i++}`;
    usedNames.add(out);
    return out;
  };

  /** A template literal → [message, vars source] or null when it holds nothing to translate. */
  const fromTemplate = (tpl, asText) => {
    usedNames.clear();
    let message = tpl.head.text;
    const vars = [];
    for (const span of tpl.templateSpans) {
      const name = nameFor(span.expression);
      const src = span.expression.getText(source);
      vars.push(`${name}: ${asText ? `String(${src})` : src}`);
      message += `{${name}}${span.literal.text}`;
    }
    return words(message.replace(/\{[A-Za-z0-9_]+\}/g, ' ')) ? [message, `{ ${vars.join(', ')} }`] : null;
  };

  /** `a + ' tools'` → [a, ' tools']; a sum of numbers before the first text stays one value. */
  const isText = e => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isTemplateExpression(e);
  const makesText = e => isText(e) || (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken && (makesText(e.left) || makesText(e.right))) || (ts.isParenthesizedExpression(e) && makesText(e.expression));
  const pieces = e => (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken && makesText(e)) ? [...pieces(e.left), ...pieces(e.right)] : [e];

  /** Replaces the text an expression can produce (literals, both sides of ?:, the fallback of ||, 'a' + b). */
  const replaceShown = (e, wrap, shownOnly = false) => {
    if (!e) return;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      if (!words(e.text) || (!shownOnly && compared.has(e.text)) || skip(e)) return;
      edit(e.getStart(source), e.getEnd(), wrap(call('tr', keyFor(table, e.text))));
    } else if (ts.isTemplateExpression(e)) {
      if (skip(e)) return;
      const r = fromTemplate(e, true);
      if (r) edit(e.getStart(source), e.getEnd(), wrap(call('tr', keyFor(table, r[0]), r[1])));
    } else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken && makesText(e)) {
      if (skip(e)) return;
      usedNames.clear();
      let message = '';
      const vars = [];
      for (const p of pieces(e)) {
        if (ts.isStringLiteral(p) || ts.isNoSubstitutionTemplateLiteral(p)) message += p.text;
        else if (ts.isTemplateExpression(p)) { message += p.head.text; for (const span of p.templateSpans) { const n = nameFor(span.expression); vars.push(`${n}: String(${span.expression.getText(source)})`); message += `{${n}}${span.literal.text}`; } }
        else { const n = nameFor(p); vars.push(`${n}: String(${p.getText(source)})`); message += `{${n}}`; }
      }
      if (!words(message.replace(/\{[A-Za-z0-9_]+\}/g, ' '))) return;
      edit(e.getStart(source), e.getEnd(), wrap(call('tr', keyFor(table, message), vars.length ? `{ ${vars.join(', ')} }` : undefined)));
    } else if (ts.isConditionalExpression(e)) { replaceShown(e.whenTrue, x => x, shownOnly); replaceShown(e.whenFalse, x => x, shownOnly); }
    else if (ts.isBinaryExpression(e) && ['||', '??', '&&'].includes(e.operatorToken.getText(source))) replaceShown(e.right, x => x, shownOnly);
    else if (ts.isParenthesizedExpression(e)) replaceShown(e.expression, x => x, shownOnly);
    else if (ts.isCallExpression(e) && /^chalk\b/.test(e.expression.getText(source))) e.arguments.forEach(a => replaceShown(a, x => x, shownOnly));
  };

  /* --- JSX children: one sentence per run of text, inline elements and values --- */
  const isWordyText = c => ts.isJsxText(c) && !!words(cleanJsx(c.text));
  const isSpace = c => ts.isJsxText(c) && !cleanJsx(c.text).trim();
  const simpleExpr = e => {
    if (!e) return false;
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
    if (ts.isStringLiteral(e) || ts.isNumericLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return true;
    if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e) || ts.isTemplateExpression(e)) return true;
    if (ts.isCallExpression(e)) return !hasJsx(e) && !/\.map\s*\(|\.filter\s*\(/.test(e.getText(source));
    if (ts.isBinaryExpression(e) && /^[-+*/%]$/.test(e.operatorToken.getText(source))) return !hasJsx(e);
    return false;
  };
  const hasJsx = n => { let found = false; const v = x => { if (found) return; if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)) found = true; else ts.forEachChild(x, v); }; ts.forEachChild(n, v); return found; };
  const inlineElement = c => {
    if (!(ts.isJsxElement(c) || ts.isJsxSelfClosingElement(c))) return false;
    const tag = (ts.isJsxElement(c) ? c.openingElement.tagName : c.tagName).getText(source);
    if (BLOCK_TAGS.has(tag)) return false;
    if (ts.isJsxSelfClosingElement(c)) return true;
    // An inline element with only text and values inside (<b>, <a>, <strong>, <Link>…).
    return c.children.every(k => ts.isJsxText(k) || (ts.isJsxExpression(k) && simpleExpr(k.expression)));
  };
  // JsxText.text runs from pos (getStart may already skip a leading space), so count from pos.
  const coreStart = c => ts.isJsxText(c) ? c.pos + (c.text.length - c.text.replace(/^\s+/, '').length) : c.getStart(source);
  const coreEnd = c => ts.isJsxText(c) ? c.getEnd() - (c.text.length - c.text.replace(/\s+$/, '').length) : c.getEnd();

  const handleChildren = (children, parent) => {
    if (skip(parent)) return;
    const list = [...children];
    // Runs of text-like children (text, values, inline elements) that hold words.
    let run = [];
    const edgeOut = c => isSpace(c) || ts.isJsxSelfClosingElement(c) || (ts.isJsxExpression(c) && (!c.expression || ((ts.isStringLiteral(c.expression) || ts.isNoSubstitutionTemplateLiteral(c.expression)) && !c.expression.text.trim())));
    const flush = () => {
      while (run.length && edgeOut(run[0])) run.shift();
      while (run.length && edgeOut(run[run.length - 1])) run.pop();
      if (run.some(c => isWordyText(c) || (ts.isJsxExpression(c) && literalWords(c)) || (ts.isJsxExpression(c) && c.expression && ts.isTemplateExpression(c.expression)))) moveRun(run);
      run = [];
    };
    for (const c of list) {
      const textLike = ts.isJsxText(c) || (ts.isJsxExpression(c) && (!c.expression || simpleExpr(c.expression))) || inlineElement(c);
      if (textLike) run.push(c); else flush();
    }
    flush();
  };
  const literalWords = c => c.expression && (ts.isStringLiteral(c.expression) || ts.isNoSubstitutionTemplateLiteral(c.expression)) && words(c.expression.text);

  const moveRun = run => {
    if (run.some(c => skip(c))) return;
    usedNames.clear();
    let message = '';
    const nodes = [];
    run.forEach((c, i) => {
      if (ts.isJsxText(c)) {
        let t = cleanJsx(c.text);
        if (i === 0) t = t.replace(/^\s+/, '');
        if (i === run.length - 1) t = t.replace(/\s+$/, '');
        message += t;
      } else if (ts.isJsxExpression(c)) {
        if (!c.expression) return; // a comment
        const e = c.expression;
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) { message += e.text; return; }
        if (ts.isTemplateExpression(e)) {
          message += e.head.text;
          for (const span of e.templateSpans) { const n = nameFor(span.expression); nodes.push(`${n}: String(${span.expression.getText(source)})`); message += `{${n}}${span.literal.text}`; }
          return;
        }
        const n = nameFor(e);
        nodes.push(`${n}: ${e.getText(source)}`);
        message += `{${n}}`;
      } else {
        const n = nameFor(c);
        nodes.push(`${n}: ${c.getText(source)}`);
        message += `{${n}}`;
      }
    });
    message = message.replace(/[ ]{2,}/g, m => m); // keep spacing as shown
    if (!words(message.replace(/\{[A-Za-z0-9_]+\}/g, ' '))) return;
    const key = keyFor(table, message);
    const start = coreStart(run[0]);
    const end = coreEnd(run[run.length - 1]);
    const replacement = nodes.length ? `{${call('trn', key, `{ ${nodes.join(', ')} }`)}}` : `{${call('tr', key)}}`;
    edit(start, end, replacement);
  };

  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isTypeNode(node) || ts.isEnumDeclaration(node)) return;
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(source);
      if (!['code', 'pre', 'kbd', 'samp', 'style', 'script'].includes(tag)) handleChildren(node.children, node);
    } else if (ts.isJsxFragment(node)) handleChildren(node.children, node);
    else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText(source)) && node.initializer && !skip(node)) {
      const init = node.initializer;
      if (ts.isStringLiteral(init)) {
        if (words(init.text)) edit(init.getStart(source), init.getEnd(), `{${call('tr', keyFor(table, decode(init.text)))}}`);
      } else if (ts.isJsxExpression(init)) replaceShown(init.expression, x => x, true);
    } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent)) && node.expression && !simpleExpr(node.expression)) {
      replaceShown(node.expression, x => x, true);
    } else if (ts.isPropertyAssignment(node) && !inTranslate(node)) {
      const name = node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) ? node.name.text : '';
      if (desktop && name === 'buttons' && ts.isArrayLiteralExpression(node.initializer) && !skip(node)) node.initializer.elements.forEach(e => replaceShown(e, x => x));
      if (TEXT_FIELDS.has(name) && !skip(node)) {
        if (inFunction(node)) replaceShown(node.initializer, x => x);
        else if (ts.isObjectLiteralExpression(node.parent) && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) && words(node.initializer.text) && !compared.has(node.initializer.text)) {
          // Module level: a getter reads the language when the field is shown.
          edit(node.getStart(source), node.getEnd(), `get ${node.name.getText(source)}() { return ${call('tr', keyFor(table, node.initializer.text))}; }`);
        }
      }
    } else if (ts.isCallExpression(node) && (inFunction(node) || cli)) {
      const c = node.expression;
      const name = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : '';
      if (TEXT_CALLS.has(name) && node.arguments[0] && !skip(node)) replaceShown(node.arguments[0], x => x);
      if (cli && CLI_CALLS.has(name) && !skip(node)) {
        const obj = ts.isPropertyAccessExpression(c) ? c.expression.getText(source) : '';
        if (['description', 'option', 'requiredOption', 'argument'].includes(name) || /^(?:console|process\.std(?:out|err)|spinner|s|ora|logger|log|p|prompts|clack|)$/.test(obj)) node.arguments.forEach(a => replaceShown(a, x => x));
      }
      if (desktop && name === 'showErrorBox' && !skip(node)) node.arguments.forEach(a => replaceShown(a, x => x));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // Rename the helpers when the file already has its own `tr`/`trn`.
  if (edits.length) {
    let clash = false;
    // Only a declaration of its own counts: calls of the imported helpers are not a clash.
    const declares = p => p && (ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p) || ts.isBindingElement(p) || ts.isClassDeclaration(p)) && p.name;
    const look = n => { if (ts.isIdentifier(n) && (n.text === 'tr' || n.text === 'trn') && declares(n.parent) && n.parent.name === n) clash = true; ts.forEachChild(n, look); };
    look(source);
    if (clash) for (const e of edits) e.text = e.text.replace(/\btrn\('/g, "i18nTrn('").replace(/\btr\('/g, "i18nTr('");
  }
  return { edits, count };
}

function addCliImport(file, text) {
  if (/import \{[^}]*\bcliText\b/.test(text)) return text;
  let rel = path.relative(path.dirname(file), path.join(repo, 'packages', 'cli', 'src', 'utils', 'text.js')).split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  const imports = [...text.matchAll(/^import [^;]+;$/gm)];
  const line = `import { cliText } from '${rel}';\n`;
  if (!imports.length) { const shebang = /^#![^\n]*\n/.exec(text); return shebang ? shebang[0] + line + text.slice(shebang[0].length) : line + text; }
  const last = imports[imports.length - 1];
  const at = last.index + last[0].length + 1;
  return text.slice(0, at) + line + text.slice(at);
}

function addRequire(text) {
  if (/\bdesktopText\b[^\n]*require\('\.\/page-text\.cjs'\)/.test(text) || /^function desktopText/m.test(text)) return text;
  const m = /require\('\.\/page-text\.cjs'\)/.exec(text);
  const line = "const { desktopText } = require('./page-text.cjs');\n";
  const requires = [...text.matchAll(/^(?:const|let|var) [^\n]*require\([^\n]*\);?$/gm)];
  if (m && /^const \{([^}]*)\} = require\('\.\/page-text\.cjs'\);$/m.test(text)) return text.replace(/^const \{([^}]*)\} = require\('\.\/page-text\.cjs'\);$/m, (all, names) => `const { ${[...new Set([...names.split(',').map(x => x.trim()).filter(Boolean), 'desktopText'])].join(', ')} } = require('./page-text.cjs');`);
  if (!requires.length) { const strict = /^'use strict';\n/.exec(text); return strict ? text.replace(strict[0], strict[0] + line) : line + text; }
  const last = requires[requires.length - 1];
  const at = last.index + last[0].length + 1;
  return text.slice(0, at) + line + text.slice(at);
}

function addImport(file, text) {
  const usesTr = /(?<![\w.])tr\('/.test(text), usesTrn = /(?<![\w.])trn\('/.test(text);
  const usesA = /i18nTr\('/.test(text), usesB = /i18nTrn\('/.test(text);
  const spec = [usesTr && 'tr', usesTrn && 'trn', usesA && 'tr as i18nTr', usesB && 'trn as i18nTrn'].filter(Boolean);
  if (!spec.length) return text;
  let rel = path.relative(path.dirname(file), path.join(UI_SRC, 'i18n')).split(path.sep).join('/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  const existing = new RegExp(`import \\{([^}]*)\\} from '${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}';`);
  const m = existing.exec(text);
  if (m) {
    const have = m[1].split(',').map(s => s.trim()).filter(Boolean);
    const all = [...new Set([...have, ...spec])];
    return text.replace(m[0], `import { ${all.join(', ')} } from '${rel}';`);
  }
  // After the last import.
  const imports = [...text.matchAll(/^import [^;]+;$/gm)];
  const line = `import { ${spec.join(', ')} } from '${rel}';\n`;
  if (!imports.length) return line + text;
  const last = imports[imports.length - 1];
  const at = last.index + last[0].length + 1;
  return text.slice(0, at) + line + text.slice(at);
}

function main(argv) {
  const args = argv.slice(2);
  const dry = args.includes('--dry');
  const ai = args.indexOf('--area');
  if (ai < 0 && args.includes('--from-areas')) {
    // Every file listed in scripts/i18n/areas.json (or only those given), each into its own area.
    const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'areas.json'), 'utf8'));
    const only = args.filter(a => !a.startsWith('--'));
    const byArea = {};
    for (const [file, area] of Object.entries(map)) if (!only.length || only.some(o => file.includes(o) || area === o)) (byArea[area] ??= []).push(path.join(repo, file));
    for (const [area, files] of Object.entries(byArea)) main(['', '', ...(dry ? ['--dry'] : []), '--area', area, ...files]);
    return;
  }
  if (ai < 0) { console.error('Usage: move-text.cjs --area <area> <file…> | --from-areas [area or file…]'); process.exitCode = 2; return; }
  const area = args[ai + 1];
  const files0 = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--area');
  const desktopRun = files0.length && files0.every(f => isDesktop(path.resolve(f)));
  if (desktopRun && area !== 'desktop') { console.error('Desktop files use --area desktop'); process.exitCode = 2; return; }
  const cliRun = files0.length && files0.every(f => isCli(path.resolve(f)));
  if (cliRun && area !== 'cli') { console.error('CLI files use --area cli'); process.exitCode = 2; return; }
  if (!/^[a-z][a-z0-9-]*$/.test(area) || (!desktopRun && (['meta', 'server', 'desktop', 'phone'].includes(area) || area.startsWith('server-')))) { console.error(`"${area}" is not an interface area name`); process.exitCode = 2; return; }
  const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--area').map(f => path.resolve(f));
  const table = loadArea(area);
  const before = Object.keys(table).length;
  let total = 0;
  for (const file of files) {
    const { moved, text } = moveFile(file, area, table, { dry });
    total += moved;
    console.log(`${path.relative(repo, file)}: ${moved} texts → locales/en/${area}.json`);
    if (dry && process.env.SHOW) console.log(text);
  }
  // Keys planned for an edit that did not happen (it overlapped another) are dropped again.
  const texts = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
  const existing = loadArea(area);
  for (const key of Object.keys(table)) if (!(key in existing) && !texts.includes(`'${area}.${key}'`)) delete table[key];
  if (!dry && Object.keys(table).length !== before) fs.writeFileSync(areaFile(area), JSON.stringify(table, null, 2) + '\n');
  console.log(`${total} texts moved, ${Object.keys(table).length - before} new keys in ${area}.json`);
}

module.exports = { moveFile, cleanJsx, keyFor };
if (require.main === module && !process.argv.includes('--server')) main(process.argv);

/* ---------- server replies: listed, not rewritten ---------- */
/**
 *   node scripts/i18n/move-text.cjs --server [file…]
 * Lists the English reply texts of server routes (`send({ error: '…' })`) in
 * locales/en/server-<section>.json. The code keeps its English; the reply hook
 * (translateReplyBody in packages/backend/src/i18n) swaps in the request's language.
 */
function collectServer(files) {
  const SERVER_FIELDS = new Set(['error', 'message', 'detail', 'hint', 'reason', 'title', 'description', 'label']);
  const byArea = {};
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const base = path.basename(file, '.ts');
    const found = [];
    const calleeName = n => ts.isIdentifier(n.expression) ? n.expression.text : ts.isPropertyAccessExpression(n.expression) ? n.expression.name.text : '';
    const inReply = node => { for (let n = node.parent; n && !ts.isSourceFile(n); n = n.parent) { if (ts.isCallExpression(n)) return /^(?:send|json|code|status|reply|fail|sendError|badRequest|forbidden|notFound|conflict)$/.test(calleeName(n)); if (ts.isReturnStatement(n) || ts.isBlock(n)) return false; } return false; };
    const message = e => {
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return words(e.text) ? e.text : null;
      if (ts.isTemplateExpression(e)) {
        const used = new Set();
        let m = e.head.text;
        for (const span of e.templateSpans) {
          let x = span.expression; while (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isNonNullExpression(x)) x = x.expression;
          let n = ts.isIdentifier(x) ? x.text : ts.isPropertyAccessExpression(x) ? x.name.text : ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) ? x.expression.name.text : 'value';
          n = n.replace(/[^A-Za-z0-9_]/g, '') || 'value'; if (!/^[A-Za-z]/.test(n)) n = `v${n}`;
          let out = n, i = 2; while (used.has(out)) out = `${n}${i++}`; used.add(out);
          m += `{${out}}${span.literal.text}`;
        }
        return words(m.replace(/\{[A-Za-z0-9_]+\}/g, ' ')) ? m : null;
      }
      return null;
    };
    const shown = e => {
      if (!e) return;
      const m = message(e);
      if (m) return found.push(m);
      if (ts.isConditionalExpression(e)) { shown(e.whenTrue); shown(e.whenFalse); }
      else if (ts.isBinaryExpression(e) && ['||', '??'].includes(e.operatorToken.getText(source))) shown(e.right);
      else if (ts.isParenthesizedExpression(e)) shown(e.expression);
    };
    const visit = node => {
      if (ts.isPropertyAssignment(node)) {
        const name = node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) ? node.name.text : '';
        if (SERVER_FIELDS.has(name) && inReply(node)) shown(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    if (found.length) (byArea[base] ??= []).push(...found);
  }
  // Sections: a route file with 20 or more texts has its own file, the rest share server-api.json.
  const tables = {};
  for (const [base, list] of Object.entries(byArea)) {
    const area = list.length >= 20 ? `server-${base.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}` : 'server-api';
    const table = (tables[area] ??= loadArea(area));
    for (const m of list) keyFor(table, m);
  }
  const english = new Set();
  for (const f of fs.readdirSync(LOCALES_EN).filter(f => /^server(?:-|\.)/.test(f))) for (const v of Object.values(JSON.parse(fs.readFileSync(path.join(LOCALES_EN, f), 'utf8')))) english.add(v);
  for (const [area, table] of Object.entries(tables)) {
    // A text another server file already has stays there (one place per text).
    const own = loadArea(area);
    for (const [k, v] of Object.entries(table)) if (!(k in own) && english.has(v)) delete table[k];
    fs.writeFileSync(areaFile(area), JSON.stringify(table, null, 2) + '\n');
    console.log(`locales/en/${area}.json: ${Object.keys(table).length} texts`);
  }
}
if (require.main === module && process.argv.includes('--server')) {
  const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const dir = path.join(repo, 'packages', 'backend', 'src');
  const files = only.length ? only.map(f => path.resolve(f)) : fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).filter(f => /\.ts$/.test(f) && !/\.d\.ts$|\.test\./.test(f));
  collectServer(files);
}
