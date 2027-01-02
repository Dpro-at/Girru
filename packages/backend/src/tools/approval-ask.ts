/**
 * APPROVAL-CALM-01 (CH16): the plain words of one waiting request — who wants what and what it changes, and one
 * question. Made only from the tool and its category, never from the parameters, so it can never hide or restate the
 * exact request (that stays in the request's own details). Agents and the owner's screens read the same words.
 */
export type ApprovalAsk = { summary: string; question: string };

const KNOWN: Readonly<Record<string, [string, string]>> = {
  run_command_owner: ['run a command on this computer', 'Run this command now?'],
  mac_task_start: ['use apps on this Mac for one task', 'Allow it for this task?'],
  mac_press_owner: ['press something that may not be undone', 'Press it once?'],
  girru_update_install: ['update Girru to the new version', 'Back up and update Girru now?'],
  company_invite: ['make an invite link to your company', 'Make this invite link?'],
  company_invite_cancel: ['cancel an invite link to your company', 'Cancel this invite link?'],
  team_folders: ['give other agents a folder outside the project', 'Give them this folder?'],
  chat_add_folder: ['use a folder outside this chat’s folder', 'Add this folder to the project?'],
  team_delegate: ['hand a part of the work to another agent', 'Hand this part to the other agent?'],
  telegram_send: ['send a Telegram message for you', 'Send this message?'],
  discord_send: ['send a Discord message for you', 'Send this message?'],
  slack_send: ['send a Slack message for you', 'Send this message?'],
  whatsapp_send: ['send a WhatsApp message for you', 'Send this message?'],
  storage_delete: ['delete a stored file', 'Delete this file?'],
  memory_forget: ['forget a memory for good', 'Forget this memory?'],
};
const BY_CATEGORY: Readonly<Record<string, [string, string]>> = {
  message: ['send a message for you', 'Send this message?'],
  delete: ['delete something', 'Delete it?'],
  money: ['spend or move money', 'Allow this payment once?'],
  install: ['install something on this computer', 'Install it?'],
  settings: ['change a setting', 'Change this setting?'],
  browser: ['use the browser', 'Allow this once?'],
  network: ['reach the internet', 'Allow this once?'],
};
const WHAT_IT_CHANGES: Readonly<Record<string, string>> = {
  delete: 'It cannot be undone.', money: 'It cannot be undone.', message: 'Other people will see it.',
};

/** `who` is the asking agent's name when known ("Main Agent"); "An agent" otherwise. */
export function approvalAsk(toolName: string, category: string | null, who?: string | null): ApprovalAsk {
  const plain = toolName.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '').replace(/[_-]+/g, ' ').trim();
  const [want, question] = KNOWN[toolName] ?? BY_CATEGORY[category ?? ''] ?? [`use “${plain || toolName}”`, 'Allow this once?'];
  const after = WHAT_IT_CHANGES[category ?? ''] ?? 'Nothing runs until you answer.';
  return { summary: `${who?.trim() || 'An agent'} wants to ${want}. ${after}`, question };
}
