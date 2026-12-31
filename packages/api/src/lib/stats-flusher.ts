import { eq, sql } from 'drizzle-orm';
import { media } from '@gif-nhi-hai/shared/db/schema';
import { db } from './db.js';
import { redis } from './redis.js';

async function drainHash(redisKey: string): Promise<Record<string, number>> {
  // Atomically read and clear the hash via MULTI/EXEC
  const results = await redis.multi().hgetall(redisKey).del(redisKey).exec();
  const raw = (results?.[0]?.[1] as Record<string, string>) ?? {};
  const counts: Record<string, number> = {};
  for (const [id, val] of Object.entries(raw)) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) counts[id] = num;
  }
  return counts;
}

export async function flushPendingStats() {
  const [views, copies] = await Promise.all([
    drainHash('stats:pending:views'),
    drainHash('stats:pending:copies'),
  ]);

  const ids = new Set([...Object.keys(views), ...Object.keys(copies)]);
  if (ids.size === 0) return;

  for (const id of ids) {
    const viewDelta = views[id] ?? 0;
    const copyDelta = copies[id] ?? 0;
    await db
      .update(media)
      .set({
        viewCount: sql`${media.viewCount} + ${viewDelta}`,
        copyCount: sql`${media.copyCount} + ${copyDelta}`,
      })
      .where(eq(media.id, id))
      .catch(() => {});
  }
}

export function startStatsFlusher(intervalMs = 30_000) {
  const timer = setInterval(() => {
    flushPendingStats().catch((err) => console.error('[StatsFlusher] Error:', err));
  }, intervalMs);
  timer.unref(); // Doesn't block graceful shutdown
  return timer;
}