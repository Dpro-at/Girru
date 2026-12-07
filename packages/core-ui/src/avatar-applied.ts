/**
 * AVATAR-MAKE-01 (AV15): the line avatar_design answers with when it put a new avatar in use
 * ("Avatar changed for <name> (agent <id>, version <id>; before: <id|none>). …"), read so the chat
 * shows the usual notice with Undo. Anything else is not a change.
 */
const LINE = /^Avatar changed for .{1,120}? \(agent ([A-Za-z0-9][A-Za-z0-9_.-]{0,127}), version (\d{13}-[a-f0-9]{8}); before: (none|\d{13}-[a-f0-9]{8})\)\./;
export function avatarApplied(output: string): { agentId: string; version: string; previous: string | null } | null {
  const m = LINE.exec(output);
  return m ? { agentId: m[1], version: m[2], previous: m[3] === 'none' ? null : m[3] } : null;
}
