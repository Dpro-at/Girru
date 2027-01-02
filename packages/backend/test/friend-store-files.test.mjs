import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FriendStore } from '../src/accounts/friend-store.ts';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'friends-files-'));

test('a second open preserves the private database and decrypts existing messages', () => {
  const dir = folder(), scope = {user: 'owner', account: 'local'};
  const first = new FriendStore(dir);
  try {
    first.add(scope, {id: 'one', direction: 'in', person: 'p', name: 'Friend', link: 'l', text: 'hello', state: 'received', at: 1, read: false});
  } finally { first.close(); }
  const second = new FriendStore(dir);
  try { assert.equal(second.messages(scope, 'p').messages[0].text, 'hello'); }
  finally { second.close(); }
});

test('an existing database without a key never gets a replacement', () => {
  const dir = folder(), file = path.join(dir, 'messages.db');
  fs.writeFileSync(file, 'preserve');
  assert.throws(() => new FriendStore(dir), /account_friends_key_missing/);
  assert.equal(fs.existsSync(path.join(dir, 'messages.key')), false);
  assert.equal(fs.readFileSync(file, 'utf8'), 'preserve');
});

test('linked files are rejected before use', {skip: process.platform === 'win32'}, () => {
  for (const name of ['messages.db', 'messages.key']) {
    const dir = folder(), other = path.join(dir, 'other');
    fs.writeFileSync(other, 'unchanged', {mode: 0o600});
    fs.symlinkSync(other, path.join(dir, name));
    assert.throws(() => new FriendStore(dir), /ELOOP|account_friends_file_invalid|private_metadata/);
    assert.equal(fs.readFileSync(other, 'utf8'), 'unchanged');
  }
});
