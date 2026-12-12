import type { FastifyBaseLogger } from 'fastify';

/**
 * Work the response does not wait for. Used where waiting would reveal, through
 * response times, whether an account exists.
 */
export class BackgroundTasks {
  private readonly running = new Set<Promise<void>>();

  constructor(private readonly log: FastifyBaseLogger) {}

  run(name: string, task: () => Promise<void>): void {
    const promise = task()
      .catch((error: unknown) => this.log.error({ err: error, task: name }, 'Background task failed'))
      .finally(() => this.running.delete(promise));
    this.running.add(promise);
  }

  /** Waits for everything in progress, so a shutdown loses no email. */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }
}
