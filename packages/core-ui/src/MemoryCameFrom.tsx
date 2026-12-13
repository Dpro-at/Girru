// Board MS (MS1): an imported memory's first "Where it appears" row: the app it came from, its file,
// and whether the file still says the same. A memory saved in Girru (by you or an agent) has no row.
import { useEffect, useState } from 'react';
import { UiIcon } from './ui-icons';
import { CodingAppTile, codingAppName } from './CodingAppTile';
import type { DiscoveryController, MemorySource } from './discovery-controller';
import { ago } from './memory-store';
import { tr } from './i18n';

/** The state line under the file (pure, for tests). */
export function cameFromLine(src: Pick<MemorySource, 'fileState' | 'checkedAt'>, now = Date.now()): string {
  if (src.fileState === 'same') { const a = src.checkedAt ? ago(src.checkedAt, now) : ''; return a ? `Same as the file · checked ${a === 'now' ? 'just now' : `${a} ago`}` : 'Same as the file'; }
  if (src.fileState === 'changed') return 'The file changed · taken on the next round';
  if (src.fileState === 'gone') return 'The file is gone · the memory stays';
  return 'Not checked on this computer yet';
}

export function MemoryCameFrom({ disc, memoryId, version }: { disc: DiscoveryController; memoryId: string; version: number }) {
  const [src, setSrc] = useState<MemorySource | null>(null);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void disc.sources([memoryId]).then(list => { if (live) setSrc(list?.find(x => x.memoryId === memoryId && x.state === 'imported') ?? null); });
    return () => { live = false; };
  }, [disc, memoryId, version, round]);
  if (!src) return null;
  const app = codingAppName(src.app);
  const update = async () => { setBusy(true); try { await disc.importIds([src.itemId]); } finally { setBusy(false); setRound(n => n + 1); } };
  return <section className="dk-where dk-came-from" aria-label={tr('memory.cameFrom')}>
    <ul className="dk-where-rows"><li data-attention={src.fileState === 'changed' || src.fileState === 'gone' || undefined}>
      {app ? <CodingAppTile app={src.app} size={16}/> : <UiIcon name="file" size={13}/>}
      <span><b>{tr('memory.cameFrom')} {app ?? tr('memory.aFile')}</b>{src.file && <small className="dk-came-file" dir="ltr" title={src.file}>{src.file}</small>}
        <small>{cameFromLine(src)}{src.fileState === 'changed' && src.itemId && <> · <button type="button" className="link-button" disabled={busy} onClick={() => void update()}>{tr('memory.updateNow')}</button></>}</small></span>
    </li></ul>
  </section>;
}
