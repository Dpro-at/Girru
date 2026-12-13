/**
 * The agent's door to the Girru Vault (VAULT-01 board V5).
 *
 * Every agent has this tool, but it does nothing without the owner: each Vault item lists the
 * agents that may use it. The agent never receives a secret here unless the owner showed that
 * one item to that agent once (request_reveal, confirmed with Touch ID or the passphrase).
 */
import type { Tool, ToolResult } from './types.js';
import { isUnlocked, listItems } from '../vault/store.js';
import { itemsForAgent, requestReveal } from '../vault/gate.js';
import { useHttp, useSsh } from '../vault/use.js';

const text = (t: string, data?: unknown): ToolResult => ({ content: [{ type: 'text', text: t }], ...(data === undefined ? {} : { data }) });
const err = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }], error: t });

export const vaultTool: Tool = {
  name: 'vault',
  description: `Use the owner's saved keys and logins from the Girru Vault without seeing them.
- list: the Vault items you may use (name, kind, host). You see only the items the owner gave you.
- use_http (itemId, url, method?, headers?, body?, purpose): Girru sends an HTTPS request to the item's own host with the key put in for you, and gives back the answer with the key hidden.
- use_ssh (itemId, command, purpose): Girru runs one command over SSH on the item's own host with the item's key.
- request_reveal (itemId, purpose): rare. Asks the owner to show you the raw value once; only when nothing else works.
If an item waits for the owner ("Asks me each time") or the Vault is locked, tell the owner and try again after they answer. Never ask the owner to paste a key into the chat.`,
  input_schema: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: ['list', 'use_http', 'use_ssh', 'request_reveal'], description: 'What to do' },
      itemId: { type: 'string', description: 'The item id from list' },
      url: { type: 'string', description: 'use_http: the full https:// address on the item host' },
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
      headers: { type: 'object', description: 'use_http: extra headers (never Authorization or Cookie)' },
      body: { type: 'string', description: 'use_http: request body (text, up to 1 MB)' },
      command: { type: 'string', description: 'use_ssh: the command to run' },
      purpose: { type: 'string', description: 'Why, in a few words; the owner sees it' },
    },
    required: ['operation'],
  },
  async execute(params, context) {
    const agentId = context?.agentId;
    if (!agentId) return err('The Vault is only for agents.');
    switch (params.operation) {
      case 'list': {
        if (!isUnlocked()) return text('The Vault is locked. Ask the owner to unlock it if you need a key.', { locked: true, items: [] });
        const items = itemsForAgent(agentId, listItems());
        return text(items.length ? items.map((i) => `- ${i.name} (${i.kind}${i.host ? `, ${i.host}` : ''}) id ${i.id}${i.mode === 'ask' ? ' — asks the owner each time' : ''}`).join('\n') : 'No Vault items are given to you.', { items });
      }
      case 'use_http': {
        const r = await useHttp(agentId, params as Parameters<typeof useHttp>[1]);
        return r.ok ? text(r.text, r.data) : err(r.message);
      }
      case 'use_ssh': {
        const r = await useSsh(agentId, params as { itemId: unknown; command: unknown; purpose?: unknown });
        return r.ok ? text(r.text) : err(r.message);
      }
      case 'request_reveal': {
        const r = requestReveal(agentId, params.itemId, params.purpose);
        // Only in the text the agent reads now (the owner chose to show it to this agent); never repeated in structured data.
        return r.ok ? text(`Shown once by the owner. Use it only for: ${String(params.purpose ?? '')}. Do not save it, repeat it or put it in a note or memory.\n${Object.entries(r.secret).map(([k, v]) => `${k}: ${v}`).join('\n')}`) : err(r.message);
      }
      default: return err('operation is list, use_http, use_ssh or request_reveal');
    }
  },
};
