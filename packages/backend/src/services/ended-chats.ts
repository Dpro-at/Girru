/**
 * Chats of tasks another computer started here whose permission to work here is over. Nothing starts in them by itself,
 * also not the reply after an approval given a moment before, until the owner writes there. Checked without a wait right
 * before a reply starts, so no start can slip past the stop.
 */
const ended = new Set<string>();
export const endChat = (conversationId: string) => { ended.add(conversationId); };
export const reopenChat = (conversationId: string) => { ended.delete(conversationId); };
export const chatEnded = (conversationId: string) => ended.has(conversationId);
