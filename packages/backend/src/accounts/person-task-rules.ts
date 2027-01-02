/**
 * "Always allow" for a friend's tasks: one local owner and account, one friend link, one project.
 *
 * It only answers "may this task start?". The chat still asks before it changes anything and the owner
 * still sends every answer. It says nothing about messages, other friends or other projects, and it
 * stays on this computer (LOCAL_TABLES in services/online/changes.ts). The friend's name is not stored
 * with the rule; it is read from their latest task.
 */
import {createHash} from 'node:crypto';
import {all, one, run, type Step} from '../repositories/sql-steps.js';

export interface PersonTaskRule {link_id: string; person_id: string; /** Read from people_tasks; the public id when no task is left. */ person_name: string; project_id: string; project_print: string; created_at: number}
export interface ChosenProject {id: string; name: string; /** Changes with the project's folders, not with its name. */ print: string}

/** The owner's own project as it is now, or null when it is not here. */
export function* chosenProject(userId: string, projectId: string): Step<ChosenProject | null> {
  const p = yield* one<{id: string; name: string; folder: string | null; extra_folders: string | null}>('SELECT id,name,folder,extra_folders FROM chat_projects WHERE id=? AND user_id=?', projectId, userId);
  return p ? {id: p.id, name: p.name, print: createHash('sha256').update(JSON.stringify([p.id, p.folder ?? null, p.extra_folders || '[]'])).digest('hex')} : null;
}

const SELECT_RULE = `SELECT r.link_id,r.person_id,r.project_id,r.project_print,r.created_at,
  COALESCE((SELECT t.person_name FROM people_tasks t WHERE t.user_id=r.user_id AND t.account_id=r.account_id AND t.link_id=r.link_id AND t.person_id=r.person_id ORDER BY t.created_at DESC LIMIT 1),r.person_id) AS person_name
  FROM person_task_rules r`;

export function* personTaskRule(userId: string, accountId: string, linkId: string): Step<PersonTaskRule | undefined> {
  return yield* one<PersonTaskRule>(`${SELECT_RULE} WHERE r.user_id=? AND r.account_id=? AND r.link_id=?`, userId, accountId, linkId);
}

export function* personTaskRules(userId: string, accountId: string): Step<PersonTaskRule[]> {
  return yield* all<PersonTaskRule>(`${SELECT_RULE} WHERE r.user_id=? AND r.account_id=? ORDER BY r.created_at DESC LIMIT 200`, userId, accountId);
}

/** One project per friend: a new choice replaces the one before. A name passed along is not stored. */
export function* keepPersonTaskRule(userId: string, accountId: string, rule: Omit<PersonTaskRule, 'created_at' | 'person_name'> & {person_name?: string}): Step<void> {
  yield* run(`INSERT INTO person_task_rules(user_id,account_id,link_id,person_id,project_id,project_print,created_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(user_id,account_id,link_id) DO UPDATE SET person_id=excluded.person_id,project_id=excluded.project_id,project_print=excluded.project_print,created_at=excluded.created_at`,
  userId, accountId, rule.link_id, rule.person_id, rule.project_id, rule.project_print, Date.now());
}

export function* dropPersonTaskRule(userId: string, accountId: string, linkId: string): Step<boolean> {
  return (yield* run('DELETE FROM person_task_rules WHERE user_id=? AND account_id=? AND link_id=?', userId, accountId, linkId)).changes > 0;
}
