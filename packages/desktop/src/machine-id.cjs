'use strict';
/**
 * D-ACCOUNT-ONLINE (Mohamed 2026-12-14): one row per computer in the account. The computer's fixed ID comes from the
 * system's own ID (macOS IOPlatformUUID, Windows MachineGuid, Linux /etc/machine-id) and leaves this computer only as a
 * one-way hash; the account service hashes it again with the account, so it cannot link a computer across accounts.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

function systemMachineId(platform = process.platform, run = execFileSync, read = fs.readFileSync) {
  try {
    if (platform === 'darwin') {
      const out = run('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });
      return /"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]{36})"/.exec(out)?.[1] ?? null;
    }
    if (platform === 'win32') {
      // Full path and a trusted working folder: never a reg.exe planted in the current folder or on PATH.
      const system32 = require('node:path').win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
      const out = run(require('node:path').win32.join(system32, 'reg.exe'), ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, cwd: system32 });
      return /MachineGuid\s+REG_SZ\s+([0-9A-Fa-f-]{36})/.exec(out)?.[1] ?? null;
    }
    for (const file of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      try { const id = String(read(file, 'utf8')).trim(); if (/^[0-9a-f]{32}$/.test(id)) return id; } catch { /* next */ }
    }
  } catch { /* no fixed ID: the computer registers without one */ }
  return null;
}

/** 43 characters (base64url SHA-256), or null when the system gives no fixed ID. */
function machineIdHash(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  return crypto.createHash('sha256').update('girru-computer-v1\n' + raw.toLowerCase()).digest('base64url');
}

module.exports = { systemMachineId, machineIdHash };
