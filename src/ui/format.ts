import { fmtNum, lng } from '../i18n';

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** A decimal with the player's separator ("1.25" in English, "1,25" in Turkish). */
export function dec(v: number, digits: number): string {
  const s = v.toFixed(digits);
  return lng() === 'tr' ? s.replace('.', ',') : s;
}

export function money(v: number): string {
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e9) return `${sign}$${dec(a / 1e9, 2)}B`;
  if (a >= 1e6) return `${sign}$${dec(a / 1e6, 2)}M`;
  if (a >= 1e4) return `${sign}$${dec(a / 1e3, 1)}K`;
  return `${sign}$${fmtNum(Math.round(a))}`;
}

export function num(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `${dec(v / 1e9, 2)}B`;
  if (a >= 1e6) return `${dec(v / 1e6, 2)}M`;
  if (a >= 1e4) return `${dec(v / 1e3, 1)}K`;
  return fmtNum(Math.round(v));
}

export function scoreClass(score: number): string {
  return score >= 7.5 ? 's-high' : score >= 5 ? 's-mid' : 's-low';
}

/** Money with no decimals under a million ("$487K"), for a chip squeezed onto one row. */
export function roundMoney(v: number): string {
  const a = Math.abs(v);
  return a >= 1e4 && a < 1e6 ? `${v < 0 ? '-' : ''}$${Math.round(a / 1e3)}K` : money(v);
}
