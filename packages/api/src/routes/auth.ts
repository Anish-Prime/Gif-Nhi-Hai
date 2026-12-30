import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { users } from '@gif-nhi-hai/shared/db/schema';
import { db } from '../lib/db.js';
import { requireAuth } from '../hooks/auth.js';

const registerSchema = z.object({
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,20}$/, 'Handle must be 3-20 lowercase letters, numbers, or underscores'),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
});

const loginSchema = z.object({
  identifier: z.string().trim().toLowerCase().min(1), // email or @handle
  password: z.string().min(1),
});

const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: 60 * 60 * 24 * 7, // 7 days
  secure: process.env.NODE_ENV === 'production',
};

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/register', async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten().fieldErrors });
    }

    const { handle, email, password } = parsed.data;

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.handle, handle), eq(users.email, email)))
      .limit(1);

    if (existing.length > 0) {
      return reply.status(409).send({ error: 'Handle or email is already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const [created] = await db
      .insert(users)
      .values({ handle, email, passwordHash })
      .returning({ id: users.id, handle: users.handle, email: users.email });

    const token = app.jwt.sign({ userId: created.id, handle: created.handle });
    reply.setCookie('token', token, COOKIE_OPTS);

    return reply.status(201).send({ user: created });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid credentials format' });
    }

    const { identifier, password } = parsed.data;
    const cleanHandle = identifier.replace(/^@/, '');

    const [user] = await db
      .select()
      .from(users)
      .where(or(eq(users.email, identifier), eq(users.handle, cleanHandle)))
      .limit(1);

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return reply.status(401).send({ error: 'Invalid email/handle or password' });
    }

    const token = app.jwt.sign({ userId: user.id, handle: user.handle });
    reply.setCookie('token', token, COOKIE_OPTS);

    return { user: { id: user.id, handle: user.handle, email: user.email } };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie('token', { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: [requireAuth] }, async (req) => {
    return { user: req.user };
  });
}