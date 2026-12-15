// AVATAR-2D-MOTION-01: a 2D motion avatar (Shapes, Stick Figures, ASCII Souls, painted Rin and Maple) wherever a face
// shows. The engine is Girru's own code (engine.js); the avatar brings only its pictures and names its character.
// It moves by itself from what the agent does: talking (with the voice), the expression or hand pose it asks for,
// working, or idle; a move picked by hand (Avatar stage, MCP show_motion) wins for a while.
import { useEffect, useRef } from 'react';
import { createMotionEngine } from './engine.js';
import type { MotionEngine } from './engine.js';
import { characterIndex, motionSlot, pickMotion, RIG_PARTS, voiceOnly } from './catalog';
import type { MotionSpec, MotionView } from './catalog';
import { speech } from '../lip-sync';

/** A hand pose shown as a move of the set's own list (the first one it has). */
export const GESTURE_MOVES: Record<string, readonly string[]> = {
  wave: ['wave'], think: ['thinking', 'think'], point: ['point', 'look'], explain: ['talking', 'talk'], clap: ['clap', 'cheer', 'celebrate'], ok: ['nod'],
};
/** The faces this small show a still picture: a moving player per tiny face is not worth its cost. */
export const MOTION_MIN_SIZE = 56;

function darkAround(el: Element | null): boolean {
  const theme = el?.closest('[data-theme]')?.getAttribute('data-theme');
  if (theme === 'light') return false;
  if (theme === 'dark') return true;
  return !(typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches);
}
/** The rig pictures of a painted avatar, from its layers (rig_face → face …); null when one is missing. */
export function rigOf(images: Record<string, string>): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const p of RIG_PARTS) { const src = images[`rig_${p}`]; if (!src) return null; out[p] = src; }
  return out;
}
/** Whether this app can play an avatar's motion (a known engine and character; a painted one needs its rig). */
export function canPlayMotion(spec: MotionSpec | null | undefined, images?: Record<string, string>): spec is MotionSpec {
  if (!spec || characterIndex(spec) < 0) return false;
  return spec.engine !== 'painted' || !images || !!rigOf(images);
}

export function MotionPlayer({ spec, images, agentId, size, view, talking = 'voice', mood, gesture, working, motion, paused, className }: {
  spec: MotionSpec; images?: Record<string, string>; agentId: string; size: number; view: MotionView;
  /** voice: follows this agent's voice; preview: talks without sound (Try talking); quiet: never talks. */
  talking?: 'voice' | 'preview' | 'quiet';
  mood?: string; gesture?: string; working?: boolean;
  /** A move picked by hand (its id), or none for automatic. */
  motion?: string | null;
  paused?: boolean; className?: string;
}) {
  const host = useRef<HTMLSpanElement>(null), engine = useRef<MotionEngine | null>(null);
  const live = useRef({ talking, agentId, speaking: false });
  live.current.talking = talking; live.current.agentId = agentId;
  const index = characterIndex(spec), rig = spec.engine === 'painted' && images ? rigOf(images) : null;
  const rigKey = rig ? rig.face.slice(-64) : '';
  // One engine per character; changing the move, view or size does not make a new one.
  useEffect(() => {
    const el = host.current;
    if (!el || index < 0 || (spec.engine === 'painted' && !rig)) return;
    const e = createMotionEngine(el, {
      set: spec.engine, ...(spec.engine === 'painted' ? { character: spec.character, rig: rig! } : { item: index }),
      move: 0, view, size, dark: darkAround(el), paused,
    });
    const speakingNow = () => {
      const l = live.current;
      if (l.talking === 'preview') return true;
      if (l.talking === 'quiet') return false;
      const s = speech.getSnapshot();
      return s.speaking && s.agentId === l.agentId;
    };
    const level = () => {
      if (live.current.talking === 'preview') { const t = performance.now() / 1000; return Math.max(0, 0.45 + 0.4 * Math.sin(t * 9.3) * Math.sin(t * 3.1)); }
      return Math.max(0, Math.min(1, speech.getSnapshot().mouth?.open ?? 0));
    };
    e.setVoice(speakingNow, level);
    engine.current = e;
    const unsub = speech.subscribe(() => { const s = speakingNow(); if (s !== live.current.speaking) { live.current.speaking = s; sync(); } });
    sync();
    return () => { unsub(); e.destroy(); if (engine.current === e) engine.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.engine, spec.character, index, rigKey]);
  const state = useRef({ motion, mood, gesture, working });
  state.current = { motion, mood, gesture, working };
  function sync() {
    const e = engine.current; if (!e) return;
    const s = state.current, speaking = live.current.speaking || talking === 'preview';
    // A drawing with no speaking mouth keeps its own move while the voice plays (the voice drives its light).
    const talkingMove = speaking && !voiceOnly(spec);
    const hand = s.gesture ? (GESTURE_MOVES[s.gesture] ?? []).map(id => motionSlot(spec, id)).find(n => n >= 0) ?? -1 : -1;
    const slot = pickMotion(spec, { manual: s.motion ?? null, speaking: talkingMove && !s.motion, mood: s.mood ?? null, working: s.working });
    e.setMove(!s.motion && hand >= 0 && !talkingMove ? hand : slot);
  }
  useEffect(sync);
  useEffect(() => { engine.current?.setView(view); }, [view]);
  useEffect(() => { engine.current?.setSize(size); }, [size]);
  useEffect(() => { engine.current?.setPaused(!!paused); }, [paused]);
  useEffect(() => {
    // Follow the app's light or dark look (Stick Figures draw a light edge on dark).
    const el = host.current; if (!el) return;
    const shell = el.closest('[data-theme]');
    const update = () => engine.current?.setDark(darkAround(el));
    const watch = shell ? new MutationObserver(update) : null;
    watch?.observe(shell!, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch?.disconnect();
  }, []);
  return <span ref={host} className={`avatar-face avatar-motion ${className ?? ''}`} data-engine={spec.engine} style={{ inlineSize: size, blockSize: size }} aria-hidden="true" />;
}
