import { coverArt } from './cover';
import { OFFICES, PHASES, PLATFORMS, RESEARCH, STORE, TOPICS, genreById, platformById, platformUsers, sizeById, topicById } from '../core/data';
import { TREND_GENRE_BONUS, TREND_TOPIC_BONUS, announcedName, isPlatformAnnounced } from '../core/industry';
import { onSale, profit, verdict } from '../core/results';
import { GOTY_ICON, acclaimOf } from '../core/acclaim';
import { profitChart, sparkline } from './charts';
import {
  SALES_WEEKS,
  boostWeeks,
  tooBuggy,
  catLapStaff,
  HEADHUNT_WEEKS,
  ROCKSTAR_SALARY_MULT,
  headhuntBlocker,
  headhuntFee,
  monthlyCosts,
  officeCapacity,
  polishYield,
  reworkNeed,
  staffSalary,
  researchBlocker,
  researchCost,
  trainingCost,
} from '../core/sim';
import { WEEKS_PER_MONTH, WEEKS_PER_YEAR, formatDate, formatShortDate, yearOf } from '../core/time';
import { EXPO_BOOKING_WEEKS, weeksToExpo } from '../core/marketing';
import type { GameProject, GameState, PolishMode, ReleasedGame, Staff } from '../core/types';
import { esc, money, num, roundMoney, scoreClass } from './format';
import { officeCost, officeRent } from '../core/economy';
import { goalDone, goalProgress, goalsUnlocked } from '../core/goals';
import { ENGINE_FEATURES, engineTechLabel, featureById, featuresNotBuilt, unlockedFeatures } from '../core/engines';
import { RND, RND_BUGS_PER_LEVEL, RND_POINTS_PER_LEVEL, rndBlocker, rndById, rndCost, rndLevel, type RndId } from '../core/rnd';

export type Tab = 'studio' | 'games' | 'research' | 'staff' | 'news';
export const SPEEDS = [0, 1, 2, 4];

/** Game HUD: studio and date, play/speed controls, and resource chips. Stat values are filled in by the app. */
export function renderTopbar(state: GameState, speed: number, lastSpeed: number): string {
  const paused = speed === 0;
  const shown = paused ? lastSpeed : speed;
  return `
  <div class="hud-row">
    <button class="hud-pill studio-pill" data-action="menu" aria-label="Menu">
      <span class="studio-logo">🎮</span>
      <span class="studio-text"><b>${esc(state.studioName)}</b><small>${state.endless ? '<span title="Playing for high scores">🥇</span> ' : ''}${formatDate(state.week)}${weekDots(state.week)}</small></span>
    </button>
    <div class="grow"></div>
    <button class="hud-btn ${paused ? 'paused' : ''}" data-action="toggle-pause" aria-label="${paused ? 'Play' : 'Pause'}">${paused ? '▶' : '❚❚'}</button>
    <button class="hud-btn speed-btn" data-action="cycle-speed" aria-label="Speed ${SPEEDS[shown]}x">${SPEEDS[shown]}×</button>
  </div>
  <div class="hud-res">
    <div class="res" data-stat="cash"><i>💰</i><b>${money(state.cash)}</b></div>
    <div class="res" data-stat="fans"><i>❤️</i><b>${num(state.fans)}</b></div>
    <div class="res" data-stat="rp"><i>🔬</i><b>${Math.floor(state.rp)} RP</b></div>
  </div>`;
}

/**
 * One dot per week of the month: past weeks are filled and the current one fills up as the
 * week goes by (the app sets its `--p`), so the player can see time moving.
 */
function weekDots(week: number): string {
  const w = week % WEEKS_PER_MONTH;
  const dots = Array.from({ length: WEEKS_PER_MONTH }, (_, i) => `<i class="${i < w ? 'done' : i === w ? 'now' : ''}"></i>`);
  return `<span class="week-dots" aria-hidden="true">${dots.join('')}</span>`;
}

export function renderNav(tab: Tab, state: GameState, unreadNews: number): string {
  const canResearch = [...RESEARCH.map((r) => r.id), ...TOPICS.map((t) => t.id)].some((id) => !researchBlocker(state, id)) || RND.some((r) => !rndBlocker(state, r.id));
  const items: [Tab, string, string, boolean][] = [
    ['studio', '🏠', 'Studio', false],
    ['games', '🏆', 'Games', false],
    ['research', '🔬', 'Research', canResearch],
    ['staff', '👥', 'Team', false],
    ['news', '📰', 'News', unreadNews > 0 && tab !== 'news'],
  ];
  return `<nav class="tabs">${items
    .map(
      ([id, icon, label, dot]) =>
        `<button data-action="tab" data-arg="${id}" class="${tab === id ? 'on' : ''}" aria-label="${label}"><span class="tab-icon">${icon}</span><small>${label}</small>${dot ? '<i class="dot"></i>' : ''}</button>`,
    )
    .join('')}</nav>`;
}

// ---------------------------------------------------------------------------
// Studio: an action dock floating over the office
// ---------------------------------------------------------------------------

/** A reward chip on the studio screen (Android only): which reward, and what the chip says. */
export interface RewardOffer {
  id: string;
  /** The whole offer, e.g. "▶ Watch ad: +$40.0K cash" (also the chip's spoken label). */
  text: string;
  /** What you get: after "▶ Watch ad:" on an ad chip, the whole label after 🎁 otherwise. */
  what: string;
  /** A shorter `what` for when the chip shares the row, e.g. "+$40.0K". */
  short: string;
  /** What an ad chip says before `what`: "▶ Watch ad:" unless the reward sets its own. */
  how?: string;
  /** Claiming plays a video ad (false for players who bought a pack): the chip is labelled and styled as an ad. */
  ad: boolean;
}

/**
 * `offer`: a reward that's ready to claim, shown as a chip (Android only).
 * `compact`: shrink the game-in-development card to a two-line summary, so it fits next to the chips.
 */
export function renderDock(state: GameState, offer: RewardOffer | null = null, compact = false): string {
  const chips = dockChips(state, offer);
  const row = chips.length ? `<div class="dock-chips">${chips.join('')}</div>` : '';
  return `${row}${renderActivity(state, compact)}`;
}

/** What decides the dock's height, apart from live numbers: re-check whether the full card fits when it changes. */
/**
 * Keeps the dock's chips on one row when they can fit: if the row wraps, swap each chip to its
 * `data-tight` label and tighten the spacing; it only wraps for real when even that doesn't fit.
 */
export function fitDockChips(dock: HTMLElement) {
  const row = dock.querySelector<HTMLElement>('.dock-chips');
  if (!row || row.classList.contains('tight')) return;
  const chips = row.children;
  const wraps = () => (chips[chips.length - 1] as HTMLElement).offsetTop > (chips[0] as HTMLElement).offsetTop;
  if (chips.length < 2 || !wraps()) return;
  row.classList.add('tight');
  row.querySelectorAll<HTMLElement>('[data-tight]').forEach((el) => (el.textContent = el.dataset.tight!));
}

export function dockLayoutKey(state: GameState, offer: RewardOffer | null = null): string {
  const a = state.activity;
  const card = !a ? 'idle' : a.kind !== 'game' ? a.kind : `game:${a.phase >= 3}:${activeBoosts(state) ? 1 : 0}`;
  return `${card}|${dockChips(state, offer).length}`;
}

/**
 * Reminders above the activity card: a reward offer, GameExpo, sales and goals. They sit side by side
 * on one row: when the row is shared each one drops to a short label, and if that still wraps the app
 * swaps in the `data-tight` labels with less padding (see fitDockChips). Only when even that doesn't
 * fit do they wrap onto a second row; they are never cut off. The ad chip always keeps its AD
 * badge and "Watch ad" (Play Families policy); only the reward after it can shorten or truncate.
 */
function dockChips(state: GameState, offer: RewardOffer | null): string[] {
  const selling = state.released.filter((g) => g.weeksOnMarket < SALES_WEEKS);
  const expoWeeks = expoWeeksLeft(state);
  const goals = goalsUnlocked(state) && !!state.goals?.active?.length;
  const count = [offer, expoWeeks !== null, selling.length > 0, goals].filter(Boolean).length;
  const shared = count > 1;
  const chips: string[] = [];
  if (offer) {
    const what = esc(shared ? offer.short : offer.what);
    chips.push(
      offer.ad
        ? `<button class="ticker ad-chip" data-action="ad-reward" data-arg="${esc(offer.id)}" aria-label="Advertisement: ${esc(offer.text)}"><span class="ad-badge">AD</span><span class="chip-keep"${offer.how ? '' : ' data-tight="▶ Watch ad"'}>${esc(offer.how ?? '▶ Watch ad:')}</span><span class="chip-fit">${what}</span></button>`
        : `<button class="ticker expo" data-action="ad-reward" data-arg="${esc(offer.id)}" aria-label="${esc(offer.text)}"><span class="chip-fit">🎁 ${what}</span></button>`,
    );
  }
  if (expoWeeks !== null) chips.push(expoChip(state, expoWeeks, shared));
  if (selling.length) {
    const earned = money(selling.reduce((a, g) => a + g.revenue, 0));
    const full = `${selling.length} on sale · ${earned} earned`;
    const tight = shared ? ` data-tight="📈 ${roundMoney(selling.reduce((a, g) => a + g.revenue, 0))}"` : '';
    chips.push(`<button class="ticker" data-action="tab" data-arg="games" title="${full}" aria-label="${full}"><span class="chip-fit"${tight}>📈 ${shared ? earned : full}</span></button>`);
  }
  if (goals) chips.push(goalsChip(state, count - 1));
  return chips;
}

/** Studio goals: how close the nearest one is, or just the icon when the row is full. */
function goalsChip(state: GameState, others: number): string {
  const active = state.goals?.active ?? [];
  const near = Math.max(...active.filter((g) => !goalDone(state, g)).map((g) => {
    const p = goalProgress(state, g);
    return p.target ? p.value / p.target : 0;
  }), 0);
  const label = others >= 2 ? '🎯' : others === 1 || near < 0.05 ? '🎯 Goals' : `🎯 Goals · ${Math.floor(near * 100)}%`;
  return `<button class="ticker goals-chip" data-action="goals" aria-label="Studio goals"><span class="chip-fit">${label}</span></button>`;
}

/** Weeks to GameExpo while booking is open, else null. */
function expoWeeksLeft(state: GameState): number | null {
  const weeks = weeksToExpo(state, WEEKS_PER_YEAR);
  return weeks === null || weeks < 1 || weeks > EXPO_BOOKING_WEEKS ? null : weeks;
}

/** While GameExpo booking is open: a reminder that opens the Marketing sheet. */
function expoChip(state: GameState, weeks: number, shared: boolean): string {
  const booked = state.expo?.year === yearOf(state.week);
  const full = `🎪 Expo in ${weeks}w · ${booked ? 'Booked' : 'Book booth'}`;
  const label = shared ? `🎪 Expo ${weeks}w${booked ? ' ✓' : ' · Book'}` : full;
  const tight = shared ? ` data-tight="🎪 ${weeks}w${booked ? ' ✓' : ' · Book'}"` : '';
  return `<button class="ticker${booked ? '' : ' expo'}" data-action="marketing" aria-label="${full}"><span class="chip-fit"${tight}>${label}</span></button>`;
}

// ---------------------------------------------------------------------------
// News
// ---------------------------------------------------------------------------

export function renderNews(state: GameState): string {
  const year = yearOf(state.week);
  const ind = state.industry;
  const trend = ind?.trend;
  const trendCard = trend
    ? `
  <h2>🔥 Trending in ${trend.year}</h2>
  <div class="list">
    <div class="list-item">
      <div class="emoji">${genreById(trend.genre).icon}</div>
      <div class="grow"><div class="name">${genreById(trend.genre).name} games</div><div class="sub">Hot genre this year</div></div>
      <span class="tag good">+${Math.round((TREND_GENRE_BONUS - 1) * 100)}% sales</span>
    </div>
    <div class="list-item">
      <div class="emoji">${topicById(trend.topic).icon}</div>
      <div class="grow"><div class="name">${topicById(trend.topic).name}</div><div class="sub">${state.topics.includes(trend.topic) ? 'Hot topic this year' : 'Hot topic this year · research it to use it'}</div></div>
      <span class="tag good">+${Math.round((TREND_TOPIC_BONUS - 1) * 100)}% sales</span>
    </div>
  </div>
  <p class="sub mt-s">A new trend starts every January. Both together sell ${Math.round((TREND_GENRE_BONUS * TREND_TOPIC_BONUS - 1) * 100)}% more.</p>`
    : '';

  // Platforms on sale, biggest audience first, with where they're heading.
  const live = PLATFORMS.filter((p) => platformUsers(p, year + 0.5) > 0).sort((a, b) => platformUsers(b, year + 0.5) - platformUsers(a, year + 0.5));
  const platformRows = live.map((p) => {
    const now = platformUsers(p, year + 0.5);
    const next = platformUsers(p, year + 1.5);
    const dir = p.end !== undefined && p.end <= year + 1 ? '<span class="tag bad">Ends next year</span>' : next > now * 1.05 ? '<span class="tag good">▲ Growing</span>' : next < now * 0.95 ? '<span class="tag mid">▼ Shrinking</span>' : '<span class="tag">Steady</span>';
    const owned = p.license > 0 && state.licenses.includes(p.id) ? ' · licensed' : '';
    return `
    <div class="list-item">
      <div class="emoji">${p.icon}</div>
      <div class="grow"><div class="name">${esc(p.name)}</div><div class="sub">${p.kind} · ${num(now * 1e6)} players${owned}</div></div>
      ${dir}
    </div>`;
  });
  const coming = PLATFORMS.filter((p) => isPlatformAnnounced(p, state.week)).sort((a, b) => a.start - b.start);
  const comingRows = coming.map(
    (p) => `
    <div class="list-item">
      <div class="emoji">${p.icon}</div>
      <div class="grow"><div class="name">${esc(announcedName(p, state.week))}</div><div class="sub">${p.kind}${p.maker ? ` · ${esc(p.maker)}` : ''} · arrives in ${p.start}</div></div>
      <span class="tag">Coming soon</span>
    </div>`,
  );

  const headlines = ind ? [...ind.headlines].reverse().slice(0, 40) : [];
  const groups: { label: string; items: string[] }[] = [];
  for (const h of headlines) {
    const label = formatShortDate(h.week);
    if (groups[groups.length - 1]?.label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(`<div class="headline ${h.kind}"><span class="hl-icon">${h.icon}</span><span>${esc(h.text)}</span></div>`);
  }
  const feed = groups.length
    ? groups.map((g) => `<h3 class="news-date">${g.label}</h3><div class="card news-card">${g.items.join('')}</div>`).join('')
    : '<div class="card empty">No headlines yet.</div>';

  const log = [...state.notices].reverse().slice(0, 30);
  return `
  ${trendCard}
  <h2>Platforms</h2>
  <div class="list">${platformRows.join('')}${comingRows.join('')}</div>
  <h2>Headlines</h2>
  ${feed}
  <details class="studio-log mt">
    <summary>Studio log</summary>
    <div class="list">${log.map((n) => `<div class="notice ${n.kind}"><div class="when">${formatShortDate(n.week)}</div>${esc(n.text)}</div>`).join('')}</div>
  </details>`;
}

function renderActivity(state: GameState, compact: boolean): string {
  const a = state.activity;
  if (!a) {
    const offers = state.contractOffers.length;
    const engines = engineTile(state);
    return `
    <div class="dock-actions${engines ? ' four' : ''}" id="activity">
      <button class="btn big pulse" data-action="new-game">🎮 New Game</button>
      <button class="btn tile" data-action="contracts" ${offers ? '' : 'disabled'}>📝<small>Contracts</small>${offers ? `<i class="badge">${offers}</i>` : ''}</button>
      ${engines}
      <button class="btn tile" data-action="store">🛒<small>Store</small></button>
    </div>`;
  }

  if (a.kind === 'engine') {
    const pct = (a.weeksDone / a.weeks) * 100;
    return `
    <div class="dock-card" id="activity">
      <div class="row">
        <span class="dock-icon">⚙️</span>
        <div class="grow">
          <div class="dock-title">${esc(a.name)}</div>
          <div class="sub">Building engine · week ${a.weeksDone}/${a.weeks} · ${engineTechLabel(a.features)}</div>
        </div>
      </div>
      <div class="engine-chips">${a.features.map((id) => `<span class="tag">${featureById(id).icon} ${esc(featureById(id).name)}</span>`).join('')}</div>
      <div class="bar live mt-s"><i style="width:${pct}%"></i></div>
    </div>`;
  }

  if (a.kind === 'contract') {
    const pct = (a.weeksDone / a.offer.weeks) * 100;
    return `
    <div class="dock-card" id="activity">
      <div class="row">
        <span class="dock-icon">📝</span>
        <div class="grow">
          <div class="dock-title">${esc(a.offer.title)}</div>
          <div class="sub">Week ${a.weeksDone}/${a.offer.weeks} · ${money(a.offer.pay)} · +${a.offer.rp} RP</div>
        </div>
      </div>
      <div class="bar live mt-s"><i style="width:${pct}%"></i></div>
    </div>`;
  }

  const topic = topicById(a.topic);
  const genre = genreById(a.genre);
  const platform = platformById(a.platform);
  const polishing = a.phase >= 3;
  const pct = polishing ? 100 : ((a.phase * a.phaseWeeks + a.weekInPhase) / (a.phaseWeeks * 3)) * 100;
  const steps = [...PHASES.map((p) => p.name), 'Polish'];
  const phase = polishing ? '🧹 Polish' : `${a.phase + 1}/3 ${PHASES[a.phase].name}`;
  const hype = Math.round(a.hype ?? 0);
  const counters = (cls: string) => `
    <div class="counters${cls}" id="counters">
      <div class="counter c-design"><b>${Math.round(a.design)}</b><small>Design</small></div>
      <div class="counter c-tech"><b>${Math.round(a.tech)}</b><small>Tech</small></div>
      <div class="counter c-bugs"><b>${Math.round(a.bugs)}</b><small>Bugs</small></div>
    </div>`;
  // Only pulse once the bugs are under control; while they pile up the button says how many ship with it.
  const bugsLeft = Math.round(a.bugs);
  const release = !polishing
    ? ''
    : tooBuggy(a)
      ? `<button class="btn ghost mt-s release-buggy" data-action="release">🚀 Release · 🐛 ${bugsLeft} bug${bugsLeft === 1 ? '' : 's'} left</button>`
      : '<button class="btn big pulse mt-s" data-action="release">🚀 Release</button>';
  // Tapping the name or the grip folds the card down to two lines, or opens it back up.
  const head = (sub: string) => `
      <button class="dock-head grow" data-action="dock-toggle" aria-expanded="${!compact}">
        <span class="dock-icon">${topic.icon}</span>
        <span class="grow">
          <span class="dock-title">${esc(a.name)}</span>
          <span class="sub dock-sub">${sub}</span>
        </span>
      </button>`;
  const grip = `<button class="dock-grip" data-action="dock-toggle" tabindex="-1" aria-hidden="true"></button>`;

  if (compact) {
    return `
  <div class="dock-card compact" id="activity">
    ${grip}
    <div class="row">${head(`${phase} · 📣 Hype ${hype}`)}
    </div>
    <div class="row progress-row">
      <div class="bar grow ${polishing ? '' : 'live'}"><i style="width:${pct}%"></i></div>
      ${counters(' mini')}
    </div>
    ${release}
  </div>`;
  }

  return `
  <div class="dock-card" id="activity">
    ${grip}
    <div class="row">${head(`${genre.name} · ${platform.name} · ${sizeById(a.size).name}${a.sequelOf !== undefined ? ' · Sequel' : ''}`)}
      <button class="boost-btn" data-action="store" aria-label="Store: boosts and upgrades">⚡<small>Boost</small></button>
    </div>
    ${activeBoosts(state)}
    <div class="hype-row">
      <span class="hype-label">📣 Hype</span>
      <div class="hype-bar"><i style="width:${hype}%"></i></div>
      <b>${hype}</b>
      <button class="btn small" data-action="marketing">Promote</button>
    </div>
    <div class="steps-row">
      <span class="phase-chip">${phase}</span>
      <div class="steps">${steps.map((_, i) => `<i class="${i < a.phase ? 'done' : i === a.phase ? 'now' : ''}"></i>`).join('')}</div>
    </div>
    <div class="bar ${polishing ? '' : 'live'}"><i style="width:${pct}%"></i></div>
    ${counters('')}
    ${polishing ? polishPicker(a) : ''}
    ${release}
  </div>`;
}

/** The Engines button: shows once research has unlocked an engine feature, with a dot when one isn't built into any engine yet. */
function engineTile(state: GameState): string {
  if (!unlockedFeatures(state).length && !state.engines?.length) return '';
  const fresh = featuresNotBuilt(state).length;
  return `<button class="btn tile" data-action="engines">⚙️<small>Engines</small>${fresh ? `<i class="badge">${fresh}</i>` : ''}</button>`;
}

/** Chips for boosts that are running, e.g. "☕ 3w". */
function activeBoosts(state: GameState): string {
  const chips = STORE.filter((x) => x.kind === 'boost' && boostWeeks(state, x.id) > 0).map(
    (x) => `<span class="boost-chip" title="${x.name}">${x.icon} ${boostWeeks(state, x.id)}w</span>`,
  );
  const lap = catLapStaff(state);
  if (lap && state.cat?.lap) {
    const who = lap.name === 'You' ? 'You' : lap.name.split(' ')[0];
    chips.push(`<span class="boost-chip" title="The cat is on ${esc(lap.name)}'s lap: +30% output">🐈 ${esc(who)} ${state.cat.lap.weeks}w</span>`);
  }
  return chips.length ? `<div class="boost-chips">${chips.join('')}</div>` : '';
}

/**
 * What to polish: squash bugs, add more design or tech points (with shrinking returns),
 * or rework the game to shift points towards the genre's ideal design/tech split.
 */
export function polishPicker(p: GameProject): string {
  const mode = p.polishMode ?? 'bugs';
  const yieldPct = Math.round(polishYield(p) * 100);
  const need = reworkNeed(p);
  const options: [PolishMode, string, string][] = [
    ['bugs', '🐛', 'Bugs'],
    ['design', '🎨', 'Design'],
    ['tech', '⚙️', 'Tech'],
    ['rework', '🔁', 'Rework'],
  ];
  const total = p.design + p.tech;
  const share = total ? Math.round((p.design / total) * 100) : 50;
  const target = Math.round(genreById(p.genre).designTarget * 100);
  const hint =
    mode === 'bugs'
      ? 'Squashing bugs every week.'
      : mode === 'rework'
        ? need
          ? `Reworking ${need.from} into ${need.to}: ${share}% → ${target}% design · a quarter of moved points is lost · a few new bugs.`
          : `Balance already suits ${genreById(p.genre).name} players.`
        : yieldPct < 10
          ? `Hardly adding any ${mode} now. Time to fix bugs or release.`
          : `Adding ${mode} points at ${yieldPct}% strength · drops each week · new bugs slip in.`;
  return `
    <div class="polish-modes" role="radiogroup" aria-label="What to polish">
      ${options
        .map(([id, icon, label]) => {
          const off = id === 'rework' && !need && mode !== 'rework';
          return `<button class="polish-mode ${mode === id ? 'on' : ''}" role="radio" aria-checked="${mode === id}" data-action="polish-mode" data-arg="${id}"${off ? ' disabled title="The design/tech balance already suits this genre"' : ''}><span>${icon}</span>${label}</button>`;
        })
        .join('')}
    </div>
    <div class="sub polish-hint">${hint}</div>`;
}

function renderOnMarket(state: GameState): string {
  const selling = state.released.filter((g) => g.weeksOnMarket < SALES_WEEKS);
  if (!selling.length) return '';
  return `
  <h2>On sale now</h2>
  <div class="list">
    ${selling.map((g) => gameRow(g, `Week ${g.weeksOnMarket}/${SALES_WEEKS} · ${num(g.unitsSold)} sold · ${money(g.revenue)}${g.pushes?.length ? ` · ${g.pushes.map((x) => (x === 'sale' ? '🏷️' : '📣')).join('')}` : ''}`, sparkline(g))).join('')}
  </div>
  <button class="btn ghost mt-s wide" data-action="marketing">📣 Push sales</button>`;
}

/** "🏅 Critics' Choice" and "🏆 Game of the Year" badges for a recognized game, or nothing. */
export function acclaimTag(g: ReleasedGame): string {
  const a = acclaimOf(g);
  const goty = g.goty !== undefined ? ` <span class="tag acclaim goty">${GOTY_ICON} Game of the Year ${g.goty}</span>` : '';
  return (a ? ` <span class="tag acclaim ${a.id}">${a.icon} ${a.name}</span>` : '') + goty;
}

function gameRow(g: ReleasedGame, detail: string, aside = ''): string {
  return `
  <button class="list-item" data-action="game-detail" data-arg="${g.id}">
    ${coverArt(g, 'sm')}
    <div class="score ${scoreClass(g.score)}">${g.score.toFixed(1)}</div>
    <div class="grow">
      <div class="name wrap">${esc(g.name)}${(g.series ?? 1) > 1 ? ` <span class="tag">Part ${g.series}</span>` : ''}${acclaimTag(g)}</div>
      <div class="sub">${topicById(g.topic).name} ${genreById(g.genre).name} · ${platformById(g.platform).name}</div>
      <div class="sub">${detail}</div>
    </div>
    ${aside}
  </button>`;
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

export function renderGames(state: GameState, sort: CollectionSort = DEFAULT_COLLECTION_SORT): string {
  const games = state.released;
  if (!games.length) {
    return `<h2>Your games</h2><div class="card empty">You haven't released any games yet.<br/>Head to the Studio tab to start one!</div>`;
  }
  const avg = games.reduce((a, g) => a + g.score, 0) / games.length;
  const totalProfit = games.reduce((a, g) => a + profit(g), 0);
  const hits = games.filter((g) => ['blockbuster', 'hit'].includes(verdict(g).id)).length;
  const awards = games.filter((g) => acclaimOf(g)).length;
  const goty = games.filter((g) => g.goty !== undefined).length;
  const flops = games.filter((g) => verdict(g).id === 'flop').length;
  const best = games.reduce((a, g) => (g.score > a.score ? g : a));
  const top = games.reduce((a, g) => (g.revenue > a.revenue ? g : a));
  return `
  ${renderOnMarket(state)}
  <h2>Hall of fame</h2>
  <div class="stats" style="grid-template-columns:1fr 1fr 1fr">
    <div class="stat"><small>Games</small><b>${games.length}</b></div>
    <div class="stat"><small>Avg score</small><b>${avg.toFixed(1)}</b></div>
    <div class="stat"><small>Revenue</small><b>${money(state.totalRevenue)}</b></div>
  </div>
  <h2>Profit per game</h2>
  <div class="card chart-card">
    <div class="chart-head">
      <small class="sub">Total ${totalProfit >= 0 ? 'profit' : 'loss'} from all games</small>
      <b>${totalProfit >= 0 ? '▲ ' : '▼ '}${money(Math.abs(totalProfit))}</b>
      <div class="chips-row"><span class="tag good">⭐ ${hits} hit${hits === 1 ? '' : 's'}</span><span class="tag bad">💸 ${flops} flop${flops === 1 ? '' : 's'}</span></div>
    </div>
    ${profitChart(games)}
  </div>
  <div class="card mt">
    <div class="sub">Best reviewed</div>
    <div class="row"><div class="grow"><b>${esc(best.name)}</b>${acclaimTag(best)}</div><span class="tag good">${best.score.toFixed(1)}</span></div>
    ${awards ? `<div class="sub mt">🏅 ${awards} game${awards === 1 ? '' : 's'} recognized by the critics (9.0 or better)</div>` : ''}
    ${goty ? `<div class="sub mt">${GOTY_ICON} ${goty} Game of the Year award${goty === 1 ? '' : 's'}</div>` : ''}
    <div class="sub mt">Best seller</div>
    <div class="row"><div class="grow"><b>${esc(top.name)}</b></div><span class="tag">${money(top.revenue)}</span></div>
  </div>
  ${collectionTable(games, sort)}`;
}

// ---------------------------------------------------------------------------
// Collection: every release in one sortable table
// ---------------------------------------------------------------------------

export type CollectionKey = 'name' | 'year' | 'score' | 'sold' | 'profit';
export interface CollectionSort {
  key: CollectionKey;
  desc: boolean;
}
export const DEFAULT_COLLECTION_SORT: CollectionSort = { key: 'year', desc: true };

/** The direction a column starts in when first tapped: names A to Z, numbers biggest first. */
export function collectionDefaultDesc(key: CollectionKey): boolean {
  return key !== 'name';
}

const COLLECTION_SORTS: [CollectionKey, string][] = [
  ['year', 'Newest'],
  ['score', 'Score'],
  ['sold', 'Sold'],
  ['profit', 'Profit'],
  ['name', 'A–Z'],
];

const COLLECTION_VALUE: Record<CollectionKey, (g: ReleasedGame) => number | string> = {
  name: (g) => g.name.toLocaleLowerCase(),
  year: (g) => g.releaseWeek,
  score: (g) => g.score,
  sold: (g) => g.unitsSold,
  profit: (g) => profit(g),
};

export function sortCollection(games: ReleasedGame[], sort: CollectionSort): ReleasedGame[] {
  const value = COLLECTION_VALUE[sort.key];
  const dir = sort.desc ? -1 : 1;
  return [...games].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const c = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
    // Ties fall back to release order, so the table never shuffles between renders.
    return c !== 0 ? c * dir : (a.releaseWeek - b.releaseWeek || a.id - b.id) * dir;
  });
}

/** "$719K", "$1.33M", "-$12.0K": three figures, so the profit column stays narrow on a phone. */
function shortMoney(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  const fig = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));
  if (a >= 1e9) return `${sign}$${fig(a / 1e9)}B`;
  if (a >= 1e6) return `${sign}$${fig(a / 1e6)}M`;
  if (a >= 1e3) return `${sign}$${fig(a / 1e3)}K`;
  return `${sign}$${Math.round(a)}`;
}

/** Small box art for a table row. */
function coverThumb(g: ReleasedGame): string {
  return coverArt(g, 'xs');
}

/** "Newest" flips to "Oldest", "A–Z" to "Z–A"; number columns show an arrow. */
function chipLabel(key: CollectionKey, label: string, sort: CollectionSort): string {
  if (sort.key !== key) return label;
  if (key === 'year') return sort.desc ? 'Newest' : 'Oldest';
  if (key === 'name') return sort.desc ? 'Z–A' : 'A–Z';
  return `${label} ${sort.desc ? '▼' : '▲'}`;
}

function collectionHead(key: CollectionKey, label: string, sort: CollectionSort, cls = ''): string {
  const on = sort.key === key;
  return `<th class="${cls}${on ? ' on' : ''}" aria-sort="${on ? (sort.desc ? 'descending' : 'ascending') : 'none'}">${label}${on ? (sort.desc ? ' ▼' : ' ▲') : ''}</th>`;
}

function collectionTable(games: ReleasedGame[], sort: CollectionSort): string {
  const rows = sortCollection(games, sort)
    .map((g) => {
      const p = profit(g);
      const vd = verdict(g);
      const part = (g.series ?? 1) > 1 ? ` <span class="tag">${g.series}</span>` : '';
      const award = g.goty !== undefined ? ` ${GOTY_ICON}` : acclaimOf(g) ? ` ${acclaimOf(g)!.icon}` : '';
      return `
      <tr data-action="game-detail" data-arg="${g.id}"${onSale(g) ? ' class="selling"' : ''}>
        <td class="c-cover">${coverThumb(g)}</td>
        <td class="c-name">
          <div class="coll-title">${esc(g.name)}${part}${award}</div>
          <div class="sub">${yearOf(g.releaseWeek)} · ${topicById(g.topic).name} ${genreById(g.genre).name}<span class="wide-only"> · ${platformById(g.platform).name}</span></div>
        </td>
        <td class="num"><span class="coll-score ${scoreClass(g.score)}">${g.score.toFixed(1)}</span></td>
        <td class="num">${num(g.unitsSold)}${onSale(g) ? '<div class="sub">on sale</div>' : ''}</td>
        <td class="num ${p >= 0 ? 'pos' : 'neg'}">${shortMoney(p)}<div class="sub">${vd.icon}<span class="wide-only"> ${vd.label}</span></div></td>
      </tr>`;
    })
    .join('');
  const avg = games.reduce((a, g) => a + g.score, 0) / games.length;
  const sold = games.reduce((a, g) => a + g.unitsSold, 0);
  const total = games.reduce((a, g) => a + profit(g), 0);
  return `
  <h2>Collection</h2>
  <p class="sub">Every game your studio released. Tap a game for its full story.</p>
  <div class="chips coll-sort">${COLLECTION_SORTS.map(([key, label]) => `<button class="chip${sort.key === key ? ' on' : ''}" data-action="collection-sort" data-arg="${key}">${chipLabel(key, label, sort)}</button>`).join('')}</div>
  <div class="card coll-card mt-s">
    <table class="coll">
      <thead><tr>
        <th class="c-cover"></th>
        <th class="c-name">Game</th>
        ${collectionHead('score', 'Score', sort, 'num')}
        ${collectionHead('sold', 'Sold', sort, 'num')}
        ${collectionHead('profit', 'Profit', sort, 'num')}
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr>
        <td></td>
        <td class="c-name"><b>${games.length} game${games.length === 1 ? '' : 's'}</b></td>
        <td class="num"><b>${avg.toFixed(1)}</b><div class="sub">avg</div></td>
        <td class="num"><b>${num(sold)}</b></td>
        <td class="num ${total >= 0 ? 'pos' : 'neg'}"><b>${shortMoney(total)}</b></td>
      </tr></tfoot>
    </table>
  </div>`;
}

// ---------------------------------------------------------------------------
// Research
// ---------------------------------------------------------------------------

export function renderResearch(state: GameState): string {
  const groups: Record<string, string[]> = {};
  for (const r of RESEARCH) {
    const done = state.researched.includes(r.id);
    const desc = r.engineTech ? `${r.desc} Engines with it: +${Math.round(r.engineTech * 100)}% tech points.` : r.desc;
    (groups[r.category] ??= []).push(researchRow(state, r.id, r.icon ?? '🧪', r.name, desc, done));
  }
  const engineNote = ENGINE_FEATURES.length
    ? '<p class="sub">A feature does nothing on its own: build it into a custom engine (⚙️ Engines, when the studio is free), then make games with that engine.</p>'
    : '';
  const topics = TOPICS.filter((t) => t.cost > 0).map((t) =>
    researchRow(state, t.id, t.icon, t.name, 'New game topic', state.topics.includes(t.id)),
  );
  // Once a whole line is researched, its R&D project opens and goes to the top: it's where research points go from then on.
  const rnd = RND.filter((r) => state.researched.includes(r.requires));
  return `
  ${rnd.length ? `<h2>R&amp;D projects</h2><p class="sub">Research that never runs out. Each level helps forever and costs more than the last.</p><div class="list">${rnd.map((r) => rndRow(state, r.id)).join('')}</div>` : ''}
  ${Object.entries(groups)
    .map(([cat, rows]) => `<h2>${cat}</h2>${cat === 'Engine features' ? engineNote : ''}<div class="list">${rows.join('')}</div>`)
    .join('')}
  <h2>Topics</h2>
  <div class="list">${topics.join('')}</div>`;
}

function rndRow(state: GameState, id: RndId): string {
  const r = rndById(id);
  const level = rndLevel(state, id);
  const blocker = rndBlocker(state, id);
  const total =
    id === 'rnd_qa' ? `${Math.round((1 - Math.pow(RND_BUGS_PER_LEVEL, level)) * 100)}% fewer bugs` : `+${Math.round(RND_POINTS_PER_LEVEL * level * 100)}% ${id === 'rnd_engine' ? 'tech' : 'design'} points`;
  return `
  <div class="list-item">
    <div class="emoji">${r.icon}</div>
    <div class="grow">
      <div class="name">${esc(r.name)} <span class="tag">Lv ${level}</span></div>
      <div class="sub">Each level: ${esc(r.perLevel)}${level ? ` · now ${total}` : ''}</div>
    </div>
    <button class="btn small ${blocker ? 'ghost' : ''}" data-action="rnd" data-arg="${id}" ${blocker ? 'disabled' : ''}>${rndCost(state, id)} RP</button>
  </div>`;
}

function researchRow(state: GameState, id: string, icon: string, name: string, desc: string, done: boolean): string {
  const blocker = researchBlocker(state, id);
  const cost = researchCost(id);
  const hint = !done && blocker && !blocker.startsWith('Not enough') ? `<div class="sub" style="color:var(--tech)">${esc(blocker)}</div>` : '';
  return `
  <div class="list-item">
    <div class="emoji">${icon}</div>
    <div class="grow">
      <div class="name">${esc(name)}</div>
      <div class="sub">${esc(desc)}</div>
      ${hint}
    </div>
    ${
      done
        ? '<span class="tag good">Done</span>'
        : `<button class="btn small ${blocker ? 'ghost' : ''}" data-action="research" data-arg="${id}" ${blocker ? 'disabled' : ''}>${cost} RP</button>`
    }
  </div>`;
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

/** `headhunterVideo`: the free-search button for the headhunter (a reward video), or '' when it isn't on offer. */
export function renderStaff(state: GameState, headhunterVideo = ''): string {
  const office = OFFICES[state.officeLevel];
  const next = OFFICES[state.officeLevel + 1];
  const full = state.staff.length >= officeCapacity(state);
  return `
  <h2>Office</h2>
  <div class="card">
    <div class="row">
      <div class="grow">
        <div class="card-title">${office.name}</div>
        <div class="sub">${state.staff.length} / ${office.capacity} people · rent ${money(officeRent(state, state.officeLevel))}/mo</div>
        <div class="sub">Monthly costs: <b>${money(monthlyCosts(state))}</b></div>
      </div>
    </div>
    ${
      next
        ? `<div class="btn-row"><button class="btn ghost" data-action="office" ${state.cash < officeCost(state, state.officeLevel + 1) ? 'disabled' : ''}>Move to ${next.name} · ${money(officeCost(state, state.officeLevel + 1))}</button></div>
           <div class="sub mt">${next.name}: room for ${next.capacity}, rent ${money(officeRent(state, state.officeLevel + 1))}/mo.</div>`
        : ''
    }
    <div class="btn-row"><button class="btn ghost" data-action="decor">🎨 Decorate</button></div>
  </div>
  <h2>Team</h2>
  <div class="list">${state.staff.map((s) => staffRow(state, s)).join('')}</div>
  <h2>Job applicants</h2>
  ${full ? `<div class="sub" style="margin:0 4px 8px">Your office is full${next ? ' — move to a bigger one to hire' : ''}.</div>` : ''}
  <div class="list">
    ${
      state.candidates
        .map(
          (c) => `
      <div class="list-item" style="align-items:flex-start">
        <div class="emoji">${c.rockstar ? '🎸' : '🧑‍💻'}</div>
        <div class="grow">
          <div class="name">${esc(c.name)}${c.rockstar ? ' <span class="tag good">Rockstar</span>' : ''}</div>
          <div class="sub">${money(c.salary)}/mo · speed ${c.speed.toFixed(1)}x</div>
          ${skillBars(c)}
          <div class="sub${!full && state.cash < c.salary ? ' warn' : ''}" style="margin-top:4px">${!full && state.cash < c.salary ? `You need ${money(c.salary)} for the hiring fee.` : `Hiring fee: ${money(c.salary)} (one month's pay).`}</div>
        </div>
        <button class="btn small" data-action="hire" data-arg="${c.id}" ${full || state.cash < c.salary ? 'disabled' : ''}>Hire</button>
      </div>`,
        )
        .join('') || '<div class="empty">No applicants right now. New ones arrive every few months.</div>'
    }
  </div>
  ${headhuntCard(state, headhunterVideo)}`;
}

function headhuntCard(state: GameState, video: string): string {
  const waiting = state.candidates.some((c) => c.rockstar);
  const blocker = headhuntBlocker(state);
  const status = state.headhunt
    ? `Searching… ${state.headhunt.weeks} week${state.headhunt.weeks === 1 ? '' : 's'} left.`
    : waiting
      ? 'Your rockstar is waiting above.'
      : blocker && !blocker.startsWith('The headhunter charges')
        ? blocker
        : '';
  return `
  <div class="list mt">
    <div class="list-item" style="align-items:flex-start">
      <div class="emoji">🎸</div>
      <div class="grow">
        <div class="name">Search for a rockstar</div>
        <div class="sub">A headhunter finds a rare developer with top skills and extra speed in ${HEADHUNT_WEEKS} weeks. Rockstars ask for ${Math.round((ROCKSTAR_SALARY_MULT - 1) * 100)}% more pay.</div>
        ${status ? `<div class="sub" style="margin-top:4px"><b>${status}</b></div>` : ''}
      </div>
      ${state.headhunt || waiting ? '' : `<div class="btn-col"><button class="btn small" data-action="headhunt" ${blocker ? 'disabled' : ''}>${money(headhuntFee(state))}</button>${video}</div>`}
    </div>
  </div>`;
}

function staffRow(state: GameState, s: Staff): string {
  const d = trainingCost(state, s, 'design');
  const t = trainingCost(state, s, 'tech');
  return `
  <div class="list-item" style="align-items:flex-start">
    <div class="emoji">${s.founder ? '😎' : '🧑‍💻'}</div>
    <div class="grow">
      <div class="name">${esc(s.name)}${s.founder ? ' <span class="tag">Founder</span>' : ''}</div>
      <div class="sub">${s.founder ? `Founder · ${money(staffSalary(state, s))}/mo` : `${money(s.salary)}/mo`} · speed ${s.speed.toFixed(1)}x</div>
      ${skillBars(s)}
      <div class="btn-row" style="margin-top:10px">
        <button class="btn small ghost train-btn" data-action="train" data-arg="${s.id}:design" ${s.design >= 10 || state.rp < d.rp || state.cash < d.cash ? 'disabled' : ''}><span>📘 Design</span><small>${d.rp} RP</small></button>
        <button class="btn small ghost train-btn" data-action="train" data-arg="${s.id}:tech" ${s.tech >= 10 || state.rp < t.rp || state.cash < t.cash ? 'disabled' : ''}><span>🔧 Tech</span><small>${t.rp} RP</small></button>
      </div>
      <div class="sub" style="margin-top:4px">Training also costs ${money(d.cash)}.</div>
    </div>
    ${s.founder ? '<span class="fire-spacer" aria-hidden="true"></span>' : `<button class="btn small danger fire-btn" data-action="fire" data-arg="${s.id}" aria-label="Let ${esc(s.name)} go">✕</button>`}
  </div>`;
}

function skillBars(s: Staff): string {
  return `
  <div class="skills">
    <span>Design</span><div class="bar d"><i style="width:${s.design * 10}%"></i></div><b>${s.design.toFixed(1)}</b>
    <span>Tech</span><div class="bar t"><i style="width:${s.tech * 10}%"></i></div><b>${s.tech.toFixed(1)}</b>
  </div>`;
}
