import type { FastifyReply, FastifyRequest } from 'fastify';

export interface AuthPayload {
  userId: string;
  handle: string;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthPayload;
    user: AuthPayload;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.status(401).send({ error: 'Authentication required' });
  }
}

export async function optionalAuth(req: FastifyRequest) {
  try {
    await req.jwtVerify();
  } catch {
    // Anonymous reader — continue without req.user
  }
}