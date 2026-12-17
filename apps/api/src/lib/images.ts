import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AVATAR_SIZE, CLUB_PHOTO_BOX, IMAGE_MAX_PIXELS } from '@bookpadel/shared';
import type { FastifyRequest } from 'fastify';
import sharp, { type ResizeOptions } from 'sharp';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../errors.ts';
import { createQueue } from './queue.ts';

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

const SIZES = {
  avatars: { width: AVATAR_SIZE, height: AVATAR_SIZE, fit: 'cover' },
  clubs: { ...CLUB_PHOTO_BOX, fit: 'inside', withoutEnlargement: true },
} as const satisfies Record<string, ResizeOptions>;
type ImageKind = keyof typeof SIZES;

/**
 * One big photo can need hundreds of megabytes and a thread for over a second. In turns, a few
 * of them cannot take all the memory or all of Node's threads.
 */
const inTurn = createQueue(1);

export const imageUrl = (kind: ImageKind, file: string) => `/api/uploads/${kind}/${file}`;

/** Keeps files on disk for now. Moving to S3 only means replacing this class. */
export class ImageStore {
  constructor(private readonly uploadsDir: string) {}

  /**
   * The upload is always decoded and re-encoded. That proves it is an image and
   * drops metadata such as the GPS position phones add to photos.
   */
  async saveUpload(kind: ImageKind, request: FastifyRequest): Promise<string> {
    const upload = await request.file();
    if (!upload) throw new AppError(400, 'image_invalid');
    const content = await upload.toBuffer();
    let image: Buffer;
    try {
      image = await inTurn(async () => {
        const source = sharp(content, { limitInputPixels: IMAGE_MAX_PIXELS });
        const { format } = await source.metadata();
        if (!format || !ALLOWED_FORMATS.has(format)) throw new Error(`Unsupported format: ${format}`);
        return source.rotate().resize(SIZES[kind]).webp({ quality: 82 }).toBuffer();
      });
    } catch {
      throw new AppError(400, 'image_invalid');
    }
    const file = `${uuidv7()}.webp`;
    await mkdir(join(this.uploadsDir, kind), { recursive: true });
    await writeFile(join(this.uploadsDir, kind, file), image);
    return file;
  }

  read(kind: ImageKind, file: string): Promise<Buffer> {
    return readFile(join(this.uploadsDir, kind, file));
  }

  async remove(kind: ImageKind, file: string): Promise<void> {
    await rm(join(this.uploadsDir, kind, file), { force: true });
  }
}
