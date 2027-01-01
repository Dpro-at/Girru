import { createContext, useContext, type MouseEvent, type ReactNode } from 'react';

/**
 * CHAT-FILES-02: a file in the chat is part of the sentence: a small picture of its kind and its name, in the size of
 * the text, underlined, one press opens it beside the chat. No frame and no card.
 */
const KIND: Record<string, string> = {
  md: 'md', markdown: 'md', txt: 'text', log: 'text', html: 'html', htm: 'html', xml: 'html', css: 'css', scss: 'css',
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'ts', tsx: 'ts', py: 'code', rb: 'code', go: 'code', rs: 'code', java: 'code', kt: 'code', swift: 'code', php: 'code', c: 'code', h: 'code', cpp: 'code', cs: 'code', sql: 'code', vue: 'code',
  sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'shell', bat: 'shell', json: 'data', yml: 'data', yaml: 'data', toml: 'data', csv: 'table', xlsx: 'table', xls: 'table',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', avif: 'image', mp4: 'video', webm: 'video', mov: 'video', mp3: 'audio', wav: 'audio', m4a: 'audio', ogg: 'audio',
  pdf: 'pdf', docx: 'word', doc: 'word', pptx: 'slides', ppt: 'slides', zip: 'zip', gz: 'zip',
};
const extOf = (path: string) => (/\.([a-z0-9]{1,8})$/i.exec(path)?.[1] ?? '').toLowerCase();
export const fileKind = (path: string): string => KIND[extOf(path)] ?? 'text';

const sheet = <path d="M9.5 1.5H4A1.5 1.5 0 0 0 2.5 3v10A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V5.5zM9.5 1.5v4h4"/>;
const GLYPH: Record<string, ReactNode> = {
  md: <path d="M1.5 11.5v-7l3 3.5 3-3.5v7M12 4.5v7M9.8 9.3l2.2 2.2 2.2-2.2"/>,
  text: <>{sheet}<path d="M5.5 8.5h5M5.5 11h3.5"/></>,
  html: <path d="M5 4L1.5 8 5 12M11 4l3.500 4L11 12M9 3L7 13"/>,
  css: <path d="M6 2.500L4.500 13.500M11.500 2.500L10 13.500M2.500 6h11.500M2 10h11.500"/>,
  js: <path d="M6 3.500v7a2 2 0 0 1-4 0M14 5a2.200 1.900 0 0 0-4.300.6C9.700 8 14 7.300 14 10a2.200 1.900 0 0 1-4.500.5"/>,
  ts: <path d="M1.500 3.500h6M4.500 3.500v9M14 5a2.200 1.900 0 0 0-4.300.6C9.700 8 14 7.300 14 10a2.200 1.900 0 0 1-4.500.5"/>,
  code: <path d="M5 4L1.500 8 5 12M11 4l3.500 4L11 12"/>,
  shell: <path d="M2 4l4 4-4 4M8 12.500h6"/>,
  data: <path d="M6 2.500c-2 0-2 1-2 2.500s0 3-2 3c2 0 2 1.500 2 3s0 2.500 2 2.500M10 2.500c2 0 2 1 2 2.500s0 3 2 3c-2 0-2 1.500-2 3s0 2.500-2 2.500"/>,
  table: <path d="M2 3h12v10H2zM2 6.300h12M2 9.600h12M6.500 3v10"/>,
  image: <><path d="M2 3h12v10H2z"/><circle cx="5.500" cy="6.300" r="1"/><path d="M3 12.500l4-3.500 2 1.500L11 8l3 3"/></>,
  video: <><path d="M2 3h12v10H2z"/><path d="M6.800 6v4l3.200-2z" fill="currentColor"/></>,
  audio: <><circle cx="4.500" cy="12" r="1.800"/><circle cx="11.500" cy="10.500" r="1.800"/><path d="M6.300 12V4l7-1.500v8"/></>,
  pdf: <>{sheet}<path d="M5.500 12V8.300h1.600a1.200 1.200 0 0 1 0 2.400H5.500"/></>,
  word: <>{sheet}<path d="M5 8.300l1.200 3.700L8 9l1.800 3L11 8.300"/></>,
  slides: <path d="M2 3h12v8H2zM8 11v2.500M5.500 13.500h5M5 8.500l2-2 1.500 1.200L11 5.500"/>,
  zip: <>{sheet}<path d="M7 3v1.200M7 6v1.200M7 9v1.200M6 12h2"/></>,
};

/** The small picture of a file's kind. */
export function FileMark({ path }: { path: string }) {
  const kind = fileKind(path);
  return <svg className="file-mark" data-kind={kind} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{GLYPH[kind]}</svg>;
}

export type FileRefs = { open?: (path: string, mark?: string) => void; menu?: (e: MouseEvent, path: string) => void };
export const FileRefsContext = createContext<FileRefs>({});
/** The files of the reply being drawn: a name in its text finds its folder here. */
export const ReplyPathsContext = createContext<readonly string[]>([]);

export function FileRef({ path, name, mark }: { path: string; name?: string; mark?: string }) {
  const { open, menu } = useContext(FileRefsContext);
  const text = <><FileMark path={path}/><span dir="ltr">{name ?? path.split('/').at(-1)}</span></>;
  if (!open) return <span className="file-ref" title={path}>{text}</span>;
  return <button type="button" className="file-ref" title={path} onClick={() => open(path, mark)} onContextMenu={e => { if (menu) { e.preventDefault(); menu(e, path); } }}>{text}</button>;
}

const SAFE = /^(?!\/)(?!.*\.\.)(?:[\p{L}\p{N}_.@()+-]+\/)*[\p{L}\p{N}_.@()+-]+$/u;
/**
 * The file a word in a reply means, or null. A file the reply worked with is found by its path or its name; another one
 * only when it was written as code and cannot be a product's name (Node.js, Next.js).
 */
export function fileOf(word: string, paths: readonly string[], asCode: boolean): string | null {
  const w = word.replace(/^\.\//, '').replace(/:\d+(?::\d+)?$/, '');
  if (!KIND[extOf(w)] || !SAFE.test(w)) return null;
  const known = paths.filter(p => p === w || p.endsWith('/' + w));
  if (known.length === 1) return known[0];
  if (known.includes(w)) return w;
  return asCode && !known.length && (w.includes('/') || !/^[a-z]+\.js$/i.test(w)) ? w : null;
}

/** `name` written as code: a file reference when it is a file, else the code as before. */
export function CodeOrFile({ text }: { text: string }) {
  const paths = useContext(ReplyPathsContext), { open } = useContext(FileRefsContext);
  const path = open ? fileOf(text, paths, true) : null;
  return path ? <FileRef path={path} name={text.replace(/^\.\//, '').split('/').at(-1)}/> : <code className="md-inline">{text}</code>;
}

/** Plain words of a reply: the names of files it worked with become references. */
export function Words({ text }: { text: string }) {
  const paths = useContext(ReplyPathsContext), { open } = useContext(FileRefsContext);
  if (!open || !paths.length) return <>{text}</>;
  return <>{text.split(FILE_WORD).map((w, i) => { const path = i % 2 ? fileOf(w, paths, false) : null; return path ? <FileRef key={i} path={path} name={w.split('/').at(-1)}/> : w; })}</>;
}
/** A word that ends like a file name (one capture group, so split keeps the words). */
export const FILE_WORD = /((?:[\p{L}\p{N}_@()+-][\p{L}\p{N}_.@()+-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.[a-z0-9]{1,8})(?![\p{L}\p{N}_/])/iu;
