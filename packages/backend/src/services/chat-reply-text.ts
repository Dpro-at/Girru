/**
 * Small text rules for chat replies: name tags, tool-call markup and the short
 * reason a reply stopped (shown with the reply instead of a bare "stopped").
 */
import { getTranslator } from '../i18n/index.js';

const t = getTranslator('en');

/** A reply without the "[Name]" tags it starts with (a copied tag would double). Secret references stay. */
export function stripLeadingTags(text: string): string {
  let at = 0;
  for (;;) {
    const m = /^\s*\[([^\]\n]{1,80})\]\s*/.exec(text.slice(at));
    if (!m || /^SECRET:/i.test(m[1])) return text.slice(at);
    at += m[0].length;
  }
}

/** How many leading characters are only the writer's own "[Name]" tags (0 when none). */
export function ownTagLength(text: string, names: readonly string[]): number {
  const wanted = new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean));
  if (!wanted.size) return 0;
  let at = 0;
  for (;;) {
    const m = /^\s*\[([^\]\n]{1,80})\]\s*/.exec(text.slice(at));
    if (!m || !wanted.has(m[1].trim().toLowerCase())) return at;
    at += m[0].length;
  }
}

const OPENERS = '(?:antml:)?(?:function_calls|invoke|parameter)';
const CLOSED_BLOCK = new RegExp(`<(${OPENERS})\\b[^>]*>[\\s\\S]*?<\\/(?:antml:)?(?:function_calls|invoke|parameter)>`, 'g');
const UNCLOSED = /<(?:antml:)?(?:function_calls|invoke)\b[\s\S]*$/;
const STRAY_TAG = /<\/?(?:antml:[A-Za-z_]+|function_calls|invoke|parameter)\b[^>]*>/g;

/** True when the text holds tool-call markup a model wrote instead of using the tool protocol. */
export function hasToolMarkup(text: string): boolean {
  return /<\/?(?:antml:[A-Za-z_]+|function_calls|invoke|parameter)\b/.test(text);
}

/** The text without any tool-call markup (whole blocks, an unfinished block at the end and stray tags). */
export function stripToolMarkup(text: string): string {
  if (!hasToolMarkup(text)) return text;
  let out = text, before;
  do { before = out; out = out.replace(CLOSED_BLOCK, ''); } while (out !== before);
  out = out.replace(UNCLOSED, '').replace(STRAY_TAG, '');
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/** The line shown when a model's tool request had to be dropped and nothing else was written. */
export const toolFormatDropped = () => t('server-chat.toolFormatDropped');

/** The coding app's name as people know it. */
export function appName(model: string): string {
  return model.includes('codex') ? 'Codex' : model.includes('gemini') ? 'Antigravity' : 'Claude Code';
}

/** "Codex isn't available on this computer, so <agent> did not answer." */
export function appUnavailableText(model: string, agent: string): string {
  return t('server-chat.appUnavailable', { app: appName(model), agent });
}

/** A short reason for a coding-app reply that ended without an answer (from its error code). */
export function codingStopText(code: string): string {
  const exit = /^cli_exit_(-?\d{1,4})$/.exec(code);
  if (exit) return t('server-chat.stoppedExit', { code: exit[1] });
  switch (code) {
    case 'cancelled': return t('server-chat.stoppedByOwner');
    case 'cli_timeout': return t('server-chat.stoppedTimeout');
    case 'cli_tool_limit': return t('server-chat.stoppedToolLimit');
    case 'cli_tool_invalid': return t('server-chat.stoppedToolInvalid');
    case 'cli_input_invalid': case 'cli_tool_result_too_large': return t('server-chat.stoppedTooLarge');
    case 'cli_missing': case 'cli_unavailable': return t('server-chat.stoppedMissing');
    case 'not_signed_in': return t('server-chat.stoppedNotSignedIn');
    case 'cli_usage_limit': case 'usage_limit': return t('server-chat.stoppedUsageLimit');
    default: return runStopText(code, false);
  }
}

/** A short reason for any reply that did not complete: stopped by the owner, or the error code. */
export function runStopText(code: string | undefined, stopped: boolean, by?: string): string {
  if (stopped && !code) return by ? t('server-chat.stoppedBy', { name: by.replace(/\s+/g, ' ').trim().slice(0, 80) }) : t('server-chat.stoppedByOwner');
  if (code === 'model_unavailable' || code === 'local_model_missing' || code === 'lmstudio_not_running') return t('server-chat.stoppedModel');
  if (code === 'usage_limit') return t('server-chat.stoppedUsageLimit');
  if (code === 'provider_no_credit') return t('server-chat.stoppedNoCredit');
  if (code === 'provider_key_refused' || code === 'provider_needs_key') return t('server-chat.stoppedKey');
  if (code === 'provider_signin_ended') return t('server-chat.stoppedSignIn');
  if (code === 'provider_vault_locked') return t('server-chat.stoppedVault');
  if (code === 'provider_busy') return t('server-chat.stoppedBusy');
  if (code === 'provider_cut') return t('server-chat.stoppedCut');
  if (code === 'provider_changed' || code === 'provider_gone' || code === 'provider_off') return t('server-chat.stoppedNotReady');
  if (code?.startsWith('provider_')) return t('server-chat.stoppedCompany');
  return t('server-chat.stoppedError', { code: String(code || 'unknown').replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 60) || 'unknown' });
}
