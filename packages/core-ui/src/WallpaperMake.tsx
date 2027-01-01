// Making a live wallpaper in GenVR (boards X6–X8): what its chat shows first, and getting GenVR when it is missing.
// The world is built in the Studio, which also has Use it and the view for the desktop (boards Z4–Z6).
import { useEffect, useRef, useState } from 'react';
import type { WorldSide } from './ChatView';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';
import { STORE_INSTALL_PATH, STORE_PATH, storeJobPath } from './apps-contract.js';
import { useWallpapers } from './wallpapers';

/** What the chat beside a wallpaper shows while it is empty. */
export function wallpaperSide(): WorldSide {
  return { label: tr('wallpapers.liveWallpapers'), icon: 'image', title: tr('wallpapers.whatShallLive'), text: tr('wallpapers.orWrite'), starters: [
    { icon: 'bolt', label: tr('wallpapers.surpriseMe'), note: tr('wallpapers.surpriseMeNote'), send: tr('wallpapers.surpriseMeSend') },
    { icon: 'users', label: tr('wallpapers.putMyAgents'), note: tr('wallpapers.putMyAgentsNote'), send: tr('wallpapers.putMyAgentsSend') },
    { icon: 'box', label: tr('wallpapers.addThings'), note: tr('wallpapers.addThingsNote'), send: tr('wallpapers.addThingsSend') },
    { icon: 'pencil', label: tr('wallpapers.makeMyOwn'), note: tr('wallpapers.makeMyOwnNote'), send: tr('wallpapers.makeMyOwnSend') },
  ] };
}

type Job = { step?: string; done?: boolean; ok?: boolean; message?: string; received?: number; total?: number; restart?: string; code?: string };
/** Get GenVR, its download and what went wrong. Ready wallpapers work without it. `forWallpaper`: come back to New live wallpaper after the restart. */
export function GetGenVR({ client, forWallpaper, onBack }: { client: SessionClient; forWallpaper: boolean; onBack: () => void }) {
  const [at, setAt] = useState<'ask' | 'getting' | 'failed' | 'added'>('ask'), [part, setPart] = useState<number | null>(null), [message, setMessage] = useState('');
  const job = useRef(''), live = useRef(true), cancelled = useRef(false), [, papers] = useWallpapers(client);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const ask = async (method: string, path: string, body?: unknown) => (await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never)).body as Record<string, unknown> | null;
  const fail = async (text: string) => { if (forWallpaper) await papers.resume(false); if (!live.current) return; if (cancelled.current) { onBack(); return; } setMessage(text); setAt('failed'); };
  const get = async () => {
    cancelled.current = false; setAt('getting'); setPart(null); setMessage('');
    try {
      const items = (await ask('GET', STORE_PATH))?.items as { id: string; hash: string }[] | undefined, item = items?.find(x => x.id === 'girru:genvr');
      if (!item) return void await fail('');
      if (forWallpaper) await papers.resume(true);
      const started = await ask('POST', STORE_INSTALL_PATH, { id: item.id, hash: item.hash });
      if (typeof started?.job !== 'string') return void await fail(typeof started?.message === 'string' ? started.message : '');
      job.current = started.job;
      for (let lost = 0; lost < 30;) {
        await new Promise(r => setTimeout(r, 700)); if (!live.current) return;
        let now: Job | null; try { now = await ask('GET', storeJobPath(job.current)) as Job | null; } catch { lost++; continue; }
        if (!now || 'code' in now) { lost++; continue; }
        lost = 0; if (now.total) setPart(Math.floor((now.received ?? 0) / now.total * 100));
        if (now.done) { if (!now.ok) return void await fail(now.message ?? ''); setMessage(now.restart === 'auto' ? '' : now.message ?? ''); setAt('added'); return; }
      }
      await fail('');
    } catch { await fail(''); }
  };
  const cancel = () => { cancelled.current = true; if (job.current) void ask('DELETE', storeJobPath(job.current)).catch(() => undefined); };
  const back = <button type="button" className="genvr-with-icon" onClick={onBack}><UiIcon name="arrow-left" size={14}/>{tr('wallpapers.back')}</button>;
  return <div className="wp-empty wp-get" role={at === 'failed' ? 'alert' : 'status'}><UiIcon name="box" size={40}/>
    {at === 'ask' ? <><h2>{tr(forWallpaper ? 'wallpapers.getTitle' : 'wallpapers.getTitleWorks')}</h2><p>{tr(forWallpaper ? 'wallpapers.getText' : 'wallpapers.getTextWorks')}</p><div>{back}<button type="button" className="primary genvr-with-icon" onClick={() => void get()}><UiIcon name="download" size={14}/>{tr('wallpapers.getGenvr')}</button></div><small>{tr('wallpapers.getSize')}</small></>
    : at === 'getting' ? <><h2>{tr('wallpapers.gettingTitle')}</h2><progress max={100} {...(part === null ? {} : { value: part })} aria-label={tr('wallpapers.gettingTitle')}/>{part !== null && <small>{tr('wallpapers.percent', { n: part })}</small>}<p>{tr(forWallpaper ? 'wallpapers.gettingText' : 'wallpapers.gettingTextWorks')}</p><button type="button" className="genvr-with-icon" disabled={part !== null && part >= 100} onClick={cancel}><UiIcon name="close" size={14}/>{tr('wallpapers.cancel')}</button></>
    : at === 'added' ? <><h2>{tr('wallpapers.addedTitle')}</h2><p>{message || tr('wallpapers.addedText')}</p></>
    : <><h2>{tr('wallpapers.failedTitle')}</h2><p>{/enough free space/i.test(message) ? tr('wallpapers.failedSpace') : tr('wallpapers.failedText')}</p>{message && !/enough free space/i.test(message) && <small>{message}</small>}<div>{back}<button type="button" className="primary genvr-with-icon" onClick={() => void get()}><UiIcon name="refresh" size={14}/>{tr('wallpapers.tryAgain')}</button></div></>}
  </div>;
}
