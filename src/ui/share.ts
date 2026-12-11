/**
 * Bragging rights: a Game of the Year win or a well-reviewed release can be shared
 * to any app on the phone. The game draws a share card (cover, award, score), saves
 * it as a picture and hands it to the system share sheet with a line of text and the
 * store link. Only the OS share sheet is used: no social SDKs, nothing tracked, which
 * keeps the app inside Google Play's Families rules.
 */
import { Capacitor } from '@capacitor/core';
import { GOTY_ICON, acclaimOf } from '../core/acclaim';
import { genreById, platformById, topicById } from '../core/data';
import { yearOf } from '../core/time';
import type { ReleasedGame } from '../core/types';
import { releaseCelebration } from './celebration';
import { coverArt } from './cover';
import { esc } from './format';
import { score1, t } from '../i18n';

/** Where friends can get the game. */
export const STORE_URL = 'https://play.google.com/store/apps/details?id=io.github.theaob.gamedevstudio';
export const APP_NAME = 'Game Dev Studio';

/** Reviews this good (or any award) are worth showing off. */
export const SHARE_MIN_SCORE = 8;

export type Shareable = Pick<ReleasedGame, 'name' | 'genre' | 'topic' | 'platform' | 'score' | 'reviews' | 'releaseWeek' | 'acclaim' | 'goty' | 'cover' | 'id' | 'series'>;

export function canShareGame(g: Pick<ReleasedGame, 'score' | 'acclaim' | 'goty'>): boolean {
  return g.goty !== undefined || g.score >= SHARE_MIN_SCORE || !!acclaimOf(g);
}

/** The headline of the card: the biggest thing the game achieved. */
export function shareHeadline(g: Shareable): { icon: string; title: string; tier: string } {
  if (g.goty !== undefined) return { icon: GOTY_ICON, title: t('Game of the Year {year}', { year: g.goty }), tier: 'goty' };
  const party = releaseCelebration(g);
  if (party) return { icon: party.icon, title: party.title.replace(/!$/, ''), tier: party.tier };
  return { icon: '⭐', title: t('Critics love it'), tier: 'hit' };
}

/** The message that goes with the picture. The share sheet adds the store link after it. */
export function shareText(studio: string, g: Shareable): string {
  const score = `${score1(g.score)}/10`;
  const name = `"${g.name}"`;
  if (g.goty !== undefined) return `🏆 ${t('My studio {studio} just won Game of the Year {year} with {game} ({score})! Run your own game studio in {app}:', { studio, year: g.goty, game: name, score, app: APP_NAME })}`;
  const h = shareHeadline(g);
  if (h.tier !== 'hit') return `${h.icon} ${t('{game} by my studio {studio} is a {award}! Reviewers gave it {score}. Run your own game studio in {app}:', { game: name, studio, award: h.title, score, app: APP_NAME })}`;
  return `🎮 ${t('{game} by my studio {studio} scored {score} with the critics! Run your own game studio in {app}:', { game: name, studio, score, app: APP_NAME })}`;
}

/** Long names step down a size so they fit in two lines of the pixel font. */
function nameSize(name: string): string {
  return name.length > 26 ? ' sc-name-xs' : name.length > 16 ? ' sc-name-sm' : '';
}

/** The picture: a 4:5 card (540×675, saved at 2×) that reads well in any feed. */
export function shareCardHtml(studio: string, g: Shareable): string {
  const h = shareHeadline(g);
  const year = g.goty ?? yearOf(g.releaseWeek);
  return `
    <div class="share-card sc-${h.tier}">
      <div class="sc-glow"></div>
      <p class="sc-eyebrow">${t('{studio} presents', { studio: esc(studio) })}<span>${year}</span></p>
      <div class="sc-cover">${coverArt(g, 'lg')}</div>
      <div class="sc-award"><span class="sc-award-icon">${h.icon}</span>${esc(h.title)}</div>
      <div class="sc-body">
        <h2 class="sc-name${nameSize(g.name)}">${esc(g.name)}</h2>
        <p class="sc-kind">${esc(topicById(g.topic).name)} ${esc(genreById(g.genre).name)} · ${esc(platformById(g.platform).name)}</p>
        <div class="sc-scores">
          <div class="sc-score"><b>${score1(g.score)}</b><small>/10</small></div>
          <div class="sc-critics">
            <small>${t('Critics')}</small>
            <div class="sc-reviews">${g.reviews.map((r) => `<span>${r}</span>`).join('')}</div>
          </div>
        </div>
      </div>
      <div class="sc-footer">
        <img class="sc-logo" src="icon.svg" alt="" />
        <span class="sc-brand"><b lang="en">${APP_NAME}</b><small>${t('Run your own game studio')}</small></span>
        <span class="sc-store"><small>${t('Free on')}</small><b>Google Play</b></span>
      </div>
    </div>`;
}

export type ShareResult = 'shared' | 'cancelled' | 'downloaded' | 'failed';

/** Draws the card to a PNG (base64, no data: prefix). */
async function renderCard(studio: string, g: Shareable): Promise<string> {
  const { toPng } = await import('html-to-image');
  const host = document.createElement('div');
  host.className = 'share-stage';
  host.innerHTML = shareCardHtml(studio, g);
  document.body.appendChild(host);
  try {
    const card = host.firstElementChild as HTMLElement;
    await document.fonts?.ready;
    await Promise.all([...card.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
    const url = await toPng(card, { pixelRatio: 2, cacheBust: false, width: 540, height: 675 });
    return url.slice(url.indexOf(',') + 1);
  } finally {
    host.remove();
  }
}

function fileName(g: Shareable): string {
  const slug = g.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
  return `${slug}.png`;
}

/** Opens the share sheet for a game. Never throws. */
export async function shareGame(studio: string, g: Shareable): Promise<ShareResult> {
  const text = shareText(studio, g);
  try {
    const png = await renderCard(studio, g);
    if (Capacitor.isNativePlatform()) {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
      const saved = await Filesystem.writeFile({ path: `share/${fileName(g)}`, data: png, directory: Directory.Cache, recursive: true });
      try {
        await Share.share({ title: g.name, text, url: STORE_URL, files: [saved.uri], dialogTitle: t('Share your game') });
        return 'shared';
      } catch (e) {
        // Closing the share sheet without picking an app rejects too.
        return /cancel/i.test(String((e as Error)?.message ?? e)) ? 'cancelled' : 'failed';
      }
    }
    // The browser build: the Web Share API where it takes files, a download otherwise.
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const file = new File([blob], fileName(g), { type: 'image/png' });
    const data: ShareData = { title: g.name, text: `${text} ${STORE_URL}`, files: [file] };
    if (navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return 'shared';
      } catch (e) {
        return (e as DOMException)?.name === 'AbortError' ? 'cancelled' : 'failed';
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await navigator.clipboard?.writeText(`${text} ${STORE_URL}`).catch(() => undefined);
    return 'downloaded';
  } catch (e) {
    console.warn('share failed', e);
    return 'failed';
  }
}
