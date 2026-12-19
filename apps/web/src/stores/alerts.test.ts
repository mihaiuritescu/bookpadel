import type { AppNotification, NotificationType } from '@bookpadel/shared';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_ALERTS, useAlertsStore } from './alerts.ts';

let counter = 0;
const note = (type: NotificationType): AppNotification => ({
  id: `n${++counter}`,
  type,
  isRead: false,
  createdAt: new Date().toISOString(),
});

beforeEach(() => setActivePinia(createPinia()));

describe('alerts', () => {
  it('waits for the player on a free court, an invitation and a result, and fades for the rest', () => {
    const alerts = useAlertsStore();
    for (const type of ['waitlist_free', 'match_invite', 'result_submitted'] as const) {
      expect(alerts.staysUntilClosed(note(type)), type).toBe(true);
    }
    for (const type of ['match_joined', 'payment_failed', 'friend_request', 'result_confirmed'] as const) {
      expect(alerts.staysUntilClosed(note(type)), type).toBe(false);
    }
  });

  it('shows one at a time, in the order they came, and ignores one it has already', () => {
    const alerts = useAlertsStore();
    const [first, second] = [note('match_joined'), note('waitlist_free')];
    alerts.push(first);
    alerts.push(second);
    alerts.push(first);
    expect(alerts.queue).toHaveLength(2);
    expect(alerts.current?.id).toBe(first.id);
    alerts.dismiss();
    expect(alerts.current?.id).toBe(second.id);
    alerts.dismiss();
    expect(alerts.current).toBeNull();
  });

  it('shows nothing while the list of notifications is open, and drops what was waiting', () => {
    const alerts = useAlertsStore();
    alerts.push(note('match_joined'));
    alerts.isBellOpen = true;
    return Promise.resolve().then(() => {
      expect(alerts.current).toBeNull();
      alerts.push(note('waitlist_free'));
      expect(alerts.current).toBeNull();
      alerts.isBellOpen = false;
      alerts.push(note('waitlist_free'));
      expect(alerts.current?.type).toBe('waitlist_free');
    });
  });

  it('keeps a flood to a few, never the one on screen, and keeps what needs an answer first', () => {
    const alerts = useAlertsStore();
    const onScreen = note('match_left');
    alerts.push(onScreen);
    const asked = note('match_invite');
    alerts.push(asked);
    for (let i = 0; i < 10; i++) alerts.push(note('match_joined'));
    expect(alerts.queue).toHaveLength(MAX_ALERTS);
    expect(alerts.queue[0]?.id).toBe(onScreen.id);
    expect(alerts.queue.map((item) => item.id)).toContain(asked.id);
  });

  it('drops the oldest waiting one when only invitations come', () => {
    const alerts = useAlertsStore();
    const invitations = Array.from({ length: 8 }, () => note('match_invite'));
    for (const invitation of invitations) alerts.push(invitation);
    expect(alerts.queue).toHaveLength(MAX_ALERTS);
    expect(alerts.queue[0]?.id).toBe(invitations[0]!.id);
    expect(alerts.queue.at(-1)?.id).toBe(invitations.at(-1)!.id);
  });
});
