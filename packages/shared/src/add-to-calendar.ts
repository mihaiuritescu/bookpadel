/** A booking as an event in the player's own calendar app. */
export interface CalendarEvent {
  /** The same id gives the same event, so adding it again updates it instead of copying it. */
  id: string;
  title: string;
  /** UTC, as the API sends it. */
  startsAt: string;
  /** Minutes. */
  duration: number;
  location: string;
  description: string;
  url: string;
}

const MINUTE_MS = 60_000;
/** RFC 5545 asks for lines of at most 75 bytes. */
const MAX_LINE_BYTES = 75;

/** 2026-12-12T18:30:00.000Z → 20261212T183000Z */
const utcStamp = (time: Date) => time.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const endOf = (event: CalendarEvent) => new Date(Date.parse(event.startsAt) + event.duration * MINUTE_MS);

const escapeText = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Long lines continue on the next one after a space, never inside a character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // Continuation lines start with a space, which counts too.
    const limit = parts.length === 0 ? MAX_LINE_BYTES : MAX_LINE_BYTES - 1;
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** The contents of an .ics file, which Apple Calendar, Outlook and most other apps open. */
export function icsFile(event: CalendarEvent, now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BookPadel//BookPadel//RO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@bookpadel`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(new Date(event.startsAt))}`,
    `DTEND:${utcStamp(endOf(event))}`,
    `SUMMARY:${escapeText(event.title)}`,
    `LOCATION:${escapeText(event.location)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    `URL:${event.url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

/** Opens Google Calendar with the event filled in, ready to save. */
export function googleCalendarUrl(event: CalendarEvent): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${utcStamp(new Date(event.startsAt))}/${utcStamp(endOf(event))}`,
    location: event.location,
    details: `${event.description}\n${event.url}`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
