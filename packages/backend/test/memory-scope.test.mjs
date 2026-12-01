// MEMORY-SCOPE-01: only what is really about the person goes to About you; a project's rules, docs and tasks do not.
// Run: node --import tsx --test test/memory-scope.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { personalFact } from '../src/memory/import/local-import.ts';

const about = [
  'User Profile: Mohamed Alarade — CEO of Dpro GmbH/Flowxtra, Arabic speaker',
  'Mohamed prefers replies in simple Arabic',
  'user-from-basra-abu-al-khasib: The user is from Basra, Abu al-Khasib (Iraq)',
  "user-mohamed-workflow: Mo's role and preferred collaboration style",
  'dpro-company-context: Who the user is - DPRO GmbH, Vienna, IT services company',
];
const project = [
  'Never edit docs/design; it belongs to the design track',
  'Plugin manifest file names: use agentplayer.plugin.json',
  'Deployed story-page removal to production',
  'Backlog archive: old tasks archived in docs/archive',
  'Language rule (STRICT): every file in this folder is English',
  '### Personality definition  A personality is a working style',
  'calendar-system  # Calendar System Documentation  ## Overview Professional calendar system',
  '### WAF-V2 decision  scanner-v2 lives in girru-store',
];

test('facts about the person stay in About you', () => { for (const t of about) assert.equal(personalFact(t), true, t); });
test("a project's rules, docs, releases and tasks never go to About you", () => { for (const t of project) assert.equal(personalFact(t), false, t); });
