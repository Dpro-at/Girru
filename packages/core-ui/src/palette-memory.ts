// MemorySearchProject S1a (approved 2026-11-29): the ⌘K box also finds memories,
// by meaning, in any language. The query is sent after a short pause, only the
// newest answer is kept, and the box shows the best three plus "Show all".
import { Store, drawerName, oneLine } from './memory-store';
import type { Requester } from './memory-store';
import type { MemoryItem } from './agent-card-contract.js';
import { tr } from './i18n';

/** Memories the ⌘K box lists before "Show all". */
export const PALETTE_MEMORIES = 3;
/** Pause after the last key before the search is sent. */
export const MEMORY_SEARCH_DEBOUNCE_MS = 250;
/** The most memories one search asks for (the route's limit). */
const SEARCH_LIMIT = 50;

export type PaletteMemoryHit = Readonly<{ id: string; drawerId: string; text: string; where: string }>;
export type PaletteMemoryState = Readonly<{
  query: string;
  phase: 'idle' | 'searching' | 'ready' | 'error';
  hits: readonly PaletteMemoryHit[];
  /** How many memories matched (up to the search limit). */
  total: number;
}>;

const IDLE: PaletteMemoryState = Object.freeze({ query: '', phase: 'idle', hits: [], total: 0 });

/** Live check: a project drawer's key is its id (or slug); people see its name, never the id. */
export function asHit(m: MemoryItem, names: Readonly<Record<string, string>> = {}): PaletteMemoryHit {
  const drawerId = m.drawer.key ? `${m.drawer.kind}:${m.drawer.key}` : m.drawer.kind;
  const name = m.drawer.kind === 'project' && m.drawer.key ? names[m.drawer.key] : undefined;
  return { id: m.id, drawerId, text: oneLine(m.content).slice(0, 160), where: name ? drawerName(`project:${name}`) : drawerName(drawerId) };
}

/** "Show all 7 memories"; "Show all memories" when the search hit its limit. */
export function showAllLabel(total: number): string {
  return total >= SEARCH_LIMIT ? tr('palette-memory-text.showAll') : tr('palette-memory-text.showAllCount', { count: total });
}

export class PaletteMemoryController extends Store<PaletteMemoryState> {
  #ticket = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #names: Readonly<Record<string, string>> = {};
  constructor(client: Requester) { super(IDLE, client); }
  /** Project id or slug → its name (the shell's project list). */
  setProjectNames(names: Readonly<Record<string, string>>) { this.#names = names; }

  /** Two characters or more search after a pause; less clears. */
  setQuery(raw: string) {
    const query = raw.trim();
    if (this.#timer) { clearTimeout(this.#timer); this.#timer = null; }
    if (query.length < 2) { this.#ticket++; this.publish(IDLE); return; }
    if (query === this.getSnapshot().query && this.getSnapshot().phase !== 'error') return;
    this.publish({ query, phase: 'searching', hits: [], total: 0 });
    this.#timer = setTimeout(() => { this.#timer = null; void this.run(query); }, MEMORY_SEARCH_DEBOUNCE_MS);
  }

  clear() { this.setQuery(''); }

  async run(query: string) {
    const t = ++this.#ticket;
    try {
      const r = await this.req('POST', '/api/memory/search', { query: query.slice(0, 500), limit: SEARCH_LIMIT });
      if (t !== this.#ticket) return;
      if (r.status !== 200) { this.publish({ query, phase: 'error', hits: [], total: 0 }); return; }
      const found = ((r.body as { memories?: MemoryItem[] }).memories ?? []).map((m) => asHit(m, this.#names));
      this.publish({ query, phase: 'ready', hits: found.slice(0, PALETTE_MEMORIES), total: found.length });
    } catch { if (t === this.#ticket) this.publish({ query, phase: 'error', hits: [], total: 0 }); }
  }

  override dispose() { if (this.#timer) clearTimeout(this.#timer); this.#ticket++; super.dispose(); }
}
