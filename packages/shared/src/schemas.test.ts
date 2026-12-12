import { describe, expect, it } from 'vitest';
import { emailSchema, levelSchema, nameSchema, newPasswordSchema } from './index.ts';

describe('nameSchema', () => {
  it.each(['Ștefan', 'Ana-Maria', "O'Neill", 'Ion Jr.', 'Țuțea'])('accepts %s', (name) => {
    expect(nameSchema.parse(name)).toBe(name);
  });
  it.each(['', '   ', '<b>Ion</b>', 'http://spam.ro', 'a'.repeat(61)])('rejects %j', (name) => {
    expect(nameSchema.safeParse(name).success).toBe(false);
  });
});

describe('levelSchema', () => {
  it.each([1, 1.5, 3.5, 7])('accepts %d', (level) => expect(levelSchema.parse(level)).toBe(level));
  it.each([0.5, 7.5, 3.2, Number.NaN])('rejects %d', (level) => {
    expect(levelSchema.safeParse(level).success).toBe(false);
  });
});

it('normalises emails so the same address cannot register twice', () => {
  expect(emailSchema.parse('  Ana@Example.RO ')).toBe('ana@example.ro');
});

it('reports an empty password as required before too short', () => {
  expect(newPasswordSchema.safeParse('').error?.issues[0]?.message).toBe('required');
  expect(newPasswordSchema.safeParse('short').error?.issues[0]?.message).toBe('password_too_short');
});
