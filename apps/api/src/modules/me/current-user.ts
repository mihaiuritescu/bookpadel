import type { CurrentUser } from '@bookpadel/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { playerProfiles } from '../../db/schema.ts';
import { imageUrl } from '../../lib/images.ts';
import type { UserRow } from '../../plugins/session.ts';

export async function toCurrentUser(db: Db, user: UserRow): Promise<CurrentUser> {
  let player: CurrentUser['player'] = null;
  if (user.role === 'player') {
    const [profile] = await db.select().from(playerProfiles).where(eq(playerProfiles.userId, user.id));
    player = { level: profile?.level ?? null, preferredSide: profile?.preferredSide ?? null, isSearchable: profile?.isSearchable ?? true };
  }
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: user.avatarFile && imageUrl('avatars', user.avatarFile),
    locale: user.locale,
    player,
  };
}
