/**
 * Every colour, radius, font and other style value that is used in more than one
 * place. This file is the only place where such values are written down.
 *
 * - `tokensToCss()` turns it into CSS custom properties (see `tokens-plugin.ts`):
 *   `--c-<colour>` for colours, `--radius-*`, `--font-*`, `--shadow-*`, `--motion-*`, `--layout-*`.
 * - `vuetifyThemes` gives Vuetify the same colours.
 * - A test fails when a colour is written anywhere else in `src`.
 *
 * Components use the roles ("surface", "accent"), never a shade, so that both
 * themes work without the component knowing which one is on.
 */

export const THEME_NAMES = ['light', 'dark'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export interface ThemeColors {
  /** The page. */
  background: string;
  /** Cards, panels, fields. */
  surface: string;
  /** Hover, selected row, a quiet area inside a surface. */
  surfaceVariant: string;
  /** A tile that stands out from the page and from white tiles: the page is nearly white in the light theme. */
  surfaceRaised: string;
  /** Chips, tracks, placeholders: clearly darker (or lighter) than a surface. */
  surfaceStrong: string;
  /** Sheets and menus that float above the page. */
  overlay: string;
  text: string;
  textMuted: string;
  /** A hairline between things. */
  line: string;
  /** The border of a control, which must be seen: 3:1 against a surface. */
  lineStrong: string;
  /** Text and icons that stand out: links, the active tab. */
  accent: string;
  /** Keyboard focus ring. */
  focus: string;
  /** A strong filled area, with `onBrand` on top: the main button, selected day, avatar. */
  brand: string;
  onBrand: string;
  /** The opposite of the page: a selected pill, a bar. With `onInverse` on top. */
  inverse: string;
  onInverse: string;
  /** The tennis-ball yellow, the same in both themes, with `onBall` on top. */
  ball: string;
  onBall: string;
  danger: string;
  onDanger: string;
  dangerBg: string;
  onDangerBg: string;
  dangerLine: string;
  success: string;
  warning: string;
  /** A grey fill with `onNeutralFill` on top: cancelled, blocked. */
  neutralFill: string;
  onNeutralFill: string;
  /** Drawings of a court: the same in both themes. */
  courtSurface: string;
  courtDeep: string;
  courtLine: string;
  /** The logo mark, the same in both themes. */
  logoBackground: string;
  logoLine: string;
  /** Frosted glass: only for what floats above other content. */
  glassBg: string;
  glassBorder: string;
  glassHighlight: string;
  /** A soft light across the top left of the glass, so that it reads as a surface and not as a tint. */
  glassSheen: string;
  scrim: string;
  /** Five steps from cheap to expensive, each with its text colour. */
  price1: string;
  onPrice1: string;
  price2: string;
  onPrice2: string;
  price3: string;
  onPrice3: string;
  price4: string;
  onPrice4: string;
  price5: string;
  onPrice5: string;
}

export interface ThemeEffects {
  shadow1: string;
  shadow2: string;
  shadow3: string;
}

const light: ThemeColors & ThemeEffects = {
  background: '#eef1ed',
  surface: '#ffffff',
  surfaceVariant: '#eef2ee',
  surfaceRaised: '#e1e8e2',
  surfaceStrong: '#dfe6e0',
  overlay: '#ffffff',
  text: '#0f1512',
  textMuted: '#55645b',
  line: '#dde4df',
  lineStrong: '#7f8e85',
  accent: '#0d5238',
  focus: '#17704d',
  brand: '#0d5238',
  onBrand: '#ffffff',
  inverse: '#0f1512',
  onInverse: '#ffffff',
  ball: '#d8f03f',
  onBall: '#0f1512',
  danger: '#b3261e',
  onDanger: '#ffffff',
  dangerBg: '#f9dedc',
  onDangerBg: '#7d1812',
  dangerLine: '#f2b8b5',
  success: '#17704d',
  warning: '#8a5300',
  neutralFill: '#52665b',
  onNeutralFill: '#ffffff',
  courtSurface: '#17704d',
  courtDeep: '#083725',
  courtLine: '#ffffff',
  logoBackground: '#0d5238',
  logoLine: '#ffffff',
  glassBg: 'rgba(255, 255, 255, 0.4)',
  glassBorder: 'rgba(255, 255, 255, 0.85)',
  glassHighlight: 'rgba(255, 255, 255, 0.95)',
  glassSheen: 'rgba(255, 255, 255, 0.55)',
  scrim: 'rgba(15, 21, 18, 0.38)',
  price1: '#cfe6da',
  onPrice1: '#083725',
  price2: '#93c8ad',
  onPrice2: '#083725',
  price3: '#2f7f5b',
  onPrice3: '#ffffff',
  price4: '#0d5238',
  onPrice4: '#ffffff',
  price5: '#052a1c',
  onPrice5: '#ffffff',
  shadow1: '0 1px 2px rgba(15, 21, 18, 0.05)',
  shadow2: '0 1px 2px rgba(15, 21, 18, 0.05), 0 12px 32px rgba(15, 21, 18, 0.09)',
  shadow3: '0 -12px 40px rgba(15, 21, 18, 0.14)',
};

const dark: ThemeColors & ThemeEffects = {
  background: '#080b0a',
  surface: '#19201d',
  surfaceVariant: '#212a26',
  surfaceRaised: '#212a26',
  surfaceStrong: '#2b3530',
  overlay: '#151b18',
  text: '#f1f5f1',
  textMuted: '#98a69e',
  line: '#2f3a35',
  lineStrong: '#6f7f76',
  accent: '#d8f03f',
  focus: '#d8f03f',
  brand: '#d8f03f',
  onBrand: '#0b0f0d',
  inverse: '#f1f5f1',
  onInverse: '#0b0f0d',
  ball: '#d8f03f',
  onBall: '#0b0f0d',
  danger: '#ff8f86',
  onDanger: '#3a0a07',
  dangerBg: '#3a1512',
  onDangerBg: '#ffb4ab',
  dangerLine: '#7a2a24',
  success: '#7ee2a8',
  warning: '#f0b45a',
  neutralFill: '#4d5a53',
  onNeutralFill: '#f1f5f1',
  courtSurface: '#17704d',
  courtDeep: '#083725',
  courtLine: '#ffffff',
  logoBackground: '#0d5238',
  logoLine: '#ffffff',
  glassBg: 'rgba(38, 46, 42, 0.38)',
  glassBorder: 'rgba(255, 255, 255, 0.18)',
  glassHighlight: 'rgba(255, 255, 255, 0.22)',
  glassSheen: 'rgba(255, 255, 255, 0.14)',
  scrim: 'rgba(0, 0, 0, 0.55)',
  price1: '#1f2e26',
  onPrice1: '#f1f5f1',
  price2: '#2c4a3a',
  onPrice2: '#f1f5f1',
  price3: '#3c6b54',
  onPrice3: '#ffffff',
  price4: '#6fa88a',
  onPrice4: '#0b0f0d',
  price5: '#a9d6bd',
  onPrice5: '#0b0f0d',
  shadow1: '0 1px 2px rgba(0, 0, 0, 0.4)',
  shadow2: '0 12px 32px rgba(0, 0, 0, 0.45)',
  shadow3: '0 -12px 40px rgba(0, 0, 0, 0.5)',
};

export const themes: Record<ThemeName, ThemeColors & ThemeEffects> = { light, dark };

/** Colours that are written as CSS and are not a single colour value, so Vuetify cannot take them. */
const NOT_COLOURS: ReadonlySet<string> = new Set(['shadow1', 'shadow2', 'shadow3']);

export const font = {
  sans: "'Space Grotesk Variable', 'Helvetica Neue', Arial, sans-serif",
} as const;

/** The names match Tailwind's, so `rounded-lg` and friends follow the same scale. */
export const radius = {
  xs: '8px',
  sm: '12px',
  md: '20px',
  lg: '28px',
  xl: '36px',
  pill: '999px',
} as const;

export const motion = {
  fast: '120ms',
  base: '200ms',
  slow: '320ms',
  ease: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

export const layout = {
  /** The width of the content on a wide screen. */
  container: '75rem',
  topBarHeight: '68px',
  tabBarHeight: '64px',
  /** The blur behind frosted glass. */
  glassBlur: '34px',
} as const;

export const zIndex = {
  nav: '20',
  sheet: '30',
  alert: '40',
} as const;

const kebab = (name: string) => name.replace(/[A-Z0-9]/g, (letter) => `-${letter.toLowerCase()}`);

const declarations = (values: Record<string, string>, prefix: string) =>
  Object.entries(values).map(([key, value]) => `  --${prefix}-${kebab(key)}: ${value};`);

const themeBlock = (name: ThemeName) => {
  const { shadow1, shadow2, shadow3, ...colours } = themes[name];
  return [
    ...declarations(colours, 'c'),
    ...declarations({ shadow1, shadow2, shadow3 }, 'shadow').map((line) => line.replace('shadow-shadow', 'shadow')),
    `  color-scheme: ${name};`,
  ].join('\n');
};

/** The CSS that makes every token available. The theme is chosen by `data-theme` on `<html>`. */
export function tokensToCss(): string {
  const shared = [
    `  --font-sans: ${font.sans};`,
    ...declarations(radius, 'radius'),
    ...declarations(motion, 'motion'),
    ...declarations(layout, 'layout'),
    ...declarations(zIndex, 'z'),
  ].join('\n');
  return `:root {\n${shared}\n${themeBlock('light')}\n}\n:root[data-theme='dark'] {\n${themeBlock('dark')}\n}\n`;
}

/** The colours Vuetify needs, by its own names. */
export function vuetifyColors(name: ThemeName): Record<string, string> {
  const colours = themes[name];
  return {
    background: colours.background,
    'on-background': colours.text,
    surface: colours.surface,
    'on-surface': colours.text,
    'surface-variant': colours.surfaceVariant,
    'on-surface-variant': colours.textMuted,
    // Vuetify's own dark default is a lilac, which shows on the thumb of a switch.
    'surface-bright': colours.textMuted,
    'on-surface-bright': colours.surface,
    primary: colours.brand,
    'on-primary': colours.onBrand,
    secondary: colours.ball,
    'on-secondary': colours.onBall,
    error: colours.danger,
    'on-error': colours.onDanger,
    success: colours.success,
    warning: colours.warning,
  };
}

export const colourNames = Object.keys(light).filter((key) => !NOT_COLOURS.has(key));
