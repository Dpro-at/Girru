// DOWNLOADS-01 (boards DL1–DL3): App Store › Downloads — what Girru can bring to this computer.
// Groups: Needs you · Downloading · On this computer · Can be downloaded. Select a row; its details,
// licence and one main button show on the right. Outside items ask once for the publisher's terms.
import { bringVoiceProgram, useVoicePrograms, voiceEngineOf } from './voice-programs';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { Sheet } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { tr } from './i18n';
import { DOWNLOADS_PATH, DOWNLOADS_RESTORE_PATH, downloadActionPath } from './downloads-contract.js';
import type { DownloadDevice, DownloadGroup, DownloadRow } from './downloads-contract.js';

/** A size in plain words: MB under 1 GB, else GB with one decimal. */
export const sizeWords = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
const percent = (row: DownloadRow) => row.size ? Math.min(100, Math.floor((row.received / row.size) * 100)) : 0;
const ICON: Record<DownloadGroup, UiIconName> = { girru: 'brain', phones: 'mobile', characters: 'person', models: 'cpu', pictures: 'image' };
const busy = (row: DownloadRow) => row.state === 'downloading' || row.state === 'waiting';
const moving = (row: DownloadRow) => busy(row) || row.state === 'paused' || row.state === 'failed';
/** Pause and Stop are ours only for files this centre downloads itself. */
const ours = (row: DownloadRow) => !row.managed;
/** The 2D characters and every avatar set: once here, the button opens Store › Avatars. */
const isAvatars = (row: DownloadRow) => row.id === 'girru-characters-2d' || row.id.startsWith('avatar-set-');

export type DownloadFilter = 'all' | 'girru' | 'phones' | 'characters' | 'models' | 'pictures';
const FILTERS: DownloadFilter[] = ['all', 'girru', 'phones', 'characters', 'models', 'pictures'];
const FILTER_KEYS: Record<DownloadFilter, string> = { all: 'downloads.filterAll', girru: 'downloads.filterGirru', phones: 'downloads.filterPhones', characters: 'downloads.filterCharacters', models: 'downloads.filterModels', pictures: 'downloads.filterPictures' };
const filterLabel = (f: DownloadFilter) => tr(FILTER_KEYS[f]);

/** Rows the owner has to decide on (agents' suggestions not yet added). */
export const needsYou = (rows: DownloadRow[]) => rows.filter(row => row.suggested && row.state !== 'added' && !moving(row));

/** The groups of the place, in order; empty groups are left out. */
export function downloadGroups(rows: DownloadRow[]) {
  const asked = new Set(needsYou(rows).map(row => row.id));
  return [
    { key: 'needs', title: tr('downloads.groupNeedsYou'), rows: rows.filter(row => asked.has(row.id)) },
    { key: 'moving', title: tr('downloads.groupDownloading'), rows: rows.filter(moving) },
    { key: 'here', title: tr('downloads.groupOnThisComputer'), rows: rows.filter(row => row.state === 'added') },
    { key: 'can', title: tr('downloads.groupCanBeDownloaded'), rows: rows.filter(row => !asked.has(row.id) && !moving(row) && row.state !== 'added' && row.state !== 'checking' && row.state !== 'not-here') },
    { key: 'unavailable', title: tr('downloads.unavailable'), rows: rows.filter(row => !asked.has(row.id) && (row.state === 'checking' || row.state === 'not-here')) },
  ].filter(group => group.rows.length);
}

/** The line under a row's name. */
export function rowLine(row: DownloadRow): string {
  const size = row.size ? sizeWords(row.size) : null;
  switch (row.state) {
    case 'downloading': return row.size ? tr('downloads.lineDownloading', { percent: String(percent(row)), size: size! }) : tr('downloads.lineStarting');
    case 'waiting': return tr('downloads.lineWaiting');
    case 'paused': return tr('downloads.linePaused', { percent: String(percent(row)) });
    case 'failed': return row.reason === 'not-expected' ? tr('downloads.lineNotExpected') : row.reason === 'not-published' ? tr('downloads.lineNotPublished') : row.reason === 'needs-runner' ? tr('downloads.lineNeedsRunner') : row.reason === 'needs-install' ? tr('downloads.lineNeedsInstall') : tr('downloads.lineFailed');
    case 'checking': return tr('downloads.lineChecking');
    case 'not-here': return tr('downloads.lineNotHere');
    case 'added': return size ? tr('downloads.lineAdded', { publisher: row.publisher, size }) : row.publisher;
    default: return row.suggested ? tr('downloads.lineSuggested', { by: row.suggested.by }) : size ? `${row.publisher} · ${size}` : row.publisher;
  }
}

/** Reads /api/downloads; fast while something moves and the place is open. */
export function useDownloads(client: SessionClient, enabled: boolean, open: boolean) {
  const [device, setDevice] = useState<DownloadDevice>();
  const [rows, setRows] = useState<DownloadRow[] | null>(null), [failed, setFailed] = useState(false), [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(n => n + 1), []);
  const anyBusy = !!rows?.some(busy);
  const [started] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void client.request({ method: 'GET', path: DOWNLOADS_PATH } as never).then(r => {
      if (!alive) return;
      const items = (r.body as { items?: DownloadRow[] })?.items;
      if (r.status === 200 && Array.isArray(items)) { setRows(items); setDevice((r.body as { device?: DownloadDevice }).device); setFailed(false); } else setFailed(true);
    }, () => { if (alive) setFailed(true); });
    const t = setTimeout(() => setTick(n => n + 1), anyBusy || Date.now() - started < 30000 ? 1000 : 20000);
    return () => { alive = false; clearTimeout(t); };
  }, [client, enabled, open, tick, anyBusy, started]);
  return { rows, device, failed, reload };
}

const CODE_WORDS: Record<string, string> = {
  space: 'downloads.errorSpace', accept: 'downloads.errorAccept', 'not-ready': 'downloads.errorNotReady', 'not-here': 'downloads.errorNotHere',
  required: 'downloads.errorRequired', restore: 'downloads.errorRestore', 'not-added': 'downloads.errorNotAdded',
};

const systemName = (id: string) => {
  const [os, arch] = id.split('-');
  const label = os === 'darwin' ? 'macOS' : os === 'win32' ? 'Windows' : 'Linux';
  return arch ? label + ' ' + arch.toUpperCase() : label;
};
const capacity = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '') + ' GiB' : Math.floor(bytes / 1024 ** 2) + ' MiB';

export function DownloadsPlace({ client, device, rows, failed, reload, say, onMenu, initialFilter = 'all', onAvatars }: {
  device?: DownloadDevice; initialFilter?: DownloadFilter; onAvatars?: () => void;
  client: SessionClient; rows: DownloadRow[] | null; failed: boolean; reload: () => void;
  say: (text: string, undo?: () => void) => void; onMenu: (e: ReactMouseEvent, items: MenuItem[]) => void;
}) {
  const [filter, setFilter] = useState<DownloadFilter>(initialFilter), [picked, setPicked] = useState<string | null>(null);
  const [terms, setTerms] = useState<DownloadRow | null>(null), [agreed, setAgreed] = useState(false), [problem, setProblem] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const act = useCallback(async (row: DownloadRow, action: 'add' | 'pause' | 'stop' | 'forget' | 'dismiss', body?: { accept: boolean }) => {
    const r = await client.request({ method: 'POST', path: downloadActionPath(row.id, action), ...(body ? { body } : {}) } as never).catch(() => null);
    const out = (r?.body ?? {}) as { code?: string; kept?: string };
    if (!r || r.status !== 200) { const words = tr(CODE_WORDS[out.code ?? ''] ?? 'downloads.errorGeneric'); setProblem(words); say(words); reload(); return false; }
    if (action === 'forget' && out.kept) {
      const kept = out.kept;
      say(tr('downloads.forgotten', { name: row.name }), () => void client.request({ method: 'POST', path: DOWNLOADS_RESTORE_PATH, body: { kept } } as never).then(() => reload(), () => reload()));
    }
    reload();
    return true;
  }, [client, reload, say]);
  const program = useVoicePrograms(client, (rows ?? []).filter(row => row.state === 'added' && voiceEngineOf(row.id)).map(row => row.id).join());
  /** An added voice whose program is not there yet: 'missing', 'working' or 'failed'; else ''. */
  const waits = (row: DownloadRow) => { const engine = row.state === 'added' ? voiceEngineOf(row.id) : ''; const p = engine ? program(engine) : 'ready'; return p === 'ready' ? '' : p; };
  const line = (row: DownloadRow) => { const w = waits(row); return w ? tr(w === 'working' ? 'downloads.lineVoiceProgram' : w === 'failed' ? 'downloads.lineVoiceProgramFailed' : 'downloads.lineVoiceProgramMissing') : rowLine(row); };
  const get = async (row: DownloadRow, body?: { accept: boolean }) => { if (await act(row, 'add', body)) { const engine = voiceEngineOf(row.id); if (engine) void bringVoiceProgram(client, engine); } };
  const add = (row: DownloadRow) => { setProblem(''); if (row.licence.accept && !row.accepted) { setAgreed(false); setTerms(row); } else void get(row); };

  if (!rows) return failed ? <div className="dk-empty st-empty"><p>{tr('downloads.cannotRead')}</p><button type="button" onClick={reload}>{tr('store.tryAgain')}</button></div>
    : <p className="st-empty" role="status">{tr('downloads.reading')}</p>;
  const shown = rows.filter(row => filter === 'all' || row.group === filter);
  const groups = downloadGroups(shown);
  const sel = shown.find(row => row.id === picked) ?? groups[0]?.rows[0] ?? null;
  const tooLarge = (row: DownloadRow) => device?.free != null && row.needed != null && device.free < row.needed;
  const main = (row: DownloadRow): [string, () => void] | null =>
    waits(row) ? waits(row) === 'working' ? null : [tr('voice.finishSetup'), () => void bringVoiceProgram(client, voiceEngineOf(row.id))]
    : tooLarge(row) ? null
    : row.state === 'added' && isAvatars(row) && onAvatars ? [tr('downloads.preview'), onAvatars]
    : row.state === 'available' ? [row.size ? tr('downloads.downloadSize', { size: sizeWords(row.size) }) : tr('downloads.downloadNow'), () => add(row)]
    : row.state === 'paused' ? [tr('downloads.resume'), () => add(row)]
    : row.state === 'failed' ? [row.reason === 'needs-install' ? tr('downloads.downloadNow') : tr('downloads.tryAgain'), () => add(row)]
    : (row.state === 'downloading' || row.state === 'waiting') && ours(row) ? [tr('downloads.pause'), () => void act(row, 'pause')]
    : null;
  const menu = (row: DownloadRow): MenuItem[] => [
    ...(main(row) ? [{ label: main(row)![0], icon: (waits(row) ? 'download' : row.state === 'added' ? 'person' : busy(row) ? 'pause' : 'download') as UiIconName, run: main(row)![1] }] : []),
    ...(moving(row) && ours(row) ? [{ label: tr('downloads.stop'), icon: 'stop' as UiIconName, run: () => void act(row, 'stop') }] : []),
    ...(row.suggested && row.state !== 'added' ? [{ label: tr('downloads.notNow'), icon: 'close' as UiIconName, run: () => void act(row, 'dismiss') }] : []),
    ...(row.state === 'added' && !row.required && ours(row) ? ['sep' as const, { label: tr('downloads.forget'), icon: 'trash' as UiIconName, run: () => void act(row, 'forget') }] : []),
  ];
  const onKey = (e: ReactKeyboardEvent) => {
    if (!sel) return;
    const flat = groups.flatMap(g => g.rows), at = flat.findIndex(row => row.id === sel.id);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = flat[Math.max(0, Math.min(flat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (next) setPicked(next.id); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.state === 'added' && !sel.required && ours(sel)) { e.preventDefault(); void act(sel, 'forget'); }
  };
  const list = <section className="st-list dl-list" aria-label={tr('downloads.title')} ref={listRef as never} tabIndex={-1} onKeyDown={onKey}>
    <header className="st-list-head"><span className="dl-guide">{tr('downloads.guide')}</span>
      <span className="st-seg" role="radiogroup" aria-label={tr('downloads.show')}>{FILTERS.map(f => <button type="button" key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>{filterLabel(f)}</button>)}</span></header>
    {!groups.length ? <p className="st-empty">{tr('downloads.emptyFilter')}</p> : groups.map(group => <div key={group.key} role="group" aria-label={group.title}>
      <p className="st-group">{group.title}</p>
      {group.rows.map(row => <div key={row.id} className="st-row dl-row" data-selected={sel?.id === row.id || undefined} data-state={row.state} onContextMenu={e => { e.preventDefault(); setPicked(row.id); onMenu(e, menu(row)); }}>
        <button type="button" className="st-row-main" aria-current={sel?.id === row.id || undefined} onClick={() => setPicked(row.id)}>
          <span className="dl-icon" aria-hidden="true"><UiIcon name={ICON[row.group]} size={18} /></span>
          <span><strong>{row.name}</strong><small>{line(row)}</small>
            {(row.state === 'downloading' || row.state === 'paused') && row.size ? <progress className="st-progress-bar dl-bar" max={row.size} value={row.received} aria-label={tr('downloads.progressOf', { name: row.name })} /> : null}</span>
        </button>
        {tooLarge(row) ? <span className="st-chip" data-tone="warn">{tr('downloads.lowDisk')}</span>
          : group.key === 'needs' ? <button type="button" className="st-get" onClick={() => setPicked(row.id)}>{tr('downloads.review')}</button>
          : row.state === 'downloading' && ours(row) ? <button type="button" className="dk-icon" aria-label={tr('downloads.pause')} title={tr('downloads.pause')} onClick={() => void act(row, 'pause')}><UiIcon name="pause" size={14} /></button>
          : main(row) && !busy(row) ? <button type="button" className="st-get dl-get" onClick={() => { setPicked(row.id); main(row)![1](); }}>{main(row)![0]}</button>
          : waits(row) ? null
          : row.state === 'added' ? <span className="st-chip" data-tone="ok"><UiIcon name="check" size={11} />{tr('downloads.chipAdded')}</span>
          : row.state === 'checking' ? <span className="st-chip" title={tr('downloads.checkingTip')}>{tr('downloads.chipChecking')}</span>
          : row.state === 'not-here' ? <span className="st-chip">{tr('downloads.chipNotHere')}</span> : null}
      </div>)}
    </div>)}
    <p className="st-help">{tr('downloads.footnote')}</p>
  </section>;
  const inspector = sel && <aside className="st-inspector dl-inspector" aria-label={tr('downloads.detailsOf', { name: sel.name })}>
    <span className="dl-icon dl-icon-big" aria-hidden="true"><UiIcon name={ICON[sel.group]} size={26} /></span>
    <h3>{sel.name}</h3><p className="st-maker">{sel.publisher}</p>
    {sel.suggested && sel.state !== 'added' && <div className="dl-asked"><UiIcon name="message" size={13} /><span><strong>{tr('downloads.suggestedBy', { by: sel.suggested.by })}</strong>{sel.suggested.why && <small dir="auto">“{sel.suggested.why}”</small>}</span></div>}
    {sel.summary && <p className="st-inspector-text">{sel.summary}</p>}
    <dl className="dl-info">
      <dt>{tr('downloads.licence')}</dt><dd>{sel.licence.words || tr('downloads.licenceUnknown')}{sel.licence.terms && <> <a href={sel.licence.terms} target="_blank" rel="noreferrer">{tr('downloads.readTerms')}</a></>}</dd>
      {sel.size !== null && <><dt>{tr('downloads.size')}</dt><dd>{sizeWords(sel.size)}</dd></>}
      {sel.usedBy.length > 0 && <><dt>{tr('downloads.usedBy')}</dt><dd>{sel.usedBy.join(', ')}</dd></>}
      {!!sel.platforms?.length && <><dt>{tr('downloads.systems')}</dt><dd>{sel.platforms.map(systemName).join(' · ')}</dd></>}
      {sel.needed != null && <><dt>{tr('downloads.requiredDisk')}</dt><dd>{capacity(sel.needed)}</dd></>}
      <dt>{tr('downloads.state')}</dt><dd>{sel.state === 'added' && isAvatars(sel) ? tr('downloads.ready') : line(sel)}</dd>
      {sel.accepted?.at && <><dt>{tr('downloads.accepted')}</dt><dd>{new Date(sel.accepted.at).toLocaleDateString()}</dd></>}
    </dl>
    {tooLarge(sel) && <p className="st-problem" role="status">{tr('downloads.freeMore', { size: Math.ceil((sel.needed! - device!.free!) / 1024 ** 2) + ' MiB' })}</p>}
    {sel.required && <p className="st-help">{tr('downloads.requiredNote')}</p>}
    {problem && <p className="st-problem" role="alert">{problem}</p>}
    <div className="st-inspector-actions">
      {main(sel) && <button type="button" className="primary" onClick={main(sel)![1]}>{main(sel)![0]}</button>}
      {moving(sel) && ours(sel) && <button type="button" onClick={() => void act(sel, 'stop')}>{tr('downloads.stop')}</button>}
      {sel.suggested && sel.state !== 'added' && !moving(sel) && <button type="button" onClick={() => void act(sel, 'dismiss')}>{tr('downloads.notNow')}</button>}
      {sel.state === 'added' && !sel.required && ours(sel) && <button type="button" onClick={() => void act(sel, 'forget')}>{tr('downloads.forget')}</button>}
    </div>
  </aside>;
  return <>
    {device && <section className="dl-device" aria-label={tr('downloads.device')}>
      <div><small>{tr('downloads.device')}</small><strong>{systemName(device.platform + '-' + device.arch)}{device.cpu ? ' · ' + device.cpu : ''}</strong></div>
      <div><small>{tr('downloads.ram')}</small><strong>{capacity(device.ram)}</strong></div>
      <div><small>{tr('downloads.freeDisk')}</small><strong>{device.free === null ? tr('downloads.unknownDisk') : capacity(device.free)}</strong></div>
      <button type="button" className="st-get" onClick={reload}>{tr('downloads.refresh')}</button>
    </section>}
    {sel ? <div className="st-split">{list}{inspector}</div> : list}
    {terms && <Sheet title={tr('downloads.termsTitle', { name: terms.name })} onClose={() => setTerms(null)} actions={<>
      <button type="button" onClick={() => setTerms(null)}>{tr('store.cancel')}</button>
      <button type="button" className="primary" disabled={!agreed} onClick={() => { const row = terms; setTerms(null); void get(row, { accept: true }); }}>{terms.size ? tr('downloads.downloadSize', { size: sizeWords(terms.size) }) : tr('downloads.download')}</button></>}>
      <p>{tr('downloads.termsFrom', { publisher: terms.publisher })}</p>
      <p className="dl-terms-words" dir="auto">{terms.licence.words}</p>
      {terms.licence.terms && <p><a href={terms.licence.terms} target="_blank" rel="noreferrer">{tr('downloads.readTerms')}</a></p>}
      <label className="dl-agree"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />{tr('downloads.iAccept', { publisher: terms.publisher })}</label>
      <p className="st-help">{tr('downloads.termsNote')}</p>
    </Sheet>}
  </>;
}

export function DownloadsFooterStatus({ rows, onOpen, compact = false }: {
  rows: DownloadRow[] | null; onOpen: () => void; compact?: boolean;
}) {
  if (!rows) return null;
  const going = rows.filter(busy);
  if (going.length) {
    const details = going.map(row => row.name + ' · ' + rowLine(row)).join('\n');
    const total = going.reduce((n, row) => n + (row.size ?? 0), 0);
    const got = going.reduce((n, row) => n + row.received, 0);
    const value = total ? Math.min(99, Math.floor(got / total * 100)) : 0;
    const words = tr('downloads.footerBusy', { percent: String(value) });
    if (compact) return <button type="button" className="status-item dl-footer" title={details} aria-label={words + ' · ' + details} onClick={onOpen}>
      <UiIcon name="download" size={13}/><span>{value}%</span>
    </button>;
    return <button type="button" className="status-item footer-light-row" data-light="busy" title={details} onClick={onOpen}><UiIcon name="download" size={13} /><span className="footer-label">{words}</span></button>;
  }
  if (compact) return null;
  const asks = needsYou(rows).length;
  if (asks) {
    const words = tr('downloads.footerAsks', { count: String(asks) });
    return <button type="button" className="status-item footer-light-row" data-light="needs" title={words} onClick={onOpen}><UiIcon name="download" size={13} /><span className="footer-label">{words}</span></button>;
  }
  return null;
}
