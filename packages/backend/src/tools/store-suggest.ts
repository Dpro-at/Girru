/**
 * STORE-SUGGEST-01 (M44 live finding): an agent that lacks a tool (a browser, a phone, a skill) said
 * "I can't" and stopped. Now it looks in the Girru Store and puts the app or skill in the chat as a card;
 * the owner presses Get there. The tool only reads the Store: adding still happens in the Store window,
 * which shows what the item asks for (the owner gate is unchanged). Self-only, no grant, like ask_choice.
 */
import type { Tool, ToolResult } from './types.js';
import type { StoreEntry } from '../services/store-catalogue.js';

export const STORE_SUGGEST_TOOL = 'store_suggest';
export const MAX_SUGGESTIONS = 3;
export type StoreSuggestion = { id: string; kind: 'app' | 'skill'; name: string; summary: string; icon: string | null; state: 'available' | 'installed' | 'included' };

const clean = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter(w => w.length > 1);

/** The best Store apps and skills for a need, best first; items only elsewhere (a coding app's own add-ons) are left out. */
export function matchStore(items: readonly Pick<StoreEntry, 'id' | 'kind' | 'name' | 'summary' | 'description' | 'icon' | 'state' | 'category'>[], query: string, kind?: 'app' | 'skill'): StoreSuggestion[] {
  const want = [...new Set(words(query))];
  if (!want.length) return [];
  const scored = items
    .filter(x => (x.kind === 'app' || x.kind === 'skill') && (!kind || x.kind === kind) && x.state !== 'elsewhere')
    .map(x => {
      const name = new Set(words(`${x.name} ${x.id.replace(/^[a-z-]+:/, '')}`)), rest = new Set(words(`${x.summary} ${x.description} ${x.category}`));
      const score = want.reduce((n, w) => n + (name.has(w) ? 3 : 0) + (rest.has(w) ? 1 : 0), 0);
      return { x, score };
    })
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score || a.x.name.localeCompare(b.x.name));
  return scored.slice(0, MAX_SUGGESTIONS).map(({ x }) => ({ id: x.id, kind: x.kind as 'app' | 'skill', name: clean(x.name, 60), summary: clean(x.summary, 160), icon: x.icon, state: x.state as StoreSuggestion['state'] }));
}

/** "- [store:browser] Browser · app · available — Open and check web pages" (one card per line in the chat). */
export const cardLine = (s: StoreSuggestion) => `- [${s.id}] ${s.name.replace(/[·—\n]/g, ' ')} · ${s.kind} · ${s.state} — ${s.summary.replace(/\n/g, ' ')}`;

type Reader =(ownerId: string) => Promise<{ items: Parameters<typeof matchStore>[0] }>;
let reader: Reader = async (ownerId) => (await import('../services/store-catalogue.js')).readStore(ownerId);
/** Tests: read a fixed Store. */
export function setStoreReader(r: Reader | null) { reader = r ?? (async (ownerId) => (await import('../services/store-catalogue.js')).readStore(ownerId)); }

export const storeSuggestTool: Tool = {
  name: STORE_SUGGEST_TOOL,
  selfOnly: true,
  description: 'When you need a tool you do not have (a browser to check pages, a phone, a skill for a file type…), do not stop at "I can\'t": call this with what you need in a few words. It looks in the Girru Store and shows the owner the best app or skill as a card in the chat with a Get button (or Open, when it is added but turned off). Adding is always the owner\'s click. After calling it, say in one short line what it would let you do and stop; continue when the owner says it is added.',
  input_schema: {
    type: 'object',
    properties: {
      need: { type: 'string', description: 'What you need it for, in a few words, e.g. "open the site in a browser and check pages"' },
      query: { type: 'string', description: 'Optional search words, e.g. "browser"' },
      kind: { type: 'string', enum: ['app', 'skill'], description: 'Optional: only apps or only skills' },
    },
    required: ['need'],
  },
  idempotent: true,
  async execute(params, context): Promise<ToolResult> {
    const need = clean(params?.need, 200);
    if (!need) return { content: [{ type: 'text', text: 'Not shown: need is required.' }], error: 'need is required' };
    const kind = params?.kind === 'app' || params?.kind === 'skill' ? params.kind : undefined;
    let items: Parameters<typeof matchStore>[0];
    try { items = (await reader(String(context?.userId ?? ''))).items; }
    catch { return { content: [{ type: 'text', text: 'The Store could not be read now. Tell the owner what you need and that it may be in Store › Find more.' }], error: 'store_unavailable' }; }
    const found = matchStore(items, `${clean(params?.query, 120)} ${need}`, kind);
    if (!found.length) return { content: [{ type: 'text', text: `Nothing in the Girru Store matches "${need}". Tell the owner in one line what you could not do and why.` }], details: { status: 'store_suggestion', need, items: [] } };
    // The chat reads its cards from these lines (cardLine), so keep the shape.
    const lines = found.map(cardLine);
    return {
      content: [{ type: 'text', text: `The owner now sees ${found.length === 1 ? 'this card' : 'these cards'} in the chat:\n${lines.join('\n')}\nStop here with one short line; continue when the owner says it is added and on.` }],
      details: { status: 'store_suggestion', need, items: found },
    };
  },
};
