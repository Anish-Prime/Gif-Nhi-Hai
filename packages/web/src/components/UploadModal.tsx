import { useState } from 'react';
import { X, Upload, Sparkles, Loader2, Plus } from 'lucide-react';
import { api, type ProcessResponse } from '../lib/api';

interface UploadModalProps {
  onClose: () => void;
  onPublished: () => void;
}

export function UploadModal({ onClose, onPublished }: UploadModalProps) {
  const [step, setStep] = useState<'select' | 'uploading' | 'edit'>('select');
  const [statusText, setStatusText] = useState('');
  const [processed, setProcessed] = useState<ProcessResponse | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setStep('uploading');

    try {
      setStatusText('Requesting presigned R2 upload URL...');
      const { mediaId, uploadUrl } = await api.presign(file.type, file.size);

      setStatusText('Uploading directly to Cloudflare R2...');
      await api.uploadToR2(uploadUrl, file);

      setStatusText('Optimizing WebP preview & generating AI tags...');
      const result = await api.processUpload(mediaId);

      setProcessed(result);
      setTitle(result.suggestedTitle || file.name.replace(/\.[^.]+$/, ''));
      setTags(result.suggestedTags);
      setStep('edit');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
      setStep('select');
    }
  };

  const addTag = () => {
    const clean = tagInput.trim().toLowerCase().replace(/^#/, '');
    if (clean && !tags.includes(clean) && tags.length < 15) {
      setTags([...tags, clean]);
    }
    setTagInput('');
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!processed) return;
    if (tags.length === 0) {
      setError('Add at least 1 tag before publishing');
      return;
    }

    setError(null);
    setPublishing(true);
    try {
      await api.publishMedia(processed.mediaId, title.trim(), tags);
      onPublished();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-zinc-100">Upload GIF or Reaction Image</h2>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'select' && (
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-zinc-700 hover:border-emerald-500 rounded-xl p-10 cursor-pointer transition bg-zinc-950/50">
            <Upload className="w-8 h-8 text-emerald-400 mb-3" />
            <span className="text-sm font-medium text-zinc-200">
              Click to choose a GIF, PNG, JPG, or WebP
            </span>
            <span className="text-xs text-zinc-500 mt-1">
              Max 8 MB for GIFs · 5 MB for images
            </span>
            <input
              type="file"
              accept="image/gif,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
            />
          </label>
        )}

        {step === 'uploading' && (
          <div className="py-12 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-sm text-zinc-300">{statusText}</p>
          </div>
        )}

        {step === 'edit' && processed && (
          <form onSubmit={handlePublish} className="space-y-4">
            <div className="flex gap-4 items-start">
              <img
                src={processed.previewUrl}
                alt="Preview"
                className="w-28 h-28 object-cover rounded-lg border border-zinc-800 bg-zinc-950 shrink-0"
              />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">
                    #{processed.shortId}
                  </span>
                  {processed.savingsPercent > 0 && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      -{processed.savingsPercent}% WebP preview
                    </span>
                  )}
                </div>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Reaction title"
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Tags (AI-suggested — edit or add your own)</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-zinc-800 text-zinc-200"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => setTags(tags.filter((t) => t !== tag))}
                      className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder="Add tag and press Enter..."
                  className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={addTag}
                  className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={publishing}
              className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold py-2.5 rounded-lg transition cursor-pointer"
            >
              {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
              Publish to GifNhiHai
            </button>
          </form>
        )}

        {error && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2.5">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}