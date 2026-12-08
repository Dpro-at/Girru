import {Icon} from './icons';
import { UiIcon } from './ui-icons';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { ChatSearchController, ChatSearchState } from './chat-search';
import { HitSnippet, resultTitle } from './ChatSearch';
import { showAllLabel } from './palette-memory';
import type { PaletteMemoryController, PaletteMemoryHit, PaletteMemoryState } from './palette-memory';
import { tr, trn } from './i18n';

export type Command = { id: string; label: string; group: string; hint?: string; icon?: ReactNode; keywords?: string; detail?: ReactNode; run: () => void };
/** CHAT-PRO-02 D: the ⌘K box also searches inside the chats. */
export type PaletteSearch = { controller: ChatSearchController; onOpen: (conversationId: string, messageId: string | null) => void };
/** MemorySearchProject S1a: the ⌘K box also finds memories; Enter opens one in Memory, "Show all" opens Memory with the search. */
export type PaletteMemory = { controller: PaletteMemoryController; onOpen: (hit: PaletteMemoryHit) => void; onShowAll: (query: string) => void };

const noSearch = () => () => {};
const idleSearch = (): ChatSearchState => ({ query: '', phase: 'idle', results: [], truncated: false });
const IDLE_MEMORY: PaletteMemoryState = { query: '', phase: 'idle', hits: [], total: 0 };
const idleMemory = () => IDLE_MEMORY;
/** Hits from inside the chats the ⌘K box lists. */
export const PALETTE_HITS = 12;

/** S1a: the "Memories" rows for this query: the best three, then "Show all" when more matched. */
export function memoryRows(mem: PaletteMemoryState, query: string, memory: PaletteMemory): Command[] {
  if (mem.phase !== 'ready' || mem.query !== query.trim() || !mem.hits.length) return [];
  return [
    ...mem.hits.map(h => ({ id: `mem-${h.id}`, icon: <Icon name="database"/>, group: tr('shell.memories'), label: h.text, detail: <span className="cmdk-sub">{h.where}</span>, run: () => memory.onOpen(h) })),
    ...(mem.total > mem.hits.length ? [{ id: 'mem-all', icon: <UiIcon name="search" size={14}/>, group: tr('shell.memories'), label: showAllLabel(mem.total), detail: <span className="cmdk-sub">{tr('shell.opensMemoryWithThisSearch')}</span>, run: () => memory.onShowAll(mem.query) }] : []),
  ];
}

/** The ⌘K command box: a floating HUD at the top centre; type to filter, arrows to move, Enter to run, Esc to close. */
export function CommandPalette({ open, commands, onClose, search, memory }: { open: boolean; commands: readonly Command[]; onClose: () => void; search?: PaletteSearch; memory?: PaletteMemory }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const found = useSyncExternalStore(search ? search.controller.subscribe : noSearch, search ? search.controller.getSnapshot : idleSearch, search ? search.controller.getSnapshot : idleSearch);
  const mem = useSyncExternalStore(memory ? memory.controller.subscribe : noSearch, memory ? memory.controller.getSnapshot : idleMemory, memory ? memory.controller.getSnapshot : idleMemory);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const commandHits = commands.filter(c => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q) || c.keywords?.toLowerCase().includes(q));
    const memoryHits = memory ? memoryRows(mem, query, memory) : [];
    const matched = [...commandHits, ...memoryHits];
    if (!search || found.phase !== 'ready' || found.query !== query.trim()) return matched;
    const hits: Command[] = found.results.flatMap(r => r.hits.filter(h => h.kind !== 'title').map(h => ({
      id: `hit-${h.messageId}`, icon:<Icon name="message-circle"/>, group: tr('shell.inConversations'), label: resultTitle(r), detail: <HitSnippet hit={h}/>,
      run: () => search.onOpen(r.conversationId, h.messageId),
    }))).slice(0, PALETTE_HITS);
    return [...matched, ...hits];
  }, [commands, query, found, search, mem, memory]);
  useEffect(() => { if (open) { setQuery(''); setIndex(0); search?.controller.clear(); memory?.controller.clear(); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => { if (open) { search?.controller.setQuery(query); memory?.controller.setQuery(query); } }, [query]);
  useEffect(() => { setIndex(0); }, [query]);
  if (!open) return null;
  const run = (c: Command | undefined) => { if (!c) return; onClose(); c.run(); };
  let lastGroup = '';
  return <div className="cmdk-layer" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="cmdk" role="dialog" aria-label={tr('shell.commands')} aria-modal="true">
      <input ref={input} className="cmdk-input" aria-label={tr('shell.typeACommand')} placeholder={search || memory ? tr('shell.typeACommandAPage') : tr('shell.typeACommandOrA')} value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => Math.min(i + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); run(list[index]); }
        }}/>
      <ul className="cmdk-list" role="listbox" aria-label={tr('shell.commands')}>
        {list.map((c, i) => {
          const heading = c.group !== lastGroup ? (lastGroup = c.group) : null;
          return <li key={c.id} role="presentation">
            {heading && <p className="cmdk-group">{heading}</p>}
            <button type="button" role="option" aria-selected={i === index} className="cmdk-item" data-detail={c.detail ? true : undefined} onMouseEnter={() => setIndex(i)} onClick={() => run(c)}>
              {c.icon&&<span className="cmdk-icon" aria-hidden="true">{c.icon}</span>}{c.detail ? <span className="cmdk-hit"><span dir="auto">{c.label}</span>{c.detail}</span> : <span>{c.label}</span>}{c.hint && <kbd>{c.hint}</kbd>}
            </button>
          </li>;
        })}
        {((search && found.phase === 'searching') || (memory && mem.phase === 'searching')) && <li className="cmdk-empty" role="status">{search && found.phase === 'searching' ? tr('shell.searchingTheChats') : tr('shell.searchingMemory')}</li>}
        {list.length === 0 && found.phase !== 'searching' && mem.phase !== 'searching' && <li className="cmdk-empty">{trn('shell.nothingMatches', { query: query })}</li>}
      </ul>
    </div>
  </div>;
}
