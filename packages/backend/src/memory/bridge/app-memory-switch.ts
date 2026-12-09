/**
 * MEM-UNIFY-01 switch: every Girru memory written in full into each coding
 * app's own memory (app-memory.ts). Off until the Memory and Settings screens
 * show it; GIRRU_MEM_UNIFY=1 turns it on.
 */
export const MEM_UNIFY_ENV = 'GIRRU_MEM_UNIFY';
export function memUnifyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|yes|on)$/i.test(String(env[MEM_UNIFY_ENV] ?? ''));
}
