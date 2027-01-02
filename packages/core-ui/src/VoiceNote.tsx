// CHAT-VOICE-01 (boards CV1, Mohamed 2026-12-05): voice messages in a chat.
// The microphone records a voice message (click: record until you send; hold: release sends).
// Right-click on it keeps dictation into the box. Voice messages show as bubbles with a player.
import { speech } from './lip-sync';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MomentsContext } from './ChatMoments';
import { chosenMicrophoneId } from './mic';
import type { MicController } from './mic';
import type { ConversationsController } from './conversations';
import { UiIcon } from './ui-icons';
import { waveBars } from './wav-join.js';
import { isRtl } from './direction';
import { tr } from './i18n';
import { isPhoneShell } from './phone-terminal-keys';

/** A voice message can be up to 3 minutes (the backend keeps the same limit). */
export const MAX_VOICE_SECONDS = 180;
const HOLD_MS = 350;

export type RecorderPhase = 'idle' | 'opening' | 'recording' | 'paused';
export type RecorderState = Readonly<{ phase: RecorderPhase; mode: 'click' | 'hold'; seconds: number; error?: string }>;

/** Menus open at the pointer, above the message box (its blur would trap a fixed menu inside it). */
export const menuHost = () => (typeof document === 'undefined' ? null : document.querySelector('.app-shell') ?? document.body);

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Records one voice message from the chosen microphone; pause, throw away or finish. */
export class VoiceRecorder {
  #state: RecorderState = Object.freeze({ phase: 'idle', mode: 'click', seconds: 0 });
  #listeners = new Set<() => void>();
  #stream: MediaStream | null = null;
  #rec: MediaRecorder | null = null;
  #parts: Blob[] = [];
  #tick: ReturnType<typeof setInterval> | undefined;
  #epoch = 0;
  #audio: AudioContext | null = null;
  #analyser: AnalyserNode | null = null;
  /** Called when the 3-minute limit ends a recording (it is sent). */
  onLimit?: () => void;
  getSnapshot = () => this.#state;
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  #publish(p: Partial<RecorderState>) { this.#state = Object.freeze({ ...this.#state, ...p }); this.#listeners.forEach(fn => fn()); }

  /** The microphone level now, 0–1 (for the live wave). */
  level = () => {
    const a = this.#analyser;
    if (!a || this.#state.phase !== 'recording') return 0;
    const buf = new Uint8Array(a.fftSize);
    a.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / buf.length) * 4);
  };

  async start(mode: 'click' | 'hold') {
    if (this.#state.phase !== 'idle') return;
    const epoch = ++this.#epoch;
    this.#publish({ phase: 'opening', mode, seconds: 0, error: undefined });
    try {
      const id = chosenMicrophoneId();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, ...(id ? { deviceId: { ideal: id } } : {}) } });
      if (epoch !== this.#epoch) { stream.getTracks().forEach(t => t.stop()); return; }
      // The phone records MP4: the iPhone can record WebM but cannot play it back, and the computer plays both.
      const type = (isPhoneShell() ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'] : ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']).find(t => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: isPhoneShell() ? 20_000 : 32_000 }); // P57: 3 minutes from the phone fit one message to the computer
      this.#parts = [];
      rec.ondataavailable = e => { if (e.data.size) this.#parts.push(e.data); };
      rec.start(1000);
      this.#stream = stream; this.#rec = rec;
      try { this.#audio = new AudioContext(); this.#analyser = this.#audio.createAnalyser(); this.#analyser.fftSize = 512; this.#audio.createMediaStreamSource(stream).connect(this.#analyser); } catch { this.#analyser = null; }
      this.#publish({ phase: 'recording' });
      this.#tick = setInterval(() => {
        if (this.#state.phase !== 'recording') return;
        const seconds = Math.round((this.#state.seconds + 0.2) * 10) / 10;
        this.#publish({ seconds });
        if (seconds >= MAX_VOICE_SECONDS) this.onLimit?.();
      }, 200);
    } catch {
      if (epoch === this.#epoch) { this.#close(); this.#publish({ phase: 'idle', error: tr('voice.microphoneCouldNotOpen') }); }
    }
  }
  /** P57: on the phone, sliding up while holding keeps recording without the finger (the click mode's bar). */
  lock() { if (this.#state.mode === 'hold' && this.#state.phase !== 'idle') this.#publish({ mode: 'click' }); }
  pause() { if (this.#state.phase === 'recording' && this.#rec?.state === 'recording') { this.#rec.pause(); this.#publish({ phase: 'paused' }); } }
  resume() { if (this.#state.phase === 'paused' && this.#rec?.state === 'paused') { this.#rec.resume(); this.#publish({ phase: 'recording' }); } }
  cancel() { this.#epoch++; this.#close(); this.#publish({ phase: 'idle', seconds: 0 }); }
  clearError() { if (this.#state.error) this.#publish({ error: undefined }); }

  /** Ends the recording: its sound as base64 and its length, or null when it was too short. */
  async finish(): Promise<{ data: string; seconds: number } | null> {
    const rec = this.#rec, seconds = this.#state.seconds;
    if (!rec || (this.#state.phase !== 'recording' && this.#state.phase !== 'paused')) { this.cancel(); return null; }
    const epoch = ++this.#epoch;
    const blob = await new Promise<Blob>(resolve => {
      rec.onstop = () => resolve(new Blob(this.#parts, { type: rec.mimeType || 'audio/webm' }));
      if (rec.state === 'inactive') resolve(new Blob(this.#parts, { type: rec.mimeType || 'audio/webm' })); else rec.stop();
    });
    this.#close();
    this.#publish({ phase: 'idle', seconds: 0 });
    if (epoch !== this.#epoch || seconds < 0.6 || !blob.size) return null;
    return { data: await toBase64(blob), seconds: Math.min(MAX_VOICE_SECONDS, seconds) };
  }
  #close() {
    if (this.#tick) clearInterval(this.#tick);
    this.#tick = undefined;
    try { if (this.#rec && this.#rec.state !== 'inactive') this.#rec.stop(); } catch { /* already stopped */ }
    this.#stream?.getTracks().forEach(t => t.stop());
    void this.#audio?.close().catch(() => undefined);
    this.#rec = null; this.#stream = null; this.#audio = null; this.#analyser = null;
  }
  dispose() { this.cancel(); this.#listeners.clear(); }
}

/** A small live wave drawn from the microphone level. */
function LiveWave({ level, bars = 32 }: { level: () => number; bars?: number }) {
  const [values, setValues] = useState<number[]>(() => Array(bars).fill(0.08));
  useEffect(() => {
    let frame = 0, last = 0;
    const step = (t: number) => { if (t - last > 90) { last = t; setValues(v => [...v.slice(1), Math.max(0.08, level())]); } frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return <span className="voice-wave live" aria-hidden="true">{values.map((v, i) => <i key={i} style={{ height: `${Math.round(v * 100)}%` }}/>)}</span>;
}

/**
 * The microphone of the message box. Click records until you send; hold records and release sends
 * (move away or Esc cancels). Right-click opens the menu with dictation into the box.
 */
export function VoiceRecordButton({ controller, mic, disabled }: { controller: ConversationsController; mic: MicController; disabled?: boolean }) {
  const m = useSyncExternalStore(mic.subscribe, mic.getSnapshot, mic.getSnapshot);
  const [rec] = useState(() => new VoiceRecorder());
  const r = useSyncExternalStore(rec.subscribe, rec.getSnapshot, rec.getSnapshot);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const send = async () => { const v = await rec.finish(); if (v) await controller.send(undefined, undefined, undefined, v); };
  useEffect(() => { rec.onLimit = () => void send(); return () => rec.dispose(); }, [rec]);
  const on = r.phase !== 'idle';
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); rec.cancel(); }
      else if (r.mode === 'click' && e.key === 'Enter') { e.preventDefault(); void send(); }
      else if (r.mode === 'click' && e.key === ' ' && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); if (r.phase === 'paused') rec.resume(); else rec.pause(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [on, r.mode, r.phase]);
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); window.addEventListener('pointerdown', close); window.addEventListener('blur', close); return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); }; }, [menu]);
  // Shown only when speech-to-text is set up on this computer: the agent reads the words of a voice message.
  if (m.phase === 'unknown' || m.phase === 'off') return null;
  const dictating = m.phase === 'recording' || m.phase === 'transcribing';
  const phone = isPhoneShell();
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || on || dictating || disabled) return;
    start.current = { x: e.clientX, y: e.clientY };
    hold.current = setTimeout(() => { hold.current = null; void rec.start('hold'); }, HOLD_MS);
  };
  const up = () => {
    if (hold.current) { clearTimeout(hold.current); hold.current = null; void rec.start('click'); return; }
    if (r.mode === 'hold' && on) void send();
  };
  // A touch keeps its pointer on the button, so on a phone the finger's path decides: left cancels, up locks.
  const leave = (e: React.PointerEvent) => { if (e.pointerType === 'touch') return; if (hold.current) { clearTimeout(hold.current); hold.current = null; } else if (r.mode === 'hold' && on) rec.cancel(); };
  const move = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || r.mode !== 'hold' || !on) return;
    const dx = e.clientX - start.current.x, dy = e.clientY - start.current.y;
    if (dx < -80) rec.cancel(); else if (dy < -70) rec.lock();
  };
  return <span className="composer-mic">
    {(m.error || r.error) && <span className="mic-error" role="alert" onClick={() => rec.clearError()}>{r.error || m.error}</span>}
    {m.phase === 'recording' && <><span className="mic-clock" aria-live="polite"><i className="mic-dot" aria-hidden="true"/><span className="mic-status">{tr('voice.listening')}</span>{clock(m.seconds)}</span>
      <button type="button" className="row-tool" aria-label={tr('voice.stopAndTurnIntoText')} title={tr('voice.stopAndTurnIntoText')} onClick={() => void mic.stop()}><UiIcon name="check" size={11}/></button>
      <button type="button" className="row-tool" aria-label={tr('voice.discardTheRecording')} title={tr('voice.discard')} onClick={() => void mic.cancel()}><UiIcon name="close" size={11}/></button></>}
    {m.phase === 'transcribing' && <span className="mic-clock" aria-live="polite"><span className="mic-status">{tr('voice.writingItDown')}</span></span>}
    {on && <span className="voice-rec-bar" data-mode={r.mode} role="group" aria-label={tr('voice.recordingAVoiceMessage')}>
      <i className="mic-dot" data-paused={r.phase === 'paused' || undefined} aria-hidden="true"/>
      <span className="voice-rec-clock" aria-live="off">{clock(r.seconds)}</span>
      <LiveWave level={rec.level}/>
      {r.mode === 'hold'
        ? <span className="voice-rec-hint">{phone ? tr('voice.phoneHoldHint') : tr('voice.releaseToSendMoveAway')}</span>
        : <>
          <button type="button" className="tool" aria-label={tr('voice.throwAway')} title={tr('voice.throwAwayEsc')} onClick={() => rec.cancel()}><UiIcon name="trash" size={15}/></button>
          <button type="button" className="tool" aria-label={r.phase === 'paused' ? tr('voice.goOnRecording') : tr('voice.pause')} title={r.phase === 'paused' ? tr('voice.goOnRecordingSpace') : 'Pause (Space)'} onClick={() => (r.phase === 'paused' ? rec.resume() : rec.pause())}><UiIcon name={r.phase === 'paused' ? 'mic' : 'pause'} size={15}/></button>
          <button type="button" className="round-button voice-rec-send" aria-label={tr('voice.sendVoiceMessage')} title={tr('voice.sendVoiceMessage2')} onClick={() => void send()}><UiIcon name="arrow-up" size={15}/></button>
        </>}
    </span>}
    {!dictating && <button type="button" className="tool mic-button" data-phase={on ? 'recording' : 'idle'} disabled={disabled && !on}
      aria-label={on ? (r.mode === 'hold' ? tr('voice.releaseToSendTheVoice') : tr('voice.recordingAVoiceMessage')) : tr('voice.recordAVoiceMessage')}
      title={on ? tr('voice.recordingAVoiceMessage') : tr('voice.recordAVoiceMessageClick')}
      onPointerDown={down} onPointerUp={up} onPointerLeave={leave} onPointerMove={move} onPointerCancel={() => { if (hold.current) { clearTimeout(hold.current); hold.current = null; } else if (r.mode === 'hold' && on) rec.cancel(); }}
      onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !on) { e.preventDefault(); void rec.start('click'); } }}
      onContextMenu={e => { e.preventDefault(); if (!on && !phone) setMenu({ x: e.clientX, y: e.clientY }); }}>
      <UiIcon name="mic" size={16}/>
    </button>}
    {menu && menuHost() && createPortal(<div className="voice-menu" role="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()}>
      <button type="button" role="menuitem" onClick={() => { setMenu(null); void rec.start('click'); }}><UiIcon name="mic" size={14}/>{tr('voice.recordAVoiceMessage')}</button>
      <button type="button" role="menuitem" onClick={() => { setMenu(null); void mic.start(); }}><UiIcon name="type" size={14}/>{tr('voice.dictateIntoTheBox')}<kbd>⌥Space</kbd></button>
    </div>, menuHost()!)}
  </span>;
}

/** One voice message playing at a time across the chat. */
let playing: HTMLAudioElement | null = null;
/** Asks the bubble of `voiceId` to play (a voice answer that just arrived, or the next one). */
export const playVoice = (voiceId: string) => window.dispatchEvent(new CustomEvent('girru-voice-play', { detail: voiceId }));

/** A voice message: play/pause, the wave (click to jump), its length, speed, and its text one click away. */
export function VoiceBubble({ id, seconds, from, text, children }: { id: string; seconds: number; from: 'owner' | 'agent'; text?: string; children?: ReactNode }) {
  const { client, conversationId } = useContext(MomentsContext);
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
  const [at, setAt] = useState(0), [speed, setSpeed] = useState(1), [open, setOpen] = useState(false), [failed, setFailed] = useState(false);
  const bars = useRef(waveBars(id)).current;
  const load = async (): Promise<HTMLAudioElement | null> => {
    if (audio.current) return audio.current;
    if (!client || !conversationId || !id) return null;
    setState('loading');
    try {
      const r = await client.request({ method: 'GET', path: `/api/chat/conversations/${conversationId}/voice/${id}` } as never);
      const v = (r.body as { voice?: { type: string; data: string } } | null)?.voice;
      if (r.status !== 200 || !v) throw Error('missing');
      const bytes = Uint8Array.from(atob(v.data), c => c.charCodeAt(0));
      url.current = URL.createObjectURL(new Blob([bytes], { type: v.type }));
      const a = new Audio(url.current);
      a.ontimeupdate = () => setAt(a.currentTime);
      a.onplay = () => setState('playing');
      a.onpause = () => setState('paused');
      a.onended = () => {
        setState('idle'); setAt(0);
        // The next voice message in the chat plays after this one.
        const all = [...document.querySelectorAll<HTMLElement>('.voice-bubble[data-voice-id]')];
        const next = all[all.findIndex(el => el.dataset.voiceId === id) + 1];
        if (next?.dataset.voiceId) playVoice(next.dataset.voiceId);
      };
      // AVATAR-01: the agent's face moves its mouth with its own voice messages.
      if (from === 'agent') speech.attach(a, null, text, bytes);
      audio.current = a;
      return a;
    } catch { setFailed(true); setState('idle'); return null; }
  };
  const play = async () => {
    const a = await load();
    if (!a) return;
    if (playing && playing !== a) playing.pause();
    playing = a; a.playbackRate = speed;
    await a.play().catch(() => setState('paused'));
  };
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === id) void play(); };
    window.addEventListener('girru-voice-play', on);
    return () => window.removeEventListener('girru-voice-play', on);
  }, [id, speed, client, conversationId]);
  useEffect(() => () => { audio.current?.pause(); if (playing === audio.current) playing = null; if (url.current) URL.revokeObjectURL(url.current); }, []);
  const total = audio.current?.duration && Number.isFinite(audio.current.duration) ? audio.current.duration : seconds;
  const played = total ? Math.min(1, at / total) : 0;
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width, f = Math.max(0, Math.min(1, isRtl(e.currentTarget) ? 1 - x : x));
    void load().then(a => { if (!a) return; a.currentTime = f * (Number.isFinite(a.duration) ? a.duration : seconds); if (a.paused) void play(); });
  };
  const nextSpeed = () => { const s = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1; setSpeed(s); if (audio.current) audio.current.playbackRate = s; };
  const hasText = !!children || !!text?.trim();
  return <div className="voice-bubble" data-from={from} data-voice-id={id || undefined}>
    <div className="voice-player">
      <button type="button" className="voice-play" disabled={!id || failed} aria-label={state === 'playing' ? tr('voice.pause') : tr('voice.playTheVoiceMessage')} title={failed ? tr('voice.thisVoiceMessageIsNot') : state === 'playing' ? tr('voice.pause') : tr('voice.play')}
        onClick={() => (state === 'playing' ? audio.current?.pause() : void play())}>
        {state === 'loading' || !id ? <span className="pulse" aria-hidden="true"/> : <UiIcon name={state === 'playing' ? 'pause' : 'play'} size={14}/>}
      </button>
      <span className="voice-wave" role="slider" aria-label={tr('voice.position')} aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(at)} tabIndex={-1} onClick={seek}>
        {bars.map((v, i) => <i key={i} data-played={i / bars.length < played || undefined} style={{ height: `${Math.round(v * 100)}%` }}/>)}
      </span>
      <span className="voice-time">{clock(state === 'playing' || at ? Math.max(0, total - at) : total)}</span>
      {!id && from === 'owner' && <span className="voice-note">{tr('voice.turningItIntoText')}</span>}
    </div>
    {(hasText || id) && <div className="voice-actions">
      {hasText && <button type="button" className="chat-more" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? tr('voice.hideText') : tr('voice.showText')}</button>}
      {id && <button type="button" className="chat-more voice-speed" title={tr('voice.playbackSpeed')} onClick={nextSpeed}>{speed}×</button>}
    </div>}
    {open && hasText && (children ?? <p className="voice-text" dir="auto">{text}</p>)}
  </div>;
}
