/**
 * A source file with its English put back where `tr()`/`trn()`/`desktopText()`/`cliText()` stand:
 * the exact inverse of move-text.cjs. Tests that read a screen's code and look for its words use it,
 * so they keep checking what people see while the words live in locales/en.
 *
 *   {tr('chat.save')}                  → Save
 *   title={tr('chat.yourFiles')}       → title="Your files"
 *   tr('chat.search', { name: String(name) })  → `Search ${name}`
 *   {trn('chat.hello', { b: <b>{name}</b>, count: count })}  → Hello <b>{name}</b>, you have {count} new files.
 *   get label() { return tr('chat.allChats'); }  → label: 'All chats'
 */
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '..', '..');
const CALLS = /^(?:tr|trn|i18nTr|i18nTrn|desktopText|cliText)$/;
let english = null;
let ts = null;

function englishTable() {
  if (english) return english;
  english = {};
  const dir = path.join(repo, 'locales', 'en');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'meta.json')) {
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))) english[`${f.slice(0, -5)}.${k}`] = v; } catch { /* the check reports it */ }
  }
  return english;
}

function englishSource(text, file = 'x.tsx') {
  // Inner calls (a translated word inside a trn() sentence) come back on the next pass.
  for (let i = 0; i < 5; i++) { const next = once(text, file); if (next === text) break; text = next; }
  return text.replace(/^import \{ (?:tr|trn|tr, trn|trn, tr) \} from '[^']*i18n';\n/m, '');
}

function once(text, file) {
  if (!/\b(?:tr|trn|i18nTr|i18nTrn|desktopText|cliText)\('/.test(text)) return text;
  ts ??= require(require.resolve('typescript', { paths: [path.join(repo, 'packages', 'core-ui'), repo] }));
  const table = englishTable();
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.c?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const edits = [];
  const strip = e => { while (e && (ts.isParenthesizedExpression(e) || ts.isAsExpression(e))) e = e.expression; return e; };
  const varsOf = obj => {
    const out = {};
    if (!obj || !ts.isObjectLiteralExpression(obj)) return out;
    for (const p of obj.properties) {
      if (ts.isPropertyAssignment(p)) {
        let v = strip(p.initializer);
        // String(x) was added by the mover for a template value.
        if (ts.isCallExpression(v) && ts.isIdentifier(v.expression) && v.expression.text === 'String' && v.arguments.length === 1) out[p.name.getText(source)] = { code: v.arguments[0].getText(source), wrapped: true };
        else out[p.name.getText(source)] = { code: v.getText(source), jsx: ts.isJsxElement(v) || ts.isJsxSelfClosingElement(v) || ts.isJsxFragment(v) };
      } else if (ts.isShorthandPropertyAssignment(p)) out[p.name.text] = { code: p.name.text };
    }
    return out;
  };
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CALLS.test(node.expression.text) && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      const value = table[node.arguments[0].text];
      if (value === undefined) return ts.forEachChild(node, visit);
      const vars = varsOf(node.arguments[1]);
      const hasVars = Object.keys(vars).length > 0;
      const parent = node.parent;
      const fill = (inJsx) => value.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, n) => {
        const v = vars[n];
        if (!v) return whole;
        if (inJsx) return v.jsx ? v.code : `{${v.code}}`;
        return `\${${v.code}}`;
      });
      // JSX child: {tr(…)} → text
      if (parent && ts.isJsxExpression(parent) && parent.parent && (ts.isJsxElement(parent.parent) || ts.isJsxFragment(parent.parent))) {
        edits.push([parent.getStart(source), parent.getEnd(), fill(true)]);
        return;
      }
      // Attribute: attr={tr(…)} → attr="…" (or attr={`…${x}…`})
      if (parent && ts.isJsxExpression(parent) && parent.parent && ts.isJsxAttribute(parent.parent)) {
        edits.push([parent.getStart(source), parent.getEnd(), hasVars ? `{\`${fill(false)}\`}` : `"${value}"`]);
        return;
      }
      // Getter made by the mover: get label() { return tr('…'); } → label: '…'
      const ret = parent && ts.isReturnStatement(parent) ? parent : null;
      const getter = ret && ret.parent && ts.isBlock(ret.parent) && ret.parent.statements.length === 1 && ret.parent.parent && ts.isGetAccessorDeclaration(ret.parent.parent) ? ret.parent.parent : null;
      if (getter) {
        edits.push([getter.getStart(source), getter.getEnd(), `${getter.name.getText(source)}: '${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`]);
        return;
      }
      edits.push([node.getStart(source), node.getEnd(), hasVars ? `\`${fill(false)}\`` : `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  let out = text;
  for (const [s, e, r] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + r + out.slice(e);
  return out;
}

module.exports = { englishSource, englishTable };
