// Document memory in the page (KNOW-INDEX-01, board K1): plain words for a
// file that can't be read, the PDF upload helper, and the status line of a
// project row. The wire rules live in doc-index-contract.js.
import { READ_PDF_PATH } from './doc-index-contract.js';
import type { DocProject } from './doc-index-contract.js';
import { tr } from './i18n';

/** 10 MB of PDF at most (Agent › Files and chat attachments). */
export const PDF_BYTES = 10 * 1024 * 1024;

/** The reason codes of a file that can't be read, in plain words (codes never show). */
export const PDF_UNREADABLE: Record<string, string> = {
  get no_text() { return tr('doc-index-text.noText'); },
  get encrypted() { return tr('doc-index-text.encrypted'); },
  get fonts() { return tr('doc-index-text.fonts'); },
  get damaged() { return tr('doc-index-text.damaged'); },
  get not_pdf() { return tr('doc-index-text.damaged'); },
  get encoding() { return tr('doc-index-text.notTextFormat'); },
  get binary() { return tr('doc-index-text.notTextFormat'); },
  get too_large() { return tr('doc-index-text.tooLarge'); },
  get unreadable() { return tr('doc-index-text.unreadable'); },
};

/** A picked or dropped file as base64 (no data: prefix). */
export async function pdfBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

type Requester = { request: (r: never) => Promise<{ status: number; body: unknown }> };
/** A chat attachment: the PDF's text with its pages marked, or why it can't be read. */
export async function readPdf(client: Requester, file: Blob): Promise<{ text: string } | { reason: string }> {
  try {
    const r = await client.request({ method: 'POST', path: READ_PDF_PATH, body: { data: await pdfBase64(file) } } as never);
    if (r.status !== 200) return { reason: 'unreadable' };
    return r.body as { text: string } | { reason: string };
  } catch { return { reason: 'unreadable' }; }
}

/** One quiet line under a project: Up to date · Reading… · Not read. */
export function statusLine(p: DocProject, now = Date.now()): string {
  if (!p.hasFolder) return tr('doc-index-text.noFolder');
  const s = p.source;
  if (!s || !s.enabled) return tr('doc-index-text.notRead');
  if (s.state === 'running' || s.state === 'pending') return s.files ? tr('doc-index-text.readingSoFar', { count: s.files }) : tr('doc-index-text.reading');
  if (s.state === 'error') return tr('doc-index-text.readError');
  const ago = s.scannedAt ? Math.max(0, Math.round((now - Date.parse(s.scannedAt)) / 60000)) : null;
  const when = ago === null ? '' : ago < 1 ? tr('doc-index-text.readJustNow') : ago < 60 ? tr('doc-index-text.readMinAgo', { count: ago }) : ago < 1440 ? tr('doc-index-text.readHoursAgo', { count: Math.round(ago / 60) }) : tr('doc-index-text.readDaysAgo', { count: Math.round(ago / 1440) });
  const files = tr('doc-index-text.upToDate', { count: s.files });
  return when ? `${files} · ${when}` : files;
}

/** A citation as the chip and the details say it: "spec.pdf · p. 2" or "guide.md › Setup". */
export function citeLabel(c: { file: string; page: number | null; heading: string | null }, short = true): string {
  const name = short ? c.file.split('/').pop() ?? c.file : c.file;
  if (c.page !== null) return short ? tr('doc-index-text.citePageShort', { name, page: c.page }) : tr('doc-index-text.citePage', { name, page: c.page });
  const h = c.heading?.split(' › ').pop();
  return h ? `${name} › ${h}` : name;
}
