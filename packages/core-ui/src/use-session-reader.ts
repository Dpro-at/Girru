import { useEffect, useState, useSyncExternalStore } from 'react';
import { LocalImportController } from './local-import';
import type { SessionClient } from './session';

export type ReaderScope = { client: SessionClient; epoch: number; reader: LocalImportController };
/** The reader, only while it belongs to this connection and this sign-in; anything older is never drawn, not even once. */
export const scopedReader = (made: ReaderScope | null, client: SessionClient, epoch: number, on = true): LocalImportController | null => on && made?.client === client && made.epoch === epoch ? made.reader : null;

/**
 * Reads the conversations of the coding apps on this computer for the person signed in now. Made and closed by one
 * effect: another sign-in or connection closes it (a late answer is dropped), and React's dev double-mount never
 * leaves a closed one on screen.
 */
export function useSessionReader(client: SessionClient, on = true): LocalImportController | null {
  const epoch = useSyncExternalStore(client.subscribe, () => client.getSnapshot().epoch, () => client.getSnapshot().epoch), [made, setMade] = useState<ReaderScope | null>(null);
  useEffect(() => { if (!on) return; const reader = new LocalImportController(client); setMade({ client, epoch, reader }); return () => { reader.dispose(); setMade(null); }; }, [client, epoch, on]);
  return scopedReader(made, client, epoch, on);
}
