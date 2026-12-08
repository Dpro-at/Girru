// A project's added folder can be listed and read by its absolute path (the folder itself too).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readTool } from '../src/tools/core/read.ts';

const main = fs.mkdtempSync(path.join(os.tmpdir(), 'read-main-'));
const added = fs.mkdtempSync(path.join(os.tmpdir(), 'read-added-'));
fs.mkdirSync(path.join(added, 'locales'));
fs.writeFileSync(path.join(added, 'locales', 'en.json'), '{"hi":"Hello"}');
const context = { fileReadRoot: main, workspaceDir: main, extraReadRoots: [added] };
const text = (r) => r.content.map((c) => c.text ?? '').join('');

test('read lists an added folder itself and reads a file inside it', async () => {
  const list = await readTool.execute({ path: added }, context);
  assert.match(text(list), /locales/);
  const file = await readTool.execute({ path: path.join(added, 'locales', 'en.json') }, context);
  assert.match(text(file), /Hello/);
});

test('a folder that is not added stays outside', async () => {
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'read-other-'));
  const r = await readTool.execute({ path: other }, context);
  assert.match(text(r), /outside/i);
});
