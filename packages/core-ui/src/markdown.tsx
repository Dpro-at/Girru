import { InlineCommand, useCommandState } from './InlineCommand';
import { UiIcon } from './ui-icons';
import type { CommandRun } from './InlineCommand';
import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { CodeOrFile, FILE_WORD, FileRef, Words, fileOf } from './FileRef';
import type { ReactNode } from 'react';
import { SpecView, parseSpec } from './spec';
import { tr, trn } from './i18n';

/**
 * A small, safe Markdown display for chat replies. Text becomes React
 * elements only (React escapes every string; no HTML is ever parsed or
 * injected). Supported: paragraphs, #-####### headings, > quotes, - * +
 * and 1. lists (with [ ] / [x] task items), | tables |, ``` fenced code
 * (an unterminated fence while a reply streams shows as code) with its
 * language, Copy, line wrap and long-code folding, --- breaks, `inline code`,
 * **bold**, *italic* / _italic_, and [links](address) for http(s) and mailto
 * only; anything else stays plain text. Text blocks take their direction
 * from their own first letters (Arabic paragraphs align right on their own).
 */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(text)}</div>;
}

type Block =
  | { kind: 'p'; lines: string[] }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'ul' | 'ol'; items: string[]; start: number }
  | { kind: 'code'; lang: string; text: string; open: boolean; file?: string }
  | { kind: 'table'; header: string[]; align: ('left' | 'right' | 'center' | undefined)[]; rows: string[][] }
  | { kind: 'hr' };

const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

export function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // CHAT-CONTENT-01: the fence may name its file after the language (```ts src/auth.ts, or title="src/auth.ts").
    const fence = /^\s*(```|~~~)\s*([\w+#.-]*)(?:\s+(?:title=)?["']?([^\s"'`]{1,300})["']?)?\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[i])) body.push(lines[i++]);
      const open = i >= lines.length; // no closing fence yet (a reply still streaming)
      i++;
      out.push({ kind: 'code', lang: fence[2], text: body.join('\n'), open, ...(fence[3] && /[./]/.test(fence[3]) ? { file: fence[3] } : {}) });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const header = cells(line);
      const align = cells(lines[i + 1]).map(c => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : undefined));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push({ kind: 'table', header, align, rows });
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { out.push({ kind: 'h', level: h[1].length, text: h[2].replace(/\s+#+\s*$/, '') }); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push({ kind: 'hr' }); i++; continue; }
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push({ kind: 'quote', lines: q });
      continue;
    }
    const ul = /^\s*[-*+]\s+(.*)$/, ol = /^\s*(\d{1,9})[.)]\s+(.*)$/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line);
      const re = ordered ? ol : ul;
      const items: string[] = [];
      const start = ordered ? Number(ol.exec(line)![1]) : 1;
      while (i < lines.length && (re.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = re.exec(lines[i]);
        if (m) items.push(ordered ? m[2] : m[1]);
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      out.push({ kind: ordered ? 'ol' : 'ul', items, start });
      continue;
    }
    const p: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6})\s|^\s*>|^\s*[-*+]\s|^\s*\d{1,9}[.)]\s|^\s*(```|~~~)/.test(lines[i])) p.push(lines[i++]);
    if (p.length === 0) { p.push(lines[i++]); }
    out.push({ kind: 'p', lines: p });
  }
  return out;
}

function blocks(source: string): ReactNode[] {
  return parseBlocks(source).map((b, k) => {
    switch (b.kind) {
      case 'h': { const H = (`h${Math.min(b.level + 2, 6)}`) as 'h3'; return <H key={k} className={`md-h md-h${b.level}`} dir="auto">{inline(b.text)}</H>; }
      case 'hr': return <div key={k} className="md-hr" role="separator"/>;
      case 'quote': return <blockquote key={k} dir="auto">{withBreaks(b.lines)}</blockquote>;
      case 'ul': return <ul key={k} dir="auto">{b.items.map((t, j) => listItem(t, j))}</ul>;
      case 'ol': return <ol key={k} start={b.start} dir="auto">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>;
      case 'code': return b.lang === 'spec' ? (b.open ? <p key={k} className="spec-pending">{tr('chat.preparingAView')}</p> : <SpecBlock key={k} text={b.text}/>) : (TERMINAL_LANGS.has(b.lang.toLowerCase()) ? <TerminalBlock key={k} text={b.text} open={b.open}/> : <CodeBlock key={k} lang={b.lang} text={b.text} open={b.open} file={b.file}/>);
      case 'table': return <div key={k} className="md-table-wrap"><table className="md-table">
        <thead><tr>{b.header.map((c, j) => <th key={j} style={b.align[j] ? { textAlign: b.align[j] } : undefined} dir="auto">{inline(c)}</th>)}</tr></thead>
        <tbody>{b.rows.map((r, ri) => <tr key={ri}>{b.header.map((_, j) => <td key={j} style={b.align[j] ? { textAlign: b.align[j] } : undefined} dir="auto">{inline(r[j] ?? '')}</td>)}</tr>)}</tbody>
      </table></div>;
      default: return <p key={k} dir="auto">{withBreaks(b.lines)}</p>;
    }
  });
}

function listItem(t: string, j: number) {
  const task = /^\[([ xX])\]\s+(.*)$/.exec(t);
  if (!task) return <li key={j}>{inline(t)}</li>;
  const done = task[1] !== ' ';
  return <li key={j} className="md-task" data-done={done || undefined}><span className="md-check" role="img" aria-label={done ? tr('chat.done') : tr('chat.notDone')}/>{inline(task[2])}</li>;
}

/** Code shown long lines past this are folded behind "Show N more lines". */
export const CODE_FOLD_LINES = 14;

/** A ```spec block drawn as a rich view; one that does not parse stays visible as code. */
function SpecBlock({ text }: { text: string }) {
  // CHAT-TIDY-01: the chat lends the parts what only it can do, like playing an audio file from its folder.
  const { renderAudio, renderGif, renderPosts } = useContext(MarkdownActionsContext);
  return parseSpec(text) ? <SpecView text={text} host={renderAudio || renderGif || renderPosts ? { renderAudio, renderGif, renderPosts } : undefined}/> : <CodeBlock lang="spec" text={text}/>;
}

/**
 * CHAT-CONTENT-01: what a reply's code can do in this place (the chat gives it; elsewhere nothing extra shows):
 * open a named file beside the chat or in Code, and run a terminal command (the owner's own Terminal).
 */
export type MarkdownActions = { openFile?: (path: string) => void; openInCode?: (path: string) => void; runCommand?: (command: string) => void; commandRun?: (command: string, start?: boolean) => CommandRun | null; folderName?: string; renderAudio?: (file: string, title: string) => ReactNode; renderGif?: (id: string, title: string) => ReactNode; renderPosts?: (ids: readonly string[]) => ReactNode };
export const MarkdownActionsContext = createContext<MarkdownActions>({});
const LANG_NAMES: Record<string, string> = { ts: 'TypeScript', tsx: 'TypeScript', typescript: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', javascript: 'JavaScript', py: 'Python', python: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', rust: 'Rust', java: 'Java', php: 'PHP', css: 'CSS', scss: 'SCSS', html: 'HTML', json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', sql: 'SQL', md: 'Markdown', markdown: 'Markdown', swift: 'Swift', kt: 'Kotlin', c: 'C', cpp: 'C++', cs: 'C#', xml: 'XML', diff: 'Diff' };
export const langName = (lang: string) => LANG_NAMES[lang.toLowerCase()] ?? (lang || 'code');
/** Fence languages shown as a command to run. */
export const TERMINAL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'terminal', 'cmd', 'powershell', 'ps1']);
/** A command block's command: the "$ " prompt and output lines (without a prompt, after the first prompt line) dropped. */
export function commandOf(text: string): string {
  const lines = text.split('\n');
  const prompted = lines.filter(l => /^\s*[$>]\s/.test(l));
  return (prompted.length ? prompted.map(l => l.replace(/^\s*[$>]\s/, '')) : lines).join('\n').trim();
}

/** What Run may type into the Terminal: one line, control characters removed, so nothing runs before the owner presses Enter (null for several lines). */
export function terminalLine(command: string): string | null {
  const one = command.replace(/\r\n?/g, '\n').replace(/\n+$/, '').replace(/^\n+/, '');
  if (one.includes('\n')) return null;
  const safe = one.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
  return safe || null;
}

/**
 * CHAT-TIDY-01 D4: true when a reply's command may run with one press — one short line, fully visible, exactly what
 * the block shows (no output lines filtered away), and no shell operators that chain, redirect or substitute.
 */
export function plainCommand(text: string, command: string): boolean {
  const shown = text.replace(/\r\n?/g, '\n').trim().replace(/^\s*[$>]\s/, '');
  return !!command && command === shown && !command.includes('\n') && command.length <= 80
    && !/[;&|$`<>()\\{}*?!~]/.test(command) && !/\s{2,}/.test(command) && !HIDDEN_COMMAND_CHARS.test(command);
}

/** Control and format characters (zero-width, text-direction, tags), separators and invisible fillers; tab and newline allowed. A command with them is copy-only. */
export const HIDDEN_COMMAND_CHARS = /(?![\t\n])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/u;

/**
 * CHAT-CONTENT-01/02: a command in a reply. Copy, and Run on its own session after you allow it;
 * the output shows under the command and in the Terminal pane (the same session).
 */
export function TerminalBlock({ text, open = false }: { text: string; open?: boolean }) {
  const { runCommand, commandRun, folderName } = useContext(MarkdownActionsContext);
  const [copied, setCopied] = useState(false);
  const command = commandOf(text);
  const [review, setReview] = useState(false), [started, setStarted] = useState<CommandRun | null>(null);
  useEffect(() => { setStarted(null); setReview(false); }, [command]);
  const run = started ?? commandRun?.(command) ?? null;
  const s = useCommandState(run);
  const hidden = HIDDEN_COMMAND_CHARS.test(command);
  const canRun = !!(runCommand || commandRun) && !open && !!command && !hidden;
  const busy = !!s && (s.phase === 'starting' || s.phase === 'open' || s.phase === 'stopping');
  const start = () => { setReview(false); setStarted(commandRun?.(command, true) ?? null); };
  const copy = () => { if (!navigator.clipboard) return; void navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined); };
  // One main action, always in the same place: Run, then Stop while it runs, then Run again.
  // CHAT-TIDY-01 D4 (Mohamed 2026-12-13): one press runs a short, plain one-line command that is shown whole right
  // above; anything else (several lines, shell operators, long, or text hidden by the prompt filter) still asks first.
  const main = !canRun || review ? null
    : busy ? <button type="button" className="md-code-btn md-stop" disabled={s?.phase !== 'open'} title={tr('chat.stopThisCommand')} onClick={() => void run?.terminal.stop()}><UiIcon name="stop" size={11}/>{tr('chat.stop2')}</button>
    : <button type="button" className="md-code-btn md-run" aria-expanded={review} title={run ? tr('chat.runThisCommandAgain') : tr('chat.runThisCommand')} onClick={() => { if (commandRun) { if (plainCommand(text, command)) start(); else setReview(true); } else runCommand?.(command); }}><UiIcon name={run ? 'refresh' : 'play'} size={11}/>{run ? tr('chat.runAgain') : tr('chat.run')}</button>;
  return <div className="md-codeblock md-terminal" data-streaming={open || undefined}>
    <div className="md-code-head">
      <span className="md-code-lang">{tr('chat.terminal')}{folderName ? tr('chat.in', { folderName: String(folderName) }) : ''}</span>
      <span className="md-code-actions">
        <button type="button" className="md-code-btn md-icon-btn" onClick={copy} aria-label={copied ? tr('chat.commandCopied') : tr('chat.copyCommand')} title={copied ? tr('chat.copied') : tr('chat.copyCommand')}><UiIcon name={copied ? 'check' : 'copy'} size={12}/></button>
        {main}
      </span>
    </div>
    <pre className="md-code" dir="ltr"><code>{text.split('\n').map((l, i) => <span key={i}>{/^\s*[$>]\s/.test(l) ? <><span className="md-prompt">$ </span>{l.replace(/^\s*[$>]\s/, '')}</> : l}{'\n'}</span>)}</code></pre>
    {hidden && !open && <p className="inline-command-note">{tr('chat.thisCommandHasHiddenCharacters')}</p>}
    {review && <CommandReview command={command} folderName={folderName} onRun={start} onCancel={() => setReview(false)}/>}
    {run && <InlineCommand run={run}/>}
  </div>;
}

/** Ask before running: the exact text that will run, then Run or Cancel (Enter / Esc). */
function CommandReview({ command, folderName, onRun, onCancel }: { command: string; folderName?: string; onRun: () => void; onCancel: () => void }) {
  const runRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { runRef.current?.focus(); }, []);
  const lines = command.split('\n').length;
  return <div className="inline-command-review" role="group" aria-label={tr('chat.runThisCommand2')} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onCancel(); } }}>
    <span className="inline-command-ask">{lines > 1 ? tr('chat.runTheseLines', { lines: String(lines) }) : tr('chat.runThis')}{folderName ? tr('chat.inFolder', { folder: String(folderName) }) : ''}?</span>
    <pre className="inline-command-exact" dir="ltr"><code>{command}</code></pre>
    <span className="inline-command-review-actions">
      <button type="button" onClick={onCancel}>{tr('chat.cancel')}</button>
      <button type="button" ref={runRef} className="md-run" onClick={onRun}><UiIcon name="play" size={11}/>{tr('chat.run')}</button>
    </span>
  </div>;
}

/** A fenced code block: file and language, Open / Open in Code, Copy, wrap for long lines, and folding for long code. */
export function CodeBlock({ lang, text, open = false, file }: { lang: string; text: string; open?: boolean; file?: string }) {
  const actions = useContext(MarkdownActionsContext);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const [wrap, setWrap] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const lines = text.split('\n');
  const fold = !open && lines.length > CODE_FOLD_LINES + 2 && !expanded;
  const wide = lines.some(l => l.length > 90);
  const copy = () => {
    const done = (state: 'done' | 'failed') => { setCopied(state); setTimeout(() => setCopied('idle'), state === 'done' ? 1500 : 2000); };
    if (!navigator.clipboard) { done('failed'); return; }
    navigator.clipboard.writeText(text).then(() => done('done'), () => done('failed'));
  };
  return <div className="md-codeblock" data-streaming={open || undefined}>
    <div className="md-code-head">
      <span className="md-code-lang">{file ? <><span dir="ltr">{file}</span> · {langName(lang || file.split('.').at(-1) || '')}</> : langName(lang)}</span>
      <span className="md-code-actions">
        {file && actions.openFile && <button type="button" className="md-code-btn" title={tr('chat.showTheFileBesideThe')} onClick={() => actions.openFile!(file)}>{tr('chat.open')}</button>}
        {file && actions.openInCode && <button type="button" className="md-code-btn" aria-label={tr('chat.openInCode')} title={tr('chat.openInCode')} onClick={() => actions.openInCode!(file)}>{tr('chat.code')}</button>}
        {wide && <button type="button" className="md-code-btn" aria-pressed={wrap} onClick={() => setWrap(v => !v)}>{wrap ? tr('chat.noWrap') : tr('chat.wrap')}</button>}
        <button type="button" className="md-code-btn" onClick={copy} aria-label={copied === 'done' ? tr('chat.copied') : copied === 'failed' ? tr('chat.copyFailed') : tr('chat.copyCode')}>{copied === 'done' ? tr('chat.copied') : copied === 'failed' ? tr('chat.copyFailed') : tr('chat.copy')}</button>
      </span>
    </div>
    <pre className="md-code" dir="ltr" data-lang={lang || undefined} data-wrap={wrap || undefined}><code>{fold ? lines.slice(0, CODE_FOLD_LINES).join('\n') : text}</code></pre>
    {fold && <button type="button" className="md-code-more" onClick={() => setExpanded(true)}>{trn('chat.showMoreLines', { value: lines.length - CODE_FOLD_LINES })}</button>}
  </div>;
}

function withBreaks(lines: string[]): ReactNode[] {
  return lines.flatMap((l, j) => (j ? [<br key={`b${j}`}/>, ...inline(l, `l${j}`)] : inline(l, `l${j}`)));
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\s][^*\n]*\*)|(_[^_\s][^_\n]*_)/;

const WORD = /[\p{L}\p{N}]/u;

/** Plain text stays a string; only text with a file name in it is looked at again (CHAT-FILES-02). */
const words = (text: string, key: string): ReactNode => (FILE_WORD.test(text) ? <Words key={key} text={text}/> : text);

/** Inline markup to React nodes; plain strings stay strings (escaped by React). */
export function inline(text: string, keyPrefix = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  let before = '';
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) { out.push(words(rest, `${keyPrefix}-w${n++}`)); break; }
    if (m.index > 0) out.push(words(rest.slice(0, m.index), `${keyPrefix}-w${n++}`));
    const tok = m[0];
    // Underscores inside a word (snake_case, qwen3.5:9b-q4_K_M) are text, not emphasis.
    if ((m[3] || m[6]) && (WORD.test(m.index > 0 ? rest[m.index - 1] : before) || WORD.test(rest[m.index + tok.length] ?? ''))) {
      out.push(rest[m.index]);
      before = rest[m.index];
      rest = rest.slice(m.index + 1);
      continue;
    }
    const key = `${keyPrefix}-${n++}`;
    if (m[1]) out.push(<CodeOrFile key={key} text={tok.slice(1, -1)}/>);
    else if (m[2] || m[3]) out.push(<strong key={key}>{inline(tok.slice(2, -2), key)}</strong>);
    else if (m[4]) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok)!;
      const href = safeHref(lm[2]);
      out.push(href ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{lm[1]}</a> : fileOf(lm[2], [], true) ? <FileRef key={key} path={lm[2].replace(/^\.\//, '').replace(/:\d+(?::\d+)?$/, '')} name={lm[1].replace(/`/g, '')}/> : tok);
    } else out.push(<em key={key}>{inline(tok.slice(1, -1), key)}</em>);
    before = tok[tok.length - 1];
    rest = rest.slice(m.index + tok.length);
  }
  return out;
}

/** Only http(s) and mailto links; everything else (javascript:, data:, relative) is refused. */
export function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}
