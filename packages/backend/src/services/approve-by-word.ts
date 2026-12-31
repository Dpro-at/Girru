/**
 * APPROVE-BY-WORD-01: the owner answers the waiting request by writing "موافق" / "approve" in the chat, like pressing
 * Allow. Only the whole message counts, only typed by the signed-in owner (the callers check it), and only for
 * requests of this chat that were already waiting. Everything else about Allow stays: exactly the stored
 * parameters run, once, with the rights checked again, and a request that needs a code still needs it.
 */
import { all, one, sql } from '../repositories/sql-steps.js';
import { ApprovalStateError, ApprovalVerificationRequiredError, approveAndRun, getApprovalDetail } from '../tools/approvals.js';
import { canAlwaysAllow, isSensitive } from '../tools/always-allow.js';
import { logAudit } from './audit-logger.js';

/** clear = names the approval; soft = a yes, never enough for what is sensitive (always-allow.ts). */
export type ApproveWord = { clear: boolean; all: boolean };
const CLEAR = new Set(['approve', 'approved', 'i approve', 'approve it', 'allow', 'allow it', 'yes approve', 'yes allow',
  'genehmigt', 'genehmigen', 'erlauben', 'erlaubt', 'ja erlauben', 'ja genehmigt', 'einverstanden', 'zustimmen',
  'موافق', 'موافقه', 'اوافق', 'انا موافق', 'وافق', 'موافق عليه', 'موافق عليها', 'اي موافق', 'نعم موافق', 'تمام موافق', 'اوكي موافق', 'اسمح', 'اسمح له', 'اسمحله', 'مسموح']);
const SOFT = new Set(['yes', 'ok', 'okay', 'yes please', 'go ahead', 'do it', 'ja', 'ja bitte', 'mach das', 'نعم', 'اي', 'ايوه', 'اوكي', 'تمام', 'نفذ', 'اي نفذ', 'نعم نفذ']);
const ALL = /(^|\s)(all|all of them|everything|alle|alles|allem|الكل|ع الكل|علي الكل|عالكل|للكل|كلها|عليها كلها|كلهم|كل شي|كلشي)$/;
const POLITE = /(^|\s)(please|bitte|رجاء|من فضلك|لو سمحت)(?=\s|$)/g;

export function approveWord(text: string): ApproveWord | null {
  // A question ("موافق؟") is not an answer.
  if (text.length > 60 || /[?؟]/.test(text)) return null;
  const words = text.toLowerCase().normalize('NFKD').replace(/[\p{M}ـ]/gu, '').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ')
    .replace(POLITE, ' ').replace(/\s+/g, ' ').trim();
  const rest = words.replace(ALL, '').trim(), every = rest !== words;
  if (CLEAR.has(words) || (every && CLEAR.has(rest))) return { clear: true, all: every };
  if (SOFT.has(words) || (every && SOFT.has(rest))) return { clear: false, all: every };
  return null;
}

type Waiting = { id: string; tool_name: string; category: string | null };
type Said = { role: string; createdAt?: string; parts?: readonly { kind: string; calls?: readonly { name: string; isError?: boolean }[] }[] | null };
const at = (x: unknown) => { const t = String(x ?? ''); return Date.parse(/T/.test(t) ? t : `${t.replace(' ', 'T')}Z`); };
/** How many of the owner's messages back a request may be for the clear word: asked, a question about it, then "approve". */
const CLEAR_BACK = 3;
/** A request younger than this can not have been read before the word was sent. */
const SEEN_MS = 2000;
/**
 * The requests this word can mean: of this chat, already waiting, and recent. A plain yes answers only the last reply;
 * the word itself also one that the owner asked about first. A reply that ends with choice buttons is answered by the
 * choice, never by a request. `said` = the chat before the owner's message.
 */
export async function waitingRequests(userId: string, sessionId: string, word: ApproveWord, said: readonly Said[]): Promise<Waiting[]> {
  const last = [...said].reverse().find((m) => m.role === 'assistant');
  if (last?.parts?.some((p) => p.kind === 'tools' && p.calls?.some((c) => c.name === 'ask_choice' && !c.isError))) return [];
  const mine = said.filter((m) => m.role === 'user');
  const from = at(mine.at(word.clear ? -Math.min(CLEAR_BACK, mine.length) : -1)?.createdAt);
  if (!Number.isFinite(from)) return [];
  const rows = await sql().read(all<Waiting & { requested_at: string }>("SELECT id, tool_name, category, requested_at FROM tool_approvals WHERE user_id = ? AND session_id = ? AND status = 'pending' ORDER BY requested_at, id LIMIT 50", userId, sessionId));
  // Stored times have whole seconds. One that arrived while the owner was writing was not seen: it keeps waiting.
  return rows.filter((r) => at(r.requested_at) >= Math.floor(from / 1000) * 1000 && at(r.requested_at) <= Date.now() - SEEN_MS);
}

/** A request whose exact text is too long to have been read in the chat is answered with its own button. */
const READABLE = 20_000;

/**
 * Answers the waiting request with the owner's word. When several wait the owner sees one at a time, so they need "all",
 * and what is sensitive is then still answered one by one.
 * Returns a note for the agent about what the word did not answer ('' = everything was answered).
 */
export async function approveByWord(userId: string, sessionId: string, word: ApproveWord, waiting: readonly Waiting[]): Promise<{ approved: number; note: string }> {
  const left: string[] = [];
  let approved = 0;
  const note = () => left.length ? `[Girru: the owner's word did not answer these waiting requests: ${left.join('; ')}. They still wait. Tell the owner in one short sentence what is needed; do not ask for them again.]` : '';
  if (!waiting.length) return { approved, note: '' };
  // Everything that waits in this chat counts, also an older one or one that just arrived: the card on screen may be that one.
  const open = Math.max(waiting.length, Number((await sql().read(one<{ n: number }>("SELECT COUNT(*) AS n FROM tool_approvals WHERE user_id = ? AND session_id = ? AND status = 'pending'", userId, sessionId)))?.n ?? 0));
  if (open > 1 && !word.all) {
    left.push(`${open} requests wait, so one word is not clear enough (the owner may write "approve all" or press Allow on each)`);
    return { approved, note: note() };
  }
  const { createAgentToolsRegistry } = await import('../tools/index.js');
  const tools = await createAgentToolsRegistry({ workspaceDir: process.cwd() });
  for (const w of waiting) {
    const detail = await getApprovalDetail(w.id).catch(() => null);
    if (!detail || detail.status !== 'pending' || detail.sessionId !== sessionId || detail.userId !== userId) continue;
    // Judged with the stored parameters: the same tool can move a department or delete it.
    const sensitive = isSensitive(w.tool_name, w.category) || !canAlwaysAllow(tools.get(w.tool_name), detail.params);
    if (open > 1 && sensitive) { left.push(`${w.tool_name} (${w.id}): sensitive, so it is answered on its own: with Allow, or with the word once it is the only one waiting`); continue; }
    // What is sensitive (also every command, connection and unknown tool) needs the word itself, not just a yes.
    if (!word.clear && sensitive) { left.push(`${w.tool_name} (${w.id}): needs the word "approve" / "موافق" or the Allow button`); continue; }
    try {
      if (detail.params === null || JSON.stringify(detail.params).length > READABLE) { left.push(`${w.tool_name} (${w.id}): too long to approve by word, the owner opens it and presses Allow`); continue; }
      // The card shows what is hidden or cut, and has its own button for it.
      if (detail.maskedFields.length) { left.push(`${w.tool_name} (${w.id}): part of it is hidden, the owner opens it and presses Allow`); continue; }
      const { record } = await approveAndRun(w.id, userId, detail.paramsHash);
      approved++;
      logAudit({ event_type: 'data.update', event_category: 'data_modification', severity: 'warning', user_id: userId, resource_type: 'tool_approval', resource_id: w.id,
        action: 'tool_approval.approve', success: record.status === 'executed', metadata: { tool: record.toolName, agentId: record.agentId, status: record.status, via: 'chat_word' } });
    } catch (error) {
      if (error instanceof ApprovalVerificationRequiredError) left.push(`${w.tool_name} (${w.id}): needs the owner's code in the request itself`);
      else if (!(error instanceof ApprovalStateError && error.status === 409)) left.push(`${w.tool_name} (${w.id}): could not be answered here, the owner presses Allow`);
    }
  }
  return { approved, note: note() };
}
