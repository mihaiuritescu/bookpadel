import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, uploadForm, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.close());

describe('profile', () => {
  it('needs a logged-in user', async () => {
    const response = await t.client().send('PATCH', '/api/me', { firstName: 'Ana' });
    expect(response.statusCode).toBe(401);
  });

  it('saves changes and leaves other fields alone', async () => {
    const { send, user } = await t.register();
    await send('PATCH', '/api/me', { level: 3.5, preferredSide: 'left' });
    const response = await send('PATCH', '/api/me', { firstName: 'Ana', locale: 'en' });
    expect(response.statusCode).toBe(200);
    expect(await user()).toMatchObject({
      firstName: 'Ana',
      lastName: 'Popa',
      locale: 'en',
      player: { level: 3.5, preferredSide: 'left' },
    });
  });

  it('ignores attempts to change protected fields', async () => {
    const { send, user, email } = await t.register();
    await send('PATCH', '/api/me', { firstName: 'Ana', role: 'admin', email: 'other@example.ro' });
    expect(await user()).toMatchObject({ role: 'player', email });
  });

  it('rejects levels outside the scale', async () => {
    const { send } = await t.register();
    expect((await send('PATCH', '/api/me', { level: 9 })).json().error.fields).toEqual({ level: 'level_invalid' });
  });

  it('has no level for club accounts', async () => {
    const { send } = await t.register({ accountType: 'club' });
    expect((await send('PATCH', '/api/me', { level: 3 })).statusCode).toBe(403);
  });
});

describe('avatar', () => {
  const picture = (color: string) =>
    sharp({ create: { width: 900, height: 600, channels: 3, background: color } })
      .png()
      .toBuffer();

  it('stores a resized copy, replaces the old file and can be removed', async () => {
    const { send } = await t.register();
    const upload = async (color: string) => {
      const { payload, headers } = uploadForm(await picture(color));
      return (await send('PUT', '/api/me/avatar', payload, headers)).json().user.avatarUrl as string;
    };
    const first = await upload('green');
    const second = await upload('yellow');
    expect(second).not.toBe(first);

    const served = await send('GET', second);
    expect(served.headers['content-type']).toBe('image/webp');
    expect(await sharp(served.rawPayload).metadata()).toMatchObject({ width: 400, height: 400 });
    expect((await send('GET', first)).statusCode).toBe(404);

    const removed = await send('DELETE', '/api/me/avatar');
    expect(removed.json().user.avatarUrl).toBeNull();
    expect(await readdir(join(t.uploadsDir, 'avatars'))).toHaveLength(0);
  });

  it.each([
    ['text pretending to be an image', Buffer.from('<script>alert(1)</script>'), 400, 'image_invalid'],
    ['SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), 400, 'image_invalid'],
    ['files over the size limit', Buffer.alloc(11 * 1024 * 1024), 413, 'image_too_large'],
  ])('rejects %s', async (_name, content, status, code) => {
    const { send } = await t.register();
    const { payload, headers } = uploadForm(content);
    const response = await send('PUT', '/api/me/avatar', payload, headers);
    expect(response.statusCode).toBe(status);
    expect(response.json().error.code).toBe(code);
  });
});

it('reports healthy when MySQL and Redis answer', async () => {
  expect((await t.client().send('GET', '/api/health')).json()).toEqual({ status: 'ok' });
});
