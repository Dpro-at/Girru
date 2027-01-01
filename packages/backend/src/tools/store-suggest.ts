/**
 * STORE-SUGGEST-01 (M44 live finding): an agent that lacks a tool (a browser, a phone, a skill) said
 * "I can't" and stopped. Now it looks in the Girru Store and puts the app or skill in the chat as a card;
 * the owner presses Get there. The tool only reads the Store: adding still happens in the Store window,
 * which shows what the item asks for (the owner gate is unchanged). Self-only, no grant, like ask_choice.
 * CHAT-STORE-01 (Mohamed 2026-12-13): also when the owner asks for an app or skill, for MCP servers and
 * specialties too; the card installs in the chat after the owner's press, through the Store's own route.
 */
import type { Tool, ToolResult } from './types.js';
import type { StoreEntry } from '../services/store-catalogue.js';

export const STORE_SUGGEST_TOOL = 'store_suggest';
export const MAX_SUGGESTIONS = 3;
export type SuggestKind = 'app' | 'skill' | 'mcp' | 'specialty';
export const SUGGEST_KINDS: readonly SuggestKind[] = ['app', 'skill', 'mcp', 'specialty'];
export type StoreSuggestion = { id: string; kind: SuggestKind; name: string; summary: string; icon: string | null; state: 'available' | 'installed' | 'included' };

const clean = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter(w => w.length > 1);

/** Words that say nothing about what an item does; with them any item could match any sentence. */
const PLAIN = new Set('a an and any are as at be by can do for from get have help i in into is it its me my need needs new of on or our so some that the their them then these this to use used using want when which will with you your agent agents app apps girru skill skills tool tools في من الى إلى على عن مع أو او هذا هذه التي الذي'.split(' '));

/** The best Store apps and skills for a need, best first, without those that fit far less than the best one; items only elsewhere (a coding app's own add-ons) are left out. */
export function matchStore(items: readonly Pick<StoreEntry, 'id' | 'kind' | 'name' | 'summary' | 'description' | 'icon' | 'state' | 'category'>[], query: string, kind?: SuggestKind): StoreSuggestion[] {
  const all = [...new Set(words(query))], telling = all.filter(w => !PLAIN.has(w)), want = telling.length ? telling : all;
  if (!want.length) return [];
  const scored = items
    .filter(x => (SUGGEST_KINDS as readonly string[]).includes(x.kind) && (!kind || x.kind === kind) && x.state !== 'elsewhere')
    .map(x => {
      const name = new Set(words(`${x.name} ${x.id.replace(/^[a-z-]+:/, '')}`)), rest = new Set(words(`${x.summary} ${x.description} ${x.category}`));
      const score = want.reduce((n, w) => n + (name.has(w) ? 3 : 0) + (rest.has(w) ? 1 : 0), 0);
      return { x, score };
    })
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score || a.x.name.localeCompare(b.x.name));
  const enough = (scored[0]?.score ?? 0) / 2;
  return scored.filter(s => s.score >= enough).slice(0, MAX_SUGGESTIONS).map(({ x }) => ({ id: x.id, kind: x.kind as SuggestKind, name: clean(x.name, 60), summary: clean(x.summary, 160), icon: x.icon, state: x.state as StoreSuggestion['state'] }));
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
  description: 'Search the Girru Store (apps, skills, MCP servers, specialties). Use it when the owner asks for an app, a skill or a tool, or when you need one you do not have (a browser to check pages, a skill for a file type…) instead of stopping at "I can\'t". It shows the best matches (at most 3) as a card in the chat; each has an Install button that shows the owner what the item may do and installs it after the owner\'s press. You never install anything yourself. After calling it, say in one short line which one fits best and stop; continue when the owner says it is installed.',
  input_schema: {
    type: 'object',
    properties: {
      need: { type: 'string', description: 'What you need it for, in a few words, e.g. "open the site in a browser and check pages"' },
      query: { type: 'string', description: 'Optional search words, e.g. "browser"' },
      kind: { type: 'string', enum: ['app', 'skill', 'mcp', 'specialty'], description: 'Optional: only this kind (app, skill, MCP server, specialty)' },
    },
    required: ['need'],
  },
  idempotent: true,
  async execute(params, context): Promise<ToolResult> {
    const need = clean(params?.need, 200);
    if (!need) return { content: [{ type: 'text', text: 'Not shown: need is required.' }], error: 'need is required' };
    const kind = (SUGGEST_KINDS as readonly unknown[]).includes(params?.kind) ? params.kind as SuggestKind : undefined;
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
