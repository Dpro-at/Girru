// REPORT-01 (boards RP1–RP3): report a problem from any page. The flag at the end of the
// title bar, Help › Report a Problem… and ⌥⌘B / Ctrl+Alt+B open one sheet: connect GitHub
// once, write what happened, see exactly what is sent (cleaned on this computer), send.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SessionClient } from './session';
import { Sheet } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { useAppInfo } from './app-navigation';
import { PreferenceGroup } from './Preferences';

type Linked = { login: string } | null;
type Status = { ready: boolean; repo: string; linked: Linked };
type Preview = { previewId: string; repo: string; title: string; body: string; removed: number };
type Step = 'loading' | 'not-ready' | 'connect' | 'write' | 'preview' | 'sent';
type DeviceCode = { code: string; url: string; interval: number };
type ProblemBridge = { problemLog?: () => Promise<{ lines: string[]; system: string } | null> };

// Errors this window met in the last 10 minutes (messages only, at most 20).
const errors: { at: number; text: string }[] = [];
let watching = false;
export function watchWindowErrors() {
  if (watching || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  watching = true;
  const keep = (text: string) => { errors.push({ at: Date.now(), text: text.slice(0, 1000) }); if (errors.length > 20) errors.shift(); };
  window.addEventListener('error', e => keep(`${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`));
  window.addEventListener('unhandledrejection', e => keep(`Unhandled: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));
}
export const recentWindowErrors = () => errors.filter(e => Date.now() - e.at < 10 * 60_000).map(e => `${new Date(e.at).toISOString()} ${e.text}`);

const WORDS: Record<string, string> = {
  github_unreachable: 'GitHub could not be reached. Check the internet connection and try again.',
  github_refused: 'GitHub did not accept this. Try again in a moment.',
  reports_closed: 'The reports list is not taking reports right now. Please try again later.',
  report_limit: 'You sent five reports this hour. Please try again later.',
  report_what_missing: 'Write what happened first.',
  report_preview_needed: 'Look at the report again before sending.',
  reports_not_ready: 'Reports are not open yet in this version of Girru.',
};
const say = (code?: string) => (code && WORDS[code]) || 'Something went wrong. Please try again.';

/** The title-bar flag (RP1). */
export function ProblemReportButton({ onOpen }: { onOpen: () => void }) {
  const mac = typeof document !== 'undefined' ? document.documentElement.dataset.desktop === 'mac' || (document.documentElement.dataset.desktop !== 'win' && typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent)) : false;
  const label = `Report a problem (${mac ? '⌥⌘B' : 'Ctrl+Alt+B'})`;
  return <button type="button" className="tool titlebar-report" title={label} aria-label={label} onClick={onOpen}><UiIcon name="flag" size={15}/></button>;
}

/** ⌥⌘B / Ctrl+Alt+B in the window (the desktop menu has the same shortcut). */
export function useProblemReportKey(open: () => void) {
  const run = useRef(open); run.current = open;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === 'KeyB') { e.preventDefault(); run.current(); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
}

/** Highlights the parts the cleaning removed (RP2 preview). */
export function MarkRemoved({ text }: { text: string }) {
  return <>{text.split(/(\[removed: [a-z ]+\])/g).map((part, i) => i % 2 ? <mark key={i} className="report-removed">{part}</mark> : part)}</>;
}

export function ProblemReportSheet({ client, page, onClose }: { client: SessionClient; page: string; onClose: () => void }) {
  const info = useAppInfo();
  const [step, setStep] = useState<Step>('loading');
  const [status, setStatus] = useState<Status | null>(null);
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [what, setWhat] = useState('');
  const [withErrors, setWithErrors] = useState(true);
  const [withLog, setWithLog] = useState(true);
  const [log, setLog] = useState<{ lines: string[]; system: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [sent, setSent] = useState<{ id: string; url: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const windowErrors = useRef(recentWindowErrors()).current;
  useEffect(() => () => { live.current = false; }, []);

  const ask = async <T,>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> => {
    const r = await client.request({ method, path, ...(body !== undefined ? { body } : {}) } as never);
    const b = r.body as T & { code?: string };
    if (r.status >= 400) throw Object.assign(new Error(b?.code ?? 'failed'), { code: b?.code });
    return b;
  };
  const fail = (e: unknown) => {
    const code = (e as { code?: string }).code;
    if (code === 'github_link_needed') { setStatus(s => s && { ...s, linked: null }); setStep('connect'); setProblem('Connect GitHub again to send.'); return; }
    setProblem(say(code));
  };

  useEffect(() => {
    void (async () => {
      try {
        const [s, d] = await Promise.all([ask<Status>('GET', '/api/problem-reports/status'), ask<{ draft: { what: string } | null }>('GET', '/api/problem-reports/draft').catch(() => ({ draft: null }))]);
        if (!live.current) return;
        setStatus(s);
        if (d.draft) setWhat(d.draft.what);
        setStep(!s.ready ? 'not-ready' : s.linked ? 'write' : 'connect');
      } catch (e) { if (live.current) { setStep('not-ready'); fail(e); } }
    })();
    void (window.dproApp as ProblemBridge | undefined)?.problemLog?.().then(v => { if (live.current && v) setLog(v); }).catch(() => {});
  }, []);

  // The device flow: check GitHub every few seconds until linked or stopped.
  useEffect(() => {
    if (!device) return;
    const timer = setInterval(() => {
      void ask<{ state: string; login?: string }>('POST', '/api/problem-reports/link/poll').then(r => {
        if (!live.current) return;
        if (r.state === 'linked' && r.login) { setDevice(null); setStatus(s => s && { ...s, linked: { login: r.login! } }); setProblem(''); setStep('write'); }
        else if (r.state === 'stopped') { setDevice(null); setProblem('The code ran out or was refused. Start again.'); }
      }).catch(e => { if (live.current) { setDevice(null); fail(e); } });
    }, device.interval * 1000);
    return () => clearInterval(timer);
  }, [device]);

  const connect = async () => {
    setBusy(true); setProblem('');
    try { const d = await ask<DeviceCode>('POST', '/api/problem-reports/link/start'); if (live.current) setDevice(d); } catch (e) { fail(e); } finally { if (live.current) setBusy(false); }
  };
  const system = [log?.system, document.documentElement.dataset.desktop ? 'desktop app' : 'browser'].filter(Boolean).join(', ');
  const review = async () => {
    setBusy(true); setProblem('');
    try {
      const p = await ask<Preview>('POST', '/api/problem-reports/preview', { what, page, version: info?.version ?? '', system, errors: windowErrors, log: log?.lines ?? [], includeErrors: withErrors, includeLog: withLog });
      if (live.current) { setPreview(p); setStep('preview'); }
    } catch (e) { fail(e); } finally { if (live.current) setBusy(false); }
  };
  const send = async () => {
    if (!preview) return;
    setBusy(true); setProblem('');
    try { const r = await ask<{ id: string; url: string }>('POST', '/api/problem-reports/send', { previewId: preview.previewId, confirmed: true }); if (live.current) { setSent(r); setStep('sent'); } }
    catch (e) { fail(e); setStep(s => (s === 'preview' ? 'write' : s)); } finally { if (live.current) setBusy(false); }
  };
  const switchRow = (label: string, hint: string, on: boolean, set: (v: boolean) => void) => <div className="report-row">
    <span><b>{label}</b><small>{hint}</small></span>
    <button type="button" role="switch" className="ag-switch" aria-checked={on} aria-label={label} onClick={() => set(!on)}><i/></button>
  </div>;

  const close = <button type="button" onClick={onClose}>{step === 'sent' ? 'Done' : 'Cancel'}</button>;
  let title = 'Report a problem', body: ReactNode = null, actions: ReactNode = close;
  if (step === 'loading') body = <p className="muted">Getting ready…</p>;
  else if (step === 'not-ready') { body = <p>{problem || say('reports_not_ready')}</p>; actions = <button type="button" className="primary" onClick={onClose}>Close</button>; }
  else if (step === 'connect') {
    title = 'Connect GitHub to report';
    body = device ? <>
      <p>On GitHub, type this code and allow Girru Reports. This window carries on by itself.</p>
      <p className="report-code" aria-label="Code for GitHub">{device.code}</p>
      <p className="report-actions-inline">{device.url && <a className="link-button" href={device.url} target="_blank" rel="noopener noreferrer">Open GitHub</a>}<button type="button" className="link-button" onClick={() => void navigator.clipboard?.writeText(device.code)}>Copy code</button></p>
      <p className="muted" role="status">Waiting for GitHub…</p>
    </> : <>
      <p>Reports go to Girru’s public reports list on GitHub, under your GitHub name, so you can follow the answer. Connect your GitHub account once.</p>
      <p className="muted">Girru only opens reports for you. You can disconnect in Settings › Account.</p>
    </>;
    actions = <>{close}{!device && <button type="button" className="primary" disabled={busy} onClick={() => void connect()}>Connect GitHub</button>}</>;
  } else if (step === 'write') {
    const where = [page, info?.version ? `Girru ${info.version}` : '', log?.system ?? ''].filter(Boolean).join(' · ');
    body = <>
      <label className="report-what"><span>What happened?</span>
        <textarea autoFocus rows={5} maxLength={4000} value={what} placeholder="What did you do, and what went wrong?" onChange={e => setWhat(e.target.value)}/></label>
      <div className="report-row"><span><b>This page and version</b><small>{where || 'Always added'}</small></span><UiIcon name="check" size={14}/></div>
      {switchRow(`Errors in this window${windowErrors.length ? ` (${windowErrors.length})` : ''}`, windowErrors.length ? 'From the last 10 minutes' : 'None in the last 10 minutes', withErrors, setWithErrors)}
      {log && switchRow('Log of the last 10 minutes', 'Cleaned before sending', withLog, setWithLog)}
      <p className="muted">Pictures can be added on GitHub after sending. Sent as @{status?.linked?.login}.</p>
    </>;
    actions = <>{close}<button type="button" className="primary" disabled={busy || what.trim().length < 3} onClick={() => void review()}>Review and send</button></>;
  } else if (step === 'preview' && preview) {
    title = 'This is exactly what is sent';
    body = <>
      <p className="muted">{preview.removed ? `${preview.removed} private ${preview.removed === 1 ? 'part was' : 'parts were'} removed (marked).` : 'Nothing private was found.'} It becomes public in {preview.repo} as @{status?.linked?.login}.</p>
      <div className="report-preview" tabIndex={0} aria-label="The report as it will be sent"><b>{preview.title}</b><pre><MarkRemoved text={preview.body}/></pre></div>
    </>;
    actions = <><button type="button" onClick={() => setStep('write')}>Back</button><button type="button" className="primary" disabled={busy} onClick={() => void send()}>Send report</button></>;
  } else if (step === 'sent' && sent) {
    title = `Report ${sent.id} sent`;
    body = <><p>Thank you. You can follow it, answer questions and add pictures on GitHub.</p>
      <p><a className="link-button" href={sent.url} target="_blank" rel="noopener noreferrer">Open it on GitHub</a></p></>;
  }
  return <Sheet title={title} onClose={onClose} wide={step === 'preview'} actions={actions}>
    {body}
    {problem && step !== 'not-ready' && <p className="report-problem" role="alert">{problem}</p>}
  </Sheet>;
}

/** Settings › Account: the GitHub account used for reports, and my reports (RP3). */
export function ProblemReportAccount({ client }: { client: SessionClient }) {
  const [data, setData] = useState<{ ready: boolean; linked: Linked; items: { id: string; title: string; open: boolean; url: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const s = await client.request({ method: 'GET', path: '/api/problem-reports/status' } as never);
      const st = s.body as Status;
      if (s.status !== 200) return;
      const m = st.linked ? await client.request({ method: 'GET', path: '/api/problem-reports/mine' } as never) : null;
      const mine = (m?.status === 200 ? m.body : { linked: st.linked, items: [] }) as { linked: Linked; items: [] };
      setData({ ready: st.ready, linked: mine.linked, items: mine.items ?? [] });
    } catch { /* offline: the place stays hidden */ }
  };
  useEffect(() => { void load(); }, []);
  if (!data || (!data.ready && !data.linked)) return null;
  const disconnect = async () => { setBusy(true); try { await client.request({ method: 'POST', path: '/api/problem-reports/unlink' } as never); await load(); } finally { setBusy(false); } };
  return <div className="report-account"><PreferenceGroup title="Problem reports" note="Reports are public on GitHub and sent under your GitHub name.">
    <div className="preference-row"><span className="preference-icon"><UiIcon name="flag" size={18}/></span><div className="preference-label"><strong>GitHub</strong><small>{data.linked ? `@${data.linked.login}` : 'Not connected · you connect when you first report a problem'}</small></div>
      {data.linked && <div className="preference-control"><button type="button" disabled={busy} onClick={() => void disconnect()}>Disconnect</button></div>}</div>
    {data.linked && (data.items.length
      ? <ul className="report-list" aria-label="My reports">{data.items.map(x => <li key={x.id}><a href={x.url} target="_blank" rel="noopener noreferrer"><span className="report-id">{x.id}</span>{x.title}</a><small>{x.open ? 'Open' : 'Closed'}</small></li>)}</ul>
      : <p className="preference-inline-notice">No reports yet. Use the flag at the top of the window to report a problem.</p>)}
  </PreferenceGroup></div>;
}
