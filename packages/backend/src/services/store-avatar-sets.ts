import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { isBinaryGltf, MAX_MODEL_BYTES, sniffAvatarImage } from './agent-avatar.js';
import { checkedAgentDirectory, validAgentFileId } from './agent-files.js';
import { importStoreSetModel, listLibrary, packSetsRoot, SET_LICENSES, useLibraryAvatar, type SetLicense } from './avatar-library.js';
import { readRegularFile } from './read-regular-file.js';
import { readSignatureState, storeBase, writeSignatureState } from './store-repo.js';
import { checkStoreSignature, type StoreSignatureState } from '../security/qsl/store-signature.js';
import { STORE_INDEX_KEYS } from '../security/qsl/trust-roots.js';

const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA = /^[a-f0-9]{64}$/;
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const CATALOGUE_BYTES = 2 * 1024 * 1024;
const PICTURE_BYTES = 1024 * 1024;
const SET_BYTES = 96 * 1024 * 1024;
const CATALOGUE = 'avatar-sets.json';
const REQUIRED = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  ...['Left', 'Right'].flatMap(side => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map(joint => side + joint))];
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const validId = (id: unknown): id is string => typeof id === 'string' && ID.test(id);
const validText = (value: unknown, length: number): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= length && !/[\x00-\x1f\x7f]/.test(value);

type File = { file: string; size: number; sha256: string };
type Option = File & { id: string; character: string; style: string | null; clips: string[]; moves: {idle: string; walk: string; run: string} | null;
  /** Where the head is in the choice's square picture: left, top and side, as parts of it. */
  head?: [number, number, number] };
type Style = { id: string; name: string; thumb: string };
type Character = { id: string; name: string; thumb: string; gender?: 'man' | 'woman'; styles: Style[] };
type SetItem = {
  id: string; kind: 'avatar'; type: '3d-set'; name: string; summary: string; version: string; updated: string;
  owner: {id: 'girru'; name: 'Girru'}; maker: string; license: SetLicense; madeWithAI?: boolean; source: {designer: string; url: string; license: SetLicense};
  cover: string; abilities: {bodyMoves: boolean; expressions: boolean; mouth: boolean};
  characters: Character[]; options: Option[]; pictures: Record<string, File>;
  /** Set only here, never by a list: the folder of a set that is already on this computer with the characters. */
  here?: string;
};
type ErrorCode = 'offline' | 'store_unavailable' | 'file_mismatch' | 'too_large' | 'no_space' | 'not_allowed' | 'not_found' | 'busy';
type State = {state: 'downloading'; received: number; total: number} | {state: 'checking' | 'installing' | 'cancelled'} |
  {state: 'done'; libraryId: string; usedBy?: {agentId: string; previous: string | null}} |
  {state: 'failed'; code: ErrorCode; message?: string};

export class AvatarSetError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode) { super(code); }
}
const mismatch = () => new AvatarSetError(502, 'file_mismatch');
const missing = () => new AvatarSetError(404, 'not_found');
const unavailable = () => new AvatarSetError(503, 'store_unavailable');

const headBox = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && n >= 0 && n <= 1) && v[2] >= .1 && v[0] + v[2] <= 1 && v[1] + v[2] <= 1;

function checkedFile(value: File, file: string, limit: number) {
  if (!value || value.file !== file || !SHA.test(value.sha256) || !Number.isSafeInteger(value.size) || value.size < 1 || value.size > limit) throw mismatch();
}

export function parseAvatarSetsCatalogue(text: string, allowPrivatePortraits = false): SetItem[] {
  const {schema, items} = JSON.parse(text);
  if (schema !== 1 || !Array.isArray(items) || items.length > 200) throw mismatch();
  const ids = new Set<string>();
  for (const set of items as SetItem[]) {
    const privatePortrait = allowPrivatePortraits && set?.license === 'private-preview';
    if (!set || !validId(set.id) || ids.has(set.id) || set.kind !== 'avatar' || set.type !== '3d-set' ||
        set.owner?.id !== 'girru' || set.owner.name !== 'Girru' || (!(SET_LICENSES as readonly string[]).includes(set.license) && !privatePortrait) ||
        (set.madeWithAI !== undefined && typeof set.madeWithAI !== 'boolean') ||
        !validText(set.name,80) || !validText(set.summary,200) || !validText(set.maker,80) ||
        !VERSION.test(set.version) || !/^\d{4}-\d{2}-\d{2}$/.test(set.updated) ||
        set.source?.designer !== set.maker || set.source.license !== set.license || !/^https:\/\/[^\s<>"']{1,300}$/.test(set.source.url) ||
        typeof set.abilities?.bodyMoves !== 'boolean' || (!privatePortrait && !set.abilities.bodyMoves) ||
        typeof set.abilities.expressions !== 'boolean' || typeof set.abilities.mouth !== 'boolean' ||
        (privatePortrait && !(set.abilities.expressions && set.abilities.mouth)) ||
        !Array.isArray(set.characters) || !set.characters.length || set.characters.length > 64 ||
        !Array.isArray(set.options) || !set.options.length || set.options.length > 128 ||
        !set.pictures || typeof set.pictures !== 'object' || Array.isArray(set.pictures) || Object.keys(set.pictures).length > 256)
      throw mismatch();
    delete set.here;
    ids.add(set.id);
    for (const [id, file] of Object.entries(set.pictures)) {
      if (!validId(id)) throw mismatch();
      checkedFile(file, `${set.id}/pictures/${id}.png`, PICTURE_BYTES);
    }
    const picture = (id: unknown) => validId(id) && Object.hasOwn(set.pictures,id);
    if (!picture(set.cover)) throw mismatch();
    const chars = new Map<string, Character>();
    for (const c of set.characters) {
      if (!c || !validId(c.id) || chars.has(c.id) || !validText(c.name,80) || !picture(c.thumb) ||
          (c.gender !== undefined && !['man','woman'].includes(c.gender)) ||
          !Array.isArray(c.styles) || c.styles.length > 16) throw mismatch();
      const styles = new Set<string>();
      for (const s of c.styles) {
        if (!s || !validId(s.id) || styles.has(s.id) || !validText(s.name,80) || !picture(s.thumb)) throw mismatch();
        styles.add(s.id);
      }
      chars.set(c.id,c);
    }
    const options = new Set<string>(), choices = new Set<string>();
    let total = 0;
    for (const o of set.options) {
      const c = o && chars.get(o.character);
      if (!c || !validId(o.id) || options.has(o.id) ||
          (o.style === null ? !!c.styles.length : !c.styles.some(s => s.id === o.style)) ||
          choices.has(`${c.id}:${o.style ?? ''}`) ||
          !Array.isArray(o.clips) || o.clips.length > 64 || new Set(o.clips).size !== o.clips.length ||
          !o.clips.every(v => validText(v,64)) ||
          (!set.abilities.bodyMoves ? o.moves !== null || o.clips.length !== 0 :
            !o.moves || ![o.moves.idle,o.moves.walk,o.moves.run].every(v => o.clips.includes(v)))) throw mismatch();
      if (o.head !== undefined && !headBox(o.head)) throw mismatch();
      checkedFile(o,`${set.id}/options/${o.id}.glb`,MAX_MODEL_BYTES);
      options.add(o.id);
      choices.add(`${c.id}:${o.style ?? ''}`);
      total += o.size;
    }
    if (total > SET_BYTES || [...chars.values()].some(c =>
      (c.styles.length ? c.styles.map(s => s.id) : ['']).some(s => !choices.has(`${c.id}:${s}`)))) throw mismatch();
  }
  return items;
}

async function body(response: Response, max: number, signal: AbortSignal, progress?: (size: number) => void) {
  if (!response.ok || !response.body) throw unavailable();
  const reader = response.body.getReader(), chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) throw new AvatarSetError(413,'too_large');
      chunks.push(Buffer.from(part.value));
      progress?.(size);
    }
    return Buffer.concat(chunks,size);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const localRoot = () => process.env.GIRRU_AVATAR_SETS_DIR ? path.resolve(process.env.GIRRU_AVATAR_SETS_DIR) : null;
const SIGNATURE_STATE = 'store.girru-store.avatar-sets.signature';
let signature: StoreSignatureState | null = null;
let catalogueCache: {base: string; until: number; sets: SetItem[]} | null = null;
let catalogueRequest: Promise<SetItem[]> | undefined;

/** Sets that came inside the characters file. Its hash is pinned in the app, so its list needs no signature. */
async function setsHere(): Promise<SetItem[]> {
  try {
    const root = await packSetsRoot();
    const value = root && (await readRegularFile(path.join(root,CATALOGUE),CATALOGUE_BYTES,{root})).data;
    return value ? parseAvatarSetsCatalogue(value.toString('utf8')).map(set => ({...set,here:root!})) : [];
  } catch { return []; }
}

/** All sets: those on this computer first, then the Store's. Without the Store the ones here still work. */
async function catalogue(): Promise<SetItem[]> {
  const here = await setsHere();
  let store: SetItem[];
  try { store = await storeCatalogue(); }
  catch (error) {
    if (here.length) return here;
    throw error;
  }
  // The Store replaces a set here only with a later version of it.
  const later = (a: string, b: string) => a.localeCompare(b,'en',{numeric:true}) > 0;
  const kept = here.filter(set => !store.some(other => other.id === set.id && later(other.version,set.version)));
  return [...kept,...store.filter(set => !kept.some(other => other.id === set.id))];
}

async function storeCatalogue(): Promise<SetItem[]> {
  const root = localRoot();
  if (root) {
    const value = (await readRegularFile(path.join(root,CATALOGUE),CATALOGUE_BYTES,{root})).data;
    if (!value) throw unavailable();
    return parseAvatarSetsCatalogue(value.toString('utf8'), true);
  }
  if ((process.env.GIRRU_STORE_REPO ?? '').trim().toLowerCase() === 'off') return [];
  const base = storeBase();
  if (catalogueCache?.base === base && catalogueCache.until > Date.now()) return catalogueCache.sets;
  if (catalogueRequest) return catalogueRequest;
  catalogueRequest = (async () => {
    const signal = AbortSignal.timeout(8000);
    const get = (file: string) => fetch(`${base}/${file}`, {signal,redirect:'error'});
    signature ??= await readSignatureState(SIGNATURE_STATE);
    const response = await get(CATALOGUE);
    const now = new Date();
    if (response.status === 404 && !signature) {
      catalogueCache = {base,until: now.getTime()+60_000,sets:[]};
      return [];
    }
    const indexText = (await body(response,CATALOGUE_BYTES,signal)).toString('utf8');
    const sigText = (await body(await get('avatar-sets.sig.json'),32*1024,signal)).toString('utf8');
    const signed = checkStoreSignature({indexText,setupsText:null,sigText,keys:STORE_INDEX_KEYS,state:signature,now});
    if (signed.mode !== 'signed') throw unavailable();
    const sets = parseAvatarSetsCatalogue(indexText);
    await writeSignatureState(signed.state,SIGNATURE_STATE);
    signature = signed.state;
    catalogueCache = {base,until:Math.min(now.getTime()+300_000,Date.parse(signed.expires)),sets};
    return sets;
  })();
  try { return await catalogueRequest; }
  finally { catalogueRequest = undefined; }
}

const libraryId = (set: SetItem, option: Option) => 'own-' + digest(Buffer.from(`${set.id}/${option.id}/${set.version}/${option.sha256}`)).slice(0,10);
async function publicSet(set: SetItem, library?: Awaited<ReturnType<typeof listLibrary>>) {
  const installed = new Set((library ?? await listLibrary()).filter(a => a.fromSet?.id === set.id).map(a => a.id));
  const {pictures: _pictures, options, here, ...meta} = set;
  return { ...meta, onComputer: !!here, options: options.map(({file: _file, sha256: _hash, head: _head, ...option}) => option),
    installed: options.flatMap(o => installed.has(libraryId(set,o)) ? [{option:o.id,libraryId:libraryId(set,o)}] : []) };
}

export async function listAvatarSets() {
  const sets = await catalogue(), library = sets.length ? await listLibrary() : []; // read once for all sets
  return {items:await Promise.all(sets.map(set => publicSet(set,library)))};
}
async function getSet(id: string) {
  if (!validId(id)) throw missing();
  const set = (await catalogue()).find(s => s.id === id);
  if (!set) throw missing();
  return set;
}
export async function readAvatarSet(id: string) { return publicSet(await getSet(id)); }
function pick(set: SetItem, id: string) {
  const option = set.options.find(o => o.id === id);
  if (!option) throw missing();
  return option;
}

/** Where a set's 3D files are. A test run (GIRRU_STORE_URL on 127.0.0.1) reads them from its own copy of the Store. */
function modelUrl(set: SetItem, file: File) {
  const base = storeBase();
  return base.startsWith('http://127.0.0.1:') ? `${base}/${file.file}`
    : `https://github.com/Dpro-at/girru-store/releases/download/avatar-set-${set.id}-v${set.version}/${path.basename(file.file)}`;
}

/** A download may take long on a slow connection; it ends when no data comes for this long, or at the longest time. */
const STALL_MS = 30_000;
const LONGEST_MS = 300_000;

async function asset(set: SetItem, file: File, parent?: AbortSignal, progress?: (size: number) => void) {
  const stalled = new AbortController();
  const timer = setTimeout(() => stalled.abort(new Error('download stalled')),STALL_MS);
  const signal = AbortSignal.any([stalled.signal,AbortSignal.timeout(LONGEST_MS),...(parent ? [parent] : [])]);
  try {
    return await readAsset(set,file,signal,size => { timer.refresh(); progress?.(size); });
  } finally { clearTimeout(timer); }
}

async function readAsset(set: SetItem, file: File, signal: AbortSignal, progress: (size: number) => void) {
  let bytes: Buffer | null;
  const root = set.here ?? localRoot();
  if (root) {
    bytes = (await readRegularFile(path.join(root,file.file),file.size,{root})).data;
    if (bytes) progress(bytes.length);
  } else {
    const model = file.file.endsWith('.glb');
    const url = model ? modelUrl(set,file) : `${storeBase()}/${file.file}`;
    let response = await fetch(url,{signal,redirect:model ? 'manual' : 'error'});
    if (model && [301,302,303,307,308].includes(response.status)) {
      const destination = new URL(response.headers.get('location') ?? '',url);
      await response.body?.cancel();
      if (destination.protocol !== 'https:' || destination.hostname !== 'release-assets.githubusercontent.com' ||
          destination.port || destination.username || destination.password) throw unavailable();
      response = await fetch(destination,{signal,redirect:'error'});
    }
    bytes = await body(response,file.size,signal,progress);
  }
  signal.throwIfAborted();
  if (!bytes || bytes.length !== file.size || digest(bytes) !== file.sha256) throw mismatch();
  return bytes;
}

export function checkSetModel(bytes: Buffer, clips: string[]) {
  if (!isBinaryGltf(bytes) || bytes.length < 24 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(16) !== 0x4e4f534a) throw mismatch();
  const jsonEnd = 20 + bytes.readUInt32LE(12);
  if (jsonEnd > bytes.length) throw mismatch();
  const gltf = JSON.parse(bytes.toString('utf8',20,jsonEnd));
  if (!Array.isArray(gltf.buffers) || gltf.buffers.length !== 1 || gltf.buffers[0].uri !== undefined ||
      (gltf.images ?? []).some((i: {uri?: string; bufferView?: number}) => i.uri !== undefined || !Number.isInteger(i.bufferView)) ||
      gltf.skins?.length !== 1 || !Array.isArray(gltf.skins[0].joints) || gltf.skins[0].joints.length > 128 || !Array.isArray(gltf.nodes)) throw mismatch();
  const joints = new Set<string>(gltf.skins[0].joints.map((i: number) => gltf.nodes[i]?.name));
  const names = new Set<string>((gltf.animations ?? []).filter((a: {channels?: unknown[]}) => a.channels?.length).map((a: {name: string}) => a.name));
  if (REQUIRED.some(name => !joints.has(name)) || names.size !== clips.length || clips.some(name => !names.has(name))) throw mismatch();
}

export async function readAvatarSetPicture(setId: string, picture: string) {
  const set = await getSet(setId);
  if (!validId(picture) || !Object.hasOwn(set.pictures,picture)) throw missing();
  const bytes = await asset(set,set.pictures[picture]!);
  if (sniffAvatarImage(bytes) !== 'image/png') throw mismatch();
  return {type:'image/png',data:bytes.toString('base64')};
}

/** The set's own picture of one choice: its skin's picture, else its character's. */
export async function avatarSetOptionPicture(setId: string, optionId: string) {
  const set = await getSet(setId), option = pick(set,optionId);
  const c = set.characters.find(value => value.id === option.character)!;
  return readAvatarSetPicture(setId,c.styles.find(value => value.id === option.style)?.thumb ?? c.thumb);
}

export async function previewAvatarSet(setId: string, optionId: string) {
  const set = await getSet(setId), option = pick(set,optionId);
  const bytes = await asset(set,option);
  checkSetModel(bytes,option.clips);
  // format and size are also consumed by the existing desktop bridge.
  return {type:'model/gltf-binary',format:'GLB',size:bytes.length,data:bytes.toString('base64')};
}

type Job = { owner: string; controller: AbortController; status: State; touched: number };
const jobs = new Map<string,Job>();
const busy = new Set<string>();
function transition(job: Job, status: State) {
  job.status = status;
  job.touched = Date.now();
}

export async function startAvatarSetInstall(owner: string, setId: string, optionId: string, agentId?: unknown) {
  if (agentId !== undefined && !validAgentFileId(agentId)) throw missing();
  const agent = agentId as string | undefined;
  const set = await getSet(setId), option = pick(set,optionId);
  if (agent) await checkedAgentDirectory(agent);
  if (busy.has(owner) || busy.size >= 4) throw new AvatarSetError(409,'busy');
  for (const [id,old] of jobs) if (Date.now() - old.touched > 3_600_000) jobs.delete(id);
  if (jobs.size >= 256) throw new AvatarSetError(409,'busy');
  const id = randomUUID();
  const controller = new AbortController();
  const job: Job = {owner,controller,touched:Date.now(),status:{state:'downloading',received:0,total:option.size}};
  jobs.set(id,job);
  busy.add(owner);
  void run().finally(() => busy.delete(owner));
  return {job:id};

  async function run() {
    try {
      const target = libraryId(set,option);
      const installed = (await listLibrary()).find(item => item.id === target && item.fromSet?.id === set.id && item.fromSet.option === option.id);
      if (!installed) {
        const bytes = await asset(set,option,controller.signal,received => {
          if (!controller.signal.aborted) transition(job,{state:'downloading',received,total:option.size});
        });
        transition(job,{state:'checking'});
        checkSetModel(bytes,option.clips);
        controller.signal.throwIfAborted();
        transition(job,{state:'installing'});
        const c = set.characters.find(value => value.id === option.character)!;
        const style = c.styles.find(value => value.id === option.style);
        await importStoreSetModel(target,bytes,{
          name:[c.name,style?.name].filter(Boolean).join(' · '),maker:set.maker,source:set.source,
          portrait:!set.abilities.bodyMoves,madeWithAI:set.madeWithAI,head:option.head,
          version:set.version,updated:set.updated,fromSet:{id:set.id,name:set.name,option:option.id,character:option.character,style:option.style},
        });
      }
      controller.signal.throwIfAborted();
      if (agent) {
        transition(job,{state:'installing'});
        const {previous} = await useLibraryAvatar(agent,target);
        transition(job,{state:'done',libraryId:target,usedBy:{agentId:agent,previous}});
      } else transition(job,{state:'done',libraryId:target});
    } catch (error) {
      if (controller.signal.aborted) transition(job,{state:'cancelled'});
      else {
        const code = error instanceof AvatarSetError ? error.code
          : (error as NodeJS.ErrnoException)?.code === 'ENOSPC' ? 'no_space' : 'store_unavailable';
        transition(job,{state:'failed',code});
      }
    }
  }
}

export function avatarSetJob(owner: string, id: string, cancel = false): State {
  const job = jobs.get(id);
  if (!job || job.owner !== owner) throw missing();
  if (cancel && ['downloading','checking'].includes(job.status.state)) {
    job.controller.abort();
    transition(job,{state:'cancelled'});
  }
  return job.status;
}
