import { updateMeSchema, type SessionResponse } from '@bookpadel/shared';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '../../db/client.ts';
import { locks, matchResultPlayers, playerProfiles, users } from '../../db/schema.ts';
import { AppError, forbidden } from '../../errors.ts';
import type { ImageStore } from '../../lib/images.ts';
import { currentUser, requireUser } from '../../plugins/session.ts';
import { toCurrentUser } from './current-user.ts';

const hasValues = (changes: object) => Object.values(changes).some((value) => value !== undefined);

export const meRoutes: FastifyPluginAsyncZod<{ db: Db; images: ImageStore }> = async (
  app,
  { db, images },
) => {
  app.addHook('preValidation', requireUser);

  const freshUser = async (id: string): Promise<SessionResponse> => {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return { user: await toCurrentUser(db, user!) };
  };

  app.patch('/', { schema: { body: updateMeSchema } }, async (request) => {
    const user = currentUser(request);
    const { level, preferredSide, isSearchable, ...account } = request.body;
    const profile = { level, startLevel: level, preferredSide, isSearchable };
    if (hasValues(profile) && user.role !== 'player') throw forbidden();

    await db.transaction(async (tx) => {
      if (level !== undefined) {
        // The same lock the level calculation takes, so that it cannot finish in between.
        await tx.select().from(locks).where(eq(locks.name, 'ratings')).for('update');
        // The level is a declaration only until a competitive match counted for it.
        const [rated] = await tx
          .select({ id: matchResultPlayers.id })
          .from(matchResultPlayers)
          .where(and(eq(matchResultPlayers.userId, user.id), isNotNull(matchResultPlayers.levelAfter)))
          .limit(1);
        if (rated) throw new AppError(409, 'level_locked');
      }
      if (hasValues(account)) await tx.update(users).set(account).where(eq(users.id, user.id));
      if (hasValues(profile)) {
        await tx.update(playerProfiles).set(profile).where(eq(playerProfiles.userId, user.id));
      }
    });
    return freshUser(user.id);
  });

  const setAvatar = async (userId: string, previous: string | null, file: string | null) => {
    await db.update(users).set({ avatarFile: file }).where(eq(users.id, userId));
    if (previous) await images.remove('avatars', previous);
    return freshUser(userId);
  };

  app.put(
    '/avatar',
    { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } },
    async (request) => {
      const user = currentUser(request);
      const file = await images.saveUpload('avatars', request);
      return setAvatar(user.id, user.avatarFile, file);
    },
  );

  app.delete('/avatar', async (request) => {
    const user = currentUser(request);
    return setAvatar(user.id, user.avatarFile, null);
  });
};
