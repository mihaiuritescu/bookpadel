import { describe, expect, it } from 'vitest';
import { googleCalendarUrl, icsFile, type CalendarEvent } from './index.ts';

const event: CalendarEvent = {
  id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  title: 'Padel · Club Nord',
  startsAt: '2026-12-12T16:30:00.000Z',
  duration: 90,
  location: 'Str. Exemplu 1, București',
  description: 'Terenul 1; dublu, interior\nA doua linie',
  url: 'https://bookpadel.ro/bookings/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
};
const now = new Date('2026-12-01T10:00:00.000Z');

describe('ics file', () => {
  const lines = icsFile(event, now).split('\r\n');

  it('is one event in UTC, ending after the booked time', () => {
    expect(lines).toContain('BEGIN:VEVENT');
    expect(lines).toContain(`UID:${event.id}@bookpadel`);
    expect(lines).toContain('DTSTAMP:20261201T100000Z');
    expect(lines).toContain('DTSTART:20261212T163000Z');
    expect(lines).toContain('DTEND:20261212T180000Z');
    expect(lines.at(-1)).toBe('');
  });

  it('escapes commas, semicolons and line breaks', () => {
    expect(lines).toContain('LOCATION:Str. Exemplu 1\\, București');
    expect(lines).toContain('DESCRIPTION:Terenul 1\\; dublu\\, interior\\nA doua linie');
  });

  it('folds long lines at 75 bytes without splitting letters', () => {
    const long = icsFile({ ...event, title: 'Ș'.repeat(100) }, now).split('\r\n');
    const start = long.findIndex((line) => line.startsWith('SUMMARY:'));
    const folded = [long[start]!];
    for (let next = start + 1; long[next]!.startsWith(' '); next++) folded.push(long[next]!);
    expect(folded.length).toBeGreaterThan(1);
    for (const line of folded) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.map((line, index) => (index === 0 ? line : line.slice(1))).join('')).toBe(`SUMMARY:${'Ș'.repeat(100)}`);
  });
});

it('fills in a Google Calendar event', () => {
  const url = new URL(googleCalendarUrl(event));
  expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
  expect(url.searchParams.get('action')).toBe('TEMPLATE');
  expect(url.searchParams.get('text')).toBe(event.title);
  expect(url.searchParams.get('dates')).toBe('20261212T163000Z/20261212T180000Z');
  expect(url.searchParams.get('location')).toBe(event.location);
  expect(url.searchParams.get('details')).toBe(`${event.description}\n${event.url}`);
});
