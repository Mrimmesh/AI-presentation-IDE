import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { JobExecutionContext } from '../core/job-queue.js';
import type { JobQuality, TextSlide, VideoSlide } from '../core/model.js';
import type { ProjectStore } from '../core/project-store.js';
import {
  createTemporaryDirectory,
  readTemporaryFile,
  removeTemporaryDirectory,
  writeTemporaryFile,
} from '../core/node-file-system.js';
import { TemplateService } from '../core/template-service.js';

export interface BuildMetadata {
  inputHash: string;
  builderMode: 'mock';
  builtAt: string;
  pageCount: number | null;
  quality?: JobQuality;
}

export class MockBuilder {
  constructor(private readonly store: ProjectStore) {}

  async buildText(
    slide: TextSlide,
    inputHash: string,
    context: JobExecutionContext,
  ): Promise<BuildMetadata> {
    const sourcePath = `slides/${slide.id}/${slide.source}`;
    const source = await this.store.readText(sourcePath);
    const pageCount = 1 + [...source.matchAll(/\\pause\b/g)].length;
    const wrapper = new TemplateService().createTextWrapper(slide);
    await this.store.writeTextAtomic(`slides/${slide.id}/build/_wrapper.tex`, wrapper);

    context.setProgress(0.25);
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.HelveticaBold);
    document.setTitle(slide.title);
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      if (context.signal.aborted) throw abortError();
      const page = document.addPage([1280, 720]);
      page.drawText('MOCK BUILD', {
        x: 345,
        y: 335,
        size: 62,
        font,
        color: rgb(0.78, 0.19, 0.16),
      });
      page.drawText(slide.title, {
        x: 72,
        y: 610,
        size: 30,
        font,
        color: rgb(0.12, 0.17, 0.24),
      });
      page.drawText(`Placeholder page ${pageIndex + 1} of ${pageCount}`, {
        x: 72,
        y: 52,
        size: 15,
        font,
        color: rgb(0.32, 0.36, 0.42),
      });
    }

    const metadata: BuildMetadata = {
      inputHash,
      builderMode: 'mock',
      builtAt: new Date().toISOString(),
      pageCount,
    };
    context.setProgress(0.8);
    await this.store.writeBinaryAtomic(
      `slides/${slide.id}/build/slide.pdf`,
      await document.save(),
    );
    context.setProgress(1);
    return metadata;
  }

  async buildVideo(
    slide: VideoSlide,
    quality: JobQuality,
    inputHash: string,
    context: JobExecutionContext,
  ): Promise<BuildMetadata> {
    const ffmpegPath = getFfmpegPath();
    const dimensions = quality === 'high'
      ? { width: 1280, height: 720 }
      : { width: 640, height: 360 };
    const poster = createPoster(dimensions.width, dimensions.height);
    const temporaryDirectory = await createTemporaryDirectory('slideforge-mock-');
    const posterPath = join(temporaryDirectory, 'poster.png');
    const videoPath = join(temporaryDirectory, `scene.${quality}.mp4`);

    try {
      await writeTemporaryFile(posterPath, poster);
      context.setProgress(0.2);
      await runFfmpeg(
        ffmpegPath,
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-loop',
          '1',
          '-framerate',
          '10',
          '-i',
          posterPath,
          '-t',
          '2',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          videoPath,
        ],
        context,
      );
      if (context.signal.aborted) throw abortError();

      const metadata: BuildMetadata = {
        inputHash,
        builderMode: 'mock',
        builtAt: new Date().toISOString(),
        pageCount: null,
        quality,
      };
      context.setProgress(0.8);
      await this.store.writeBinaryAtomic(`slides/${slide.id}/build/poster.png`, poster);
      await this.store.writeBinaryAtomic(
        `slides/${slide.id}/build/scene.${quality}.mp4`,
        await readTemporaryFile(videoPath),
      );
      context.setProgress(1);
      return metadata;
    } finally {
      await removeTemporaryDirectory(temporaryDirectory);
    }
  }

}

function getFfmpegPath(): string {
  const resolvedPath: unknown = createRequire(import.meta.url)('ffmpeg-static');
  if (typeof resolvedPath !== 'string') {
    throw new Error('The bundled FFmpeg binary is unavailable for this platform.');
  }
  return resolvedPath;
}

function abortError(): Error {
  const error = new Error('Build was cancelled.');
  error.name = 'AbortError';
  return error;
}

async function runFfmpeg(
  executable: string,
  args: string[],
  context: JobExecutionContext,
): Promise<void> {
  if (context.signal.aborted) throw abortError();

  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-16_384);
    });
    const onAbort = (): void => {
      child.kill();
    };
    context.signal.addEventListener('abort', onAbort, { once: true });
    child.once('error', (error) => {
      context.signal.removeEventListener('abort', onAbort);
      reject(error);
    });
    child.once('close', (code) => {
      context.signal.removeEventListener('abort', onAbort);
      if (context.signal.aborted) {
        reject(abortError());
      } else if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Mock video generation failed with exit code ${String(code)}: ${stderr}`));
      }
    });
  });
}

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
};

function createPoster(width: number, height: number): Buffer {
  const scale = Math.max(1, Math.floor(height / 36));
  const label = 'MOCK VIDEO';
  const labelWidth = label.length * 6 * scale - scale;
  const labelHeight = 7 * scale;
  const startX = Math.floor((width - labelWidth) / 2);
  const startY = Math.floor((height - labelHeight) / 2);
  const pixels = Buffer.alloc(width * height * 3);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inBand = y > height * 0.35 && y < height * 0.65;
      const offset = (y * width + x) * 3;
      pixels[offset] = inBand ? 38 : 22;
      pixels[offset + 1] = inBand ? 54 : 32;
      pixels[offset + 2] = inBand ? 73 : 46;
    }
  }

  for (const [characterIndex, character] of [...label].entries()) {
    const glyph = GLYPHS[character];
    if (!glyph) continue;
    for (const [rowIndex, row] of glyph.entries()) {
      for (const [columnIndex, pixel] of [...row].entries()) {
        if (pixel !== '1') continue;
        const xStart = startX + characterIndex * 6 * scale + columnIndex * scale;
        const yStart = startY + rowIndex * scale;
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const offset = ((yStart + dy) * width + xStart + dx) * 3;
            pixels[offset] = 241;
            pixels[offset + 1] = 190;
            pixels[offset + 2] = 74;
          }
        }
      }
    }
  }

  const scanlines = Buffer.alloc(height * (1 + width * 3));
  for (let row = 0; row < height; row += 1) {
    const target = row * (1 + width * 3);
    scanlines[target] = 0;
    pixels.copy(scanlines, target + 1, row * width * 3, (row + 1) * width * 3);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunk(type: string, contents: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const data = Buffer.concat([typeBytes, contents]);
  const chunk = Buffer.alloc(12 + contents.length);
  chunk.writeUInt32BE(contents.length, 0);
  data.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(data), 8 + contents.length);
  return chunk;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
