/**
 * Messages with friends, kept on this computer only.
 *
 * They live in their own small file with their own key, not in the work database: so they are never part of
 * the work sync, its row history or a backup, also when the work itself is in PostgreSQL. The text is
 * encrypted in the file, and a deleted message is overwritten there, not only hidden.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import Database from 'better-sqlite3';
import {readPrivateMetadata} from '../devices/private-metadata.js';
import {dataPath} from '../config/data-root.js';

export type MessageState = 'waiting' | 'delivered' | 'failed' | 'received';
export interface FriendMessage {id: string; direction: 'out' | 'in'; text: string; state: MessageState; at: number}
export interface Scope {user: string; account: string}
interface Row {id: string; direction: 'out' | 'in'; person: string; link: string; body: Buffer | null; state: MessageState; at: number; read: number; tries: number; gone: number; n: number}

/** gone: 0 shown, 1 deleted here, 2 deleted here and the friend's copy still has to go. Only the ID of a deleted message stays, so a late copy is not shown again. */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT NOT NULL, account TEXT NOT NULL,
  id TEXT NOT NULL, direction TEXT NOT NULL CHECK (direction IN ('out','in')),
  person TEXT NOT NULL, link TEXT NOT NULL,
  body BLOB, state TEXT NOT NULL CHECK (state IN ('waiting','delivered','failed','received')),
  at INTEGER NOT NULL, read INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
  gone INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user, account, direction, person, id)
);
CREATE INDEX IF NOT EXISTS messages_person ON messages(user, account, person, n);
CREATE TABLE IF NOT EXISTS people (user TEXT NOT NULL, account TEXT NOT NULL, person TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (user, account, person));
CREATE TABLE IF NOT EXISTS notes (user TEXT NOT NULL, account TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (user, account, key));
`;

const KEPT_DELETED = 2000;

// Only the process that exclusively creates a new database may generate its key.
function reserveDatabase(file: string) {
  let fd: number;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return {fresh: false, before: fs.lstatSync(file)};
  }
  try { return {fresh: true, before: fs.fstatSync(fd)}; }
  finally { fs.closeSync(fd); }
}

function loadMessageKey(file: string, fresh: boolean): Buffer {
  try {
    const key = Buffer.from(readPrivateMetadata(file, 128).trim(), 'base64url');
    if (key.length !== 32) throw Error('account_friends_key_missing');
    return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (!fresh) throw Error('account_friends_key_missing');
    const key = randomBytes(32);
    fs.writeFileSync(file, key.toString('base64url'), {mode: 0o600, flag: 'wx'});
    return key;
  }
}

export class FriendStore {
  private db: Database.Database;
  private key: Buffer;
  constructor(folder = dataPath('friends')) {
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    const keyFile = path.join(folder, 'messages.key'), file = path.join(folder, 'messages.db');
    const {fresh, before} = reserveDatabase(file);
    if (!before.isFile() || before.nlink !== 1) throw Error('account_friends_file_invalid');
    this.key = loadMessageKey(keyFile, fresh);
    this.db = new Database(file, {fileMustExist: true});
    try {
      const after = fs.lstatSync(file);
      if (!after.isFile() || after.nlink !== 1 || after.dev !== before.dev || after.ino !== before.ino) {
        throw Error('account_friends_file_invalid');
      }
    } catch (error) {
      this.db.close();
      throw error;
    }
    // TRUNCATE and secure_delete: no old page or log keeps the text of a deleted message.
    this.db.pragma('journal_mode = TRUNCATE');
    this.db.pragma('secure_delete = ON');
    this.db.pragma('synchronous = FULL');
    this.db.exec(SCHEMA);
  }
  close() { this.db.close(); }

  private aad(s: Scope, r: Pick<Row, 'id' | 'direction' | 'person'>) { return Buffer.from(['girru-friend-message-v1', s.user, s.account, r.person, r.direction, r.id].join('\n')); }
  private seal(s: Scope, r: Pick<Row, 'id' | 'direction' | 'person'>, text: string) {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(this.aad(s, r));
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  private open(s: Scope, r: Row) {
    if (!r.body) return '';
    const d = createDecipheriv('aes-256-gcm', this.key, r.body.subarray(0, 12), {authTagLength: 16});
    d.setAAD(this.aad(s, r)); d.setAuthTag(r.body.subarray(12, 28));
    return Buffer.concat([d.update(r.body.subarray(28)), d.final()]).toString('utf8');
  }

  /** False when this message is already here (sent twice, or deleted before). */
  add(s: Scope, m: {id: string; direction: 'out' | 'in'; person: string; name: string; link: string; text: string; state: MessageState; at: number; read: boolean}) {
    return this.db.transaction(() => {
      this.name(s, m.person, m.name);
      return this.db.prepare('INSERT INTO messages(user,account,id,direction,person,link,body,state,at,read) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING')
        .run(s.user, s.account, m.id, m.direction, m.person, m.link, this.seal(s, m, m.text), m.state, m.at, m.read ? 1 : 0).changes === 1;
    })();
  }
  name(s: Scope, person: string, name: string) { this.db.prepare('INSERT INTO people(user,account,person,name) VALUES(?,?,?,?) ON CONFLICT(user,account,person) DO UPDATE SET name=excluded.name WHERE name<>excluded.name').run(s.user, s.account, person, name); }

  /** One line per friend: the last message and how many are new. */
  chats(s: Scope) {
    const rows = this.db.prepare(`SELECT m.*, p.name AS name, (SELECT COUNT(*) FROM messages u WHERE u.user=m.user AND u.account=m.account AND u.person=m.person AND u.direction='in' AND u.read=0 AND u.gone=0) AS fresh
      FROM messages m JOIN people p ON p.user=m.user AND p.account=m.account AND p.person=m.person
      WHERE m.user=? AND m.account=? AND m.gone=0 AND m.n=(SELECT MAX(x.n) FROM messages x WHERE x.user=m.user AND x.account=m.account AND x.person=m.person AND x.gone=0) ORDER BY m.n DESC LIMIT 500`).all(s.user, s.account) as (Row & {name: string; fresh: number})[];
    return rows.map(r => ({person: {publicId: r.person, name: r.name}, last: {text: this.open(s, r).replace(/\s+/g, ' ').slice(0, 120), direction: r.direction, state: r.state, at: r.at}, unread: Number(r.fresh)}));
  }
  /** The newest messages, oldest first; `before` (the last answer's `more`) reads further back. */
  messages(s: Scope, person: string, before?: number, limit = 100): {messages: FriendMessage[]; more: number | null} {
    const rows = this.db.prepare('SELECT * FROM messages WHERE user=? AND account=? AND person=? AND gone=0 AND n<? ORDER BY n DESC LIMIT ?').all(s.user, s.account, person, before ?? Number.MAX_SAFE_INTEGER, limit + 1) as Row[];
    const more = rows.length > limit;
    if (more) rows.pop();
    rows.reverse();
    return {messages: rows.map(r => ({id: r.id, direction: r.direction, text: this.open(s, r), state: r.state, at: r.at})), more: more ? rows[0].n : null};
  }
  read(s: Scope, person: string) { return this.db.prepare("UPDATE messages SET read=1 WHERE user=? AND account=? AND person=? AND direction='in' AND read=0").run(s.user, s.account, person).changes; }
  one(s: Scope, person: string, direction: 'out' | 'in', id: string) { return this.db.prepare('SELECT state,gone,tries FROM messages WHERE user=? AND account=? AND person=? AND direction=? AND id=?').get(s.user, s.account, person, direction, id) as {state: MessageState; gone: number; tries: number} | undefined; }
  private count(where: string, s: Scope, ...more: (string | number)[]) { return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE user=? AND account=? AND ${where}`).get(s.user, s.account, ...more) as {n: number}).n); }
  unread(s: Scope) { return this.count("direction='in' AND read=0 AND gone=0", s); }
  /** Received since a time, deleted ones included: for the limit per friend. */
  receivedSince(s: Scope, person: string, at: number) { return this.count("person=? AND direction='in' AND at>?", s, person, at); }
  unreadFrom(s: Scope, person: string) { return this.count("person=? AND direction='in' AND read=0 AND gone=0", s, person); }
  waiting(s: Scope, person: string) { return this.count("person=? AND direction='out' AND state='waiting' AND gone=0", s, person); }

  /** Everything still to send, in the order it was written: messages, and deletions of messages the friend may have. */
  outbox(s: Scope, person?: string) {
    return (this.db.prepare(`SELECT * FROM messages WHERE user=? AND account=? AND direction='out' AND (gone=2 OR (gone=0 AND state='waiting')) ${person === undefined ? '' : 'AND person=? '}ORDER BY n LIMIT 500`).all(s.user, s.account, ...(person === undefined ? [] : [person])) as Row[])
      .map(r => ({id: r.id, person: r.person, at: r.at, remove: r.gone === 2, text: r.gone ? '' : this.open(s, r)}));
  }
  /** Who something still has to go to. */
  outboxPeople(s: Scope) { return (this.db.prepare("SELECT DISTINCT person FROM messages WHERE user=? AND account=? AND direction='out' AND (gone=2 OR (gone=0 AND state='waiting'))").all(s.user, s.account) as {person: string}[]).map(r => r.person); }
  /** One message that will never be taken; the others are not touched. */
  failed(s: Scope, person: string, id: string) { this.db.prepare("UPDATE messages SET state='failed' WHERE user=? AND account=? AND person=? AND direction='out' AND id=? AND state='waiting' AND gone=0").run(s.user, s.account, person, id); }
  tried(s: Scope, person: string, id: string) { this.db.prepare("UPDATE messages SET tries=tries+1 WHERE user=? AND account=? AND person=? AND direction='out' AND id=?").run(s.user, s.account, person, id); }
  delivered(s: Scope, person: string, id: string) { this.db.prepare("UPDATE messages SET state='delivered' WHERE user=? AND account=? AND person=? AND direction='out' AND id=?").run(s.user, s.account, person, id); }
  /** The friend is no longer connected: nothing waits for them any more, and old deletions cannot reach them. */
  stopSending(s: Scope, person: string) {
    this.db.transaction(() => {
      this.db.prepare("UPDATE messages SET state='failed' WHERE user=? AND account=? AND person=? AND direction='out' AND state='waiting' AND gone=0").run(s.user, s.account, person);
      this.db.prepare('UPDATE messages SET gone=1 WHERE user=? AND account=? AND person=? AND gone=2').run(s.user, s.account, person);
    })();
  }
  /** What was written under an earlier friendship with the same person is not sent under this one. Deletions still go: they only take text away. */
  stopObsolete(s: Scope, person: string, link: string) {
    this.db.prepare("UPDATE messages SET state='failed' WHERE user=? AND account=? AND person=? AND direction='out' AND state='waiting' AND gone=0 AND link<>?").run(s.user, s.account, person, link);
  }
  /** Removes the text at once. `both` counts only for an own message that may have left: then the friend's copy goes too, as soon as their computer is on. */
  remove(s: Scope, person: string, direction: 'out' | 'in', id: string, both: boolean) {
    return this.db.prepare("UPDATE messages SET body=NULL,read=1,gone=CASE WHEN ? AND direction='out' AND (tries>0 OR state='delivered') THEN 2 ELSE 1 END WHERE user=? AND account=? AND person=? AND direction=? AND id=? AND gone=0").run(both ? 1 : 0, s.user, s.account, person, direction, id).changes === 1;
  }
  /** The friend's computer said their copy is gone. */
  removedThere(s: Scope, person: string, id: string) { this.db.prepare("UPDATE messages SET gone=1 WHERE user=? AND account=? AND person=? AND direction='out' AND id=? AND gone=2").run(s.user, s.account, person, id); }
  /** The friend deleted their own message. Not here yet: its ID is kept, so a late copy stays away. */
  removedByFriend(s: Scope, person: string, link: string, id: string) {
    if (this.remove(s, person, 'in', id, false)) return;
    // Only so many are kept per friend, the newest ones. Own deleted messages are not counted or taken away: a friend cannot push them out.
    this.db.prepare("DELETE FROM messages WHERE user=? AND account=? AND person=? AND direction='in' AND gone=1 AND n<=(SELECT n FROM messages WHERE user=? AND account=? AND person=? AND direction='in' AND gone=1 ORDER BY n DESC LIMIT 1 OFFSET ?)").run(s.user, s.account, person, s.user, s.account, person, KEPT_DELETED);
    this.db.prepare("INSERT INTO messages(user,account,id,direction,person,link,body,state,at,read,gone) VALUES(?,?,?,'in',?,?,NULL,'received',?,1,1) ON CONFLICT DO NOTHING").run(s.user, s.account, id, person, link, Date.now());
  }
  /** The whole chat, here only. What still waited is not sent. */
  clear(s: Scope, person: string) { this.db.prepare('UPDATE messages SET body=NULL,read=1,gone=1 WHERE user=? AND account=? AND person=? AND gone=0').run(s.user, s.account, person); }

  note(s: Scope, key: string) { return (this.db.prepare('SELECT value FROM notes WHERE user=? AND account=? AND key=?').get(s.user, s.account, key) as {value: string} | undefined)?.value ?? null; }
  setNote(s: Scope, key: string, value: string) { this.db.prepare('INSERT INTO notes(user,account,key,value) VALUES(?,?,?,?) ON CONFLICT(user,account,key) DO UPDATE SET value=excluded.value').run(s.user, s.account, key, value); }
  removeNote(s: Scope, key: string) { this.db.prepare('DELETE FROM notes WHERE user=? AND account=? AND key=?').run(s.user, s.account, key); }
  notes(s: Scope, prefix: string) { return this.db.prepare('SELECT key,value FROM notes WHERE user=? AND account=? AND substr(key,1,?)=? ORDER BY key').all(s.user, s.account, prefix.length, prefix) as {key: string; value: string}[]; }
}
