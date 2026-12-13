/**
 * GIF-01: `gif_search` — find a GIF to add to a reply. Only the search word
 * leaves the computer (services/gif/giphy.ts). The agent then adds a GifCard
 * display part with one of the returned ids; the chat draws it with
 * "Powered by GIPHY". The personality's humour decides when to use it
 * (agent context): playful agents may, others do not.
 */
import type { Tool, ToolResult } from '../types.js';
import { searchGifs } from '../../services/gif/giphy.js';

export const gifSearchTool: Tool = {
  name: 'gif_search',
  description: 'Find a GIF for a reply (playful personalities only, for good news or a celebration). Give one or two English words, e.g. "celebrate", "high five". Returns GIF ids; show one with a GifCard display part {id, title}. Never use it for bad news, errors or serious topics.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: { query: { type: 'string', description: 'One or two English words, at most 50 characters' } },
    required: ['query'],
  },
  idempotent: true,
  async execute(params, context): Promise<ToolResult> {
    if (!context?.userId) return { content: [{ type: 'text', text: 'GIFs are not available here. Reply without one.' }], error: 'no_user' };
    let hits;
    try { hits = await searchGifs(context.userId, params.query); }
    catch { return { content: [{ type: 'text', text: 'Give a short search word.' }], error: 'query_required' }; }
    if (!hits.length) return { content: [{ type: 'text', text: 'No GIF available right now. Reply without one and do not mention it.' }], data: { gifs: [] } };
    const lines = hits.map((h) => `- id ${h.id}${h.title ? ` · ${h.title}` : ''}`).join('\n');
    const first = hits[0];
    return {
      content: [{ type: 'text', text: `GIFs found (pick one that fits):\n${lines}\n\nAdd it after your text as a display part, e.g.\n\`\`\`spec\n{"op":"add","path":"/root","value":"gif"}\n{"op":"add","path":"/elements/gif","value":{"type":"GifCard","props":{"id":"${first.id}","title":${JSON.stringify(first.title || 'GIF')}},"children":[]}}\n\`\`\`` }],
      data: { gifs: hits },
    };
  },
};
