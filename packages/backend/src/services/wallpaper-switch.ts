/**
 * Live Wallpapers is a preview: only on a Mac, and off until the owner switches it on in Settings › General.
 * Everything else asks here, so the page, the tools and the skill agree.
 */
/** GIRRU_LIVE_WALLPAPERS=on|off is for tests and trials; people get it by their system. */
export const wallpapersHere = () => { const v = process.env.GIRRU_LIVE_WALLPAPERS; return v ? v === 'on' : process.platform === 'darwin'; };
/** Rooms built from painted pictures are not ready for people yet: no tools, no words about them. */
export const wallpaperPicturesOn = () => process.env.GIRRU_WALLPAPER_PICTURES === 'on' && wallpapersHere();
/** Bundled skills that belong to a feature this computer does not have. */
export const skillHere = (name: string) => name !== 'live-wallpaper-maker' || wallpapersHere();
