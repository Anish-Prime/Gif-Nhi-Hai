import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { redis } from './lib/redis.js';
import { optionalAuth } from './hooks/auth.js';
import { trackTraffic } from './hooks/analytics.js';
import { authRoutes } from './routes/auth.js';
import { uploadRoutes } from './routes/uploads.js';
import { mediaRoutes } from './routes/media.js';
import { startStatsFlusher } from './lib/stats-flusher.js';

const app = Fastify({
  logger: true,
  trustProxy: true, // Accurate client IP behind Cloudflare Tunnel
});

await app.register(cors, {
  origin: ['http://localhost:5173', 'https://gifnhihai.anishprime.in'],
  credentials: true,
});

await app.register(cookie);

await app.register(jwt, {
  secret: process.env.JWT_SECRET!,
  cookie: {
    cookieName: 'token',
    signed: false,
  },
});

await app.register(rateLimit, {
  max: 120,
  timeWindow: '1 minute',
  redis,
});

// Attach user if logged in, then record DAU + request count
app.addHook('onRequest', optionalAuth);
app.addHook('onRequest', trackTraffic);

app.get('/health', async () => ({ status: 'ok' }));

await app.register(authRoutes);
await app.register(uploadRoutes);
await app.register(mediaRoutes);

startStatsFlusher();

const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: '0.0.0.0' });