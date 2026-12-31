/**
 * Live Wallpapers is a preview: only on a Mac, and off until the owner switches it on in Settings › General.
 * Everything else asks here, so the page, the tools and the skill agree.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { dataPath } from '../config/data-root.js';

/** GIRRU_LIVE_WALLPAPERS=on|off is for tests and trials; people get it by their system. */
export const wallpapersHere = () => { const v = process.env.GIRRU_LIVE_WALLPAPERS; return v ? v === 'on' : process.platform === 'darwin'; };
/** Rooms built from painted pictures are not ready for people yet: no tools, no words about them. */
export const wallpaperPicturesOn = () => process.env.GIRRU_WALLPAPER_PICTURES === 'on' && wallpapersHere();
/**
 * The window's file server cannot read the owner's choice, so this file stands for it: no file, no wallpaper files and no weather.
 * wallpapers/.on is looked for by packages/core-ui/scripts/live-wallpapers.cjs.
 */
export async function markWallpapers(on: boolean): Promise<void> {
  const file = dataPath('wallpapers', '.on');
  if (!on) return fs.rm(file, { force: true });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '', { flag: 'a' });
}
/** Bundled skills that belong to a feature this computer does not have. */
export const skillHere = (name: string) => name !== 'live-wallpaper-maker' || wallpapersHere();
