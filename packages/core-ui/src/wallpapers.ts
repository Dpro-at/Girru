import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { tr } from './i18n';
import { WALLPAPERS_PATH, WALLPAPER_WORLDS_PATH, wallpaperWorldPath, wallpaperStepPath, wallpaperOptions, wallpaperSettings } from './wallpapers-contract.js';
import type { NewWallpaperSpec, WallpaperSettings, WallpaperStep, WallpaperView, WallpaperWorld, WallpapersValue } from './wallpapers-contract.js';

/** The desktop window of the Girru program (packages/desktop/src/live-wallpaper.cjs); missing in a browser. */
export type DesktopWallpaper = { supported: boolean; showing: string | null; paused: boolean; battery: boolean };
type Bridge = { set: (value: { id: string; options: Record<string, unknown> } | null) => Promise<DesktopWallpaper | null>; state: () => Promise<DesktopWallpaper | null>; onState: (fn: (s: DesktopWallpaper) => void) => () => void };
const bridge = (): Bridge | undefined => typeof window === 'undefined' ? undefined : (window as unknown as { dproApp?: { wallpaper?: Bridge } }).dproApp?.wallpaper;
export type WallpapersState = Readonly<{ value: WallpapersValue | null; failed: boolean; problem: string; desktop: DesktopWallpaper | null }>;

/** Live Wallpapers: a change shows at once and is saved; the desktop follows the saved choice, also when an agent changed it. */
export class WallpapersController {
  #state: WallpapersState = { value: null, failed: false, problem: '', desktop: null };
  #listeners = new Set<() => void>();
  #seq = 0;
  #sent = '';
  constructor(private client: SessionClient) {}
  subscribe = (l: () => void) => { this.#listeners.add(l); return () => { this.#listeners.delete(l); }; };
  getSnapshot = () => this.#state;
  #publish(next: Partial<WallpapersState>) { this.#state = { ...this.#state, ...next }; for (const l of this.#listeners) l(); }
  #take(value: WallpapersValue) {
    if (JSON.stringify(value) !== JSON.stringify(this.#state.value) || this.#state.failed) this.#publish({ value, failed: false });
    void this.#desktop();
  }
  async #desktop() {
    const b = bridge(), v = this.#state.value; if (!b || !v) return;
    const { on, settings } = v.state, show = on ? { id: on, options: { ...wallpaperOptions(wallpaperSettings(settings[on])), ...(v.wallpapers.find(w => w.id === on)?.version ? { copy: v.wallpapers.find(w => w.id === on)!.version } : {}) } } : null, key = JSON.stringify(show);
    if (key === this.#sent) return;
    this.#sent = key;
    try { this.#publish({ desktop: await b.set(show) }); } catch { this.#sent = ''; }
  }
  async load() {
    const seq = ++this.#seq;
    try {
      const r = await this.client.request({ method: 'GET', path: WALLPAPERS_PATH } as never);
      if (seq !== this.#seq) return;
      if (r.status !== 200) throw Error();
      this.#take(r.body as WallpapersValue);
    } catch { if (seq === this.#seq && !this.#state.failed) this.#publish({ failed: true }); }
  }
  async #save(body: Record<string, unknown>, shown: WallpapersValue) {
    const before = this.#state.value, seq = ++this.#seq;
    this.#publish({ value: shown, problem: '' }); void this.#desktop();
    try {
      const r = await this.client.request({ method: 'PUT', path: WALLPAPERS_PATH, body } as never);
      if (r.status !== 200) throw Error();
      if (seq === this.#seq) this.#take(r.body as WallpapersValue);
      return true;
    } catch { if (seq === this.#seq) { this.#publish({ value: before, problem: tr('wallpapers.notSaved') }); void this.#desktop(); } return false; }
  }
  /** Remembered on this computer: the page is new after the restart. */
  resume(on: boolean) { const v = this.#state.value; if (v) return this.#save({ resume: on }, { ...v, state: { ...v.state, resume: on } }); }
  /** Settings › General: the preview on or off. Off also clears the desktop; the worlds stay. */
  enable(on: boolean) { const v = this.#state.value; return v ? this.#save({ enabled: on }, { ...v, state: { ...v.state, enabled: on, ...(on ? {} : { on: null }) } }) : Promise.resolve(false); }
  use(id: string | null) { const v = this.#state.value; return v ? this.#save({ on: id }, { ...v, state: { ...v.state, on: id } }) : Promise.resolve(false); }
  set(id: string, change: Partial<WallpaperSettings>) {
    const v = this.#state.value; if (!v) return Promise.resolve(false);
    return this.#save({ id, settings: change }, { ...v, state: { ...v.state, settings: { ...v.state.settings, [id]: { ...wallpaperSettings(v.state.settings[id]), ...change } } } });
  }
  /** New live wallpaper: a world in GenVR. It is in the list when this returns. */
  async create(spec: NewWallpaperSpec): Promise<WallpaperWorld | null> {
    this.#publish({ problem: '' });
    try {
      const r = await this.client.request({ method: 'POST', path: WALLPAPER_WORLDS_PATH, body: spec } as never), world = (r.body as { world?: WallpaperWorld } | null)?.world;
      if (r.status !== 201 || !world) throw Error();
      await this.load(); return world;
    } catch { this.#publish({ problem: tr('wallpapers.notCreated') }); return null; }
  }
  /** Makes one of the owner's worlds itself a live wallpaper; nothing is copied and nothing in it changes. */
  async make(world: string): Promise<boolean> {
    try {
      const r = await this.client.request({ method: 'POST', path: WALLPAPER_WORLDS_PATH, body: { world } } as never);
      if (r.status !== 201) throw Error();
      await this.load(); return true;
    } catch { return false; }
  }
  /** Opens a step of the row under the world. */
  async step(id: string, step: WallpaperStep): Promise<boolean> {
    const seq = ++this.#seq;
    try {
      const r = await this.client.request({ method: 'PUT', path: wallpaperStepPath(id), body: { step } } as never);
      if (r.status !== 200) throw Error();
      if (seq === this.#seq) this.#take(r.body as WallpapersValue); else void this.load();
      return true;
    } catch { return false; }
  }
  /** Use it: the saved world with this view runs on the desktop. */
  async useWorld(id: string, change: { view?: WallpaperView; picture?: string; settings?: Partial<WallpaperSettings> }): Promise<boolean> {
    const seq = ++this.#seq; this.#publish({ problem: '' });
    try {
      const r = await this.client.request({ method: 'PUT', path: wallpaperWorldPath(id), body: { use: true, ...change } } as never);
      if (r.status !== 200) throw Error();
      if (seq === this.#seq) this.#take(r.body as WallpapersValue); else void this.load();
      return true;
    } catch { this.#publish({ problem: tr('wallpapers.notSaved') }); return false; }
  }
  /** Reads the choice now and then, so what an agent changed also reaches the desktop. */
  watch() {
    void this.load();
    const b = bridge(), timer = setInterval(() => { if (this.#state.value && !this.#state.value.state.available) return; if (b || !document.hidden) void this.load(); }, 8000), off = b?.onState(desktop => this.#publish({ desktop }));
    void b?.state().then(desktop => { if (desktop) this.#publish({ desktop }); }, () => {});
    return () => { clearInterval(timer); off?.(); };
  }
}
const shared = new WeakMap<SessionClient, WallpapersController>();
export function wallpapersFor(client: SessionClient) { let c = shared.get(client); if (!c) { c = new WallpapersController(client); shared.set(client, c); } return c; }
export function useWallpapers(client: SessionClient) { const c = wallpapersFor(client), s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot); return [s, c] as const; }
/** Live wallpapers show anywhere in Girru only when this computer can run them and the owner switched the preview on. */
export function useWallpapersOn(client: SessionClient) { const [{ value }] = useWallpapers(client); return !!value?.state.enabled; }
/** Mounted once in the window of a signed-in owner. */
export function useWallpaperWatch(client: SessionClient, enabled: boolean) { useEffect(() => enabled ? wallpapersFor(client).watch() : undefined, [client, enabled]); }

/** GenVR was fetched for a new wallpaper and Girru started again: open New live wallpaper once. */
export function useWallpaperResume(client: SessionClient, on: boolean, open: () => void) {
  const [{ value }, c] = useWallpapers(client), done = useRef(false);
  useEffect(() => { if (on) void c.load(); }, [on, c]);
  useEffect(() => { if (!on || done.current || !value) return; done.current = true; if (value.state.resume) { void c.resume(false); open(); } }, [on, value]); // eslint-disable-line react-hooks/exhaustive-deps
}
