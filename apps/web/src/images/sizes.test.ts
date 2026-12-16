import { describe, expect, it } from 'vitest';
import { imageSize, resizeSteps, targetSize } from './sizes.ts';

const size = (width: number, height: number) => ({ width, height });

describe('targetSize', () => {
  it('fits club photos into the box the server keeps', () => {
    expect(targetSize('club', size(8160, 6120))).toEqual(size(1600, 1200));
    expect(targetSize('club', size(6120, 8160))).toEqual(size(900, 1200));
    expect(targetSize('club', size(4000, 1000))).toEqual(size(1600, 400));
  });

  it('keeps twice the avatar square on the short side', () => {
    expect(targetSize('avatar', size(4000, 3000))).toEqual(size(1067, 800));
    expect(targetSize('avatar', size(3000, 4000))).toEqual(size(800, 1067));
    expect(targetSize('avatar', size(12000, 1000))).toEqual(size(9600, 800));
  });

  it('leaves photos that are small enough alone', () => {
    expect(targetSize('club', size(1600, 1200))).toBeNull();
    expect(targetSize('club', size(1200, 900))).toBeNull();
    expect(targetSize('avatar', size(5000, 800))).toBeNull();
    expect(targetSize('avatar', size(1, 1))).toBeNull();
  });
});

describe('resizeSteps', () => {
  it('halves while it can, then ends at the target', () => {
    expect(resizeSteps(size(8160, 6120), size(1600, 1200))).toEqual([size(4080, 3060), size(2040, 1530), size(1600, 1200)]);
    expect(resizeSteps(size(4000, 3000), size(1067, 800))).toEqual([size(2000, 1500), size(1067, 800)]);
  });

  it('ends on a halving that lands on the target', () => {
    expect(resizeSteps(size(3200, 2400), size(1600, 1200))).toEqual([size(1600, 1200)]);
  });

  it('goes straight to a target more than half the size', () => {
    expect(resizeSteps(size(2000, 1500), size(1600, 1200))).toEqual([size(1600, 1200)]);
  });
});

describe('imageSize', () => {
  const bytes = (...parts: (number[] | string)[]) =>
    new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part)));
  const be16 = (n: number) => [n >> 8, n & 0xff];
  const be32 = (n: number) => [...be16(Math.floor(n / 65536)), ...be16(n % 65536)];
  const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, n >> 16];

  it('reads a JPEG after its metadata', () => {
    const exif = [0xff, 0xe1, ...be16(2 + 20), ...new Array<number>(20).fill(0xff)];
    const frame = (marker: number) => [0xff, marker, ...be16(17), 8, ...be16(6120), ...be16(8160), 3, ...new Array<number>(9).fill(0)];
    expect(imageSize(bytes([0xff, 0xd8], exif, frame(0xc0)))).toEqual(size(8160, 6120));
    expect(imageSize(bytes([0xff, 0xd8], exif, [0xff], frame(0xc2)))).toEqual(size(8160, 6120));
    // A Huffman table is not a frame, though its marker is in the same range.
    const table = [0xff, 0xc4, ...be16(2 + 8), ...new Array<number>(8).fill(0)];
    expect(imageSize(bytes([0xff, 0xd8], table, frame(0xc1)))).toEqual(size(8160, 6120));
  });

  it('gives up on a JPEG whose size is not where it should be', () => {
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xda, 0, 8], new Array<number>(20).fill(0)))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0x12, 0x34], new Array<number>(20).fill(0)))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe1, ...be16(5000)], new Array<number>(20).fill(0)))).toBeNull();
  });

  it('reads a PNG', () => {
    const png = bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(100_000), be32(70_000));
    expect(imageSize(png)).toEqual(size(100_000, 70_000));
  });

  it('reads each kind of WebP', () => {
    const riff = (chunk: string, ...body: number[][]) => bytes('RIFF', [0, 0, 0, 0], 'WEBP', chunk, [0, 0, 0, 0], ...body);
    const lossy = riff('VP8 ', [0, 0, 0], [0x9d, 0x01, 0x2a], [5000 & 0xff, 5000 >> 8], [3000 & 0xff, 3000 >> 8]);
    expect(imageSize(lossy)).toEqual(size(5000, 3000));
    const packed = 9999 | (16383 << 14); // width and height minus one, 14 bits each
    const lossless = riff('VP8L', [0x2f], [packed & 0xff, (packed >>> 8) & 0xff, (packed >>> 16) & 0xff, packed >>> 24]);
    expect(imageSize(lossless)).toEqual(size(10_000, 16_384));
    const extended = riff('VP8X', [0, 0, 0, 0], le24(9_999), le24(19_999));
    expect(imageSize(extended)).toEqual(size(10_000, 20_000));
  });

  it('knows nothing about anything else', () => {
    expect(imageSize(bytes('not an image'))).toBeNull();
    expect(imageSize(bytes('GIF89a', [0, 0, 0, 0]))).toBeNull();
    expect(imageSize(new Uint8Array())).toBeNull();
  });
});
