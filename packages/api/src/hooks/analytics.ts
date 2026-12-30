import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { redis } from '../lib/redis.js';

const GUEST_COOKIE = 'gnh_gid';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export async function trackTraffic(req: FastifyRequest, reply: FastifyReply) {
  // Skip health checks
  if (req.url === '/health') return;

  let actorId: string;

  if (req.user?.userId) {
    actorId = `u:${req.user.userId}`;
  } else {
    let guestId = req.cookies[GUEST_COOKIE];
    if (!guestId) {
      guestId = crypto.randomUUID();
      reply.setCookie(GUEST_COOKIE, guestId, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 365, // 1 year
        secure: process.env.NODE_ENV === 'production',
      });
    }
    actorId = `g:${guestId}`;
  }

  const day = todayKey();
  // Non-blocking pipeline — never slows down the HTTP response
  redis
    .pipeline()
    .pfadd(`stats:dau:${day}`, actorId)
    .incr(`stats:req:${day}`)
    .expire(`stats:dau:${day}`, 60 * 60 * 24 * 90)
    .expire(`stats:req:${day}`, 60 * 60 * 24 * 90)
    .exec()
    .catch((err) => req.log.warn({ err }, 'Analytics pipeline failed'));
}