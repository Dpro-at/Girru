/**
 * QSL-01 Q7: phones that have spoken suite g2 with this computer (hybrid ECDH + ML-KEM-768 session
 * secret; the phone's identity stays P-256 in the Secure Enclave / Android Keystore). From then on a
 * g1 hello from that phone is a downgrade and is refused. Kept in <data>/phone/link-suites.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataRoot } from '../config/data-root.js';

const file = () => path.join(dataRoot(), 'phone', 'link-suites.json');
const MAX = 1024;

export function readG2Phones(): Set<string> {
  try {
    const v = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return new Set(Array.isArray(v?.g2) ? v.g2.filter((x: unknown) => typeof x === 'string' && x.length <= 128) : []);
  } catch { return new Set(); }
}

export function rememberG2Phone(id: string): void {
  const all = readG2Phones();
  if (all.has(id)) return;
  if (all.size >= MAX) throw new Error('phone_suite_lock_capacity');
  all.add(id);
  write(all);
}

/** A forgotten phone pairs again from scratch (the owner approves that pairing). */
export function forgetG2Phones(ids: readonly string[]): void {
  const all = readG2Phones();
  let changed = false;
  for (const id of ids) changed = all.delete(id) || changed;
  if (changed) write(all);
}

function write(all: Set<string>): void {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ g2: [...all].sort() }), { mode: 0o600 });
  fs.renameSync(tmp, f);
}
