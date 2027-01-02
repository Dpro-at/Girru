import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { tr } from './i18n';
import { downloadActionPath } from './downloads-contract.js';
import { WALLPAPERS_PATH, WALLPAPER_WORLDS_PATH, wallpaperWorldPath, wallpaperStepPath, readyDownload, readyPicturePath, wallpaperOptions, wallpaperSettings } from './wallpapers-contract.js';
import type { NewWallpaperSpec, WallpaperSettings, WallpaperStep, WallpaperView, WallpaperWorld, WallpapersValue } from './wallpapers-contract.js';

/** The desktop window of the Girru program (packages/desktop/src/live-wallpaper.cjs); missing in a browser. */
export type DesktopWallpaper = { supported: boolean; showing: string | null; paused: boolean; battery: boolean; /** Stop in the menu bar. */ stopped?: boolean };
type Bridge = { set: (value: { id: string; name?: string; options: Record<string, unknown> } | null) => Promise<DesktopWallpaper | null>; state: () => Promise<DesktopWallpaper | null>; onState: (fn: (s: DesktopWallpaper) => void) => () => void };
const bridge = (): Bridge | undefined => typeof window === 'undefined' ? undefined : (window as unknown as { dproApp?: { wallpaper?: Bridge } }).dproApp?.wallpaper;
/** Nobody who may have a wallpaper is signed in here: nothing runs on the desktop. */
export function clearDesktopWallpaper() { void bridge()?.set(null).catch(() => {}); }
export type WallpapersState = Readonly<{ value: WallpapersValue | null; failed: boolean; problem: string; desktop: DesktopWallpaper | null }>;

/** Live Wallpapers: a change shows at once and is saved; the desktop follows the saved choice, also when an agent changed it. */
export class WallpapersController {
  #state: WallpapersState = { value: null, failed: false, problem: '', desktop: null };
  #listeners = new Set<() => void>();
  #seq = 0;
  #sent = '';
  #stopped = false;
  constructor(private client: SessionClient) {}
  subscribe = (l: () => void) => { this.#listeners.add(l); return () => { this.#listeners.delete(l); }; };
  getSnapshot = () => this.#state;
  #publish(next: Partial<WallpapersState>) { this.#state = { ...this.#state, ...next }; for (const l of this.#listeners) l(); }
  #take(value: WallpapersValue) {
    if (JSON.stringify(value) !== JSON.stringify(this.#state.value) || this.#state.failed) this.#publish({ value, failed: false });
    void this.#desktop();
  }
  async #desktop() {
    const b = bridge(), v = this.#state.value; if (!b || !v || this.#stopped) return;
    const { on, settings } = v.state, name = v.wallpapers.find(w => w.id === on)?.name, show = on ? { id: on, ...(name ? { name } : {}), options: { ...wallpaperOptions(wallpaperSettings(settings[on])), ...(v.wallpapers.find(w => w.id === on)?.version ? { copy: v.wallpapers.find(w => w.id === on)!.version } : {}) } } : null, key = JSON.stringify(show);
    if (key === this.#sent) return;
    this.#sent = key;
    try { this.#publish({ desktop: await b.set(show) }); } catch { this.#sent = ''; }
  }
  async load() {
    if (this.#stopped) return;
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
  /** A ready room from the Store: get it (also goes on after a broken download) or stop getting it. Nothing starts to run by itself. */
  async room(id: string, action: 'add' | 'stop') {
    this.#publish({ problem: '' });
    const r = await this.client.request({ method: 'POST', path: downloadActionPath(readyDownload(id), action) } as never).catch(() => null);
    if (r?.status !== 200 && r?.status !== 202) this.#publish({ problem: tr((r?.body as { code?: string } | null)?.code === 'space' ? 'wallpapers.noSpace' : 'wallpapers.notStarted') });
    await this.load();
  }
  #pictures = new Map<string, Promise<string>>();
  /** A picture of a room that is not here yet; empty when it did not arrive. */
  picture(sha: string) {
    let p = this.#pictures.get(sha);
    if (!p) { p = this.client.request({ method: 'GET', path: readyPicturePath(sha) } as never).then(r => { const b = r.body as { type?: string; data?: string } | null; return r.status === 200 && b?.data ? `data:${b.type};base64,${b.data}` : ''; }, () => '').then(s => { if (!s) this.#pictures.delete(sha); return s; }); this.#pictures.set(sha, p); }
    return p;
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
  /** The person signed out: their world leaves the desktop, and a late answer cannot bring it back. */
  #stop() {
    this.#stopped = true; this.#seq++; this.#sent = '';
    this.#publish({ value: null, failed: false, problem: '', desktop: null });
    clearDesktopWallpaper();
  }
  /** Reads the choice now and then, so what an agent changed also reaches the desktop; asks nothing while the preview is off. */
  watch() {
    this.#stopped = false;
    void this.load();
    const b = bridge(), timer = setInterval(() => { if (this.#state.value && !this.#state.value.state.enabled) return; if (b || !document.hidden) void this.load(); }, 8000), off = b?.onState(desktop => { this.#publish({ desktop }); if (desktop.stopped && this.#state.value?.state.on) void this.use(null); });
    void b?.state().then(desktop => { if (desktop) this.#publish({ desktop }); }, () => {});
    return () => { clearInterval(timer); off?.(); this.#stop(); };
  }
}
const shared = new WeakMap<SessionClient, WallpapersController>();
export function wallpapersFor(client: SessionClient) { let c = shared.get(client); if (!c) { c = new WallpapersController(client); shared.set(client, c); } return c; }
export function useWallpapers(client: SessionClient) { const c = wallpapersFor(client), s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot); return [s, c] as const; }
/** Live wallpapers show anywhere in Girru only when this computer can run them and the owner switched the preview on. */
export function useWallpapersOn(client: SessionClient) { const [{ value }] = useWallpapers(client); return !!value?.state.enabled; }
/** Mounted once in the window of the signed-in person; only the owner has wallpapers, for anyone else the desktop is cleared. */
export function useWallpaperWatch(client: SessionClient, enabled: boolean) { useEffect(() => { if (enabled) return wallpapersFor(client).watch(); clearDesktopWallpaper(); }, [client, enabled]); }
/** The sign-in page after a reload or an ended session: the window still runs, so it is cleared here too. */
export function useNoWallpaper(signedOut: boolean) { useEffect(() => { if (signedOut) clearDesktopWallpaper(); }, [signedOut]); }

/** GenVR was fetched for a new wallpaper and Girru started again: open New live wallpaper once. */
export function useWallpaperResume(client: SessionClient, on: boolean, open: () => void) {
  const [{ value }, c] = useWallpapers(client), done = useRef(false);
  useEffect(() => { if (on) void c.load(); }, [on, c]);
  useEffect(() => { if (!on || done.current || !value) return; done.current = true; if (value.state.resume) { void c.resume(false); open(); } }, [on, value]); // eslint-disable-line react-hooks/exhaustive-deps
}
