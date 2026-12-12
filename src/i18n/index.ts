/**
 * Translations. The English text is the key: t('Make a game') returns it in the player's
 * language, falling back to English when a line has no translation yet. Placeholders are
 * {name}, filled from the second argument. Turkish lines live in ./tr/*.ts.
 *
 * Text the core simulation stores in the save (news, the studio log) is translated when it
 * is written, so lines from before a language switch stay in the old language.
 */
import { TR } from './tr';

export type Lang = 'en' | 'tr';
export type LangSetting = 'auto' | Lang;

const KEY = 'game-dev-studio/lang';
const SETTINGS: LangSetting[] = ['auto', 'en', 'tr'];

let setting: LangSetting = 'auto';
let lang: Lang = 'en';

const DICTS: Record<Lang, Record<string, string> | null> = { en: null, tr: TR };

export type Vars = Record<string, string | number>;

function fill(s: string, vars?: Vars): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** The line in the player's language, with {placeholders} filled in. */
export function t(en: string, vars?: Vars): string {
  const dict = DICTS[lang];
  return fill((dict && dict[en]) || en, vars);
}

/**
 * A line that depends on a count. English picks `one` or `other`; Turkish never pluralises
 * after a number, so it always uses the translation of `other`. {n} is the count.
 */
export function tp(n: number, one: string, other: string, vars?: Vars): string {
  const all = { n, ...vars };
  if (lang === 'en') return fill(n === 1 ? one : other, all);
  return t(other, all);
}

export function lng(): Lang {
  return lang;
}

/** BCP 47 tag for Intl and toLocaleUpperCase. */
export function locale(): string {
  return lang === 'tr' ? 'tr-TR' : 'en-US';
}

export function langSetting(): LangSetting {
  return setting;
}

function deviceLang(): Lang {
  const langs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const l of langs) {
    const code = (l || '').toLowerCase().slice(0, 2);
    if (code === 'tr') return 'tr';
    if (code === 'en') return 'en';
  }
  return 'en';
}

function apply(): void {
  lang = setting === 'auto' ? deviceLang() : setting;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** For tests and the ?lang= switch: use this language without saving it. */
export function useLang(l: LangSetting): void {
  setting = l;
  apply();
}

export function setLangSetting(l: LangSetting): void {
  setting = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // ignore
  }
  apply();
}

/** Auto → English → Türkçe → Auto. */
export function cycleLang(): void {
  setLangSetting(SETTINGS[(SETTINGS.indexOf(setting) + 1) % SETTINGS.length]);
}

/** What the Menu shows: each language in its own name, so a player who can't read the other one can still find theirs. */
export function langLabel(): string {
  const name = (l: Lang) => (l === 'tr' ? 'Türkçe' : 'English');
  return setting === 'auto' ? `${t('Auto')} (${name(lang)})` : name(setting);
}

export function initLang(): void {
  try {
    const url = new URLSearchParams(location.search).get('lang');
    const saved = (url ?? localStorage.getItem(KEY)) as LangSetting | null;
    if (saved && SETTINGS.includes(saved)) setting = saved;
  } catch {
    // ignore
  }
  apply();
}

/** Upper case that knows Turkish dotted and dotless i (i → İ, ı → I). */
export function upper(s: string): string {
  return s.toLocaleUpperCase(locale());
}

/** A number with the player's thousands and decimal separators. */
export function fmtNum(v: number, digits = 0): string {
  return v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const ORIGINALS = new WeakMap<object, Record<string, string>>();

/** Every English line handed to localize(), so the tests can check each has a translation. */
export const LOCALIZED = new Set<string>();

/**
 * Makes text fields of a data table follow the player's language: each field becomes a
 * getter returning t(its English text). Ids stay as they are.
 */
export function localize<T extends object>(items: readonly T[], fields: (keyof T)[]): void {
  for (const it of items) {
    for (const f of fields) {
      const en = it[f];
      if (typeof en !== 'string') continue;
      LOCALIZED.add(en);
      const orig = ORIGINALS.get(it) ?? {};
      orig[f as string] = en;
      ORIGINALS.set(it, orig);
      Object.defineProperty(it, f, { get: () => t(en), enumerable: true, configurable: true });
    }
  }
}


/** The English text of a field localize() made translatable (for ids built from names). */
export function english<T extends object>(item: T, field: keyof T & string): string {
  return ORIGINALS.get(item)?.[field] ?? String(item[field]);
}

/** Dollars in full with the player's thousands separator: "$12,500" / "$12.500". */
export function dollars(v: number): string {
  return `${v < 0 ? '-' : ''}$${fmtNum(Math.abs(Math.round(v)))}`;
}

/** One decimal, as review scores are shown: "8.5" / "8,5". */
export function score1(v: number): string {
  return fmtNum(v, 1);
}

/** Lower case that knows Turkish dotted and dotless i. */
export function lower(s: string): string {
  return s.toLocaleLowerCase(locale());
}

/** Whether a staff name is the founder's default "You", in any language. */
export function isYou(name: string): boolean {
  return name === 'You' || Object.values(DICTS).some((d) => d?.You === name);
}
