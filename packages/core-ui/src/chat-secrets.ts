// CHAT-SECRETS-01: a key, token or password typed in the chat is moved by the
// backend into the encrypted key store; the message keeps `[SECRET:<type>:<id>]`.
// This module splits a message into text and those references (shown as a
// "saved securely" chip) and talks to the saved-keys routes.
import { CLEANUP_PATH, SECRETS_PATH, secretPath } from './chat-secrets-contract.js';
import type { ChatSecret, CleanupReport } from './chat-secrets-contract.js';
import type { SessionClient } from './session';
import { tr } from './i18n';

export type MessagePiece = { kind: 'text'; text: string } | { kind: 'secret'; type: string; id: string };

const REF = /\[SECRET:([a-z_]{2,40}):([a-z0-9]{6,32})\]/g;

/** Text and key-store references of a message, in order. */
export function splitSecrets(text: string): MessagePiece[] {
  const out: MessagePiece[] = [];
  let at = 0;
  for (const m of text.matchAll(REF)) {
    if (m.index! > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    out.push({ kind: 'secret', type: m[1], id: m[2] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}

// Key table: the shown names live in locales/en/chat-secrets-text.json.
const NAMES: Record<string, string> = {
  password: 'chat-secrets-text.password', url_credentials: 'chat-secrets-text.urlCredentials', basic_auth: 'chat-secrets-text.basicAuth',
  private_key: 'chat-secrets-text.privateKey', jwt: 'chat-secrets-text.jwt', bearer_token: 'chat-secrets-text.bearerToken',
  github_token: 'chat-secrets-text.githubToken', gitlab_token: 'chat-secrets-text.gitlabToken', openai_key: 'chat-secrets-text.openaiKey',
  anthropic_key: 'chat-secrets-text.anthropicKey', aws_access_key: 'chat-secrets-text.awsAccessKey',
  aws_secret_key: 'chat-secrets-text.awsSecretKey', gcp_api_key: 'chat-secrets-text.gcpApiKey', gcp_oauth_token: 'chat-secrets-text.gcpOauthToken',
  gcp_client_secret: 'chat-secrets-text.gcpClientSecret', slack_token: 'chat-secrets-text.slackToken',
  slack_webhook: 'chat-secrets-text.slackWebhook', discord_webhook: 'chat-secrets-text.discordWebhook', stripe_key: 'chat-secrets-text.stripeKey',
  huggingface_token: 'chat-secrets-text.huggingfaceToken', npm_token: 'chat-secrets-text.npmToken', sendgrid_key: 'chat-secrets-text.sendgridKey',
  twilio_key: 'chat-secrets-text.twilioKey', telegram_bot_token: 'chat-secrets-text.telegramBotToken',
  azure_storage_key: 'chat-secrets-text.azureStorageKey', azure_sas_signature: 'chat-secrets-text.azureSasSignature',
  azure_connection_string: 'chat-secrets-text.azureConnectionString', generic_api_key: 'chat-secrets-text.genericApiKey',
  secret_assignment: 'chat-secrets-text.secretAssignment',
};
/** A readable name for a secret type. */
export const secretLabel = (type: string): string => tr(NAMES[type] ?? 'chat-secrets-text.secretAssignment');

const record = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);

export async function listSecrets(client: SessionClient): Promise<ChatSecret[] | null> {
  try {
    const r = await client.request({ method: 'GET', path: SECRETS_PATH } as never);
    return r.status === 200 && record(r.body) && Array.isArray(r.body.secrets) ? r.body.secrets as ChatSecret[] : null;
  } catch { return null; }
}

export async function deleteSecret(client: SessionClient, id: string): Promise<boolean> {
  try { return (await client.request({ method: 'DELETE', path: secretPath(id) } as never)).status === 200; } catch { return false; }
}

/** Owner: count (apply false) or move (apply true) the secrets of older saved messages. */
export async function cleanupSecrets(client: SessionClient, apply: boolean): Promise<CleanupReport | null> {
  try {
    const r = await client.request({ method: 'POST', path: CLEANUP_PATH, body: { apply } } as never);
    return r.status === 200 && record(r.body) && record(r.body.report) ? r.body.report as CleanupReport : null;
  } catch { return null; }
}
