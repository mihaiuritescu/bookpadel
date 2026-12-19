import { formatTime, type AppNotification } from '@bookpadel/shared';
import type { RouteLocationRaw } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useFormat } from './useFormat.ts';
import { usePersonName } from './usePersonName.ts';

/** What a notification says and where it leads, for the list and for the alert. */
export function useNotificationInfo() {
  const { t } = useI18n();
  const { day, price } = useFormat();
  const { nameOr } = usePersonName();

  const text = (item: AppNotification) =>
    t(`notifications.types.${item.type}`, {
      amount: price(item.amount ?? 0),
      club: item.waitlist?.clubName ?? '',
      name: item.actor ? nameOr(item.actor.name) : t(item.type === 'match_cancelled' ? 'notifications.club' : 'notifications.someone'),
    });

  /** Where and when, when the notification is about a time at a club. */
  const detail = (item: AppNotification): string => {
    if (item.match) return `${item.match.clubName}, ${day(item.match.date)}, ${formatTime(item.match.start)}`;
    if (item.waitlist) return `${day(item.waitlist.date)}, ${formatTime(item.waitlist.start)}`;
    return '';
  };

  function target(item: AppNotification): RouteLocationRaw {
    // After these the match can no longer be opened.
    if (item.type === 'match_removed' || item.type === 'match_rejected') return { name: 'matches' };
    if (item.waitlist) {
      const { clubId, date, start, duration } = item.waitlist;
      return { name: 'club-page', params: { id: clubId }, query: { date, start: String(start), duration: String(duration) } };
    }
    if (item.match) return { name: 'booking', params: { id: item.match.id } };
    // A deleted player has no page.
    return item.actor?.name ? { name: 'player', params: { id: item.actor.id } } : { name: 'friends' };
  }

  return { text, detail, target };
}
