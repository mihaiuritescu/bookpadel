import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PDF_MAX_BYTES } from '@bookpadel/shared';
import type { FastifyRequest } from 'fastify';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../errors.ts';

/** Files with personal data. Unlike pictures they have no public address: every download is checked. */
export class PdfFiles {
  constructor(private readonly dir: string) {}

  async saveUpload(request: FastifyRequest): Promise<string> {
    const upload = await request.file({ limits: { fileSize: PDF_MAX_BYTES } });
    if (!upload) throw new AppError(400, 'pdf_invalid');
    const content = await upload.toBuffer().catch(() => {
      throw new AppError(413, 'pdf_too_large');
    });
    if (!content.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new AppError(400, 'pdf_invalid');
    const file = `${uuidv7()}.pdf`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, file), content);
    return file;
  }

  read(file: string): Promise<Buffer> {
    return readFile(join(this.dir, file));
  }

  async remove(file: string): Promise<void> {
    await rm(join(this.dir, file), { force: true });
  }
}
