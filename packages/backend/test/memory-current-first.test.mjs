// Memory Phase 4 (current first): a newer memory that says the value changed ("is now",
// "was cancelled", Arabic / German / dialect words) always ranks above the older plain statement
// of the same thing, even when they share few words; an explanation of the change ("why we moved")
// never pushes down the memory that itself says it changed. Pure ranking; no database.
// Run: node --import tsx --test test/memory-current-first.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const R = await import(pathToFileURL(join(process.cwd(), 'src/memory/quality/recall.ts')).href);
const drawer = { kind: 'project', key: 'falcon' };
const mem = (id, content, at) => ({ id, content, drawer, createdAt: `2026-0${at}-01T10:00:00Z` });
const row = (m, score, base = score) => ({ c: { m, base, why: 'search' }, score, confidence: 0.6 });
const order = (list) => list.slice().sort((a, b) => b.score - a.score).map((x) => x.c.m.id);

test('the newer "is now" memory ranks above the older plain statement, though they share few words', () => {
  const list = [row(mem('old', 'Falcon: the server database is MariaDB.', 1), 0.9), row(mem('new', 'Falcon: the server database is now ClickHouse (we switched in March 2026).', 3), 0.8)];
  R.demoteOlderSiblings(list, 0.9);
  assert.deepEqual(order(list), ['new', 'old']);
});

test('a cancelled plan ranks below the memory that cancels it (English and German)', () => {
  for (const [plan, cancel] of [
    ['Falcon: plan to move production hosting to Frankfurt in May 2026.', 'Falcon: the move to Frankfurt was cancelled; production stays on Vienna.'],
    ['Falcon: Plan, das Hosting im Mai 2026 nach Frankfurt zu verlegen.', 'Falcon: Der Umzug nach Frankfurt wurde abgesagt; das Hosting bleibt in Wien.'],
  ]) {
    const list = [row(mem('plan', plan, 2), 0.76), row(mem('host', cancel, 4), 0.67)];
    R.demoteOlderSiblings(list, 0.76);
    assert.deepEqual(order(list), ['host', 'plan'], cancel);
  }
});

test('an explanation of the change never pushes down the memory that says it changed; other topics are untouched', () => {
  const list = [
    row(mem('serverdb', 'Falcon: the server database is now ClickHouse (we switched in March 2026).', 3), 0.84),
    row(mem('reason', 'Why Falcon moved its server database from MariaDB to ClickHouse: the monthly reports needed window functions.', 5), 0.6),
    row(mem('tech', 'Falcon: the backend is written in Go.', 6), 0.5),
  ];
  R.demoteOlderSiblings(list, 0.84);
  assert.deepEqual(order(list), ['serverdb', 'reason', 'tech']);
  assert.equal(list[0].score, 0.84, 'not demoted');
  assert.equal(R.saysItChanged('داتابيس السيرفر هسه ClickHouse'), true);
  assert.equal(R.saysItChanged('the server database is MariaDB'), false);
});
