// QSL-01 plan section 7: memory encryption benchmark (synthetic data only, no network).
// Not part of the normal test run. Run: node --import tsx test/bench/memory-envelope.bench.mjs
import { randomBytes } from 'node:crypto';
import { sealMemoryText, openMemoryText, createMemoryDataKey, unlockMemoryDataKey } from '../../src/memory/encryption/envelope.ts';
import { encryptMemoryRow, decryptMemoryRow, memoryRowSurfaceManifest } from '../../src/memory/encryption/row-codec.ts';

const key = randomBytes(32), master = randomBytes(32), keyId = 'bench-key';
const ctx = { ownerId: 'bench-owner', memberId: 'bench-member', recordId: 'bench-record', field: 'content' };
const scope = { ownerId: 'bench-owner', memberId: 'bench-member' };
const time = (n, fn) => { for (let i = 0; i < Math.min(n, 20); i++) fn(); const s = process.hrtime.bigint(); for (let i = 0; i < n; i++) fn(); return Number(process.hrtime.bigint() - s) / 1e6 / n; };
const fmt = (ms) => ms < 1 ? `${(ms * 1000).toFixed(1)} µs` : `${ms.toFixed(2)} ms`;

const kb = 'x'.repeat(1024), mb = 'y'.repeat(1024 * 1024);
const s1 = sealMemoryText(kb, key, keyId, ctx), s2 = sealMemoryText(mb, key, keyId, ctx);
const wrapped = createMemoryDataKey(master, 'bench-owner', 'bench-member');
const s = memoryRowSurfaceManifest().find((x) => x.table === 'memories');
const memRow = Object.fromEntries([[s.owner, scope.ownerId], [s.id, 'bench-row'], ...s.bound.map((f) => [f, null]), ...s.text.map((f) => [f, f === 'content' ? 'A short synthetic memory about a project decision. '.repeat(8) : null]), ...s.binary.map((f) => [f, Buffer.from([0, 1, 2, 3])])]);
const encRow = encryptMemoryRow('memories', memRow, scope, key, keyId);

const results = {
  'seal 1 KB': fmt(time(5000, () => sealMemoryText(kb, key, keyId, ctx))),
  'open 1 KB': fmt(time(5000, () => openMemoryText(s1, key, keyId, ctx))),
  'seal 1 MB': fmt(time(40, () => sealMemoryText(mb, key, keyId, ctx))),
  'open 1 MB': fmt(time(40, () => openMemoryText(s2, key, keyId, ctx))),
  'data key create': fmt(time(2000, () => createMemoryDataKey(master, 'bench-owner', 'bench-member'))),
  'data key unlock': fmt(time(2000, () => unlockMemoryDataKey(wrapped, master, 'bench-owner', 'bench-member').fill(0))),
  'memory row encrypt': fmt(time(2000, () => encryptMemoryRow('memories', memRow, scope, key, keyId))),
  'memory row decrypt': fmt(time(2000, () => decryptMemoryRow('memories', encRow, scope, key, keyId))),
  '10k memory rows decrypt': fmt(time(3, () => { for (let i = 0; i < 10000; i++) decryptMemoryRow('memories', encRow, scope, key, keyId); })),
  'stored size 1 KB': `${s1.length} chars`,
  'stored size 1 MB': `${(s2.length / 1048576).toFixed(3)} MiB`,
  'format': s1.startsWith('gq1:') ? 'gq1' : 'older JSON',
};
for (const [k, v] of Object.entries(results)) console.log(`${k.padEnd(24)} ${v}`);
console.log(`node ${process.version} ${process.platform}/${process.arch}`);
