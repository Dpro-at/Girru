/**
 * MEM-UNIFY-01 switch: every trusted Girru memory written in full into each
 * coding app's own memory (app-memory.ts). On by default since step 7 of the
 * build; GIRRU_MEM_UNIFY=0 turns it off, like the other memory switches
 * (services/memory-switches.ts).
 */
import { memorySwitchOn } from '../../services/memory-switches.js';

export const MEM_UNIFY_ENV = 'GIRRU_MEM_UNIFY';
export function memUnifyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return memorySwitchOn(MEM_UNIFY_ENV, env);
}
