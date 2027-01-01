import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  timestamp,
  pgEnum,
  index,
} from 'drizzle-orm/pg-core';

export const mediaTypeEnum = pgEnum('media_type', ['gif', 'image']);
export const mediaStatusEnum = pgEnum('media_status', ['pending', 'ready', 'published']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  handle: varchar('handle', { length: 24 }).notNull().unique(), // lowercase, e.g., "anish"
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const media = pgTable(
  'media',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shortId: varchar('short_id', { length: 8 }).notNull().unique(), // "#a8f2k9" lookup
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 120 }).notNull().default(''),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    tagsText: text('tags_text').notNull().default(''), // space-joined tags for FTS + trigram
    type: mediaTypeEnum('type').notNull(),
    status: mediaStatusEnum('status').notNull().default('pending'),
    originalKey: text('original_key').notNull(),       // R2 object key
    previewKey: text('preview_key'),                   // Optimized WebP preview key
    mp4Key: text('mp4_key'),
    mimeType: varchar('mime_type', { length: 64 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    viewCount: integer('view_count').notNull().default(0),
    copyCount: integer('copy_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    // Cursor pagination index (newest first)
    index('idx_media_published_cursor').on(table.status, table.createdAt, table.id),
    // Creator filter (@handle)
    index('idx_media_creator').on(table.creatorId, table.status),
    // Weighted Full-Text Search GIN index (Title = A, Tags = B)
    index('idx_media_fts').using(
      'gin',
      sql`(setweight(to_tsvector('english', ${table.title}), 'A') || setweight(to_tsvector('english', ${table.tagsText}), 'B'))`
    ),
  ]
);