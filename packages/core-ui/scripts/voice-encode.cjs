'use strict';
// CHAT-VOICE-01: a spoken answer leaves as a voice note on Telegram and WhatsApp, which take
// OGG/Opus (not WAV). The voice engines' own Python (already on this computer) writes it with
// soundfile; nothing is downloaded or installed here.
const fs = require('node:fs/promises'), sync = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn } = require('node:child_process');
const catalogue = require('./portable-voice-models.json');

const MAX_WAV = 6 * 1024 * 1024; // the longest spoken answer (see spoken-answer.ts)
const MAX_OGG = 6 * 1024 * 1024;
// Opus works at 8, 12, 16, 24 or 48 kHz; other rates are resampled first (one channel).
const SCRIPT = [
  'import sys, numpy as np, soundfile as sf',
  "data, rate = sf.read(sys.argv[1], dtype='float32', always_2d=True)",
  'data = data.mean(axis=1)',
  'if rate not in (8000, 12000, 16000, 24000, 48000):',
  '    target = 48000 if rate > 24000 else 24000 if rate > 16000 else 16000',
  '    n = max(1, int(round(len(data) * target / rate)))',
  "    data = np.interp(np.linspace(0, len(data) - 1, n), np.arange(len(data)), data).astype('float32'); rate = target",
  "sf.write(sys.argv[2], data, rate, format='OGG', subtype='OPUS')",
].join('\n');

/** Python executables that come with the installed voice engines (never one from a request). */
function enginePythons(env = process.env) {
  const list = [];
  try { const p = require('./voice-runtime.cjs').voicePython(env); if (p) list.push(p); } catch { /* no main engine */ }
  const root = path.resolve(env.DPRO_PORTABLE_VOICES || path.join(os.homedir(), '.genvr/portable-voices'));
  for (const m of catalogue) list.push(path.join(root, m.id, 'runtime', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'));
  return [...new Set(list)].filter(p => path.isAbsolute(p) && sync.existsSync(p));
}

function createVoiceEncoder({ env = process.env, pythons = () => enginePythons(env), spawnWorker = spawn } = {}) {
  let busy = false;
  const run = (python, args) => new Promise((resolve, reject) => {
    const child = spawnWorker(python, ['-I', '-c', SCRIPT, ...args], { env: { PATH: env.PATH || '', SYSTEMROOT: env.SYSTEMROOT || '' }, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('timeout')); }, 60000);
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error('encode')); });
  });
  /** WAV bytes → an OGG/Opus voice note, or throws `voice_unavailable` / `voice_busy` / `voice_failed`. */
  async function encode(wav) {
    if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.length > MAX_WAV || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') throw Object.assign(Error('invalid_input'), { code: 'invalid_input' });
    const list = pythons();
    if (!list.length) throw Object.assign(Error('voice_unavailable'), { code: 'voice_unavailable' });
    if (busy) throw Object.assign(Error('voice_busy'), { code: 'voice_busy' });
    busy = true;
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-voice-note-'));
    try {
      const input = path.join(temp, 'answer.wav'), output = path.join(temp, 'answer.ogg');
      await fs.writeFile(input, wav, { mode: 0o600 });
      for (const python of list) {
        try {
          await run(python, [input, output]);
          const data = await fs.readFile(output);
          if (data.length > 0 && data.length <= MAX_OGG && data.toString('latin1', 0, 4) === 'OggS') return { data, type: 'audio/ogg' };
        } catch { /* try the next engine's Python */ }
      }
      throw Object.assign(Error('voice_failed'), { code: 'voice_failed' });
    } finally { busy = false; await fs.rm(temp, { recursive: true, force: true }).catch(() => {}); }
  }
  return { encode };
}
module.exports = { createVoiceEncoder, enginePythons, MAX_WAV };
