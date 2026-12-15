export interface MotionEngine {
  setMove(slot: number): void;
  readonly move: number;
  setView(view: 'head' | 'half' | 'full' | 'scene'): void;
  setSize(px: number): void;
  setPaused(paused: boolean): void;
  setDark(dark: boolean): void;
  setVoice(speaking: () => boolean, level: () => number): void;
  hop(): void;
  readonly ready: boolean;
  readonly failed: boolean;
  destroy(): void;
}
export interface MotionEngineOptions {
  set: 'shapes' | 'stick-figures' | 'ascii-souls' | 'painted';
  /** Shapes, Stick Figures, ASCII Souls: the character number. */
  item?: number;
  /** Painted: rin or maple. */
  character?: string;
  /** Painted: the rig pictures (rig part → picture address). */
  rig?: Record<string, string>;
  move?: number;
  view?: 'head' | 'half' | 'full' | 'scene';
  size?: number;
  dark?: boolean;
  paused?: boolean;
  interactive?: boolean;
  ignoreReducedMotion?: boolean;
}
export function createMotionEngine(host: HTMLElement, options: MotionEngineOptions): MotionEngine;
