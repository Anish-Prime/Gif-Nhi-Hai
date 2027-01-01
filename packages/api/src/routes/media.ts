import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { media, users } from '@gif-nhi-hai/shared/db/schema';
import { db } from '../lib/db.js';
import { redis } from '../lib/redis.js';
import { parseSearchQuery } from '../lib/search-parser.js';

const searchQuerySchema = z.object({
  q: z.string().max(120).optional().default(''),
  type: z.enum(['all', 'gif', 'image']).optional().default('all'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(24),
});

const trackSchema = z.object({
  event: z.enum(['view', 'copy']),
});

interface CursorPayload {
  createdAt: string;
  id: string;
}

function encodeCursor(row: { createdAt: Date; id: string }): string {
  return Buffer.from(
    JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id })
  ).toString('base64url');
}

function decodeCursor(raw?: string): CursorPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof parsed.createdAt === 'string' && typeof parsed.id === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function serializeMedia(row: {
  id: string;
  shortId: string;
  title: string;
  tags: string[];
  type: 'gif' | 'image';
  originalKey: string;
  previewKey: string | null;
  mp4Key: string | null;
  width: number | null;
  height: number | null;
  viewCount: number;
  copyCount: number;
  createdAt: Date;
  creatorHandle: string;
}) {
  const base = process.env.R2_PUBLIC_URL!;
  return {
    id: row.id,
    shortId: row.shortId,
    title: row.title,
    tags: row.tags,
    type: row.type,
    originalUrl: `${base}/${row.originalKey}`,
    previewUrl: `${base}/${row.previewKey ?? row.originalKey}`,
    mp4Url: row.mp4Key ? `${base}/${row.mp4Key}` : null,
    width: row.width,
    height: row.height,
    viewCount: row.viewCount,
    copyCount: row.copyCount,
    creatorHandle: row.creatorHandle,
    createdAt: row.createdAt.toISOString(),
  };
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function mediaRoutes(app: FastifyInstance) {
  // 1. Unified Search & Feed (supports #id, @creator, FTS + pg_trgm fuzzy, cursor pagination, Redis cache-aside)
  app.get('/api/media/search', async (req, reply) => {
    const parsedParams = searchQuerySchema.safeParse(req.query);
    if (!parsedParams.success) {
      return reply.status(400).send({ error: 'Invalid query parameters' });
    }

    const { q, type, cursor, limit } = parsedParams.data;

    // Cache-aside lookup using O(1) version key
    const cacheVer = (await redis.get('cache:search:ver')) ?? '0';
    const queryHash = crypto
      .createHash('sha1')
      .update(`${q.toLowerCase()}|${type}|${cursor ?? ''}|${limit}`)
      .digest('hex');
    const cacheKey = `cache:search:v${cacheVer}:${queryHash}`;

    const cached = await redis.get(cacheKey);
    if (cached) {
      reply.header('X-Cache', 'HIT');
      return JSON.parse(cached);
    }

    const parsed = parseSearchQuery(q);
    const conditions = [eq(media.status, 'published')];

    if (type !== 'all') {
      conditions.push(eq(media.type, type));
    }

    // Mode A: Direct O(1) #shortId lookup
    if (parsed.shortId) {
      conditions.push(eq(media.shortId, parsed.shortId));
    }

    // Mode B: @creator filter
    if (parsed.creatorHandle) {
      conditions.push(eq(users.handle, parsed.creatorHandle));
    }

    // Mode C: Full-Text Search (weighted title/tags) + Trigram fuzzy fallback
    let rankExpr = sql<number>`0`;
    if (parsed.terms) {
      const ftsVector = sql`(setweight(to_tsvector('english', ${media.title}), 'A') || setweight(to_tsvector('english', ${media.tagsText}), 'B'))`;
      const ftsQuery = sql`websearch_to_tsquery('english', ${parsed.terms})`;

      conditions.push(
        or(
            sql`${ftsVector} @@ ${ftsQuery}`,
            sql`${parsed.terms} <% ${media.tagsText}`,
            sql`${parsed.terms} <% ${media.title}`
        )!
        );

        rankExpr = sql<number>`(
        ts_rank_cd(${ftsVector}, ${ftsQuery}) * 2.0
        + greatest(word_similarity(${parsed.terms}, ${media.title}), word_similarity(${parsed.terms}, ${media.tagsText}))
        )`;
    }

    // Keyset cursor pagination (used on feed / creator browse)
    const decoded = decodeCursor(cursor);
    if (decoded && !parsed.terms) {
      const cursorDate = new Date(decoded.createdAt);
      conditions.push(
        or(
          lt(media.createdAt, cursorDate),
          and(eq(media.createdAt, cursorDate), lt(media.id, decoded.id))
        )!
      );
    }

    const rows = await db
      .select({
        id: media.id,
        shortId: media.shortId,
        title: media.title,
        tags: media.tags,
        type: media.type,
        originalKey: media.originalKey,
        previewKey: media.previewKey,
        mp4Key: media.mp4Key,
        width: media.width,
        height: media.height,
        viewCount: media.viewCount,
        copyCount: media.copyCount,
        createdAt: media.createdAt,
        creatorHandle: users.handle,
      })
      .from(media)
      .innerJoin(users, eq(media.creatorId, users.id))
      .where(and(...conditions))
      .orderBy(
        ...(parsed.terms ? [desc(rankExpr), desc(media.createdAt)] : [desc(media.createdAt), desc(media.id)])
      )
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor =
      hasMore && !parsed.terms ? encodeCursor(pageRows[pageRows.length - 1]) : null;

    const payload = {
      items: pageRows.map(serializeMedia),
      nextCursor,
      hasMore,
      parsed,
    };

    await redis.set(cacheKey, JSON.stringify(payload), 'EX', 60);
    reply.header('X-Cache', 'MISS');
    return payload;
  });

  // 2. Single Media Lookup by #shortId
  app.get('/api/media/:shortId', async (req, reply) => {
    const { shortId } = req.params as { shortId: string };
    const cleanId = shortId.replace(/^#/, '').toLowerCase();

    const [row] = await db
      .select({
        id: media.id,
        shortId: media.shortId,
        title: media.title,
        tags: media.tags,
        type: media.type,
        originalKey: media.originalKey,
        previewKey: media.previewKey,
        mp4Key: media.mp4Key,
        width: media.width,
        height: media.height,
        viewCount: media.viewCount,
        copyCount: media.copyCount,
        createdAt: media.createdAt,
        creatorHandle: users.handle,
      })
      .from(media)
      .innerJoin(users, eq(media.creatorId, users.id))
      .where(and(eq(media.shortId, cleanId), eq(media.status, 'published')))
      .limit(1);

    if (!row) {
      return reply.status(404).send({ error: 'Media not found' });
    }

    return { media: serializeMedia(row) };
  });

  // 3. Track View / Copy (non-blocking Redis ZINCRBY for trending + HINCRBY for DB flush)
  app.post('/api/media/:id/track', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = trackSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid event type' });
    }

    const day = todayKey();
    const weight = parsed.data.event === 'copy' ? 3 : 1; // Copies signal stronger engagement than views
    const hashKey = parsed.data.event === 'copy' ? 'stats:pending:copies' : 'stats:pending:views';

    redis
      .pipeline()
      .zincrby(`stats:trending:${day}`, weight, id)
      .expire(`stats:trending:${day}`, 60 * 60 * 24 * 14)
      .hincrby(hashKey, id, 1)
      .exec()
      .catch((err) => req.log.warn({ err }, 'Track pipeline failed'));

    return reply.status(202).send({ ok: true });
  });

  // 4. Trending Feed (Redis Sorted Set → hydrated from Postgres, cached 30s)
  app.get('/api/media/trending', async (_req, reply) => {
    const cacheKey = 'cache:trending:v1';
    const cached = await redis.get(cacheKey);
    if (cached) {
      reply.header('X-Cache', 'HIT');
      return JSON.parse(cached);
    }

    const day = todayKey();
    const topIds = await redis.zrevrange(`stats:trending:${day}`, 0, 23);

    let items: ReturnType<typeof serializeMedia>[] = [];

    if (topIds.length > 0) {
      const rows = await db
        .select({
          id: media.id,
          shortId: media.shortId,
          title: media.title,
          tags: media.tags,
          type: media.type,
          originalKey: media.originalKey,
          previewKey: media.previewKey,
          mp4Key: media.mp4Key,
          width: media.width,
          height: media.height,
          viewCount: media.viewCount,
          copyCount: media.copyCount,
          createdAt: media.createdAt,
          creatorHandle: users.handle,
        })
        .from(media)
        .innerJoin(users, eq(media.creatorId, users.id))
        .where(and(inArray(media.id, topIds), eq(media.status, 'published')));

      const byId = new Map(rows.map((r) => [r.id, r]));
      items = topIds
        .map((id) => byId.get(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r))
        .map(serializeMedia);
    }

    // Fallback to newest published items if today's trending set is empty
    if (items.length === 0) {
      const fallback = await db
        .select({
          id: media.id,
          shortId: media.shortId,
          title: media.title,
          tags: media.tags,
          type: media.type,
          originalKey: media.originalKey,
          previewKey: media.previewKey,
          mp4Key: media.mp4Key,
          width: media.width,
          height: media.height,
          viewCount: media.viewCount,
          copyCount: media.copyCount,
          createdAt: media.createdAt,
          creatorHandle: users.handle,
        })
        .from(media)
        .innerJoin(users, eq(media.creatorId, users.id))
        .where(eq(media.status, 'published'))
        .orderBy(desc(media.copyCount), desc(media.createdAt))
        .limit(24);

      items = fallback.map(serializeMedia);
    }

    const payload = { items };
    await redis.set(cacheKey, JSON.stringify(payload), 'EX', 30);
    reply.header('X-Cache', 'MISS');
    return payload;
  });

  // 5. Lightweight Live Analytics Overview (HyperLogLog DAU + Daily Requests)
  app.get('/api/stats/overview', async () => {
    const day = todayKey();
    const [dau, requestsToday, storageBytes] = await Promise.all([
      redis.pfcount(`stats:dau:${day}`),
      redis.get(`stats:req:${day}`),
      redis.get('stats:storage_bytes'),
    ]);

    const [counts] = await db
    .select({
        totalMedia: sql<number>`count(*) filter (where ${media.status} = 'published')::int`,
        totalBytes: sql<number>`coalesce(sum(${media.sizeBytes}), 0)::bigint`,
    })
    .from(media);

    const usedBytes = storageBytes !== null ? Number(storageBytes) : Number(counts?.totalBytes ?? 0);

    return {
      date: day,
      dau,
      requestsToday: Number(requestsToday ?? 0),
      totalPublishedMedia: counts?.totalMedia ?? 0,
      storageUsedMB: Number(((Number(storageBytes ?? 0)) / (1024 * 1024)).toFixed(2)),
    };
  });
}