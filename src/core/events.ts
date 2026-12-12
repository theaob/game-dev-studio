/**
 * Decision events: now and then something happens to the studio and the player
 * picks what to do about it. The team offers to crunch, a rival tries to poach a
 * star, a publisher offers to fund a game, a build leaks, a launch ships with a
 * nasty bug, a magazine wants a cover, a streamer plays a game, a charity asks for
 * a donation. One or two a year, never back to back, and only once the studio has
 * released a game. They give every year something to react to, and every choice
 * has a cost.
 */
import { friendly, priceIndex } from './economy';
import { activeRivals } from './industry';
import { MAX_HYPE } from './marketing';
import { int, pick, random } from './rng';
import { SALES_WEEKS, monthlyCosts, notify, staffWeeklyPoints } from './sim';
import { ventureHypeMult } from './ventures';
import { WEEKS_PER_YEAR, yearOf } from './time';
import type { GameProject, GameState, ReleasedGame, Staff } from './types';
import { dollars, fmtNum, localize, t } from '../i18n';

export type DecisionId = 'crunch' | 'poach' | 'publisher' | 'leak' | 'launch_bug' | 'cover' | 'streamer' | 'charity';

/** A decision waiting for the player, saved with the game. */
export interface PendingDecision {
  id: DecisionId;
  week: number;
  staffId?: number;
  gameId?: number;
  rival?: string;
  /** Money involved, fixed when the event happens so the card and the outcome agree. */
  amount?: number;
}

/** What a decision is about, looked up from the pending decision. */
export interface DecisionContext {
  d: PendingDecision;
  staff?: Staff;
  game?: ReleasedGame;
  project?: GameProject;
}

export interface DecisionChoice {
  label: string;
  /** What will happen, shown under the button. */
  hint: (c: DecisionContext) => string;
  /** Applies the choice; returns what happened, for a toast. */
  apply: (s: GameState, c: DecisionContext) => string;
}

export interface DecisionDef {
  id: DecisionId;
  icon: string;
  title: string;
  text: (c: DecisionContext) => string;
  choices: DecisionChoice[];
  /** The choice the test bots make. */
  botChoice: number;
}

/** Weekly chance of an event, once one is allowed. */
export const DECISION_CHANCE = 0.045;
/** Weeks after one event before another can happen. */
export const DECISION_GAP_WEEKS = 12;
/** A publisher takes this share of a funded game's sales. */
export const PUBLISHER_CUT = 0.3;
/** Share of the team that may walk out after a crunch, per person. */
export const CRUNCH_QUIT_CHANCE = 0.15;
/** A counter-offer raises the salary by this much. */
export const COUNTER_OFFER_RAISE = 1.25;
/** Years before a rival tries to hire the same person again. */
export const POACH_GAP_YEARS = 5;

const n = (v: number) => fmtNum(Math.round(v));
const usd = (v: number) => dollars(v);

function remaining(g: ReleasedGame): number {
  return Math.max(0, g.targetUnits - g.unitsSold);
}

function onMarket(g: ReleasedGame): boolean {
  return g.weeksOnMarket < SALES_WEEKS;
}

/** Two weeks of the team's output in the current phase. */
function crunchPoints(s: GameState, p: GameProject): { design: number; tech: number } {
  let design = 0;
  let tech = 0;
  for (const st of s.staff) {
    for (const a of staffWeeklyPoints(s, st, p.phase, p.focus[p.phase])) {
      design += a.design;
      tech += a.tech;
    }
  }
  return { design: Math.round(design * 2), tech: Math.round(tech * 2) };
}

export const DECISIONS: DecisionDef[] = [
  {
    id: 'crunch',
    icon: '🌙',
    title: 'Crunch time?',
    text: (c) => t('The team says {game} could use a push. They offer to work nights and weekends for two weeks.', { game: c.project!.name }),
    choices: [
      {
        label: 'Crunch',
        hint: () => t('Two extra weeks of points, more bugs, and some people may burn out and quit.'),
        apply: (s, c) => {
          const p = c.project!;
          const pts = crunchPoints(s, p);
          p.design += pts.design;
          p.tech += pts.tech;
          p.bugs += Math.round((pts.design + pts.tech) * 0.2);
          const quit = s.staff.filter((x) => !x.founder && random(s) < CRUNCH_QUIT_CHANCE);
          const who = quit.length ? quit[0] : undefined;
          if (who) {
            s.staff = s.staff.filter((x) => x.id !== who.id);
            if (s.cat?.lap?.staffId === who.id) s.cat = { cooldown: 3 };
          }
          return `${t('+{design} design, +{tech} tech.', { design: n(pts.design), tech: n(pts.tech) })} ${who ? t('{name} burned out and quit.', { name: who.name }) : t('Everyone made it through.')}`;
        },
      },
      {
        label: 'Go home on time',
        hint: () => t('Nothing changes. The team is grateful.'),
        apply: () => t('The team went home on time.'),
      },
    ],
    botChoice: 1,
  },
  {
    id: 'poach',
    icon: '🕵️',
    title: 'A rival is hiring',
    text: (c) => t("{rival} offered {name} a big job. They'll stay if you match it.", { rival: c.d.rival ?? '', name: c.staff!.name }),
    choices: [
      {
        label: 'Counter-offer',
        hint: (c) => t('Their salary goes up {pct}%, to {salary} a month.', { pct: Math.round((COUNTER_OFFER_RAISE - 1) * 100), salary: usd(c.staff!.salary * COUNTER_OFFER_RAISE) }),
        apply: (s, c) => {
          c.staff!.salary = Math.round((c.staff!.salary * COUNTER_OFFER_RAISE) / 50) * 50;
          c.staff!.poachedWeek = s.week;
          return t('{name} is staying.', { name: c.staff!.name });
        },
      },
      {
        label: 'Let them go',
        hint: () => t('They leave for the rival studio.'),
        apply: (s, c) => {
          s.staff = s.staff.filter((x) => x.id !== c.staff!.id);
          if (s.cat?.lap?.staffId === c.staff!.id) s.cat = { cooldown: 3 };
          return t('{name} left for {rival}.', { name: c.staff!.name, rival: c.d.rival ?? '' });
        },
      },
    ],
    botChoice: 0,
  },
  {
    id: 'publisher',
    icon: '🤝',
    title: 'A publisher calls',
    text: (c) => t("A publisher likes the sound of {game}. They'll pay back everything you've spent on it so far if they can keep {pct}% of its sales.", { game: c.project!.name, pct: Math.round(PUBLISHER_CUT * 100) }),
    choices: [
      {
        label: 'Take the deal',
        hint: (c) => t("+{cash} now, {pct}% of the game's sales go to the publisher.", { cash: usd(c.d.amount ?? 0), pct: Math.round(PUBLISHER_CUT * 100) }),
        apply: (s, c) => {
          const p = c.project!;
          const amount = c.d.amount ?? 0;
          s.cash += amount;
          p.publisherCut = PUBLISHER_CUT;
          // What the publisher paid back no longer counts as the studio's cost.
          if (p.spend) {
            const budget = Math.min(p.spend.budget, amount);
            p.spend.budget -= budget;
            p.spend.marketing = Math.max(0, p.spend.marketing - (amount - budget));
          }
          return t('The publisher paid {cash}.', { cash: usd(amount) });
        },
      },
      {
        label: 'Self-publish',
        hint: () => t('Keep every sale, and the risk.'),
        apply: (_s, c) => t('{game} stays all yours.', { game: c.project!.name }),
      },
    ],
    botChoice: 1,
  },
  {
    id: 'leak',
    icon: '💾',
    title: 'A build leaked',
    text: (c) => t('An early build of {game} is all over the internet.', { game: c.project!.name }),
    choices: [
      {
        label: 'Call it a demo',
        hint: () => t('Usually builds hype. Sometimes players hate what they see.'),
        apply: (s, c) => {
          const p = c.project!;
          const before = p.hype ?? 0;
          const good = random(s) < 0.75;
          p.hype = Math.max(0, Math.min(MAX_HYPE, before + (good ? 15 * ventureHypeMult(s) : -10)));
          return good ? t('Players loved the demo: +{hype} hype.', { hype: Math.round(p.hype - before) }) : t('Players hated the unfinished build: {hype} hype.', { hype: Math.round(p.hype - before) });
        },
      },
      {
        label: 'Send the lawyers',
        hint: (c) => t('Costs {cash}. Nothing else changes.', { cash: usd(c.d.amount ?? 0) }),
        apply: (s, c) => {
          s.cash -= c.d.amount ?? 0;
          return t('The leak is gone.');
        },
      },
    ],
    botChoice: 1,
  },
  {
    id: 'launch_bug',
    icon: '🐛',
    title: 'Game-breaking bug',
    text: (c) => t('Players found a bug in {game} that wipes their save files.', { game: c.game!.name }),
    choices: [
      {
        label: 'Patch it',
        hint: (c) => t('Costs {cash} in overtime.', { cash: usd(c.d.amount ?? 0) }),
        apply: (s, c) => {
          s.cash -= c.d.amount ?? 0;
          const g = c.game!;
          if (g.spend) g.spend.team += c.d.amount ?? 0;
          return t('{game} is patched. Players noticed.', { game: g.name });
        },
      },
      {
        label: 'Leave it',
        hint: () => t('A quarter fewer of the copies it has left to sell, and some fans leave.'),
        apply: (s, c) => {
          const g = c.game!;
          g.targetUnits -= Math.round(remaining(g) * 0.25);
          const lost = Math.round(s.fans * 0.01);
          s.fans = Math.max(0, s.fans - lost);
          return lost ? t('Word got around: fewer sales of {game} and {fans} fans lost.', { game: g.name, fans: n(lost) }) : t('Word got around: fewer sales of {game}.', { game: g.name });
        },
      },
    ],
    botChoice: 0,
  },
  {
    id: 'cover',
    icon: '📰',
    title: 'Cover story',
    text: (c) => t('Game Weekly wants {game} on its cover, with a photo shoot at the studio.', { game: c.game!.name }),
    choices: [
      {
        label: 'Do the shoot',
        hint: (c) => t('Costs {cash}. More sales and new fans.', { cash: usd(c.d.amount ?? 0) }),
        apply: (s, c) => {
          const g = c.game!;
          s.cash -= c.d.amount ?? 0;
          if (g.spend) g.spend.marketing += c.d.amount ?? 0;
          g.targetUnits += Math.round(remaining(g) * 0.08);
          const fans = Math.max(100, Math.round(s.fans * 0.01));
          s.fans += fans;
          g.fansGained += fans;
          return t('{game} made the cover: +{fans} fans.', { game: g.name, fans: n(fans) });
        },
      },
      {
        label: 'Too busy',
        hint: () => t('Nothing changes.'),
        apply: () => t('Maybe next time.'),
      },
    ],
    botChoice: 0,
  },
  {
    id: 'streamer',
    icon: '🎥',
    title: 'A streamer went viral',
    text: (c) => t('A famous streamer played {game} for eight hours straight. Millions watched.', { game: c.game!.name }),
    choices: [
      {
        label: 'Amazing!',
        hint: () => t('Many more copies of what it has left to sell.'),
        apply: (_s, c) => {
          const g = c.game!;
          g.targetUnits += Math.round(remaining(g) * 0.15);
          return t('{game} is flying off the shelves.', { game: g.name });
        },
      },
    ],
    botChoice: 0,
  },
  {
    id: 'charity',
    icon: '💝',
    title: 'Holiday charity bundle',
    text: (c) => t("A holiday charity bundle asks to include {game}. All the money goes to a children's hospital.", { game: c.game!.name }),
    choices: [
      {
        label: 'Donate it',
        hint: () => t('No money for you, but players love it.'),
        apply: (s, c) => {
          const fans = Math.max(50, Math.round(s.fans * 0.005));
          s.fans += fans;
          c.game!.fansGained += fans;
          return t('Players loved it: +{fans} fans.', { fans: n(fans) });
        },
      },
      {
        label: 'Not this time',
        hint: () => t('Nothing changes.'),
        apply: () => t('Maybe next time.'),
      },
    ],
    botChoice: 0,
  },
];

localize(DECISIONS, ['title']);
localize(
  DECISIONS.flatMap((d) => d.choices),
  ['label'],
);

export function decisionById(id: string): DecisionDef {
  const d = DECISIONS.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown decision ${id}`);
  return d;
}

/** Looks up what a pending decision is about. Missing pieces mean it no longer applies. */
export function decisionContext(s: GameState, d: PendingDecision): DecisionContext {
  const project = s.activity?.kind === 'game' ? s.activity : undefined;
  return {
    d,
    staff: d.staffId !== undefined ? s.staff.find((x) => x.id === d.staffId) : undefined,
    game: d.gameId !== undefined ? s.released.find((g) => g.id === d.gameId) : undefined,
    project,
  };
}

/** Whether the pending decision still makes sense (the game, person or project is still there). */
export function decisionValid(s: GameState, d: PendingDecision): boolean {
  const c = decisionContext(s, d);
  switch (d.id) {
    case 'crunch':
    case 'publisher':
    case 'leak':
      return !!c.project && c.project.phase < 3;
    case 'poach':
      return !!c.staff;
    default:
      return !!c.game;
  }
}

/** The events that could happen to the studio this week, already filled in. */
export function eligibleDecisions(s: GameState): PendingDecision[] {
  const week = s.week;
  const out: PendingDecision[] = [];
  const p = s.activity?.kind === 'game' ? s.activity : undefined;
  const developing = p && p.phase < 3 && !p.awaitingFocus ? p : undefined;
  const runCosts = monthlyCosts(s);
  if (developing && developing.phase <= 2 && s.staff.length >= 3) out.push({ id: 'crunch', week });
  // A publisher wants a new game from a small studio, early in development.
  if (developing && developing.phase === 0 && developing.weekInPhase <= 1 && s.officeLevel <= 1 && !developing.publisherCut) {
    const spent = developing.spend ? developing.spend.budget + developing.spend.marketing : developing.cost;
    if (spent > 0) out.push({ id: 'publisher', week, amount: spent });
  }
  if (developing && developing.phase >= 1) out.push({ id: 'leak', week, amount: friendly(runCosts / 2 + 2000 * priceIndex(week)) });
  const rivals = activeRivals(yearOf(week)).filter((r) => !s.acquired?.includes(r.name));
  // Rivals go after stars who've been around a year, and leave each one alone for a few years after.
  const stars = s.staff.filter((x) => !x.founder && x.design + x.tech >= 12 && week - x.hiredWeek >= 48 && week - (x.poachedWeek ?? -Infinity) >= POACH_GAP_YEARS * WEEKS_PER_YEAR);
  if (rivals.length && stars.length) out.push({ id: 'poach', week, staffId: pick(s, stars).id, rival: pick(s, rivals).name });
  const fresh = s.released.filter((g) => onMarket(g) && g.weeksOnMarket <= 4);
  const buggy = fresh.filter((g) => g.bugs / Math.max(1, g.design + g.tech) > 0.03);
  if (buggy.length) out.push({ id: 'launch_bug', week, gameId: pick(s, buggy).id, amount: friendly(runCosts / 2 + 3000 * priceIndex(week)) });
  const hits = s.released.filter((g) => onMarket(g) && g.weeksOnMarket <= 6 && g.score >= 8.5);
  if (hits.length) out.push({ id: 'cover', week, gameId: pick(s, hits).id, amount: friendly(5000 * priceIndex(week)) });
  const liked = s.released.filter((g) => onMarket(g) && g.score >= 7);
  if (yearOf(week) >= 2006 && liked.length) out.push({ id: 'streamer', week, gameId: pick(s, liked).id });
  const old = s.released.filter((g) => !onMarket(g));
  // Charity bundles come around the holidays, in the last month of the year.
  const holidays = week % WEEKS_PER_YEAR >= WEEKS_PER_YEAR - 4;
  if (holidays && s.released.length >= 3 && old.length) out.push({ id: 'charity', week, gameId: pick(s, old).id });
  return out;
}

/** Called once a week: maybe something happens. Returns the new decision, if any. */
export function rollDecision(s: GameState): PendingDecision | null {
  if (s.decision || s.over || !s.released.length) return null;
  if (s.lastDecisionWeek !== undefined && s.week - s.lastDecisionWeek < DECISION_GAP_WEEKS) return null;
  if (random(s) >= DECISION_CHANCE) return null;
  const all = eligibleDecisions(s);
  // Not the same kind of event twice in a row, when there's anything else.
  const fresh = all.filter((x) => x.id !== s.lastDecisionId);
  const options = fresh.length ? fresh : all;
  if (!options.length) return null;
  const d = options[int(s, 0, options.length - 1)];
  s.decision = d;
  s.lastDecisionWeek = s.week;
  s.lastDecisionId = d.id;
  return d;
}

/** The player picks a choice for the pending decision. Returns what happened, or an error. */
export function resolveDecision(s: GameState, choice: number): { ok: true; text: string } | { ok: false; error: string } {
  const d = s.decision;
  if (!d) return { ok: false, error: t('Nothing to decide.') };
  const def = decisionById(d.id);
  const ch = def.choices[choice];
  if (!ch) return { ok: false, error: t('Pick one of the options.') };
  delete s.decision;
  if (!decisionValid(s, d)) return { ok: true, text: t('Never mind, it sorted itself out.') };
  const text = ch.apply(s, decisionContext(s, d));
  notify(s, `${def.icon} ${def.title}: ${text}`, 'info');
  return { ok: true, text };
}
