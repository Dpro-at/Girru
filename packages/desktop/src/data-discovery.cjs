'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

/** `isolated`: a separate profile (GIRRU_PROFILE_DIR) only looks at its own folders, never an old install or a checkout's `.data`. */
function candidates({ defaultDir, home, cwd, backendDir, savedDir, explicitDir, workspaceRoot, isolated = false }) {
  const insideWorkspaces = workspaceRoot && savedDir && (() => {
    try { const relative = path.relative(fs.realpathSync(workspaceRoot), fs.realpathSync(savedDir)); return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative); } catch { return false; }
  })();
  const values = explicitDir ? [insideWorkspaces ? savedDir : null, explicitDir] : isolated ? [savedDir, defaultDir] : [savedDir, defaultDir, path.join(home, '.agent-player'), path.join(home, '.dpro')];
  if (!explicitDir && !isolated) for (const start of [cwd, backendDir]) {
    let dir = path.resolve(start);
    for (let i = 0; i < 7; i++) {
      values.push(path.join(dir, '.data'), path.join(dir, 'packages', 'backend', '.data'));
      const parent = path.dirname(dir); if (parent === dir) break; dir = parent;
    }
  }
  return [...new Set(values.filter(Boolean).map(p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } }))];
}

// Run only the SQLite driver in bundled plain Node, never import application modules.
async function probe(node, backendDir, dir) {
  const first = await probeOnce(node, backendDir, dir);
  return first.reason === 'probe_timeout' ? probeOnce(node, backendDir, dir) : first;
}

function probeOnce(node, backendDir, dir) {
  if (!fs.existsSync(path.join(dir, 'agent-player.db'))) return Promise.resolve({ dir, state: 'missing' });
  return new Promise(resolve => execFile(node, ['-e', "process.argv.splice(1, 0, 'probe-data.cjs');\n" + fs.readFileSync(path.join(__dirname, 'probe-data.cjs'), 'utf8'), backendDir, dir],
    { cwd: path.dirname(node), timeout: 30000, maxBuffer: 4096, windowsHide: true }, (error, stdout) => {
      try { const value = JSON.parse(stdout); resolve({ dir, ...value }); }
      catch { resolve({ dir, state: 'unreadable', reason: error?.killed ? 'probe_timeout' : error?.code || 'invalid_probe_response' }); }
    }));
}
/** A verified saved owner wins selection; unrelated legacy probes must not delay startup. */
async function discover(node, backendDir, dirs, savedDir, probeCandidate = probe) {
  let saved;
  if (savedDir && dirs.includes(savedDir)) {
    saved = await probeCandidate(node, backendDir, savedDir);
    if (saved.state === 'existing') return [saved];
  }
  return Promise.all(dirs.map(dir => saved && dir === savedDir ? saved : probeCandidate(node, backendDir, dir)));
}

/**
 * SIGNIN-01 (D-ONE-SIGNIN): Girru picks the workspace by itself — no welcome page, no choice to make.
 * The saved one when it still opens; else the newest workspace that has an owner (an earlier installation is
 * found by itself, also after the program was removed and installed again). Data that cannot be opened is never
 * treated as a new installation and never touched: { kind: 'unreadable' } or, for a saved folder that is gone,
 * { kind: 'missing' } — the start page then explains it and offers a new workspace beside it.
 * File › Choose Workspace… stays for switching by hand.
 */
function decide(rows, savedDir) {
  const saved = savedDir && rows.find(r => r.dir === savedDir);
  if (saved?.state === 'existing' || saved?.state === 'unconfigured') return { kind: 'existing', dir: saved.dir };
  // A saved workspace that no longer opens never silently switches to another account's workspace.
  if (savedDir) return { kind: saved?.state === 'unreadable' ? 'unreadable' : 'missing' };
  const owners = rows.filter(r => r.state === 'existing');
  if (owners.length) {
    const used = r => { const t = typeof r.lastUsed === 'string' ? Date.parse(`${r.lastUsed.replace(' ', 'T')}Z`) : NaN; return Number.isFinite(t) ? t : -Infinity; };
    return { kind: 'existing', dir: owners.reduce((best, r) => used(r) > used(best) ? r : best, owners[0]).dir };
  }
  if (rows.some(r => r.state === 'unreadable')) return { kind: 'unreadable' };
  return { kind: 'new' };
}
module.exports = { candidates, probe, decide, discover };
