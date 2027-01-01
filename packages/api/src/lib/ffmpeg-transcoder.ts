import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Concurrency-1 queue so parallel GIF uploads never spike RAM on a 1 GB VM
let queueTail: Promise<void> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queueTail.then(task, task);
  queueTail = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

export function transcodeGifToMp4(gifBuffer: Buffer): Promise<Buffer | null> {
  return enqueue(async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gnh-mp4-'));
    const inputPath = path.join(tmpDir, 'in.gif');
    const outputPath = path.join(tmpDir, 'out.mp4');

    try {
      await fs.writeFile(inputPath, gifBuffer);

      // Even dimensions (-2) + yuv420p + faststart are required for WhatsApp/browser playback
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-i',
          inputPath,
          '-movflags',
          '+faststart',
          '-pix_fmt',
          'yuv420p',
          '-vf',
          "scale='min(480,iw)':-2:flags=lanczos",
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '28',
          '-an',
          outputPath,
        ],
        { timeout: 15_000 }
      );

      return await fs.readFile(outputPath);
    } catch (err) {
      console.error('[FFmpeg] MP4 transcode failed:', err instanceof Error ? err.message : err);
      return null;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });
}