// MEM-UNIFY-01 (board M42): Settings › Memory › Sources › Coding apps.
// The open list of coding apps Girru writes every memory to, each with a
// switch; apps can be added (one found on this computer, or another by hand).
import { tr } from './i18n';
import { Store, codeOf } from './memory-store';
import type { Requester } from './memory-store';
import { CODING_APPS_PATH, codingAppPath } from './memory-bridge-contract.js';
import type { CodingApp, FoundApp } from './memory-bridge-contract.js';

export type CodingAppsState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; busy: boolean; notice?: string; result?: string;
  unify: boolean; apps: readonly CodingApp[]; available: readonly FoundApp[];
}>;
const NOTICES: Record<string, string> = { exists: 'coding-apps.alreadyInTheList', invalid_request: 'coding-apps.checkTheFields', built_in: 'coding-apps.builtInCannotBeRemoved', not_found: 'coding-apps.notFound' };

export class CodingAppsController extends Store<CodingAppsState> {
  constructor(client: Requester) { super({ phase: 'idle', busy: false, unify: false, apps: [], available: [] }, client); }
  async load() {
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading' });
    const r = await this.read<{ unify: boolean; apps: CodingApp[]; available: FoundApp[] }>(CODING_APPS_PATH);
    if (!r) { this.publish({ phase: 'error', notice: tr('coding-apps.loadFailed') }); return; }
    this.publish({ phase: 'ready', unify: r.unify, apps: r.apps, available: r.available });
  }
  private async act(method: 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown, done?: (b: unknown) => string | undefined): Promise<boolean> {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req(method, path, body);
      if (r.status !== 200) { const c = codeOf(r as never) ?? ''; this.publish({ busy: false, notice: NOTICES[c] ? tr(NOTICES[c]) : tr('coding-apps.couldNotSave') }); return false; }
      this.publish({ busy: false, result: done?.(r.body) });
      await this.load();
      return true;
    } catch { this.publish({ busy: false, notice: tr('coding-apps.offline') }); return false; }
  }
  setOn(id: string, on: boolean) { return this.act('PUT', codingAppPath(id), { on }); }
  addKnown(id: string) { return this.act('POST', CODING_APPS_PATH, { known: id }); }
  addByHand(v: { name: string; file: string; folder?: string }) {
    return this.act('POST', CODING_APPS_PATH, { name: v.name.trim(), file: v.file.trim(), ...(v.folder?.trim() ? { folder: v.folder.trim() } : {}) });
  }
  remove(id: string) { return this.act('DELETE', codingAppPath(id)); }
  writeAgain() {
    return this.act('POST', codingAppPath('rewrite'), undefined, b => {
      const r = (b as { result: { written: number; conflicts: number } }).result;
      return r.conflicts ? tr('coding-apps.writtenWithConflicts', { conflicts: String(r.conflicts) }) : tr('coding-apps.writtenAgain');
    });
  }
}
