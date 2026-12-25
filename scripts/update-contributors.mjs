#!/usr/bin/env node
// Refreshes the "Contributors" picture list at the end of README.md from the GitHub API.
// Usage: node scripts/update-contributors.mjs   (set GITHUB_TOKEN to avoid the anonymous rate limit)
// Only people are listed: bot accounts and automated agent accounts are left out.
import { contributorList } from './contributor-list.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = 'Dpro-at/Girru';
const README = fileURLToPath(new URL('../README.md', import.meta.url));
const START = '<!-- contributors:start -->';
const END = '<!-- contributors:end -->';
const SKIP = /(\[bot\]$|bot$|^dependabot|^github-actions|^copilot|^claude|^codex)/i;
// Accounts that say they are operated as AI agents (the list is for people only).
const AGENT_ACCOUNTS = new Set(['angting-ai']);
const SIZE = 40;

async function contributors() {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'girru-readme' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const all = [];
  for (let page = 1; page < 20; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/contributors?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const batch = await res.json();
    if (!Array.isArray(batch)) throw new Error('Invalid contributor page');
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return contributorList(all).filter(c => !SKIP.test(c.login) && !AGENT_ACCOUNTS.has(c.login.toLowerCase()));
}

const people = await contributors();
if (!people.length) throw new Error('Empty contributor list');
const images = people.map((c) =>
  `<a href="https://github.com/${c.login}" title="${c.login}"><img src="https://avatars.githubusercontent.com/u/${c.id}?v=4&s=${SIZE * 2}" width="${SIZE}" height="${SIZE}" alt="${c.login}"></a>`);
const block = `${START}\n<p>\n${images.join('\n')}\n</p>\n${END}`;

const text = readFileSync(README, 'utf8');
const from = text.indexOf(START);
const to = text.indexOf(END);
if (from < 0 || to < from) throw new Error('Contributor markers not found in README.md');
writeFileSync(README, text.slice(0, from) + block + text.slice(to + END.length));
console.log(`README.md: ${people.length} contributors`);
