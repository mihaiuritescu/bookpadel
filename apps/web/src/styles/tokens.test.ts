import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_NAMES, themes, tokensToCss } from './tokens';

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const pairs: [string, string, number][] = [
  ['text', 'background', 4.5],
  ['text', 'surface', 4.5],
  ['textMuted', 'surface', 4.5],
  ['text', 'surfaceRaised', 4.5],
  ['textMuted', 'surfaceRaised', 4.5],
  ['accent', 'surface', 4.5],
  ['lineStrong', 'surface', 3],
  ['onBrand', 'brand', 4.5],
  ['onInverse', 'inverse', 4.5],
  ['onBall', 'ball', 4.5],
  ['onDanger', 'danger', 4.5],
  ['onDangerBg', 'dangerBg', 4.5],
  ['onNeutralFill', 'neutralFill', 4.5],
  ...[1, 2, 3, 4, 5].map((n): [string, string, number] => [`onPrice${n}`, `price${n}`, 4.5]),
];

describe('tokens', () => {
  for (const name of THEME_NAMES) {
    const t = themes[name] as unknown as Record<string, string>;
    describe(name, () => {
      for (const [fg, bg, min] of pairs) {
        it(`${fg} on ${bg} reaches ${min}:1`, () => {
          expect(t[fg], fg).toBeTruthy();
          expect(t[bg], bg).toBeTruthy();
          expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(min);
        });
      }
    });
  }

  it('both themes define the same keys and the CSS emits them all', () => {
    expect(Object.keys(themes.dark).sort()).toEqual(Object.keys(themes.light).sort());
    const css = tokensToCss();
    expect(css).toContain(":root[data-theme='dark']");
    expect(css.match(/--c-background:/g)).toHaveLength(2);
  });

  it('keeps hex colours out of the source outside tokens.ts', () => {
    const root = join(__dirname, '..');
    // The canvas must be filled white before a JPEG is drawn: that is data, not a theme colour.
    // Google's mark has the colours its brand guidelines fix.
    const allowed = new Set(['styles/tokens.ts', 'styles/tokens.test.ts', 'images/resize.worker.ts', 'components/GoogleLogo.vue']);
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(vue|ts|css)$/.test(f) && !allowed.has(relative(root, p))) {
          if (/#[0-9a-fA-F]{3,8}\b/.test(readFileSync(p, 'utf8').replace(/&#\d+;/g, ''))) found.push(relative(root, p));
        }
      }
    };
    walk(root);
    expect(found).toEqual([]);
  });
});
