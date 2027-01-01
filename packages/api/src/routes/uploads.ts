import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { customAlphabet } from 'nanoid';
import { z } from 'zod';
import { media } from '@gif-nhi-hai/shared/db/schema';
import { db } from '../lib/db.js';
import { generateAiTags } from '../lib/ai-tagger.js';
import { transcodeGifToMp4 } from '../lib/ffmpeg-transcoder.js';
import { redis } from '../lib/redis.js';
import {
  createPresignedUploadUrl,
  getObjectBuffer,
  uploadBuffer,
  deleteObject,
} from '../lib/r2.js';
import { optimizeMedia } from '../lib/media-optimizer.js';
import { requireAuth } from '../hooks/auth.js';

const generateShortId = customAlphabet('23456789abcdefghjkmnpqrstuvwxyz', 6);

const MAX_BUCKET_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB hard kill-switch
const MAX_GIF_BYTES = 8 * 1024 * 1024;           // 8 MB
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;         // 5 MB

const ALLOWED_MIMES: Record<string, { ext: string; type: 'gif' | 'image'; maxBytes: number }> = {
  'image/gif': { ext: 'gif', type: 'gif', maxBytes: MAX_GIF_BYTES },
  'image/png': { ext: 'png', type: 'image', maxBytes: MAX_IMAGE_BYTES },
  'image/jpeg': { ext: 'jpg', type: 'image', maxBytes: MAX_IMAGE_BYTES },
  'image/webp': { ext: 'webp', type: 'image', maxBytes: MAX_IMAGE_BYTES },
};

const presignSchema = z.object({
  mimeType: z.string(),
  sizeBytes: z.number().int().positive(),
});

const publishSchema = z.object({
  title: z.string().trim().min(1).max(120),
  tags: z
    .array(z.string().trim().toLowerCase().min(1).max(32))
    .min(1, 'Add at least 1 tag')
    .max(15, 'Maximum 15 tags'),
});

async function getTotalStorageBytes(): Promise<number> {
  const cached = await redis.get('stats:storage_bytes');
  if (cached !== null) return Number(cached);

  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${media.sizeBytes}), 0)::bigint` })
    .from(media);

  const total = Number(row?.total ?? 0);
  await redis.set('stats:storage_bytes', total, 'EX', 300);
  return total;
}

export async function uploadRoutes(app: FastifyInstance) {
  // Step 1: Request presigned R2 PUT URL
  app.post(
    '/api/uploads/presign',
    {
      preHandler: [requireAuth],
      config: { rateLimit: { max: 15, timeWindow: '1 day' } },
    },
    async (req, reply) => {
      const parsed = presignSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid upload metadata' });
      }

      const { mimeType, sizeBytes } = parsed.data;
      const rule = ALLOWED_MIMES[mimeType];
      if (!rule) {
        return reply.status(400).send({ error: 'Unsupported file type (GIF, PNG, JPG, WebP only)' });
      }
      if (sizeBytes > rule.maxBytes) {
        return reply.status(413).send({
          error: `File too large. Max ${rule.maxBytes / (1024 * 1024)} MB for ${rule.type}`,
        });
      }

      // 8 GB hard kill-switch
      const usedBytes = await getTotalStorageBytes();
      if (usedBytes + sizeBytes > MAX_BUCKET_BYTES) {
        return reply.status(503).send({ error: 'Storage capacity limit reached' });
      }

      const shortId = generateShortId();
      const originalKey = `originals/${shortId}.${rule.ext}`;

      const [record] = await db
        .insert(media)
        .values({
          shortId,
          creatorId: req.user.userId,
          type: rule.type,
          status: 'pending',
          originalKey,
          mimeType,
          sizeBytes,
        })
        .returning({ id: media.id, shortId: media.shortId });

      const uploadUrl = await createPresignedUploadUrl(originalKey, mimeType, sizeBytes);

      return reply.status(201).send({
        mediaId: record.id,
        shortId: record.shortId,
        uploadUrl,
      });
    }
  );

  // Step 2: Optimize uploaded file & generate WebP preview
  app.post(
    '/api/uploads/:id/process',
    { preHandler: [requireAuth] },
    async (req, reply) => {
      const { id } = req.params as { id: string };

      const [item] = await db
        .select()
        .from(media)
        .where(and(eq(media.id, id), eq(media.creatorId, req.user.userId)))
        .limit(1);

      if (!item) {
        return reply.status(404).send({ error: 'Upload not found' });
      }
      if (item.status !== 'pending') {
        return reply.status(409).send({ error: `Upload already ${item.status}` });
      }

      let rawBuffer: Buffer;
      try {
        rawBuffer = await getObjectBuffer(item.originalKey);
      } catch {
        return reply.status(400).send({ error: 'File not found in storage. Upload it first.' });
      }

      try {
        const [result, ai, mp4Buffer] = await Promise.all([
        optimizeMedia(rawBuffer, item.type),
        generateAiTags(rawBuffer),
        item.type === 'gif' ? transcodeGifToMp4(rawBuffer) : Promise.resolve(null),
      ]);

      let previewKey = item.originalKey;
      let previewBytes = 0;

      if (result.previewBuffer && result.previewMimeType) {
        previewKey = `previews/${item.shortId}.webp`;
        await uploadBuffer(previewKey, result.previewBuffer, result.previewMimeType);
        previewBytes = result.previewBuffer.byteLength;
      }

      let mp4Key: string | null = null;
      let mp4Bytes = 0;

      if (mp4Buffer) {
        mp4Key = `mp4s/${item.shortId}.mp4`;
        await uploadBuffer(mp4Key, mp4Buffer, 'video/mp4');
        mp4Bytes = mp4Buffer.byteLength;
      }

      const totalBytes = rawBuffer.byteLength + previewBytes + mp4Bytes;

      await db
        .update(media)
        .set({
          status: 'ready',
          previewKey,
          mp4Key,
          width: result.width,
          height: result.height,
          sizeBytes: totalBytes,
        })
        .where(eq(media.id, item.id));

      await redis.incrby('stats:storage_bytes', totalBytes);

        const publicBase = process.env.R2_PUBLIC_URL!;
        return {
          mediaId: item.id,
          shortId: item.shortId,
          status: 'ready',
          width: result.width,
          height: result.height,
          originalUrl: `${publicBase}/${item.originalKey}`,
          previewUrl: `${publicBase}/${previewKey}`,
          mp4Url: mp4Key ? `${publicBase}/${mp4Key}` : null,
          suggestedTitle: ai.suggestedTitle,
          suggestedTags: ai.suggestedTags,
          savingsPercent:
            previewBytes > 0
              ? Math.round((1 - previewBytes / rawBuffer.byteLength) * 100)
              : 0,
        };
      } catch (err) {
        // Clean up corrupted/fake file from R2
        await deleteObject(item.originalKey).catch(() => {});
        await db.delete(media).where(eq(media.id, item.id));
        req.log.error({ err }, 'Media processing failed');
        return reply.status(422).send({ error: 'Invalid or corrupted image file' });
      }
    }
  );

  // Step 3: Publish with user-edited title & tags
  app.post(
    '/api/media/:id/publish',
    { preHandler: [requireAuth] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const parsed = publishSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten().fieldErrors });
      }

      const uniqueTags = [...new Set(parsed.data.tags)];
      const tagsText = uniqueTags.join(' ');

      const [updated] = await db
        .update(media)
        .set({
          title: parsed.data.title,
          tags: uniqueTags,
          tagsText,
          status: 'published',
        })
        .where(
          and(
            eq(media.id, id),
            eq(media.creatorId, req.user.userId),
            eq(media.status, 'ready')
          )
        )
        .returning();

      if (!updated) {
        return reply.status(404).send({ error: 'Media not found or not ready to publish' });
      }
      
      await redis.incr('cache:search:ver');

      return { media: updated };
    }
  );
}