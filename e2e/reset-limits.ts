import { connect } from 'node:net';

/**
 * All tests log in and register from one address, more often than anyone may. Clears those
 * counters in the local Redis.
 */
export async function resetRateLimits() {
  const script = "for _, key in ipairs(redis.call('KEYS', 'rate-limit:*')) do redis.call('DEL', key) end return 'ok'";
  const command = ['EVAL', script, '0'].map((part) => `$${Buffer.byteLength(part)}\r\n${part}\r\n`).join('');
  await new Promise<void>((resolve, reject) => {
    const socket = connect(6379, process.env.REDIS_HOST ?? 'redis', () => socket.write(`*3\r\n${command}`));
    socket.once('data', () => {
      socket.end();
      resolve();
    });
    socket.once('error', reject);
  });
}
