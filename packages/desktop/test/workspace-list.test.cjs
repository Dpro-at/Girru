'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { workspaceRows, forPage, idOf } = require('../src/workspace-list.cjs');

test('the name menu lists my workspace first, then each company, without folder paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-list-'));
  try {
    const mine = path.join(root, 'a'), co = path.join(root, 'b'), broken = path.join(root, 'c');
    for (const d of [mine, co, broken]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(co, 'team-company.json'), JSON.stringify({ v: 1, kind: 'girru-team-company', ownerName: 'Mohamed' }));
    const rows = workspaceRows([{ dir: co, state: 'existing' }, { dir: mine, state: 'existing', ownerName: 'Sara' }, { dir: broken, state: 'unreadable' }], mine);
    assert.deepEqual(forPage(rows), [
      { id: idOf(mine), kind: 'own', name: 'Sara', open: true },
      { id: idOf(co), kind: 'company', name: 'Mohamed', open: false },
    ]);
    assert.ok(!JSON.stringify(forPage(rows)).includes(root), 'no paths reach the page');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
