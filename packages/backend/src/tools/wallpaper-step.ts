/**
 * LIVE-WALLPAPER-STEPS-01: wallpaper_step, the way to a finished wallpaper in the chat beside its world.
 * Offered only to the chat's own agent in the owner's own chat of a wallpaper (trusted registry flag
 * wallpaperMaker); execution checks the same again. It only moves the mark the Studio shows under the world:
 * it builds nothing and puts nothing on the desktop.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { WALLPAPER_STEPS, isWallpaperStep, setWallpaperStep, wallpaperOfChat, wallpaperSteps } from '../services/wallpaper-worlds.js';

const text = (t: string, error?: string): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}) });

export const wallpaperStepTool: Tool = {
  name: 'wallpaper_step',
  selfOnly: true,
  description: 'Only in the chat beside a live wallpaper. Reads or opens a step of the row the owner sees under the open world: plan (things drawn as lines), build (the lines become real things), movement, agents, ready. Without step it only reads. Open the next step when the owner agreed to the one before, or the step the owner names; the step left behind counts as done.',
  input_schema: { type: 'object', properties: { step: { type: 'string', enum: [...WALLPAPER_STEPS], description: 'The step to open; leave it out to read.' } } },
  async execute(params, context?: ToolExecutionContext) {
    const id = context && await wallpaperOfChat(context);
    if (!context || !id) return text('wallpaper_step works only for the chat\'s own agent in the chat beside a live wallpaper.', 'not here');
    const step = params?.step;
    if (step !== undefined && !isWallpaperStep(step)) return text(`step must be one of ${WALLPAPER_STEPS.join(', ')}.`, 'bad step');
    const at = step === undefined ? await wallpaperSteps(context.userId!, id) : await setWallpaperStep(context.userId!, id, step);
    return text(`Open step: ${at.now}. Done: ${at.done.join(', ') || 'none'}.`);
  },
};
