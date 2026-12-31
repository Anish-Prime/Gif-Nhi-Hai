export const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export interface User {
  userId?: string;
  id?: string;
  handle: string;
  email?: string;
}

export interface MediaItem {
  id: string;
  shortId: string;
  title: string;
  tags: string[];
  type: 'gif' | 'image';
  originalUrl: string;
  previewUrl: string;
  width: number | null;
  height: number | null;
  viewCount: number;
  copyCount: number;
  creatorHandle: string;
  createdAt: string;
}

export interface SearchResponse {
  items: MediaItem[];
  nextCursor: string | null;
  hasMore: boolean;
  parsed: {
    shortId: string | null;
    creatorHandle: string | null;
    terms: string;
  };
}

export interface ProcessResponse {
  mediaId: string;
  shortId: string;
  status: string;
  originalUrl: string;
  previewUrl: string;
  suggestedTitle: string;
  suggestedTags: string[];
  savingsPercent: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data.error === 'string'
        ? data.error
        : data.message || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: User }>('/api/auth/me'),
  login: (identifier: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  register: (handle: string, email: string, password: string) =>
    request<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ handle, email, password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  search: (params: { q?: string; type?: string; cursor?: string | null }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.type && params.type !== 'all') qs.set('type', params.type);
    if (params.cursor) qs.set('cursor', params.cursor);
    return request<SearchResponse>(`/api/media/search?${qs.toString()}`);
  },

  trending: () => request<{ items: MediaItem[] }>('/api/media/trending'),

  track: (id: string, event: 'view' | 'copy') =>
    fetch(`${API_BASE}/api/media/${id}/track`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event }),
    }).catch(() => {}),

  presign: (mimeType: string, sizeBytes: number) =>
    request<{ mediaId: string; shortId: string; uploadUrl: string }>('/api/uploads/presign', {
      method: 'POST',
      body: JSON.stringify({ mimeType, sizeBytes }),
    }),

  uploadToR2: async (uploadUrl: string, file: File) => {
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
    if (!res.ok) throw new Error(`Direct R2 upload failed (${res.status})`);
  },

  processUpload: (mediaId: string) =>
    request<ProcessResponse>(`/api/uploads/${mediaId}/process`, { method: 'POST' }),

  publishMedia: (mediaId: string, title: string, tags: string[]) =>
    request<{ media: MediaItem }>(`/api/media/${mediaId}/publish`, {
      method: 'POST',
      body: JSON.stringify({ title, tags }),
    }),
};

/** Copies image blob for static images (paste directly into chats), or CDN URL for GIFs */
export async function copyMediaToClipboard(item: MediaItem): Promise<'image' | 'url'> {
  api.track(item.id, 'copy');

  if (item.type === 'image' && typeof ClipboardItem !== 'undefined') {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = item.originalUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d')?.drawImage(img, 0, 0);

      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );

      if (pngBlob) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        return 'image';
      }
    } catch {
      // Fall through to URL copy if CORS/clipboard blocks blob write
    }
  }

  await navigator.clipboard.writeText(item.originalUrl);
  return 'url';
}