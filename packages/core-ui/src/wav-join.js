// CHAT-VOICE-01: the spoken answer arrives as one WAV per sentence group; they are joined into one
// voice message. Pure functions (tests import them).

const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

/** The format and sound bytes of one WAV (PCM or float samples), or null. */
export function readWav(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44 || text(bytes, 0, 4) !== 'RIFF' || text(bytes, 8, 4) !== 'WAVE') return null;
  let fmt = null, data = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = text(bytes, at, 4), size = u32(bytes, at + 4), body = at + 8;
    if (id === 'fmt ' && size >= 16) fmt = bytes.subarray(body, body + 16);
    if (id === 'data') { data = bytes.subarray(body, Math.min(bytes.length, body + size)); break; }
    at = body + size + (size % 2);
  }
  if (!fmt || !data) return null;
  const view = new DataView(fmt.buffer, fmt.byteOffset, 16);
  const format = view.getUint16(0, true);
  if (format !== 1 && format !== 3) return null; // PCM or float samples
  return { format, channels: view.getUint16(2, true), rate: view.getUint32(4, true), byteRate: view.getUint32(8, true), align: view.getUint16(12, true), bits: view.getUint16(14, true), data };
}

/** Joins PCM WAVs of the same format into one; null when there is nothing or the formats differ. */
export function joinWav(list) {
  const parts = list.map(readWav);
  if (!parts.length || parts.some(p => !p)) return null;
  const f = parts[0];
  if (parts.some(p => p.format !== f.format || p.channels !== f.channels || p.rate !== f.rate || p.bits !== f.bits) || !f.byteRate) return null;
  const size = parts.reduce((n, p) => n + p.data.length, 0);
  const out = new Uint8Array(44 + size), v = new DataView(out.buffer);
  const put = (at, s) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); v.setUint32(4, 36 + size, true); put(8, 'WAVE');
  put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, f.format, true); v.setUint16(22, f.channels, true);
  v.setUint32(24, f.rate, true); v.setUint32(28, f.byteRate, true); v.setUint16(32, f.align, true); v.setUint16(34, f.bits, true);
  put(36, 'data'); v.setUint32(40, size, true);
  let at = 44;
  for (const p of parts) { out.set(p.data, at); at += p.data.length; }
  return { bytes: out, seconds: size / f.byteRate };
}

/** Bars of a voice message's wave (0–1), the same for the same id. */
export function waveBars(seed, n = 36) {
  let x = 0;
  for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) % 9973;
  const out = [];
  for (let i = 0; i < n; i++) { x = (x * 37 + 11) % 97; out.push(0.25 + 0.75 * ((x % 23) / 22)); }
  return out;
}
