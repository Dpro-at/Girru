'use strict';
// VOICE-DIALECTS-01 (Mohamed 2026-12-16): Arabic dialects for the Multilingual voice. Each dialect is a small adapter
// trained in Voice Lab on the same model; it lives in <voices>/dialects/<id>.safetensors (installed locally, never
// downloaded by this code). Only the ids below are ever turned into a path.
const fs = require('node:fs/promises'), path = require('node:path');
const DIALECTS = Object.freeze([
  { id: 'ar', language: 'ar', name: 'Standard Arabic' },
  { id: 'ar-iq', language: 'ar', name: 'Iraqi Arabic' },
  { id: 'ar-sa', language: 'ar', name: 'Saudi Arabic' },
  { id: 'ar-kw', language: 'ar', name: 'Kuwaiti Arabic' },
  { id: 'ar-ae', language: 'ar', name: 'Emirati Arabic' },
  { id: 'ar-qa', language: 'ar', name: 'Qatari Arabic' },
  { id: 'ar-om', language: 'ar', name: 'Omani Arabic' },
]);
const known = id => DIALECTS.find(d => d.id === id) || null;
/** The checked adapter file of an installed dialect, or null (unknown id, missing file, or a link out of the folder). */
async function dialectFile(directory, id) {
  if (!known(id)) return null;
  try {
    const root = await fs.realpath(path.join(directory, 'dialects'));
    const file = await fs.realpath(path.join(root, id + '.safetensors'));
    const stat = await fs.stat(file);
    return file.startsWith(root + path.sep) && stat.isFile() && stat.size > 0 && stat.size <= 64 * 1024 * 1024 ? file : null;
  } catch { return null; }
}
/** The dialects installed on this computer, in the list's order. */
async function installedDialects(directory) {
  const out = [];
  for (const d of DIALECTS) if (await dialectFile(directory, d.id)) out.push(d);
  return out;
}
module.exports = { DIALECTS, known, dialectFile, installedDialects };
