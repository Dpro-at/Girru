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

/**
 * A voice message small enough to keep (VOICE-LONG-01, Mohamed 2026-12-16: longer spoken answers were not sent).
 * Under maxBytes it is returned as it is; over it, the speech becomes 16 kHz 16-bit mono (32 kB a second, so the
 * 3-minute cap fits in 6 MB), still clear for a voice. PCM 8/16/24/32-bit or float input; null when unreadable.
 */
export function fitWav(bytes, maxBytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  if (bytes.length <= maxBytes) return bytes;
  const w = readWav(bytes);
  if (!w || !w.channels || !w.rate || !w.bits) return null;
  const step = w.bits / 8, frame = step * w.channels, frames = Math.floor(w.data.length / frame);
  const v = new DataView(w.data.buffer, w.data.byteOffset, w.data.length);
  const sample = (i, c) => {
    const at = i * frame + c * step;
    if (w.format === 3) return w.bits === 64 ? v.getFloat64(at, true) : v.getFloat32(at, true);
    if (w.bits === 8) return (v.getUint8(at) - 128) / 128;
    if (w.bits === 16) return v.getInt16(at, true) / 32768;
    if (w.bits === 24) return ((v.getUint8(at) | (v.getUint8(at + 1) << 8) | (v.getInt8(at + 2) << 16))) / 8388608;
    return v.getInt32(at, true) / 2147483648;
  };
  const mono = i => { let sum = 0; for (let c = 0; c < w.channels; c++) sum += sample(i, c); return sum / w.channels; };
  const rate = Math.min(16000, w.rate), n = Math.floor(frames * rate / w.rate);
  const out = new Uint8Array(44 + n * 2), o = new DataView(out.buffer);
  const put = (at, s) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); o.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); o.setUint32(16, 16, true);
  o.setUint16(20, 1, true); o.setUint16(22, 1, true); o.setUint32(24, rate, true); o.setUint32(28, rate * 2, true); o.setUint16(32, 2, true); o.setUint16(34, 16, true);
  put(36, 'data'); o.setUint32(40, n * 2, true);
  // Each output sample averages the input samples it covers (a simple low-pass, so no harsh aliasing).
  const ratio = w.rate / rate;
  for (let k = 0; k < n; k++) {
    const from = Math.floor(k * ratio), to = Math.max(from + 1, Math.min(frames, Math.floor((k + 1) * ratio)));
    let sum = 0; for (let i = from; i < to; i++) sum += mono(i);
    o.setInt16(44 + k * 2, Math.max(-32768, Math.min(32767, Math.round(sum / (to - from) * 32767))), true);
  }
  return out;
}

/** Bars of a voice message's wave (0–1), the same for the same id. */
export function waveBars(seed, n = 36) {
  let x = 0;
  for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) % 9973;
  const out = [];
  for (let i = 0; i < n; i++) { x = (x * 37 + 11) % 97; out.push(0.25 + 0.75 * ((x % 23) / 22)); }
  return out;
}
