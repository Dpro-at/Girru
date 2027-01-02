/** What a wallpaper says about itself: read from its own wallpaper.json and from the Store's list of ready ones. */
export const FEATURE_GROUPS = ['person', 'pet', 'agents', 'window', 'room'], MAX_FEATURES = 40;
export const WALLPAPER_GROUPS = ['weather', 'cat', 'agents', 'papers', 'feel', 'me', 'view', 'depth'];
export const WALLPAPER_ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
export type Rec = Record<string, unknown>;
export const record = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
export const wallpaperName = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 80 && !/[\u0000-\u001f\u007f]/.test(v);
export const wallpaperGroups = (x: unknown): string[] => WALLPAPER_GROUPS.filter(g => Array.isArray(x) && x.includes(g));

export interface Feature { id: string; group: string; name: string; text: string; shot: string; alt: string; setting?: string }
/** What a wallpaper can do, in the order of the page; a feature without its own picture is left out. */
export function wallpaperFeatures(x: unknown, settings: string[]): Feature[] {
  const out: Feature[] = [];
  for (const f of Array.isArray(x) ? x.slice(0, MAX_FEATURES) : []) {
    if (!record(f) || typeof f.id !== 'string' || !WALLPAPER_ID.test(f.id) || out.some(o => o.id === f.id) || !FEATURE_GROUPS.includes(f.group as string) || !wallpaperName(f.name) || typeof f.shot !== 'string' || !/^shots\/[a-z0-9-]{1,64}\.(?:jpg|png|webp)$/.test(f.shot)) continue;
    const line = (v: unknown) => typeof v === 'string' && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v) ? v : '';
    out.push({ id: f.id, group: f.group as string, name: f.name, text: line(f.text), shot: f.shot, alt: line(f.alt), ...(settings.includes(f.setting as string) ? { setting: f.setting as string } : {}) });
  }
  return out.sort((a, b) => FEATURE_GROUPS.indexOf(a.group) - FEATURE_GROUPS.indexOf(b.group));
}
