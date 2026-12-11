import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCALIZED, t, tp, upper, useLang } from '.';
import { TR } from './tr';
// Load every module that registers data tables with localize(), so LOCALIZED is complete.
import '../core/data';
import '../core/achievements';
import '../core/events';
import '../core/quotes';
import '../core/sim';
import '../core/ventures';
import '../core/rewards';
import '../core/rnd';
import '../core/marketing';
import '../core/career';
import '../ui/app';

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'i18n' ? [] : sources(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const STR = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
const unquote = (s: string) => s.slice(1, -1).replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');

/** Every literal passed to t() and tp() in the source. */
function keysInSource(): Map<string, string> {
  const keys = new Map<string, string>();
  const tCall = new RegExp(String.raw`\b(?:t|tl)\(\s*(${STR})`, 'g');
  const tpCall = new RegExp(String.raw`\btp\(\s*[^,]+?,\s*(${STR})\s*,\s*(${STR})`, 'g');
  for (const file of sources(SRC)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(tCall)) keys.set(unquote(m[1]), file);
    for (const m of text.matchAll(tpCall)) keys.set(unquote(m[2]), file);
    // t([...][i], vars): every line of the list.
    for (const m of text.matchAll(/\bt\(\s*\[([^\]]*)\]/g)) for (const q of m[1].matchAll(new RegExp(STR, 'g'))) keys.set(unquote(q[0]), file);
  }
  return keys;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Turkish translations', () => {
  afterEach(() => useLang('en'));

  it('cover every line the code translates', () => {
    const missing = [...keysInSource()].filter(([k]) => !(k in TR)).map(([k, f]) => `${f.replace(SRC, '')}: ${k}`);
    expect(missing).toEqual([]);
  });

  it('cover every data table line', async () => {
    const { FIT_LABELS, RESEARCH } = await import('../core/data');
    const dynamic = [...FIT_LABELS, ...RESEARCH.map((r) => r.category)];
    expect([...LOCALIZED, ...dynamic].filter((k) => !(k in TR))).toEqual([]);
  });

  it('cover the speech bubbles in the office', () => {
    const lists = new RegExp(String.raw`(?:cheer\(|cheer: |pickLine\(|^\s+(?:design|tech|polish|idle|zone|sip): )\[((?=['"])[^\]\n]*)\]`, 'gm');
    const missing = new Set<string>();
    for (const file of sources(SRC).filter((f) => /office|app\.ts|celebration|data\.ts/.test(f))) {
      for (const m of readFileSync(file, 'utf8').matchAll(lists)) {
        for (const q of m[1].matchAll(new RegExp(STR, 'g'))) {
          const word = unquote(q[0]);
          if (/[A-Za-z]{2}/.test(word) && !(word in TR)) missing.add(word);
        }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('keep the same placeholders as the English', () => {
    const wrong = Object.entries(TR).filter(([en, tr]) => placeholders(en).join() !== placeholders(tr).join());
    expect(wrong).toEqual([]);
  });

  it('fill placeholders and pick the plural form', () => {
    expect(tp(1, '{n} week', '{n} weeks')).toBe('1 week');
    expect(tp(3, '{n} week', '{n} weeks')).toBe('3 weeks');
    useLang('tr');
    expect(t('Not enough cash.')).toBe('Yeterli para yok.');
    expect(tp(3, 'Available again in {n} week.', 'Available again in {n} weeks.')).toBe('3 hafta sonra yine kullanılabilir.');
    expect(upper('istanbul ılık')).toBe('İSTANBUL ILIK');
  });

  it('switch data tables with the language', async () => {
    const { GENRES } = await import('../core/data');
    expect(GENRES[0].name).toBe('Action');
    useLang('tr');
    expect(GENRES[0].name).toBe('Aksiyon');
  });
});
