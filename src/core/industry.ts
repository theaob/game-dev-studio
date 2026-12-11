import { dollars, fmtNum, lower, score1, t, tp } from '../i18n';
/**
 * The wider games industry: a yearly trend (a hot genre and topic that sell
 * better), rival studios releasing games, platform rumours and a yearly
 * round-up. It all shows up as headlines on the News tab.
 */
import { GENRES, HARDWARE_NEWS, PLATFORMS, TOPICS, genreById, topicById, type Platform } from './data';
import { pick, random, range } from './rng';
import { SALES_WEEKS, notify, randomTitle } from './sim';
import { GOTY_ICON, GOTY_SALES_BOOST, gotyFans } from './acclaim';
import { WEEKS_PER_MONTH, WEEKS_PER_YEAR, marketWeek, yearOf } from './time';
import { platformKeynote } from './keynote';
import type { GameState, GenreId, IndustryState, NoticeKind, SimEvent } from './types';

/** Sales bonus for a game in the trending genre / on the trending topic. */
export const TREND_GENRE_BONUS = 1.15;
export const TREND_TOPIC_BONUS = 1.1;
/** A rival's hit with the same topic and genre this recently takes some of your sales. */
export const RIVAL_CLASH_WEEKS = 26;
export const RIVAL_CLASH_MULT = 0.85;
export const RIVAL_HIT_SCORE = 8;
/** Chance per week that some rival releases a game. */
const RIVAL_RELEASE_CHANCE = 0.15;
const MAX_HEADLINES = 80;
/** The week of the year the summer games show is on (early June), where new hardware is announced. */
export const SHOW_WEEK = 5 * WEEKS_PER_MONTH;

export interface Rival {
  name: string;
  /** Year the studio opens (and starts releasing games). */
  from: number;
  /** Year it closes, if it does. */
  until?: number;
  /** Typical review score. */
  quality: number;
  genres: GenreId[];
}

export const RIVALS: Rival[] = [
  { name: 'Bitwise Bros', from: 1985, until: 1999, quality: 6.5, genres: ['action', 'puzzle'] },
  { name: 'Lunar Soft', from: 1985, quality: 7, genres: ['adventure', 'rpg'] },
  { name: 'Ironclad Interactive', from: 1987, quality: 7.3, genres: ['strategy', 'simulation'] },
  { name: 'Pixelforge', from: 1990, quality: 7.6, genres: ['action', 'rpg', 'platformer'] },
  { name: 'Quokka Games', from: 1993, until: 2012, quality: 6.4, genres: ['casual', 'puzzle'] },
  { name: 'Northwind Studios', from: 1997, quality: 8, genres: ['rpg', 'adventure'] },
  { name: 'Hexagon Labs', from: 2001, quality: 7.4, genres: ['strategy', 'simulation', 'puzzle'] },
  { name: 'Cobalt Entertainment', from: 2004, quality: 7.8, genres: ['action', 'adventure', 'shooter'] },
  { name: 'Tiny Lantern', from: 2009, quality: 7.2, genres: ['puzzle', 'casual', 'adventure', 'rhythm'] },
  { name: 'Spark & Moss', from: 2013, quality: 7.5, genres: ['casual', 'simulation'] },
];

export function activeRivals(year: number): Rival[] {
  return RIVALS.filter((r) => year >= r.from && (r.until === undefined || year < r.until));
}

function industry(state: GameState): IndustryState {
  return (state.industry ??= { headlines: [], rivalGames: [] });
}

export function headline(state: GameState, icon: string, text: string, kind: NoticeKind = 'info') {
  const ind = industry(state);
  ind.headlines.push({ week: state.week, icon, text, kind });
  if (ind.headlines.length > MAX_HEADLINES) ind.headlines.splice(0, ind.headlines.length - MAX_HEADLINES);
}

/** Picks this year's hot genre and topic (never the same as last year's). */
export function newTrend(state: GameState) {
  const ind = industry(state);
  const year = yearOf(state.week);
  const genre = pick(state, GENRES.filter((g) => g.id !== ind.trend?.genre)).id;
  const topic = pick(state, TOPICS.filter((t) => t.id !== ind.trend?.topic)).id;
  ind.trend = { year, genre, topic };
  const owned = state.topics.includes(topic) ? '' : ` ${t('(research it to cash in)')}`;
  headline(state, '🔥', t("{year} trend: players can't get enough of {genre} games, and {topic} is the topic everyone is talking about.", { year, genre: genreById(genre).name, topic: topicById(topic).name }) + owned, 'good');
}

/** Sales multiplier from this year's trend. */
export function trendMult(state: GameState, genre: string, topic: string): number {
  const t = state.industry?.trend;
  if (!t) return 1;
  return (t.genre === genre ? TREND_GENRE_BONUS : 1) * (t.topic === topic ? TREND_TOPIC_BONUS : 1);
}

/** A recent rival hit with the same topic and genre, if any. */
export function rivalClash(state: GameState, genre: string, topic: string) {
  return state.industry?.rivalGames.find(
    (g) => g.genre === genre && g.topic === topic && g.score >= RIVAL_HIT_SCORE && state.week - g.week < RIVAL_CLASH_WEEKS,
  );
}

function rivalRelease(state: GameState) {
  const ind = industry(state);
  const year = yearOf(marketWeek(state.week));
  const rivals = activeRivals(year).filter((r) => !state.acquired?.includes(r.name));
  if (!rivals.length) return;
  const rival = pick(state, rivals);
  // Rivals chase the trend some of the time.
  const trend = ind.trend;
  const genre = trend && random(state) < 0.35 ? (trend.genre as GenreId) : pick(state, rival.genres);
  const topic = trend && random(state) < 0.35 ? trend.topic : pick(state, TOPICS).id;
  const platforms = PLATFORMS.filter((p) => year >= p.start && (p.end === undefined || year < p.end));
  const platform = pick(state, platforms);
  const name = randomTitle(genre, undefined, topic, () => random(state));
  const score = Math.round(Math.min(9.9, Math.max(2.5, rival.quality + range(state, -2, 1.8))) * 10) / 10;
  ind.rivalGames.push({ week: state.week, studio: rival.name, name, genre, topic, score });
  if (ind.rivalGames.length > 30) ind.rivalGames.shift();
  const what = t('{topic} {genre} on {platform}', { topic: topicById(topic).name, genre: genreById(genre).name, platform: platform.name });
  if (score >= 9) headline(state, '🏆', t("{studio}'s {game} ({what}) is a smash hit: {score}. {topic} {genre} games will have a hard time for a while.", { studio: rival.name, game: name, what, score: score1(score), topic: topicById(topic).name, genre: genreById(genre).name }), 'bad');
  else if (score >= RIVAL_HIT_SCORE) headline(state, '⭐', t('{studio} released {game} ({what}) to great reviews: {score}.', { studio: rival.name, game: name, what, score: score1(score) }), 'info');
  else if (score < 5) headline(state, '💥', t("{studio}'s {game} ({what}) flopped with {score}.", { studio: rival.name, game: name, what, score: score1(score) }), 'info');
  else headline(state, '🎮', t('{studio} released {game} ({what}): {score}.', { studio: rival.name, game: name, what, score: score1(score) }), 'info');
}

function yearlyIndustry(state: GameState, events: SimEvent[]) {
  const year = yearOf(state.week);
  const last = year - 1;
  const mine = state.released.filter((g) => yearOf(g.releaseWeek) === last);
  if (mine.length) {
    const avg = mine.reduce((a, g) => a + g.score, 0) / mine.length;
    const revenue = mine.reduce((a, g) => a + g.revenue, 0);
    const best = mine.reduce((a, g) => (g.score > a.score ? g : a));
    headline(
      state,
      '🗓️',
      tp(mine.length, '{year} in review: {studio} released {n} game (average {avg}, {revenue} so far). Best: {best}.', '{year} in review: {studio} released {n} games (average {avg}, {revenue} so far). Best: {best}.', { year: last, studio: state.studioName, avg: score1(avg), revenue: dollars(revenue), best: best.name }),
      avg >= 7 ? 'good' : avg < 5 ? 'bad' : 'info',
    );
  }
  for (const p of PLATFORMS) {
    if (p.start === year) {
      headline(state, '🚀', t('The {name} ({kind}) is out now!', { name: p.name, kind: p.kind }), 'good');
      events.push({ type: 'keynote', keynote: platformKeynote(p, year) });
    }
    if (p.start === year + 1) headline(state, '👀', comingNextYear(p));
    if (p.end === year) headline(state, '🪦', t('The {name} has been discontinued.', { name: p.name }));
    if (p.end === year + 1) headline(state, '📉', t('The {name} is on its way out: it will be discontinued next year.', { name: p.name }), 'bad');
  }
  for (const n of HARDWARE_NEWS) if (n.year === year) headline(state, n.icon, n.text, n.kind ?? 'info');
  for (const r of RIVALS) {
    if (r.from === year && year > RIVALS[0].from) headline(state, '🏢', t('A new studio, {name}, has opened its doors.', { name: r.name }));
    if (r.until === year && !state.acquired?.includes(r.name)) headline(state, '🏚️', t('{name} has closed down.', { name: r.name }), 'bad');
  }
  gameOfTheYear(state, last);
  newTrend(state);
}

/**
 * Names the best-reviewed game released in `year`, the studio's or a rival's
 * (ties go to the studio). A winning studio game gets fans, more sales if it's
 * still on sale, and the award saved on it.
 */
export function gameOfTheYear(state: GameState, year: number) {
  const mine = state.released.filter((g) => yearOf(g.releaseWeek) === year);
  const rivals = (state.industry?.rivalGames ?? []).filter((g) => yearOf(g.week) === year);
  const best = mine.length ? mine.reduce((a, g) => (g.score > a.score ? g : a)) : undefined;
  const rival = rivals.length ? rivals.reduce((a, g) => (g.score > a.score ? g : a)) : undefined;
  if (best && (!rival || best.score >= rival.score)) {
    best.goty = year;
    const fans = gotyFans(state.fans);
    state.fans += fans;
    best.fansGained += fans;
    const remaining = Math.max(0, best.targetUnits - best.unitsSold);
    const onSale = remaining > 0 && best.weeksOnMarket < SALES_WEEKS;
    if (onSale) best.targetUnits += Math.round(remaining * GOTY_SALES_BOOST);
    const beat = rival ? ` ${t("It beat {studio}'s {game} ({score}).", { studio: rival.studio, game: rival.name, score: score1(rival.score) })}` : '';
    headline(state, GOTY_ICON, t("Game of the Year {year}: {studio}'s {game} ({score})!", { year, studio: state.studioName, game: best.name, score: score1(best.score) }) + beat, 'good');
    const won = onSale
      ? t('{game} is Game of the Year {year}! +{fans} fans, {pct}% more copies of what it has left to sell.', { game: best.name, year, fans: fmtNum(fans), pct: Math.round(GOTY_SALES_BOOST * 100) })
      : t('{game} is Game of the Year {year}! +{fans} fans.', { game: best.name, year, fans: fmtNum(fans) });
    notify(state, `${GOTY_ICON} ${won}`, 'good');
  } else if (rival) {
    const yours = best && best.score >= RIVAL_HIT_SCORE ? ` ${t('Your best, {game} ({score}), was in the running.', { game: best.name, score: score1(best.score) })}` : '';
    headline(state, GOTY_ICON, t("Game of the Year {year}: {studio}'s {game} ({score}).", { year, studio: rival.studio, game: rival.name, score: score1(rival.score) }) + yours, 'info');
  }
}

/** The January headline the year before a platform launches. */
function comingNextYear(p: Platform): string {
  if (p.announced === undefined || p.announced >= p.start - 1) return t('Rumour: a new {kind}, the {name}, arrives next year.', { kind: lower(p.kind), name: p.name });
  if (p.codename) return t('{maker} reveals the real name of {codename}: the {name} arrives next year.', { maker: p.maker ?? '', codename: p.codename, name: p.name });
  return t('The {name} from {maker} arrives next year.', { name: p.name, maker: p.maker ?? '' });
}

/** Whether a platform has been announced (or rumoured) by `week`, before it's out. */
export function isPlatformAnnounced(p: Platform, week: number): boolean {
  const year = yearOf(week);
  if (year >= p.start) return false;
  if (year === p.start - 1) return true;
  return p.announced !== undefined && (year > p.announced || (year === p.announced && week % WEEKS_PER_YEAR >= SHOW_WEEK));
}

/** What the News tab calls a platform that isn't out yet: its codename until the January before launch. */
export function announcedName(p: Platform, week: number): string {
  return p.codename && yearOf(week) < p.start - 1 ? p.codename : p.name;
}

/** The summer show: makers announce the hardware they'll launch in the next few years. */
function summerShow(state: GameState) {
  const year = yearOf(state.week);
  for (const p of PLATFORMS) {
    if (p.announced !== year) continue;
    const when = p.start === year + 1 ? t('next year') : t('in {year}', { year: p.start });
    const text = p.codename && p.start > year + 1
      ? t("{maker} announces new {kind} hardware, codename {codename}. It's due {when}.", { maker: p.maker ?? '', kind: lower(p.kind), codename: p.codename, when })
      : t('{maker} announces the {name}, a new {kind} out {when}.', { maker: p.maker ?? '', name: p.name, kind: lower(p.kind), when });
    headline(state, '📣', text, 'info');
    notify(state, `📣 ${text}`, 'info');
  }
}

/** Weekly industry news. Call after the week has advanced. New hardware launches add a keynote to `events`. */
export function tickIndustry(state: GameState, events: SimEvent[] = []) {
  if (!state.industry?.trend) newTrend(state);
  if (state.week % WEEKS_PER_YEAR === 0) yearlyIndustry(state, events);
  if (state.week % WEEKS_PER_YEAR === SHOW_WEEK) summerShow(state);
  if (random(state) < RIVAL_RELEASE_CHANCE) rivalRelease(state);
}
