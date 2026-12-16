/**
 * Shrinks a photo away from the page, so that slow phones keep scrolling and animating while
 * it works. Answers null whenever the original should be sent instead: it is small already,
 * too large to decode safely, not an image, or this browser cannot draw outside the page.
 */
// Only the constants: the package's index would bring all its schemas into the worker.
import { IMAGE_MAX_PIXELS } from '@bookpadel/shared/constants';
import { HEADER_BYTES, imageSize, resizeSteps, targetSize, type ImageKind, type Size } from './sizes.ts';

export interface ResizeRequest {
  id: number;
  file: File;
  kind: ImageKind;
}

export interface ResizeReply {
  id: number;
  image: Blob | null;
}

/** Barely visible, and the server compresses it once more. */
const JPEG_QUALITY = 0.9;

const tooLarge = (size: Size) => size.width * size.height > IMAGE_MAX_PIXELS;

async function resize(file: File, kind: ImageKind): Promise<Blob | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  // Decoding takes four bytes a pixel: what the server refuses could take a phone's memory.
  const stored = imageSize(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));
  if (stored && tooLarge(stored)) return null;

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  let source: ImageBitmap | OffscreenCanvas = bitmap;
  try {
    const target = targetSize(kind, bitmap);
    if (!target || tooLarge(bitmap)) return null;
    for (const step of resizeSteps(bitmap, target)) {
      const canvas = new OffscreenCanvas(step.width, step.height);
      const context = canvas.getContext('2d');
      if (!context) return null;
      // A JPEG has no transparency: without this it would turn black.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, step.width, step.height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(source, 0, 0, step.width, step.height);
      release(source);
      source = canvas;
    }
    return await (source as OffscreenCanvas).convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  } finally {
    release(source);
    bitmap.close();
  }
}

/** Gives the pixels back at once; Safari keeps a canvas's memory until its size changes. */
function release(image: ImageBitmap | OffscreenCanvas) {
  if (image instanceof ImageBitmap) {
    image.close();
  } else {
    image.width = 0;
    image.height = 0;
  }
}

self.addEventListener('message', async (event: MessageEvent<ResizeRequest>) => {
  const { id, file, kind } = event.data;
  let image: Blob | null = null;
  try {
    image = await resize(file, kind);
  } catch {
    // Not an image, or not enough memory: the server decides about the original.
  }
  self.postMessage({ id, image } satisfies ResizeReply);
});
