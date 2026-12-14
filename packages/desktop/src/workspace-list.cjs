'use strict';
/**
 * TEAM-ACCESS-01 (board ST2u, screens 5–6): the workspaces the name menu lists. The page never sees a folder path:
 * each workspace has a short id made from its folder. A company workspace holds the owner's starter file.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const idOf = dir => crypto.createHash('sha256').update('girru-workspace:' + dir).digest('hex').slice(0, 16);
function companyOf(dir) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(dir, 'team-company.json'), 'utf8'));
    if (s?.kind !== 'girru-team-company') return null;
    return { ownerName: typeof s.ownerName === 'string' && s.ownerName.trim() ? s.ownerName.trim().slice(0, 80) : null };
  } catch { return null; }
}
/** Mine first, then each company; at most 20. */
function workspaceRows(discovered, openDir) {
  const rows = (discovered ?? []).filter(r => r && r.state === 'existing' && typeof r.dir === 'string').map(r => {
    const company = companyOf(r.dir);
    return { id: idOf(r.dir), dir: r.dir, kind: company ? 'company' : 'own', name: company ? company.ownerName : (typeof r.ownerName === 'string' && r.ownerName.trim() ? r.ownerName.trim().slice(0, 80) : null), open: r.dir === openDir };
  });
  return [...rows.filter(r => r.kind === 'own'), ...rows.filter(r => r.kind === 'company')].slice(0, 20);
}
/** What the page may see. */
const forPage = rows => rows.map(({ id, kind, name, open }) => ({ id, kind, name, open }));
module.exports = { idOf, workspaceRows, forPage };
