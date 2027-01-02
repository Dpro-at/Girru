/**
 * The Inbox contract: one list of typed threads above the friends chat. Types and limits only; the work is in
 * inbox-messages.ts. The page calls POST /api/computers/account/people with one of the actions below.
 *
 * A thread is a fixed pair: who is on the other side (`peer`) and who speaks here (`as`). Writing as an agent, or
 * to an agent, is therefore always another thread than the personal one, and a reply always comes from the same
 * identity. An agent here is a name its owner writes under by hand: no message starts, feeds or answers an agent.
 *
 *   {action:'inbox'}                                                  -> InboxList
 *   {action:'inbox-messages', threadId, before?, looking?}            -> InboxPage      (looking: on screen, so read)
 *   {action:'inbox-agents', linkId | deviceId}                        -> InboxAgents    (agents that can be written to)
 *   {action:'inbox-open', linkId | deviceId, agentId?, asAgentId?}    -> {thread: InboxThread}
 *   {action:'inbox-send', threadId, text}                             -> {message: InboxMessage}
 *   {action:'inbox-cancel', threadId, messageId}                      -> InboxCancelled (only while it is waiting)
 *   {action:'inbox-delete', threadId, messageId, mine, both}          -> {deleted: boolean}
 *   {action:'inbox-clear', threadId, confirmed: true}                 -> {cleared: true}
 *   {action:'inbox-shared', linkId}                                   -> InboxShared    (own agents, and which this friend may see)
 *   {action:'inbox-share-agent', linkId, agentId, shared, confirmed: true} -> InboxShared
 *
 * `linkId` is a friend from {action:'list'}; `deviceId` is an own computer from the account view.
 * Reading, cancelling, deleting and clearing also work while signed out. The rest needs the account.
 *
 * Errors, besides the existing account_* ones: account_inbox_thread_unavailable, account_inbox_read_only,
 * account_inbox_agent_unavailable, account_inbox_agent_not_shared, account_inbox_computer_unavailable,
 * account_inbox_not_waiting. The text rules and the full queue keep account_friends_text and account_friends_waiting_full.
 */
export const INBOX_TEXT_CHARS = 4000;
export const INBOX_SYSTEM_THREAD = 'system';

/** Named after the other side. `system` is read-only. */
export type InboxKind = 'friend' | 'friend-agent' | 'device' | 'device-agent' | 'system';
export interface InboxAgent {agentId: string; name: string}
/** Always shown together with its owner: an agent's name is chosen by that owner and proves nothing alone. */
export type InboxPeer =
  | {type: 'friend'; publicId: string; name: string; agent: InboxAgent | null}
  | {type: 'device'; deviceId: string; name: string; agent: InboxAgent | null}
  | {type: 'system'};
export type InboxState = 'waiting' | 'delivered' | 'failed' | 'received';
/**
 * Why a message still waits, as far as the last try knows. `offline`: that computer is off or did not answer.
 * `refused`: it answered no, mostly because its Girru is older and has no Inbox yet. It is tried again.
 */
export type InboxHeld = 'offline' | 'refused';
export interface InboxMessage {id: string; direction: 'out' | 'in'; text: string; state: InboxState; at: number; held?: InboxHeld}
export interface InboxThread {
  id: string;
  kind: InboxKind;
  peer: InboxPeer;
  /** Who speaks here; null is the owner personally. */
  as: InboxAgent | null;
  readOnly: boolean;
  last: {text: string; direction: 'out' | 'in'; state: InboxState; at: number} | null;
  unread: number;
}
/** Newest first. `unread` leaves the system notices out: the bell already counts them. */
export interface InboxList {threads: InboxThread[]; unread: number}
/** Oldest first; `more` goes back in as `before`. */
export interface InboxPage {messages: InboxMessage[]; more: number | null}
/** `live` false: the computer did not answer, this is what it said at `at` (null: never). */
export interface InboxAgents {agents: InboxAgent[]; live: boolean; at: number | null}
export interface InboxShared {agents: (InboxAgent & {shared: boolean})[]}
/** `mayHaveArrived`: a try was already made, so the other computer is also asked to delete its copy. */
export interface InboxCancelled {cancelled: true; mayHaveArrived: boolean}

/**
 * Between computers, over the existing end-to-end encrypted owner channel. Own approved computers use the
 * operation as it is; friends' main computers use it with `person.` in front. The sender is never read from the
 * payload: it is the computer that authenticated. An agent in `from` only ever counts as an agent of that owner.
 */
export const INBOX_SEND = 'inbox.send', INBOX_DELETE = 'inbox.delete', INBOX_AGENTS = 'inbox.agents';
export interface InboxWireSend {messageId: string; text: string; from: InboxAgent | null; to: string | null}
export interface InboxWireDelete {messageId: string}
/** `refused: 'agent'`: that agent is not there or not shared (any more); the message fails and is not tried again. */
export type InboxWireAnswer = {received: true} | {refused: 'agent'};
