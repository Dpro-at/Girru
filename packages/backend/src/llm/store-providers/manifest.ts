/**
 * A model provider from the Girru Store: what its manifest may say (provider kit, step 1).
 *
 * The manifest is data. It names one https address in the OpenAI chat format, how that address
 * takes a key, and what the company says about privacy and price. Nothing in it is ever run, and
 * it can never take the name or the address of a provider Girru already knows.
 */
import { isIP } from 'node:net';
import { PROVIDERS } from '../provider-registry.js';
import { PROVIDER_SCHEMA } from './manifest-schema.js';

export interface ManifestModel { id: string; name: string; contextTokens?: number; tools?: boolean; imageInput?: boolean }
export type TrainsOnData = 'no' | 'opt-in' | 'opt-out' | 'yes';
/** How users sign in on the company's own page instead of pasting a key. A public OAuth client: there is no secret. */
export interface ManifestSignIn { flow: 'browser' | 'code'; clientId: string; authorizeUrl?: string; deviceUrl?: string; pageUrl?: string; tokenUrl: string; revokeUrl?: string; scopes?: string[] }
export interface ProviderManifest {
  schemaVersion: 1; kind: 'provider'; id: string; name: string; summary: string; maker: string; version: string; updated: string;
  website: string; docsUrl: string; supportUrl: string; statusUrl?: string;
  api: { protocol: 'openai-chat-completions'; baseUrl: string; auth: { type: 'bearer' | 'header'; header?: 'x-api-key' | 'api-key'; keyPageUrl?: string; signIn?: ManifestSignIn } };
  models: { source: 'api' | 'manifest'; list?: ManifestModel[] };
  capabilities: { streaming: true; tools: boolean; imageInput: boolean; reasoning: boolean };
  limits?: { requestsPerMinute?: number; firstTokenSeconds?: number; docsUrl?: string };
  privacy: { policyUrl: string; termsUrl: string; regions: string[]; trainsOnUserData: TrainsOnData; retentionDays: number | null; forwardsToOthers: boolean; subprocessorsUrl?: string };
  pricing: { model: 'free' | 'free_plan' | 'usage' | 'paid'; billedBy?: 'provider'; url: string };
  test: { model: string };
}

/** One model name as a provider writes it. */
export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,79}$/;
/** Ids that already mean something in Girru, besides the names in the provider list. */
const RESERVED = new Set(['auto', 'subscription', 'provider', 'other', 'girru', 'chatgpt', 'claude-cli', 'gemini-cli']);
/** Services Girru only knows as an address for a Vault key: a Store entry may carry the same id, but only with that same address. */
const KNOWN_HOSTS = new Map(PROVIDERS.filter((p) => p.kind === 'key' && !p.runner && !p.replyKey && p.host).map((p) => [p.id, p.host!]));
const TAKEN = new Set(PROVIDERS.filter((p) => !KNOWN_HOSTS.has(p.id)).flatMap((p) => [p.id, p.saved, ...(p.aliases ?? [])]));
// Control, direction and other invisible characters: they can make a name or an address read as something else.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u2028\u2029]/u;
// Sign-in pages of accounts people use everywhere. A sign-in there would hand Girru, and then the entry's API, a key to that account.
const SHARED_SIGN_IN = ['google.com', 'googleapis.com', 'microsoft.com', 'microsoftonline.com', 'live.com', 'windows.net', 'github.com', 'gitlab.com', 'apple.com', 'facebook.com', 'openai.com', 'chatgpt.com', 'claude.ai', 'claude.com', 'anthropic.com', 'amazonaws.com', 'x.com', 'twitter.com', 'linkedin.com', 'discord.com'];
const onSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
/** The only domain a sign-in may use: the website's, or for a well-known company the one of its API. */
// Endings under which anyone can get a name: they are nobody's own domain.
const OPEN_ENDING = /^(?:[a-z0-9-]+|(?:co|com|net|org|gov|gv|edu|ac|or|ne|go|gob|gouv|info|biz|ltd|plc|me|nom|web|firm|gen|ind)\.[a-z]{2})$/;
const SHARED_HOSTING = ['github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'vercel.app', 'netlify.app', 'web.app', 'firebaseapp.com', 'appspot.com', 'run.app', 'herokuapp.com', 'onrender.com', 'fly.dev', 'railway.app',
  'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'blogspot.com', 'wordpress.com', 'wixsite.com', 'webflow.io', 'framer.app', 'notion.site', 'replit.app', 'hf.space', 'ngrok.io', 'ngrok.app', 'ngrok-free.app', 'trycloudflare.com', 'eu.org', 'us.com', 'uk.com', 'de.com', 'eu.com'];
const ownDomain = (site: string) => !OPEN_ENDING.test(site) && !SHARED_HOSTING.some((d) => onSite(site, d));
const withoutWww = (host: string) => (host.split('.').length > 2 ? host.replace(/^www\./, '') : host);
const siteOfHost = (host: string) => host.split('.').slice(-2).join('.');
const signInSite = (m: ProviderManifest) => (KNOWN_HOSTS.has(m.id) ? siteOfHost(KNOWN_HOSTS.get(m.id)!) : undefined) ?? withoutWww(new URL(m.website).hostname);
const NOT_PUBLIC = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion|home\.arpa)$/;

type Schema = { readonly [k: string]: any };
const KEYWORDS = new Set(['$schema', '$id', '$ref', '$defs', 'title', 'description', 'type', 'const', 'enum', 'pattern', 'minLength', 'maxLength',
  'minimum', 'maximum', 'items', 'minItems', 'maxItems', 'uniqueItems', 'properties', 'required', 'additionalProperties']);
const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

/** The small part of JSON Schema the manifest uses. An unknown keyword throws, so a rule is never skipped silently. */
function checkSchema(value: any, schema: Schema, at: string, out: string[]): string[] {
  for (const k of Object.keys(schema)) if (!KEYWORDS.has(k)) throw new Error(`Unsupported schema keyword: ${k}`);
  const say = (m: string) => { out.push(`${at || 'manifest'}: ${m}`); };
  if (schema.$ref) checkSchema(value, String(schema.$ref).replace(/^#\//, '').split('/').reduce((o: any, k) => o[k], PROVIDER_SCHEMA), at, out);
  if ('const' in schema && value !== schema.const) say(`must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) say(`must be one of ${schema.enum.join(', ')}`);
  const t = typeOf(value);
  if (schema.type) {
    const types: string[] = [schema.type].flat();
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) { say(`must be ${types.join(' or ')}`); return out; }
  }
  if (t === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) say(`needs at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) say(`has more than ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) say('has the wrong format');
  } else if (t === 'integer' || t === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) say(`must be at least ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) say(`must be at most ${schema.maximum}`);
  } else if (t === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) say(`needs at least ${schema.minItems} entries`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) { say(`has more than ${schema.maxItems} entries`); return out; }
    if (schema.uniqueItems && new Set(value.map((v: unknown) => JSON.stringify(v))).size !== value.length) say('has the same entry twice');
    if (schema.items) value.forEach((v: unknown, i: number) => checkSchema(v, schema.items, `${at}[${i}]`, out));
  } else if (t === 'object') {
    const props = schema.properties ?? {};
    for (const k of schema.required ?? []) if (!Object.hasOwn(value, k)) say(`${k} is missing`);
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) checkSchema(v, props[k], at ? `${at}.${k}` : k, out);
      else if (schema.additionalProperties === false) say('has an unknown field');
    }
  }
  return out;
}

/** Problems of one manifest as text; an empty list means it is fine. */
export function manifestProblems(input: unknown): string[] {
  const out = checkSchema(input, PROVIDER_SCHEMA, '', []);
  if (out.length) return out;
  const m = input as ProviderManifest;
  if (RESERVED.has(m.id) || TAKEN.has(m.id)) out.push('id: already used by Girru');
  const walk = (v: unknown, at: string): void => {
    if (typeof v === 'string' && HIDDEN.test(v)) { out.push(`${at}: has invisible characters`); return; }
    if (typeof v === 'string' && /^https:/.test(v)) {
      let u: URL;
      try { u = new URL(v); } catch { out.push(`${at}: is not a valid address`); return; }
      const host = u.hostname.toLowerCase().replace(/\.$/, '');
      if (u.hostname.endsWith('.')) out.push(`${at}: must not end the host name with a dot`);
      if (u.port || u.username || u.password) out.push(`${at}: must have no port, user or password`);
      if (isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || NOT_PUBLIC.test(host)) out.push(`${at}: must be a public host name`);
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, at ? `${at}.${k}` : k);
  };
  walk(m, '');
  let api: URL;
  try { api = new URL(m.api.baseUrl); } catch { return out; }
  if (/\/(chat\/completions|models)$/.test(api.pathname)) out.push('api.baseUrl: leave out /chat/completions and /models');
  if (`${api.origin}${api.pathname === '/' ? '' : api.pathname}` !== m.api.baseUrl) out.push('api.baseUrl: write it in its plain form');
  const owner = PROVIDERS.find((p) => p.host === api.hostname);
  if (owner && owner.id !== m.id) out.push(`id: ${api.hostname} belongs to ${owner.id}`);
  if (KNOWN_HOSTS.has(m.id) && KNOWN_HOSTS.get(m.id) !== api.hostname) out.push(`api.baseUrl: ${m.id} must use ${KNOWN_HOSTS.get(m.id)}`);
  if ((m.api.auth.type === 'header') !== (m.api.auth.header !== undefined)) out.push('api.auth.header: is needed with type "header" and only there');
  const { auth } = m.api;
  if (!auth.keyPageUrl && !auth.signIn) out.push('api.auth: needs keyPageUrl, signIn or both');
  if (auth.type === 'header' && !auth.keyPageUrl) out.push('api.auth.type: "header" is only for keys, so it needs keyPageUrl');
  if (auth.signIn) {
    const s = auth.signIn, browser = s.flow === 'browser';
    // What the sign-in gives goes to the API: both must belong to the same company.
    if (!ownDomain(signInSite(m))) out.push('website: with signIn it must be on a domain of its own');
    if (!onSite(api.hostname, signInSite(m))) out.push('api.baseUrl: with signIn it must be on the same domain as the sign-in');
    if (browser !== (s.authorizeUrl !== undefined)) out.push('api.auth.signIn.authorizeUrl: is needed with flow "browser" and only there');
    for (const k of ['deviceUrl', 'pageUrl'] as const) if (browser === (s[k] !== undefined)) out.push(`api.auth.signIn.${k}: is needed with flow "code" and only there`);
    for (const k of ['authorizeUrl', 'deviceUrl', 'pageUrl', 'tokenUrl', 'revokeUrl'] as const) {
      if (!s[k]) continue;
      let u: URL;
      try { u = new URL(s[k]!); } catch { continue; } // already named above
      if (u.href !== s[k]) out.push(`api.auth.signIn.${k}: write it in its plain form`);
      if (SHARED_SIGN_IN.some((d) => onSite(u.hostname, d)) || PROVIDERS.some((p) => p.host && p.id !== m.id && onSite(u.hostname, siteOfHost(p.host))) || !onSite(u.hostname, signInSite(m))) out.push(`api.auth.signIn.${k}: ${u.hostname} is not the company's own sign-in`);
    }
  }
  if ((m.models.source === 'manifest') !== (m.models.list !== undefined)) out.push('models.list: is needed with source "manifest" and only there');
  if (m.models.list) {
    const ids = m.models.list.map((x) => x.id);
    if (new Set(ids).size !== ids.length) out.push('models.list: has the same model id twice');
    if (!ids.includes(m.test.model)) out.push('test.model: is not in models.list');
    if (m.models.list.some((x) => x.tools) && !m.capabilities.tools) out.push('capabilities.tools: is false but a model has tools');
    if (m.models.list.some((x) => x.imageInput) && !m.capabilities.imageInput) out.push('capabilities.imageInput: is false but a model takes images');
  }
  if (m.privacy.forwardsToOthers && !m.privacy.subprocessorsUrl) out.push('privacy.subprocessorsUrl: is needed when forwardsToOthers is true');
  if ((m.pricing.model !== 'free') !== (m.pricing.billedBy === 'provider')) out.push('pricing.billedBy: must be "provider" for every model except "free"');
  const day = new Date(`${m.updated}T00:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== m.updated) out.push('updated: is not a real date');
  return out;
}

/** The exact files a provider may bring as its logo, with their size in pixels and their largest size in bytes. */
export const LOGO_FILES = {
  'logo.png': { px: 512, max: 100 * 1024 }, 'logo-small.png': { px: 96, max: 20 * 1024 },
  'logo-dark.png': { px: 512, max: 100 * 1024 }, 'logo-small-dark.png': { px: 96, max: 20 * 1024 },
} as const;
export type LogoFile = keyof typeof LOGO_FILES;
export const isLogoFile = (name: unknown): name is LogoFile => typeof name === 'string' && Object.hasOwn(LOGO_FILES, name);
/** A still PNG of exactly the expected size. */
export function logoIsFine(name: LogoFile, buf: Buffer): boolean {
  const { px, max } = LOGO_FILES[name];
  return buf.length >= 33 && buf.length <= max && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    && buf.toString('latin1', 12, 16) === 'IHDR' && !buf.includes('acTL') && buf.readUInt32BE(16) === px && buf.readUInt32BE(20) === px;
}

export interface ListedProvider { manifest: ProviderManifest; logos: Partial<Record<LogoFile, string>> }
const HEX64 = /^[a-f0-9]{64}$/;
/** The providers of a providers.json text. One bad entry is left out (and named in `skipped`); a bad file throws. */
export function parseProviderList(text: string): { providers: ListedProvider[]; skipped: string[] } {
  const raw = JSON.parse(text) as { schema?: unknown; providers?: unknown };
  if (!raw || typeof raw !== 'object' || raw.schema !== 1 || !Array.isArray(raw.providers) || raw.providers.length > 300) throw new TypeError('provider list');
  const providers: ListedProvider[] = [], skipped: string[] = [];
  const ids = new Set<string>();
  for (const entry of raw.providers as Array<Record<string, any>>) {
    const id = typeof entry?.manifest?.id === 'string' ? entry.manifest.id.slice(0, 32) : '?';
    const logos: ListedProvider['logos'] = {};
    let ok = !!entry && typeof entry === 'object' && manifestProblems(entry.manifest).length === 0 && !ids.has(id);
    for (const [name, sum] of Object.entries(entry?.logos ?? {})) if (isLogoFile(name) && typeof sum === 'string' && HEX64.test(sum)) logos[name] = sum; else ok = false;
    if (!ok) { skipped.push(id.replace(/[^a-z0-9-]/g, '?')); continue; }
    ids.add(id); providers.push({ manifest: entry.manifest as ProviderManifest, logos });
  }
  return { providers, skipped };
}

/** What the owner agreed to when they turned a provider on. */
export interface AgreedRules { baseUrl: string; auth: string; /** Only for a company the owner signed in to: every address the sign-in uses. */ signIn?: string; trains: TrainsOnData; retentionDays: number | null; forwards: boolean; regions: string[]; pricing: ProviderManifest['pricing']['model'] }
/** One text for all addresses a sign-in uses, and for whom it is; '' when the company offers none. */
export const signInRule = (m: ProviderManifest): string => { const s = m.api.auth.signIn; return s ? [s.flow, s.clientId, s.authorizeUrl, s.deviceUrl, s.pageUrl, s.tokenUrl, s.revokeUrl].map((x) => x ?? '').join(' ') : ''; };
export const rulesOf = (m: ProviderManifest, signedIn = false): AgreedRules => ({
  ...(signedIn ? { signIn: signInRule(m) } : {}),
  baseUrl: m.api.baseUrl, auth: m.api.auth.type === 'header' ? m.api.auth.header! : 'bearer', trains: m.privacy.trainsOnUserData, retentionDays: m.privacy.retentionDays,
  forwards: m.privacy.forwardsToOthers, regions: [...m.privacy.regions].sort(), pricing: m.pricing.model,
});
export type RuleChange = 'address' | 'training' | 'retention' | 'forwarding' | 'regions' | 'pricing';
const TRAINS: TrainsOnData[] = ['no', 'opt-in', 'opt-out', 'yes'];
/** Changes the owner must agree to again: a new address, or a rule that got worse for them. Better rules need no question. */
export function changesToAgree(agreed: AgreedRules, now: AgreedRules): RuleChange[] {
  const out: RuleChange[] = [];
  if (agreed.baseUrl !== now.baseUrl || (agreed.signIn === undefined ? agreed.auth !== now.auth : agreed.signIn !== now.signIn)) out.push('address');
  if (TRAINS.indexOf(now.trains) > TRAINS.indexOf(agreed.trains)) out.push('training');
  if ((now.retentionDays ?? Infinity) > (agreed.retentionDays ?? Infinity)) out.push('retention');
  if (now.forwards && !agreed.forwards) out.push('forwarding');
  if (!agreed.regions.includes('global') && now.regions.some((r) => !agreed.regions.includes(r))) out.push('regions');
  const cost = ['free', 'free_plan', 'usage', 'paid'];
  if (cost.indexOf(now.pricing) > cost.indexOf(agreed.pricing)) out.push('pricing');
  return out;
}
