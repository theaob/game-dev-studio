import { themeLabel } from './theme';
import { reviewQuote } from '../core/quotes';
import { decisionById, decisionContext, decisionValid } from '../core/events';
import {
  FIT_LABELS,
  PERFECT_FIT,
  PHASES,
  STORE,
  genreById,
  platformById,
  platformUsers,
  sizeById,
  topicById,
} from '../core/data';
import { normalizeFocus, repeatMultiplier } from '../core/scoring';
import { GENRE_LEVEL_BONUS, TOPIC_LEVEL_BONUS, EXPERTISE_MIN_SCORE, genreHits, hitsToNextLevel, topicHits, expertiseLevel } from '../core/expertise';
import {
  availableGenres,
  availableMarketing,
  availablePlatforms,
  availableSizes,
  bonusYears,
  boostWeeks,
  backingFor,
  gameCost,
  tooBuggy,
  hasUpgrade,
  staffWeeklyPoints,
  storeBlocker,
  storePrice,
  SALES_WEEKS,
  boothBlocker,
  promoBlocker,
  salesPushBlocker,
} from '../core/sim';
import { SEQUEL_TOO_SOON_WEEKS, sequelCandidates, sequelSalesMult, seriesNumber, seriesTitle } from '../core/sequels';
import { WEEKS_PER_MONTH, WEEKS_PER_YEAR, formatShortDate, marketWeek, yearFraction, yearOf } from '../core/time';
import { RIVAL_CLASH_MULT, RIVAL_CLASH_WEEKS, rivalClash, trendMult } from '../core/industry';
import { onSale, paybackWeek, profit, returnMultiple, revenueRank, totalCost, verdict } from '../core/results';
import { moneyChart, spendBar, weeklyChart } from './charts';
import { PITCH_COOLDOWN, PRESS_TOUR_BOOST, REWARDS, bailoutCash, canBailout, pitchBlocker, pressTourBlocker, pressTourCopies, rewardAmount, rewardBlocker, rewardCooldown, type Reward } from '../core/rewards';
import type { MonetizationView, RewardPlacement } from './monetization';
import { canShareGame } from './share';
import { coverArt } from './cover';
import { RIVALS } from '../core/industry';
import { VENTURES, VENTURE_OFFICE, licenseCost, phaseWeeks, platformFit, acquirableRivals, acquireBlocker, acquisitionFans, acquisitionPrice, hasVenture, ventureBlocker, venturePrice, type Venture } from '../core/ventures';
import { BOOTHS, EXPO_BOOKING_WEEKS, MAX_HYPE, PROMOS, SALES_PUSHES, boothById, boothPrice, hypeEffect, promoPrice, salesPushPrice, weeksToExpo } from '../core/marketing';
import type { GameProject, GameSpec, GameState, ReleaseReport, ReleasedGame } from '../core/types';
import { esc, money, num, scoreClass } from './format';
import type { StoreItem } from '../core/data';
import { DECOR, FLOOR_PAINTS, SUPPORTER_DECOR, WALL_PAINTS, decorPrice, isPlaced, ownsDecor, paintPrice, trophyCount } from '../core/decor';
import type { DecorItem, Paint } from '../core/decor';
import { acclaimTag, polishPicker } from './views';
import { GOTY_ICON, acclaimOf, beloved, longAwaitedHype, sequelHype } from '../core/acclaim';
import { marketingCost, sizeCost } from '../core/economy';
import { ACHIEVEMENTS } from '../core/achievements';
import type { Unlock } from '../save';
import type { PlayGamesView } from './play-games';
import type { Keynote } from '../core/keynote';
import { CAREER_HIT_SCORE, RECORD_KEYS, careerStats, careerTitle, type CareerRecords, type RecordKey } from '../core/career';
import { END_YEAR as LAST_YEAR, TOTAL_WEEKS } from '../core/time';
import { goalIcon, goalProgress, goalText, rewardText, swapCooldown, type Goal } from '../core/goals';
import { guideStep } from '../core/guide';
import { coachCard } from './guide';
import { ENGINE_FEATURES, bestEngine, engineBlocker, engineById, engineCost, engineTechLabel, engineWeeks, featureById, featuresNotBuilt } from '../core/engines';

export type Sheet =
  | { kind: 'welcome'; name: string }
  /** `nameEdited`: the player typed their own title, so picking a genre won't replace it. */
  /** `allSequels`: the sequel picker lists every game that can get one, not just the best few. */
  | { kind: 'newGame'; step: 1 | 2 | 3 | 4; draft: GameSpec; error?: string; nameEdited?: boolean; allSequels?: boolean }
  | { kind: 'focus'; phase: number; values: number[]; spec?: GameSpec; error?: string }
  | { kind: 'devComplete' }
  | { kind: 'review'; report: ReleaseReport; shown: number }
  | { kind: 'gameDetail'; id: number }
  | { kind: 'menu'; saved?: boolean }
  | { kind: 'help' }
  /** `keepLabel`: the safe choice gets its own words and the big button; the risky one goes quiet. */
  | { kind: 'confirm'; text: string; action: string; arg?: string; confirmLabel: string; keepLabel?: string }
  | { kind: 'contracts' }
  | { kind: 'engines'; name: string; features: string[]; error?: string }
  | { kind: 'store' }
  | { kind: 'decor' }
  | { kind: 'marketing' }
  | { kind: 'expo' }
  | { kind: 'keynote'; keynote: Keynote }
  /** A studio game just won Game of the Year (`id`: the released game). */
  | { kind: 'goty'; id: number }
  | { kind: 'decision' }
  | { kind: 'achievements' }
  | { kind: 'goals' }
  /** The one-time Remove ads offer, after a few full-screen ads (Android only). */
  | { kind: 'supportOffer' }
  /** `records`: the career records on this device; `beaten`: the ones this career just set. */
  | { kind: 'gameOver'; records?: CareerRecords; beaten?: RecordKey[] };

/** The web build: no ads, no purchases. */
const NO_ADS: MonetizationView = { native: false, rewardedReady: { investor: false, espresso: false, research: false, headhunter: false, pitch: false, pressTour: false, bailout: false }, adFree: false, supporter: false, privacyOptions: false, busy: false };

export const OUTLETS = ['Game Weekly', 'Pixel Press', 'PlayZone', 'Joystick Journal'];

export function renderSheet(
  state: GameState | null,
  sheet: Sheet,
  ads: MonetizationView = NO_ADS,
  unlocked: Record<string, Unlock> = {},
  play: PlayGamesView = { available: false, signedIn: false },
): string {
  switch (sheet.kind) {
    case 'welcome':
      return welcome(sheet.name);
    case 'help':
      return help();
    case 'achievements':
      return achievements(unlocked, play);
    case 'confirm':
      return `
        <h3>Are you sure?</h3>
        <p class="muted">${esc(sheet.text)}</p>
        ${
          sheet.keepLabel
            ? `<div class="btn-col">
          <button class="btn big" data-action="close">${esc(sheet.keepLabel)}</button>
          <button class="btn ghost" data-action="${sheet.action}" data-arg="${sheet.arg ?? ''}">${esc(sheet.confirmLabel)}</button>
        </div>`
            : `<div class="btn-row">
          <button class="btn ghost" data-action="close">Cancel</button>
          <button class="btn danger" data-action="${sheet.action}" data-arg="${sheet.arg ?? ''}">${esc(sheet.confirmLabel)}</button>
        </div>`
        }`;
  }
  if (!state) return '';
  return sheetCoach(state, sheet) + stateSheet(state, sheet, ads, unlocked);
}

/** The guided first game's coach card, at the top of the sheet it explains. */
function sheetCoach(state: GameState, sheet: Sheet): string {
  const step = guideStep(state, { sheet: { kind: sheet.kind, step: sheet.kind === 'newGame' ? sheet.step : undefined, spec: sheet.kind === 'focus' && !!sheet.spec }, tab: 'studio' });
  if (!step) return '';
  const draft = sheet.kind === 'newGame' ? sheet.draft : sheet.kind === 'focus' ? sheet.spec : undefined;
  return coachCard(state, step, draft);
}

function stateSheet(state: GameState, sheet: Sheet, ads: MonetizationView, unlocked: Record<string, Unlock>): string {
  switch (sheet.kind) {
    case 'newGame':
      return newGameStep(state, sheet, ads);
    case 'focus':
      return focusSheet(state, sheet);
    case 'devComplete':
      return devComplete(state);
    case 'review':
      return review(state, sheet.report, sheet.shown, ads);
    case 'gameDetail':
      return gameDetail(state, sheet.id, ads);
    case 'menu':
      return menu(state, sheet.saved, ads, unlocked);
    case 'gameOver':
      return gameOver(state, ads, sheet);
    case 'contracts':
      return contracts(state);
    case 'engines':
      return enginesSheet(state, sheet);
    case 'store':
      return store(state, ads);
    case 'decor':
      return decorSheet(state, ads);
    case 'supportOffer':
      return supportOffer(ads);
    case 'marketing':
      return marketing(state);
    case 'expo':
      return expoResults(state);
    case 'keynote':
      return keynote(state, sheet.keynote);
    case 'goty':
      return gotyAward(state, sheet.id);
    case 'goals':
      return goalsSheet(state);
    case 'decision':
      return decisionSheet(state);
  }
  return '';
}

/** Something happened to the studio: the player picks what to do about it (see events.ts). */
function decisionSheet(state: GameState): string {
  const d = state.decision;
  if (!d) return '';
  const def = decisionById(d.id);
  const c = decisionContext(state, d);
  if (!decisionValid(state, d)) {
    return `
      <div class="big-emoji">${def.icon}</div>
      <h3 class="center">${esc(def.title)}</h3>
      <p class="muted center">It sorted itself out.</p>
      <div class="btn-row"><button class="btn big" data-action="decide" data-arg="0">OK</button></div>`;
  }
  return `
    <div class="big-emoji">${def.icon}</div>
    <h3 class="center">${esc(def.title)}</h3>
    <p class="muted center">${esc(def.text(c))}</p>
    <div class="options mt">
      ${def.choices
        .map(
          (ch, i) => `
        <button class="option" data-action="decide" data-arg="${i}">
          <span class="grow"><b>${esc(ch.label)}</b><br/><span class="sub">${esc(ch.hint(c))}</span></span>
        </button>`,
        )
        .join('')}
    </div>`;
}

function welcome(name: string): string {
  return `
    <div class="big-emoji">🎮</div>
    <h3 class="center">Game Dev Studio</h3>
    <p class="muted center">It's 1985. You have a garage, a computer and $60,000. Can you build a legendary game studio?</p>
    <h4>Name your studio</h4>
    <input class="text-input" data-bind="studio" maxlength="28" value="${esc(name)}" placeholder="Garage Games" autocomplete="off" />
    <div class="btn-row"><button class="btn big" data-action="start-studio">Start</button></div>`;
}

function help(): string {
  return `
    <h3>How to play</h3>
    <div class="help">
      <p><b>Make games.</b> Pick a name, a topic and a genre. Some combinations work much better than others, and you learn which after each release.</p>
      <p><b>Choose a platform.</b> Platforms come and go over the decades. Bigger audiences sell more, and some platforms suit some genres better. Consoles need a one-time dev kit license. Each new one launches with a keynote that shows what it's good for.</p>
      <p><b>Set the focus.</b> Development has 3 phases with 3 areas each. Put your team's effort where the genre needs it. Reviews reveal what matters.</p>
      <p><b>Design vs Tech.</b> Every genre has a sweet spot between creative (design) and technical (tech) points.</p>
      <p><b>Polish.</b> After development you can keep polishing before you release: fix bugs (they hurt reviews), or add more design or tech points to fix the game's balance. Design and tech polishing gives less each week. Rework moves points from one side to the other until the split suits the genre, losing a quarter of what it moves.</p>
      <p><b>Marketing.</b> Pick an ad budget when you start a game. Tap 📣 Promote while making it to build hype with previews and trailers, and book a booth at the yearly GameExpo. A game with good points builds hype on its own by word of mouth. Hype sells more copies of a good game, but a hyped flop gets a backlash. After launch, 📣 Push sales runs ads or a discount sale. Research the Marketing Department to add press tours, TV commercials and TV ad blitzes.</p>
      <p><b>Read the news.</b> Each year has a trending genre and topic (marked 🔥 when you start a game) that sell better. Rival studios release games too: right after a rival's hit, the same topic and genre sells less for a while. The News tab also shows which platforms are growing, which are on their way out, and the new hardware makers have announced at the summer show.</p>
      <p><b>The cat.</b> Sometimes the studio cat curls up on a developer's lap, and they work 30% faster while it stays. You can carry the cat over and drop it on someone too, but it needs some alone time between laps.</p>
      <p><b>Store.</b> Spend cash on power-ups: boosts like an espresso bar or pizza night last a few weeks of development, and studio upgrades help forever. Once you're on the Campus it also sells big investments and rival studios to buy out. Find it next to Contracts, or tap ⚡ Boost while making a game.</p>
      <p><b>Awards.</b> A game that reviews 9.0 or better is a 🏅 Critics' Choice, and 9.5 or better a 👑 Masterpiece. A perfect 10 is an 💎 Instant Classic. Its sequel starts development with hype already built: the better the original and the longer fans have waited, the more. Those fans never get bored: the hype doesn't fade, and they don't tire of a long series. Each new year, the best-reviewed game of the last one, yours or a rival's, is named 🏆 Game of the Year: winning brings fans, more sales if it's still selling, and extra hype for its sequel.</p>
      <p><b>Studio goals.</b> After your first release, tap 🎯 Goals above the studio for three goals at a time, like a hit in a new genre, a new platform or more fans. Each one pays cash, research points or fans, and a new one takes its place. Goals have a deadline, and you can swap one you don't fancy every six months.</p>
      <p><b>Track your results.</b> Tap any game to see what it cost, what it made each week, when it paid for itself and whether it was a hit or a flop. The Games tab charts the profit of every release.</p>
      <p><b>Rewards for watching an ad.</b> In the Android app, the Store has rewards for watching an optional video ad: an investor's cash, a free Espresso Bar or a research grant. When you can't afford a new game, you can also pitch it to investors from the Budget step, and they pay its upfront costs (once every 26 weeks). These are always marked with a blue <b>AD</b> badge and a "Watch ad" button. Each one can be claimed again after a few weeks.</p>
      <p><b>Raise the bar.</b> Players expect each game to beat your last one, and the industry keeps moving. Grow your team, train them and research better tech.</p>
      <p><b>Stay solvent.</b> Rent and salaries are paid monthly. Three months in the red and you're bankrupt. Contract work pays the bills.</p>
      <p><b>Build your own engines.</b> Research unlocks engine features like Smooth Scrolling, 3D Graphics and Physics. Tap ⚙️ Engines when the studio is free to build them into an engine: it takes the team a few weeks and some money, like a game with nothing to sell. Then pick the engine when you start a game, and its features add tech points to everything the team makes.</p>
      <p><b>Grow.</b> Earn research points (RP) to unlock topics, bigger games and engine features. You earn RP every week you're making a game (more with a bigger team), a little even while the studio has nothing on, and with every release (more for better reviews). Move offices to hire more people.</p>
      <p>The game runs from 1985 to 2025. Tap ❚❚ to pause anytime. Your progress is saved automatically.</p>
    </div>
    <div class="btn-row"><button class="btn" data-action="close">Got it</button></div>`;
}

const RECEPTION = [
  { face: '😬', title: "Players won't get it", text: (t: string, g: string) => `${t} and ${g} don't mix. Expect harsh reviews.`, cls: 'bad' },
  { face: '😐', title: 'Mixed reception', text: (t: string, g: string) => `Some players will enjoy a ${t} ${g} game, but many won't be convinced.`, cls: 'mid' },
  { face: '🙂', title: 'Players will like it', text: (t: string, g: string) => `${t} ${g} is a solid combination that fans enjoy.`, cls: 'good' },
  { face: '🤩', title: 'Players will love it', text: (t: string, g: string) => `${t} ${g} games are a proven hit!`, cls: 'great' },
  { face: '💞', title: 'A perfect match', text: (t: string, g: string) => `${t} and ${g} were made for each other. Players can't get enough.`, cls: 'perfect' },
];

/** The team's know-how in the genre and topic, for the reception card. */
function knowHowNote(state: GameState, genre: string, topic: string): string {
  const g = genreById(genre).name;
  const gHits = genreHits(state.released, genre);
  const gLevel = expertiseLevel(gHits);
  const tLevel = expertiseLevel(topicHits(state.released, topic));
  const pct = Math.round((GENRE_LEVEL_BONUS * (gLevel - 1) + TOPIC_LEVEL_BONUS * (tLevel - 1)) * 100);
  const next = hitsToNextLevel(gHits);
  const tip = next === null ? '' : ` ${next === 1 ? 'One more' : next} ${g} hit${next > 1 ? 's' : ''} (${EXPERTISE_MIN_SCORE}+ reviews) to reach Lv ${gLevel + 1}.`;
  return `🧠 Team know-how: ${g} <b>Lv ${gLevel}</b>, ${esc(topicById(topic).name)} <b>Lv ${tLevel}</b>${pct ? `: <b>+${pct}%</b> design and tech` : ''}.${tip}`;
}

/**
 * How players are expected to receive a topic + genre combination. Only revealed
 * once the player has discovered the combination by releasing a game with it.
 */
function receptionPreview(state: GameState, d: Pick<GameSpec, 'topic' | 'genre' | 'sequelOf'>, platformId?: string): string {
  const topic = topicById(d.topic).name;
  const genre = genreById(d.genre);
  const fit = state.knowledge.combos[`${d.topic}|${d.genre}`];
  const news = [...newsNotes(state, d.genre, d.topic), knowHowNote(state, d.genre, d.topic)];
  if (fit === undefined) {
    return `
    <div class="reception unknown mt">
      <div class="face">❓</div>
      <div class="grow">
        <b>Unknown reception</b>
        <div class="sub">You haven't released a ${esc(topic)} ${genre.name} game yet. Make one to discover how players react.</div>
        ${news.length ? `<ul class="reception-notes">${news.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
  }
  const r = RECEPTION[fit];
  const notes: string[] = [...news];
  const past = state.released.filter((g) => g.topic === d.topic && g.genre === d.genre);
  const last = past[past.length - 1];
  if (last) notes.push(`📊 Last time, <b>${esc(last.name)}</b> scored <b>${last.score.toFixed(1)}</b>${past.length > 1 ? ` (${past.length} games so far)` : ''}.`);
  // A sequel is meant to repeat the combination; its own notes cover timing.
  const repeat = d.sequelOf !== undefined ? 1 : repeatMultiplier(state.released, d.topic, d.genre);
  if (repeat < 0.9) notes.push('🥱 You released this combination recently. Players may feel they have seen it before.');
  else if (repeat < 1) notes.push(`🥱 Your last game was also ${genre.name}. Some players want variety.`);
  if (state.knowledge.balance[d.genre]) notes.push(`🎯 ${genre.name} fans like about ${Math.round(genre.designTarget * 100)}% design, ${100 - Math.round(genre.designTarget * 100)}% tech.`);
  if (platformId) {
    const platform = platformById(platformId);
    const pf = platformFit(state, platform, d.genre);
    if (pf > 1.05) notes.push(`🎮 ${platform.name} owners love ${genre.name} games.`);
    else if (pf < 0.95) notes.push(`🎮 ${genre.name} games are a hard sell on ${platform.name}.`);
  }
  return `
    <div class="reception ${r.cls} mt">
      <div class="face">${r.face}</div>
      <div class="grow">
        <b>${r.title}</b>
        <div class="meter" aria-label="Combination rating ${FIT_LABELS[fit]}">${FIT_LABELS.map((_, i) => `<i class="${i <= fit ? 'on' : ''}"></i>`).join('')}<span>${FIT_LABELS[fit]}</span></div>
        <div class="sub">${esc(r.text(topic, genre.name))}</div>
        ${notes.length ? `<ul class="reception-notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
}

/** What the News tab says about this idea: this year's trend and rivals' recent hits. */
function newsNotes(state: GameState, genre: string, topic: string): string[] {
  const notes: string[] = [];
  const t = trendMult(state, genre, topic);
  if (t > 1) notes.push(`🔥 On trend this year: <b>+${Math.round((t - 1) * 100)}% sales</b>.`);
  const clash = rivalClash(state, genre, topic);
  if (clash) {
    const months = Math.max(1, Math.ceil((RIVAL_CLASH_WEEKS - (state.week - clash.week)) / 4));
    notes.push(`⚔️ ${esc(clash.studio)}'s hit <b>${esc(clash.name)}</b> is still fresh: <b>${Math.round((RIVAL_CLASH_MULT - 1) * 100)}% sales</b> for about ${months} more month${months > 1 ? 's' : ''}.`);
  }
  return notes;
}

/** The "New game or sequel?" picker and, for a sequel, what to expect. */
/** How many sequel candidates show before "More". */
const SEQUEL_CHIPS = 8;

function sequelPicker(state: GameState, d: GameSpec, all = false): string {
  const candidates = sequelCandidates(state);
  if (!candidates.length) return '';
  const original = d.sequelOf !== undefined ? state.released.find((g) => g.id === d.sequelOf) : undefined;
  const shown = all ? [...candidates] : candidates.filter((g, i) => i < SEQUEL_CHIPS || g.id === original?.id);
  const hidden = candidates.length - shown.length;
  const chips = [
    `<button class="chip ${original ? '' : 'on'}" data-action="pick-sequel" data-arg="none">✨ New game</button>`,
    // The best-reviewed candidates (plus the one picked), or all of them, listed in release order.
    ...shown
      .sort((a, b) => a.releaseWeek - b.releaseWeek || a.id - b.id)
      .map(
        (g) =>
          `<button class="chip ${original?.id === g.id ? 'on' : ''}" data-action="pick-sequel" data-arg="${g.id}">🔁 ${esc(g.name)}${acclaimOf(g) ? ` ${acclaimOf(g)!.icon}` : ''}${g.goty !== undefined ? ' 🏆' : ''} <small class="muted">${yearOf(g.releaseWeek)}</small> <span class="tag ${g.score >= 7.5 ? 'good' : g.score >= 5 ? 'mid' : 'bad'}">${g.score.toFixed(1)}</span></button>`,
      ),
    ...(hidden > 0 ? [`<button class="chip" data-action="more-sequels">＋ ${hidden} more</button>`] : []),
  ].join('');
  let info = '';
  if (original) {
    const pct = Math.round((sequelSalesMult(original) - 1) * 100);
    const part = seriesNumber(original) + 1;
    const notes = [
      pct > 0
        ? `<li>📈 Fans of ${esc(original.name)} will buy it: <b>+${pct}% sales</b>.</li>`
        : pct < 0
          ? `<li>📉 ${esc(original.name)} wasn't well liked: <b>${pct}% sales</b>.</li>`
          : `<li>🙂 ${esc(original.name)} was average, so no built-in audience.</li>`,
      `<li>🎯 Reviewers will compare it to the original's <b>${original.score.toFixed(1)}</b>.</li>`,
    ];
    const award = acclaimOf(original);
    const why = [award ? `a ${award.name}` : '', original.goty !== undefined ? `Game of the Year ${original.goty}` : ''].filter(Boolean).join(' and ');
    if (why) notes.unshift(`<li>${award?.icon ?? '🏆'} ${esc(original.name)} is ${why}: the sequel starts with <b>+${sequelHype(original, state.week)} hype</b>, and its fans stay excited all through development.</li>`);
    const waited = longAwaitedHype(original, state.week);
    if (waited > 0) notes.splice(1, 0, `<li>⏰ Fans have waited ${Math.floor((state.week - original.releaseWeek) / WEEKS_PER_YEAR)} years for this, so <b>+${waited}</b> of that hype comes from the long wait.</li>`);
    if (state.week - original.releaseWeek < SEQUEL_TOO_SOON_WEEKS) notes.push(`<li>⏳ ${esc(original.name)} came out less than a year ago. A rushed sequel reviews worse.</li>`);
    if (part >= 4) notes.push(beloved(original) ? `<li>❤️ Part ${part}, but fans of an award winner never tire of the series.</li>` : `<li>🥱 Part ${part} of a long series: players are starting to tire of it.</li>`);
    info = `
      <div class="sequel-card mt">
        <div class="row"><b class="grow">Part ${part} of the ${esc(seriesTitle(original))} series</b><span class="tag">${topicById(original.topic).icon} ${topicById(original.topic).name} ${genreById(original.genre).name}</span></div>
        <ul class="reception-notes">${notes.join('')}</ul>
      </div>`;
  }
  return `
    <h4>New game or sequel?</h4>
    <div class="chips">${chips}</div>
    ${info}`;
}

/**
 * A genre or topic tile for the concept step: icon over name, in an even grid so a long
 * list stays compact. `corner` (expertise level, or what's known about the combination)
 * sits top left, and 🔥 marks this year's trend top right.
 */
function pickTile(action: string, id: string, icon: string, name: string, on: boolean, hot: boolean, corner: string): string {
  return `<button class="pick-tile ${on ? 'on' : ''}" data-action="${action}" data-arg="${id}" aria-pressed="${on}" title="${esc(name)}">
    ${corner ? `<span class="pt-corner">${corner}</span>` : ''}${hot ? '<span class="pt-hot" title="Trending this year">🔥</span>' : ''}
    <span class="pt-icon">${icon}</span><span class="pt-name${name.split(/[\s-]/).some((w) => w.length > 10) ? ' long' : ''}">${esc(name)}</span>
  </button>`;
}

/** The new game wizard: genre, topic, platform, size and marketing, then the first focus. */
export const NEW_GAME_STEPS = 5;

/** The wizard's steps before the focus sheet, and what each one picks. */
const WIZARD = [{ label: 'Genre' }, { label: 'Topic' }, { label: 'Platform' }, { label: 'Budget' }];

/** Whether the player can jump to `step` with what's picked so far. */
export function newGameReachable(d: GameSpec, step: number): boolean {
  if (step <= 1) return true;
  if (!d.genre) return false;
  if (step === 2) return true;
  return !!d.topic && !!d.name.trim();
}

/** How players should take the genre + topic pair, as far as the studio knows: a short badge. */
function fitBadge(state: GameState, d: GameSpec): string {
  if (!d.genre || !d.topic) return '';
  const known = state.knowledge.combos[`${d.topic}|${d.genre}`];
  if (known === undefined) return '<span class="box-fit">❓ Untested pair</span>';
  if (known === PERFECT_FIT) return '<span class="box-fit perfect">💞 Perfect match</span>';
  return `<span class="box-fit"><i class="fit fit-${known}"></i>${FIT_LABELS[known]} match</span>`;
}

/**
 * The game box: a cover that fills in as the player picks genre, topic, platform and size,
 * with the title editable right on it. Each slot jumps back to the step that sets it.
 */
function gameBox(state: GameState, d: GameSpec, step: number): string {
  const genre = d.genre ? genreById(d.genre) : undefined;
  const topic = d.topic ? topicById(d.topic) : undefined;
  const platform = step > 3 || (step === 3 && d.platform) ? platformById(d.platform) : undefined;
  const original = d.sequelOf !== undefined ? state.released.find((g) => g.id === d.sequelOf) : undefined;
  const slot = (n: number, filled: string | undefined, empty: string) =>
    `<button class="box-slot ${filled ? 'filled' : ''} ${step === n ? 'here' : ''}" data-action="ng-goto" data-arg="${n}" ${newGameReachable(d, n) ? '' : 'disabled'}>${filled ?? empty}</button>`;
  return `
    <div class="game-box">
      <div class="box-art">
        ${coverArt({ ...d, platform: platform ? d.platform : '', series: original ? seriesNumber(original) + 1 : 1 }, 'md')}
        ${genre ? '<button class="box-reroll" data-action="reroll-cover" aria-label="Draw another cover">🎨</button>' : ''}
      </div>
      <div class="box-info">
        <div class="box-title">
          <input class="box-name" data-bind="name" maxlength="32" value="${esc(d.name)}" placeholder="${genre ? 'Name your game' : 'Untitled game'}" autocomplete="off" aria-label="Game title" ${genre ? '' : 'disabled'} />
          <button class="box-dice" data-action="random-name" aria-label="Suggest another title" ${genre ? '' : 'disabled'}>🎲</button>
        </div>
        ${fitBadge(state, d)}
        <div class="box-slots">
          ${slot(1, genre && `${genre.icon} ${genre.name}`, 'Genre')}
          ${slot(2, topic && `${topic.icon} ${esc(topic.name)}`, 'Topic')}
          ${slot(3, platform && `${platform.icon} ${esc(platform.name)}`, 'Platform')}
          ${slot(4, step > 3 ? `📦 ${sizeById(d.size).name}` : undefined, 'Size')}
        </div>
      </div>
    </div>`;
}

/** The step tabs: done steps get a tick, and any step you can reach is a button. */
function wizardTabs(d: GameSpec, step: number): string {
  return `<nav class="wz-tabs" aria-label="Steps">${WIZARD.map((w, i) => {
    const n = i + 1;
    const state = n === step ? 'here' : n < step ? 'done' : '';
    return `<button class="wz-tab ${state}" data-action="ng-goto" data-arg="${n}" ${newGameReachable(d, n) ? '' : 'disabled'} ${n === step ? 'aria-current="step"' : ''}><span class="wz-num">${n < step ? '✓' : n}</span>${w.label}</button>`;
  }).join('')}</nav>`;
}

export function newGameStep(state: GameState, sheet: { step: number; draft: GameSpec; error?: string; allSequels?: boolean }, ads: MonetizationView = NO_ADS): string {
  const { draft: d, error, step } = sheet;
  const cost = gameCost(state, d);
  // What the studio pays itself, after any investors who backed the game.
  const backed = backingFor(state, d);
  const due = cost.total - backed;
  const body = step === 1 ? newGameGenre(state, d, sheet.allSequels) : step === 2 ? newGameTopic(state, d) : step === 3 ? newGamePlatform(state, d) : newGameScope(state, d);
  const canNext = step === 1 ? !!d.genre : step === 2 ? !!d.topic : step === 3 ? true : due <= Math.max(0, state.cash);
  const next = step < 4 ? `Next: ${WIZARD[step].label} →` : 'Next: Focus →';
  return `
    <div class="wz">
      <div class="wz-top">
        <div class="wz-head"><h3>New game</h3><button class="wz-close" data-action="close" aria-label="Cancel">✕</button></div>
        ${wizardTabs(d, step)}
        ${gameBox(state, d, step)}
      </div>
      <div class="wz-body">${body}</div>
      <div class="wz-foot">
        ${error ? `<div class="error">${esc(error)}</div>` : ''}
        ${step === 4 ? pitchOffer(state, d, ads) : ''}
        ${
          step === 4
            ? `<div class="wz-cost">${
                backed
                  ? `<span class="good">💼 Investors pay <b>${money(backed)}</b>${due > 0 ? `, you <b>${money(due)}</b>` : ''}</span>`
                  : `<span>Upfront <b>${money(cost.total)}</b></span>`
              }<span class="${due > state.cash ? 'bad' : ''}">Cash after <b>${money(state.cash - due)}</b></span></div>`
            : ''
        }
        <div class="btn-row">
          ${step === 1 ? '<button class="btn ghost" data-action="close">Cancel</button>' : '<button class="btn ghost" data-action="ng-back">← Back</button>'}
          <button class="btn" data-action="${step < 4 ? 'ng-next' : 'ng-focus'}" ${canNext ? '' : 'disabled'}>${next}</button>
        </div>
      </div>
    </div>`;
}

/**
 * The elevator pitch, on the Budget step when the studio can't pay for the game (Android only):
 * watch an ad and investors pay all its upfront costs. Styled as an ad, like every reward video.
 */
function pitchOffer(state: GameState, d: GameSpec, ads: MonetizationView): string {
  if (!ads.native) return '';
  const blocked = pitchBlocker(state, d);
  // Nothing to offer when the studio can pay (or investors already do); a cooldown is shown so the player knows why.
  if (blocked && rewardCooldown(state, 'pitch') === 0) return '';
  const why = blocked ?? videoWaiting(ads, 'pitch');
  const fee = gameCost(state, d).total;
  return `
    <div class="${adOfferClass(ads)} wz-pitch">
      <span class="emoji">🎤</span>
      <span class="grow">${ads.adFree ? '' : `${AD_BADGE} `}<b>Elevator pitch</b> <span class="tag good">${money(fee)} paid</span><br/>${
        blocked
          ? `<span class="sub warn">${esc(blocked)}</span>`
          : `<span class="sub">${ads.adFree ? 'Free for supporters:' : 'Watch an ad:'} investors pay this game's upfront costs. Every ${PITCH_COOLDOWN} weeks.</span>${why ? `<br/><span class="sub warn">${esc(why)}</span>` : ''}`
      }</span>
      ${videoButton('pitch', '', !!why, ads)}
    </div>`;
}

/** Step 1: a sequel, or a genre. */
function newGameGenre(state: GameState, d: GameSpec, allSequels = false): string {
  const sequel = d.sequelOf !== undefined;
  return `
    ${sequelPicker(state, d, allSequels)}
    ${
      sequel
        ? '<p class="sub mt">A sequel keeps the original\'s topic and genre. Give it a title on the box above.</p>'
        : `
    <h4>What kind of game?</h4>
    <div class="pick-grid">
      ${availableGenres(state)
        .map((g) => {
          const level = expertiseLevel(genreHits(state.released, g.id));
          const lv = level > 1 ? `<small class="lv">Lv ${level}</small>` : '';
          return pickTile('pick-genre', g.id, g.icon, g.name, d.genre === g.id, state.industry?.trend?.genre === g.id, lv);
        })
        .join('')}
    </div>
    <p class="sub mt">Some genres suit some topics much better than others. You pick the topic next.</p>`
    }`;
}

/** Step 2: a topic to go with the genre, and the title. */
function newGameTopic(state: GameState, d: GameSpec): string {
  const sequel = d.sequelOf !== undefined;
  return `
    ${
      sequel
        ? `<p class="sub">A sequel keeps the original's topic: <b>${topicById(d.topic).icon} ${esc(topicById(d.topic).name)}</b>.</p>`
        : `
    <h4>What's it about?</h4>
    <div class="pick-grid">
      ${state.topics
        .map((id) => {
          const t = topicById(id);
          const known = state.knowledge.combos[`${id}|${d.genre}`];
          const dot = known === PERFECT_FIT ? '<span class="perfect" title="Perfect combination">💞</span>' : known !== undefined ? `<i class="fit fit-${known}" title="${FIT_LABELS[known]}"></i>` : '';
          return pickTile('pick-topic', id, t.icon, t.name, d.topic === id, state.industry?.trend?.topic === id, dot);
        })
        .join('')}
    </div>`
    }
    ${d.topic ? receptionPreview(state, d) : '<p class="sub mt">Coloured dots show combinations you have already discovered, and 💞 a perfect one.</p>'}
`;
}

/** Step 3: where it comes out. */
function newGamePlatform(state: GameState, d: GameSpec): string {
  const year = yearFraction(marketWeek(state.week));
  return `
    <h4>Where will it come out?</h4>
    <div class="options">
      ${availablePlatforms(state)
        .map((p) => {
          const fit = platformFit(state, p, d.genre);
          const license = licenseCost(state, p);
          const owned = state.licenses.includes(p.id);
          // A game that launches after the platform is gone has nobody to sell to.
          const launch = yearFraction(marketWeek(state.week + phaseWeeks(state, d.size) * 3));
          const endTag = p.end === undefined ? '' : launch >= p.end ? '<span class="tag bad">Discontinued before launch</span>' : p.end - launch < 1 ? `<span class="tag mid">Discontinued in ${p.end}</span>` : '';
          const fitTag = fit > 1.05 ? `<span class="tag good">Loves ${genreById(d.genre).name}</span>` : fit < 0.95 ? `<span class="tag bad">Weak for ${genreById(d.genre).name}</span>` : '';
          return `
        <button class="option ${d.platform === p.id ? 'on' : ''}" data-action="pick-platform" data-arg="${p.id}">
          <span class="emoji">${p.icon}</span>
          <span class="grow">
            <b>${p.name}</b> <span class="sub">${p.kind}</span><br/>
            <span class="sub">${num(platformUsers(p, year) * 1e6)} users · ${owned ? 'Licensed' : license ? `License ${money(license)}` : 'Free dev kit'}${p.priceMult < 1 ? ' · low prices' : ''}</span>
            ${fitTag || endTag ? `<br/>${fitTag}${fitTag && endTag ? ' ' : ''}${endTag}` : ''}
          </span>
        </button>`;
        })
        .join('')}
    </div>
    ${receptionPreview(state, d, d.platform)}`;
}

/** Step 4: how big, how loud, and what it costs. */
function newGameScope(state: GameState, d: GameSpec): string {
  const cost = gameCost(state, d);
  const size = sizeById(d.size);
  const sizes = availableSizes(state);
  const marketing = availableMarketing(state);
  return `
    <h4>How big?</h4>
    <div class="options">
      ${sizes
        .map(
          (s) => `
        <button class="option ${d.size === s.id ? 'on' : ''}" data-action="pick-size" data-arg="${s.id}">
          <span class="grow"><b>${s.name}</b><br/><span class="sub">${phaseWeeks(state, s.id) * 3} weeks · ${money(sizeCost(state, s.id))} · ${s.minStaff > 1 ? `best with ${s.minStaff}+ staff` : 'solo friendly'}</span></span>
        </button>`,
        )
        .join('')}
    </div>
    ${state.staff.length < size.minStaff ? `<p class="error">Your team is small for a ${size.name.toLowerCase()} game. Quality will suffer.</p>` : ''}
    ${retirementWarning(state, phaseWeeks(state, d.size) * 3)}
    ${
      marketing.length > 1
        ? `<h4>How much marketing?</h4><div class="options">${marketing
            .map(
              (m) => `
        <button class="option ${d.marketing === m.id ? 'on' : ''}" data-action="pick-marketing" data-arg="${m.id}">
          <span class="grow"><b>${m.name}</b><br/><span class="sub">${m.cost ? `${money(marketingCost(state, m.id, d.size))} · ` : ''}${m.salesMult > 1 ? `+${Math.round((m.salesMult - 1) * 100)}% sales` : 'word of mouth only'}</span></span>
        </button>`,
            )
            .join('')}</div>`
        : ''
    }
    ${enginePicker(state, d)}
    <h4>Budget</h4>
    <div class="summary">
      ${cost.license ? `<div class="line"><span>Dev kit license</span><span>${money(cost.license)}</span></div>` : ''}
      ${cost.size ? `<div class="line"><span>Production budget</span><span>${money(cost.size)}</span></div>` : ''}
      ${cost.marketing ? `<div class="line"><span>Marketing</span><span>${money(cost.marketing)}</span></div>` : ''}
      ${backingFor(state, d) ? `<div class="line good"><span>💼 Paid by investors</span><span>−${money(backingFor(state, d))}</span></div>` : ''}
    </div>`;
}

/** Which custom engine the game is made with: the studio's engines, best first, or none at all. */
function enginePicker(state: GameState, d: GameSpec): string {
  const engines = [...(state.engines ?? [])].reverse();
  if (!engines.length) {
    return featuresNotBuilt(state).length
      ? '<h4>Engine</h4><p class="sub">No custom engine yet: this game is made with basic tools. Build one from ⚙️ Engines when the studio is free for more tech points.</p>'
      : '';
  }
  const best = bestEngine(state);
  const row = (id: number | undefined, name: string, sub: string, tag: string) => `
        <button class="option ${d.engine === id ? 'on' : ''}" data-action="pick-engine" data-arg="${id ?? ''}">
          <span class="emoji">${id === undefined ? '🧰' : '⚙️'}</span>
          <span class="grow"><b>${esc(name)}</b> ${tag}<br/><span class="sub">${sub}</span></span>
        </button>`;
  return `
    <h4>Which engine?</h4>
    <div class="options">
      ${engines
        .map((e) => row(e.id, e.name, `${engineTechLabel(e.features)} · ${e.features.map((f) => featureById(f).icon).join(' ')}`, e === best ? '<span class="tag good">Best</span>' : ''))
        .join('')}
      ${row(undefined, 'No engine', 'Basic tools · no tech bonus', '')}
    </div>`;
}

function importanceTag(state: GameState, genre: string, areaIndex: number): string {
  const known = state.knowledge.areas[genre]?.[areaIndex];
  if (!known) return '<span class="tag">?</span>';
  const imp = genreById(genre).importance[areaIndex];
  if (imp > 1) return '<span class="tag good">▲ Important</span>';
  if (imp < 1) return '<span class="tag bad">▼ Minor</span>';
  return '<span class="tag mid">● Standard</span>';
}

/** `engineId`: the engine of a game that hasn't started yet (default: the one in development's). */
export function focusLean(state: GameState, phase: number, values: number[], engineId?: number): { design: number; tech: number } {
  let design = 0;
  let tech = 0;
  for (const s of state.staff) {
    for (const a of staffWeeklyPoints(state, s, phase, values, engineId)) {
      design += a.design;
      tech += a.tech;
    }
  }
  return { design, tech };
}

function focusSheet(state: GameState, sheet: Extract<Sheet, { kind: 'focus' }>): string {
  const proj = sheet.spec ?? (state.activity?.kind === 'game' ? state.activity : null);
  if (!proj) return '';
  const genre = genreById(proj.genre);
  const phase = PHASES[sheet.phase];
  const shares = normalizeFocus(sheet.values);
  const lean = focusLean(state, sheet.phase, sheet.values, sheet.spec?.engine);
  const dPct = Math.round((lean.design / (lean.design + lean.tech || 1)) * 100);
  const balanceKnown = state.knowledge.balance[proj.genre];
  return `
    <h3>Phase ${sheet.phase + 1} of 3: ${phase.name}</h3>
    ${sheet.spec ? `<div class="ng-steps" aria-hidden="true">${'<span class="done"></span>'.repeat(NEW_GAME_STEPS)}</div>` : ''}
    <p class="muted">${esc(proj.name)} · ${topicById(proj.topic).name} ${genre.name}${sheet.spec ? ` · Step ${NEW_GAME_STEPS} of ${NEW_GAME_STEPS}` : ''}</p>
    <p class="sub">Drag the sliders to decide where your team spends its time in this phase.</p>
    ${phase.areas
      .map(
        (a, i) => `
      <div class="slider">
        <div class="slider-head"><span><b>${a.name}</b> ${importanceTag(state, proj.genre, sheet.phase * 3 + i)}</span><b data-share="${i}">${Math.round(shares[i] * 100)}%</b></div>
        <input type="range" min="0" max="100" step="1" value="${sheet.values[i]}" data-focus="${i}" aria-label="${a.name} focus" />
      </div>`,
      )
      .join('')}
    <div class="summary">
      <div class="line"><span style="color:var(--design)">Design <b data-lean="d">${dPct}%</b></span><span style="color:var(--tech)">Tech <b data-lean="t">${100 - dPct}%</b></span></div>
      <div class="lean"><i class="d" data-lean-bar="d" style="width:${dPct}%"></i><i class="t" style="flex:1"></i></div>
      <div class="sub">${
        balanceKnown
          ? `${genre.name} fans like about <b>${Math.round(genre.designTarget * 100)}% design</b> overall.`
          : `Release a ${genre.name} game to learn its ideal design/tech balance.`
      }</div>
    </div>
    ${sheet.error ? `<div class="error">${esc(sheet.error)}</div>` : ''}
    <div class="btn-row">
      ${sheet.spec ? '<button class="btn ghost" data-action="focus-back">← Back</button>' : ''}
      <button class="btn" data-action="focus-go">${sheet.spec ? 'Start development' : 'Continue'}</button>
    </div>`;
}

function devComplete(state: GameState): string {
  const p = state.activity;
  if (!p || p.kind !== 'game') return '';
  const bugs = Math.round(p.bugs);
  const buggy = tooBuggy(p);
  // With bugs left, the big button keeps polishing; releasing is the smaller, clearly worded one.
  const buttons = bugs > 0
    ? `<button class="btn big" data-action="polish-start">🧹 Keep polishing</button>
      <button class="btn ghost release-anyway" data-action="release">🚀 Release with ${bugs} bug${bugs === 1 ? '' : 's'}</button>`
    : '<button class="btn big" data-action="release">🚀 Release now</button>';
  return `
    <div class="big-emoji">🎉</div>
    <h3 class="center">${esc(p.name)} is feature complete!</h3>
    <div class="counters">
      <div class="counter c-design"><b>${Math.round(p.design)}</b><small>Design</small></div>
      <div class="counter c-tech"><b>${Math.round(p.tech)}</b><small>Tech</small></div>
      <div class="counter c-bugs"><b>${Math.round(p.bugs)}</b><small>Bugs</small></div>
    </div>
    <p class="muted">${
      buggy
        ? 'There are still quite a few bugs. Reviewers will notice. Polishing for a few weeks will help.'
        : 'The game is in decent shape. You can release now or polish it a bit more.'
    }</p>
    <p class="muted">${esc(balanceAdvice(p))}</p>
    <h4>Keep polishing</h4>
    ${polishPicker(p)}
    <div class="btn-col">
      ${buttons}
    </div>`;
}


/** How the design/tech split compares to what the genre's players like. */
function balanceAdvice(p: GameProject): string {
  const genre = genreById(p.genre);
  const total = p.design + p.tech;
  const share = total ? Math.round((p.design / total) * 100) : 50;
  const target = Math.round(genre.designTarget * 100);
  if (Math.abs(share - target) <= 5) return `The design/tech balance (${share}% design) suits ${genre.name} players.`;
  const more = share < target ? 'design' : 'tech';
  return `${genre.name} players like about ${target}% design; this game is ${share}%. Polishing ${more} or reworking the game would help.`;
}

function review(state: GameState, report: ReleaseReport, shown: number, ads: MonetizationView): string {
  const g = report.game;
  const done = shown >= g.reviews.length;
  return `
    <div class="cover-hero">
      ${coverArt(g, 'md')}
      <div class="grow">
        <h3>Reviews are in!</h3>
        <p class="muted">${esc(g.name)} · ${topicById(g.topic).name} ${genreById(g.genre).name} · ${platformById(g.platform).name}</p>
      </div>
    </div>
    <div class="reviews">
      ${g.reviews
        .map(
          (r, i) => `
        <div class="review">
          <div class="outlet">${OUTLETS[i]}</div>
          ${i < shown ? `<div class="num" style="color:${r >= 8 ? 'var(--good)' : r >= 5 ? '#ffe07d' : 'var(--bad)'}">${r}</div><div class="quote">“${esc(reviewQuote(g, i))}”</div>` : '<div class="num pending">?</div>'}
        </div>`,
        )
        .join('')}
    </div>
    ${
      done
        ? `
      <div class="summary center">
        <div class="sub">Average score</div>
        <div class="score ${scoreClass(g.score)}" style="margin:6px auto;width:64px;height:64px;font-size:24px" data-countup="${g.score.toFixed(1)}">${g.score.toFixed(1)}</div>
        ${acclaimOf(g) ? `<div class="mt-s">${acclaimTag(g).trim()}</div>` : ''}
        <div class="sub">+${report.rpEarned} RP · your team gained experience</div>
      </div>
      <h4>What we learned</h4>
      <ul class="insights">${report.insights.map((i) => `<li class="${i.kind}">${esc(i.text)}</li>`).join('')}</ul>
      ${pressTourOffer(state, g.id, ads)}
      <div class="btn-row">${shareButton(g)}<button class="btn big" data-action="close">Continue</button></div>`
        : '<div class="btn-row"><button class="btn ghost" data-action="skip-reviews">Skip</button></div>'
    }`;
}

function gameDetail(state: GameState, id: number, ads: MonetizationView = NO_ADS): string {
  const g = state.released.find((x) => x.id === id);
  if (!g) return '';
  const prequel = g.sequelOf !== undefined ? state.released.find((x) => x.id === g.sequelOf) : undefined;
  const next = state.released.find((x) => x.sequelOf === g.id);
  const selling = onSale(g);
  const vd = verdict(g);
  const mult = returnMultiple(g);
  const p = profit(g);
  const pay = paybackWeek(g);
  const rank = revenueRank(state.released, g);
  const multText = !isFinite(mult) ? '' : mult >= 1 ? `${mult.toFixed(1)}× its cost` : `${Math.round(mult * 100)}% of its cost back`;
  const payText = pay !== null ? `Paid for itself in week ${pay} on sale.` : g.weekly?.revenue.length ? (selling ? "Hasn't paid for itself yet." : 'Never paid for itself.') : '';
  return `
    <div class="cover-hero">
      ${coverArt(g, 'lg')}
      <div class="grow">
        <h3>${esc(g.name)}</h3>
        ${acclaimTag(g) ? `<p>${acclaimTag(g).trim()}</p>` : ''}
        ${prequel || next ? `<p class="sub">${prequel ? `Part ${seriesNumber(g)} · sequel to <b>${esc(prequel.name)}</b> (${prequel.score.toFixed(1)})` : 'Part 1'}${next ? ` · followed by <b>${esc(next.name)}</b> (${next.score.toFixed(1)})` : ''}</p>` : ''}
        <p class="muted">${topicById(g.topic).name} ${genreById(g.genre).name} · ${platformById(g.platform).name} · ${sizeById(g.size).name} · ${formatShortDate(g.releaseWeek)}${engineById(state, g.engine) ? ` · ⚙️ ${esc(engineById(state, g.engine)!.name)}` : ''}</p>
      </div>
    </div>
    <div class="verdict v-${vd.id} mt">
      <span class="emoji">${vd.icon}</span>
      <div class="grow"><b>${vd.label}${selling ? ' so far' : ''}</b><div class="sub">${selling ? 'On track to make' : 'Made'} ${multText}${rank <= 3 && state.released.length > 1 ? ` · your #${rank} best seller` : ` · #${rank} of ${state.released.length} by revenue`}</div></div>
    </div>
    <div class="stats kpis mt">
      <div class="stat"><small>Revenue</small><b>${money(g.revenue)}</b></div>
      <div class="stat"><small>${p >= 0 ? 'Profit' : 'Loss'}</small><b>${p >= 0 ? '▲ ' : '▼ '}${money(Math.abs(p))}</b></div>
      <div class="stat"><small>Copies</small><b>${num(g.unitsSold)}</b></div>
      <div class="stat"><small>Score</small><b>${g.score.toFixed(1)}</b></div>
    </div>
    ${selling ? `<p class="sub mt-s">Still selling: week ${g.weeksOnMarket} of ${SALES_WEEKS}.</p>` : ''}
    ${selling ? pressTourOffer(state, g.id, ads) : ''}
    <h4>Money made vs cost</h4>
    ${moneyChart(g)}
    ${payText ? `<p class="sub">${payText}</p>` : ''}
    ${g.weekly?.units.length ? `<h4>Copies sold per week</h4>${weeklyChart(g)}` : ''}
    ${g.spend ? `<h4>Where the money went · ${money(totalCost(g))}</h4>${spendBar(g)}` : ''}
    <h4>Reviews</h4>
    <div class="reviews">
      ${g.reviews.map((r, i) => `<div class="review"><div class="outlet">${OUTLETS[i]}</div><div class="num" style="animation:none">${r}</div><div class="quote">“${esc(reviewQuote(g, i))}”</div></div>`).join('')}
    </div>
    <div class="summary">
      ${g.spend ? '' : `<div class="line"><span>Upfront cost</span><span>${money(g.cost)}</span></div>`}
      <div class="line"><span>Fans gained</span><span>${num(g.fansGained)}</span></div>
      <div class="line"><span>Design / Tech / Bugs</span><span>${g.design} / ${g.tech} / ${g.bugs}</span></div>
      <div class="line"><span>Development time</span><span>${g.devWeeks} weeks</span></div>
    </div>
    <div class="btn-row">${shareButton(g)}<button class="btn ghost" data-action="close">Close</button></div>`;
}

/** Share a GOTY winner or a well-reviewed game: the picture and the store link go to the share sheet. */
export function shareButton(g: ReleasedGame): string {
  return canShareGame(g) ? `<button class="btn share-btn" data-action="share-game" data-arg="${g.id}" aria-label="Share ${esc(g.name)}">📤 Share</button>` : '';
}

function menu(state: GameState | null, saved: boolean | undefined, ads: MonetizationView, unlocked: Record<string, Unlock>): string {
  // Ads and purchases only exist in the Android app.
  const shop = ads.native
    ? `
      ${
        ads.adFree
          ? '<div class="option"><span class="emoji">💖</span><span class="grow"><b>Ads removed</b><br/><span class="sub">Thanks for supporting the game! Rewards are yours without watching an ad.</span></span></div>'
          : removeAdsRow(ads)
      }
      ${supporterRow(ads)}
      <button class="option" data-action="restore-purchases"><span class="emoji">♻️</span><span class="grow"><b>Restore purchases</b><br/><span class="sub">Bought "Remove ads" or the Supporter Pack on another phone? Get it back here.</span></span></button>
      ${ads.privacyOptions ? '<button class="option" data-action="privacy-options"><span class="emoji">🔒</span><span class="grow"><b>Privacy options</b><br/><span class="sub">Change your ad consent choices.</span></span></button>' : ''}`
    : '';
  return `
    <h3>Menu</h3>
    <div class="options mt">
      <button class="option" data-action="help"><span class="emoji">📖</span><span class="grow"><b>How to play</b></span></button>
      <button class="option" data-action="achievements"><span class="emoji">🏆</span><span class="grow"><b>Achievements</b><br/><span class="sub">${unlockedCount(unlocked)} of ${ACHIEVEMENTS.length} unlocked</span></span></button>
      <button class="option" data-action="cycle-theme"><span class="emoji">🌗</span><span class="grow"><b>Theme: ${themeLabel()}</b><br/><span class="sub">Tap to switch between Auto, Light and Dark. Auto follows your phone.</span></span></button>
      <button class="option" data-action="save"><span class="emoji">💾</span><span class="grow"><b>Save game</b>${saved ? ' <span class="tag good">Saved!</span>' : '<br/><span class="sub">The game also saves automatically every month.</span>'}</span></button>
      ${shop}
      ${
        state?.endless && !state.over
          ? `<button class="option" data-action="ask-retire"><span class="emoji">🏁</span><span class="grow"><b>Retire the studio</b><br/><span class="sub">End the career here and see how it did against the records. New records are also saved every New Year.</span></span></button>`
          : ''
      }
      <button class="option" data-action="ask-reset"><span class="emoji">🔄</span><span class="grow"><b>Start over</b><br/><span class="sub">Delete this save and found a new studio.</span></span></button>
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>`;
}

function unlockedCount(unlocked: Record<string, Unlock>): number {
  return ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
}

function achievements(unlocked: Record<string, Unlock>, play: PlayGamesView): string {
  const done = unlockedCount(unlocked);
  const rows = ACHIEVEMENTS.map((a) => {
    const u = unlocked[a.id];
    const when = u ? `<br/><span class="sub">Unlocked ${yearOf(u.week)} · ${esc(u.studio)}</span>` : '';
    return `
      <div class="option achievement${u ? '' : ' locked'}">
        <span class="emoji">${u ? a.icon : '🔒'}</span>
        <span class="grow"><b>${esc(a.name)}</b><br/><span class="sub">${esc(a.desc)}</span>${when}</span>
        ${u ? '<span class="tag good">✓</span>' : ''}
      </div>`;
  }).join('');
  return `
    <h3>Achievements</h3>
    <p class="muted">${done} of ${ACHIEVEMENTS.length} unlocked. They stay on this device when you start over.</p>
    ${
      play.available
        ? `<div class="options mt"><button class="option" data-action="play-achievements"><span class="emoji">🎮</span><span class="grow"><b>Google Play Games</b><br/><span class="sub">${play.signedIn ? 'Your achievements are also on your Play Games profile.' : 'Sign in to collect your achievements on your Play Games profile too.'}</span></span></button></div>`
        : ''
    }
    <div class="bar mt"><i style="width:${Math.round((done / ACHIEVEMENTS.length) * 100)}%"></i></div>
    <div class="options mt">${rows}</div>
    <div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>`;
}

function goalsSheet(state: GameState): string {
  const gs = state.goals;
  const wait = swapCooldown(state);
  const rows = (gs?.active ?? [])
    .map((g) => {
      const p = goalProgress(state, g);
      const pct = p.target ? Math.min(100, (p.value / p.target) * 100) : 0;
      const counted = p.target > 1 ? `<span class="sub">${goalAmount(g, p.value)} / ${goalAmount(g, p.target)}</span>` : '';
      const left = Math.max(0, g.until - state.week);
      const months = Math.max(1, Math.ceil(left / WEEKS_PER_MONTH));
      const time = left < WEEKS_PER_MONTH * 3 ? `<span class="tag bad">${months} mo left</span>` : `<span class="sub">${months} months left</span>`;
      return `
      <div class="option goal">
        <span class="emoji">${goalIcon(g)}</span>
        <span class="grow">
          <b>${esc(goalText(g))}</b>
          <span class="goal-meta"><span class="tag good">${esc(rewardText(g.reward))}</span>${time}</span>
          ${p.target > 1 ? `<span class="bar goal-bar"><i style="width:${pct}%"></i></span>${counted}` : ''}
        </span>
        <button class="btn small ghost goal-swap" data-action="goal-swap" data-arg="${g.id}" ${wait ? 'disabled' : ''} aria-label="Swap this goal" title="Swap for a different goal">↻</button>
      </div>`;
    })
    .join('');
  const done = gs?.done ?? 0;
  return `
    <h3>🎯 Studio goals</h3>
    <p class="muted">Finish a goal to collect its reward, and a new one takes its place. Only what you do after a goal is set counts.</p>
    <div class="options mt">${rows || '<p class="muted center">Release your first game to get goals.</p>'}</div>
    <p class="muted mt goal-foot">${wait ? `You can swap a goal for another one in ${wait} week${wait === 1 ? '' : 's'}.` : 'Not keen on one? Tap ↻ to swap it (once every six months).'}${done ? ` Goals done: <b>${done}</b>.` : ''}</p>
    <div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>`;
}

/** A goal's numbers in its own unit: money for cash goals, plain numbers otherwise. */
function goalAmount(g: Goal, v: number): string {
  return g.kind === 'cash' ? money(v) : num(v);
}

function contracts(state: GameState): string {
  return `
    <h3>Contract work</h3>
    <p class="muted">Quick jobs that pay the bills and earn research points.</p>
    <div class="options mt">
      ${
        state.contractOffers
          .map(
            (o) => `
        <div class="option contract">
          <span class="emoji">📝</span>
          <span class="grow"><b>${esc(o.title)}</b><br/><span class="sub">${o.weeks} weeks · ${money(o.pay)} · +${o.rp} RP</span></span>
          <button class="btn small" data-action="contract" data-arg="${o.id}">Take</button>
        </div>`,
          )
          .join('') || '<p class="muted center">No offers right now. New ones arrive every month.</p>'
      }
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>`;
}

/** The studio's custom engines, and the builder for a new one from the researched features. */
function enginesSheet(state: GameState, sheet: Extract<Sheet, { kind: 'engines' }>): string {
  const engines = [...(state.engines ?? [])].reverse();
  const best = bestEngine(state);
  const owned = engines.length
    ? engines
        .map(
          (e) => `
      <div class="list-item engine-row">
        <div class="emoji">⚙️</div>
        <div class="grow">
          <div class="name">${esc(e.name)} ${e === best ? '<span class="tag good">Best</span>' : ''}</div>
          <div class="sub">${engineTechLabel(e.features)} · built ${formatShortDate(e.builtWeek)}</div>
          <div class="engine-chips">${e.features.map((id) => `<span class="tag">${featureById(id).icon} ${esc(featureById(id).name)}</span>`).join('')}</div>
        </div>
      </div>`,
        )
        .join('')
    : '<div class="empty">No engines yet. Until you build one, games are made with basic tools and get no tech bonus.</div>';
  const picked = sheet.features;
  const features = ENGINE_FEATURES.map((f) => {
    const researched = state.researched.includes(f.id);
    const on = picked.includes(f.id);
    const isNew = researched && !engines.some((e) => e.features.includes(f.id));
    return `
        <button class="option feature ${on ? 'on' : ''}" data-action="pick-feature" data-arg="${f.id}" ${researched ? '' : 'disabled'} aria-pressed="${on}">
          <span class="emoji">${f.icon ?? '⚙️'}</span>
          <span class="grow"><b>${esc(f.name)}</b> ${isNew ? '<span class="tag good">New</span>' : ''}<br/><span class="sub">${researched ? `+${Math.round((f.engineTech ?? 0) * 100)}% tech points` : 'Research it first'}</span></span>
          <span class="check" aria-hidden="true">${on ? '✓' : ''}</span>
        </button>`;
  }).join('');
  const n = picked.length;
  const cost = engineCost(state, n);
  const weeks = engineWeeks(state, n);
  const blocker = engineBlocker(state, sheet.name, picked);
  const busy = state.activity ? '<p class="sub warn">Your team is busy. Engines are built between games, like a game of their own.</p>' : '';
  return `
    <h3>Engines</h3>
    <p class="muted">Research unlocks engine features. Build them into an engine of your own, then pick it when you start a game: its features add tech points to everything the team makes with it.</p>
    <h4>Your engines</h4>
    <div class="list">${owned}</div>
    <h4>Build a new engine</h4>
    <div class="engine-name">
      <input class="box-name" data-bind="engine-name" maxlength="32" value="${esc(sheet.name)}" placeholder="Name your engine" autocomplete="off" aria-label="Engine name" />
      <button class="box-dice" data-action="engine-random-name" aria-label="Suggest another name">🎲</button>
    </div>
    <div class="options mt-s">${features}</div>
    <div class="summary">
      <div class="line"><span>Tech bonus</span><span><b>${n ? engineTechLabel(picked) : '–'}</b></span></div>
      <div class="line"><span>Development</span><span>${n ? `${weeks} weeks with your team of ${state.staff.length}` : '–'}</span></div>
      <div class="line"><span>Cost</span><span class="${n && cost > state.cash ? 'bad' : ''}">${n ? money(cost) : '–'}</span></div>
    </div>
    <p class="sub">The whole team works on the engine, and earns research points while it does, but there's nothing to sell until the next game. Every feature adds time and cost.</p>
    ${busy}
    ${sheet.error ? `<div class="error">${esc(sheet.error)}</div>` : ''}
    <div class="btn-row">
      <button class="btn ghost" data-action="close">Close</button>
      <button class="btn" data-action="engine-start" ${blocker ? 'disabled' : ''}>⚙️ Build engine</button>
    </div>`;
}

function storeRow(state: GameState, item: StoreItem): string {
  const blocked = storeBlocker(state, item.id);
  const owned = item.kind === 'upgrade' && hasUpgrade(state, item.id);
  const left = item.kind === 'boost' ? boostWeeks(state, item.id) : 0;
  const status = owned
    ? '<span class="tag good">Owned</span>'
    : left
      ? `<span class="tag good">Active · ${left} week${left === 1 ? '' : 's'} left</span>`
      : item.kind === 'boost'
        ? `<span class="tag">${item.weeks} game weeks</span>`
        : '';
  const label = owned ? 'Owned' : `${left ? 'Extend' : 'Buy'} · ${money(storePrice(state, item.id))}`;
  return `
    <div class="option store-item">
      <span class="emoji">${item.icon}</span>
      <span class="grow"><b>${item.name}</b> ${status}<br/><span class="sub">${item.desc}</span>${
        blocked && !owned ? `<br/><span class="sub warn">${blocked}</span>` : ''
      }</span>
      <button class="btn small" data-action="buy" data-arg="${item.id}" ${blocked ? 'disabled' : ''}>${label}</button>
    </div>`;
}

function ventureRow(state: GameState, v: Venture): string {
  const owned = hasVenture(state, v.id);
  const blocked = owned ? null : ventureBlocker(state, v.id);
  return `
    <div class="option store-item">
      <span class="emoji">${v.icon}</span>
      <span class="grow"><b>${v.name}</b> ${owned ? '<span class="tag good">Owned</span>' : ''}<br/><span class="sub">${v.desc}</span>${
        blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''
      }</span>
      <button class="btn small" data-action="venture" data-arg="${v.id}" ${blocked || owned ? 'disabled' : ''}>${owned ? 'Owned' : `Buy · ${money(venturePrice(state, v.id))}`}</button>
    </div>`;
}

/** Rival studios: the ones you can buy, then the ones you own. */
function acquisitions(state: GameState): string {
  const forSale = acquirableRivals(state);
  const owned = RIVALS.filter((r) => state.acquired?.includes(r.name));
  const rows = forSale.map((r) => {
    const blocked = acquireBlocker(state, r.name);
    return `
    <div class="option store-item">
      <span class="emoji">🏢</span>
      <span class="grow"><b>${esc(r.name)}</b> <span class="tag">Reviews ~${r.quality.toFixed(1)}</span><br/><span class="sub">Stops competing with you. +${num(acquisitionFans(state, r.name))} fans, and their star developer asks to join.</span>${
        blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''
      }</span>
      <button class="btn small" data-action="acquire" data-arg="${esc(r.name)}" ${blocked ? 'disabled' : ''}>Buy · ${money(acquisitionPrice(state, r.name))}</button>
    </div>`;
  });
  const ownedRow = owned.length
    ? `<div class="option store-item"><span class="emoji">🤝</span><span class="grow"><b>Yours</b><br/><span class="sub">${owned.map((r) => esc(r.name)).join(', ')}</span></span></div>`
    : '';
  return rows.join('') + ownedRow || '<p class="muted center">No studios are open for business right now.</p>';
}

/** The "AD" label on everything that plays an advertisement (Families policy: ads must be clearly labelled). */
export const AD_BADGE = '<span class="ad-badge" aria-label="Advertisement">AD</span>';
/** The label on everything that costs real money through Google Play. */
export const IAP_BADGE = '<span class="iap-badge">In-app purchase</span>';

/** Row classes for a reward: styled as an ad unless the player bought a pack and no ad plays. */
export function adOfferClass(ads: MonetizationView): string {
  return ads.adFree ? 'option store-item' : 'option store-item ad-offer';
}

/** A reward for watching an optional video ad, with what it gives now or why not. */
function rewardRow(state: GameState, r: Reward, ads: MonetizationView): string {
  const blocked = rewardBlocker(state, r.id) ?? videoWaiting(ads, r.id);
  return `
    <div class="${adOfferClass(ads)}">
      <span class="emoji">${r.icon}</span>
      <span class="grow">${ads.adFree ? '' : `${AD_BADGE} `}<b>${r.name}</b> <span class="tag good">${esc(rewardAmount(state, r.id))}</span><br/><span class="sub">${r.desc}</span>${
        blocked ? `<br/><span class="sub warn">${esc(blocked)}</span>` : ''
      }</span>
      ${videoButton('ad-reward', r.id, !!blocked, ads)}
    </div>`;
}

/** The button that earns a reward: a video ad for most players, a plain claim for those who bought a pack. */
export function videoButton(action: string, arg: string, disabled: boolean, ads: MonetizationView): string {
  return ads.adFree
    ? `<button class="btn small" data-action="${action}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>🎁 Claim</button>`
    : `<button class="btn small ad-btn" data-action="${action}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>▶ Watch ad</button>`;
}

/** Why a reward button is greyed out while the ad itself isn't ready, or null. */
export function videoWaiting(ads: MonetizationView, placement: RewardPlacement): string | null {
  return ads.busy ? 'Just a moment…' : !ads.rewardedReady[placement] ? 'Loading an ad…' : null;
}

/** After a release (and on the game's page while it sells): one free press tour for more sales. */
function pressTourOffer(state: GameState, gameId: number, ads: MonetizationView): string {
  if (!ads.native || pressTourBlocker(state, gameId)) return '';
  const copies = pressTourCopies(state, gameId);
  if (copies <= 0) return '';
  const waiting = videoWaiting(ads, 'pressTour');
  return `
    <div class="options mt-s"><div class="${adOfferClass(ads)}">
      <span class="emoji">🎤</span>
      <span class="grow">${ads.adFree ? '' : `${AD_BADGE} `}<b>Press tour</b> <span class="tag good">+${Math.round(PRESS_TOUR_BOOST * 100)}% sales</span><br/><span class="sub">${ads.adFree ? 'On the house for supporters' : 'Watch an ad'} and the team tours the magazines: about ${num(copies)} more copies to sell. Once per game.</span>${
        waiting ? `<br/><span class="sub warn">${waiting}</span>` : ''
      }</span>
      ${videoButton('press-tour', String(gameId), !!waiting, ads)}
    </div></div>`;
}

function removeAdsRow(ads: MonetizationView): string {
  return `<button class="option iap-offer" data-action="remove-ads" ${ads.busy ? 'disabled' : ''}><span class="emoji">🚫</span><span class="grow">${IAP_BADGE}<br/><b>Remove ads${ads.removeAdsPrice ? ` · ${esc(ads.removeAdsPrice)}` : ''}</b><br/><span class="sub">One-time purchase with real money through Google Play. No more full-screen ads, and rewards without watching an ad.</span></span></button>`;
}

/** The Supporter Pack, once Google Play has a price for it (so it stays hidden until it's set up). */
function supporterRow(ads: MonetizationView): string {
  if (ads.supporter) return '<div class="option"><span class="emoji">🌟</span><span class="grow"><b>Supporter</b><br/><span class="sub">Thank you! Your exclusive decorations are in the Decorate sheet.</span></span></div>';
  if (!ads.supporterPrice) return '';
  const names = SUPPORTER_DECOR.map((d) => `${d.icon} ${d.name}`).join(' and ');
  return `<button class="option iap-offer" data-action="buy-supporter" ${ads.busy ? 'disabled' : ''}><span class="emoji">🌟</span><span class="grow">${IAP_BADGE}<br/><b>Supporter Pack · ${esc(ads.supporterPrice)}</b><br/><span class="sub">One-time purchase with real money through Google Play. Everything in Remove ads, plus the exclusive ${names} for your studio.</span></span></button>`;
}

/** The one-time offer after a few full-screen ads. */
function supportOffer(ads: MonetizationView): string {
  return `
    <div class="big-emoji">💖</div>
    <p class="center">${IAP_BADGE}</p>
    <h3 class="center">Enjoying Game Dev Studio?</h3>
    <p class="muted center">Ads keep Game Dev Studio free. If you'd rather not see them, a one-time purchase with real money turns them off for good, and rewards come without an ad.</p>
    <div class="options mt">${removeAdsRow(ads)}${supporterRow(ads)}</div>
    <div class="btn-row"><button class="btn ghost" data-action="close">Maybe later</button></div>`;
}

function store(state: GameState, ads: MonetizationView): string {
  const boosts = STORE.filter((x) => x.kind !== 'upgrade');
  const upgrades = STORE.filter((x) => x.kind === 'upgrade');
  return `
    <h3>Store</h3>
    <p class="muted">Power-ups for your team. Boosts only count down while a game is in development.</p>
    ${ads.native ? `<h4>${ads.adFree ? 'Free for supporters' : 'Watch an ad for a reward'}</h4>${ads.adFree ? '' : '<p class="sub">Optional. Each one plays a short video advertisement.</p>'}<div class="options">${REWARDS.filter((r) => !r.notInStore).map((r) => rewardRow(state, r, ads)).join('')}</div>` : ''}
    <h4>Boosts</h4>
    <div class="options">${boosts.map((x) => storeRow(state, x)).join('')}</div>
    <h4>Studio upgrades</h4>
    <div class="options">${upgrades.map((x) => storeRow(state, x)).join('')}</div>
    <h4>Big investments</h4>
    ${state.officeLevel < VENTURE_OFFICE ? '<p class="muted">For a studio on the Campus: huge projects that help forever, and buying out rival studios.</p>' : ''}
    <div class="options">${VENTURES.map((v) => ventureRow(state, v)).join('')}</div>
    <h4>Buy a rival studio</h4>
    <div class="options">${acquisitions(state)}</div>
    <h4>Studio look</h4>
    <div class="options">
      <button class="option" data-action="decor"><span class="emoji">🎨</span><span class="grow"><b>Decorate</b><br/><span class="sub">Paint the walls and floor, and buy decorations for the office.</span></span></button>
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>`;
}

/** One row of colour swatches for the walls or the floor, with "Original" first. */
function swatches(state: GameState, surface: 'wall' | 'floor', paints: Paint[]): string {
  const current = state.decor?.[surface] ?? '';
  const price = paintPrice(state);
  const swatch = (id: string, name: string, color: string | null) => {
    const on = id === current;
    const cost = id ? price : 0;
    return `<button class="swatch${on ? ' on' : ''}${color ? '' : ' original'}" data-action="paint-${surface}" data-arg="${id}" ${on || cost > state.cash ? 'disabled' : ''} aria-label="${name}${on ? ' (current)' : ''}" title="${name}"${color ? ` style="--swatch:${color}"` : ''}></button>`;
  };
  return `<div class="swatches">${swatch('', 'Original', null)}${paints.map((p) => swatch(p.id, p.name, p.color)).join('')}</div>`;
}

function decorRow(state: GameState, item: DecorItem, ads: MonetizationView = NO_ADS): string {
  const owned = ownsDecor(state, item.id);
  const placed = isPlaced(state, item.id);
  const price = decorPrice(state, item.id);
  const blocked = !owned && price > state.cash ? 'Not enough cash.' : null;
  const status = placed ? '<span class="tag good">On show</span>' : owned ? '<span class="tag">In storage</span>' : '';
  const extra = item.id === 'trophies' && owned ? ` You have ${trophyCount(state)} so far.` : '';
  const button = owned
    ? `<button class="btn small${placed ? ' ghost' : ''}" data-action="toggle-decor" data-arg="${item.id}">${placed ? 'Put away' : 'Place'}</button>`
    : item.supporter
      ? ads.supporter
        ? `<button class="btn small" data-action="buy-decor" data-arg="${item.id}">Add · Free</button>`
        : '<span class="iap-badge">Supporter Pack only</span>'
      : `<button class="btn small" data-action="buy-decor" data-arg="${item.id}" ${blocked ? 'disabled' : ''}>Buy · ${money(price)}</button>`;
  return `
    <div class="option store-item">
      <span class="emoji">${item.icon}</span>
      <span class="grow"><b>${item.name}</b> ${status}<br/><span class="sub">${item.desc}${extra}</span>${blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''}</span>
      ${button}
    </div>`;
}

function decorSheet(state: GameState, ads: MonetizationView): string {
  const wall = WALL_PAINTS.find((p) => p.id === state.decor?.wall)?.name ?? 'Original';
  const floor = FLOOR_PAINTS.find((p) => p.id === state.decor?.floor)?.name ?? 'Original';
  return `
    <h3>Decorate</h3>
    <p class="muted">Make the studio yours. It's just for looks, and it comes with you when you move.</p>
    <h4>Walls · ${wall}</h4>
    ${swatches(state, 'wall', WALL_PAINTS)}
    <h4>Floor · ${floor}</h4>
    ${swatches(state, 'floor', FLOOR_PAINTS)}
    <p class="sub">A new colour costs ${money(paintPrice(state))}. Going back to the original is free.</p>
    <h4>Decorations</h4>
    <p class="sub">Buy once, then place or put away for free.</p>
    <div class="options">${DECOR.filter((d) => !d.supporter).map((d) => decorRow(state, d)).join('')}</div>
    ${supporterDecor(state, ads)}
    <div class="btn-row"><button class="btn ghost" data-action="store">Back to Store</button><button class="btn ghost" data-action="close">Close</button></div>`;
}

/** The Supporter Pack's decorations: free for supporters, a peek (and the offer) for everyone else in the app. */
function supporterDecor(state: GameState, ads: MonetizationView): string {
  if (!ads.native || (!ads.supporter && !ads.supporterPrice && !SUPPORTER_DECOR.some((d) => ownsDecor(state, d.id)))) return '';
  return `
    <h4>🌟 Supporter exclusives</h4>
    ${ads.supporter ? '<p class="sub">Thanks for your support! These are yours in every studio.</p>' : '<p class="sub">Not for in-game cash: these come with the Supporter Pack, a real-money purchase.</p>'}
    <div class="options">${SUPPORTER_DECOR.map((d) => decorRow(state, d, ads)).join('')}${ads.supporter ? '' : supporterRow(ads)}</div>`;
}

/** One buyable marketing option: icon, name, what it does, and a price button (or why not). */
function marketingRow(icon: string, name: string, desc: string, status: string, action: string, arg: string, price: number, blocked: string | null, done: boolean): string {
  return `
    <div class="option store-item">
      <span class="emoji">${icon}</span>
      <span class="grow"><b>${name}</b> ${status}<br/><span class="sub">${desc}</span>${blocked && !done ? `<br/><span class="sub warn">${blocked}</span>` : ''}</span>
      <button class="btn small" data-action="${action}" data-arg="${arg}" ${blocked ? 'disabled' : ''}>${done ? 'Done' : price ? money(price) : 'Free'}</button>
    </div>`;
}

function marketing(state: GameState): string {
  const parts: string[] = ['<h3>Marketing</h3>'];
  const p = state.activity;

  // Hype for the game in development.
  if (p?.kind === 'game') {
    const hype = Math.round(p.hype ?? 0);
    parts.push(`
    <h4>Build hype for ${esc(p.name)}</h4>
    <div class="hype-row big">
      <span class="hype-label">📣 Hype</span>
      <div class="hype-bar"><i style="width:${hype}%"></i></div>
      <b>${hype}</b>
    </div>
    <p class="sub">Hype grows by word of mouth while the game is shaping up well, and fades a little every week when it isn't. At launch it boosts sales and fans, but only if the reviews live up to it: a hyped flop gets a backlash.</p>
    <div class="options">${PROMOS.map((pr) => {
      const done = !!p.promos?.includes(pr.id);
      return marketingRow(pr.icon, pr.name, `${pr.desc} +${pr.hype} hype.`, done ? '<span class="tag good">Done</span>' : '', 'promo', pr.id, promoPrice(state, pr.id), promoBlocker(state, pr.id), done);
    }).join('')}</div>`);
  }

  // GameExpo.
  const weeks = weeksToExpo(state, WEEKS_PER_YEAR);
  const year = yearOf(state.week);
  const booked = state.expo?.year === year ? boothById(state.expo.booth) : null;
  let expo: string;
  const result = state.expo?.year === year ? state.expo.report : undefined;
  if (result) {
    expo = `<p class="sub">Your ${boothById(result.booth).name.toLowerCase()} won ${num(result.fansAfter - result.fansBefore)} fans${result.game ? ` and +${Math.round((result.hypeAfter ?? 0) - (result.hypeBefore ?? 0))} hype for ${esc(result.game)}` : ''}.</p>
    <div class="options"><button class="option" data-action="expo-results"><span class="emoji">🎪</span><span class="grow"><b>See what GameExpo did</b></span></button></div>`;
  } else if (booked) {
    expo = `<p class="sub">Your ${booked.name.toLowerCase()} is booked${weeks ? ` · opens in ${weeks} week${weeks === 1 ? '' : 's'}` : ''}. ${p?.kind === 'game' ? `${esc(p.name)} will be on show.` : 'Start a game before then to show it off.'}</p>`;
  } else if (weeks !== null && weeks >= 1 && weeks <= EXPO_BOOKING_WEEKS) {
    expo = `<p class="sub">Opens in ${weeks} week${weeks === 1 ? '' : 's'}. A game in development gets hype and you win fans; with nothing to show, you win fewer fans.</p>
    <div class="options">${BOOTHS.map((b) => marketingRow('🎪', b.name, `+${b.hype} hype, +${b.fans.toLocaleString('en-US')} fans.`, '', 'booth', b.id, boothPrice(state, b.id), boothBlocker(state, b.id), false)).join('')}</div>`;
  } else {
    const next = weeks === null || weeks < 1 ? year + 1 : year;
    expo = `<p class="sub">GameExpo ${next} is in June. Booking opens ${EXPO_BOOKING_WEEKS} weeks before.</p>`;
  }
  parts.push(`<h4>🎪 GameExpo ${booked || result || (weeks !== null && weeks >= 1) ? year : year + 1}</h4>${expo}`);

  // Games on sale.
  const selling = state.released.filter((g) => g.weeksOnMarket < SALES_WEEKS);
  parts.push('<h4>Games on sale</h4>');
  if (!selling.length) parts.push('<p class="sub">Nothing on sale right now.</p>');
  for (const g of selling) {
    parts.push(`<p class="sub"><b>${esc(g.name)}</b> · ${SALES_WEEKS - g.weeksOnMarket} weeks left on the charts</p>
    <div class="options">${SALES_PUSHES.map((sp) => {
      const done = !!g.pushes?.includes(sp.id);
      return marketingRow(sp.icon, sp.name, sp.desc, done ? '<span class="tag good">Done</span>' : '', 'push', `${g.id}:${sp.id}`, salesPushPrice(state, sp.id), salesPushBlocker(state, g.id, sp.id), done);
    }).join('')}</div>`);
  }
  parts.push('<div class="btn-row"><button class="btn ghost" data-action="close">Close</button></div>');
  return parts.join('');
}

/** What this year's GameExpo booth did: hype for the game on show, fans won, and what it cost. */
function expoResults(state: GameState): string {
  const r = state.expo?.report;
  if (!r) return '';
  const booth = boothById(r.booth);
  const fans = r.fansAfter - r.fansBefore;
  const hasHype = r.game !== undefined && r.hypeBefore !== undefined && r.hypeAfter !== undefined;
  const hype = hasHype ? Math.round(r.hypeAfter! - r.hypeBefore!) : 0;
  // The most hype can do at launch: with reviews of 7+ and no big ad campaign.
  const boostBefore = hasHype ? Math.round((hypeEffect(r.hypeBefore!, 10).salesMult - 1) * 100) : 0;
  const boostAfter = hasHype ? Math.round((hypeEffect(r.hypeAfter!, 10).salesMult - 1) * 100) : 0;
  const capped = hasHype && hype < booth.hype && r.hypeAfter! >= MAX_HYPE;
  const fansPct = r.fansBefore > 0 ? Math.round((fans / r.fansBefore) * 100) : null;
  return `
    <div class="big-emoji">🎪</div>
    <h3 class="center">GameExpo ${r.year}</h3>
    <p class="muted center">${booth.name}${r.game ? ` · showing <b>${esc(r.game)}</b>` : ' · nothing new to show'}</p>
    <div class="counters">
      ${hasHype ? `<div class="counter"><b>+${hype}</b><small>Hype</small></div>` : ''}
      <div class="counter"><b>+${num(fans)}</b><small>Fans</small></div>
      ${r.price !== undefined ? `<div class="counter"><b>${money(r.price)}</b><small>Cost</small></div>` : ''}
    </div>
    <div class="summary">
      ${
        hasHype
          ? `<div class="line"><span>📣 Hype for ${esc(r.game!)}</span><b>${Math.round(r.hypeBefore!)} → ${Math.round(r.hypeAfter!)}</b></div>
      <div class="line"><span>Sales boost at launch (reviews 7+)</span><b>+${boostBefore}% → +${boostAfter}%</b></div>`
          : ''
      }
      <div class="line"><span>👥 Fans</span><b>${num(r.fansBefore)} → ${num(r.fansAfter)}${fansPct !== null ? ` (+${fansPct}%)` : ''}</b></div>
    </div>
    <p class="sub">${
      hasHype
        ? `${capped ? 'Hype was already near the top, so the booth could only add part of its +' + booth.hype + '. ' : ''}Hype fades a little every week until launch unless the game is shaping up well. Great reviews turn it into extra sales and fans; a flop that was hyped up gets a backlash.`
        : `With no game in development, the booth won half the usual ${num(booth.fans)} fans. Start a game before next year's expo to build hype too.`
    } More fans means more copies sold for every game you release.</p>
    <div class="btn-row"><button class="btn big" data-action="close">Continue</button></div>`;
}

/** Millions of players, e.g. 3M or 1.1B. */
function players(millions: number): string {
  return num(millions * 1e6).replace(/\.0+(?=[MB])/, '').replace(/(\.\d)0(?=[MB])/, '$1');
}

/**
 * A new console's launch keynote: a dark stage where the hardware is revealed
 * piece by piece (tap to skip ahead), then what it means for the studio.
 */
function keynote(state: GameState, k: Keynote): string {
  // A studio that's free can start a game on it straight from the stage.
  const canMake = k.platform !== undefined && !state.activity && !state.over;
  const step = (i: number) => `style="--i:${i}"`;
  const fit = [
    k.strengths.length ? `<div class="kn-fit"><span>Made for</span>${k.strengths.map((g) => `<span class="tag good">${esc(g)}</span>`).join('')}</div>` : '',
    k.weaknesses.length ? `<div class="kn-fit"><span>Not for</span>${k.weaknesses.map((g) => `<span class="tag bad">${esc(g)}</span>`).join('')}</div>` : '',
  ].join('');
  return `
    <div class="keynote${k.own ? ' own' : ''}" data-action="keynote-skip">
      <div class="kn-lights" aria-hidden="true"></div>
      <p class="kn-eyebrow kn-in" ${step(0)}>${k.own ? `${esc(state.studioName)} keynote` : `${esc(k.maker)} presents`}<span>${k.year}</span></p>
      <div class="kn-icon kn-in" ${step(1)}>${k.icon}</div>
      <h3 class="kn-name kn-in" ${step(2)}>${esc(k.name)}</h3>
      <p class="kn-kind kn-in" ${step(2)}>The new ${esc(k.kind.toLowerCase())}</p>
      <p class="kn-tagline kn-in" ${step(3)}>“${esc(k.tagline)}”</p>
      <div class="kn-specs kn-in" ${step(4)}>
        <div class="kn-spec"><b>${players(k.launchUsers)}</b><small>Players at launch</small></div>
        <div class="kn-spec"><b>${players(k.peakUsers)}</b><small>${k.peakYear > k.year ? `Expected by ${k.peakYear}` : 'At its peak'}</small></div>
        <div class="kn-spec"><b>${k.license ? money(k.license) : 'Free'}</b><small>Dev kit</small></div>
      </div>
      <div class="kn-in" ${step(5)}>${fit}</div>
      <div class="kn-crowd kn-in" ${step(5)} aria-hidden="true"><span>👏</span><span>📸</span><span>🤩</span><span>👏</span><span>🙌</span><span>📸</span><span>👏</span></div>
      <div class="btn-row kn-in" ${step(6)}>
        ${canMake ? `<button class="btn big" data-action="keynote-make" data-arg="${esc(k.platform!)}">Make a game</button>` : ''}
        <button class="btn ${canMake ? 'ghost' : 'big'}" data-action="close">${canMake ? 'Later' : 'Back to work'}</button>
      </div>
    </div>`;
}

/**
 * Game of the Year: the same dark stage as a console keynote, with the trophy
 * revealed piece by piece (tap to skip ahead), then what the win brought.
 */
function gotyAward(state: GameState, id: number): string {
  const g = state.released.find((r) => r.id === id);
  if (!g || g.goty === undefined) return '';
  const step = (i: number) => `style="--i:${i}"`;
  return `
    <div class="keynote goty" data-action="keynote-skip">
      <div class="kn-lights" aria-hidden="true"></div>
      <p class="kn-eyebrow kn-in" ${step(0)}>Game of the Year<span>${g.goty}</span></p>
      <div class="kn-icon kn-in" ${step(1)}>${GOTY_ICON}</div>
      <h3 class="kn-name kn-in" ${step(2)}>${esc(g.name)}</h3>
      <p class="kn-kind kn-in" ${step(2)}>by ${esc(state.studioName)}</p>
      <p class="kn-tagline kn-in" ${step(3)}>“The best game of ${g.goty}.”</p>
      <div class="kn-specs kn-in" ${step(4)}>
        <div class="kn-spec"><b>${g.score.toFixed(1)}</b><small>Review score</small></div>
        <div class="kn-spec"><b>${num(g.unitsSold)}</b><small>Copies sold</small></div>
        <div class="kn-spec"><b>${num(g.fansGained)}</b><small>Fans won</small></div>
      </div>
      <div class="kn-in" ${step(5)}><div class="kn-fit"><span>${topicById(g.topic).icon}</span><span class="tag good">${esc(topicById(g.topic).name)}</span><span class="tag good">${esc(genreById(g.genre).name)}</span></div></div>
      <div class="kn-crowd kn-in" ${step(5)} aria-hidden="true"><span>👏</span><span>🍾</span><span>🥳</span><span>👏</span><span>🙌</span><span>🎊</span><span>👏</span></div>
      <div class="btn-row kn-in" ${step(6)}>
        ${shareButton(g)}
        <button class="btn big" data-action="close">Back to work</button>
      </div>
    </div>`;
}

/** The first bankruptcy in a save can be undone once with a video (Android app only). */
function bailoutOffer(state: GameState, ads: MonetizationView): string {
  if (!ads.native || !canBailout(state)) return '';
  const waiting = videoWaiting(ads, 'bailout');
  return `
    <div class="${adOfferClass(ads)}">
      <span class="emoji">🏦</span>
      <span class="grow">${ads.adFree ? '' : `${AD_BADGE} `}<b>Bailout</b> <span class="tag good">+${money(bailoutCash(state))}</span><br/><span class="sub">${ads.adFree ? 'As a supporter, no ad needed: the bank' : 'Watch an ad and the bank'} pays off your debt and gives you three months of running costs. One bailout per studio.</span>${
        waiting ? `<br/><span class="sub warn">${waiting}</span>` : ''
      }</span>
      ${videoButton('bailout', '', !!waiting, ads)}
    </div>`;
}

function gameOver(state: GameState, ads: MonetizationView, sheet: Extract<Sheet, { kind: 'gameOver' }>): string {
  const games = state.released;
  const avg = games.length ? games.reduce((a, g) => a + g.score, 0) / games.length : 0;
  const best = games.length ? games.reduce((a, g) => (g.score > a.score ? g : a)) : null;
  const bankrupt = state.over === 'bankrupt';
  const bailout = bankrupt ? bailoutOffer(state, ads) : '';
  const extra = bonusYears(state);
  const retiredText = state.endless
    ? `${esc(state.studioName)} kept going ${extra ? `${extra} year${extra === 1 ? '' : 's'} past ${LAST_YEAR}` : `past ${LAST_YEAR}`} and retires in ${formatShortDate(state.week)}.`
    : `${esc(state.studioName)} has reached ${formatShortDate(state.week)}. Time to retire.`;
  return `
    <div class="big-emoji">${bankrupt ? '💸' : '🏆'}</div>
    <h3 class="center">${bankrupt ? 'Bankrupt!' : 'A legendary career'}</h3>
    <p class="muted center">${bankrupt ? (bailout ? 'The money ran out. But the bank is willing to give you one more chance.' : 'The money ran out. Every great studio has a failure or two. Try again!') : retiredText}</p>
    ${bailout ? `<div class="options">${bailout}</div>` : ''}
    <div class="summary">
      <div class="line"><span>Games released</span><b>${games.length}</b></div>
      <div class="line"><span>Average score</span><b>${avg.toFixed(1)}</b></div>
      <div class="line"><span>Total revenue</span><b>${money(state.totalRevenue)}</b></div>
      <div class="line"><span>Fans</span><b>${num(state.fans)}</b></div>
      <div class="line"><span>Final cash</span><b>${money(state.cash)}</b></div>
      ${best ? `<div class="line"><span>Best game</span><b>${esc(best.name)} (${best.score.toFixed(1)})</b></div>` : ''}
    </div>
    ${bankrupt && !state.endless ? '' : careerRecap(state, sheet)}
    ${!bankrupt && !state.endless ? keepPlayingOffer() : ''}
    ${ads.native && !ads.adFree ? `<h4>Play the next one ad-free</h4><div class="options">${removeAdsRow(ads)}${supporterRow(ads)}</div>` : ''}
    <div class="btn-row"><button class="btn big" data-action="reset">Found a new studio</button></div>`;
}

/** After the last year: carry on with the same studio, for high scores only. */
function keepPlayingOffer(): string {
  return `
    <div class="options mt">
      <button class="option" data-action="keep-playing"><span class="emoji">🔁</span><span class="grow"><b>Keep playing for high scores</b><br/><span class="sub">Carry on with this studio past ${LAST_YEAR}. No new platforms or research arrive and the market stays as it is now: it's all about beating the records. Retire from the menu whenever you like.</span></span></button>
    </div>`;
}

/** A retired studio's title, highlights and the device's records. */
function careerRecap(state: GameState, sheet: Extract<Sheet, { kind: 'gameOver' }>): string {
  const c = careerStats(state);
  const title = careerTitle(c);
  const highlights = [
    c.masterpieces ? `<div class="line"><span>👑 Masterpieces</span><b>${c.masterpieces}${c.perfectTens ? ` (${c.perfectTens} perfect 10${c.perfectTens > 1 ? 's' : ''})` : ''}</b></div>` : '',
    c.choice ? `<div class="line"><span>🏅 Critics' Choice</span><b>${c.choice}</b></div>` : '',
    c.gotyYears.length ? `<div class="line"><span>🏆 Game of the Year</span><b>${c.gotyYears.length > 3 ? `${c.gotyYears.length} times` : c.gotyYears.join(', ')}</b></div>` : '',
    `<div class="line"><span>Hits (${CAREER_HIT_SCORE}+ reviews)</span><b>${c.hits}</b></div>`,
    c.bestSeller ? `<div class="line"><span>Best seller</span><b>${esc(c.bestSeller.name)} (${num(c.bestSeller.unitsSold)} copies)</b></div>` : '',
    c.longestSeries >= 2 ? `<div class="line"><span>Longest series</span><b>${c.longestSeries} games</b></div>` : '',
  ].join('');
  const records = sheet.records;
  const beaten = new Set(sheet.beaten ?? []);
  const show = (key: RecordKey, v: number) => (key === 'revenue' ? money(v) : key === 'fans' ? num(v) : key === 'avgScore' ? v.toFixed(1) : `${v}`);
  const recordLines = records
    ? RECORD_KEYS.map(({ key, label }) => {
        const rec = records.best[key];
        if (!rec) return '';
        // A record set just now, or one this studio already holds (the ending can be reopened), or someone else's.
        const holder = beaten.has(key) ? ' <span class="tag good">🥇 New record</span>' : rec.studio === state.studioName ? ' <span class="tag good">🥇 Record</span>' : ` <span class="sub">${esc(rec.studio)}, ${rec.year}</span>`;
        return `<div class="line"><span>${label}</span><b>${show(key, rec.value)}${holder}</b></div>`;
      }).join('')
    : '';
  const recordNote = !records
    ? ''
    : records.careers <= 1
      ? '<p class="sub">Your first finished career on this device. These are the records your next studio has to beat.</p>'
      : `<p class="sub">Best of ${records.careers} finished careers on this device.${beaten.size ? ` This one set ${beaten.size} new record${beaten.size > 1 ? 's' : ''}!` : ''}</p>`;
  return `
    <div class="career-title">
      <span class="emoji">${title.icon}</span>
      <span><b>${title.name}</b><br/><span class="sub">${title.desc}</span></span>
    </div>
    <h4>Highlights</h4>
    <div class="summary">${highlights}</div>
    ${recordLines ? `<h4>Records</h4>${recordNote}<div class="summary">${recordLines}</div>` : ''}`;
}

/** On the new-game sheet: a game that can't come out, or barely sell, before the studio retires. */
function retirementWarning(state: GameState, devWeeks: number): string {
  if (state.endless) return '';
  const left = TOTAL_WEEKS - state.week;
  if (devWeeks >= left) return `<p class="error">The studio retires at the end of ${LAST_YEAR}, in ${left} weeks. This game takes ${devWeeks} weeks to make, so it would never come out.</p>`;
  const onSale = left - devWeeks;
  if (onSale < SALES_WEEKS) return `<p class="sub warn">The studio retires at the end of ${LAST_YEAR}: this game would be on sale for ${onSale} week${onSale === 1 ? '' : 's'} at most, not the usual ${SALES_WEEKS}.</p>`;
  return '';
}
