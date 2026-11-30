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

const I = await import(pathToFileURL(join(process.cwd(), 'src/memory/quality/intent.ts')).href);

test('the asked month: English, German, Arabic and dialect; no year means the last such month', () => {
  const now = Date.UTC(2026, 10, 30); // 30 Nov 2026
  assert.equal(I.askedMonthEnd('What was the server database in January 2026?', now), Date.UTC(2026, 1, 1) - 1);
  assert.equal(I.askedMonthEnd('Was war die Datenbank im März?', now), Date.UTC(2026, 3, 1) - 1);
  assert.equal(I.askedMonthEnd('بشباط شنو چانت خطتنا للهوستنگ؟', now), Date.UTC(2026, 2, 1) - 1);
  assert.equal(I.askedMonthEnd('in December', Date.UTC(2026, 5, 1)), Date.UTC(2026, 0, 1) - 1, 'December not reached yet: last year');
  assert.equal(I.askedMonthEnd('Which database do we use now?', now), null);
  assert.equal(I.asksTheOlderState('What was it before the switch?'), true);
});

test('a past question puts the memory true at that date first; "before the switch" puts the older first', () => {
  const old = mem('old', 'Falcon: the server database is MariaDB.', 1);
  const nw = mem('new', 'Falcon: the server database is now ClickHouse (we switched in March 2026).', 3);
  const list = [row(nw, 0.9), row(old, 0.72)];
  R.preferPastSiblings(list, 0.9, { monthEnd: Date.UTC(2026, 1, 1) - 1, older: false });
  assert.deepEqual(order(list), ['old', 'new'], 'January: the old one');
  const later = [row(nw, 0.9), row(old, 0.72)];
  R.preferPastSiblings(later, 0.9, { monthEnd: Date.UTC(2026, 4, 1) - 1, older: false });
  assert.deepEqual(order(later), ['new', 'old'], 'April: the switch had happened');
  const before = [row(nw, 0.9), row(old, 0.72)];
  R.preferPastSiblings(before, 0.9, { monthEnd: null, older: true });
  assert.deepEqual(order(before), ['old', 'new']);
  const none = [row(nw, 0.9), row(old, 0.72)];
  R.preferPastSiblings(none, 0.9, { monthEnd: null, older: false });
  assert.deepEqual(order(none), ['new', 'old'], 'not a past question: unchanged');
});

test('the replaced older memory is labelled OUTDATED for the model; a plain sibling and other topics are not', async () => {
  const list = [row(mem('plan', 'Falcon: plan to move production hosting to Frankfurt in May 2026.', 2), 0.76), row(mem('host', 'Falcon: the move to Frankfurt was cancelled; production stays on Vienna.', 4), 0.67), row(mem('tech', 'Falcon: the backend is written in Go.', 5), 0.5)];
  const outdated = R.demoteOlderSiblings(list, 0.76);
  assert.deepEqual([...outdated], ['plan']);
  const P = await import(pathToFileURL(join(process.cwd(), 'src/memory/context/pack.ts')).href);
  const line = P.evidenceLine(1, { id: 'plan', content: 'Falcon: plan to move production hosting to Frankfurt in May 2026.', createdAt: '2026-02-01' }, 'medium', 'Falcon', true);
  assert.match(line, /Status: OUTDATED \(a newer memory says this changed or was cancelled; not current\)/);
  assert.match(P.evidenceLine(2, { id: 'host', content: 'x', createdAt: '2026-04-01' }, 'medium', 'Falcon'), /Status: current/);
});

test('a dialect or Arabic cancellation pairs with its plan on three shared words; two are not enough', () => {
  for (const [plan, cancel] of [
    ['كويل: ناوين ننقل الهوستنگ لHetzner in Falkenstein بأيار 2026.', 'كويل: لغينا النقل لHetzner in Falkenstein، البرودكشن يبقى على DigitalOcean in Amsterdam.'],
    ['مشروع فالكون: خطة لنقل الاستضافة إلى فرانكفورت في أيار 2026.', 'مشروع فالكون: أُلغي النقل إلى فرانكفورت؛ الإنتاج يبقى على فيينا.'],
  ]) {
    const list = [row(mem('plan', plan, 2), 0.3), row(mem('host', cancel, 4), 0.23)];
    assert.deepEqual([...R.demoteOlderSiblings(list, 0.3)], ['plan'], cancel);
    assert.deepEqual(order(list), ['host', 'plan']);
  }
  const loose = [row(mem('a', 'Falcon: the Frankfurt office opens in May with a bigger sales team.', 2), 0.5), row(mem('b', 'Falcon: the Frankfurt trip for the client workshop was cancelled by the client.', 4), 0.4)];
  assert.equal(R.demoteOlderSiblings(loose, 0.5).size, 0, 'two shared words: not the same thing');
});
