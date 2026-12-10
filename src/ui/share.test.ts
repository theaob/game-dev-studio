import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));

import { STORE_URL, canShareGame, shareCardHtml, shareHeadline, shareText, type Shareable } from './share';

const game = (over: Partial<Shareable> = {}): Shareable => ({
  id: 3,
  name: 'Dragon Café',
  genre: 'casual',
  topic: 'fantasy',
  platform: 'pc',
  score: 8.4,
  reviews: [8, 9, 8, 8],
  releaseWeek: 0,
  ...over,
});

describe('sharing a game', () => {
  it('offers to share Game of the Year winners, awards and well-reviewed games only', () => {
    expect(canShareGame({ score: 7.9 })).toBe(false);
    expect(canShareGame({ score: 8 })).toBe(true);
    expect(canShareGame({ score: 6, goty: 1994 })).toBe(true);
    expect(canShareGame({ score: 6, acclaim: 'choice' })).toBe(true);
  });

  it('leads with the biggest thing the game won', () => {
    expect(shareHeadline(game({ score: 9.6, goty: 1994 })).title).toBe('Game of the Year 1994');
    expect(shareHeadline(game({ score: 10 })).title).toBe('Instant Classic');
    expect(shareHeadline(game()).tier).toBe('hit');
  });

  it('writes a message with the studio, game and score; the link is added by the share sheet', () => {
    expect(shareText('Novaworks', game({ goty: 1994, score: 9.2 }))).toBe(
      '🏆 My studio Novaworks just won Game of the Year 1994 with "Dragon Café" (9.2/10)! Run your own game studio in Game Dev Studio:',
    );
    expect(shareText('Novaworks', game())).toContain('scored 8.4/10');
    expect(STORE_URL).toBe('https://play.google.com/store/apps/details?id=io.github.theaob.gamedevstudio');
  });

  it('draws a card that escapes player-typed names', () => {
    const html = shareCardHtml('<b>Evil</b>', game({ name: 'A <script>', goty: 1994 }));
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Evil</b>');
    expect(html).toContain('Game of the Year 1994');
    expect(html).toContain('8.4');
  });
});
