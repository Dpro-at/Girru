/**
 * The owner writes "stop" in a chat: from then on nothing starts or writes there by itself, also after a restart,
 * until the owner writes again. Reminders the owner set for a time still come.
 */
import { q } from '../repositories/sql-steps.js';

const STOP = new Set(['stop', 'stop now', 'stop it', 'stop everything', 'pause', 'halt', 'be quiet',
  'stopp', 'stoppen', 'anhalten', 'hor auf', 'aufhoren', 'sei still',
  'توقف', 'توقفي', 'اوقف', 'وقف', 'قف', 'اسكت', 'كافي', 'كفي', 'توقف الان', 'توقف هسه', 'وقف الان', 'وقف هسه', 'اوقف كل شيء', 'وقف كل شيء', 'وقف كل شي']);
const POLITE = /(^|\s)(please|bitte|رجاء|من فضلك|لو سمحت)(?=\s|$)/g;
/** Only when the whole message says it: "stop the music" is a task, not this. */
export function isStopMessage(text: string): boolean {
  if (text.length > 60) return false;
  const words = text.toLowerCase().normalize('NFKD').replace(/[\p{M}ـ]/gu, '').replace(/ى/g, 'ي').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return STOP.has(words.replace(POLITE, ' ').replace(/\s+/g, ' ').trim());
}
export async function setChatQuiet(conversationId: string, quiet: boolean): Promise<void> {
  await q.run('UPDATE chat_sessions SET quiet = ? WHERE id = ? AND quiet <> ?', quiet ? 1 : 0, conversationId, quiet ? 1 : 0);
}
export async function isChatQuiet(conversationId: string): Promise<boolean> {
  return !!Number((await q.one<{ quiet: number }>('SELECT quiet FROM chat_sessions WHERE id = ?', conversationId))?.quiet ?? 0);
}
