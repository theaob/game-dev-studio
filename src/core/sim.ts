import { LOCALIZED, dollars, fmtNum, lower, score1, t, tp } from '../i18n';
import {
  AREAS,
  FIRST_NAMES,
  GENRES,
  LAST_NAMES,
  MARKETING,
  OFFICES,
  PHASES,
  PLATFORMS,
  RESEARCH,
  SIZES,
  storeItemById,
  GENRE_TITLES,
  TOPIC_TITLE_WORDS,
  TOPICS,
  PERFECT_FIT,
  genreById,
  isPlatformAvailable,
  marketingById,
  platformById,
  platformBuyers,
  sizeById,
  topicById,
} from './data';
import type { StoreItemId } from './data';
import {
  EXPO_BOOKING_WEEKS,
  EXPO_WEEK,
  HYPE_DECAY,
  MAX_HYPE,
  boothById,
  boothPrice,
  hypeEffect,
  promoById,
  promoPrice,
  salesPushById,
  salesPushPrice,
  weeklyHype,
  weeksToExpo,
} from './marketing';
import type { BoothId, PromoId, SalesPushId } from './marketing';
import { STARTING_CASH, founderSalary, friendly, marketingCost, officeCost, officeRent, priceIndex, reachableUsers, sizeCost } from './economy';
import { int, pick, random, range } from './rng';
import { RIVAL_CLASH_MULT, newTrend, rivalClash, tickIndustry, trendMult } from './industry';
import { hasSequel, sequelSalesMult, seriesNumber } from './sequels';
import { acclaimFor, longAwaitedHype, sequelHype } from './acclaim';
import { ESPORTS_FANS, PUBLISHING_SALES, hasVenture, licenseCost, phaseWeeks, platformFit, ventureHypeMult } from './ventures';
import { expertiseMult, genreLevel, topicLevel } from './expertise';
import { rndBugMult, rndDesignMult, rndTechMult } from './rnd';
import { engineById, engineTechMult, isEngineFeature, tickEngine } from './engines';
import { rollDecision } from './events';
import { average, benchmark, clamp, evaluate, normalizeFocus, rollReviews, scoreFactor } from './scoring';
import { END_YEAR, START_YEAR, TOTAL_WEEKS, WEEKS_PER_MONTH, WEEKS_PER_YEAR, formatShortDate, marketWeek, yearFraction, yearOf } from './time';
import type {
  ContractOffer,
  ExpoReport,
  GameProject,
  GameSpec,
  GenreId,
  PolishMode,
  GameState,
  NoticeKind,
  ReleaseReport,
  ReleasedGame,
  SimEvent,
  Staff,
} from './types';

export const SAVE_VERSION = 1;
export const SALES_WEEKS = 16;
const SALES_DECAY = 0.8;
const MAX_NOTICES = 40;
/** Weekly chance that a developer gets in the zone, and how much more they produce while there. */
export const ZONE_CHANCE = 0.06;
export const ZONE_BOOST = 1.8;

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function createGame(studioName: string, seed = Date.now()): GameState {
  const state: GameState = {
    version: SAVE_VERSION,
    rng: seed | 0,
    week: 0,
    studioName: studioName.trim() || 'Garage Games',
    cash: STARTING_CASH,
    fans: 0,
    rp: 0,
    officeLevel: 0,
    staff: [],
    candidates: [],
    nextId: 1,
    researched: [],
    topics: TOPICS.filter((t) => t.cost === 0).map((t) => t.id),
    licenses: ['pc'],
    activity: null,
    contractOffers: [],
    released: [],
    knowledge: { combos: {}, areas: {}, balance: {} },
    notices: [],
    bestPPW: 0,
    totalRevenue: 0,
    debtStrikes: 0,
    over: null,
    engines: [],
  };
  state.staff.push({ id: state.nextId++, name: t('You'), design: 3, tech: 3, speed: 1, salary: 0, founder: true, hiredWeek: 0 });
  refreshContracts(state);
  refreshCandidates(state);
  notify(state, t('{studio} opens its doors in a humble garage. Time to make some games!', { studio: state.studioName }), 'good');
  newTrend(state);
  return state;
}

// ---------------------------------------------------------------------------
// Derived values
// ---------------------------------------------------------------------------

export function currentYear(state: GameState): number {
  return yearOf(state.week);
}

export function availablePlatforms(state: GameState) {
  const year = yearFraction(marketWeek(state.week));
  return PLATFORMS.filter((p) => isPlatformAvailable(p, year));
}

/** Genres the studio can make: the starting ones and those it has researched. */
export function availableGenres(state: GameState) {
  return GENRES.filter((g) => !g.research || hasResearch(state, g.research));
}

export function monthlyCosts(state: GameState): number {
  return officeRent(state, state.officeLevel) + state.staff.reduce((a, s) => a + staffSalary(state, s), 0);
}

/** What someone costs per month; the founder's wage follows the price index. */
export function staffSalary(state: GameState, s: Staff): number {
  return s.founder ? founderSalary(state) : s.salary;
}

export function officeCapacity(state: GameState): number {
  return OFFICES[state.officeLevel].capacity;
}

export function hasResearch(state: GameState, id: string): boolean {
  return state.researched.includes(id);
}

/** The engine the game in development is made with, if any. */
function activeEngineId(state: GameState): number | undefined {
  return state.activity?.kind === 'game' ? state.activity.engine : undefined;
}

/** Tech output: the features of the game's custom engine (see engines.ts), Engine R&D and the Store. */
export function techMultiplier(state: GameState, engineId = activeEngineId(state)): number {
  const engine = engineById(state, engineId);
  return (engine ? engineTechMult(engine.features) : 1) * rndTechMult(state) * storeOutputMultiplier(state);
}

export function designMultiplier(state: GameState): number {
  let m = 1;
  if (hasResearch(state, 'design1')) m *= 1.15;
  if (hasResearch(state, 'design2')) m *= 1.15;
  if (hasResearch(state, 'design3')) m *= 1.2;
  return m * rndDesignMult(state) * storeOutputMultiplier(state);
}

export function bugMultiplier(state: GameState): number {
  let m = 1;
  if (hasResearch(state, 'qa1')) m *= 0.7;
  if (hasResearch(state, 'qa2')) m *= 0.7;
  if (hasUpgrade(state, 'tests')) m *= 0.85;
  return m * rndBugMult(state);
}

// ---------------------------------------------------------------------------
// Store power-ups

export function hasUpgrade(state: GameState, id: StoreItemId): boolean {
  return state.upgrades?.includes(id) ?? false;
}

/** Game-development weeks left on a boost (0 when inactive). */
export function boostWeeks(state: GameState, id: StoreItemId): number {
  return state.boosts?.[id] ?? 0;
}

/** Output from store items: the espresso bar boost and ergonomic chairs. */
export function storeOutputMultiplier(state: GameState): number {
  return (boostWeeks(state, 'coffee') > 0 ? 1.2 : 1) * (hasUpgrade(state, 'chairs') ? 1.05 : 1);
}

/** Chance per week that someone not already in the zone gets in it. */
export function zoneChance(state: GameState): number {
  return ZONE_CHANCE * (boostWeeks(state, 'pizza') > 0 ? 3 : 1) * (hasUpgrade(state, 'headphones') ? 1.5 : 1);
}

/** How much hype is left after a week: a fan forum halves how much fades away. */
export function hypeDecay(state: GameState): number {
  return hasUpgrade(state, 'forum') ? 1 - (1 - HYPE_DECAY) / 2 : HYPE_DECAY;
}

/** Price today: boosts scale with team size, and everything with the years like salaries. */
export function storePrice(state: GameState, id: StoreItemId): number {
  const item = storeItemById(id);
  const team = item.kind === 'upgrade' ? 1 : Math.max(1, state.staff.length);
  return friendly(item.price * team * priceIndex(state.week));
}

/** Why an item can't be bought right now, or null if it can. */
export function storeBlocker(state: GameState, id: StoreItemId): string | null {
  const item = storeItemById(id);
  if (item.kind === 'upgrade' && hasUpgrade(state, id)) return t('Already owned.');
  if (id === 'bugbash') {
    const p = state.activity;
    if (!p || p.kind !== 'game') return t('Only while making a game.');
    if (p.bugs <= 0) return t('No bugs to fix.');
  }
  if (storePrice(state, id) > state.cash) return t('Not enough cash.');
  return null;
}

/** Buys a store item. Returns an error message, or null on success. */
export function buyStoreItem(state: GameState, id: StoreItemId): string | null {
  const blocked = storeBlocker(state, id);
  if (blocked) return blocked;
  const item = storeItemById(id);
  state.cash -= storePrice(state, id);
  if (item.kind === 'boost') {
    state.boosts = { ...state.boosts, [id]: boostWeeks(state, id) + (item.weeks ?? 0) };
  } else if (item.kind === 'upgrade') {
    state.upgrades = [...(state.upgrades ?? []), id];
  } else if (id === 'bugbash' && state.activity?.kind === 'game') {
    const p = state.activity;
    p.bugs -= Math.min(p.bugs, Math.max(1, Math.round(p.bugs * 0.4)));
  }
  return null;
}

// ---------------------------------------------------------------------------
// The studio cat. Now and then, while a game is being made, it curls up on
// someone's lap, and a purring cat makes that developer work faster.

/** Output multiplier for whoever has the cat on their lap. */
export const CAT_LAP_BOOST = 1.3;
/** Weekly chance, during development, that the cat picks a lap. */
export const CAT_LAP_CHANCE = 0.15;
/** Weeks the cat wants to itself after a lap visit. */
export const CAT_COOLDOWN_WEEKS = 3;
/** How long the cat stays when the player puts it on a lap. */
export const CAT_PLACED_WEEKS = 3;

export function catBoost(state: GameState, staffId: number): number {
  return state.cat?.lap?.staffId === staffId ? CAT_LAP_BOOST : 1;
}

/** Who has the cat on their lap, if anyone. */
export function catLapStaff(state: GameState): Staff | undefined {
  const id = state.cat?.lap?.staffId;
  return id === undefined ? undefined : state.staff.find((s) => s.id === id);
}

/** The player puts the cat on someone's lap. Returns an error message, or null on success. */
export function placeCatOnLap(state: GameState, staffId: number): string | null {
  const s = state.staff.find((x) => x.id === staffId);
  if (!s) return t('Staff member not found.');
  if (state.cat?.lap?.staffId === staffId) return null;
  if ((state.cat?.cooldown ?? 0) > 0) return t('The cat wants some alone time.');
  state.cat = { lap: { staffId, weeks: CAT_PLACED_WEEKS } };
  return null;
}

/** The player lifts the cat off a lap: the boost ends and the cat wants some space. */
export function catLeaveLap(state: GameState): void {
  if (!state.cat?.lap) return;
  state.cat = { cooldown: CAT_COOLDOWN_WEEKS };
}

function tickCat(state: GameState, events: SimEvent[]) {
  const cat = (state.cat ??= {});
  if (cat.lap) {
    const owner = state.staff.find((s) => s.id === cat.lap!.staffId);
    cat.lap.weeks--;
    if (!owner || cat.lap.weeks <= 0) {
      events.push({ type: 'catLeft', staffId: cat.lap.staffId });
      state.cat = { cooldown: CAT_COOLDOWN_WEEKS };
    }
    return;
  }
  if (cat.cooldown) {
    cat.cooldown--;
    if (!cat.cooldown) delete cat.cooldown;
    return;
  }
  // Only working laps are warm enough: the cat picks someone while a game is in development.
  if (state.activity?.kind !== 'game' || !state.staff.length) return;
  if (random(state) >= CAT_LAP_CHANCE) return;
  const s = pick(state, state.staff);
  state.cat = { lap: { staffId: s.id, weeks: int(state, 2, 4) } };
  events.push({ type: 'catLap', staffId: s.id, name: s.name });
}

/** Boosts only count down while a game is being made. */
function tickBoosts(state: GameState) {
  if (!state.boosts) return;
  for (const [id, w] of Object.entries(state.boosts)) {
    if (!w || w <= 1) delete state.boosts[id];
    else state.boosts[id] = w - 1;
  }
}

export function availableSizes(state: GameState) {
  return SIZES.filter((s) => !s.research || hasResearch(state, s.research));
}

export function availableMarketing(state: GameState) {
  return MARKETING.filter((m) => (!m.research || hasResearch(state, m.research)) && (!m.fromYear || yearOf(state.week) >= m.fromYear));
}

export interface CostBreakdown {
  license: number;
  size: number;
  marketing: number;
  total: number;
}

export function gameCost(state: GameState, spec: Pick<GameSpec, 'platform' | 'size' | 'marketing'>): CostBreakdown {
  const license = licenseCost(state, platformById(spec.platform));
  const size = sizeCost(state, spec.size);
  const marketing = marketingCost(state, spec.marketing, spec.size);
  return { license, size, marketing, total: license + size + marketing };
}

export function salaryFor(state: GameState, design: number, tech: number): number {
  return Math.round(((800 + (design + tech) * 350) * priceIndex(state.week)) / 50) * 50;
}

// ---------------------------------------------------------------------------
// Actions — each returns an error message, or null on success.
// ---------------------------------------------------------------------------

export function validateGame(state: GameState, spec: GameSpec): string | null {
  if (state.over) return t('The game is over.');
  if (state.activity) return t('Your team is busy.');
  if (!spec.name.trim()) return t('Give your game a name.');
  if (!state.topics.includes(spec.topic)) return t('Topic not researched.');
  if (!availableGenres(state).some((g) => g.id === spec.genre)) return GENRES.some((g) => g.id === spec.genre) ? t('Genre not researched.') : t('Pick a genre.');
  const platform = PLATFORMS.find((p) => p.id === spec.platform);
  if (!platform || !isPlatformAvailable(platform, yearFraction(marketWeek(state.week)))) return t('Platform not available.');
  if (!availableSizes(state).some((s) => s.id === spec.size)) return t('Game size not researched.');
  if (!availableMarketing(state).some((m) => m.id === spec.marketing)) return t('Marketing not available.');
  if (spec.engine !== undefined && !engineById(state, spec.engine)) return t('That engine could not be found.');
  if (spec.sequelOf !== undefined) {
    const original = state.released.find((g) => g.id === spec.sequelOf);
    if (!original) return t('The original game could not be found.');
    if (hasSequel(state, original.id)) return t('{game} already has a sequel.', { game: original.name });
    if (original.topic !== spec.topic || original.genre !== spec.genre) return t("A sequel keeps the original's topic and genre.");
  }
  const cost = gameCost(state, spec).total - backingFor(state, spec);
  if (cost > Math.max(0, state.cash)) return t('You need {cost} to start this project.', { cost: dollars(cost) });
  return null;
}

/** How much of a game's upfront fee investors pay: what they pledged after an elevator pitch, never more than the fee. */
export function backingFor(state: GameState, spec: GameSpec): number {
  return Math.min(Math.max(0, spec.backing ?? 0), gameCost(state, spec).total);
}

export function startGame(state: GameState, spec: GameSpec, firstFocus: number[]): string | null {
  const err = validateGame(state, spec);
  if (err) return err;
  const cost = gameCost(state, spec);
  // Investors who liked the elevator pitch pay their share of the fee: dev kit and production budget first, then marketing.
  const backed = backingFor(state, spec);
  const budget = cost.license + cost.size - Math.min(backed, cost.license + cost.size);
  const marketing = cost.marketing - Math.max(0, backed - cost.license - cost.size);
  state.cash -= cost.total - backed;
  if (backed > 0) {
    state.adRewards = { ...state.adRewards, pitch: state.week };
    notify(state, t("Investors paid {cash} of {game}'s upfront costs.", { cash: dollars(backed), game: spec.name.trim() }), 'good');
  }
  if (cost.license > 0) {
    state.licenses.push(spec.platform);
    notify(state, t('Bought a {platform} dev kit license.', { platform: platformById(spec.platform).name }), 'info');
  }
  // A sequel to an award winner: players are waiting for it from day one.
  const original = spec.sequelOf !== undefined ? state.released.find((g) => g.id === spec.sequelOf) : undefined;
  const hype = original ? sequelHype(original, state.week) : 0;
  if (original && hype > 0) {
    const waited = longAwaitedHype(original, state.week) > 0 ? ` ${t("They've waited {n} years.", { n: Math.floor((state.week - original.releaseWeek) / WEEKS_PER_YEAR) })}` : '';
    notify(state, t("Fans of {game} can't wait for the sequel: +{hype} hype.", { game: original.name, hype }) + waited, 'good');
  }
  const { backing: _pledged, ...rest } = spec;
  const project: GameProject = {
    ...rest,
    name: spec.name.trim(),
    kind: 'game',
    startedWeek: state.week,
    phaseWeeks: phaseWeeks(state, spec.size),
    phase: 0,
    weekInPhase: 0,
    focus: [firstFocus.slice(), [50, 50, 50], [50, 50, 50]],
    awaitingFocus: false,
    polishWeeks: 0,
    design: 0,
    tech: 0,
    bugs: 0,
    areaPoints: AREAS.map(() => 0),
    contrib: {},
    cost: cost.total - backed,
    spend: { budget, marketing, team: 0 },
    ...(hype > 0 ? { hype, fanHype: hype } : {}),
  };
  state.activity = project;
  return null;
}

/** Sets the focus for the phase that is waiting for input and resumes development. */
export function setPhaseFocus(state: GameState, focus: number[]): string | null {
  const p = state.activity;
  if (!p || p.kind !== 'game' || !p.awaitingFocus) return t('Nothing is waiting for focus.');
  p.focus[p.phase] = focus.slice();
  p.awaitingFocus = false;
  return null;
}

export function startContract(state: GameState, offerId: number): string | null {
  if (state.over) return t('The game is over.');
  if (state.activity) return t('Your team is busy.');
  const offer = state.contractOffers.find((o) => o.id === offerId);
  if (!offer) return t('That contract is gone.');
  state.contractOffers = state.contractOffers.filter((o) => o.id !== offerId);
  state.activity = { kind: 'contract', offer, weeksDone: 0 };
  return null;
}

export function researchCost(id: string): number {
  const item = RESEARCH.find((r) => r.id === id);
  if (item) return item.cost;
  return topicById(id).cost;
}

export function researchBlocker(state: GameState, id: string): string | null {
  const item = RESEARCH.find((r) => r.id === id);
  if (item) {
    if (hasResearch(state, id)) return t('Already researched.');
    if (item.requires && !hasResearch(state, item.requires)) {
      return t('Requires {name}.', { name: RESEARCH.find((r) => r.id === item.requires)!.name });
    }
    if (item.minOffice !== undefined && state.officeLevel < item.minOffice) {
      return t('Requires a {office}.', { office: OFFICES[item.minOffice].name });
    }
    if (item.fromYear && yearOf(state.week) < item.fromYear) return t('Available from {year}.', { year: item.fromYear });
  } else {
    if (!TOPICS.some((t) => t.id === id)) return t('Unknown research.');
    if (state.topics.includes(id)) return t('Already researched.');
  }
  if (state.rp < researchCost(id)) return t('Not enough research points.');
  return null;
}

export function doResearch(state: GameState, id: string): string | null {
  const err = researchBlocker(state, id);
  if (err) return err;
  state.rp -= researchCost(id);
  const item = RESEARCH.find((r) => r.id === id);
  if (item) {
    state.researched.push(id);
    const genre = GENRES.find((g) => g.research === id);
    notify(
      state,
      genre
        ? t('New genre unlocked: {name}.', { name: genre.name })
        : isEngineFeature(id)
          ? t('New engine feature: {name}. Build it into a custom engine to use it.', { name: item.name })
          : t('Research complete: {name}.', { name: item.name }),
      'good',
    );
  } else {
    state.topics.push(id);
    notify(state, t('New topic unlocked: {name}.', { name: topicById(id).name }), 'good');
  }
  return null;
}

export function hire(state: GameState, candidateId: number): string | null {
  const c = state.candidates.find((s) => s.id === candidateId);
  if (!c) return t('Candidate not found.');
  if (state.staff.length >= officeCapacity(state)) return t('Your office is full. Upgrade to hire more staff.');
  if (state.cash < c.salary) return t("Hiring costs a recruiting fee of one month's salary ({cash}).", { cash: dollars(c.salary) });
  state.cash -= c.salary;
  state.candidates = state.candidates.filter((s) => s.id !== candidateId);
  state.staff.push({ ...c, hiredWeek: state.week });
  notify(state, t('{name} joined the team!', { name: c.name }), 'good');
  return null;
}

/** How long a headhunter takes to find a rockstar developer. */
export const HEADHUNT_WEEKS = 4;
/** The headhunter's fee, in months of the rockstar's expected salary. */
const HEADHUNT_FEE_MONTHS = 3;
/** Rockstars ask for this much more than the market rate for their skills. */
export const ROCKSTAR_SALARY_MULT = 1.5;

/** The best skill level ordinary applicants can have right now. */
function applicantSkillCap(state: GameState): number {
  return Math.min(10, 3.5 + (yearFraction(state.week) - START_YEAR) * 0.18);
}

/** What a headhunter charges to search for a rockstar developer. */
export function headhuntFee(state: GameState): number {
  const skill = Math.min(10, applicantSkillCap(state) + 2);
  return friendly(salaryFor(state, skill, skill) * ROCKSTAR_SALARY_MULT * HEADHUNT_FEE_MONTHS);
}

/** Why the headhunter can't search now, or null. `free`: the fee is waived (a reward video), so cash doesn't matter. */
export function headhuntBlocker(state: GameState, free = false): string | null {
  if (state.over) return t('The game is over.');
  if (state.headhunt) return t('The headhunter is already searching.');
  if (state.candidates.some((c) => c.rockstar)) return t('Your rockstar applicant is still waiting for an answer.');
  if (state.staff.length >= officeCapacity(state) && !OFFICES[state.officeLevel + 1]) return t('Your office is full, so a rockstar would have no desk.');
  if (!free && state.cash < headhuntFee(state)) return t('The headhunter charges {cash}.', { cash: dollars(headhuntFee(state)) });
  return null;
}

/** Pays a headhunter (or not, when `free`) to find a rockstar developer, who applies after HEADHUNT_WEEKS. */
export function startHeadhunt(state: GameState, free = false): string | null {
  const err = headhuntBlocker(state, free);
  if (err) return err;
  if (!free) state.cash -= headhuntFee(state);
  state.headhunt = { weeks: HEADHUNT_WEEKS };
  notify(state, t('A headhunter is searching for a rockstar developer.'), 'info');
  return null;
}

function tickHeadhunt(state: GameState) {
  if (!state.headhunt) return;
  if (--state.headhunt.weeks > 0) return;
  delete state.headhunt;
  const c = rockstarCandidate(state);
  state.candidates.unshift(c);
  notify(state, t('The headhunter found a rockstar: {name} wants to join! Check the Team tab.', { name: c.name }), 'good');
}

export function rockstarCandidate(state: GameState): Staff {
  const cap = applicantSkillCap(state);
  const skill = () => round1(Math.min(10, range(state, cap + 1, cap + 3)));
  const design = skill();
  const tech = skill();
  return {
    id: state.nextId++,
    name: `${pick(state, FIRST_NAMES)} ${pick(state, LAST_NAMES)}`,
    design,
    tech,
    speed: round1(range(state, 1.2, 1.45)),
    salary: Math.round((salaryFor(state, design, tech) * ROCKSTAR_SALARY_MULT) / 50) * 50,
    hiredWeek: state.week,
    rockstar: true,
  };
}

export function fire(state: GameState, staffId: number): string | null {
  const s = state.staff.find((x) => x.id === staffId);
  if (!s) return t('Staff member not found.');
  if (s.founder) return t("You can't fire yourself.");
  state.staff = state.staff.filter((x) => x.id !== staffId);
  if (state.cat?.lap?.staffId === staffId) state.cat = { cooldown: CAT_COOLDOWN_WEEKS };
  notify(state, t('{name} left the studio.', { name: s.name }), 'info');
  return null;
}

export function trainingCost(state: GameState, s: Staff, skill: 'design' | 'tech') {
  const cash = Math.max(2000, s.salary || salaryFor(state, s.design, s.tech));
  const rp = 5 + s[skill] * 4;
  // The course library makes every course cheaper.
  const m = hasUpgrade(state, 'courses') ? 0.75 : 1;
  return { cash: Math.round(cash * m), rp: Math.round(rp * m) };
}

/** Sends a staff member on a course: +0.5 to a skill. Uses research points and money. */
export function train(state: GameState, staffId: number, skill: 'design' | 'tech'): string | null {
  const s = state.staff.find((x) => x.id === staffId);
  if (!s) return t('Staff member not found.');
  if (s[skill] >= 10) return t('Already at maximum skill.');
  const cost = trainingCost(state, s, skill);
  if (state.rp < cost.rp) return t('Training needs {n} RP.', { n: cost.rp });
  if (state.cash < cost.cash) return t('Training costs {cash}.', { cash: dollars(cost.cash) });
  state.rp -= cost.rp;
  state.cash -= cost.cash;
  s[skill] = Math.min(10, Math.round((s[skill] + 0.5) * 10) / 10);
  return null;
}

export function upgradeOffice(state: GameState): string | null {
  const next = OFFICES[state.officeLevel + 1];
  if (!next) return t('You already have the biggest office.');
  const cost = officeCost(state, state.officeLevel + 1);
  if (state.cash < cost) return t('Moving costs {cash}.', { cash: dollars(cost) });
  state.cash -= cost;
  state.officeLevel++;
  notify(state, t('Moved into a {office}! Room for {n} people.', { office: next.name, n: next.capacity }), 'good');
  return null;
}

/** Ends polishing and releases the game. */
export function releaseGame(state: GameState): ReleaseReport | string {
  const p = state.activity;
  if (!p || p.kind !== 'game' || p.phase < 3) return t('Nothing to release.');

  const ev = evaluate(state, p);
  const reviews = rollReviews(state, ev.score);
  const score = average(reviews);
  const size = sizeById(p.size);
  const platform = platformById(p.platform);
  const market = marketingById(p.marketing);
  const year = yearFraction(marketWeek(state.week));
  const years = year - START_YEAR;

  // A platform discontinued during development still has owners, but they are drifting away.
  const users = platformBuyers(platform, year);
  const discontinued = platform.end !== undefined && year >= platform.end;
  const sf = scoreFactor(score);
  const original = p.sequelOf !== undefined ? state.released.find((g) => g.id === p.sequelOf) : undefined;
  // A sequel sells to the original's fans (or suffers from its reputation).
  const sequelMult = original ? sequelSalesMult(original) : 1;
  const audience = (reachableUsers(users) * 1e6 * 0.0008 + 3000) * sf * platformFit(state, platform, p.genre) * size.unitMult * market.salesMult;
  const fanBuyers = state.fans * 0.2 * (score / 10) * Math.sqrt(size.unitMult);
  // Hype: launch buzz for a game that delivers, a backlash for one that doesn't.
  const hype = p.hype ?? 0;
  const buzz = hypeEffect(hype, score, market.salesMult);
  // The industry: this year's trend sells, a rival's recent hit with the same idea takes a share.
  const trend = trendMult(state, p.genre, p.topic);
  const clash = rivalClash(state, p.genre, p.topic);
  const clashMult = clash ? RIVAL_CLASH_MULT : 1;
  const targetUnits = Math.round((audience * range(state, 0.85, 1.15) + fanBuyers) * sequelMult * buzz.salesMult * trend * clashMult * (hasVenture(state, 'publishing') ? PUBLISHING_SALES : 1));
  const unitPrice = size.price * platform.priceMult * (1 + 0.025 * years);

  const game: ReleasedGame = {
    id: state.nextId++,
    name: p.name,
    topic: p.topic,
    genre: p.genre,
    platform: p.platform,
    size: p.size,
    marketing: p.marketing,
    releaseWeek: state.week,
    devWeeks: state.week - p.startedWeek,
    design: Math.round(p.design),
    tech: Math.round(p.tech),
    bugs: Math.round(p.bugs),
    ppw: ev.ppw,
    score,
    reviews,
    targetUnits,
    unitsSold: 0,
    revenue: 0,
    weeksOnMarket: 0,
    fansGained: 0,
    unitPrice,
    cost: p.cost,
    sequelOf: original?.id,
    ...(p.cover !== undefined ? { cover: p.cover } : {}),
    ...(p.engine !== undefined ? { engine: p.engine } : {}),
    series: original ? seriesNumber(original) + 1 : 1,
    hype: Math.round(hype),
    acclaim: acclaimFor(score)?.id,
    spend: p.spend ? { ...p.spend } : undefined,
    weekly: { units: [], revenue: [] },
    ...(p.publisherCut ? { publisherCut: p.publisherCut } : {}),
  };

  // Learning: knowledge about combos, area importance and balance.
  const insights: ReleaseReport['insights'] = [];
  const award = acclaimFor(score);
  if (award) insights.push({ text: `${award.icon} ${t('{award}! Critics are raving, and a sequel would start with fans already excited.', { award: award.name })}`, kind: 'good' });
  const genre = genreById(p.genre);
  const topic = topicById(p.topic);
  const comboKey = `${p.topic}|${p.genre}`;
  const newPerfect = ev.fit === PERFECT_FIT && state.knowledge.combos[comboKey] !== PERFECT_FIT;
  state.knowledge.combos[comboKey] = ev.fit;
  const fitText = t(
    [
      "{topic} and {genre} don't really go together.",
      '{topic} + {genre} is an okay combination.',
      '{topic} + {genre} is a good combination.',
      '{topic} + {genre} is a great combination!',
      "{topic} + {genre} is a perfect combination! Players couldn't imagine it any other way.",
    ][ev.fit],
    { topic: topic.name, genre: genre.name },
  );
  insights.push({ text: fitText, kind: ev.fit >= 2 ? 'good' : 'bad' });
  // Know-how: a hit counts towards the genre's and topic's next level.
  const before = { genre: genreLevel(state.released, p.genre), topic: topicLevel(state.released, p.topic) };
  const after = { genre: genreLevel([...state.released, game], p.genre), topic: topicLevel([...state.released, game], p.topic) };
  if (after.genre > before.genre) insights.push({ text: t("Your team's {name} know-how rose to level {n}.", { name: genre.name, n: after.genre }), kind: 'good' });
  if (after.topic > before.topic) insights.push({ text: t("Your team's {name} know-how rose to level {n}.", { name: topic.name, n: after.topic }), kind: 'good' });

  const known = (state.knowledge.areas[p.genre] ??= AREAS.map(() => false));
  const hidden = known.map((k, i) => (k ? -1 : i)).filter((i) => i >= 0);
  for (let n = 0; n < 3 && hidden.length; n++) {
    const i = hidden.splice(int(state, 0, hidden.length - 1), 1)[0];
    known[i] = true;
    const imp = genre.importance[i];
    const line = imp > 1 ? 'For {genre} games, {area} is important.' : imp < 1 ? 'For {genre} games, {area} matters little.' : 'For {genre} games, {area} is fairly standard.';
    insights.push({ text: t(line, { genre: genre.name, area: AREAS[i].name }), kind: 'info' });
  }
  if (!state.knowledge.balance[p.genre]) {
    state.knowledge.balance[p.genre] = true;
  }
  const diff = ev.designShare - ev.designTarget;
  const madeUp = ev.pointsRatio >= 1.2;
  if (diff > 0.08)
    insights.push({
      text: madeUp ? t('{genre} players wanted more technical polish (tech points), but the sheer quality made up for a lot of it.', { genre: genre.name }) : t('{genre} players wanted more technical polish (tech points).', { genre: genre.name }),
      kind: 'bad',
    });
  else if (diff < -0.08)
    insights.push({
      text: madeUp ? t('{genre} players wanted more creative depth (design points), but the sheer quality made up for a lot of it.', { genre: genre.name }) : t('{genre} players wanted more creative depth (design points).', { genre: genre.name }),
      kind: 'bad',
    });
  else insights.push({ text: t('The design/tech balance felt just right.'), kind: 'good' });

  if (ev.align >= 0.7) insights.push({ text: t('Your focus during development was spot on.'), kind: 'good' });
  else if (ev.align < 0.4) insights.push({ text: t('The team spent time on the wrong things for this genre.'), kind: 'bad' });
  if (ev.bugRatio > BUGGY_RATIO) insights.push({ text: t('Reviewers complained about bugs. Polish longer next time.'), kind: 'bad' });
  if (original) {
    const pct = Math.round((sequelMult - 1) * 100);
    if (pct > 0) insights.push({ text: t('Fans of {game} lined up for the sequel: +{pct}% sales.', { game: original.name, pct }), kind: 'good' });
    else if (pct < 0) insights.push({ text: t("{game}'s reputation held the sequel back: {pct}% sales.", { game: original.name, pct }), kind: 'bad' });
    if (ev.repeatMult < 1) insights.push({ text: t('It came out too soon after {game}. Give a series time to breathe.', { game: original.name }), kind: 'bad' });
    if (score >= original.score + 0.5) insights.push({ text: t("Reviewers say it's even better than {game}!", { game: original.name }), kind: 'good' });
    else if (score <= original.score - 0.5) insights.push({ text: t("Fans felt it didn't live up to {game}.", { game: original.name }), kind: 'bad' });
    else insights.push({ text: t('A worthy follow-up to {game}.', { game: original.name }), kind: 'info' });
  } else if (ev.repeatMult < 1) {
    insights.push({ text: t('Players feel they have seen this from you recently.'), kind: 'bad' });
  }
  if (ev.pointsRatio < 0.9 && state.released.length > 0) insights.push({ text: t('Fans expected a bigger step up from your previous work.'), kind: 'bad' });
  if (hype >= 5) {
    const pct = Math.round((buzz.salesMult - 1) * 100);
    if (pct > 0) insights.push({ text: t('The hype paid off: +{pct}% launch sales.', { pct }), kind: 'good' });
    else if (pct < 0) {
      const lost = Math.round(state.fans * (1 - buzz.fansMult) * 0.2);
      state.fans = Math.max(0, state.fans - lost);
      insights.push({ text: lost ? t('Backlash: players were promised more. {pct}% sales and {fans} fans lost.', { pct, fans: fmtNum(lost) }) : t('Backlash: players were promised more. {pct}% sales.', { pct }), kind: 'bad' });
    } else insights.push({ text: t("The hype didn't move sales: the reviews were only average."), kind: 'info' });
  }
  if (trend > 1) insights.push({ text: t("Riding this year's trend: +{pct}% sales.", { pct: Math.round((trend - 1) * 100) }), kind: 'good' });
  if (clash) insights.push({ text: t("{studio}'s {game} got there first: {pct}% sales.", { studio: clash.studio, game: clash.name, pct: Math.round((clashMult - 1) * 100) }), kind: 'bad' });
  if (ev.staffMult < 1) insights.push({ text: t('A {size} game really needs a team of {n}+.', { size: lower(size.name), n: size.minStaff }), kind: 'bad' });
  if (discontinued) insights.push({ text: t('The {platform} was discontinued before launch, and its owners were already moving on.', { platform: platform.name }), kind: 'bad' });
  const pFit = platformFit(state, platform, p.genre);
  if (pFit > 1.05) insights.push({ text: t('{platform} owners love {genre} games.', { platform: platform.name, genre: genre.name }), kind: 'good' });
  else if (pFit < 0.95) insights.push({ text: t('{genre} games are a hard sell on {platform}.', { genre: genre.name, platform: platform.name }), kind: 'bad' });

  // Experience for the team.
  const sizeXp = { small: 1, medium: 1.6, large: 2.5 }[p.size];
  for (const s of state.staff) {
    const c = p.contrib[s.id];
    if (!c) continue;
    const tot = c.design + c.tech || 1;
    s.design = Math.min(10, s.design + 0.16 * sizeXp * (c.design / tot) * 2 * (0.5 + random(state) * 0.5));
    s.tech = Math.min(10, s.tech + 0.16 * sizeXp * (c.tech / tot) * 2 * (0.5 + random(state) * 0.5));
  }

  // Shipping teaches the most: a well-reviewed, bigger game earns more research points.
  const rpEarned = Math.round(score * RP_PER_SCORE_POINT * sizeXp);
  state.rp += rpEarned;
  state.bestPPW = Math.max(state.bestPPW, ev.ppw);
  state.released.push(game);
  for (const s of state.staff) s.zone = 0;
  state.activity = null;
  notify(state, t('{game} released to an average score of {score}.', { game: game.name, score: score1(score) }), score >= 7 ? 'good' : score < 5 ? 'bad' : 'info');
  if (award) notify(state, `${award.icon} ${t('{game} is a {award}!', { game: game.name, award: award.name })}`, 'good');
  if (newPerfect) notify(state, `💞 ${t('Perfect combo discovered: {topic} + {genre}!', { topic: topic.name, genre: genre.name })}`, 'good');
  return { game, insights, rpEarned };
}

// ---------------------------------------------------------------------------
// Weekly tick
// ---------------------------------------------------------------------------

/** Points one staff member produces in a week given a phase focus. */
/** `engineId`: the engine to count, for a game that hasn't started yet (default: the one in development's). */
export function staffWeeklyPoints(state: GameState, s: Staff, phase: number, rawFocus: number[], engineId?: number) {
  const f = normalizeFocus(rawFocus);
  const areas = PHASES[phase].areas;
  const act = state.activity;
  const know = act?.kind === 'game' ? expertiseMult(state.released, act.genre, act.topic) : 1;
  const techMult = engineId === undefined ? techMultiplier(state) : techMultiplier(state, engineId);
  const perArea = areas.map((a, i) => ({
    design: f[i] * a.designShare * s.design * s.speed * designMultiplier(state) * know,
    tech: f[i] * (1 - a.designShare) * s.tech * s.speed * techMult * know,
  }));
  return perArea;
}

/** Research points per release, per review point (times the size bonus). */
export const RP_PER_SCORE_POINT = 1.2;

/**
 * Research points a week of game development teaches the studio: a base for
 * the studio itself plus a share per person, so a solo founder still makes
 * steady progress (contracts teach half as much).
 */
export function weeklyRp(state: GameState): number {
  return (1 + 0.5 * state.staff.length) * (hasUpgrade(state, 'whiteboard') ? 1.2 : 1);
}

/** Share of {@link weeklyRp} a studio with nothing on still picks up by tinkering and reading up. */
export const IDLE_RP_SHARE = 0.2;

export function tick(state: GameState): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.over) return events;
  const act = state.activity;
  if (act?.kind === 'game' && act.awaitingFocus) {
    events.push({ type: 'needFocus', phase: act.phase });
    return events;
  }

  state.week++;
  // The log is capped, so remember the newest notice instead of an index into it.
  const lastNotice = state.notices[state.notices.length - 1];

  if (act?.kind === 'game') {
    tickProject(state, act, events);
    tickBoosts(state);
  } else if (act?.kind === 'contract') {
    act.weeksDone++;
    state.rp = Math.floor(state.rp) + wholeNumber(state, weeklyRp(state) * 0.5);
    if (act.weeksDone >= act.offer.weeks) {
      state.cash += act.offer.pay;
      state.rp += act.offer.rp;
      state.activity = null;
      notify(state, t('Contract "{title}" done: +{cash}, +{rp} RP.', { title: act.offer.title, cash: dollars(act.offer.pay), rp: act.offer.rp }), 'good');
      events.push({ type: 'contractDone', offer: act.offer });
    }
  } else if (act?.kind === 'engine') {
    tickEngine(state, act, events);
  } else if (!act) {
    // With no game in development the team tinkers and reads up, slowly earning research points.
    state.rp = Math.floor(state.rp) + wholeNumber(state, weeklyRp(state) * IDLE_RP_SHARE);
  }

  tickCat(state, events);
  tickHeadhunt(state);
  tickSales(state);

  tickExpo(state, events);
  tickIndustry(state, events);
  const decision = rollDecision(state);
  if (decision) events.push({ type: 'decision', decision });
  if (state.week % WEEKS_PER_MONTH === 0) monthly(state);
  if (state.week % WEEKS_PER_YEAR === 0) yearly(state);

  if (!state.over && !state.endless && state.week >= TOTAL_WEEKS) {
    state.over = 'retired';
    notify(state, t('After 41 years, it is time to retire. What a journey!'), 'good');
  }

  for (const n of state.notices.slice(state.notices.lastIndexOf(lastNotice) + 1)) events.push({ type: 'notice', notice: n });
  if (state.over) events.push({ type: 'gameOver', reason: state.over });
  return events;
}

/**
 * After retiring at the end of the last year, the studio can keep going for high scores:
 * the career is already in the records, and from here on it can only push them higher.
 */
export function keepPlaying(state: GameState): string | null {
  if (state.over !== 'retired' || state.endless) return t('Only a studio that just retired can keep playing.');
  state.over = null;
  state.endless = true;
  notify(state, t("{studio} keeps going! No new platforms or research will arrive after {year}: from here on it's all about high scores. Retire from the menu whenever you like.", { studio: state.studioName, year: END_YEAR }), 'good');
  return null;
}

/** Ends a career that kept playing past the last year. */
export function retireForGood(state: GameState): string | null {
  if (!state.endless || state.over) return t('The studio can only retire early once it has kept playing past the last year.');
  state.over = 'retired';
  notify(state, t('{studio} retires in {date}. What a run!', { studio: state.studioName, date: formatShortDate(state.week) }), 'good');
  return null;
}

/** Whole years played past the last year. */
export function bonusYears(state: GameState): number {
  return Math.max(0, Math.floor((state.week - TOTAL_WEEKS) / WEEKS_PER_YEAR));
}

function tickProject(state: GameState, p: GameProject, events: SimEvent[]) {
  // The team's salaries and rent while they work on it count towards what the game cost.
  if (p.spend) p.spend.team += Math.round(monthlyCosts(state) / WEEKS_PER_MONTH);
  // Hype fades while polishing; during development it depends on how the game is shaping up (below).
  if (p.hype && p.phase >= 3) p.hype = Math.max(p.fanHype ?? 0, Math.round(p.hype * hypeDecay(state) * 10) / 10);
  // Saves from before points were whole numbers.
  p.bugs = Math.round(p.bugs);
  p.design = Math.round(p.design);
  p.tech = Math.round(p.tech);
  state.rp = Math.floor(state.rp);

  if (p.phase >= 3) {
    p.polishWeeks++;
    if (p.polishMode === 'rework' && !reworkNeed(p)) p.polishMode = 'bugs';
    if ((p.polishMode ?? 'bugs') === 'bugs') {
      // The team squashes bugs, one whole bug at a time, at least one per week.
      const fixPower = state.staff.reduce((a, s) => a + s.tech * s.speed * catBoost(state, s.id), 0) * (hasResearch(state, 'qa2') ? 0.75 : 0.5);
      const fixed = Math.min(p.bugs, Math.max(1, Math.round(fixPower * range(state, 0.8, 1.2))));
      p.bugs -= fixed;
      events.push({ type: 'points', design: 0, tech: 0, bugs: -fixed });
    } else if (p.polishMode === 'rework') {
      reworkPoints(state, p, events);
    } else {
      polishPoints(state, p, p.polishMode as 'design' | 'tech', events);
    }
    return;
  }

  // The team's size is judged over the whole of development, not on release day.
  p.teamWeeks = (p.teamWeeks ?? 0) + state.staff.length;

  let design = 0;
  let tech = 0;
  const noise = range(state, 0.85, 1.15);
  let bugWeight = 0;
  // Raw (fractional) output per person and area, scaled once the week's whole-number totals are known.
  const shares: { c: { design: number; tech: number }; area: number; d: number; t: number }[] = [];
  for (const s of state.staff) {
    if (!s.zone && random(state) < zoneChance(state)) {
      s.zone = int(state, 2, 3);
      events.push({ type: 'zone', staffId: s.id, name: s.name });
    }
    // In the zone: much more output, and focused work makes fewer bugs. A cat on the lap helps too.
    const boost = (s.zone ? ZONE_BOOST : 1) * catBoost(state, s.id);
    const pts = staffWeeklyPoints(state, s, p.phase, p.focus[p.phase]);
    const c = (p.contrib[s.id] ??= { design: 0, tech: 0 });
    pts.forEach((a, i) => {
      const d = a.design * noise * boost;
      const t = a.tech * noise * boost;
      design += d;
      tech += t;
      bugWeight += (d + t) * (s.zone ? 0.5 : 1);
      shares.push({ c, area: p.phase * 3 + i, d, t });
    });
    if (s.zone) s.zone--;
  }
  // Points are gained in whole numbers; random rounding keeps the long-run average.
  const designGain = wholeNumber(state, design);
  const techGain = wholeNumber(state, tech);
  const dk = design > 0 ? designGain / design : 0;
  const tk = tech > 0 ? techGain / tech : 0;
  for (const sh of shares) {
    sh.c.design += sh.d * dk;
    sh.c.tech += sh.t * tk;
    p.areaPoints[sh.area] += sh.d * dk + sh.t * tk;
  }
  const bugs = wholeNumber(state, bugWeight * 0.12 * bugMultiplier(state) * range(state, 0.6, 1.4));
  p.design += designGain;
  p.tech += techGain;
  p.bugs += bugs;
  state.rp += wholeNumber(state, weeklyRp(state));
  events.push({ type: 'points', design: designGain, tech: techGain, bugs });

  // Word of mouth: a game with good points so far builds hype, one falling behind loses it.
  const weeksDone = p.phase * p.phaseWeeks + p.weekInPhase + 1;
  p.hype = weeklyHype(p.hype ?? 0, (p.design + p.tech) / weeksDone / benchmark(state), hypeDecay(state));
  // Fans of a beloved original stay excited however long it takes.
  if (p.fanHype) p.hype = Math.max(p.hype, p.fanHype);

  p.weekInPhase++;
  if (p.weekInPhase >= p.phaseWeeks) {
    p.phase++;
    p.weekInPhase = 0;
    if (p.phase < 3) {
      p.awaitingFocus = true;
      events.push({ type: 'needFocus', phase: p.phase });
    } else {
      events.push({ type: 'devComplete' });
    }
  }
}

/** Share of a normal development week's output that a polishing week adds. */
export const POLISH_RATE = 0.5;
/** Each further design/tech polishing week yields this much of the previous one. */
export const POLISH_DECAY = 0.8;

/**
 * Polishing design or tech: the team adds points of one kind (using the last
 * phase's focus), with diminishing returns so polishing can't go on forever.
 * New work brings a few new bugs and nobody is fixing them.
 */
function polishPoints(state: GameState, p: GameProject, kind: 'design' | 'tech', events: SimEvent[]) {
  const n = p.pointPolishWeeks ?? 0;
  p.pointPolishWeeks = n + 1;
  const mult = POLISH_RATE * Math.pow(POLISH_DECAY, n) * (hasUpgrade(state, 'playtest') ? 1.25 : 1) * range(state, 0.85, 1.15);
  let raw = 0;
  for (const s of state.staff) {
    const skill = kind === 'design' ? s.design * designMultiplier(state) : s.tech * techMultiplier(state);
    raw += skill * s.speed * mult * catBoost(state, s.id);
  }
  const gain = wholeNumber(state, raw);
  const bugs = wholeNumber(state, raw * 0.06 * bugMultiplier(state) * range(state, 0.6, 1.4));
  if (kind === 'design') p.design += gain;
  else p.tech += gain;
  p.bugs += bugs;
  for (const s of state.staff) {
    const c = (p.contrib[s.id] ??= { design: 0, tech: 0 });
    c[kind] += gain / state.staff.length;
  }
  events.push({ type: 'points', design: kind === 'design' ? gain : 0, tech: kind === 'tech' ? gain : 0, bugs });
}

/** Share of a normal development week's output that a rework week moves from one kind of points to the other. */
export const REWORK_RATE = 0.5;
/** Share of the reworked points that survive the move; the rest is thrown-away work. */
export const REWORK_KEEP = 0.75;
/** How close (as a share of all points) the split must get to the genre's ideal for rework to stop. */
export const REWORK_DONE = 0.02;

/**
 * Which way a rework would move points, and how many points it would take from the
 * surplus side to land exactly on the genre's ideal split. Null when the split is
 * already close enough.
 */
export function reworkNeed(p: GameProject): { from: 'design' | 'tech'; to: 'design' | 'tech'; points: number } | null {
  const target = genreById(p.genre).designTarget;
  const total = p.design + p.tech;
  if (total <= 0) return null;
  const share = p.design / total;
  if (Math.abs(share - target) <= REWORK_DONE) return null;
  // Taking x from one side adds REWORK_KEEP * x to the other; solve for the ideal share.
  if (share > target) return { from: 'design', to: 'tech', points: (p.design - target * total) / (1 - target * (1 - REWORK_KEEP)) };
  return { from: 'tech', to: 'design', points: (target * total - p.design) / (REWORK_KEEP + target * (1 - REWORK_KEEP)) };
}

/**
 * Reworking: the team rewrites parts of the game to move points from the side the
 * genre's players care less about to the side they care more about. Some of the work
 * is lost in the move and changes bring a few bugs. Stops (back to bug fixing) once
 * the split is close to the ideal.
 */
function reworkPoints(state: GameState, p: GameProject, events: SimEvent[]) {
  const need = reworkNeed(p)!;
  let raw = 0;
  for (const s of state.staff) raw += (s.design * designMultiplier(state) + s.tech * techMultiplier(state)) * 0.5 * s.speed * catBoost(state, s.id);
  raw *= REWORK_RATE * (hasUpgrade(state, 'playtest') ? 1.25 : 1) * range(state, 0.85, 1.15);
  const taken = Math.min(p[need.from], Math.max(1, Math.round(Math.min(raw, need.points))));
  const added = Math.round(taken * REWORK_KEEP);
  p[need.from] -= taken;
  p[need.to] += added;
  const bugs = wholeNumber(state, taken * 0.04 * bugMultiplier(state) * range(state, 0.6, 1.4));
  p.bugs += bugs;
  const share = 1 / state.staff.length;
  for (const s of state.staff) {
    const c = (p.contrib[s.id] ??= { design: 0, tech: 0 });
    c[need.from] = Math.max(0, c[need.from] - taken * share);
    c[need.to] += added * share;
  }
  events.push({ type: 'points', design: need.to === 'design' ? added : -taken, tech: need.to === 'tech' ? added : -taken, bugs });
  if (!reworkNeed(p)) {
    p.polishMode = 'bugs';
    notify(state, t('{game} now has the {genre} balance players like. The team is back to fixing bugs.', { game: p.name, genre: genreById(p.genre).name }), 'good');
  }
}

/** Chooses what the team polishes once development is complete. */
export function setPolishMode(state: GameState, mode: PolishMode): string | null {
  const p = state.activity;
  if (!p || p.kind !== 'game' || p.phase < 3) return t('Nothing to polish.');
  if (mode === 'rework' && !reworkNeed(p)) return t('The design/tech balance already suits {genre} players.', { genre: genreById(p.genre).name });
  p.polishMode = mode;
  return null;
}

/** Bugs as a share of the game's points. Above BUGGY_RATIO reviewers complain. */
export function bugRatio(p: GameProject): number {
  const total = p.design + p.tech;
  return total > 0 ? Math.round(p.bugs) / total : 0;
}

/** Bug share above which reviewers call the game out (and the release asks first). */
export const BUGGY_RATIO = 0.06;

/** True when releasing now would get the game marked down for bugs. */
export function tooBuggy(p: GameProject): boolean {
  return bugRatio(p) > BUGGY_RATIO;
}

/** How much a design/tech polishing week adds right now, relative to the first one (1 → 0). */
export function polishYield(p: GameProject): number {
  return Math.pow(POLISH_DECAY, p.pointPolishWeeks ?? 0);
}

/**
 * Share of the copies a game still has to sell that go in this week on the market.
 * Working from what is left (not the lifetime target) spreads anything that raises the
 * target mid-run, a sales push or Game of the Year, over the remaining weeks.
 */
function salesShare(week: number): number {
  return (1 - SALES_DECAY) / (1 - Math.pow(SALES_DECAY, SALES_WEEKS - week));
}

// ---------------------------------------------------------------------------
// Marketing

/** Why a promo can't run right now, or null if it can. */
export function promoBlocker(state: GameState, id: PromoId): string | null {
  const p = state.activity;
  if (!p || p.kind !== 'game') return t('Only while making a game.');
  const promo = promoById(id);
  if (p.promos?.includes(id)) return t('Already done for this game.');
  if (promo.research && !hasResearch(state, promo.research)) return t('Research Marketing Department to unlock.');
  if (promo.fromYear && yearOf(state.week) < promo.fromYear) return t('Available from {year}.', { year: promo.fromYear });
  if (p.phase < promo.fromPhase) return t('Needs more of the game to show.');
  if (promoPrice(state, id) > state.cash) return t('Not enough cash.');
  return null;
}

/** Runs a promo for the game in development: costs money, builds hype. */
export function runPromo(state: GameState, id: PromoId): string | null {
  const blocked = promoBlocker(state, id);
  if (blocked) return blocked;
  const p = state.activity as GameProject;
  const price = promoPrice(state, id);
  state.cash -= price;
  if (p.spend) p.spend.marketing += price;
  p.hype = Math.min(MAX_HYPE, (p.hype ?? 0) + promoById(id).hype * ventureHypeMult(state));
  p.promos = [...(p.promos ?? []), id];
  return null;
}

/** Why a booth can't be booked right now, or null if it can. */
export function boothBlocker(state: GameState, id: BoothId): string | null {
  const weeks = weeksToExpo(state, WEEKS_PER_YEAR);
  if (weeks === null || weeks < 1 || weeks > EXPO_BOOKING_WEEKS) return t('Booking opens 8 weeks before GameExpo.');
  if (state.expo?.year === yearOf(state.week)) return t('You already have a booth this year.');
  if (boothPrice(state, id) > state.cash) return t('Not enough cash.');
  return null;
}

export function bookBooth(state: GameState, id: BoothId): string | null {
  const blocked = boothBlocker(state, id);
  if (blocked) return blocked;
  const price = boothPrice(state, id);
  state.cash -= price;
  state.expo = { year: yearOf(state.week), booth: id, price };
  // The booth shows off the game in development, if there is one.
  const p = state.activity;
  if (p?.kind === 'game' && p.spend) p.spend.marketing += price;
  return null;
}

/** Announces GameExpo when booking opens, and runs it on expo week. */
function tickExpo(state: GameState, events: SimEvent[]) {
  const w = state.week % WEEKS_PER_YEAR;
  if (w === EXPO_WEEK - EXPO_BOOKING_WEEKS) {
    notify(state, t('GameExpo {year} opens in {n} weeks. Book a booth to show off your game.', { year: yearOf(state.week), n: EXPO_BOOKING_WEEKS }), 'info');
  }
  const expo = state.expo;
  if (w !== EXPO_WEEK || expo?.year !== yearOf(state.week)) return;
  const booth = boothById(expo.booth);
  const p = state.activity;
  const report: ExpoReport = { year: expo.year, booth: booth.id, price: expo.price, fansBefore: state.fans, fansAfter: state.fans };
  if (p?.kind === 'game') {
    // A game in development is the star of the show.
    report.game = p.name;
    report.hypeBefore = p.hype ?? 0;
    p.hype = Math.min(MAX_HYPE, report.hypeBefore + booth.hype * ventureHypeMult(state));
    report.hypeAfter = p.hype;
    state.fans += booth.fans;
    notify(state, t('GameExpo: crowds lined up to play {game}! +{hype} hype, +{fans} fans.', { game: p.name, hype: Math.round(p.hype - report.hypeBefore), fans: fmtNum(booth.fans) }), 'good');
  } else {
    const fans = Math.round(booth.fans / 2);
    state.fans += fans;
    notify(state, t('GameExpo: with nothing new to show, the booth won {fans} fans.', { fans: fmtNum(fans) }), 'info');
  }
  report.fansAfter = state.fans;
  expo.report = report;
  events.push({ type: 'expo', report });
}

/** Why a post-launch push can't run on this game, or null if it can. */
export function salesPushBlocker(state: GameState, gameId: number, id: SalesPushId): string | null {
  const g = state.released.find((x) => x.id === gameId);
  if (!g) return t('Game not found.');
  if (g.weeksOnMarket >= SALES_WEEKS) return t('It has left the charts.');
  if (g.pushes?.includes(id)) return t('Already done for this game.');
  const push = salesPushById(id);
  if (push.research && !hasResearch(state, push.research)) return t('Research Marketing Department to unlock.');
  if (salesPushPrice(state, id) > state.cash) return t('Not enough cash.');
  return null;
}

/** Ad push (+15%) or TV ad blitz (+35% of the copies left to sell) or discount sale (40% off, 70% more copies, more fans). */
export function pushSales(state: GameState, gameId: number, id: SalesPushId): string | null {
  const blocked = salesPushBlocker(state, gameId, id);
  if (blocked) return blocked;
  const g = state.released.find((x) => x.id === gameId)!;
  const price = salesPushPrice(state, id);
  state.cash -= price;
  if (g.spend) g.spend.marketing += price;
  const remaining = Math.max(0, g.targetUnits - g.unitsSold);
  if (id === 'ads') g.targetUnits += Math.round(remaining * 0.15);
  else if (id === 'tv_ads') g.targetUnits += Math.round(remaining * 0.35);
  else {
    g.targetUnits += Math.round(remaining * 0.7);
    g.unitPrice *= 0.6;
  }
  g.pushes = [...(g.pushes ?? []), id];
  return null;
}

function tickSales(state: GameState) {
  for (const g of state.released) {
    if (g.weeksOnMarket >= SALES_WEEKS) continue;
    const isLast = g.weeksOnMarket === SALES_WEEKS - 1;
    const left = Math.max(0, g.targetUnits - g.unitsSold);
    const units = isLast ? left : Math.round(left * salesShare(g.weeksOnMarket));
    g.weeksOnMarket++;
    g.unitsSold += units;
    // A publisher that funded the game keeps its share; revenue is what the studio gets.
    const revenue = Math.round(units * g.unitPrice * (1 - (g.publisherCut ?? 0)));
    g.revenue += revenue;
    if (g.weekly) {
      g.weekly.units.push(units);
      g.weekly.revenue.push(revenue);
    }
    state.cash += revenue;
    state.totalRevenue += revenue;
    let fans = units * 0.1 * clamp((g.score - 4) / 6, -0.3, 1);
    if (fans > 0) fans *= hypeEffect(g.hype ?? 0, g.score, marketingById(g.marketing).salesMult).fansMult * (g.pushes?.includes('sale') ? 1.5 : 1) * (hasVenture(state, 'esports') ? ESPORTS_FANS : 1);
    fans = Math.round(fans);
    g.fansGained += fans;
    state.fans = Math.max(0, state.fans + fans);
    if (isLast) {
      notify(state, t('{game} left the charts after selling {n} copies.', { game: g.name, n: fmtNum(g.unitsSold) }), 'info');
    }
  }
}

function monthly(state: GameState) {
  const costs = monthlyCosts(state);
  state.cash -= costs;
  if (state.cash < 0) {
    state.debtStrikes++;
    if (state.debtStrikes >= 3) {
      state.over = 'bankrupt';
      notify(state, t('The bank has closed your accounts. The studio is bankrupt.'), 'bad');
      return;
    }
    notify(state, tp(3 - state.debtStrikes, "You're in the red! {n} month left to recover before bankruptcy.", "You're in the red! {n} months left to recover before bankruptcy."), 'bad');
  } else {
    state.debtStrikes = 0;
  }
  if (state.activity?.kind !== 'contract') refreshContracts(state);
  if ((state.week / WEEKS_PER_MONTH) % 3 === 0) refreshCandidates(state);
}

function yearly(state: GameState) {
  const year = yearOf(state.week);
  // Yearly pay review: salaries keep up with the market rate for each person's skills.
  for (const s of state.staff) if (!s.founder) s.salary = Math.max(s.salary, salaryFor(state, s.design, s.tech));
  // The last year: give the player time to plan a final release.
  if (year === END_YEAR) notify(state, t("{year} is {studio}'s last year: the studio retires in December. Plan a final game that can come out in time.", { year: END_YEAR, studio: state.studioName }), 'info');
  // Launches get a keynote (see industry.ts) rather than a toast.
  for (const p of PLATFORMS) {
    if (p.end === year) notify(state, t('The {name} has been discontinued.', { name: p.name }), 'info');
  }
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const CONTRACT_TEMPLATES = [
  'Build a website for a local {biz}',
  'Port a {topic} game to {platform}',
  'Fix bugs in a publisher\'s {topic} game',
  'Prototype a {topic} demo',
  'Make a training sim for a {biz}',
  'Create an ad game for a {biz}',
  'Optimize a {platform} engine',
];
const BUSINESSES = ['bakery', 'bank', 'car dealer', 'museum', 'pizza chain', 'school', 'gym', 'airline'];
for (const line of [...CONTRACT_TEMPLATES, ...BUSINESSES]) LOCALIZED.add(line);

/** Contract pay covers this multiple of the studio's running costs for the contract's weeks. */
const CONTRACT_MARGIN = 1.5;

function refreshContracts(state: GameState) {
  const platforms = availablePlatforms(state);
  state.contractOffers = [0, 1, 2].map(() => {
    const weeks = int(state, 2, 6);
    // Same picks in the same order as always, so the game's random numbers don't shift.
    const template = pick(state, CONTRACT_TEMPLATES);
    const biz = t(pick(state, BUSINESSES));
    const topic = topicById(pick(state, state.topics)).name;
    const title = t(template, { biz, topic, platform: pick(state, platforms).name });
    // Contracts pay the bills with a little to spare: a safety net, not a way to get rich.
    const pay = friendly(weeks * ((monthlyCosts(state) / WEEKS_PER_MONTH) * CONTRACT_MARGIN + 800 * priceIndex(state.week)) * range(state, 0.85, 1.2));
    const offer: ContractOffer = { id: state.nextId++, title, weeks, pay, rp: Math.max(2, Math.round(weeks * 1.2 * range(state, 0.7, 1.4))) };
    return offer;
  });
}

function refreshCandidates(state: GameState) {
  const hi = applicantSkillCap(state);
  const lo = Math.max(1.5, hi - 3.5);
  // A rockstar the headhunter found keeps waiting; ordinary applicants move on.
  const rockstars = state.candidates.filter((c) => c.rockstar);
  state.candidates = [...rockstars, ...[0, 1, 2].map(() => {
    const design = round1(range(state, lo, hi));
    const tech = round1(range(state, lo, hi));
    return {
      id: state.nextId++,
      name: `${pick(state, FIRST_NAMES)} ${pick(state, LAST_NAMES)}`,
      design,
      tech,
      speed: round1(range(state, 0.8, 1.25)),
      salary: salaryFor(state, design, tech),
      hiredWeek: state.week,
    };
  })];
}

/**
 * Suggests a title that fits the genre and, once it's chosen, the topic, avoiding
 * `avoid` (the current suggestion) so a re-roll always changes it. Uses
 * Math.random by default so suggesting names doesn't shift the deterministic
 * game RNG; tests pass a seeded `rand`.
 */
export function randomTitle(genre: GenreId, avoid?: string, topic?: string, rand: () => number = Math.random): string {
  const t = GENRE_TITLES[genre];
  const words = topic ? TOPIC_TITLE_WORDS[topic] : undefined;
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  for (let i = 0; i < 10; i++) {
    // With a topic, most suggestions mention it; the rest keep the genre's classic patterns for variety.
    const useTopic = !!words && rand() < 0.8;
    const pattern = pick(useTopic ? t.topicPatterns : t.patterns);
    const raw = pattern.replace('{t}', words ? pick(words) : '').replace('{a}', pick(t.a)).replace('{b}', pick(t.b));
    // Capitalise the start and after a colon ("the Twelve Moons: Saga" -> "The Twelve Moons: Saga").
    const title = raw.replace(/(^|: )([a-z])/g, (_, pre: string, c: string) => pre + c.toUpperCase());
    if (title !== avoid) return title;
  }
  return avoid ?? '';
}

export function notify(state: GameState, text: string, kind: NoticeKind) {
  state.notices.push({ week: state.week, text, kind });
  if (state.notices.length > MAX_NOTICES) state.notices.splice(0, state.notices.length - MAX_NOTICES);
}

/** Rounds randomly up or down so whole-number totals keep the same average (2.3 → 3 thirty percent of the time). */
export function wholeNumber(state: GameState, v: number): number {
  const base = Math.floor(v);
  return base + (random(state) < v - base ? 1 : 0);
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
