// MEM-FINISH-01 (board M11): Memory › Coding apps. Claude Code, Codex, Gemini
// CLI and Antigravity read approved facts and the latest handoff of the folder
// they work in through the girru-memory server, and can only propose. Nothing
// is written to an app's config or a project's files before the owner sees
// the preview and confirms it with the preview's hash.
import { tr } from './i18n';
import { Store, codeOf } from './memory-store';
import type { Requester } from './memory-store';
import {
  BRIDGE_PATH, bridgeBackflowPath, bridgeFolderLinkUndoPath, bridgeClientPath, bridgeFilesPath, bridgeProjectPath, bridgeRegistrationPath, bridgeUndoPath,
} from './memory-bridge-contract.js';
import type { BridgeClient, BridgeEntry, BridgeStatus, FilesPreview, RegistrationPreview } from './memory-bridge-contract.js';

export type BridgePreview = { kind: 'registration'; client: BridgeClient; preview: RegistrationPreview } | { kind: 'files'; projectId: string; preview: FilesPreview };
export type BridgeState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; notice?: string; result?: string; busy: boolean;
  status: BridgeStatus | null; audit: readonly BridgeEntry[]; preview: BridgePreview | null; previewBusy: boolean; confirmUndo: BridgeClient | null;
}>;

/** Error code -> language key of the notice shown for it. */
const NOTICES: Record<string, string> = {
  preview_stale: 'memory-bridge-text.noticePreviewStale',
  conflict: 'memory-bridge-text.noticeConflict',
  config_unparsable: 'memory-bridge-text.noticeConfigUnparsable',
  markers_broken: 'memory-bridge-text.noticeMarkersBroken',
  folder_missing: 'memory-bridge-text.noticeFolderMissing',
  no_folder: 'memory-bridge-text.noticeNoFolder',
  already_undone: 'memory-bridge-text.noticeAlreadyUndone',
  backup_missing: 'memory-bridge-text.noticeBackupMissing',
  not_found: 'memory-bridge-text.noticeNotFound',
};

const noticeOf = (code: string): string | undefined => (NOTICES[code] ? tr(NOTICES[code]) : undefined);

export class MemoryBridgeController extends Store<BridgeState> {
  constructor(client: Requester) {
    super({ phase: 'idle', busy: false, status: null, audit: [], preview: null, previewBusy: false, confirmUndo: null }, client);
  }

  async load() {
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading', notice: undefined });
    const [status, audit] = await Promise.all([this.read<BridgeStatus>(BRIDGE_PATH), this.read<{ entries: BridgeEntry[] }>('/api/memory-bridge/audit?limit=20')]);
    if (!status) { this.publish({ phase: 'error', notice: tr('memory-bridge-text.loadFailed') }); return; }
    this.publish({ phase: 'ready', status, audit: audit?.entries ?? [] });
  }

  private fail(r: { status: number; body: unknown }, fallback: string) { this.publish({ busy: false, previewBusy: false, notice: noticeOf(codeOf(r as never) ?? '') ?? fallback }); }

  /** The kill switch: off refuses every call of that app at once. */
  async setEnabled(client: BridgeClient, enabled: boolean) {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('PUT', bridgeClientPath(client), { enabled });
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.switchFailed')); return; }
      this.publish({ busy: false });
      await this.load();
    } catch { this.publish({ busy: false, notice: tr('memory-bridge-text.switchOffline') }); }
  }

  /** Step 1 of 2: what Girru would add to the app's config (changes nothing). */
  async previewRegistration(client: BridgeClient) {
    this.publish({ previewBusy: true, notice: undefined, result: undefined, confirmUndo: null });
    try {
      const r = await this.req('GET', bridgeRegistrationPath(client));
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.previewFailed')); return; }
      this.publish({ previewBusy: false, preview: { kind: 'registration', client, preview: (r.body as { preview: RegistrationPreview }).preview } });
    } catch { this.publish({ previewBusy: false, notice: tr('memory-bridge-text.previewOffline') }); }
  }
  /** Step 1 of 2 for a folder: Girru's sections in AGENTS.md / CLAUDE.md / GEMINI.md. */
  async previewFiles(projectId: string) {
    this.publish({ previewBusy: true, notice: undefined, result: undefined, confirmUndo: null });
    try {
      const r = await this.req('GET', bridgeFilesPath(projectId));
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.previewFailed')); return; }
      this.publish({ previewBusy: false, preview: { kind: 'files', projectId, preview: (r.body as { preview: FilesPreview }).preview } });
    } catch { this.publish({ previewBusy: false, notice: tr('memory-bridge-text.previewOffline') }); }
  }
  cancelPreview() { this.publish({ preview: null, notice: undefined }); }

  /** Step 2 of 2: writes exactly what the preview showed (the server checks the hash). */
  async confirm() {
    const p = this.getSnapshot().preview;
    if (!p) return;
    this.publish({ previewBusy: true, notice: undefined });
    try {
      const path = p.kind === 'registration' ? bridgeRegistrationPath(p.client) : bridgeFilesPath(p.projectId);
      const r = await this.req('POST', path, { previewHash: p.preview.previewHash, confirm: true });
      if (r.status !== 200) {
        const stale = codeOf(r) === 'preview_stale';
        this.fail(r, tr('memory-bridge-text.nothingWritten'));
        if (stale) { if (p.kind === 'registration') await this.previewRegistration(p.client); else await this.previewFiles(p.projectId); this.publish({ notice: tr('memory-bridge-text.noticePreviewStale') }); }
        return;
      }
      const name = p.kind === 'registration' ? p.preview.name : this.getSnapshot().status?.projects.find(x => x.projectId === p.projectId)?.name ?? tr('memory-bridge-text.theProject');
      this.publish({ previewBusy: false, preview: null, result: p.kind === 'registration' ? tr('memory-bridge-text.registeredIn', { name }) : tr('memory-bridge-text.filesWrittenFor', { name }) });
      await this.load();
    } catch { this.publish({ previewBusy: false, notice: tr('memory-bridge-text.resultUnknown') }); }
  }

  askUndo(client: BridgeClient | null) { this.publish({ confirmUndo: client, result: undefined }); }
  /** Restores the backup (or removes only Girru's entry when the app changed its config since). */
  async undo(client: BridgeClient) {
    const id = this.getSnapshot().status?.clients.find(x => x.client === client)?.registrationId;
    if (!id) return;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', bridgeUndoPath(id));
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.undoFailed')); return; }
      const mode = (r.body as { mode: string }).mode;
      this.publish({ busy: false, confirmUndo: null, result: mode === 'restored' ? tr('memory-bridge-text.undoRestored') : tr('memory-bridge-text.undoEntryRemoved') });
      await this.load();
    } catch { this.publish({ busy: false, notice: tr('memory-bridge-text.undoOffline') }); }
  }

  /** Folder settings: stop updating the files, keep them out of Git, bring app notes back as reviews. */
  async setFolder(projectId: string, patch: { filesEnabled?: false; gitExclude?: boolean; backflowEnabled?: boolean }) {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('PATCH', bridgeProjectPath(projectId), patch);
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.folderFailed')); return; }
      this.publish({ busy: false });
      await this.load();
    } catch { this.publish({ busy: false, notice: tr('memory-bridge-text.folderOffline') }); }
  }
  /** Q-MS-1: take back a folder Girru linked to a project by itself; its own files in the folder are cleaned. */
  async undoFolderLink(projectId: string) {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('POST', bridgeFolderLinkUndoPath(projectId));
      if (r.status !== 200) { this.fail(r, 'The folder link was not taken back.'); return; }
      this.publish({ busy: false, result: 'The folder link is taken back. Girru will not link this project again.' });
      await this.load();
    } catch { this.publish({ busy: false, notice: 'The folder link was not taken back (no connection).' }); }
  }
  async backflowNow(projectId: string) {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('POST', bridgeBackflowPath(projectId));
      if (r.status !== 200) { this.fail(r, tr('memory-bridge-text.notesFailed')); return; }
      const x = (r.body as { result: { files: number; proposed: number } }).result;
      this.publish({ busy: false, result: x.proposed ? tr('memory-bridge-text.backflowProposed', { count: x.proposed, files: tr('memory-bridge-text.fileCount', { count: x.files }) }) : tr('memory-bridge-text.backflowNothingNew', { files: tr('memory-bridge-text.fileCount', { count: x.files }) }) });
      await this.load();
    } catch { this.publish({ busy: false, notice: tr('memory-bridge-text.notesOffline') }); }
  }
}

const APP: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', 'gemini-cli': 'Gemini CLI', antigravity: 'Antigravity' };
const READ: Record<string, (p: string) => string> = {
  project_brief: p => tr('memory-bridge-text.readBrief', { p }), pinned_facts: p => tr('memory-bridge-text.readPinnedFacts', { p }), latest_handoff: p => tr('memory-bridge-text.readLatestHandoff', { p }), memory_search: p => tr('memory-bridge-text.searched', { p }),
};
/** One activity line in plain words. */
export function activityText(e: BridgeEntry, projectName: (id: string) => string): string {
  const app = e.client ? APP[e.client] : 'Girru';
  const p = e.projectId ? projectName(e.projectId) : tr('memory-bridge-text.aProject');
  switch (e.action) {
    case 'mcp-read': return `${app} ${(READ[e.detail ?? ''] ?? (() => tr('memory-bridge-text.readProject', { p })))(p)}`;
    case 'mcp-propose': return tr('memory-bridge-text.actProposed', { app, p });
    case 'mcp-handoff': return tr('memory-bridge-text.actHandoff', { app, p });
    case 'session': return tr('memory-bridge-text.actSession', { app });
    case 'registered': return tr('memory-bridge-text.actRegistered', { app });
    case 'unregistered': return tr('memory-bridge-text.actUnregistered', { app });
    case 'client-on': return tr('memory-bridge-text.actClientOn', { app });
    case 'client-off': return tr('memory-bridge-text.actClientOff', { app });
    case 'files-written': return tr('memory-bridge-text.actFilesWritten', { p });
    case 'files-synced': return tr('memory-bridge-text.actFilesSynced', { p });
    case 'files-conflict': return tr('memory-bridge-text.actFilesConflict', { p });
    case 'folder-settings': return tr('memory-bridge-text.actFolderSettings', { p });
    case 'backflow': case 'backflow-run': return tr('memory-bridge-text.actBackflow', { p });
    default: return `${app}: ${e.action}`;
  }
}
