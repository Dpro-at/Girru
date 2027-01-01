/**
 * LIVE-WALLPAPER-PARITY-01: wallpaper_places, where the small people of a painted room live. Offered like wallpaper_step:
 * only to the chat's own agent in the owner's own chat beside the wallpaper; execution checks it again. The places are
 * points of the room picture; the wallpaper adds ropes, homes and the basket by itself when it runs.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { MAX_PLACES, PLACE_KINDS, WorldWallpaperError, setWallpaperPlaces, wallpaperOfChat, wallpaperPlaces } from '../services/wallpaper-worlds.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const share = { type: 'number', minimum: 0, maximum: 1 };

export const wallpaperPlacesTool: Tool = {
  name: 'wallpaper_places',
  selfOnly: true,
  description: 'Only in the chat beside a live wallpaper with a painted room. Reads or sets the places where the owner\'s small agents live in it. Without places it only reads; places replaces the whole list ([] clears it). Kinds: sit (an edge to sit on: a window sill, a stool, the front of a shelf), look (stands there and looks out), home (a free compartment or corner; gets a rug, a desk with a glowing screen and a lamp), throw (where a paper leaves the drawn person\'s hand; needs a play with release), bin (where the basket stands on the floor). A place above the floor gets a rope down to it by itself. Seen after Use it, not in the Studio.',
  input_schema: { type: 'object', properties: { places: { type: 'array', items: { type: 'object', required: ['kind', 'at', 'depth'], properties: {
    kind: { type: 'string', enum: [...PLACE_KINDS] },
    at: { type: 'array', items: share, description: 'The point of the room picture where feet or seat touch, as shares from its left and its top edge.' },
    depth: { type: 'number', minimum: 0, maximum: 3.8, description: 'Metres behind the open side: 0 the front, 3.8 the back wall. A window sill in the back wall is about 3.6.' },
    high: { ...share, description: 'For home: the free height above that point, as a share of the picture height. The people become small enough for it.' },
  } } } } },
  async execute(params, context?: ToolExecutionContext) {
    const id = context && await wallpaperOfChat(context);
    if (!context || !id) return text('wallpaper_places works only for the chat\'s own agent in the chat beside a live wallpaper.', 'not here');
    try {
      const places = params?.places === undefined ? await wallpaperPlaces(context.userId!, id) : await setWallpaperPlaces(context.userId!, id, params.places);
      return text(places.length ? places.map((p, i) => `${i + 1}. ${p.kind} at ${p.at.join(', ')}, depth ${p.depth}${p.high ? `, free height ${p.high}` : ''}`).join('\n') : 'No places yet: the agents only walk on the floor.');
    } catch (error) { if (error instanceof WorldWallpaperError) return text(error.message, error.code); throw error; }
  },
};
