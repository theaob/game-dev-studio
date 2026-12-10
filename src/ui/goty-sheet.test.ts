import { describe, expect, it } from 'vitest';
import { createGame } from '../core/sim';
import { playThrough } from '../core/bot';
import { renderSheet } from './sheets';

describe('Game of the Year page', () => {
  const s = createGame('Test Studio', 7);
  playThrough(s, 'casual', 52 * 12);
  const g = s.released.reduce((a, r) => (r.score > a.score ? r : a));
  g.goty = 1990;

  it('takes the keynote stage with the winner and a way back to work', () => {
    const html = renderSheet(s, { kind: 'goty', id: g.id });
    expect(html).toContain('class="keynote goty"');
    expect(html).toContain(g.name.replace(/&/g, '&amp;'));
    expect(html).toContain('Game of the Year<span>1990</span>');
    expect(html.trim().endsWith('</div>')).toBe(true);
    expect(html).toMatch(new RegExp(`data-action="share-game" data-arg="${g.id}"[\\s\\S]*data-action="close">Back to work</button>`));
  });

  it('shows nothing for a game that did not win', () => {
    const other = s.released.find((r) => r.id !== g.id && r.goty === undefined)!;
    expect(renderSheet(s, { kind: 'goty', id: other.id })).toBe('');
  });
});
