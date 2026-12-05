import { createHash } from 'node:crypto';
import { channelLibraryAvailable, ChannelConnector, TelegramTransport, DiscordTransport, channelInfo } from './channel-library.js';

const runtimes = new Map();
/** CHAT-VOICE-01: a voice note at most 6 MB (the same limit as a chat voice message). */
const MAX_VOICE_BYTES = 6 * 1024 * 1024;
/** A voice note from the channel library (`message.audio = { data: Buffer | base64, type }`), or null. */
export function channelVoice(message) {
  const a = message && typeof message === 'object' ? message.audio : null;
  if (!a || typeof a !== 'object') return null;
  const bytes = Buffer.isBuffer(a.data) ? a.data : typeof a.data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(a.data) && a.data.length <= Math.ceil(MAX_VOICE_BYTES / 3) * 4 ? Buffer.from(a.data, 'base64') : null;
  return bytes && bytes.length && bytes.length <= MAX_VOICE_BYTES ? { bytes, type: typeof a.type === 'string' ? a.type.slice(0, 64) : '' } : null;
}
/** The words of a voice note, written out on this computer ('' when they could not be). */
async function voiceWords(bytes) {
  try { const { transcribe } = await import('../../src/services/local-stt.js'); return (await transcribe(bytes, 'auto')).text.trim().slice(0, 8000); }
  catch { return ''; }
}
/** The answer spoken with the Main Agent's voice for the channel owner (a two-minute sign-in on this computer). */
async function spokenReply(ownerId, text) {
  const [{ speak, speechText, voiceCaller, voiceNote }, { internalAuthHeaders }] = await Promise.all([import('../../src/services/spoken-answer.js'), import('./internal-auth.js')]);
  const words = speechText(text);
  if (!words) throw new Error('Nothing to say aloud');
  const call = voiceCaller(internalAuthHeaders(ownerId).Authorization);
  const wav = await speak(call, words);
  // Telegram and WhatsApp take OGG/Opus voice notes, not WAV.
  const note = await voiceNote(call, wav.bytes);
  return { data: note.data, type: note.type, seconds: wav.seconds, words };
}
// Channels whose provider connection the channel library makes in Node (all others run in its
// Python worker). Named one by one, so a channel id can never select any other class.
export function isNativeChannel(id) { return id === 'telegram' || id === 'discord'; }
export function nativeTransport(id, token) {
  switch (id) {
    case 'telegram': return new TelegramTransport(token);
    case 'discord': return new DiscordTransport(token);
    default: throw new Error(`No native transport for channel ${id}`);
  }
}
export function channelRuntimeState(id) { return runtimes.get(id)?.status() ?? 'restart_required'; }
export function refreshChannel(id) { void runtimes.get(id)?.refresh().catch(() => {}); }
export async function stopChannel(id) { await runtimes.get(id)?.stop(); }
export async function sendChannel(id, destination, text) {
  const runtime = runtimes.get(id);
  if (!runtime) throw new Error('Channel is unavailable');
  return runtime.send(destination, text);
}

/** Girru integration boundary: storage, identity and agent execution stay here. */
export async function registerChannelRoutes(fastify, api, id, options = {}) {
  if (!options.createTransport && !isNativeChannel(id)) throw new Error(`No transport for channel ${id}`);
  const db = api.db;
  db.exec(`CREATE TABLE IF NOT EXISTS channel_events (
    channel TEXT NOT NULL, conversation_id TEXT NOT NULL, id TEXT NOT NULL,
    sender_id TEXT NOT NULL, sender_name TEXT, content TEXT NOT NULL,
    timestamp TEXT NOT NULL, direction TEXT NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY (channel, conversation_id, id, direction)
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS channel_events_recent ON channel_events (channel, timestamp DESC)');
  let connector;
  let fingerprint = '';
  let stopped = false;
  let timer;
  let transition = Promise.resolve();
  const queues = new Map();
  const read = () => api.getConfig() || {};
  const enabled = () => db.prepare('SELECT enabled FROM extension_configs WHERE extension_id = ?').get(options.extensionId || id)?.enabled === 1;
  const configured = config => options.isConfigured ? options.isConfigured(config) : Boolean(config.bot_token);
  const values = value => Array.isArray(value) ? value.map(String) : String(value || '').split(',').map(v => v.trim()).filter(Boolean);
  const active = () => !stopped && channelLibraryAvailable() && enabled() && read().enabled !== false;
  const insert = (message, direction, state) => db.prepare(`INSERT OR IGNORE INTO channel_events
    (channel, conversation_id, id, sender_id, sender_name, content, timestamp, direction, state)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, message.conversationId, message.id,
      message.senderId, message.senderName || '', message.text, message.timestamp, direction, state).changes > 0;

  async function send(destination, text, senderId = 'bot') {
    if (!active() || !connector) throw new Error('Channel is disabled or unconfigured');
    const delivery = await connector.send(destination, text);
    insert({ ...delivery, senderId, senderName: 'Girru', text, timestamp: new Date().toISOString() }, 'outgoing', delivery.acknowledgement === 'adapter' ? 'accepted' : 'delivered');
    return delivery;
  }
  function allowed(message, config) {
    const senders = values(config.allowed_users);
    if (!senders.includes(message.senderId)) return false;
    if (id === 'discord' && (!values(config.allowed_channels).includes(message.conversationId)
      || (config.guild_id && config.guild_id !== message.guildId))) return false;
    if (options.requireChannels && !values(config.allowed_channels).includes(message.conversationId)) return false;
    return true;
  }
  async function receive(incoming) {
    const config = read();
    if (!active() || !allowed(incoming, config)) return;
    // CHAT-VOICE-01: a voice note becomes its words (written out here); the answer goes back as a voice note.
    const voice = channelVoice(incoming);
    let message = incoming;
    if (voice) {
      const seen = db.prepare(`SELECT 1 FROM channel_events WHERE channel = ? AND conversation_id = ? AND id = ? AND direction = 'incoming'`).get(id, incoming.conversationId, incoming.id);
      if (seen) return;
      const words = await voiceWords(voice.bytes);
      message = { ...incoming, text: words || '(A voice message that could not be written out. Ask them to type it or send it again.)' };
    }
    if (typeof message.text !== 'string' || !message.text) return;
    if (!insert(message, 'incoming', 'pending')) return;
    const key = `${message.conversationId}:${message.senderId}`;
    const previous = queues.get(key) || Promise.resolve();
    const work = previous.catch(() => {}).then(async () => {
      try {
        if (!active() || !allowed(message, read()) || JSON.stringify(config) !== JSON.stringify(read())) throw new Error('Channel access revoked');
        if (config.auto_reply === true) {
          if (!config.owner_user_id) throw new Error('Channel owner is not configured');
          const history = db.prepare(`SELECT content, direction FROM channel_events
            WHERE channel = ? AND conversation_id = ? AND state IN ('processed', 'delivered', 'accepted')
            AND sender_id = ? ORDER BY timestamp DESC LIMIT 20`)
            .all(id, message.conversationId, message.senderId).reverse()
            .map(row => ({ role: row.direction === 'incoming' ? 'user' : 'assistant', content: row.content }));
          // The turn runs with the restricted channel tool set; send tools may only
          // answer this conversation or a configured allowed channel.
          const response = await api.processChannelMessage(config.owner_user_id,
            `${id}:${message.conversationId}:${message.senderId}`, message.text, history,
            { channel: id, conversationId: message.conversationId, allowedDestinations: values(config.allowed_channels) });
          if (!active() || !allowed(message, read()) || JSON.stringify(config) !== JSON.stringify(read())) throw new Error('Channel access revoked');
          // Split plain text at provider limits; outbound mentions are disabled by the Discord transport.
          let spoken = false;
          if (voice && typeof connector?.canSendVoice === 'function' && connector.canSendVoice()) {
            try {
              const audio = await spokenReply(config.owner_user_id, response);
              if (!active() || !allowed(message, read())) throw new Error('Channel access revoked');
              const delivery = await connector.sendVoice(message.conversationId, { data: audio.data, type: audio.type, seconds: audio.seconds, text: response });
              insert({ ...delivery, conversationId: message.conversationId, senderId: message.senderId, senderName: 'Girru', text: response, timestamp: new Date().toISOString() }, 'outgoing', delivery.acknowledgement === 'adapter' ? 'accepted' : 'delivered');
              spoken = true;
            } catch { api.log('warn', `${id} voice reply failed; sent as text`); }
          }
          const size = Math.max(1, channelInfo(id).maxTextLength - 100);
          if (!spoken) for (let offset = 0; offset < response.length; offset += size) await send(message.conversationId, response.slice(offset, offset + size), message.senderId);
        }
        db.prepare(`UPDATE channel_events SET state = 'processed' WHERE channel = ? AND conversation_id = ? AND id = ? AND direction = 'incoming'`)
          .run(id, message.conversationId, message.id);
      } catch {
        db.prepare(`UPDATE channel_events SET state = 'failed' WHERE channel = ? AND conversation_id = ? AND id = ? AND direction = 'incoming'`)
          .run(id, message.conversationId, message.id);
        api.log('warn', `${id} inbound processing failed; inspect channel event state`);
      }
    });
    queues.set(key, work);
    await work;
    if (queues.get(key) === work) queues.delete(key);
  }

  function refresh() {
    transition = transition.catch(() => {}).then(async () => {
      if (stopped) return;
      const config = read();
      const next = createHash('sha256').update(JSON.stringify({ config, enabled: enabled() })).digest('hex');
      if (next === fingerprint) return;
      await connector?.disconnect();
      connector = undefined;
      fingerprint = next;
      if (!active() || !configured(config)) return;
      const createConnector = options.createConnector || ((channelId, transport, hooks) => new ChannelConnector(channelId, transport, hooks));
      const transport = options.createTransport ? options.createTransport(id, config) : nativeTransport(id, config.bot_token);
      connector = createConnector(id, transport, {
        receive, onError: operation => api.log('warn', `${id} ${operation} failed`),
      });
      await connector.connect();
    });
    return transition;
  }
  async function stop() {
    stopped = true;
    clearInterval(timer);
    await transition.catch(() => {});
    await connector?.disconnect();
    await Promise.allSettled(queues.values());
  }
  runtimes.set(id, { stop, send, refresh, status: () => stopped ? 'restart_required' : !active() ? 'disabled' : connector?.state || 'disconnected' });
  fastify.addHook('onReady', async () => {
    // Defer network startup so a bad provider credential does not prevent HTTP startup.
    timer = setInterval(() => { void refresh().catch(() => {}); }, 5000);
    timer.unref();
    void refresh().catch(() => {});
  });
  fastify.addHook('onClose', stop);
  // Every route reads the database or checks the caller, so each one has a limit
  // (CodeQL js/missing-rate-limiting). The app registers @fastify/rate-limit with
  // global: false; only routes with config.rateLimit are counted. Callers come
  // through the same-origin bridge (127.0.0.1), so one bucket per channel and route.
  const limit = (route, max) => ({ config: { rateLimit: { max, timeWindow: '1 minute',
    keyGenerator: request => `channel-${id}-${route}:${request.ip}`,
    errorResponseBuilder: () => ({ statusCode: 429, error: 'Too many requests', code: 'rate_limited', message: 'Too many channel requests. Please try again in a minute.' }) } } });
  fastify.addHook('preHandler', async (request, reply) => {
    try { api.authorizeChannelRequest(request); }
    catch { return reply.code(403).send({ error: 'Channel administration requires an active owner or admin account' }); }
  });
  fastify.get('/status', limit('status', 120), async () => {
    const stats = db.prepare(`SELECT COUNT(*) AS total, SUM(direction = 'incoming') AS incoming,
      SUM(direction = 'outgoing') AS outgoing, SUM(state = 'failed') AS failed FROM channel_events WHERE channel = ?`).get(id);
    return { configured: configured(read()), connected: active() && connector?.state === 'connected',
      state: connector?.state || 'disconnected', enabled: active(),
      stats: { total: stats.total || 0, totalMessages: stats.total || 0, incoming: stats.incoming || 0, outgoing: stats.outgoing || 0, failed: stats.failed || 0 } };
  });
  fastify.get('/config', limit('config-read', 120), async () => {
    if (options.redactConfig) return options.redactConfig(read());
    const { bot_token, ...config } = read();
    return { config, hasToken: Boolean(bot_token) };
  });
  fastify.put('/config', limit('config-write', 30), async (request, reply) => {
    const input = request.body?.config || request.body;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return reply.code(400).send({ error: 'Invalid channel configuration' });
    const current = read();
    const config = { ...current };
    for (const key of options.configKeys || ['bot_token', 'allowed_users', 'allowed_channels', 'guild_id', 'client_id', 'auto_reply']) {
      if (input[key] !== undefined && !(key === 'bot_token' && input[key] === '')) config[key] = input[key];
    }
    if ((options.validateConfig ? !options.validateConfig(config) : typeof config.bot_token !== 'string' || !config.bot_token.trim())
      || (config.auto_reply !== undefined && typeof config.auto_reply !== 'boolean')
      || ['guild_id', 'client_id'].some(key => config[key] !== undefined && typeof config[key] !== 'string')
      || ['allowed_users', 'allowed_channels'].some(key => config[key] !== undefined && typeof config[key] !== 'string' && !Array.isArray(config[key]))
      || ['allowed_users', 'allowed_channels'].some(key => Array.isArray(config[key]) && config[key].some(value => typeof value !== 'string'))) {
      return reply.code(400).send({ error: 'A bot token and valid access lists are required' });
    }
    config.owner_user_id = api.authorizeChannelRequest(request);
    api.setConfig(config);
    // Configuration is persisted even if the provider is temporarily unavailable.
    void refresh().catch(() => {});
    return { success: true, message: 'Settings saved. Connection will update in the background.' };
  });
  fastify.post('/connect', limit('connect', 20), async (_request, reply) => {
    if (!active() || !configured(read())) return reply.code(409).send({ error: 'Enable and configure the extension first' });
    fingerprint = '';
    try { await refresh(); return { success: connector?.state === 'connected' }; }
    catch { return reply.code(502).send({ error: 'Provider connection failed. Check credentials and provider settings.' }); }
  });
  fastify.post('/send', limit('send', 60), async (request, reply) => {
    const destination = id === 'telegram' ? request.body?.chatId : request.body?.channelId;
    const text = id === 'telegram' ? request.body?.text : request.body?.content;
    if (typeof destination !== 'string' || typeof text !== 'string' || !text.trim()
      || text.length > channelInfo(id).maxTextLength) return reply.code(400).send({ error: 'Invalid destination or message length' });
    try { const delivery = await send(destination, text); return { success: true, messageId: delivery.id }; }
    catch { return reply.code(502).send({ error: 'Message was not delivered. Check the channel connection.' }); }
  });
  fastify.get('/messages', limit('messages', 120), async request => {
    const limit = Math.max(1, Math.min(100, Number(request.query?.limit) || 20));
    const rows = db.prepare('SELECT * FROM channel_events WHERE channel = ? ORDER BY timestamp DESC LIMIT ?').all(id, Math.floor(limit));
    return { messages: rows.map(row => ({ ...row, chat_id: row.conversation_id, channel_id: row.conversation_id,
      text: row.content, from_username: row.sender_name, author_username: row.sender_name })) };
  });
  // Provider-authenticated polling/Gateway replaces unauthenticated legacy webhook ingestion.
  fastify.post('/webhook', limit('webhook', 30), async (_request, reply) => reply.code(410).send({ error: 'This channel uses a persistent provider connection' }));
}

export async function stopAllChannels(){await Promise.allSettled([...runtimes.keys()].map(stopChannel));runtimes.clear();}
