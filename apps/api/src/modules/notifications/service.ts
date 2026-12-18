import type { AppNotification, NotificationData, NotificationType } from '@bookpadel/shared';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { notifications, users } from '../../db/schema.ts';
import type { Realtime } from '../../lib/realtime.ts';

const SHOWN = 50;

const toNotification = (row: typeof notifications.$inferSelect): AppNotification => ({
  ...row.data,
  id: row.id,
  type: row.type,
  isRead: row.readAt !== null,
  createdAt: row.createdAt.toISOString(),
});

export class NotificationService {
  constructor(
    private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  async send(userIds: readonly string[], type: NotificationType, data: NotificationData): Promise<void> {
    if (userIds.length === 0) return;
    const deleted = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(inArray(users.id, [...userIds]), eq(users.status, 'deleted')));
    for (const userId of new Set(userIds)) {
      if (deleted.some((user) => user.id === userId)) continue;
      const [created] = await this.db.insert(notifications).values({ userId, type, data }).$returningId();
      const [row] = await this.db.select().from(notifications).where(eq(notifications.id, created!.id));
      if (row) this.realtime.send([userId], 'notification', toNotification(row));
    }
  }

  async list(userId: string): Promise<AppNotification[]> {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.id))
      .limit(SHOWN);
    return rows.map(toNotification);
  }

  async countUnread(userId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return row!.total;
  }

  /** Only the ones the person actually saw: more may have arrived since. */
  async markRead(userId: string, ids: string[]): Promise<void> {
    await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), inArray(notifications.id, ids), isNull(notifications.readAt)));
  }
}
