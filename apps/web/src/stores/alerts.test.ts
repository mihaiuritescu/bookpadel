import type { AppNotification, ChatMessage, NotificationType } from '@bookpadel/shared';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_ALERTS, useAlertsStore, VISIBLE_ALERTS } from './alerts.ts';

let counter = 0;
const note = (type: NotificationType): AppNotification => ({
  id: `n${++counter}`,
  type,
  isRead: false,
  createdAt: new Date().toISOString(),
});

const wrap = (notification: AppNotification) => ({ kind: 'notification' as const, id: notification.id, notification });

beforeEach(() => setActivePinia(createPinia()));

describe('alerts', () => {
  it('waits for the player on a free court, an invitation and a result, and fades for the rest', () => {
    const alerts = useAlertsStore();
    for (const type of ['waitlist_free', 'match_invite', 'result_submitted'] as const) {
      expect(alerts.staysUntilClosed(wrap(note(type))), type).toBe(true);
    }
    for (const type of ['match_joined', 'payment_failed', 'friend_request', 'result_confirmed'] as const) {
      expect(alerts.staysUntilClosed(wrap(note(type))), type).toBe(false);
    }
  });

  it('shows a few at a time, in the order they came, the next when one goes, and ignores one it has already', () => {
    const alerts = useAlertsStore();
    const all = Array.from({ length: 5 }, () => note('match_joined'));
    for (const item of all) alerts.push(item);
    alerts.push(all[0]!);
    expect(alerts.queue).toHaveLength(5);
    expect(alerts.visible.map((item) => item.id)).toEqual(all.slice(0, VISIBLE_ALERTS).map((item) => item.id));
    alerts.dismiss(all[1]!.id);
    expect(alerts.visible.map((item) => item.id)).toEqual([all[0]!.id, all[2]!.id, all[3]!.id]);
    for (const item of [all[0]!, all[2]!, all[3]!, all[4]!]) alerts.dismiss(item.id);
    expect(alerts.visible).toEqual([]);
  });

  it('shows nothing while the list of notifications is open, and drops what was waiting', () => {
    const alerts = useAlertsStore();
    alerts.push(note('match_joined'));
    alerts.isBellOpen = true;
    return Promise.resolve().then(() => {
      expect(alerts.visible).toEqual([]);
      alerts.push(note('waitlist_free'));
      expect(alerts.visible).toEqual([]);
      alerts.isBellOpen = false;
      alerts.push(note('waitlist_free'));
      expect(alerts.visible[0]?.kind === 'notification' && alerts.visible[0].notification.type).toBe('waitlist_free');
    });
  });

  it('keeps a flood to a few, never the one on screen, and keeps what needs an answer first', () => {
    const alerts = useAlertsStore();
    const onScreen = Array.from({ length: VISIBLE_ALERTS }, () => note('match_left'));
    for (const item of onScreen) alerts.push(item);
    const asked = note('match_invite');
    alerts.push(asked);
    for (let i = 0; i < 30; i++) alerts.push(note('match_joined'));
    expect(alerts.queue).toHaveLength(MAX_ALERTS);
    expect(alerts.visible.map((item) => item.id)).toEqual(onScreen.map((item) => item.id));
    expect(alerts.queue.map((item) => item.id)).toContain(asked.id);
  });

  it('drops the oldest waiting one when only invitations come', () => {
    const alerts = useAlertsStore();
    const invitations = Array.from({ length: MAX_ALERTS + 4 }, () => note('match_invite'));
    for (const invitation of invitations) alerts.push(invitation);
    expect(alerts.queue).toHaveLength(MAX_ALERTS);
    expect(alerts.visible.map((item) => item.id)).toEqual(invitations.slice(0, VISIBLE_ALERTS).map((item) => item.id));
    expect(alerts.queue.at(-1)?.id).toBe(invitations.at(-1)!.id);
  });

  it('shows a message, and a newer one from the same chat takes its place instead of piling up', () => {
    const alerts = useAlertsStore();
    const message = (conversationId: string): ChatMessage => ({
      id: `m${++counter}`,
      conversationId,
      sender: { id: 'p1', firstName: 'Ana', lastName: 'Ionescu', avatarUrl: null },
      event: null,
      body: 'Salut',
      isDeleted: false,
      createdAt: new Date().toISOString(),
    });
    alerts.pushMessage(message('c1'));
    alerts.push(note('match_joined'));
    alerts.pushMessage(message('c1'));
    alerts.pushMessage(message('c1'));
    alerts.pushMessage(message('c2'));
    expect(alerts.queue.map((item) => item.kind)).toEqual(['message', 'notification', 'message']);
    expect(alerts.staysUntilClosed(alerts.queue[0]!)).toBe(false);
    const first = alerts.queue[0]!;
    // The card of a chat stays the same one, with the newest message in it.
    expect(first.id).toBe('chat-c1');
    expect(first.kind === 'message' && first.message.body).toBe('Salut');
  });
});
