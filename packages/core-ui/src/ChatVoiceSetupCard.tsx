// VOICE-SETUP-01 (Mohamed 2026-12-16: the agent does it, the owner presses): the one voice change an agent offered
// with voice_setup, as a card under its answer. Only the owner's press downloads an engine, switches the engine or
// picks the voice, through the voice page's own route and jobs (same checks, same gate); the reversible switches
// get Undo. The look is the Store card's.
import { useEffect, useRef, useState } from 'react';
import type { SessionClient } from './session';
import type { VoiceSetupOffer } from './turns';
import { VOICE_LIBRARY_PATH } from './voice-library-contract.js';
import { engineName } from './voice-ui';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

type Model = { id: string; installed?: boolean; runtimeAvailable?: boolean; defaultable?: boolean; downloadBytes?: number };
type Library = { models?: Model[]; voices?: { id: string; name?: string }[]; engineId?: string; selectedVoiceId?: string; dialects?: { id: string; name: string }[]; dialect?: string };
type Phase = { phase: 'idle' } | { phase: 'asking' } | { phase: 'working'; pct: number | null } | { phase: 'done'; undo?: () => Promise<void> } | { phase: 'undone' } | { phase: 'failed'; message: string };

const size = (n?: number) => (n ? (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`) : '');

export function ChatVoiceSetupCard({ client, offer }: { client: SessionClient; offer: VoiceSetupOffer }) {
  const [lib, setLib] = useState<Library | null>(null);
  const [row, setRow] = useState<Phase>({ phase: 'idle' });
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function request(body?: unknown): Promise<Record<string, unknown>> {
    const r = await client.request((body ? { method: 'POST', path: VOICE_LIBRARY_PATH, body } : { method: 'GET', path: VOICE_LIBRARY_PATH }) as never);
    if (r.status !== 200 || !r.body || typeof r.body !== 'object') throw Error(tr('chat.voiceSetupFailed'));
    return r.body as Record<string, unknown>;
  }
  async function wait(first: Record<string, unknown>): Promise<void> {
    let r = first; const start = Date.now();
    while (r.status === 'running') {
      if (!alive.current) return;
      if (Date.now() - start > 1_805_000) throw Error(tr('chat.voiceSetupFailed'));
      await new Promise(res => setTimeout(res, 1200));
      r = await request({ action: 'job', jobId: r.id });
      const p = r.progress as { completed?: number; total?: number } | undefined;
      if (alive.current && p?.total) setRow({ phase: 'working', pct: Math.min(100, Math.round(100 * Number(p.completed) / Number(p.total))) });
    }
    if (r.status === 'failed') throw Error(r.errorCode === 'disk_space' ? tr('chat.voiceSetupNoSpace') : tr('chat.voiceSetupFailed'));
  }
  const reload = () => request().then(d => { if (alive.current) setLib(d as Library); }, () => undefined);
  useEffect(() => { void reload(); }, [client]);

  const model = offer.kind === 'engine' ? lib?.models?.find(m => m.id === offer.id) : undefined;
  const voice = offer.kind === 'voice' ? lib?.voices?.find(v => v.id === offer.id) : undefined;
  // VOICE-DIALECTS-01: "none" = the engine's own Arabic.
  const dialectId = offer.kind === 'dialect' && offer.id !== 'none' ? offer.id : '';
  const dialect = offer.kind === 'dialect' ? lib?.dialects?.find(d => d.id === dialectId) : undefined;
  const name = offer.kind === 'engine' ? engineName(offer.id) : offer.kind === 'dialect' ? (dialect?.name ?? tr('chat.voiceSetupEnginesOwn')) : voice?.name ?? '';
  const inUse = offer.kind === 'engine' ? lib?.engineId === offer.id && !!model?.installed : offer.kind === 'dialect' ? (lib?.dialect ?? '') === dialectId : lib?.selectedVoiceId === offer.id;
  const missing = !!lib && (offer.kind === 'engine' ? !model : offer.kind === 'dialect' ? !!dialectId && !dialect : !voice);
  const download = offer.kind === 'engine' && offer.change === 'download' && !(model?.installed && model.runtimeAvailable);

  async function go() {
    setRow({ phase: 'working', pct: null });
    try {
      const before = { engine: lib?.engineId ?? '', voice: lib?.selectedVoiceId ?? '', dialect: lib?.dialect ?? '' };
      if (offer.kind === 'dialect') {
        await request({ action: 'dialect', dialect: dialectId });
        setRow({ phase: 'done', undo: async () => { await request({ action: 'dialect', dialect: before.dialect }); } });
      } else if (offer.kind === 'voice') {
        await request({ action: 'assign', voiceId: offer.id });
        setRow({ phase: 'done', ...(before.voice ? { undo: async () => { await request({ action: 'assign', voiceId: before.voice }); } } : {}) });
      } else {
        if (download) {
          if (!model?.runtimeAvailable) await wait(await request({ action: 'install_runtime', model: offer.id, confirm: true }));
          if (!model?.installed) await wait(await request({ action: 'install', model: offer.id, confirm: true }));
        }
        if (model?.defaultable !== false) await request({ action: 'default_engine', model: offer.id });
        setRow({ phase: 'done', ...(before.engine && before.engine !== offer.id ? { undo: async () => { await request({ action: 'default_engine', model: before.engine }); } } : {}) });
      }
      await reload();
      window.dispatchEvent(new Event('girru-voice-changed'));
    } catch (e) { if (alive.current) setRow({ phase: 'failed', message: e instanceof Error ? e.message : tr('chat.voiceSetupFailed') }); }
  }
  async function undo(back: () => Promise<void>) {
    try { await back(); setRow({ phase: 'undone' }); await reload(); window.dispatchEvent(new Event('girru-voice-changed')); }
    catch { setRow({ phase: 'failed', message: tr('chat.voiceSetupFailed') }); }
  }

  const title = offer.kind === 'dialect' ? tr('chat.voiceSetupUseDialect', { name }) : offer.kind === 'voice' ? tr('chat.voiceSetupUseVoice', { name }) : download ? tr('chat.voiceSetupDownload', { name }) : tr('chat.voiceSetupUseEngine', { name });
  const button = download ? tr('chat.voiceSetupDownloadButton', { size: size(model?.downloadBytes) }) : tr('chat.voiceSetupUse');
  const right = missing ? null
    : row.phase === 'idle' || row.phase === 'failed'
      ? inUse ? <span className="chat-store-installed"><UiIcon name="check" size={12}/>{tr('chat.voiceSetupInUse')}</span>
        : <button type="button" className="chat-store-btn" disabled={!lib} onClick={() => download ? setRow({ phase: 'asking' }) : void go()}>{download ? tr('chat.voiceSetupDownloadButton', { size: size(model?.downloadBytes) }) : tr('chat.voiceSetupUse')}</button>
      : null;

  return <section className="moment-card chat-store-card chat-voice-setup" aria-label={tr('chat.voiceSetupHead')}>
    <p className="chat-store-head"><UiIcon name="mic" size={13}/>{tr('chat.voiceSetupHead')}</p>
    <ul className="chat-store-list"><li className="chat-store-row" data-phase={row.phase}>
      <div className="chat-store-main">
        <span className="chat-store-tile" aria-hidden="true"><UiIcon name="mic" size={18}/></span>
        <span className="chat-store-text"><span className="chat-store-name" dir="auto">{missing ? tr('chat.voiceSetupUnknown') : title}</span></span>
        <span className="chat-store-right">{right}</span>
      </div>
      {row.phase === 'asking' && <div className="chat-store-below">
        <p>{tr('chat.voiceSetupDownloadWords', { name, size: size(model?.downloadBytes) })}</p>
        <span className="chat-store-actions">
          <button type="button" className="chat-store-btn" data-main autoFocus onClick={() => void go()}>{button}</button>
          <button type="button" className="chat-store-btn" onClick={() => setRow({ phase: 'idle' })} onKeyDown={e => { if (e.key === 'Escape') setRow({ phase: 'idle' }); }}>{tr('chat.voiceSetupNotNow')}</button>
        </span>
      </div>}
      {row.phase === 'working' && <div className="chat-store-below" role="status">
        <span className="chat-store-live">{download ? tr('chat.voiceSetupDownloading', { name }) : name}</span>
        <span className="chat-store-bar"><i style={{ inlineSize: `${row.pct ?? 30}%` }} data-unknown={row.pct === null ? '' : undefined}/></span>
      </div>}
      {row.phase === 'done' && <div className="chat-store-below chat-store-done" role="status">
        <span><UiIcon name="check" size={12}/>{tr('chat.voiceSetupDone', { name })}</span>
        {row.undo && <button type="button" className="chat-store-btn" onClick={() => void undo(row.undo!)}><UiIcon name="undo" size={12}/>{tr('chat.voiceSetupUndo')}</button>}
      </div>}
      {row.phase === 'undone' && <div className="chat-store-below" role="status">{tr('chat.voiceSetupUndone')}</div>}
      {row.phase === 'failed' && <div className="chat-store-below" role="alert">{row.message}</div>}
    </li></ul>
  </section>;
}
