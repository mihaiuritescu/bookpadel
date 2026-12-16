import { AVATAR_SIZE, CLUB_PHOTO_BOX } from '@bookpadel/shared/constants';

export type ImageKind = 'avatar' | 'club';

export interface Size {
  width: number;
  height: number;
}

/**
 * The size to send for a photo of this size, or null when it is small enough already.
 * Club photos fit the box the server keeps. Avatars keep twice the side of the server's
 * square on their short side, so its crop still has detail to spare.
 */
export function targetSize(kind: ImageKind, { width, height }: Size): Size | null {
  const scale =
    kind === 'club'
      ? Math.min(1, CLUB_PHOTO_BOX.width / width, CLUB_PHOTO_BOX.height / height)
      : Math.min(1, (2 * AVATAR_SIZE) / Math.min(width, height));
  if (scale >= 1) return null;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Halves the size while that stays at least the target, then ends at the target. A canvas
 * shrinking a photo five times in one go skips most pixels in some browsers, which shows as
 * jagged lines and moiré on nets and fences. Each half blends about four pixels into one.
 */
export function resizeSteps(from: Size, to: Size): Size[] {
  const steps: Size[] = [];
  let current = from;
  while (current.width / 2 >= to.width && current.height / 2 >= to.height) {
    current = { width: Math.round(current.width / 2), height: Math.round(current.height / 2) };
    steps.push(current);
  }
  const last = steps.at(-1);
  if (last?.width !== to.width || last.height !== to.height) steps.push(to);
  return steps;
}

/** How much of the file to read for `imageSize`: a phone's metadata can come before the size. */
export const HEADER_BYTES = 1024 * 1024;

/**
 * The stored size of a JPEG, PNG or WebP image, read from its first bytes without decoding it.
 * Null for anything else. The orientation a phone writes does not change the number of pixels.
 */
export function imageSize(bytes: Uint8Array): Size | null {
  const at = (i: number) => bytes[i] ?? 0;
  const u16be = (i: number) => (at(i) << 8) | at(i + 1);
  const u24le = (i: number) => at(i) | (at(i + 1) << 8) | (at(i + 2) << 16);
  const text = (i: number, length: number) => String.fromCharCode(...bytes.subarray(i, i + length));

  if (at(0) === 0xff && at(1) === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (at(i) !== 0xff) return null;
      const marker = at(i + 1);
      if (marker === 0xff) {
        i += 1; // Padding before a marker.
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        i += 2; // Markers without a length.
        continue;
      }
      // Start of frame, except the markers in the same range that are something else.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: u16be(i + 7), height: u16be(i + 5) };
      }
      if (marker === 0xda) return null; // Image data started without a size.
      i += 2 + u16be(i + 2);
    }
    return null;
  }
  if (text(1, 3) === 'PNG' && text(12, 4) === 'IHDR') {
    const u32be = (i: number) => u16be(i) * 65536 + u16be(i + 2);
    return { width: u32be(16), height: u32be(20) };
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    switch (text(12, 4)) {
      case 'VP8 ':
        return { width: (at(26) | (at(27) << 8)) & 0x3fff, height: (at(28) | (at(29) << 8)) & 0x3fff };
      case 'VP8L':
        return {
          width: 1 + (((at(22) & 0x3f) << 8) | at(21)),
          height: 1 + (((at(24) & 0x0f) << 10) | (at(23) << 2) | ((at(22) & 0xc0) >> 6)),
        };
      case 'VP8X':
        return { width: 1 + u24le(24), height: 1 + u24le(27) };
    }
  }
  return null;
}
