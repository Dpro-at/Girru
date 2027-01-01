/**
 * "Make your own…" (AVATAR-MAKE-01, board AV15 revised, Mohamed 2026-12-07).
 *
 * The avatar gallery's "Make your own…" opens our normal chat: titled "Avatar for <agent>", the agent itself
 * answers, with the Avatar designer skill and Codex (the owner's own sign-in) already chosen. There are no new
 * chat parts: the agent writes plain messages and shows pictures the way the owner's own pictures show.
 * Everything the agent makes stays in that chat's own private folder:
 *   <chat folder>/skill/    the skill's text, scripts and example pictures (copied when the chat starts)
 *   <chat folder>/avatar/   the kit, laid out like a Girru Store avatar (avatar.json, cover, layers/, layers/expressions/)
 *   <chat folder>/show/     pictures the agent shows in its replies
 * When the kit is ready the agent applies it: it is checked like a Store kit, added as a new version of that
 * agent's avatar and used at once; the old one stays, and the usual Undo notice brings it back.
 * The owner sending the photo in this chat is the owner's OK to send it to Codex; nothing else sends it.
 */
import { skillHere } from './wallpaper-switch.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { orderedId } from '../repositories/ordered-id.js';
import { backendPath } from '../config/backend-root.js';
import { CHAT_SKILL, createConversation, findConversation, type Conversation } from '../repositories/chat-conversations.js';
import { one, q, sql, sqliteSync, run, type Step } from '../repositories/sql-steps.js';
import { readRegularFile } from './read-regular-file.js';
import { chatWorkspace } from './subscription-chat.js';
import { MAX_IMAGE_BYTES, saveChatImage, sniffImage } from './chat-images.js';
import { MAX_TALK_BYTES, cleanTalkIndex } from './avatar-talk.js';
import { AvatarError, MAX_LAYER_BYTES, MAX_LAYER_SET_BYTES, NEEDED_PARTS, addAvatar, layerPart, sniffAvatarImage, type AvatarInfo } from './agent-avatar.js';
import { layersOf, parseAvatarManifest } from './avatar-library.js';
import { AVATAR_FILE } from './store-avatars.js';
import type { ToolExecutionContext } from '../tools/types.js';

export const DESIGN_SKILL = 'avatar-designer';
/** Codex draws (its own image tool, the owner's own sign-in). */
export const DESIGN_MODEL = 'subscription:codex';
const KIT = 'avatar', SHOW = 'show', SKILL_COPY = 'skill';
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AGENT = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** The pictures the skill ships (placeholders until Mohamed approves paid sample pictures). */
export const DESIGN_EXAMPLES: Record<string, { file: string; caption: string }> = {
  'example:photo': { file: 'assets/photo-example.png', caption: 'Like this' },
  'style:realistic': { file: 'assets/styles/realistic.png', caption: 'Realistic' },
  'style:painted-3d': { file: 'assets/styles/painted-3d.png', caption: 'Painted 3D' },
  'style:cartoon': { file: 'assets/styles/cartoon.png', caption: 'Cartoon' },
  'style:anime': { file: 'assets/styles/anime.png', caption: 'Anime' },
  'style:pixel': { file: 'assets/styles/pixel.png', caption: 'Pixel' },
};

/** The first message of the chat: one plain message with the example picture (board AV15). */
export const FIRST_MESSAGE = 'Send me one full-body photo of the person: standing, face to the camera, plain light. The photo goes to Codex to draw the avatar.';

export class DesignError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string) { super(message ?? code); }
}

/** A bundled skill's folder (only names of skills shipped with Girru; never a path from a caller). */
export async function bundledSkillFolder(name: unknown): Promise<string | null> {
  if (typeof name !== 'string' || !CHAT_SKILL.test(name) || !skillHere(name)) return null;
  const root = path.resolve(backendPath('skills'));
  // The folder name comes from the skills folder's own listing; the caller's name only picks one of them.
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const found = entries.find(e => e.isDirectory() && e.name === name);
  if (!found) return null;
  const dir = path.join(root, found.name);
  const st = await fs.lstat(path.join(dir, 'SKILL.md')).catch(() => null);
  return st?.isFile() ? dir : null;
}

/** The text of the skill this chat works with, for guide_read: only the chat's own agent, only that one skill. */
export async function chatSkillText(userId: string | undefined, sessionId: string | undefined, agentId: string, name: string): Promise<{ name: string; text: string } | null> {
  if (!userId || !sessionId) return null;
  const row = await q.one<{ skill: string | null }>('SELECT skill FROM chat_sessions WHERE id=? AND user_id=? AND agent_id=?', sessionId, userId, agentId);
  if (!row?.skill || row.skill !== name.trim().toLowerCase()) return null;
  const dir = await bundledSkillFolder(row.skill); if (!dir) return null;
  const text = Buffer.from((await readRegularFile(path.join(dir, 'SKILL.md'), 256 * 1024, { root: dir })).data).toString('utf8');
  return { name: row.skill, text: text.replace(/^---\n[\s\S]*?\n---\n/, '').trim() };
}

/**
 * The words a chat's skill adds to every reply. The skill itself is copied into the chat's folder (skill/SKILL.md),
 * so the agent reads all of it there; the prompt carries only where it is and the rules of this chat. A chat in a
 * project works in the project's folder, where that copy is not: there the agent loads the skill with guide_read.
 */
export function chatSkillNote(c: Pick<Conversation, 'skill' | 'agentId' | 'title'> & { projectId?: string | null }): string {
  if (!c.skill) return '';
  if (c.projectId && c.skill !== DESIGN_SKILL) return `This chat uses the skill "${c.skill}". Load its full instructions with the Girru tool guide_read (name "${c.skill}") before your first answer and follow them in every reply. It is not a file in this folder.`;
  const head = `This chat uses the skill "${c.skill}". Its full instructions are in skill/SKILL.md in this chat's folder (with its scripts and example pictures): read them before your first answer and follow them in every reply.`;
  if (c.skill !== DESIGN_SKILL) return head;
  return [head,
    `You are designing your own avatar here (${c.title ?? 'Avatar'}): plain messages only, one question at a time, in the owner's words.`,
    'Show pictures only with the Girru tool avatar_design (operation "show"): the example photo ("example:photo"), the styles ("style:realistic", "style:painted-3d", "style:cartoon", "style:anime", "style:pixel") or file names you saved in the show/ folder. Never paste image links or file paths in the text.',
    'Work only in this chat\'s folder: the kit goes in avatar/ (avatar.json, cover.png, layers/, layers/expressions/, named as the skill says), pictures for the owner in show/.',
    'A photo the owner sends in this chat may go to Codex to draw: that is the owner\'s OK. Never send any other photo, and never send a photo on your own from anywhere else.',
    'When the kit is complete and checked on light and dark, call avatar_design with operation "apply": it is checked like a Store avatar and used at once; the old one stays and the owner\'s Undo brings it back. Then show the result as pictures. For a change asked in words, redraw only what changed and apply again.',
  ].join('\n');
}

/** Copies a bundled skill into a chat's own folder (skill/), so the agent reads all of it there. */
export async function copyChatSkill(skillDir: string, conversationId: string) {
  await copySkill(skillDir, path.join(await chatWorkspace(conversationId), SKILL_COPY));
}
async function copySkill(skillDir: string, dest: string) {
  await fs.rm(dest, { recursive: true, force: true });
  // Only regular files and folders; links are never followed or copied.
  await fs.cp(skillDir, dest, { recursive: true, dereference: false, filter: async (src) => { const st = await fs.lstat(src).catch(() => null); return !!st && (st.isDirectory() || st.isFile()); } });
}

/** The chat's folder for a design chat (created when missing). */
export const designFolder = (conversationId: string) => chatWorkspace(conversationId);

/**
 * "Make your own…": a new normal chat for this agent with the Avatar designer skill and Codex already chosen,
 * and its first plain message with the example picture.
 */
export async function startAvatarDesign(userId: string, agentId: unknown): Promise<Conversation> {
  if (typeof agentId !== 'string' || !AGENT.test(agentId)) throw new DesignError(400, 'invalid_agent');
  const agent = await q.one<{ id: string; name: string | null }>('SELECT id, name FROM agents_config WHERE id = ?', agentId);
  if (!agent || agent.id === 'small-local-agent') throw new DesignError(404, 'no_agent');
  const skillDir = await bundledSkillFolder(DESIGN_SKILL);
  if (!skillDir) throw new DesignError(503, 'skill_missing', 'The Avatar designer skill is not in this build.');
  const name = (agent.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Agent';
  const c = await createConversation(userId, { title: `Avatar for ${name}`, agentId: agent.id, model: DESIGN_MODEL, mode: 'accept_edits', skill: DESIGN_SKILL });
  const folder = await designFolder(c.id);
  await copySkill(skillDir, path.join(folder, SKILL_COPY));
  await fs.mkdir(path.join(folder, KIT), { recursive: true, mode: 0o700 });
  await fs.mkdir(path.join(folder, SHOW), { recursive: true, mode: 0o700 });
  const example = await examplePicture('example:photo', c.id).catch(() => null);
  const parts = [{ kind: 'text', text: FIRST_MESSAGE }, ...(example ? [{ kind: 'images', images: [example] }] : [])];
  await sql().tx(function* (): Step<void> {
    yield* run("INSERT INTO chat_messages (id, session_id, role, content, parts, status, run_id, duration_ms, agent_id) VALUES (?, ?, 'assistant', ?, ?, 'complete', ?, 0, ?)",
      orderedId(), c.id, FIRST_MESSAGE, JSON.stringify(parts), `design-start-${randomUUID()}`, agent.id);
    yield* run('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', c.id);
  });
  return (await findConversation(userId, c.id)) ?? c;
}

async function examplePicture(key: string, conversationId: string) {
  const ex = DESIGN_EXAMPLES[key];
  const dir = await bundledSkillFolder(DESIGN_SKILL);
  if (!ex || !dir) throw new DesignError(404, 'no_picture');
  const bytes = Buffer.from((await readRegularFile(path.join(dir, ex.file), MAX_IMAGE_BYTES, { root: dir })).data);
  const img = saveChatImage(conversationId, bytes.toString('base64'), ex.caption);
  return { id: img.id, type: img.type, name: img.name };
}

const caption = (file: string) => { const base = path.basename(file).replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 60); return base ? base[0].toUpperCase() + base.slice(1) : 'Picture'; };

/**
 * Pictures to show in the reply: the skill's examples by key, or files the agent saved in the chat's show/ folder
 * (a plain name only, PNG/JPEG/GIF/WebP by their bytes, at most 5 MB). Each becomes an image saved with the chat.
 */
export async function designPictures(conversationId: string, names: unknown): Promise<{ id: string; type: string; name: string }[]> {
  if (!Array.isArray(names) || !names.length || names.length > 8 || names.some(n => typeof n !== 'string')) throw new DesignError(400, 'invalid_pictures', 'pictures is a list of 1 to 8 names.');
  const show = path.join(await designFolder(conversationId), SHOW);
  const out: { id: string; type: string; name: string }[] = [];
  for (const raw of names as string[]) {
    if (DESIGN_EXAMPLES[raw]) { out.push(await examplePicture(raw, conversationId)); continue; }
    if (raw !== path.basename(raw) || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,119}\.(png|jpe?g|gif|webp)$/i.test(raw)) throw new DesignError(400, 'invalid_picture', `“${raw.slice(0, 80)}” is not a picture name in show/ or an example.`);
    let bytes: Buffer;
    try { bytes = Buffer.from((await readRegularFile(path.join(show, raw), MAX_IMAGE_BYTES, { root: show })).data); }
    catch { throw new DesignError(404, 'no_picture', `show/${raw} was not found (or is larger than 5 MB).`); }
    if (!sniffImage(bytes)) throw new DesignError(415, 'not_a_picture', `show/${raw} is not a PNG, JPEG, GIF or WebP picture.`);
    const img = saveChatImage(conversationId, bytes.toString('base64'), caption(raw));
    out.push({ id: img.id, type: img.type, name: img.name });
  }
  return out;
}

async function regularFile(file: string) { const st = await fs.lstat(file).catch(() => null); return !!st && st.isFile() && !st.isSymbolicLink(); }
async function realDir(dir: string) { const st = await fs.lstat(dir).catch(() => null); return !!st && st.isDirectory() && !st.isSymbolicLink(); }

/**
 * The kit in a folder, checked like a Girru Store avatar: its manifest (a usable 2D layer avatar), every file under
 * layers/ named and typed as the Store allows (a picture must be the image its name says, talk.json must fit the
 * talking rules), the sizes, and the parts every face needs to blink and talk.
 */
export async function checkDesignKit(dir: string): Promise<{ layers: { name: string; data: string }[]; info: AvatarInfo; label: string }> {
  if (!await realDir(dir)) throw new DesignError(404, 'no_kit', 'There is no avatar/ folder in this chat yet.');
  let manifest: Record<string, unknown>;
  try { manifest = JSON.parse(Buffer.from((await readRegularFile(path.join(dir, 'avatar.json'), 64 * 1024, { root: dir })).data).toString('utf8')); }
  catch { throw new DesignError(400, 'no_manifest', 'avatar/avatar.json is missing or is not JSON.'); }
  const id = typeof manifest?.id === 'string' && ID.test(manifest.id) ? manifest.id : 'made-in-chat';
  const avatar = parseAvatarManifest({ ...manifest, id }, id);
  if (!avatar) throw new DesignError(400, 'bad_manifest', 'avatar.json does not follow the avatar rules (schema 1, kind "avatar", type "2d-layers", a name).');
  if (!avatar.usable) throw new DesignError(409, 'not_usable_yet', 'Only 2D layer avatars can be used now.');
  let total = 0, count = 0;
  for (const sub of ['layers', 'layers/expressions']) {
    const folder = path.join(dir, sub);
    if (!await realDir(folder)) { if (sub === 'layers') throw new DesignError(400, 'no_layers', 'avatar/layers/ is missing.'); continue; }
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      if (entry.isDirectory() && sub === 'layers' && entry.name === 'expressions') continue;
      if (entry.name.startsWith('.')) continue;
      const rel = `${sub}/${entry.name}`;
      if (!AVATAR_FILE.test(rel) || !await regularFile(path.join(folder, entry.name))) throw new DesignError(400, 'bad_file', `${rel} is not a file a Girru avatar may hold.`);
      const limit = entry.name === 'talk.json' ? MAX_TALK_BYTES : MAX_LAYER_BYTES;
      let bytes: Buffer;
      try { bytes = Buffer.from((await readRegularFile(path.join(folder, entry.name), limit, { root: folder })).data); }
      catch { throw new DesignError(413, 'too_large', `${rel} is larger than ${limit === MAX_TALK_BYTES ? '256 KB' : '2.5 MB'}.`); }
      if (entry.name === 'talk.json') { if (!cleanTalkIndex(bytes)) throw new DesignError(400, 'bad_talk', 'layers/talk.json does not fit the talking-take rules.'); }
      else if (sniffAvatarImage(bytes) !== (entry.name.endsWith('.png') ? 'image/png' : 'image/webp')) throw new DesignError(415, 'bad_picture', `${rel} is not the picture its name says.`);
      total += bytes.length; count++;
      if (total > MAX_LAYER_SET_BYTES) throw new DesignError(413, 'too_large', 'The kit is larger than 24 MB.');
    }
  }
  if (!count) throw new DesignError(400, 'no_layers', 'avatar/layers/ has no pictures.');
  const layers = await layersOf(dir);
  const parts = new Set(layers.map(l => layerPart(l.name)).filter(Boolean));
  const missing = NEEDED_PARTS.filter(p => !parts.has(p));
  if (missing.length) throw new DesignError(400, 'not_finished', `The kit is not finished: ${missing.map(p => p.replace(/_/g, ' ')).join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`);
  const info: AvatarInfo = { source: 'made-in-chat', name: avatar.name, type: avatar.type, gender: avatar.gender, framing: avatar.framing, style: avatar.style, expressions: avatar.expressions, ...(avatar.views ? { views: avatar.views } : {}) };
  return { layers, info, label: avatar.name };
}

/** The design chat of the owner: its agent, or why it is not one. */
export async function designChat(userId: string, conversationId: string): Promise<{ c: Conversation; agentId: string }> {
  const c = await findConversation(userId, conversationId);
  if (!c || c.skill !== DESIGN_SKILL || !c.agentId) throw new DesignError(403, 'not_a_design_chat', 'Only a chat started with “Make your own…” can change an avatar this way.');
  return { c, agentId: c.agentId };
}

/** Puts the chat's kit in use for its agent: a new avatar version; the previous one stays for Undo. */
export async function applyAvatarDesign(userId: string, conversationId: string) {
  const { agentId } = await designChat(userId, conversationId);
  const kit = await checkDesignKit(path.join(await designFolder(conversationId), KIT));
  try {
    const r = await addAvatar(agentId, { kind: 'layers', label: kit.label, layers: kit.layers }, { info: kit.info });
    return { agentId, version: r.version, previous: r.previous, status: r.status };
  } catch (error) {
    if (error instanceof AvatarError) throw new DesignError(error.status, error.code, error.message);
    throw error;
  }
}

/** Trusted registry flag: this run is the chat's own agent, in the owner's own design chat (avatar_design is offered). */
function eligible(c: ToolExecutionContext) {
  return !!c.userId && !!c.agentId && !!c.sessionId && c.chatPlan === true && !c.toolPolicy && !c.taskId && !c.taskRun && !c.delegation && !c.delegatedFrom?.length;
}
export function* avatarDesignerStep(c: ToolExecutionContext): Step<boolean> {
  if (!eligible(c)) return false;
  const row = yield* one<{ role: string; agent_id: string | null; skill: string | null; archived_at: string | null }>(
    'SELECT u.role, s.agent_id, s.skill, s.archived_at FROM chat_sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.user_id = ?', c.sessionId!, c.userId!);
  return !!row && row.role === 'owner' && !row.archived_at && row.skill === DESIGN_SKILL && row.agent_id === c.agentId;
}
export async function avatarDesigner(c: ToolExecutionContext) { try { return await sql().read(avatarDesignerStep(c)); } catch { return false; } }
export function avatarDesignerSync(c: ToolExecutionContext) { try { return !!sqliteSync(avatarDesignerStep(c)); } catch { return false; } }
