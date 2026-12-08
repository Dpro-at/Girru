// CHAT-BUILD-01 stage 4 (CH8 Place › Schedule): run this chat on a schedule — the saved message is sent
// to the chat again at the chosen time, as if the owner typed it (same Mode and gates). Change, Pause, Remove.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { Sheet } from './desktop-ui';
import { tr } from './i18n';

const DAYS = ['schedule.sunday', 'schedule.monday', 'schedule.tuesday', 'schedule.wednesday', 'schedule.thursday', 'schedule.friday', 'schedule.saturday'];
type Draft = { every: 'hourly' | 'daily' | 'weekly'; at: string; weekday: number; message: string; paused: boolean };

export function ScheduleSheet({ client, chatId, onClose }: { client: SessionClient; chatId: string; onClose: () => void }) {
  const path = `/api/chat/conversations/${chatId}/schedule`;
  const [draft, setDraft] = useState<Draft>({ every: 'daily', at: '09:00', weekday: 1, message: '', paused: false });
  const [exists, setExists] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void (async () => { try { const r = await client.request({ method: 'GET', path } as never); const v = (r.body as any)?.schedule; if (r.status === 200 && v) { setExists(true); setDraft({ every: v.every, at: v.at, weekday: v.weekday ?? 1, message: v.message, paused: v.paused }); } } catch { /* a new schedule */ } })(); }, [client, path]);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const r = await client.request({ method: 'PUT', path, body: { every: draft.every, at: draft.at, ...(draft.every === 'weekly' ? { weekday: draft.weekday } : {}), message: draft.message, paused: draft.paused } } as never);
      if (r.status === 200) onClose(); else setError(tr('schedule.theScheduleWasNotSaved'));
    } catch { setError(tr('schedule.theScheduleWasNotSaved2')); }
    setBusy(false);
  };
  const remove = async () => { setBusy(true); try { await client.request({ method: 'DELETE', path } as never); onClose(); } catch { setError(tr('schedule.theScheduleWasNotRemoved')); setBusy(false); } };
  return <Sheet title={tr('schedule.runThisChatOnA')} onClose={onClose} actions={<>
    {exists && <button type="button" className="link-button danger" disabled={busy} onClick={() => void remove()}>{tr('schedule.removeSchedule')}</button>}
    <span className="dk-spacer"/>
    <button type="button" onClick={onClose}>{tr('schedule.cancel')}</button>
    <button type="button" className="primary" disabled={busy || !draft.message.trim()} onClick={() => void save()}>{exists ? tr('schedule.save') : tr('schedule.startSchedule')}</button></>}>
    <label className="sheet-field"><span>{tr('schedule.howOften')}</span>
      <select value={draft.every} onChange={e => setDraft({ ...draft, every: e.target.value as Draft['every'] })}><option value="hourly">{tr('schedule.everyHour')}</option><option value="daily">{tr('schedule.everyDay')}</option><option value="weekly">{tr('schedule.everyWeek')}</option></select></label>
    {draft.every === 'weekly' && <label className="sheet-field"><span>{tr('schedule.day')}</span><select value={draft.weekday} onChange={e => setDraft({ ...draft, weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{tr(d)}</option>)}</select></label>}
    <label className="sheet-field"><span>{draft.every === 'hourly' ? tr('schedule.atMinute') : tr('schedule.at')}</span><input type="time" value={draft.at} onChange={e => setDraft({ ...draft, at: e.target.value })}/></label>
    <label className="sheet-field"><span>{tr('schedule.message')}</span><textarea rows={3} maxLength={4000} value={draft.message} placeholder={tr('schedule.whatTheTeamShouldDo')} onChange={e => setDraft({ ...draft, message: e.target.value })}/></label>
    {exists && <label className="sheet-check"><input type="checkbox" checked={draft.paused} onChange={e => setDraft({ ...draft, paused: e.target.checked })}/>{tr('schedule.paused')}</label>}
    <p className="fine-print">{tr('schedule.runsWhileGirruIsOpen')}</p>
    {error && <p className="project-error" role="alert">{error}</p>}
  </Sheet>;
}
