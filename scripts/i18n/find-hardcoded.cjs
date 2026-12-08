#!/usr/bin/env node
/**
 * Finds text people see that is still written in the code instead of the language files.
 *
 *   npm run i18n:find                     every part, a summary per part and per file
 *   npm run i18n:find -- --list [path…]   every hit as file:line "text"
 *   npm run i18n:find -- --part cli       one part only
 *   npm run i18n:find -- --ci             fails when a file has more hits than the baseline
 *   npm run i18n:find -- --update-baseline  writes the current counts (only ever lower them)
 *
 * It reads the code with the TypeScript parser (no regular expressions over code), so it sees
 * JSX text, text attributes (title, aria-label, placeholder, alt, label…), strings shown in JSX,
 * user-facing object fields (label, title, description, message…), messages passed to
 * setError/toast/confirm…, desktop menus and dialogs, server error replies and CLI output.
 *
 * Not reported: product names, code-looking strings (paths, ids, URLs, CSS), anything inside
 * an element with lang="en" (developer-only parts), <code> elements, and a line or the line
 * after a comment that contains `i18n-ignore`.
 */
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '..', '..');
const BASELINE = path.join(__dirname, 'hardcoded-baseline.json');

function loadTs() {
  for (const base of [repo, path.join(repo, 'packages', 'core-ui'), path.join(repo, 'packages', 'backend')]) {
    try { return require(require.resolve('typescript', { paths: [base] })); } catch { /* try the next one */ }
  }
  throw new Error('TypeScript is needed: run npm ci in packages/core-ui');
}

/** The parts of Girru people see, and which of their files hold text. */
const PARTS = [
  { name: 'interface', dir: 'packages/core-ui/src', ext: /\.(?:tsx|ts)$/, skip: /(?:\.test\.|\.d\.ts$|\/fixtures?\/|locale-files\.ts$|i18n\.tsx$|pseudo-locales\.ts$|-mock\.ts$|-fixture\.ts$)/ },
  { name: 'desktop', dir: 'packages/desktop/src', ext: /\.c?js$/, skip: /(?:\/pages\/|preload\.cjs$|\.test\.)/ },
  { name: 'server', dir: 'packages/backend/src', ext: /\.ts$/, skip: /(?:\.test\.|\.d\.ts$|\/prompts?\/|\/migrations?\/)/ },
  { name: 'cli', dir: 'packages/cli/src', ext: /\.ts$/, skip: /\.test\./ },
];

const NAMES = new Set(['Girru', 'Dpro', 'Ollama', 'Google', 'Node.js', 'MCP', 'SSH', 'GitHub', 'OpenAI', 'Anthropic', 'Claude', 'ChatGPT', 'Codex', 'Gemini', 'Telegram', 'WhatsApp', 'Discord', 'Slack', 'macOS', 'Windows', 'Linux', 'iOS', 'Android', 'LM Studio', 'PostgreSQL', 'SQLite', 'Docker', 'GenVR', 'JSON', 'CSV', 'PDF', 'URL', 'API', 'OK', 'AM', 'PM']);
/** JSX attributes that are shown to people (or read aloud). */
const TEXT_ATTRS = new Set(['aria-label', 'aria-description', 'aria-placeholder', 'aria-roledescription', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label', 'description', 'hint', 'emptyText', 'empty', 'helpText', 'help', 'tooltip', 'subtitle', 'heading', 'caption', 'confirmLabel', 'cancelLabel', 'actionLabel', 'buttonLabel', 'message', 'detail', 'summary', 'note', 'text', 'labelText']);
/** Object fields that hold text people see. */
const TEXT_FIELDS = new Set(['label', 'title', 'description', 'placeholder', 'hint', 'message', 'detail', 'summary', 'tooltip', 'subtitle', 'heading', 'caption', 'emptyText', 'helpText', 'help', 'confirmLabel', 'cancelLabel', 'actionLabel', 'buttonLabel', 'body', 'note', 'blurb', 'tagline', 'lead', 'question', 'explanation', 'reason', 'warning']);
/** Calls whose first text argument is shown to people. */
const TEXT_CALLS = new Set(['setError', 'setMessage', 'setNotice', 'setStatus', 'setInfo', 'setWarning', 'setHint', 'setToast', 'showToast', 'toast', 'notify', 'alert', 'confirm', 'prompt', 'setFeedback', 'setBanner', 'announce', 'setResult', 'setProblem', 'setSaved', 'flash']);
const CLI_CALLS = new Set(['log', 'error', 'warn', 'info', 'write', 'description', 'option', 'requiredOption', 'argument', 'success', 'fail', 'succeed', 'start', 'text']);
const SERVER_FIELDS = new Set(['error', 'message', 'detail', 'hint', 'reason', 'title', 'description', 'label']);

/** Text that reads like words for people, not code: returns the cleaned text or null. */
function words(raw) {
  const v = String(raw).replace(/\s+/g, ' ').trim();
  if (!/[A-Za-z]{2,}/.test(v) || NAMES.has(v)) return null;
  if (/^(?:https?:|mailto:|file:|data:|\.{0,2}\/|#|--?[a-z])/.test(v)) return null; // links, paths, anchors, flags
  if (!/\s/.test(v)) {
    // One word: code unless it is a capitalised word or ends like a sentence ("Save", "Done.").
    const core = v.replace(/[.!?…:]+$/, '');
    if (!core || /[._/:@=<>{}[\]\\|$]|^[a-z]+(?:[A-Z][a-z0-9]*)+$|^[a-z0-9]+(?:-[a-z0-9]+)+$|^[a-z0-9_]+$|^[A-Z0-9_]+$/.test(core)) return null;
    if (!/^[A-Z][a-z]/.test(v) && !/[.!?…:]$/.test(v)) return null;
  }
  { // CSS classes: lower-case tokens, most of them with -, : or a digit
    const tokens = v.split(' ');
    if (tokens.every(t => /^[!a-z0-9:_\-[\]/.%#()]+$/.test(t)) && tokens.filter(t => /[-:\d]/.test(t)).length * 2 >= tokens.length) return null;
  }
  if (/^[\w.-]+\s*[=(]/.test(v) && !/\s[a-z]+\s[a-z]+\s/.test(v)) return null; // code or SQL fragments
  if (/^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH)\b/.test(v)) return null;
  return v;
}

function ignoredLines(text) {
  const out = new Set();
  text.split('\n').forEach((line, i) => { if (line.includes('i18n-ignore')) { out.add(i + 1); out.add(i + 2); } });
  return out;
}

/** All hard-coded text in one file: [{ line, text, kind }]. */
function scanFile(file, part, ts = loadTs()) {
  const text = fs.readFileSync(file, 'utf8');
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const skipLines = ignoredLines(text);
  const found = [];
  const seen = new Set();
  const lineOf = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const englishOnly = node => {
    for (let n = node; n; n = n.parent) {
      const attributes = ts.isJsxElement(n) ? n.openingElement.attributes : ts.isJsxSelfClosingElement(n) ? n.attributes : null;
      if (attributes?.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(source) === 'lang' && a.initializer && ts.isStringLiteral(a.initializer) && a.initializer.text === 'en')) return true;
      if (ts.isJsxElement(n) && ['code', 'pre', 'kbd', 'samp'].includes(n.openingElement.tagName.getText(source))) return true;
    }
    return false;
  };
  const report = (node, value, why) => {
    const v = words(value);
    if (!v) return;
    const line = lineOf(node);
    if (skipLines.has(line) || seen.has(node.pos) || englishOnly(node)) return;
    seen.add(node.pos);
    found.push({ line, text: v, kind: why });
  };
  const literalText = e => (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) ? e.text
    : ts.isTemplateExpression(e) ? [e.head.text, ...e.templateSpans.map(s => s.literal.text)].join(' {…} ') : null;
  /** Reports the text an expression can produce: literals, both sides of `a ? b : c`, the fallback in `a || b`. */
  const shown = (e, why) => {
    if (!e) return;
    const t = literalText(e);
    if (t !== null) return report(e, t, why);
    if (ts.isConditionalExpression(e)) { shown(e.whenTrue, why); shown(e.whenFalse, why); }
    else if (ts.isBinaryExpression(e) && ['||', '??', '&&'].includes(e.operatorToken.getText(source))) shown(e.right, why);
    else if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) { shown(e.left, why); shown(e.right, why); }
    else if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e)) shown(e.expression, why);
    else if (ts.isCallExpression(e) && /^chalk\b/.test(e.expression.getText(source))) e.arguments.forEach(a => shown(a, why));
  };
  const calleeName = call => {
    const c = call.expression;
    if (ts.isIdentifier(c)) return c.text;
    if (ts.isPropertyAccessExpression(c)) return c.name.text;
    return '';
  };
  const calleeObject = call => (ts.isPropertyAccessExpression(call.expression) ? call.expression.expression.getText(source) : '');
  const isTranslateCall = node => {
    for (let n = node.parent; n && !ts.isSourceFile(n); n = n.parent) {
      if (ts.isCallExpression(n) && /^(?:t|tn|tr|trn|tx|girruT|translate|getTranslator|i18nT|i18nTr|i18nTrn|cliText|desktopText)$/.test(calleeName(n))) return true;
      if (ts.isBlock(n)) return false;
    }
    return false;
  };

  const visit = node => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node) && !ts.isLiteralTypeNode(node)) return;
    if (ts.isLiteralTypeNode(node) || ts.isEnumDeclaration(node)) return;
    if (part === 'interface' || part === 'desktop') {
      if (ts.isJsxText(node)) report(node, node.text, 'jsx');
      else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText(source))) {
        const init = node.initializer;
        if (init && ts.isStringLiteral(init)) report(init, init.text, 'attr');
        else if (init && ts.isJsxExpression(init)) shown(init.expression, 'attr');
      } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) shown(node.expression, 'jsx');
    }
    if (ts.isPropertyAssignment(node) && !isTranslateCall(node)) {
      const name = node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) ? node.name.text : '';
      const fields = part === 'server' ? SERVER_FIELDS : TEXT_FIELDS;
      if (fields.has(name)) {
        // Server: only replies sent to people ({ error: '…' } given to send/json/reply).
        if (part !== 'server' || inReply(node)) shown(node.initializer, 'field');
      }
      if (part === 'desktop' && ['buttons'].includes(name) && ts.isArrayLiteralExpression(node.initializer)) node.initializer.elements.forEach(e => shown(e, 'dialog'));
    }
    if (ts.isCallExpression(node) && !isTranslateCall(node)) {
      const name = calleeName(node);
      const arg = node.arguments[0];
      if ((part === 'interface' || part === 'desktop') && TEXT_CALLS.has(name)) shown(arg, 'message');
      if (part === 'cli' && CLI_CALLS.has(name) && /^(?:console|process\.std(?:out|err)|program|cmd|command|spinner|s|ora|logger|log|p|prompts|clack|\w+Command)$|^$/.test(calleeObject(node) || '')) node.arguments.forEach(a => shown(a, 'output'));
      if (part === 'cli' && ['description', 'option', 'requiredOption', 'argument'].includes(name)) node.arguments.forEach(a => shown(a, 'output'));
      if (part === 'desktop' && /^(?:showMessageBox|showMessageBoxSync|showErrorBox)$/.test(name)) node.arguments.forEach(a => shown(a, 'dialog'));
    }
    if (part === 'desktop' && ts.isNewExpression(node) && node.expression.getText(source) === 'Notification' && node.arguments?.[0] && ts.isObjectLiteralExpression(node.arguments[0])) {
      for (const p of node.arguments[0].properties) if (ts.isPropertyAssignment(p) && ['title', 'body', 'subtitle'].includes(p.name.getText(source))) shown(p.initializer, 'notification');
    }
    ts.forEachChild(node, visit);
  };
  function inReply(node) {
    for (let n = node.parent; n && !ts.isSourceFile(n); n = n.parent) {
      if (ts.isCallExpression(n)) return /^(?:send|json|code|status|reply|fail|sendError|badRequest|forbidden|notFound|conflict)$/.test(calleeName(n));
      if (ts.isReturnStatement(n) || ts.isBlock(n)) return false;
    }
    return false;
  }
  visit(source);
  return found;
}

function partFiles(part) {
  const dir = path.join(repo, part.dir);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true })
    .map(f => path.join(dir, f))
    .filter(f => part.ext.test(f) && !(part.skip && part.skip.test(f.split(path.sep).join('/'))) && !f.split(path.sep).includes('node_modules'));
}

/** Server reply texts already listed in locales/en/server*.json (the reply hook translates them). */
const norm = t => String(t).replace(/\s*\{(?:…|[A-Za-z][A-Za-z0-9_]*)\}\s*/g, '{}').replace(/\s+/g, ' ').trim();
function listedServerTexts() {
  const dir = path.join(repo, 'locales', 'en');
  const out = new Set();
  for (const f of fs.readdirSync(dir).filter(f => /^server(?:-[a-z0-9-]+)?\.json$/.test(f))) {
    try { for (const v of Object.values(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))) out.add(norm(v)); } catch { /* the check reports bad JSON */ }
  }
  return out;
}

/** { 'packages/core-ui/src/ChatView.tsx': [{ line, text, kind }] } for the chosen parts (or files). */
function scan({ parts = PARTS.map(p => p.name), only = [] } = {}) {
  const ts = loadTs();
  const result = {};
  let listed = null;
  for (const part of PARTS.filter(p => parts.includes(p.name))) {
    for (const file of partFiles(part)) {
      const rel = path.relative(repo, file).split(path.sep).join('/');
      if (only.length && !only.some(o => rel.includes(o))) continue;
      let hits = scanFile(file, part.name, ts);
      if (part.name === 'server') { listed ??= listedServerTexts(); hits = hits.filter(h => !listed.has(norm(h.text))); }
      if (hits.length) result[rel] = { part: part.name, hits };
    }
  }
  return result;
}

const readBaseline = () => { try { return JSON.parse(fs.readFileSync(BASELINE, 'utf8')); } catch { return {}; } };

/** Files that have more hard-coded text than the baseline allows. */
function overBaseline(result, baseline = readBaseline()) {
  const over = [];
  for (const [file, { hits }] of Object.entries(result)) {
    const allowed = baseline[file] ?? 0;
    if (hits.length > allowed) over.push({ file, allowed, now: hits.length, hits });
  }
  return over;
}

function main(argv) {
  const args = argv.slice(2);
  const flag = name => args.includes(name);
  const value = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const partArg = value('--part');
  const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--part');
  const result = scan({ parts: partArg ? partArg.split(',') : undefined, only });
  if (flag('--update-baseline')) {
    const old = readBaseline();
    const next = Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)).map(([f, r]) => [f, r.hits.length]));
    const rising = Object.entries(next).filter(([f, n]) => n > (old[f] ?? 0) && Object.keys(old).length);
    if (rising.length && !flag('--allow-rise')) {
      console.error(`The baseline only goes down. These files have new hard-coded text; move it to locales/en first:\n${rising.map(([f, n]) => `  ${f}: ${old[f] ?? 0} → ${n}`).join('\n')}\n(--allow-rise overrides, for a first baseline only)`);
      process.exitCode = 1; return;
    }
    fs.writeFileSync(BASELINE, JSON.stringify(next, null, 2) + '\n');
    console.log(`Baseline written: ${Object.values(next).reduce((a, b) => a + b, 0)} texts in ${Object.keys(next).length} files.`);
    return;
  }
  if (flag('--ci')) {
    const over = overBaseline(result);
    if (over.length) {
      console.error('New hard-coded text. Put it in locales/en/<area>.json and use t(\'<area>.<key>\') (docs/contributing/translations.md):');
      for (const o of over) {
        console.error(`  ${o.file}: ${o.now} texts, ${o.allowed} allowed`);
        for (const h of o.hits.slice(0, 12)) console.error(`    ${o.file}:${h.line}  "${h.text}"`);
      }
      process.exitCode = 1;
    } else console.log('PASS: no new hard-coded text');
    return;
  }
  if (flag('--json')) { process.stdout.write(JSON.stringify(result, null, 2) + '\n'); return; }
  if (flag('--list')) {
    for (const [file, { hits }] of Object.entries(result)) for (const h of hits) console.log(`${file}:${h.line}  [${h.kind}] "${h.text}"`);
    return;
  }
  const byPart = {};
  for (const [file, { part, hits }] of Object.entries(result)) (byPart[part] ??= []).push([file, hits.length]);
  for (const part of PARTS.filter(p => !partArg || partArg.split(',').includes(p.name))) {
    const rows = (byPart[part.name] ?? []).sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((a, [, n]) => a + n, 0);
    console.log(`\n${part.name}: ${total} hard-coded texts in ${rows.length} files`);
    for (const [file, n] of rows.slice(0, flag('--all') ? Infinity : 15)) console.log(`  ${String(n).padStart(5)}  ${file}`);
    if (!flag('--all') && rows.length > 15) console.log(`  … ${rows.length - 15} more (--all)`);
  }
}

module.exports = { scan, scanFile, words, overBaseline, readBaseline, PARTS };
if (require.main === module) main(process.argv);
