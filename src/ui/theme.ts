/**
 * Light / dark mode. 'auto' follows the phone's setting; the player can pin one in the Menu.
 * Sets data-theme="light"|"dark" on <html>, which pixel.css keys its palette on.
 */
import '@fontsource/silkscreen';
import './pixel.css';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { lower, t } from '../i18n';

export type ThemeMode = 'auto' | 'light' | 'dark';

const KEY = 'game-dev-studio/theme';
const MODES: ThemeMode[] = ['auto', 'light', 'dark'];
const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

let mode: ThemeMode = 'auto';

export function themeMode(): ThemeMode {
  return mode;
}

export function resolvedTheme(): 'light' | 'dark' {
  return mode === 'auto' ? (dark?.matches ? 'dark' : 'light') : mode;
}

export function themeLabel(): string {
  const name = (m: 'light' | 'dark') => (m === 'light' ? t('Light') : t('Dark'));
  return mode === 'auto' ? `${t('Auto')} (${lower(name(resolvedTheme()))})` : name(mode);
}

function apply(): void {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  // The app draws under the phone's status and navigation bars, so their icons must
  // follow the in-game theme, not the phone's (Light pinned on a dark phone, and back).
  if (Capacitor.isNativePlatform()) {
    SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

export function setThemeMode(m: ThemeMode): void {
  mode = m;
  try {
    localStorage.setItem(KEY, m);
  } catch {
    // ignore
  }
  apply();
}

/** Auto → Light → Dark → Auto. */
export function cycleThemeMode(): void {
  setThemeMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]);
}

export function initTheme(): void {
  try {
    const url = new URLSearchParams(location.search).get('theme');
    const saved = (url ?? localStorage.getItem(KEY)) as ThemeMode | null;
    if (saved && MODES.includes(saved)) mode = saved;
  } catch {
    // ignore
  }
  apply();
  dark?.addEventListener?.('change', () => {
    if (mode === 'auto') apply();
  });
}
