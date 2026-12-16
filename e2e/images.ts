import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { expect, type Locator, type Page, type Route } from '@playwright/test';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (data: Buffer) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

/** A PNG of random colours, which does not compress: about 3 bytes a pixel. */
export function noisyPng(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) randomBytes(width * 3).copy(rows, y * (width * 3 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Stored 2000×1000, tagged by the camera to show as a 1000×2000 portrait. */
export const rotatedJpeg = () => readFileSync(new URL('./fixtures/rotated.jpg', import.meta.url));

/**
 * Size and type of the file in the next upload to this path, to see what the browser really
 * sent. Playwright only keeps the body of a file upload while a route is in its way.
 */
export function nextUpload(page: Page, path: string): Promise<{ bytes: number; type: string | undefined; hasExif: boolean }> {
  return new Promise((resolve) => {
    const handler = async (route: Route) => {
      const body = route.request().postDataBuffer() ?? Buffer.alloc(0);
      await route.continue();
      await page.unroute(`**${path}`, handler);
      const text = body.toString('latin1');
      resolve({ bytes: body.length, type: /Content-Type: (\S+)/i.exec(text)?.[1], hasExif: text.includes('Exif\0\0') });
    };
    void page.route(`**${path}`, handler);
  });
}

export async function expectSize(image: Locator, width: number, height: number) {
  await expect(image).toHaveJSProperty('naturalWidth', width);
  await expect(image).toHaveJSProperty('naturalHeight', height);
}
