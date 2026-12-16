// AV7 (board AgentVoiceLive, approved by the owner 2026-12-16): an agent's own voice on its page.
// It shows the voice the agent speaks with now (listen), the language it speaks in, and the owner's voices to pick
// from. One click changes it, with Undo. Making, copying and deleting voices stays in Settings › Voice; with no
// voices yet the part says so and opens it. "Talk live" starts a live talk with this agent.
// Agents do the same through MCP: workspace_avatar set_voice (voice, language), with the owner's confirmation.
import { useEffect, useRef, useState } from 'react';
import type { SessionClient } from './session';
import { VOICE_LIBRARY_PATH } from './voice-library-contract.js';
import { avatarPath } from './agent-avatar-contract.js';
import { AVATAR_CHANGED, avatarChanged } from './AvatarFace';
import { requestLiveTalk } from './AvatarStage';
import { Face, LanguageFilter, LanguagePicker, baseLanguage, languageName, origin } from './voice-ui';
import type { Voice } from './voice-ui';
import { IconButton } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

type Own = { voice: string | null; language: string | null };
type Done = (text: string, undo?: () => void | Promise<void>) => void;

export function AgentVoicePart({ client, agentId, name, onDone, onOpenVoiceSettings }: { client: SessionClient; agentId: string; name: string; onDone: Done; onOpenVoiceSettings?: (newVoice: boolean) => void }) {
  const [voices, setVoices] = useState<Voice[]>([]), [mainVoice, setMainVoice] = useState(''), [loaded, setLoaded] = useState(false);
  const [own, setOwn] = useState<Own>({ voice: null, language: null }), [isMain, setIsMain] = useState(false);
  const [lang, setLang] = useState('all'), [failure, setFailure] = useState(''), [busy, setBusy] = useState(false), [playing, setPlaying] = useState('');
  const alive = useRef(true), audio = useRef<HTMLAudioElement | null>(null), url = useRef<string | null>(null);
  const stop = () => { audio.current?.pause(); audio.current = null; if (url.current) { URL.revokeObjectURL(url.current); url.current = null; } setPlaying(''); };

  async function read() {
    try {
      const [lib, mine, list] = await Promise.all([
        client.request({ method: 'GET', path: VOICE_LIBRARY_PATH }),
        client.request({ method: 'GET', path: avatarPath(agentId) } as never),
        client.request({ method: 'GET', path: '/api/agents' } as never),
      ]);
      if (!alive.current) return;
      const l = (lib.status === 200 && lib.body && typeof lib.body === 'object' ? lib.body : {}) as { voices?: Voice[]; selectedVoiceId?: string };
      setVoices(Array.isArray(l.voices) ? l.voices : []); setMainVoice(typeof l.selectedVoiceId === 'string' ? l.selectedVoiceId : '');
      const m = (mine.status === 200 && mine.body && typeof mine.body === 'object' ? mine.body : {}) as { voice?: unknown; voiceLanguage?: unknown };
      setOwn({ voice: typeof m.voice === 'string' ? m.voice : null, language: typeof m.voiceLanguage === 'string' ? m.voiceLanguage : null });
      if (typeof m.voiceLanguage === 'string' && m.voiceLanguage) setLang(l => l === 'all' ? baseLanguage(m.voiceLanguage as string) : l);
      const agents = ((list.body as { agents?: { id: string; isPrimary?: boolean }[] } | null)?.agents) ?? [];
      setIsMain(agents.some(a => a.id === agentId && a.isPrimary === true));
      if (lib.status !== 200) setFailure(tr('agent-voice.couldNotRead'));
    } catch { if (alive.current) setFailure(tr('agent-voice.couldNotRead')); }
    finally { if (alive.current) setLoaded(true); }
  }
  useEffect(() => {
    alive.current = true; void read();
    const again = () => void read();
    window.addEventListener('girru-voice-changed', again);
    return () => { alive.current = false; window.removeEventListener('girru-voice-changed', again); stop(); };
  }, [client, agentId]);

  async function save(voice: string, language: string | undefined, quiet = false): Promise<Own | null> {
    const r = await client.request({ method: 'POST', path: avatarPath(agentId), body: { action: 'voice', voice, ...(language !== undefined ? { language } : {}) } } as never);
    if (r.status !== 200 || !r.body || typeof r.body !== 'object') { if (!quiet) setFailure(tr('agent-voice.couldNotSave')); return null; }
    const b = r.body as { previousVoice?: unknown; previousLanguage?: unknown };
    setOwn(o => ({ voice: voice || null, language: language === undefined ? o.language : language || null }));
    // The Main Agent's voice is also the one Settings › Voice marks "Main Agent": keep both the same.
    if (isMain && voice) { await client.request({ method: 'POST', path: VOICE_LIBRARY_PATH, body: { action: 'assign', voiceId: voice } }); setMainVoice(voice); window.dispatchEvent(new Event('girru-voice-changed')); }
    avatarChanged(agentId);
    return { voice: typeof b.previousVoice === 'string' ? b.previousVoice : null, language: typeof b.previousLanguage === 'string' ? b.previousLanguage : null };
  }
  const choose = async (voice: string, language?: string, text?: string) => {
    if (busy) return; setBusy(true); setFailure('');
    try {
      const before = await save(voice, language);
      if (before) onDone(text ?? tr('agent-voice.nowSpeaksWith', { name, voice: voices.find(v => v.id === voice)?.name ?? tr('agent-voice.mainAgentVoice') }), async () => { await save(before.voice ?? '', before.language ?? ''); });
    } finally { if (alive.current) setBusy(false); }
  };

  /** Plays the voice's own short sample (made on this computer the first time). */
  async function listen(v: Voice) {
    if (playing === v.id) { stop(); return; }
    stop(); setPlaying(v.id); setFailure('');
    const call = async (body: unknown) => { const r = await client.request({ method: 'POST', path: VOICE_LIBRARY_PATH, body }); if (r.status !== 200 || !r.body || typeof r.body !== 'object') throw Error(); return r.body as Record<string, unknown>; };
    try {
      let r = await call({ action: 'preview', voiceId: v.id });
      const start = Date.now();
      while (!r.data && r.status === 'running') {
        if (!alive.current || Date.now() - start > 120_000) throw Error();
        await new Promise(res => setTimeout(res, 1000));
        r = await call({ action: 'job', jobId: r.id });
      }
      const clip = (r.result ?? r) as Record<string, unknown>;
      if (!r.data && typeof clip.audioId === 'string') r = await call({ action: 'audio', audioId: clip.audioId });
      if (typeof r.data !== 'string' || !alive.current) throw Error();
      const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
      url.current = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      const a = new Audio(url.current); audio.current = a; a.onended = () => stop(); await a.play();
    } catch { if (alive.current) { stop(); setFailure(tr('agent-voice.couldNotPlay')); } }
  }

  const ownVoice = voices.find(v => v.id === own.voice) ?? null;
  const shared = voices.find(v => v.id === mainVoice) ?? null;
  const speaking = ownVoice ?? shared;
  const canTalk = !!speaking;
  const language = own.language ?? 'auto';
  const shown = voices.filter(v => lang === 'all' || baseLanguage(v.language) === lang || v.id === own.voice);

  if (loaded && !voices.length) return <div className="ag-part ag-voice">
    <div className="ag-head-row"><h3>{tr('agent-voice.voice')}</h3></div>
    <div className="ag-voice-empty">
      <span className="ag-voice-empty-icon"><UiIcon name="waveform" size={22}/></span>
      <b>{tr('agent-voice.noVoicesYet')}</b>
      <span>{tr('agent-voice.makeOneThenPick', { name })}</span>
      {failure && <p role="alert">{failure}</p>}
      {onOpenVoiceSettings && <button type="button" className="primary" onClick={() => onOpenVoiceSettings(true)}><UiIcon name="plus" size={14}/>{tr('agent-voice.makeAVoice')}</button>}
    </div>
  </div>;

  return <div className="ag-part ag-voice">
    <div className="ag-head-row"><h3>{tr('agent-voice.voice')}</h3><span className="ag-voice-grow"/>
      <button type="button" className="primary" disabled={!canTalk} title={canTalk ? tr('agent-voice.talkLiveWith', { name }) : tr('agent-voice.pickAVoiceFirst')} onClick={() => requestLiveTalk(agentId)}><UiIcon name="waveform" size={14}/>{tr('agent-voice.talkLive')}</button>
    </div>
    <div className="ag-voice-now">
      {speaking ? <Face voice={speaking} size={44}/> : <span className="ag-voice-empty-icon"><UiIcon name="waveform" size={20}/></span>}
      <span className="ag-voice-now-text">
        <small>{tr('agent-voice.speaksWith', { name })}</small>
        <b>{speaking ? speaking.name : loaded ? tr('agent-voice.noVoiceYet') : tr('agent-voice.reading')}</b>
        {!ownVoice && speaking && !isMain && <small>{tr('agent-voice.sameAsMainAgent')}</small>}
      </span>
      {speaking && <IconButton icon={playing === speaking.id ? 'stop' : 'play'} label={playing === speaking.id ? tr('agent-voice.stop') : tr('agent-voice.listenTo', { name })} onClick={() => void listen(speaking)}/>}
      <span className="ag-voice-grow"/>
      <span className="ag-voice-lang"><small>{tr('agent-voice.speaksIn')}</small>
        <LanguagePicker value={language} automatic label={tr('agent-voice.speaksIn')} disabled={busy} onChange={v => { setLang(v === 'auto' ? 'all' : baseLanguage(v)); void choose(own.voice ?? '', v === 'auto' ? '' : v, tr('agent-voice.nowSpeaksIn', { name, language: languageName(v) })); }}/>
      </span>
    </div>
    <div className="ag-voice-listhead"><span>{tr('agent-voice.yourVoicesPickOne', { name })}</span><span className="ag-voice-grow"/><LanguageFilter voices={voices} value={lang} onChange={setLang}/>{onOpenVoiceSettings && <IconButton icon="plus" label={tr('agent-voice.makeANewVoice')} onClick={() => onOpenVoiceSettings(true)}/>}</div>
    <div className="ag-voice-list" role="radiogroup" aria-label={tr('agent-voice.yourVoicesPickOne', { name })}>
      {!isMain && <div className="ag-voice-row" data-on={!own.voice || undefined}>
        <button type="button" role="radio" aria-checked={!own.voice} disabled={busy} onClick={() => { if (own.voice) void choose(''); }}>
          <span className="ag-voice-radio" aria-hidden="true"/>
          <span className="ag-voice-row-text"><b>{tr('agent-voice.mainAgentVoice')}</b><small>{shared ? shared.name : tr('agent-voice.notChosenYet')}</small></span>
        </button>
      </div>}
      {shown.map(v => <div key={v.id} className="ag-voice-row" data-on={own.voice === v.id || undefined}>
        <button type="button" role="radio" aria-checked={own.voice === v.id} disabled={busy} onClick={() => { if (own.voice !== v.id) void choose(v.id); }}>
          <span className="ag-voice-radio" aria-hidden="true"/>
          <Face voice={v} size={30}/>
          <span className="ag-voice-row-text"><b>{v.name}</b><small>{languageName(v.language)} · {origin(v)}</small></span>
          {v.id === mainVoice && <small className="ag-voice-used">{tr('agent-voice.mainAgent')}</small>}
        </button>
        <IconButton icon={playing === v.id ? 'stop' : 'play'} label={playing === v.id ? tr('agent-voice.stop') : tr('agent-voice.listen')} onClick={() => void listen(v)}/>
      </div>)}
    </div>
    {failure && <p className="ag-voice-failure" role="alert">{failure}</p>}
    <p className="ag-muted ag-voice-note">{tr('agent-voice.changesAtOnce')} {onOpenVoiceSettings && <button type="button" className="link-button" onClick={() => onOpenVoiceSettings(false)}>{tr('agent-voice.settingsVoice')}</button>}</p>
  </div>;
}

/** The one-line voice summary for the staff inspector: "Arabic demo voice · Arabic", or the Main Agent's voice. */
export function useAgentVoiceLine(client: SessionClient | null | undefined, agentId: string, on: boolean): string | null {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !client) return;
    let live = true;
    const read = async () => {
      try {
        const [lib, mine] = await Promise.all([client.request({ method: 'GET', path: VOICE_LIBRARY_PATH }), client.request({ method: 'GET', path: avatarPath(agentId) } as never)]);
        const l = (lib.body && typeof lib.body === 'object' ? lib.body : {}) as { voices?: Voice[]; selectedVoiceId?: string };
        const m = (mine.body && typeof mine.body === 'object' ? mine.body : {}) as { voice?: unknown; voiceLanguage?: unknown };
        const voices = Array.isArray(l.voices) ? l.voices : [];
        const own = voices.find(v => v.id === m.voice), shared = voices.find(v => v.id === l.selectedVoiceId);
        const lang = typeof m.voiceLanguage === 'string' && m.voiceLanguage ? languageName(m.voiceLanguage) : tr('agent-voice.automaticLanguage');
        if (live) setLine(!voices.length ? tr('agent-voice.noVoicesYet') : own ? `${own.name} · ${lang}` : shared ? tr('agent-voice.mainAgentVoiceIs', { voice: shared.name }) : tr('agent-voice.noVoiceYet'));
      } catch { if (live) setLine(null); }
    };
    void read();
    const again = (e: Event) => { const id = (e as CustomEvent).detail; if (!id || id === agentId) void read(); };
    window.addEventListener('girru-voice-changed', again); window.addEventListener(AVATAR_CHANGED, again);
    return () => { live = false; window.removeEventListener('girru-voice-changed', again); window.removeEventListener(AVATAR_CHANGED, again); };
  }, [client, agentId, on]);
  return line;
}
