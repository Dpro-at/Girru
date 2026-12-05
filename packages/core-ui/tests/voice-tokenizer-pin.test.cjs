'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// A pinned install stores the speech tokenizer by commit only; offline loading must ask for that
// commit, never "main", or the multilingual voice fails right after a fresh download.
const TOKENIZER = 'e0c9886f0e1c35ae85b1f27277416fb19fc72bec';
for (const worker of ['scripts/chat-voice-worker.py', 'scripts/voice-engine/voice-worker.py']) {
  test(`${worker} loads the speech tokenizer at its pinned commit`, () => {
    const source = fs.readFileSync(path.join(__dirname, '..', worker), 'utf8');
    assert.match(source, new RegExp(`"mlx-community/S3TokenizerV2", "${TOKENIZER}"`));
    assert.match(source, /huggingface_hub\.snapshot_download = pinned/);
    assert.match(source, /kwargs\["revision"\] = S3_MODEL\[1\]/);
  });
}

test('the multilingual voice worker pins the tokenizer before loading the model', () => {
  const source = fs.readFileSync(path.join(__dirname, '../scripts/voice-engine/voice-worker.py'), 'utf8');
  assert.ok(source.indexOf('pin_tokenizer()') < source.indexOf('model = load_model(folder)'));
  const chat = fs.readFileSync(path.join(__dirname, '../scripts/chat-voice-worker.py'), 'utf8');
  assert.ok(chat.indexOf('huggingface_hub.snapshot_download = pinned') < chat.indexOf('model = load_model(folder)'));
});
