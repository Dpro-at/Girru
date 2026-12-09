/**
 * QSL-01 Q3: ask the desktop app for the install root key (IRK) kept in the OS keychain.
 *
 * Only when the app started this backend with GIRRU_SECRETS_CUSTODY=desktop (a mode flag,
 * no secret) and an IPC channel. The key travels once over that private channel; it is
 * never put in the environment, a file or a log. null = no keychain key (plain file mode,
 * or the app keeps the keychain off): bootstrapSecrets then refuses a sealed file.
 */
const TIMEOUT_MS = 20_000;

export function requestKeychainKey(): Promise<Buffer | null> {
  if (process.env.GIRRU_SECRETS_CUSTODY !== 'desktop' || !process.send || !process.connected) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (key: Buffer | null) => { clearTimeout(timer); process.off('message', onMessage); resolve(key); };
    const onMessage = (raw: unknown) => {
      const m = raw as { type?: unknown; key?: unknown };
      if (m?.type !== 'secrets-key-response') return;
      if (typeof m.key !== 'string') { done(null); return; }
      const key = Buffer.from(m.key, 'base64');
      done(key.length === 32 ? key : null);
    };
    const timer = setTimeout(() => done(null), TIMEOUT_MS);
    timer.unref?.();
    process.on('message', onMessage);
    process.send!({ type: 'secrets-key-request' });
  });
}
