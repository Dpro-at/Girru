/**
 * Our own small ZIP reader for the Downloads centre (stored and deflate only).
 * Names are made safe by `safeEntryPath`; anything else is skipped.
 */
import { inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  size: number;
  read(): Buffer;
}

export function unzipEntries(zip: Buffer): ZipEntry[] {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This download is not a ZIP file.');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) throw new Error('This ZIP file is damaged.');
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30);
    const comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    at += 46 + nameLength + extra + comment;
    if (name.endsWith('/')) continue;
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw new Error('This ZIP file is damaged.');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + packed > zip.length) throw new Error('This ZIP file is damaged.');
    const body = zip.subarray(start, start + packed);
    if (method !== 0 && method !== 8) throw new Error(`A file in this ZIP uses a packing we do not read (${name}).`);
    out.push({
      name,
      size,
      read: () => {
        const data = method === 8 ? inflateRawSync(body, { maxOutputLength: Math.max(1, size) }) : Buffer.from(body);
        if (data.length !== size) throw new Error('This ZIP file is damaged.');
        return data;
      },
    });
  }
  return out;
}

/** A safe relative path inside a download, or null (hidden files, `..`, __MACOSX are skipped). */
export function safeEntryPath(name: string): string | null {
  const parts = name.split(/[\\/]+/).filter(Boolean);
  if (!parts.length || parts.some(part => part === '..' || part === '.' || part.startsWith('.') || part === '__MACOSX')) return null;
  const path = parts.map(part => part.replace(/[^A-Za-z0-9 ._()+-]/g, '_').slice(0, 100)).join('/');
  return path.length <= 240 ? path : null;
}
