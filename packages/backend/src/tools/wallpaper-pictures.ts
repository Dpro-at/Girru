/**
 * LIVE-WALLPAPER-PICTURES-01: pictures for a live wallpaper from the chat beside it.
 * wallpaper_picture_make lets the owner's own Codex paint one picture: the owner allows every call (his plan pays for
 * it), Codex gets only the words, the room guide and pictures of this world, and no shell. wallpaper_pictures shows
 * them in the reply, lists them and puts drawings on one sheet; it sends nothing anywhere.
 * Both are offered only to the chat's own agent in the owner's chat of a wallpaper (flag wallpaperMaker) and check it again.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { currentChatRun } from '../services/chat-run-context.js';
import { startCodingRun, type CodingRunOutcome } from '../services/coding-runs.js';
import { subscriptionEnabled } from '../services/subscription-chat.js';
import { wallpaperOfChat } from '../services/wallpaper-worlds.js';
import { MAX_LIKE, MAX_WORDS, PICTURE_KINDS, PictureError, WallpaperPictureError, drawingsSheet, makeWallpaperPicture, pictureLine, picturesForChat, wallpaperPictures } from '../services/wallpaper-pictures.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });
const HERE = 'This works only for the chat\'s own agent in the chat beside a live wallpaper.';
async function place(context?: ToolExecutionContext) { const projectId = context && await wallpaperOfChat(context); return projectId ? { userId: context!.userId!, sessionId: context!.sessionId!, projectId } : null; }
const WHY: Record<string, string> = { cli_missing: 'Codex is not installed on this computer.', cli_usage_limit: 'The limit of the Codex plan is reached for now.', cli_timeout: 'Codex took too long.', no_picture: 'Codex answered without a picture.' };

export const wallpaperPictureMakeTool: Tool = {
  name: 'wallpaper_picture_make',
  selfOnly: true,
  requiresApproval: true,
  description: `Only in the chat beside a live wallpaper. The owner's Codex paints ONE picture for it; the owner allows each call, it takes one to two minutes. The frame, the camera and the colours for cutting out are added for you: only say what to see (place, style, light, person, things). Order: character (three looks side by side) → scene (the whole room with everything; make two or three different ones and let the person choose) → after the person's yes, the same scene in layers, always with the chosen scene as the first name in like: room (without person and pet, window empty), view (behind the window), piece (one thing that stands in front, or a calm pet), drawing (the person or pet in one pose; for the next pose give the drawing before it first). Afterwards show it with wallpaper_pictures.`,
  input_schema: { type: 'object', properties: {
    kind: { type: 'string', enum: [...PICTURE_KINDS] },
    name: { type: 'string', description: 'Short file name, small letters and hyphens, e.g. rain-attic. An old picture with this name is replaced.' },
    words: { type: 'string', description: `What to see, in English, at most ${MAX_WORDS} characters.` },
    like: { type: 'array', items: { type: 'string' }, description: `Names of pictures of this world to follow, at most ${MAX_LIKE}.` },
  }, required: ['kind', 'name', 'words'] },
  async execute(params, context?: ToolExecutionContext) {
    const at = await place(context); if (!at) return text(HERE, 'not here');
    if (!subscriptionEnabled()) return text('Pictures need Codex, and coding apps are available only in the Girru desktop app.', 'cli_disabled');
    const run = startCodingRun(at.sessionId, 'Codex', context!.agentId, `Picture: ${String(params?.name).slice(0, 40)}`); let outcome: CodingRunOutcome = 'error', code: string | null = 'cli_failed';
    try {
      const made = await makeWallpaperPicture(at, params as never, run.signal); outcome = 'complete'; code = null;
      return text(`Made. ${pictureLine(made)}.${made.note ? ` ${made.note}` : ''} The person has not seen it: show it with wallpaper_pictures (operation "show").`);
    } catch (error) {
      if (run.signal.aborted) { outcome = 'stopped'; return text('The owner stopped the picture.', 'stopped'); }
      if (error instanceof WallpaperPictureError || error instanceof PictureError) { code = 'picture_refused'; return text(`Not made: ${error.message}`, code); }
      const why = error instanceof Error ? error.message : ''; code = /^[a-z_0-9]{1,40}$/.test(why) ? why : 'cli_failed'; return text(`Not made: ${WHY[code] ?? `Codex did not answer (${code}).`}`, code);
    } finally { run.done(outcome, code); }
  },
};

export const wallpaperPicturesTool: Tool = {
  name: 'wallpaper_pictures',
  selfOnly: true,
  description: 'Only in the chat beside a live wallpaper: its pictures. operation "show": show up to 8 of them (pictures: names) in your reply, in this order. "list": all names with their files and how place_picture takes them. "sheet": put the drawings of one figure (pictures: names in order, numbered from 0) on one sheet called name.',
  input_schema: { type: 'object', properties: {
    operation: { type: 'string', enum: ['show', 'list', 'sheet'] }, pictures: { type: 'array', items: { type: 'string' }, description: 'Names, for show and sheet.' }, name: { type: 'string', description: 'For sheet: its new name.' },
  }, required: ['operation'] },
  async execute(params, context?: ToolExecutionContext) {
    const at = await place(context); if (!at) return text(HERE, 'not here');
    try {
      if (params?.operation === 'list') return text((await wallpaperPictures(at)).map(pictureLine).join('\n') || 'No pictures yet.');
      if (params?.operation === 'sheet') return text(`Made. ${pictureLine(await drawingsSheet(at, params.name, params.pictures))}.`);
      if (params?.operation !== 'show') return text('operation must be show, list or sheet.', 'bad operation');
      const run = currentChatRun(); if (!run?.images) return text('The pictures could not be shown in this reply.', 'no reply');
      const list = await picturesForChat(at, params.pictures); run.images(list);
      return text(`Shown in your reply: ${list.map(i => i.name).join(', ')}. Do not repeat them as text or links.`);
    } catch (error) { if (error instanceof WallpaperPictureError || error instanceof PictureError) return text(`Not done: ${error.message}`, 'refused'); throw error; }
  },
};
