import { describe, expect, it } from 'vitest';
import { money, num, roundMoney } from './format';

describe('number formatting', () => {
  it('never shows 1000 of a unit, it steps up instead', () => {
    expect(num(999_960)).toBe('1.00M');
    expect(num(999_940)).toBe('999.9K');
    expect(num(999_996_000)).toBe('1.00B');
    expect(money(999_960)).toBe('$1.00M');
    expect(money(-999_999_999)).toBe('-$1.00B');
    expect(money(999_994_000)).toBe('$999.99M');
    expect(roundMoney(999_600)).toBe('$999.6K');
    expect(roundMoney(999_400)).toBe('$999K');
  });

  it('keeps the usual steps', () => {
    expect(money(9_999)).toBe('$9,999');
    expect(money(12_345)).toBe('$12.3K');
    expect(num(1_120_000)).toBe('1.12M');
    expect(money(12.3e9)).toBe('$12.30B');
  });
});
