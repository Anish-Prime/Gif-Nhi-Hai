import sharp from 'sharp';

const STATIC_PASSTHROUGH_BYTES = 100 * 1024; // 100 KB
const GIF_PASSTHROUGH_BYTES = 150 * 1024;    // 150 KB

export interface OptimizedResult {
  width: number;
  height: number;
  previewBuffer: Buffer | null; // null = passthrough (use originalKey directly)
  previewMimeType: string | null;
}

export async function optimizeMedia(
  input: Buffer,
  type: 'gif' | 'image'
): Promise<OptimizedResult> {
  const isGif = type === 'gif';
  const instance = sharp(input, { animated: isGif, limitInputPixels: 25_000_000 });
  const meta = await instance.metadata();

  const width = meta.width ?? 0;
  const height = isGif ? (meta.pageHeight ?? meta.height ?? 0) : (meta.height ?? 0);

  if (!width || !height) {
    throw new Error('Invalid or corrupted image file');
  }

  // Passthrough for already-tiny files
  const threshold = isGif ? GIF_PASSTHROUGH_BYTES : STATIC_PASSTHROUGH_BYTES;
  if (input.byteLength < threshold) {
    return { width, height, previewBuffer: null, previewMimeType: null };
  }

  if (isGif) {
    const previewBuffer = await sharp(input, { animated: true })
      .resize({ width: 480, withoutEnlargement: true })
      .webp({ quality: 75, effort: 4 })
      .toBuffer();

    return { width, height, previewBuffer, previewMimeType: 'image/webp' };
  }

  const previewBuffer = await sharp(input)
    .rotate() // Respect EXIF orientation
    .resize({ width: 1080, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();

  return { width, height, previewBuffer, previewMimeType: 'image/webp' };
}