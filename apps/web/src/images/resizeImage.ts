import type { ResizeReply, ResizeRequest } from './resize.worker.ts';
import type { ImageKind } from './sizes.ts';

/** A slow phone needs a few seconds for a large photo. Past this the server does the work. */
const TIMEOUT_MS = 20_000;

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, (image: Blob | null) => void>();

/** Everyone waiting gets their original back, and the next photo starts a fresh worker. */
function stopWorker() {
  worker?.terminate();
  worker = null;
  for (const done of waiting.values()) done(null);
  waiting.clear();
}

function startWorker(): Worker {
  // Started on the first photo, not with the page.
  const started = new Worker(new URL('./resize.worker.ts', import.meta.url), { type: 'module' });
  started.addEventListener('message', (event: MessageEvent<ResizeReply>) => {
    waiting.get(event.data.id)?.(event.data.image);
    waiting.delete(event.data.id);
  });
  // A worker that fails to load or runs out of memory.
  started.addEventListener('error', stopWorker);
  return started;
}

/**
 * The photo shrunk to what the server keeps, as a JPEG, or the original when it is small
 * already or cannot be shrunk here. The work happens off the page, which stays responsive.
 */
export async function resizeImage(file: File, kind: ImageKind): Promise<File> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return file;
  let image: Blob | null;
  try {
    worker ??= startWorker();
    const id = nextId++;
    const running = worker;
    image = await new Promise<Blob | null>((resolve) => {
      const timer = setTimeout(() => {
        // A worker that hangs keeps its memory: stop it rather than leave it running.
        if (worker === running) stopWorker();
        resolve(null);
      }, TIMEOUT_MS);
      waiting.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      running.postMessage({ id, file, kind } satisfies ResizeRequest);
    });
  } catch {
    return file;
  }
  if (!image) return file;
  const extension = image.type === 'image/jpeg' ? 'jpg' : (image.type.split('/')[1] ?? 'img');
  const name = `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.${extension}`;
  return new File([image], name, { type: image.type });
}
