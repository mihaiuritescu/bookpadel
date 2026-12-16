import { DAY_MINUTES, formatTime, toLocal, type TimeRange } from '@bookpadel/shared';
import { useI18n } from 'vue-i18n';

export function useFormat() {
  const { t, locale } = useI18n();

  // 1 January 2024 was a Monday.
  const weekday = (day: number, length: 'short' | 'long') =>
    new Intl.DateTimeFormat(locale.value, { weekday: length, timeZone: 'UTC' })
      .format(new Date(Date.UTC(2024, 0, day)))
      .replace('.', '');

  /** For "2026-12-24" as well as full timestamps. */
  const date = (value: string) =>
    new Intl.DateTimeFormat(locale.value, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(value.length === 10 && { timeZone: 'UTC' }),
    }).format(new Date(value));

  /** "sâmbătă, 12 decembrie" */
  const day = (value: string) =>
    new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      new Date(value),
    );

  /**
   * `day` in three parts, so that a heading can put the weekday on a line of its own:
   * "sâmbătă", ", " and "12 decembrie". All of it in `rest` where the weekday is not first.
   */
  const dayParts = (value: string) => {
    const parts = new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(
      new Date(value),
    );
    const text = (from: number, to?: number) => parts.slice(from, to).map((part) => part.value).join('');
    if (parts[0]?.type !== 'weekday' || parts[1]?.type !== 'literal') return { weekday: '', separator: '', rest: text(0) };
    return { weekday: text(0, 1), separator: text(1, 2), rest: text(2) };
  };

  /** "12 dec" */
  const shortDay = (value: string) =>
    new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' })
      .format(new Date(value))
      .replace('.', '');

  /** A moment as the club's clock shows it. */
  const moment = (value: string, timezone: string) => {
    const local = toLocal(new Date(value), timezone);
    return `${day(local.date)}, ${formatTime(local.minute)}`;
  };

  /** From bani. */
  const price = (bani: number) =>
    `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(bani / 100)} lei`;

  /** "18:00–19:30"; after midnight the clock starts again. */
  const playing = (start: number, duration: number) =>
    `${formatTime(start)}–${formatTime((start + duration) % DAY_MINUTES)}`;

  /** "acum 5 minute"; after a week the date. */
  const ago = (value: string) => {
    const relative = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' });
    const steps = [
      [60, 'second'],
      [60, 'minute'],
      [24, 'hour'],
      [7, 'day'],
    ] as const;
    let amount = Math.min(0, (new Date(value).getTime() - Date.now()) / 1000);
    for (const [size, unit] of steps) {
      if (Math.abs(amount) < size) return relative.format(Math.ceil(amount), unit);
      amount /= size;
    }
    return date(value);
  };

  /** On the viewer's own clock, for messages. */
  const clock = (value: string) =>
    new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));

  const messageDay = (value: string) => {
    const startOfDay = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();
    const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(value))) / 86_400_000);
    return days === 0 ? t('messages.today') : days === 1 ? t('messages.yesterday') : date(value);
  };

  const period = (from: string, to: string) => (from === to ? date(from) : `${date(from)} – ${date(to)}`);
  const range = ({ start, end }: TimeRange) => `${formatTime(start)}–${formatTime(end)}`;
  const cancellation = (hours: number) =>
    hours === 0 ? t('club.schedule.cancellationNone') : t('club.schedule.cancellationOption', hours);

  return { weekday, date, day, dayParts, shortDay, moment, price, playing, ago, clock, messageDay, period, range, cancellation };
}
