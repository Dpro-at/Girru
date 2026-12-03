/**
 * Memory API Routes
 *
 * RESTful endpoints for memory management
 */

import { actorOf } from '../../auth/auth-gate.js';
import { hideKeysInText, recordHiddenKeys } from '../../memory/hidden-keys.js';
import type { FastifyInstance } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { getMemoryStorage } from '../../memory/storage.js';
import { MEMORY_TYPES, isMemoryType } from '../../memory/types.js';
import { DrawerInputError, normalizeDrawer, ownerScopeFromInput, selectDrawers, type DrawerRef } from '../../memory/drawers.js';
import type { Memory, MemoryType, ImportanceLevel, MultiTierLayer } from '../../memory/types.js';
import { repositories } from '../../repositories/index.js';
import { requestMeta } from '../../repositories/audit.js';
import { ScopeError, actorOrReply, requireOwner, sendScopeError } from '../../repositories/scope.js';
import { searchAsAgent } from '../../memory/search-as-agent.js';
import { getEmbeddingService } from '../../memory/embedding.js';
import { MemoryCursorError } from '../../memory/display-page.js';
import { TopicKeyError, normalizeTopicKey, suggestTopicKey } from '../../memory/topic-key.js';
import { TopicKeyTakenError } from '../../memory/storage.js';
import { MemoryVersionConflictError } from '../../memory/learning.js';
import { readableMemory } from '../../memory/readable.js';

const MAX_CONTENT = 50_000;
const MAX_METADATA_JSON = 64 * 1024;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Editable memory fields (allowlist, S0-Q.17 review fix): content, summary,
 * type (one of MEMORY_TYPES), importance (1-10), metadata (object), tags
 * (strings). Anything else in the body is ignored. Returns an error string
 * for invalid values.
 */
function pickMemoryUpdates(body: unknown): { updates: Partial<Memory> } | { error: string } {
  const src = isPlainObject(body) ? body : {};
  const updates: Partial<Memory> = {};
  if (src.content !== undefined) {
    if (typeof src.content !== 'string' || !src.content.trim() || src.content.length > MAX_CONTENT) return { error: 'Invalid content' };
    updates.content = src.content;
  }
  if (src.summary !== undefined) {
    if (typeof src.summary !== 'string' || src.summary.length > 2000) return { error: 'Invalid summary' };
    updates.summary = src.summary;
  }
  if (src.type !== undefined) {
    if (!isMemoryType(src.type)) return { error: 'Invalid memory type' };
    updates.type = src.type;
  }
  if (src.importance !== undefined) {
    if (!Number.isInteger(src.importance) || (src.importance as number) < 1 || (src.importance as number) > 10) return { error: 'importance must be 1-10' };
    updates.importance = src.importance as ImportanceLevel;
  }
  if (src.metadata !== undefined) {
    if (!isPlainObject(src.metadata) || JSON.stringify(src.metadata).length > MAX_METADATA_JSON) return { error: 'Invalid metadata' };
    updates.metadata = src.metadata;
  }
  if (src.tags !== undefined) {
    if (!Array.isArray(src.tags) || src.tags.length > 50 || !src.tags.every(t => typeof t === 'string' && t.length <= 100)) return { error: 'Invalid tags' };
    updates.tags = src.tags as string[];
  }
  return { updates };
}

/**
 * CORE-03: drawers a recall request reads. Scope parameters `project`,
 * `task`, `people` (comma list) and `experience` (false to skip) select the
 * caller's own owner drawer + experience + only the named project/task/people
 * drawers. Returns null for invalid input.
 */
/** A found memory as the Memory page lists it (no vectors, no metadata beyond tags). */
export function memoryItemOf(m: Memory) {
  const tags = Array.isArray(m.metadata?.tags) ? (m.metadata.tags as unknown[]).filter((t): t is string => typeof t === 'string') : [];
  const created = m.createdAt instanceof Date ? m.createdAt : new Date(m.createdAt as unknown as string | number);
  return {
    id: m.id, type: m.type, content: m.content,
    importance: m.importance ?? (typeof m.importanceScore === 'number' ? Math.max(1, Math.min(10, Math.round(m.importanceScore * 10))) : 5),
    drawer: m.drawer ?? { kind: 'owner' }, layer: m.memoryLayer ?? null,
    createdAt: Number.isNaN(created.getTime()) ? new Date(0).toISOString() : created.toISOString(),
    tags, ...(m.topicKey ? { topicKey: m.topicKey } : {}),
    ...(m.sourceAgentId ? { sourceAgentId: m.sourceAgentId } : {}),
  };
}

/** Over this a search is slow and its answer says why. */
export const SLOW_SEARCH_MS = 250;
let searchedOnce = false;

/** MEM-SEARCH-TIME-01: the search time, which search ran, and (only when slow) why. */
export function searchTiming(totalMs: number, embedMs: number, mode: 'meaning' | 'words'): { tookMs: number; mode: 'meaning' | 'words'; slow?: 'helper-loading' | 'first-search' | 'slow' } {
  const first = !searchedOnce;
  searchedOnce = true;
  const tookMs = Math.max(0, Math.round(totalMs));
  if (tookMs <= SLOW_SEARCH_MS) return { tookMs, mode };
  return { tookMs, mode, slow: mode === 'meaning' && embedMs > tookMs / 2 ? 'helper-loading' : first ? 'first-search' : 'slow' };
}

function recallDrawers(input: Record<string, unknown>): { drawers: DrawerRef[] } | null {
  try {
    return { drawers: selectDrawers(ownerScopeFromInput(input)) };
  } catch (err) {
    if (err instanceof DrawerInputError) return null;
    throw err;
  }
}

/**
 * SECURITY (S0-Q.11): every /api/memory* route needs a valid bearer token of an
 * active user. The user always comes from the token; `userId` in the query or
 * body is ignored. Memories of other users answer 404 (there is no owner-wide
 * memory view). Server-wide maintenance (consolidation run, its log) is
 * owner-only.
 *
 * B1-core / B1.6: every route goes through the memory repository
 * (repositories/memory.ts, memory-recall.ts) with the request's actor, which
 * enforces "own memories only" (and owner-only maintenance) centrally.
 */
const memoryRepo = repositories.memory;

/** Repository 404s keep this route's message; other scope errors as sent. */
function memoryError(reply: import('fastify').FastifyReply, err: unknown) {
  if (err instanceof ScopeError && err.status === 404) return reply.code(404).send({ error: 'Memory not found' });
  if (err instanceof TopicKeyTakenError) return reply.code(409).send({ error: err.message, code: 'topic_key_taken', memoryId: err.holderId });
  return sendScopeError(reply, err);
}

export async function memoryRoutes(fastify: FastifyInstance,options:{skipLegacyInitialization?:boolean}={}) {
  // Initialize storage
  if(!options.skipLegacyInitialization)await getMemoryStorage().initialize();

  // Encapsulated to this plugin: applies to the memory routes only.
  fastify.addHook('preHandler', async (request, reply) => {
    if (!actorOf(request)) return reply.code(401).send({ error: 'Authentication required' });
  });

  fastify.get<{ Querystring: { cursor?: string } }>('/api/memory/page', async (request, reply) => {
    if (Object.keys(request.query).some(k => k !== 'cursor') || (request.query.cursor !== undefined && typeof request.query.cursor !== 'string')) return reply.code(400).send({ error: 'Invalid memory cursor' });
    try { return await memoryRepo.displayPage(actorOf(request), request.query.cursor); }
    catch (err) {
      if (err instanceof MemoryCursorError) return reply.code(400).send({ error: 'Invalid memory cursor' });
      return memoryError(reply, err);
    }
  });

  /** GET /api/memory - compatibility list; embeddings remain internal. */
  fastify.get('/api/memory', async (request, reply) => {
    let memories;
    try {
      memories = await memoryRepo.list(actorOf(request));
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      count: memories.length,
      memories: memories.map(({ embedding, embeddingModel, ...item }) => item)
    };
  });

  /**
   * GET /api/memory/topic-key?title= - Suggested stable topic key for a title
   * (CORE-MEM-TOPIC; pure, reads nothing). `key` is null when the title has
   * no letters or digits.
   */
  fastify.get<{ Querystring: { title?: unknown } }>('/api/memory/topic-key', async (request, reply) => {
    const title = request.query.title;
    if (typeof title !== 'string' || title.length > 500) return reply.code(400).send({ error: 'title is required (up to 500 characters)' });
    return { success: true, key: suggestTopicKey(title) };
  });

  /**
   * GET /api/memory/drawers - The caller's drawers with memory counts (CORE-03)
   */
  fastify.get('/api/memory/drawers', async (request, reply) => {
    try {
      return { success: true, drawers: await memoryRepo.drawers(actorOf(request)) };
    } catch (err) { return memoryError(reply, err); }
  });

  /**
   * GET /api/memory/:id - Get a specific memory
   */
  fastify.get<{ Params: { id: string } }>(
    '/api/memory/:id',
    async (request, reply) => {
      const { id } = request.params;

      let memory;
      try {
        memory = await memoryRepo.get(actorOf(request), id);
      } catch (err) { return memoryError(reply, err); }

      return {
        success: true,
        memory
      };
    }
  );

  /**
   * POST /api/memory - Create a new memory
   */
  fastify.post('/api/memory', async (request, reply) => {
    const body = { ...(request.body as object || {}) } as {
      type: MemoryType;
      content: string;
      importance?: number;
      metadata?: Record<string, any>;
      drawer?: unknown;
      topicKey?: unknown;
    };

    // CORE-MEM-TOPIC: optional stable topic key (normalized).
    let topicKey: string | null;
    try { topicKey = normalizeTopicKey(body.topicKey); } catch (err) {
      if (err instanceof TopicKeyError) return reply.code(400).send({ error: err.message });
      throw err;
    }

    // CORE-03: optional drawer { kind, key? }; default by type.
    let drawer: DrawerRef | undefined;
    if (body.drawer !== undefined && body.drawer !== null) {
      try {
        drawer = normalizeDrawer(body.drawer);
      } catch (err) {
        if (err instanceof DrawerInputError) return reply.code(400).send({ error: err.message });
        throw err;
      }
    }

    if (!body.type || !body.content) {
      return reply.code(400).send({
        error: 'type and content are required'
      });
    }
    // The type is part of the markdown file name: only known types.
    if (!isMemoryType(body.type)) {
      return reply.code(400).send({ error: 'Invalid memory type' });
    }
    if (typeof body.content !== 'string' || body.content.length > MAX_CONTENT) {
      return reply.code(400).send({ error: 'Invalid content' });
    }
    if (body.importance !== undefined && (!Number.isInteger(body.importance) || body.importance < 1 || body.importance > 10)) {
      return reply.code(400).send({ error: 'importance must be 1-10' });
    }
    if (body.metadata !== undefined && (!isPlainObject(body.metadata) || JSON.stringify(body.metadata).length > MAX_METADATA_JSON)) {
      return reply.code(400).send({ error: 'Invalid metadata' });
    }

    // MEM-READ-01 MR2: keys in what the owner remembers are hidden (key store + lock chip).
    let hiddenNew: Array<{ id: string; type: string }> = [];
    const keyOwner = actorOf(request)?.userId ?? null;
    if (keyOwner) {
      const h = await hideKeysInText(keyOwner, body.content, drawer ? (drawer.key ? `${drawer.kind}:${drawer.key}` : drawer.kind) : 'memory').catch(() => null);
      if (h) { body.content = h.text; hiddenNew = h.hidden; }
    }

    // Determine memory layer based on importance (same logic as memory_save tool)
    const importance = body.importance || 5;
    let memoryLayer: MultiTierLayer = 'working';
    let expiryTimestamp: number | null = Date.now() + (24 * 60 * 60 * 1000); // 24h default

    if (importance >= 8) {
      // High importance → Factual (permanent)
      memoryLayer = 'factual';
      expiryTimestamp = null; // Never expires
    } else if (importance >= 6) {
      // Medium importance → Experiential (90 days)
      memoryLayer = 'experiential';
      expiryTimestamp = Date.now() + (90 * 24 * 60 * 60 * 1000);
    }
    // Low importance stays in working memory (24h expiry)

    const draft: Omit<Memory, 'userId'> = {
      id: uuidv4(),
      type: body.type,
      content: body.content,
      importance: importance as ImportanceLevel,
      memoryLayer,
      importanceScore: importance / 10,
      consolidationStatus: 'pending',
      expiryTimestamp,
      status: 'active',
      metadata: body.metadata || {},
      createdAt: new Date(),
      lastAccessedAt: Date.now(),
      accessCount: 0,
      ...(drawer ? { drawer } : {}),
      ...(topicKey ? { topicKey } : {}),
    };

    // CORE-05: the account's own add, versioned (actor = the caller); the
    // owner of the memory is always the actor (repository). CORE-MEM-TOPIC:
    // a topic key the drawer already has updates that memory (new version).
    let result: { memory: Memory; updated: boolean };
    try {
      result = topicKey
        ? await memoryRepo.createOrUpdateTopic(actorOf(request), draft, 'api')
        : { memory: await memoryRepo.create(actorOf(request), draft, 'api'), updated: false };
    } catch (err) { return memoryError(reply, err); }
    if (hiddenNew.length && keyOwner) await recordHiddenKeys(keyOwner, result.memory.id, drawer ? (drawer.key ? `${drawer.kind}:${drawer.key}` : drawer.kind) : 'memory', hiddenNew).catch(() => undefined);

    return {
      success: true,
      memory: result.memory,
      ...(topicKey ? { updatedExisting: result.updated } : {}),
    };
  });

  /**
   * PUT /api/memory/:id - Update a memory
   */
  fastify.put<{ Params: { id: string } }>(
    '/api/memory/:id',
    async (request, reply) => {
      const { id } = request.params;
      try {
        await memoryRepo.assertAccess(actorOf(request), id);
      } catch (err) { return memoryError(reply, err); }
      // Allowlist of editable fields; identity and bookkeeping fields never change.
      const picked = pickMemoryUpdates(request.body);
      if ('error' in picked) {
        return reply.code(400).send({ error: picked.error });
      }
      const { updates } = picked;
      // MEM-READ-01 MR2: a key typed into a memory is hidden (key store + lock chip), never stored in plain text.
      let hiddenNow: Array<{ id: string; type: string }> = [];
      const keyOwner = actorOf(request)?.userId ?? null;
      if (typeof updates.content === 'string' && keyOwner) {
        const h = await hideKeysInText(keyOwner, updates.content, 'memory').catch(() => null);
        if (h) { updates.content = h.text; hiddenNow = h.hidden; }
      }
      // CORE-MEM-TOPIC: `topicKey` sets the key; null or '' clears it.
      const rawTopic = isPlainObject(request.body) ? request.body.topicKey : undefined;
      let topicKey: string | null | undefined;
      try { topicKey = rawTopic === undefined ? undefined : normalizeTopicKey(rawTopic); } catch (err) {
        if (err instanceof TopicKeyError) return reply.code(400).send({ error: err.message });
        throw err;
      }

      if (topicKey !== undefined) {
        try {
          await memoryRepo.setTopicKey(actorOf(request), id, topicKey);
        } catch (err) { return memoryError(reply, err); }
        if (Object.keys(updates).length === 0) {
          return { success: true, memory: await memoryRepo.get(actorOf(request), id) };
        }
      }

      // STORE-MAP-01 P3 (FD3e): `expectedVersion` refuses an edit made on an older version.
      const rawVersion = isPlainObject(request.body) ? request.body.expectedVersion : undefined;
      if (rawVersion !== undefined && !(Number.isInteger(rawVersion) && (rawVersion as number) >= 0)) return reply.code(400).send({ error: 'expectedVersion must be a whole number' });
      try {
        // CORE-05: baseline + new version, actor = the caller.
        const updated = await memoryRepo.update(actorOf(request), id, updates, 'api', rawVersion as number | undefined);
        if (hiddenNow.length && keyOwner) await recordHiddenKeys(keyOwner, id, 'memory', hiddenNow).catch(() => undefined);

        // MEM-TRUST-01 (B2): the list row's own title and lines, so the Memory page shows the saved text at once.
        return {
          success: true,
          memory: updated,
          ...(updated && typeof updated.content === 'string' ? { readable: readableMemory(updated.content) } : {})
        };
      } catch (err: any) {
        if (err instanceof MemoryVersionConflictError) return reply.code(409).send({ error: err.message, code: 'version_conflict', current: err.current });
        return reply.code(404).send({ error: 'Memory not found' });
      }
    }
  );

  /**
   * DELETE /api/memory/:id - Delete a memory
   */
  fastify.delete<{ Params: { id: string } }>(
    '/api/memory/:id',
    async (request, reply) => {
      const { id } = request.params;
      // CORE-05: the history keeps the old text (reversible); forget (CORE-07) removes everything.
      try {
        await memoryRepo.delete(actorOf(request), id, 'api');
      } catch (err) { return memoryError(reply, err); }

      return {
        success: true,
        message: 'Memory deleted'
      };
    }
  );

  /**
   * GET /api/memory/:id/versions - Version history of one own memory (CORE-05)
   */
  fastify.get<{ Params: { id: string } }>('/api/memory/:id/versions', async (request, reply) => {
    let versions;
    try {
      versions = await memoryRepo.versions(actorOf(request), request.params.id);
    } catch (err) { return memoryError(reply, err); }
    return { success: true, memoryId: request.params.id, versions };
  });

  /**
   * POST /api/memory/:id/forget - Forget one own memory completely (CORE-07):
   * row, version text, index rows, readable copies and exports. Only a
   * tombstone (id, time, actor) stays. Another user's memory -> 404.
   */
  fastify.post<{ Params: { id: string } }>('/api/memory/:id/forget', async (request, reply) => {
    let result;
    try {
      result = await memoryRepo.forget(actorOf(request), request.params.id);
    } catch (err) { return memoryError(reply, err); }
    if (!result) return reply.code(404).send({ error: 'Memory not found' });
    void repositories.audit.record(actorOf(request), {
      event_type: 'data.delete', event_category: 'data_modification', severity: 'info',
      resource_type: 'memory', resource_id: result.memoryId, action: 'memory.forget', success: true,
      metadata: { drawer: result.drawerId, cancelledProposals: result.cancelledProposals.length },
    }, requestMeta(request));
    return { success: true, forgotten: result };
  });

  /**
   * GET /api/memory/forgotten - The caller's tombstones (id, drawer, time, actor; no text)
   */
  fastify.get('/api/memory/forgotten', async (request, reply) => {
    try {
      return { success: true, tombstones: await memoryRepo.tombstones(actorOf(request)) };
    } catch (err) { return memoryError(reply, err); }
  });

  /**
   * POST /api/memory/search - Search own memories (Multi-Tier Memory filters)
   */
  fastify.post('/api/memory/search', async (request, reply) => {
    const body = { ...(request.body as object || {}) } as {
      query: string;
      type?: MemoryType;
      layer?: MultiTierLayer;
      limit?: number;
      minImportance?: number;
      minImportanceScore?: number;
    };

    if (!body.query) {
      return reply.code(400).send({
        error: 'query is required'
      });
    }
    // Browsing one's own memory searches every drawer; with scope parameters
    // (project/task/people/experience) it reads only those drawers (CORE-03).
    const input = body as Record<string, unknown>;
    const scoped = ['project', 'task', 'people', 'experience'].some((k) => input[k] !== undefined);
    const scope = scoped ? recallDrawers(input) : {};
    if (!scope) return reply.code(400).send({ error: 'Invalid drawer scope' });

    // MEM-SEARCH-TIME-01: the page shows how long the search took on this computer, and why when slow.
    const started = performance.now();
    let mode: 'meaning' | 'words' = 'words';
    let embedMs = 0;
    try {
      // The query's vector is cached, so the search below reuses it (this only tells which search ran).
      const q = await getEmbeddingService().embedQuery(body.query);
      mode = q.semantic ? 'meaning' : 'words';
      embedMs = performance.now() - started;
    } catch { /* the search below falls back to words by itself */ }
    const timing = () => searchTiming(performance.now() - started, embedMs, mode);

    // "As <agent>": exactly what that agent's memory_search finds in the owner's chat (owner only, read only).
    const asAgent = (body as Record<string, unknown>).asAgent;
    if (asAgent !== undefined) {
      const owner = actorOrReply(reply, actorOf(request), requireOwner);
      if (owner === null) return reply;
      const project = typeof input.project === 'string' && input.project ? input.project : null;
      let found;
      try {
        found = typeof asAgent === 'string' ? await searchAsAgent(owner.userId!, asAgent, body.query, project) : null;
      } catch (err) { return memoryError(reply, err); }
      if (!found) return reply.code(404).send({ error: 'Agent not found' });
      const memories = found.memories.map(memoryItemOf);
      return {
        success: true, count: memories.length, results: found.memories.map((memory) => ({ memory, similarity: null })), memories,
        documents: found.documents.map((d) => ({ file: d.file, page: d.page, heading: d.heading, text: d.text.slice(0, 600) })),
        as: found.agent, ...timing(),
      };
    }

    let results;
    try {
      results = await memoryRepo.search(actorOf(request), {
        ...scope,
        query: body.query,
        type: body.type,
        layer: body.layer,
        limit: body.limit,
        minImportance: body.minImportance as ImportanceLevel | undefined,
        minImportanceScore: body.minImportanceScore,
      });
    } catch (err) { return memoryError(reply, err); }

    // Live check (Phase 4 current first): an older memory that a newer one says changed or cancelled
    // ranks below it here too (the ⌘K box and Memory search), unless the question asks about the past.
    try {
      const { demoteOlderSiblings } = await import('../../memory/quality/recall.js');
      const { asksAboutThePast } = await import('../../memory/quality/intent.js');
      if (!asksAboutThePast(body.query) && results.length > 1) {
        const list = results.map((r: any, i: number) => ({ c: { m: r.memory, base: Number(r.similarity) || 0, why: 'search' as const }, score: Number(r.similarity) || 0, confidence: 0.6, i, r }));
        demoteOlderSiblings(list as never, Math.max(...list.map((x: { score: number }) => x.score)));
        results = list.sort((a: { score: number; i: number }, b: { score: number; i: number }) => b.score - a.score || a.i - b.i).map((x: { r: unknown }) => x.r) as typeof results;
      }
    } catch { /* keep the search order */ }

    return {
      success: true,
      count: results.length,
      results,
      // The Memory page and ⌘K shape (their contract also accepts `results`).
      memories: results.map((r: { memory: Memory }) => memoryItemOf(r.memory)),
      ...timing(),
    };
  });

  /**
   * POST /api/memory/extract - Extract memories from text
   */
  fastify.post('/api/memory/extract', async (request, reply) => {
    const body = { ...(request.body as object || {}) } as { text: string };

    if (!body.text || typeof body.text !== 'string') {
      return reply.code(400).send({
        error: 'text is required'
      });
    }

    // CORE-05: extracted items are classified; routine ones are saved, important
    // ones become proposals for the owner (or are not saved for other accounts).
    let outcome;
    try {
      outcome = await memoryRepo.extract(actorOf(request), body.text);
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      count: outcome.saved.length,
      memories: outcome.saved,
      proposals: outcome.proposed.map((p) => ({ id: p.id, drawerId: p.drawerId, reasons: p.reasons, status: p.status })),
      skipped: outcome.skipped,
    };
  });

  /**
   * GET /api/memory/relevant - Find relevant memories for a query
   */
  fastify.get('/api/memory/relevant', async (request, reply) => {
    const { query, limit } = request.query as {
      query: string;
      limit?: string;
    };

    if (!query) {
      return reply.code(400).send({
        error: 'query is required'
      });
    }
    // CORE-03: chat recall reads only the drawers of this turn (never "all").
    const scope = recallDrawers(request.query as Record<string, unknown>);
    if (!scope) return reply.code(400).send({ error: 'Invalid drawer scope' });

    let memories;
    try {
      memories = await memoryRepo.relevant(actorOf(request), query, limit ? parseInt(limit) : 5, scope.drawers);
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      count: memories.length,
      memories
    };
  });

  /**
   * GET /api/memory/summary - Memory summary of the caller
   */
  fastify.get('/api/memory/summary', async (request, reply) => {
    try {
      const summary = await memoryRepo.summary(actorOf(request));
      return { success: true, summary };
    } catch (err) { return memoryError(reply, err); }
  });

  /**
   * POST /api/memory/consolidate - Consolidate similar own memories
   */
  fastify.post('/api/memory/consolidate', async (request, reply) => {
    let consolidated: number;
    try {
      consolidated = await memoryRepo.consolidateDuplicates(actorOf(request));
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      consolidated,
      message: `Consolidated ${consolidated} duplicate memories`
    };
  });

  /**
   * GET /api/memory/types - Get all memory types
   */
  fastify.get('/api/memory/types', async (request, reply) => {
    return {
      success: true,
      types: MEMORY_TYPES
    };
  });

  // ============ Multi-Tier Memory System Endpoints ============

  /**
   * GET /api/memory/layers/stats - Get statistics for all memory layers
   */
  fastify.get('/api/memory/layers/stats', async (request, reply) => {
    try {
      const stats = await memoryRepo.layerStats(actorOf(request));
      return { success: true, stats };
    } catch (err) { return memoryError(reply, err); }
  });

  /**
   * POST /api/memory/layers/promote - Promote an own memory to the next layer
   */
  fastify.post('/api/memory/layers/promote', async (request, reply) => {
    const body = { ...(request.body as object || {}) } as {
      memoryId: string;
      targetLayer: 'experiential' | 'factual';
    };

    if (!body.memoryId || !body.targetLayer) {
      return reply.code(400).send({
        error: 'memoryId and targetLayer are required'
      });
    }

    let success = false;
    try {
      success = await memoryRepo.promote(actorOf(request), body.memoryId, body.targetLayer);
    } catch (err) { return memoryError(reply, err); }

    if (!success) {
      return reply.code(400).send({
        error: `Failed to promote memory to ${body.targetLayer} layer`
      });
    }

    return {
      success: true,
      message: `Memory promoted to ${body.targetLayer} layer`
    };
  });

  /**
   * POST /api/memory/layers/consolidate - Manually trigger memory consolidation
   * (runs across every user's memories: owner only)
   */
  fastify.post('/api/memory/layers/consolidate', async (request, reply) => {
    let result;
    try {
      result = await memoryRepo.runConsolidation(actorOf(request));
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      result,
      message: `Consolidated ${result.consolidated} memories, promoted ${result.promoted}, expired ${result.expired}`
    };
  });

  /**
   * GET /api/memory/layers/consolidate/log - Server-wide consolidation log (owner only)
   */
  fastify.get('/api/memory/layers/consolidate/log', async (request, reply) => {
    const { limit } = request.query as { limit?: string };
    let log;
    try {
      log = await memoryRepo.consolidationLog(actorOf(request), limit ? parseInt(limit) : 10);
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      count: log.length,
      log
    };
  });

  /**
   * GET /api/memory/layers/candidates - Get promotion candidates
   */
  fastify.get('/api/memory/layers/candidates', async (request, reply) => {
    let candidates;
    try {
      candidates = await memoryRepo.promotionCandidates(actorOf(request));
    } catch (err) { return memoryError(reply, err); }

    return {
      success: true,
      count: candidates.length,
      candidates
    };
  });

  /**
   * POST /api/memory/importance - Update memory importance score
   */
  fastify.post('/api/memory/importance', async (request, reply) => {
    const body = request.body as {
      memoryId: string;
      importanceScore: number;
    };

    if (!body.memoryId || body.importanceScore === undefined) {
      return reply.code(400).send({
        error: 'memoryId and importanceScore are required'
      });
    }

    let success: boolean;
    try {
      success = await memoryRepo.setImportanceScore(actorOf(request), body.memoryId, body.importanceScore);
    } catch (err) { return memoryError(reply, err); }

    if (!success) {
      return reply.code(404).send({ error: 'Memory not found' });
    }

    return {
      success: true,
      message: 'Importance score updated'
    };
  });
}
