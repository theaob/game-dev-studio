import { dollars, fmtNum, localize, t, tp } from '../i18n';
/**
 * Rewards for watching an optional video ad (Android app only). Each one has a
 * cooldown in game weeks, so they help without replacing the real economy.
 */
import { friendly, priceIndex } from './economy';
import { SALES_WEEKS, backingFor, boostWeeks, gameCost, headhuntBlocker, monthlyCosts, notify, startHeadhunt, weeklyRp } from './sim';
import type { GameSpec, GameState } from './types';

export type RewardId = 'investor' | 'espresso' | 'research' | 'headhunter' | 'pitch';

export interface Reward {
  id: RewardId;
  icon: string;
  name: string;
  desc: string;
  /** Game weeks before it can be claimed again. */
  cooldown: number;
  /** Offered somewhere else than the Store's list (the headhunter is in the Team tab, the pitch in the New game wizard). */
  notInStore?: boolean;
}

/** Game weeks between elevator pitches (counted from the start of the game they funded): half a year, so they can't pay for every game. */
export const PITCH_COOLDOWN = 26;

export const REWARDS: Reward[] = [
  { id: 'investor', icon: '💼', name: 'Investor visit', desc: 'An angel investor tops up your cash.', cooldown: 12 },
  { id: 'espresso', icon: '☕', name: 'Free Espresso Bar', desc: 'Four weeks of +20% design and tech points, on the house.', cooldown: 8 },
  { id: 'research', icon: '🔬', name: 'Research grant', desc: 'A university shares its findings with your team.', cooldown: 12 },
  { id: 'headhunter', icon: '🎸', name: 'Headhunter on the house', desc: 'The headhunter searches for a rockstar without charging a fee.', cooldown: 52, notInStore: true },
  { id: 'pitch', icon: '🎤', name: 'Elevator pitch', desc: 'Investors pay the upfront costs of a game you can\'t afford.', cooldown: PITCH_COOLDOWN, notInStore: true },
];
localize(REWARDS, ['name', 'desc']);

/** Espresso Bar weeks a reward gives (the same as buying it). */
const ESPRESSO_WEEKS = 4;

export function rewardById(id: string): Reward {
  const r = REWARDS.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown reward ${id}`);
  return r;
}

/** Cash from an investor: about a month of running costs, never less than a small studio's. */
export function investorCash(state: GameState): number {
  return friendly(Math.max(monthlyCosts(state), 6000 * priceIndex(state.week)));
}

/** RP from a research grant: about eight weeks of development. */
export function researchGrant(state: GameState): number {
  return Math.max(10, Math.round(weeklyRp(state) * 8));
}

/** What the reward gives right now, for the button label. */
export function rewardAmount(state: GameState, id: RewardId): string {
  if (id === 'investor') return `+${dollars(investorCash(state))}`;
  if (id === 'research') return t('+{n} RP', { n: researchGrant(state) });
  if (id === 'headhunter') return t('Free search');
  if (id === 'pitch') return t('Upfront costs');
  return t('+{n} weeks', { n: ESPRESSO_WEEKS });
}

/** Game weeks until a reward can be claimed again (0 = now). */
export function rewardCooldown(state: GameState, id: RewardId): number {
  const last = state.adRewards?.[id];
  if (last === undefined) return 0;
  return Math.max(0, last + rewardById(id).cooldown - state.week);
}

/** Why a reward can't be claimed right now, or null if it can. */
export function rewardBlocker(state: GameState, id: RewardId): string | null {
  if (state.over) return t('The game is over.');
  const wait = rewardCooldown(state, id);
  if (wait > 0) return tp(wait, 'Available again in {n} week.', 'Available again in {n} weeks.');
  if (id === 'espresso' && state.activity?.kind !== 'game') return t('Only while making a game.');
  if (id === 'headhunter') return headhuntBlocker(state, true);
  if (id === 'pitch') return t('Pitch from the New game screen.');
  return null;
}

/** Gives the reward (call once the ad has been watched). Returns an error message, or null on success. */
export function claimReward(state: GameState, id: RewardId): string | null {
  const blocked = rewardBlocker(state, id);
  if (blocked) return blocked;
  if (id === 'investor') {
    const cash = investorCash(state);
    state.cash += cash;
    notify(state, t('An investor believes in you: +{cash}.', { cash: dollars(cash) }), 'good');
  } else if (id === 'research') {
    const rp = researchGrant(state);
    state.rp += rp;
    notify(state, t('Research grant: +{n} RP.', { n: rp }), 'good');
  } else if (id === 'headhunter') {
    startHeadhunt(state, true);
  } else {
    state.boosts = { ...state.boosts, coffee: boostWeeks(state, 'coffee') + ESPRESSO_WEEKS };
    notify(state, t('Free Espresso Bar for {n} weeks!', { n: ESPRESSO_WEEKS }), 'good');
  }
  state.adRewards = { ...state.adRewards, [id]: state.week };
  return null;
}

/** Months of running costs (at least a small studio's) a bailout leaves in the bank once the debt is paid off. */
export const BAILOUT_MONTHS = 3;

/** A bailout pays off the debt and leaves a few months of running costs, so the studio has time to recover. */
export function bailoutCash(state: GameState): number {
  return friendly(Math.max(0, -state.cash) + BAILOUT_MONTHS * investorCash(state));
}

/** The first bankruptcy in a save can be undone once by watching a video. */
export function canBailout(state: GameState): boolean {
  return state.over === 'bankrupt' && !state.bailoutUsed;
}

/** Rescues a bankrupt studio (call once the ad has been watched). Returns an error message, or null on success. */
export function claimBailout(state: GameState): string | null {
  if (!canBailout(state)) return state.bailoutUsed ? t('You have already had your bailout.') : t('The studio is not bankrupt.');
  const cash = bailoutCash(state);
  state.cash += cash;
  state.debtStrikes = 0;
  state.over = null;
  state.bailoutUsed = true;
  notify(state, t("A bailout saved the studio: +{cash}. There won't be another one!", { cash: dollars(cash) }), 'good');
  return null;
}

// ---------------------------------------------------------------------------
// Elevator pitch: investors pay a game's upfront costs
// ---------------------------------------------------------------------------

/**
 * Why investors won't hear a pitch for this game right now, or null if they will. Only for a game
 * the studio can't afford, and once per PITCH_COOLDOWN weeks (counted when a funded game starts).
 */
export function pitchBlocker(state: GameState, spec: GameSpec): string | null {
  if (state.over) return t('The game is over.');
  if (state.activity) return t('Your team is busy.');
  const due = gameCost(state, spec).total - backingFor(state, spec);
  if (due <= Math.max(0, state.cash)) return t('You can afford this one.');
  const wait = rewardCooldown(state, 'pitch');
  if (wait > 0) return tp(wait, 'Investors will hear another pitch in {n} week.', 'Investors will hear another pitch in {n} weeks.');
  return null;
}

/**
 * The investors back the game (call once the ad has been watched): they pledge its whole upfront
 * cost, paid when development starts. The cooldown starts then too, so backing out costs nothing.
 */
export function claimPitch(state: GameState, spec: GameSpec): string | null {
  const blocked = pitchBlocker(state, spec);
  if (blocked) return blocked;
  spec.backing = gameCost(state, spec).total;
  return null;
}

// ---------------------------------------------------------------------------
// Press tour: a launch boost for one game
// ---------------------------------------------------------------------------

/** A press tour sells this much more of what a game has left to sell (as much as winning Game of the Year). */
export const PRESS_TOUR_BOOST = 0.25;

/** Why a game can't get a press tour, or null if it can. One per game, while it's on sale. */
export function pressTourBlocker(state: GameState, gameId: number): string | null {
  if (state.over) return t('The game is over.');
  const g = state.released.find((x) => x.id === gameId);
  if (!g) return t('Game not found.');
  if (g.pressTour) return t('This game already had its press tour.');
  if (g.weeksOnMarket >= SALES_WEEKS) return t('This game is no longer on sale.');
  return null;
}

/** Extra copies a press tour would sell right now. */
export function pressTourCopies(state: GameState, gameId: number): number {
  const g = state.released.find((x) => x.id === gameId);
  return g ? Math.round(Math.max(0, g.targetUnits - g.unitsSold) * PRESS_TOUR_BOOST) : 0;
}

/** Sends the game on a press tour (call once the ad has been watched). Returns an error message, or null on success. */
export function claimPressTour(state: GameState, gameId: number): string | null {
  const blocked = pressTourBlocker(state, gameId);
  if (blocked) return blocked;
  const g = state.released.find((x) => x.id === gameId)!;
  const copies = pressTourCopies(state, gameId);
  g.targetUnits += copies;
  g.pressTour = true;
  notify(state, t('{game} went on a press tour: about {n} more copies to sell.', { game: g.name, n: fmtNum(copies) }), 'good');
  return null;
}
