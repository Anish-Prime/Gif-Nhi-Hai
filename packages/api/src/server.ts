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

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

await app.register(cors, {
  origin: (origin, cb) => {
    // Allow non-browser clients (curl/k6), configured web origins, and browser extensions
    if (
      !origin ||
      allowedOrigins.includes(origin) ||
      origin.startsWith('chrome-extension://') ||
      origin.startsWith('moz-extension://')
    ) {
      cb(null, true);
      return;
    }
    cb(new Error('Not allowed by CORS'), false);
  },
  credentials: true,
  maxAge: 86400,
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