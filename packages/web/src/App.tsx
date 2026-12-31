import { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Upload,
  Copy,
  Check,
  Download,
  Flame,
  LogOut,
  User as UserIcon,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { api, copyMediaToClipboard, type MediaItem, type User } from './lib/api';
import { AuthModal } from './components/AuthModal';
import { UploadModal } from './components/UploadModal';

type Tab = 'all' | 'gif' | 'image' | 'trending';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [tab, setTab] = useState<Tab>('all');

  const [items, setItems] = useState<MediaItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedKind, setCopiedKind] = useState<'image' | 'url'>('url');
  const [showAuth, setShowAuth] = useState(false);
  const [showUpload, setShowUpload] = useState(false);

  // Restore session silently
  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null));
  }, []);

  // 250ms debounce on search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const fetchFeed = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'trending' && !debouncedQuery) {
        const res = await api.trending();
        setItems(res.items);
        setNextCursor(null);
        setHasMore(false);
      } else {
        const res = await api.search({
          q: debouncedQuery,
          type: tab === 'trending' ? 'all' : tab,
        });
        setItems(res.items);
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
      }
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, tab]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.search({
        q: debouncedQuery,
        type: tab === 'trending' ? 'all' : tab,
        cursor: nextCursor,
      });
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCopy = async (item: MediaItem) => {
    const kind = await copyMediaToClipboard(item);
    setCopiedId(item.id);
    setCopiedKind(kind);
    setTimeout(() => setCopiedId((curr) => (curr === item.id ? null : curr)), 1800);
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <button
            onClick={() => {
              setQuery('');
              setTab('all');
            }}
            className="flex items-center gap-2 font-bold text-lg tracking-tight shrink-0 cursor-pointer"
          >
            <Sparkles className="w-5 h-5 text-emerald-400" />
            <span>
              Gif<span className="text-emerald-400">Nhi</span>Hai
            </span>
          </button>

          {/* Search Input */}
          <div className="flex-1 max-w-xl relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search reactions, @creator, or #id (e.g. @anish angry)...'
              className="w-full bg-zinc-900 border border-zinc-800 rounded-full pl-10 pr-4 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Auth / Upload Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <>
                <button
                  onClick={() => setShowUpload(true)}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                </button>
                <button
                  onClick={() => setQuery(`@${user.handle}`)}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 hover:border-zinc-700 cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5 text-emerald-400" />@{user.handle}
                </button>
                <button
                  onClick={handleLogout}
                  title="Sign out"
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-semibold px-3.5 py-2 rounded-lg transition cursor-pointer"
              >
                Sign In / Upload
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Filter Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'gif', label: 'GIFs' },
              { id: 'image', label: 'Reaction Images' },
              { id: 'trending', label: 'Trending', icon: Flame },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition cursor-pointer shrink-0 ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {'icon' in t && <t.icon className="w-3.5 h-3.5" />}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Masonry Grid */}
        {loading ? (
          <div className="py-24 flex justify-center">
            <Loader2 className="w-7 h-7 text-emerald-400 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-24 text-center space-y-2">
            <p className="text-zinc-400 text-sm">No reactions found for "{debouncedQuery}".</p>
            <p className="text-zinc-500 text-xs">
              Try searching a tag, <span className="font-mono">@creator</span>, or{' '}
              <span className="font-mono">#shortId</span>.
            </p>
          </div>
        ) : (
          <>
            <div className="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-4 space-y-4">
              {items.map((item) => {
                const isCopied = copiedId === item.id;
                return (
                  <div
                    key={item.id}
                    className="break-inside-avoid group relative rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800/80 hover:border-zinc-700 transition"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-auto block bg-zinc-950"
                    />

                    {/* Hover Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition flex flex-col justify-between p-2.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-zinc-300">
                          #{item.shortId}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/70 text-[10px] uppercase text-emerald-400 font-semibold">
                          {item.type}
                        </span>
                      </div>

                      <div className="space-y-2">
                        <div>
                          <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                          <button
                            onClick={() => setQuery(`@${item.creatorHandle}`)}
                            className="text-[11px] text-zinc-300 hover:text-emerald-400 cursor-pointer"
                          >
                            @{item.creatorHandle}
                          </button>
                        </div>

                        <div className="flex gap-1.5">
                          <button
                            onClick={() => handleCopy(item)}
                            className="flex-1 flex items-center justify-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold py-1.5 rounded-md transition cursor-pointer"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                {copiedKind === 'image' ? 'Image Copied' : 'Link Copied'}
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy
                              </>
                            )}
                          </button>
                          <a
                            href={item.originalUrl}
                            download={`${item.shortId}.${item.type === 'gif' ? 'gif' : 'webp'}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => api.track(item.id, 'copy')}
                            title="Download original"
                            className="p-1.5 bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 rounded-md"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-4">
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="flex items-center gap-2 px-5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-200 cursor-pointer"
                >
                  {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Load More
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onSuccess={setUser} />}
      {showUpload && (
        <UploadModal onClose={() => setShowUpload(false)} onPublished={fetchFeed} />
      )}
    </div>
  );
}