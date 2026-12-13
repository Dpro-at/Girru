// M44 live finding: a reply that says it wrote files with no file-writing tool call keeps a notice.
// Run: node --import tsx --test test/claim-check.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
const { unbackedFileClaims, unbackedClaimText } = await import('../src/services/claim-check.ts');

const tools = (...calls) => [{ kind: 'tools', step: 1, calls: calls.map(([name, isError], i) => ({ id: `c${i}`, name, input: '{}', ...(isError ? { isError: true } : {}) })) }];
const WREN = "I've created `styles.css` with flour white (`#FAF7F2`) background, crust brown header. Next step: build `index.html` with hero photo placeholder.";

test('the live case: "I\'ve created styles.css" with only reads is caught; the next step is not a claim', () => {
  assert.deepEqual(unbackedFileClaims(WREN, tools(['read'], ['team_results'])), ['styles.css']);
  assert.match(unbackedClaimText(['styles.css']), /no file was written in this turn/);
});

test('a successful write, edit or command backs the claim', () => {
  for (const name of ['write', 'edit', 'run_command', 'execute_code']) assert.deepEqual(unbackedFileClaims(WREN, tools([name])), [], name);
});

test('a failed write does not back it', () => {
  assert.deepEqual(unbackedFileClaims(WREN, tools(['write', true])), ['styles.css']);
});

test('reports and plans are not claims', () => {
  const plain = [
    'No index.html, menu.html, contact.html or styles.css exist yet.',
    'I will create index.html next.',
    'The site files were not created: Wren left no result.',
    'Wren 46 is still building the site.',
  ];
  for (const t of plain) assert.deepEqual(unbackedFileClaims(t, []), [], t);
});

test('a very long reply is checked quickly (no slow pattern)', () => {
  const t = Date.now();
  unbackedFileClaims(`I've created ${'a'.repeat(200_000)} and ${'x/'.repeat(50_000)}`, []);
  unbackedFileClaims(`I've created ${'a.'.repeat(100_000)}`, []);
  assert.ok(Date.now() - t < 500, `took ${Date.now() - t} ms`);
});
