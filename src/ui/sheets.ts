import { themeLabel } from './theme';
import { fmtNum, langLabel, localize, lower, score1, t, tp } from '../i18n';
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
        <h3>${t('Are you sure?')}</h3>
        <p class="muted">${esc(sheet.text)}</p>
        ${
          sheet.keepLabel
            ? `<div class="btn-col">
          <button class="btn big" data-action="close">${esc(sheet.keepLabel)}</button>
          <button class="btn ghost" data-action="${sheet.action}" data-arg="${sheet.arg ?? ''}">${esc(sheet.confirmLabel)}</button>
        </div>`
            : `<div class="btn-row">
          <button class="btn ghost" data-action="close">${t('Cancel')}</button>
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
      <p class="muted center">${t('It sorted itself out.')}</p>
      <div class="btn-row"><button class="btn big" data-action="decide" data-arg="0">${t('OK')}</button></div>`;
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
    <h3 class="center" lang="en">Game Dev Studio</h3>
    <p class="muted center">${t("It's 1985. You have a garage, a computer and $60,000. Can you build a legendary game studio?")}</p>
    <h4>${t('Name your studio')}</h4>
    <input class="text-input" data-bind="studio" maxlength="28" value="${esc(name)}" placeholder="Garage Games" autocomplete="off" />
    <div class="btn-row"><button class="btn big" data-action="start-studio">${t('Start')}</button></div>`;
}

function help(): string {
  return `
    <h3>${t('How to play')}</h3>
    <div class="help">
      <p>${t('<b>Make games.</b> Pick a name, a topic and a genre. Some combinations work much better than others, and you learn which after each release.')}</p>
      <p>${t('<b>Choose a platform.</b> Platforms come and go over the decades. Bigger audiences sell more, and some platforms suit some genres better. Consoles need a one-time dev kit license. Each new one launches with a keynote that shows what it\'s good for.')}</p>
      <p>${t('<b>Set the focus.</b> Development has 3 phases with 3 areas each. Put your team\'s effort where the genre needs it. Reviews reveal what matters.')}</p>
      <p>${t('<b>Design vs Tech.</b> Every genre has a sweet spot between creative (design) and technical (tech) points.')}</p>
      <p>${t('<b>Polish.</b> After development you can keep polishing before you release: fix bugs (they hurt reviews), or add more design or tech points to fix the game\'s balance. Design and tech polishing gives less each week. Rework moves points from one side to the other until the split suits the genre, losing a quarter of what it moves.')}</p>
      <p>${t('<b>Marketing.</b> Pick an ad budget when you start a game. Tap 📣 Promote while making it to build hype with previews and trailers, and book a booth at the yearly GameExpo. A game with good points builds hype on its own by word of mouth. Hype sells more copies of a good game, but a hyped flop gets a backlash. After launch, 📣 Push sales runs ads or a discount sale. Research the Marketing Department to add press tours, TV commercials and TV ad blitzes.')}</p>
      <p>${t('<b>Read the news.</b> Each year has a trending genre and topic (marked 🔥 when you start a game) that sell better. Rival studios release games too: right after a rival\'s hit, the same topic and genre sells less for a while. The News tab also shows which platforms are growing, which are on their way out, and the new hardware makers have announced at the summer show.')}</p>
      <p>${t('<b>The cat.</b> Sometimes the studio cat curls up on a developer\'s lap, and they work 30% faster while it stays. You can carry the cat over and drop it on someone too, but it needs some alone time between laps.')}</p>
      <p>${t('<b>Store.</b> Spend cash on power-ups: boosts like an espresso bar or pizza night last a few weeks of development, and studio upgrades help forever. Once you\'re on the Campus it also sells big investments and rival studios to buy out. Find it next to Contracts, or tap ⚡ Boost while making a game.')}</p>
      <p>${t('<b>Awards.</b> A game that reviews 9.0 or better is a 🏅 Critics\' Choice, and 9.5 or better a 👑 Masterpiece. A perfect 10 is an 💎 Instant Classic. Its sequel starts development with hype already built: the better the original and the longer fans have waited, the more. Those fans never get bored: the hype doesn\'t fade, and they don\'t tire of a long series. Each new year, the best-reviewed game of the last one, yours or a rival\'s, is named 🏆 Game of the Year: winning brings fans, more sales if it\'s still selling, and extra hype for its sequel.')}</p>
      <p>${t('<b>Studio goals.</b> After your first release, tap 🎯 Goals above the studio for three goals at a time, like a hit in a new genre, a new platform or more fans. Each one pays cash, research points or fans, and a new one takes its place. Goals have a deadline, and you can swap one you don\'t fancy every six months.')}</p>
      <p>${t('<b>Track your results.</b> Tap any game to see what it cost, what it made each week, when it paid for itself and whether it was a hit or a flop. The Games tab charts the profit of every release.')}</p>
      <p>${t('<b>Rewards for watching an ad.</b> In the Android app, the Store has rewards for watching an optional video ad: an investor\'s cash, a free Espresso Bar or a research grant. When you can\'t afford a new game, you can also pitch it to investors from the Budget step, and they pay its upfront costs (once every 26 weeks). These are always marked with a blue <b>AD</b> badge and a "Watch ad" button. Each one can be claimed again after a few weeks.')}</p>
      <p>${t('<b>Raise the bar.</b> Players expect each game to beat your last one, and the industry keeps moving. Grow your team, train them and research better tech.')}</p>
      <p>${t('<b>Stay solvent.</b> Rent and salaries are paid monthly. Three months in the red and you\'re bankrupt. Contract work pays the bills.')}</p>
      <p>${t('<b>Build your own engines.</b> Research unlocks engine features like Smooth Scrolling, 3D Graphics and Physics. Tap ⚙️ Engines when the studio is free to build them into an engine: it takes the team a few weeks and some money, like a game with nothing to sell. Then pick the engine when you start a game, and its features add tech points to everything the team makes.')}</p>
      <p>${t('<b>Grow.</b> Earn research points (RP) to unlock topics, bigger games and engine features. You earn RP every week you\'re making a game (more with a bigger team), a little even while the studio has nothing on, and with every release (more for better reviews). Move offices to hire more people.')}</p>
      <p>${t('The game runs from 1985 to 2025. Tap ❚❚ to pause anytime. Your progress is saved automatically.')}</p>
    </div>
    <div class="btn-row"><button class="btn" data-action="close">${t('Got it')}</button></div>`;
}

const RECEPTION = [
  { face: '😬', title: () => t("Players won't get it"), text: (topic: string, genre: string) => t("{topic} and {genre} don't mix. Expect harsh reviews.", { topic, genre }), cls: 'bad' },
  { face: '😐', title: () => t('Mixed reception'), text: (topic: string, genre: string) => t("Some players will enjoy a {topic} {genre} game, but many won't be convinced.", { topic, genre }), cls: 'mid' },
  { face: '🙂', title: () => t('Players will like it'), text: (topic: string, genre: string) => t('{topic} {genre} is a solid combination that fans enjoy.', { topic, genre }), cls: 'good' },
  { face: '🤩', title: () => t('Players will love it'), text: (topic: string, genre: string) => t('{topic} {genre} games are a proven hit!', { topic, genre }), cls: 'great' },
  { face: '💞', title: () => t('A perfect match'), text: (topic: string, genre: string) => t("{topic} and {genre} were made for each other. Players can't get enough.", { topic, genre }), cls: 'perfect' },
];

/** The team's know-how in the genre and topic, for the reception card. */
function knowHowNote(state: GameState, genre: string, topic: string): string {
  const g = genreById(genre).name;
  const gHits = genreHits(state.released, genre);
  const gLevel = expertiseLevel(gHits);
  const tLevel = expertiseLevel(topicHits(state.released, topic));
  const pct = Math.round((GENRE_LEVEL_BONUS * (gLevel - 1) + TOPIC_LEVEL_BONUS * (tLevel - 1)) * 100);
  const next = hitsToNextLevel(gHits);
  const tip =
    next === null
      ? ''
      : ` ${next === 1 ? t('One more {genre} hit ({score}+ reviews) to reach Lv {level}.', { genre: g, score: EXPERTISE_MIN_SCORE, level: gLevel + 1 }) : t('{n} more {genre} hits ({score}+ reviews) to reach Lv {level}.', { n: next, genre: g, score: EXPERTISE_MIN_SCORE, level: gLevel + 1 })}`;
  const levels = t('🧠 Team know-how: {genre} <b>Lv {glevel}</b>, {topic} <b>Lv {tlevel}</b>', { genre: g, glevel: gLevel, topic: esc(topicById(topic).name), tlevel: tLevel });
  return `${levels}${pct ? `: ${t('<b>+{pct}%</b> design and tech', { pct })}` : ''}.${tip}`;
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
        <b>${t('Unknown reception')}</b>
        <div class="sub">${t("You haven't released a {topic} {genre} game yet. Make one to discover how players react.", { topic: esc(topic), genre: genre.name })}</div>
        ${news.length ? `<ul class="reception-notes">${news.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
  }
  const r = RECEPTION[fit];
  const notes: string[] = [...news];
  const past = state.released.filter((g) => g.topic === d.topic && g.genre === d.genre);
  const last = past[past.length - 1];
  if (last) notes.push(`📊 ${past.length > 1 ? t('Last time, <b>{game}</b> scored <b>{score}</b> ({n} games so far).', { game: esc(last.name), score: score1(last.score), n: past.length }) : t('Last time, <b>{game}</b> scored <b>{score}</b>.', { game: esc(last.name), score: score1(last.score) })}`);
  // A sequel is meant to repeat the combination; its own notes cover timing.
  const repeat = d.sequelOf !== undefined ? 1 : repeatMultiplier(state.released, d.topic, d.genre);
  if (repeat < 0.9) notes.push(`🥱 ${t('You released this combination recently. Players may feel they have seen it before.')}`);
  else if (repeat < 1) notes.push(`🥱 ${t('Your last game was also {genre}. Some players want variety.', { genre: genre.name })}`);
  if (state.knowledge.balance[d.genre]) notes.push(`🎯 ${t('{genre} fans like about {design}% design, {tech}% tech.', { genre: genre.name, design: Math.round(genre.designTarget * 100), tech: 100 - Math.round(genre.designTarget * 100) })}`);
  if (platformId) {
    const platform = platformById(platformId);
    const pf = platformFit(state, platform, d.genre);
    if (pf > 1.05) notes.push(`🎮 ${t('{platform} owners love {genre} games.', { platform: platform.name, genre: genre.name })}`);
    else if (pf < 0.95) notes.push(`🎮 ${t('{genre} games are a hard sell on {platform}.', { genre: genre.name, platform: platform.name })}`);
  }
  return `
    <div class="reception ${r.cls} mt">
      <div class="face">${r.face}</div>
      <div class="grow">
        <b>${r.title()}</b>
        <div class="meter" aria-label="${t('Combination rating {fit}', { fit: t(FIT_LABELS[fit]) })}">${FIT_LABELS.map((_, i) => `<i class="${i <= fit ? 'on' : ''}"></i>`).join('')}<span>${t(FIT_LABELS[fit])}</span></div>
        <div class="sub">${esc(r.text(topic, genre.name))}</div>
        ${notes.length ? `<ul class="reception-notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
}

/** What the News tab says about this idea: this year's trend and rivals' recent hits. */
function newsNotes(state: GameState, genre: string, topic: string): string[] {
  const notes: string[] = [];
  const trend = trendMult(state, genre, topic);
  if (trend > 1) notes.push(`🔥 ${t('On trend this year: <b>+{pct}% sales</b>.', { pct: Math.round((trend - 1) * 100) })}`);
  const clash = rivalClash(state, genre, topic);
  if (clash) {
    const months = Math.max(1, Math.ceil((RIVAL_CLASH_WEEKS - (state.week - clash.week)) / 4));
    notes.push(`⚔️ ${tp(months, "{studio}'s hit <b>{game}</b> is still fresh: <b>{pct}% sales</b> for about {n} more month.", "{studio}'s hit <b>{game}</b> is still fresh: <b>{pct}% sales</b> for about {n} more months.", { studio: esc(clash.studio), game: esc(clash.name), pct: Math.round((RIVAL_CLASH_MULT - 1) * 100) })}`);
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
    `<button class="chip ${original ? '' : 'on'}" data-action="pick-sequel" data-arg="none">✨ ${t('New game')}</button>`,
    // The best-reviewed candidates (plus the one picked), or all of them, listed in release order.
    ...shown
      .sort((a, b) => a.releaseWeek - b.releaseWeek || a.id - b.id)
      .map(
        (g) =>
          `<button class="chip ${original?.id === g.id ? 'on' : ''}" data-action="pick-sequel" data-arg="${g.id}">🔁 ${esc(g.name)}${acclaimOf(g) ? ` ${acclaimOf(g)!.icon}` : ''}${g.goty !== undefined ? ' 🏆' : ''} <small class="muted">${yearOf(g.releaseWeek)}</small> <span class="tag ${g.score >= 7.5 ? 'good' : g.score >= 5 ? 'mid' : 'bad'}">${score1(g.score)}</span></button>`,
      ),
    ...(hidden > 0 ? [`<button class="chip" data-action="more-sequels">＋ ${t('{n} more', { n: hidden })}</button>`] : []),
  ].join('');
  let info = '';
  if (original) {
    const pct = Math.round((sequelSalesMult(original) - 1) * 100);
    const part = seriesNumber(original) + 1;
    const notes = [
      pct > 0
        ? `<li>📈 ${t('Fans of {game} will buy it: <b>+{pct}% sales</b>.', { game: esc(original.name), pct })}</li>`
        : pct < 0
          ? `<li>📉 ${t("{game} wasn't well liked: <b>{pct}% sales</b>.", { game: esc(original.name), pct })}</li>`
          : `<li>🙂 ${t('{game} was average, so no built-in audience.', { game: esc(original.name) })}</li>`,
      `<li>🎯 ${t("Reviewers will compare it to the original's <b>{score}</b>.", { score: score1(original.score) })}</li>`,
    ];
    const award = acclaimOf(original);
    const why = [award ? award.name : '', original.goty !== undefined ? t('Game of the Year {year}', { year: original.goty }) : ''].filter(Boolean).join(` ${t('and')} `);
    if (why) notes.unshift(`<li>${award?.icon ?? '🏆'} ${t('{game} is {award}: the sequel starts with <b>+{hype} hype</b>, and its fans stay excited all through development.', { game: esc(original.name), award: why, hype: sequelHype(original, state.week) })}</li>`);
    const waited = longAwaitedHype(original, state.week);
    if (waited > 0) notes.splice(1, 0, `<li>⏰ ${t('Fans have waited {years} years for this, so <b>+{hype}</b> of that hype comes from the long wait.', { years: Math.floor((state.week - original.releaseWeek) / WEEKS_PER_YEAR), hype: waited })}</li>`);
    if (state.week - original.releaseWeek < SEQUEL_TOO_SOON_WEEKS) notes.push(`<li>⏳ ${t('{game} came out less than a year ago. A rushed sequel reviews worse.', { game: esc(original.name) })}</li>`);
    if (part >= 4) notes.push(beloved(original) ? `<li>❤️ ${t('Part {n}, but fans of an award winner never tire of the series.', { n: part })}</li>` : `<li>🥱 ${t('Part {n} of a long series: players are starting to tire of it.', { n: part })}</li>`);
    info = `
      <div class="sequel-card mt">
        <div class="row"><b class="grow">${t('Part {n} of the {series} series', { n: part, series: esc(seriesTitle(original)) })}</b><span class="tag">${topicById(original.topic).icon} ${topicById(original.topic).name} ${genreById(original.genre).name}</span></div>
        <ul class="reception-notes">${notes.join('')}</ul>
      </div>`;
  }
  return `
    <h4>${t('New game or sequel?')}</h4>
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
    ${corner ? `<span class="pt-corner">${corner}</span>` : ''}${hot ? `<span class="pt-hot" title="${t('Trending this year')}">🔥</span>` : ''}
    <span class="pt-icon">${icon}</span><span class="pt-name${name.split(/[\s-]/).some((w) => w.length > 10) ? ' long' : ''}">${esc(name)}</span>
  </button>`;
}

/** The new game wizard: genre, topic, platform, size and marketing, then the first focus. */
export const NEW_GAME_STEPS = 5;

/** The wizard's steps before the focus sheet, and what each one picks. */
const WIZARD = [{ label: 'Genre' }, { label: 'Topic' }, { label: 'Platform' }, { label: 'Budget' }];
localize(WIZARD, ['label']);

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
  if (known === undefined) return `<span class="box-fit">❓ ${t('Untested pair')}</span>`;
  if (known === PERFECT_FIT) return `<span class="box-fit perfect">💞 ${t('Perfect match')}</span>`;
  return `<span class="box-fit"><i class="fit fit-${known}"></i>${t('{fit} match', { fit: t(FIT_LABELS[known]) })}</span>`;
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
        ${genre ? `<button class="box-reroll" data-action="reroll-cover" aria-label="${t('Draw another cover')}">🎨</button>` : ''}
      </div>
      <div class="box-info">
        <div class="box-title">
          <input class="box-name" data-bind="name" maxlength="32" value="${esc(d.name)}" placeholder="${genre ? t('Name your game') : t('Untitled game')}" autocomplete="off" aria-label="${t('Game title')}" ${genre ? '' : 'disabled'} />
          <button class="box-dice" data-action="random-name" aria-label="${t('Suggest another title')}" ${genre ? '' : 'disabled'}>🎲</button>
        </div>
        ${fitBadge(state, d)}
        <div class="box-slots">
          ${slot(1, genre && `${genre.icon} ${genre.name}`, t('Genre'))}
          ${slot(2, topic && `${topic.icon} ${esc(topic.name)}`, t('Topic'))}
          ${slot(3, platform && `${platform.icon} ${esc(platform.name)}`, t('Platform'))}
          ${slot(4, step > 3 ? `📦 ${sizeById(d.size).name}` : undefined, t('Size'))}
        </div>
      </div>
    </div>`;
}

/** The step tabs: done steps get a tick, and any step you can reach is a button. */
function wizardTabs(d: GameSpec, step: number): string {
  return `<nav class="wz-tabs" aria-label="${t('Steps')}">${WIZARD.map((w, i) => {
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
  const next = step < 4 ? t('Next: {step} →', { step: WIZARD[step].label }) : t('Next: {step} →', { step: t('Focus') });
  return `
    <div class="wz">
      <div class="wz-top">
        <div class="wz-head"><h3>${t('New game')}</h3><button class="wz-close" data-action="close" aria-label="${t('Cancel')}">✕</button></div>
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
                  ? `<span class="good">💼 ${due > 0 ? t('Investors pay <b>{cash}</b>, you <b>{due}</b>', { cash: money(backed), due: money(due) }) : t('Investors pay <b>{cash}</b>', { cash: money(backed) })}</span>`
                  : `<span>${t('Upfront <b>{cash}</b>', { cash: money(cost.total) })}</span>`
              }<span class="${due > state.cash ? 'bad' : ''}">${t('Cash after <b>{cash}</b>', { cash: money(state.cash - due) })}</span></div>`
            : ''
        }
        <div class="btn-row">
          ${step === 1 ? `<button class="btn ghost" data-action="close">${t('Cancel')}</button>` : `<button class="btn ghost" data-action="ng-back">${t('← Back')}</button>`}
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
      <span class="grow">${ads.adFree ? '' : `${adBadge()} `}<b>${t('Elevator pitch')}</b> <span class="tag good">${t('{cash} paid', { cash: money(fee) })}</span><br/>${
        blocked
          ? `<span class="sub warn">${esc(blocked)}</span>`
          : `<span class="sub">${ads.adFree ? t('Free for supporters:') : t('Watch an ad:')} ${t("investors pay this game's upfront costs. Every {n} weeks.", { n: PITCH_COOLDOWN })}</span>${why ? `<br/><span class="sub warn">${esc(why)}</span>` : ''}`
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
        ? `<p class="sub mt">${t("A sequel keeps the original's topic and genre. Give it a title on the box above.")}</p>`
        : `
    <h4>${t('What kind of game?')}</h4>
    <div class="pick-grid">
      ${availableGenres(state)
        .map((g) => {
          const level = expertiseLevel(genreHits(state.released, g.id));
          const lv = level > 1 ? `<small class="lv">${t('Lv {n}', { n: level })}</small>` : '';
          return pickTile('pick-genre', g.id, g.icon, g.name, d.genre === g.id, state.industry?.trend?.genre === g.id, lv);
        })
        .join('')}
    </div>
    <p class="sub mt">${t('Some genres suit some topics much better than others. You pick the topic next.')}</p>`
    }`;
}

/** Step 2: a topic to go with the genre, and the title. */
function newGameTopic(state: GameState, d: GameSpec): string {
  const sequel = d.sequelOf !== undefined;
  return `
    ${
      sequel
        ? `<p class="sub">${t("A sequel keeps the original's topic: <b>{topic}</b>.", { topic: `${topicById(d.topic).icon} ${esc(topicById(d.topic).name)}` })}</p>`
        : `
    <h4>${t("What's it about?")}</h4>
    <div class="pick-grid">
      ${state.topics
        .map((id) => {
          const tp = topicById(id);
          const known = state.knowledge.combos[`${id}|${d.genre}`];
          const dot = known === PERFECT_FIT ? `<span class="perfect" title="${t('Perfect combination')}">💞</span>` : known !== undefined ? `<i class="fit fit-${known}" title="${t(FIT_LABELS[known])}"></i>` : '';
          return pickTile('pick-topic', id, tp.icon, tp.name, d.topic === id, state.industry?.trend?.topic === id, dot);
        })
        .join('')}
    </div>`
    }
    ${d.topic ? receptionPreview(state, d) : `<p class="sub mt">${t('Coloured dots show combinations you have already discovered, and 💞 a perfect one.')}</p>`}
`;
}

/** Step 3: where it comes out. */
function newGamePlatform(state: GameState, d: GameSpec): string {
  const year = yearFraction(marketWeek(state.week));
  return `
    <h4>${t('Where will it come out?')}</h4>
    <div class="options">
      ${availablePlatforms(state)
        .map((p) => {
          const fit = platformFit(state, p, d.genre);
          const license = licenseCost(state, p);
          const owned = state.licenses.includes(p.id);
          // A game that launches after the platform is gone has nobody to sell to.
          const launch = yearFraction(marketWeek(state.week + phaseWeeks(state, d.size) * 3));
          const endTag = p.end === undefined ? '' : launch >= p.end ? `<span class="tag bad">${t('Discontinued before launch')}</span>` : p.end - launch < 1 ? `<span class="tag mid">${t('Discontinued in {year}', { year: p.end })}</span>` : '';
          const fitTag = fit > 1.05 ? `<span class="tag good">${t('Loves {genre}', { genre: genreById(d.genre).name })}</span>` : fit < 0.95 ? `<span class="tag bad">${t('Weak for {genre}', { genre: genreById(d.genre).name })}</span>` : '';
          return `
        <button class="option ${d.platform === p.id ? 'on' : ''}" data-action="pick-platform" data-arg="${p.id}">
          <span class="emoji">${p.icon}</span>
          <span class="grow">
            <b>${p.name}</b> <span class="sub">${p.kind}</span><br/>
            <span class="sub">${t('{n} users', { n: num(platformUsers(p, year) * 1e6) })} · ${owned ? t('Licensed') : license ? t('License {cash}', { cash: money(license) }) : t('Free dev kit')}${p.priceMult < 1 ? ` · ${t('low prices')}` : ''}</span>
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
    <h4>${t('How big?')}</h4>
    <div class="options">
      ${sizes
        .map(
          (s) => `
        <button class="option ${d.size === s.id ? 'on' : ''}" data-action="pick-size" data-arg="${s.id}">
          <span class="grow"><b>${s.name}</b><br/><span class="sub">${t('{n} weeks', { n: phaseWeeks(state, s.id) * 3 })} · ${money(sizeCost(state, s.id))} · ${s.minStaff > 1 ? t('best with {n}+ staff', { n: s.minStaff }) : t('solo friendly')}</span></span>
        </button>`,
        )
        .join('')}
    </div>
    ${state.staff.length < size.minStaff ? `<p class="error">${t('Your team is small for a {size} game. Quality will suffer.', { size: lower(size.name) })}</p>` : ''}
    ${retirementWarning(state, phaseWeeks(state, d.size) * 3)}
    ${
      marketing.length > 1
        ? `<h4>${t('How much marketing?')}</h4><div class="options">${marketing
            .map(
              (m) => `
        <button class="option ${d.marketing === m.id ? 'on' : ''}" data-action="pick-marketing" data-arg="${m.id}">
          <span class="grow"><b>${m.name}</b><br/><span class="sub">${m.cost ? `${money(marketingCost(state, m.id, d.size))} · ` : ''}${m.salesMult > 1 ? t('+{pct}% sales', { pct: Math.round((m.salesMult - 1) * 100) }) : t('word of mouth only')}</span></span>
        </button>`,
            )
            .join('')}</div>`
        : ''
    }
    ${enginePicker(state, d)}
    <h4>${t('Budget')}</h4>
    <div class="summary">
      ${cost.license ? `<div class="line"><span>${t('Dev kit license')}</span><span>${money(cost.license)}</span></div>` : ''}
      ${cost.size ? `<div class="line"><span>${t('Production budget')}</span><span>${money(cost.size)}</span></div>` : ''}
      ${cost.marketing ? `<div class="line"><span>${t('Marketing')}</span><span>${money(cost.marketing)}</span></div>` : ''}
      ${backingFor(state, d) ? `<div class="line good"><span>💼 ${t('Paid by investors')}</span><span>−${money(backingFor(state, d))}</span></div>` : ''}
    </div>`;
}

/** Which custom engine the game is made with: the studio's engines, best first, or none at all. */
function enginePicker(state: GameState, d: GameSpec): string {
  const engines = [...(state.engines ?? [])].reverse();
  if (!engines.length) {
    return featuresNotBuilt(state).length
      ? `<h4>${t('Engine')}</h4><p class="sub">${t('No custom engine yet: this game is made with basic tools. Build one from ⚙️ Engines when the studio is free for more tech points.')}</p>`
      : '';
  }
  const best = bestEngine(state);
  const row = (id: number | undefined, name: string, sub: string, tag: string) => `
        <button class="option ${d.engine === id ? 'on' : ''}" data-action="pick-engine" data-arg="${id ?? ''}">
          <span class="emoji">${id === undefined ? '🧰' : '⚙️'}</span>
          <span class="grow"><b>${esc(name)}</b> ${tag}<br/><span class="sub">${sub}</span></span>
        </button>`;
  return `
    <h4>${t('Which engine?')}</h4>
    <div class="options">
      ${engines
        .map((e) => row(e.id, e.name, `${engineTechLabel(e.features)} · ${e.features.map((f) => featureById(f).icon).join(' ')}`, e === best ? `<span class="tag good">${t('Best')}</span>` : ''))
        .join('')}
      ${row(undefined, t('No engine'), t('Basic tools · no tech bonus'), '')}
    </div>`;
}

function importanceTag(state: GameState, genre: string, areaIndex: number): string {
  const known = state.knowledge.areas[genre]?.[areaIndex];
  if (!known) return '<span class="tag">?</span>';
  const imp = genreById(genre).importance[areaIndex];
  if (imp > 1) return `<span class="tag good">${t('▲ Important')}</span>`;
  if (imp < 1) return `<span class="tag bad">${t('▼ Minor')}</span>`;
  return `<span class="tag mid">${t('● Standard')}</span>`;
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
    <h3>${t('Phase {n} of 3: {phase}', { n: sheet.phase + 1, phase: phase.name })}</h3>
    ${sheet.spec ? `<div class="ng-steps" aria-hidden="true">${'<span class="done"></span>'.repeat(NEW_GAME_STEPS)}</div>` : ''}
    <p class="muted">${esc(proj.name)} · ${topicById(proj.topic).name} ${genre.name}${sheet.spec ? ` · ${t('Step {n} of {total}', { n: NEW_GAME_STEPS, total: NEW_GAME_STEPS })}` : ''}</p>
    <p class="sub">${t('Drag the sliders to decide where your team spends its time in this phase.')}</p>
    ${phase.areas
      .map(
        (a, i) => `
      <div class="slider">
        <div class="slider-head"><span><b>${a.name}</b> ${importanceTag(state, proj.genre, sheet.phase * 3 + i)}</span><b data-share="${i}">${Math.round(shares[i] * 100)}%</b></div>
        <input type="range" min="0" max="100" step="1" value="${sheet.values[i]}" data-focus="${i}" aria-label="${t('{area} focus', { area: a.name })}" />
      </div>`,
      )
      .join('')}
    <div class="summary">
      <div class="line"><span style="color:var(--design)">${t('Design')} <b data-lean="d">${dPct}%</b></span><span style="color:var(--tech)">${t('Tech')} <b data-lean="t">${100 - dPct}%</b></span></div>
      <div class="lean"><i class="d" data-lean-bar="d" style="width:${dPct}%"></i><i class="t" style="flex:1"></i></div>
      <div class="sub">${
        balanceKnown
          ? t('{genre} fans like about <b>{pct}% design</b> overall.', { genre: genre.name, pct: Math.round(genre.designTarget * 100) })
          : t('Release a {genre} game to learn its ideal design/tech balance.', { genre: genre.name })
      }</div>
    </div>
    ${sheet.error ? `<div class="error">${esc(sheet.error)}</div>` : ''}
    <div class="btn-row">
      ${sheet.spec ? `<button class="btn ghost" data-action="focus-back">${t('← Back')}</button>` : ''}
      <button class="btn" data-action="focus-go">${sheet.spec ? t('Start development') : t('Continue')}</button>
    </div>`;
}

function devComplete(state: GameState): string {
  const p = state.activity;
  if (!p || p.kind !== 'game') return '';
  const bugs = Math.round(p.bugs);
  const buggy = tooBuggy(p);
  // With bugs left, the big button keeps polishing; releasing is the smaller, clearly worded one.
  const buttons = bugs > 0
    ? `<button class="btn big" data-action="polish-start">🧹 ${t('Keep polishing')}</button>
      <button class="btn ghost release-anyway" data-action="release">🚀 ${tp(bugs, 'Release with {n} bug', 'Release with {n} bugs')}</button>`
    : `<button class="btn big" data-action="release">🚀 ${t('Release now')}</button>`;
  return `
    <div class="big-emoji">🎉</div>
    <h3 class="center">${t('{game} is feature complete!', { game: esc(p.name) })}</h3>
    <div class="counters">
      <div class="counter c-design"><b>${Math.round(p.design)}</b><small>${t('Design')}</small></div>
      <div class="counter c-tech"><b>${Math.round(p.tech)}</b><small>${t('Tech')}</small></div>
      <div class="counter c-bugs"><b>${Math.round(p.bugs)}</b><small>${t('Bugs')}</small></div>
    </div>
    <p class="muted">${
      buggy
        ? t('There are still quite a few bugs. Reviewers will notice. Polishing for a few weeks will help.')
        : t('The game is in decent shape. You can release now or polish it a bit more.')
    }</p>
    <p class="muted">${esc(balanceAdvice(p))}</p>
    <h4>${t('Keep polishing')}</h4>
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
  if (Math.abs(share - target) <= 5) return t('The design/tech balance ({pct}% design) suits {genre} players.', { pct: share, genre: genre.name });
  return share < target
    ? t('{genre} players like about {target}% design; this game is {pct}%. Polishing design or reworking the game would help.', { genre: genre.name, target, pct: share })
    : t('{genre} players like about {target}% design; this game is {pct}%. Polishing tech or reworking the game would help.', { genre: genre.name, target, pct: share });
}

function review(state: GameState, report: ReleaseReport, shown: number, ads: MonetizationView): string {
  const g = report.game;
  const done = shown >= g.reviews.length;
  return `
    <div class="cover-hero">
      ${coverArt(g, 'md')}
      <div class="grow">
        <h3>${t('Reviews are in!')}</h3>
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
        <div class="sub">${t('Average score')}</div>
        <div class="score ${scoreClass(g.score)}" style="margin:6px auto;width:64px;height:64px;font-size:24px" data-countup="${g.score.toFixed(1)}">${score1(g.score)}</div>
        ${acclaimOf(g) ? `<div class="mt-s">${acclaimTag(g).trim()}</div>` : ''}
        <div class="sub">${t('+{n} RP · your team gained experience', { n: report.rpEarned })}</div>
      </div>
      <h4>${t('What we learned')}</h4>
      <ul class="insights">${report.insights.map((i) => `<li class="${i.kind}">${esc(i.text)}</li>`).join('')}</ul>
      ${pressTourOffer(state, g.id, ads)}
      <div class="btn-row">${shareButton(g)}<button class="btn big" data-action="close">${t('Continue')}</button></div>`
        : `<div class="btn-row"><button class="btn ghost" data-action="skip-reviews">${t('Skip')}</button></div>`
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
  const multText = !isFinite(mult) ? '' : mult >= 1 ? t('{n}× its cost', { n: score1(mult) }) : t('{pct}% of its cost back', { pct: Math.round(mult * 100) });
  const payText = pay !== null ? t('Paid for itself in week {n} on sale.', { n: pay }) : g.weekly?.revenue.length ? (selling ? t("Hasn't paid for itself yet.") : t('Never paid for itself.')) : '';
  return `
    <div class="cover-hero">
      ${coverArt(g, 'lg')}
      <div class="grow">
        <h3>${esc(g.name)}</h3>
        ${acclaimTag(g) ? `<p>${acclaimTag(g).trim()}</p>` : ''}
        ${prequel || next ? `<p class="sub">${prequel ? `${t('Part {n}', { n: seriesNumber(g) })} · ${t('sequel to <b>{game}</b> ({score})', { game: esc(prequel.name), score: score1(prequel.score) })}` : t('Part {n}', { n: 1 })}${next ? ` · ${t('followed by <b>{game}</b> ({score})', { game: esc(next.name), score: score1(next.score) })}` : ''}</p>` : ''}
        <p class="muted">${topicById(g.topic).name} ${genreById(g.genre).name} · ${platformById(g.platform).name} · ${sizeById(g.size).name} · ${formatShortDate(g.releaseWeek)}${engineById(state, g.engine) ? ` · ⚙️ ${esc(engineById(state, g.engine)!.name)}` : ''}</p>
      </div>
    </div>
    <div class="verdict v-${vd.id} mt">
      <span class="emoji">${vd.icon}</span>
      <div class="grow"><b>${selling ? t('{verdict} so far', { verdict: vd.label }) : vd.label}</b><div class="sub">${multText ? (selling ? t('On track to make {mult}', { mult: multText }) : t('Made {mult}', { mult: multText })) : ''}${rank <= 3 && state.released.length > 1 ? ` · ${t('your #{n} best seller', { n: rank })}` : ` · ${t('#{n} of {total} by revenue', { n: rank, total: state.released.length })}`}</div></div>
    </div>
    <div class="stats kpis mt">
      <div class="stat"><small>${t('Revenue')}</small><b>${money(g.revenue)}</b></div>
      <div class="stat"><small>${p >= 0 ? t('Profit') : t('Loss')}</small><b>${p >= 0 ? '▲ ' : '▼ '}${money(Math.abs(p))}</b></div>
      <div class="stat"><small>${t('Copies')}</small><b>${num(g.unitsSold)}</b></div>
      <div class="stat"><small>${t('Score')}</small><b>${score1(g.score)}</b></div>
    </div>
    ${selling ? `<p class="sub mt-s">${t('Still selling: week {n} of {total}.', { n: g.weeksOnMarket, total: SALES_WEEKS })}</p>` : ''}
    ${selling ? pressTourOffer(state, g.id, ads) : ''}
    <h4>${t('Money made vs cost')}</h4>
    ${moneyChart(g)}
    ${payText ? `<p class="sub">${payText}</p>` : ''}
    ${g.weekly?.units.length ? `<h4>${t('Copies sold per week')}</h4>${weeklyChart(g)}` : ''}
    ${g.spend ? `<h4>${t('Where the money went · {cash}', { cash: money(totalCost(g)) })}</h4>${spendBar(g)}` : ''}
    <h4>${t('Reviews')}</h4>
    <div class="reviews">
      ${g.reviews.map((r, i) => `<div class="review"><div class="outlet">${OUTLETS[i]}</div><div class="num" style="animation:none">${r}</div><div class="quote">“${esc(reviewQuote(g, i))}”</div></div>`).join('')}
    </div>
    <div class="summary">
      ${g.spend ? '' : `<div class="line"><span>${t('Upfront cost')}</span><span>${money(g.cost)}</span></div>`}
      <div class="line"><span>${t('Fans gained')}</span><span>${num(g.fansGained)}</span></div>
      <div class="line"><span>${t('Design / Tech / Bugs')}</span><span>${g.design} / ${g.tech} / ${g.bugs}</span></div>
      <div class="line"><span>${t('Development time')}</span><span>${t('{n} weeks', { n: g.devWeeks })}</span></div>
    </div>
    <div class="btn-row">${shareButton(g)}<button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
}

/** Share a GOTY winner or a well-reviewed game: the picture and the store link go to the share sheet. */
export function shareButton(g: ReleasedGame): string {
  return canShareGame(g) ? `<button class="btn share-btn" data-action="share-game" data-arg="${g.id}" aria-label="${t('Share {game}', { game: esc(g.name) })}">📤 ${t('Share')}</button>` : '';
}

function menu(state: GameState | null, saved: boolean | undefined, ads: MonetizationView, unlocked: Record<string, Unlock>): string {
  // Ads and purchases only exist in the Android app.
  const shop = ads.native
    ? `
      ${
        ads.adFree
          ? `<div class="option"><span class="emoji">💖</span><span class="grow"><b>${t('Ads removed')}</b><br/><span class="sub">${t('Thanks for supporting the game! Rewards are yours without watching an ad.')}</span></span></div>`
          : removeAdsRow(ads)
      }
      ${supporterRow(ads)}
      <button class="option" data-action="restore-purchases"><span class="emoji">♻️</span><span class="grow"><b>${t('Restore purchases')}</b><br/><span class="sub">${t('Bought "Remove ads" or the Supporter Pack on another phone? Get it back here.')}</span></span></button>
      ${ads.privacyOptions ? `<button class="option" data-action="privacy-options"><span class="emoji">🔒</span><span class="grow"><b>${t('Privacy options')}</b><br/><span class="sub">${t('Change your ad consent choices.')}</span></span></button>` : ''}`
    : '';
  return `
    <h3>${t('Menu')}</h3>
    <div class="options mt">
      <button class="option" data-action="help"><span class="emoji">📖</span><span class="grow"><b>${t('How to play')}</b></span></button>
      <button class="option" data-action="achievements"><span class="emoji">🏆</span><span class="grow"><b>${t('Achievements')}</b><br/><span class="sub">${t('{n} of {total} unlocked', { n: unlockedCount(unlocked), total: ACHIEVEMENTS.length })}</span></span></button>
      <button class="option" data-action="cycle-theme"><span class="emoji">🌗</span><span class="grow"><b>${t('Theme: {mode}', { mode: themeLabel() })}</b><br/><span class="sub">${t('Tap to switch between Auto, Light and Dark. Auto follows your phone.')}</span></span></button>
      <button class="option" data-action="cycle-lang"><span class="emoji">🌐</span><span class="grow"><b>${t('Language')}${t('Language') === 'Language' ? '' : ' · Language'}: ${langLabel()}</b><br/><span class="sub">${t('Tap to switch between Auto, English and Türkçe. Auto follows your phone.')}</span></span></button>
      <button class="option" data-action="save"><span class="emoji">💾</span><span class="grow"><b>${t('Save game')}</b>${saved ? ` <span class="tag good">${t('Saved!')}</span>` : `<br/><span class="sub">${t('The game also saves automatically every month.')}</span>`}</span></button>
      ${shop}
      ${
        state?.endless && !state.over
          ? `<button class="option" data-action="ask-retire"><span class="emoji">🏁</span><span class="grow"><b>${t('Retire the studio')}</b><br/><span class="sub">${t('End the career here and see how it did against the records. New records are also saved every New Year.')}</span></span></button>`
          : ''
      }
      <button class="option" data-action="ask-reset"><span class="emoji">🔄</span><span class="grow"><b>${t('Start over')}</b><br/><span class="sub">${t('Delete this save and found a new studio.')}</span></span></button>
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
}

function unlockedCount(unlocked: Record<string, Unlock>): number {
  return ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
}

function achievements(unlocked: Record<string, Unlock>, play: PlayGamesView): string {
  const done = unlockedCount(unlocked);
  const rows = ACHIEVEMENTS.map((a) => {
    const u = unlocked[a.id];
    const when = u ? `<br/><span class="sub">${t('Unlocked {year}', { year: yearOf(u.week) })} · ${esc(u.studio)}</span>` : '';
    return `
      <div class="option achievement${u ? '' : ' locked'}">
        <span class="emoji">${u ? a.icon : '🔒'}</span>
        <span class="grow"><b>${esc(a.name)}</b><br/><span class="sub">${esc(a.desc)}</span>${when}</span>
        ${u ? '<span class="tag good">✓</span>' : ''}
      </div>`;
  }).join('');
  return `
    <h3>${t('Achievements')}</h3>
    <p class="muted">${t('{n} of {total} unlocked. They stay on this device when you start over.', { n: done, total: ACHIEVEMENTS.length })}</p>
    ${
      play.available
        ? `<div class="options mt"><button class="option" data-action="play-achievements"><span class="emoji">🎮</span><span class="grow"><b>Google Play Games</b><br/><span class="sub">${play.signedIn ? t('Your achievements are also on your Play Games profile.') : t('Sign in to collect your achievements on your Play Games profile too.')}</span></span></button></div>`
        : ''
    }
    <div class="bar mt"><i style="width:${Math.round((done / ACHIEVEMENTS.length) * 100)}%"></i></div>
    <div class="options mt">${rows}</div>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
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
      const time = left < WEEKS_PER_MONTH * 3 ? `<span class="tag bad">${t('{n} mo left', { n: months })}</span>` : `<span class="sub">${t('{n} months left', { n: months })}</span>`;
      return `
      <div class="option goal">
        <span class="emoji">${goalIcon(g)}</span>
        <span class="grow">
          <b>${esc(goalText(g))}</b>
          <span class="goal-meta"><span class="tag good">${esc(rewardText(g.reward))}</span>${time}</span>
          ${p.target > 1 ? `<span class="bar goal-bar"><i style="width:${pct}%"></i></span>${counted}` : ''}
        </span>
        <button class="btn small ghost goal-swap" data-action="goal-swap" data-arg="${g.id}" ${wait ? 'disabled' : ''} aria-label="${t('Swap this goal')}" title="${t('Swap for a different goal')}">↻</button>
      </div>`;
    })
    .join('');
  const done = gs?.done ?? 0;
  return `
    <h3>🎯 ${t('Studio goals')}</h3>
    <p class="muted">${t('Finish a goal to collect its reward, and a new one takes its place. Only what you do after a goal is set counts.')}</p>
    <div class="options mt">${rows || `<p class="muted center">${t('Release your first game to get goals.')}</p>`}</div>
    <p class="muted mt goal-foot">${wait ? tp(wait, 'You can swap a goal for another one in {n} week.', 'You can swap a goal for another one in {n} weeks.') : t('Not keen on one? Tap ↻ to swap it (once every six months).')}${done ? ` ${t('Goals done: <b>{n}</b>.', { n: done })}` : ''}</p>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
}

/** A goal's numbers in its own unit: money for cash goals, plain numbers otherwise. */
function goalAmount(g: Goal, v: number): string {
  return g.kind === 'cash' ? money(v) : num(v);
}

function contracts(state: GameState): string {
  return `
    <h3>${t('Contract work')}</h3>
    <p class="muted">${t('Quick jobs that pay the bills and earn research points.')}</p>
    <div class="options mt">
      ${
        state.contractOffers
          .map(
            (o) => `
        <div class="option contract">
          <span class="emoji">📝</span>
          <span class="grow"><b>${esc(o.title)}</b><br/><span class="sub">${t('{n} weeks', { n: o.weeks })} · ${money(o.pay)} · ${t('+{n} RP', { n: o.rp })}</span></span>
          <button class="btn small" data-action="contract" data-arg="${o.id}">${t('Take')}</button>
        </div>`,
          )
          .join('') || `<p class="muted center">${t('No offers right now. New ones arrive every month.')}</p>`
      }
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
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
          <div class="name">${esc(e.name)} ${e === best ? `<span class="tag good">${t('Best')}</span>` : ''}</div>
          <div class="sub">${engineTechLabel(e.features)} · ${t('built {date}', { date: formatShortDate(e.builtWeek) })}</div>
          <div class="engine-chips">${e.features.map((id) => `<span class="tag">${featureById(id).icon} ${esc(featureById(id).name)}</span>`).join('')}</div>
        </div>
      </div>`,
        )
        .join('')
    : `<div class="empty">${t('No engines yet. Until you build one, games are made with basic tools and get no tech bonus.')}</div>`;
  const picked = sheet.features;
  const features = ENGINE_FEATURES.map((f) => {
    const researched = state.researched.includes(f.id);
    const on = picked.includes(f.id);
    const isNew = researched && !engines.some((e) => e.features.includes(f.id));
    return `
        <button class="option feature ${on ? 'on' : ''}" data-action="pick-feature" data-arg="${f.id}" ${researched ? '' : 'disabled'} aria-pressed="${on}">
          <span class="emoji">${f.icon ?? '⚙️'}</span>
          <span class="grow"><b>${esc(f.name)}</b> ${isNew ? `<span class="tag good">${t('New')}</span>` : ''}<br/><span class="sub">${researched ? t('+{pct}% tech points', { pct: Math.round((f.engineTech ?? 0) * 100) }) : t('Research it first')}</span></span>
          <span class="check" aria-hidden="true">${on ? '✓' : ''}</span>
        </button>`;
  }).join('');
  const n = picked.length;
  const cost = engineCost(state, n);
  const weeks = engineWeeks(state, n);
  const blocker = engineBlocker(state, sheet.name, picked);
  const busy = state.activity ? `<p class="sub warn">${t('Your team is busy. Engines are built between games, like a game of their own.')}</p>` : '';
  return `
    <h3>${t('Engines')}</h3>
    <p class="muted">${t('Research unlocks engine features. Build them into an engine of your own, then pick it when you start a game: its features add tech points to everything the team makes with it.')}</p>
    <h4>${t('Your engines')}</h4>
    <div class="list">${owned}</div>
    <h4>${t('Build a new engine')}</h4>
    <div class="engine-name">
      <input class="box-name" data-bind="engine-name" maxlength="32" value="${esc(sheet.name)}" placeholder="${t('Name your engine')}" autocomplete="off" aria-label="${t('Engine name')}" />
      <button class="box-dice" data-action="engine-random-name" aria-label="${t('Suggest another name')}">🎲</button>
    </div>
    <div class="options mt-s">${features}</div>
    <div class="summary">
      <div class="line"><span>${t('Tech bonus')}</span><span><b>${n ? engineTechLabel(picked) : '–'}</b></span></div>
      <div class="line"><span>${t('Development')}</span><span>${n ? t('{n} weeks with your team of {team}', { n: weeks, team: state.staff.length }) : '–'}</span></div>
      <div class="line"><span>${t('Cost')}</span><span class="${n && cost > state.cash ? 'bad' : ''}">${n ? money(cost) : '–'}</span></div>
    </div>
    <p class="sub">${t("The whole team works on the engine, and earns research points while it does, but there's nothing to sell until the next game. Every feature adds time and cost.")}</p>
    ${busy}
    ${sheet.error ? `<div class="error">${esc(sheet.error)}</div>` : ''}
    <div class="btn-row">
      <button class="btn ghost" data-action="close">${t('Close')}</button>
      <button class="btn" data-action="engine-start" ${blocker ? 'disabled' : ''}>⚙️ ${t('Build engine')}</button>
    </div>`;
}

function storeRow(state: GameState, item: StoreItem): string {
  const blocked = storeBlocker(state, item.id);
  const owned = item.kind === 'upgrade' && hasUpgrade(state, item.id);
  const left = item.kind === 'boost' ? boostWeeks(state, item.id) : 0;
  const status = owned
    ? `<span class="tag good">${t('Owned')}</span>`
    : left
      ? `<span class="tag good">${tp(left, 'Active · {n} week left', 'Active · {n} weeks left')}</span>`
      : item.kind === 'boost'
        ? `<span class="tag">${t('{n} game weeks', { n: item.weeks ?? 0 })}</span>`
        : '';
  const label = owned ? t('Owned') : `${left ? t('Extend') : t('Buy')} · ${money(storePrice(state, item.id))}`;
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
      <span class="grow"><b>${v.name}</b> ${owned ? `<span class="tag good">${t('Owned')}</span>` : ''}<br/><span class="sub">${v.desc}</span>${
        blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''
      }</span>
      <button class="btn small" data-action="venture" data-arg="${v.id}" ${blocked || owned ? 'disabled' : ''}>${owned ? t('Owned') : `${t('Buy')} · ${money(venturePrice(state, v.id))}`}</button>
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
      <span class="grow"><b>${esc(r.name)}</b> <span class="tag">${t('Reviews ~{score}', { score: score1(r.quality) })}</span><br/><span class="sub">${t('Stops competing with you. +{fans} fans, and their star developer asks to join.', { fans: num(acquisitionFans(state, r.name)) })}</span>${
        blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''
      }</span>
      <button class="btn small" data-action="acquire" data-arg="${esc(r.name)}" ${blocked ? 'disabled' : ''}>${t('Buy')} · ${money(acquisitionPrice(state, r.name))}</button>
    </div>`;
  });
  const ownedRow = owned.length
    ? `<div class="option store-item"><span class="emoji">🤝</span><span class="grow"><b>${t('Yours')}</b><br/><span class="sub">${owned.map((r) => esc(r.name)).join(', ')}</span></span></div>`
    : '';
  return rows.join('') + ownedRow || `<p class="muted center">${t('No studios are open for business right now.')}</p>`;
}

/** The "AD" label on everything that plays an advertisement (Families policy: ads must be clearly labelled). */
export const adBadge = () => `<span class="ad-badge" aria-label="${t('Advertisement')}">${t('AD')}</span>`;
/** The label on everything that costs real money through Google Play. */
export const iapBadge = () => `<span class="iap-badge">${t('In-app purchase')}</span>`;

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
      <span class="grow">${ads.adFree ? '' : `${adBadge()} `}<b>${r.name}</b> <span class="tag good">${esc(rewardAmount(state, r.id))}</span><br/><span class="sub">${r.desc}</span>${
        blocked ? `<br/><span class="sub warn">${esc(blocked)}</span>` : ''
      }</span>
      ${videoButton('ad-reward', r.id, !!blocked, ads)}
    </div>`;
}

/** The button that earns a reward: a video ad for most players, a plain claim for those who bought a pack. */
export function videoButton(action: string, arg: string, disabled: boolean, ads: MonetizationView): string {
  return ads.adFree
    ? `<button class="btn small" data-action="${action}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>🎁 ${t('Claim')}</button>`
    : `<button class="btn small ad-btn" data-action="${action}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>▶ ${t('Watch ad')}</button>`;
}

/** Why a reward button is greyed out while the ad itself isn't ready, or null. */
export function videoWaiting(ads: MonetizationView, placement: RewardPlacement): string | null {
  return ads.busy ? t('Just a moment…') : !ads.rewardedReady[placement] ? t('Loading an ad…') : null;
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
      <span class="grow">${ads.adFree ? '' : `${adBadge()} `}<b>${t('Press tour')}</b> <span class="tag good">${t('+{pct}% sales', { pct: Math.round(PRESS_TOUR_BOOST * 100) })}</span><br/><span class="sub">${
        ads.adFree
          ? t('On the house for supporters, and the team tours the magazines: about {copies} more copies to sell. Once per game.', { copies: num(copies) })
          : t('Watch an ad and the team tours the magazines: about {copies} more copies to sell. Once per game.', { copies: num(copies) })
      }</span>${waiting ? `<br/><span class="sub warn">${waiting}</span>` : ''}</span>
      ${videoButton('press-tour', String(gameId), !!waiting, ads)}
    </div></div>`;
}

function removeAdsRow(ads: MonetizationView): string {
  return `<button class="option iap-offer" data-action="remove-ads" ${ads.busy ? 'disabled' : ''}><span class="emoji">🚫</span><span class="grow">${iapBadge()}<br/><b>${t('Remove ads')}${ads.removeAdsPrice ? ` · ${esc(ads.removeAdsPrice)}` : ''}</b><br/><span class="sub">${t('One-time purchase with real money through Google Play. No more full-screen ads, and rewards without watching an ad.')}</span></span></button>`;
}

/** The Supporter Pack, once Google Play has a price for it (so it stays hidden until it's set up). */
function supporterRow(ads: MonetizationView): string {
  if (ads.supporter) return `<div class="option"><span class="emoji">🌟</span><span class="grow"><b>${t('Supporter')}</b><br/><span class="sub">${t('Thank you! Your exclusive decorations are in the Decorate sheet.')}</span></span></div>`;
  if (!ads.supporterPrice) return '';
  const names = SUPPORTER_DECOR.map((d) => `${d.icon} ${d.name}`).join(t(' and '));
  return `<button class="option iap-offer" data-action="buy-supporter" ${ads.busy ? 'disabled' : ''}><span class="emoji">🌟</span><span class="grow">${iapBadge()}<br/><b>${t('Supporter Pack')} · ${esc(ads.supporterPrice)}</b><br/><span class="sub">${t('One-time purchase with real money through Google Play. Everything in Remove ads, plus the exclusive {names} for your studio.', { names })}</span></span></button>`;
}

/** The one-time offer after a few full-screen ads. */
function supportOffer(ads: MonetizationView): string {
  return `
    <div class="big-emoji">💖</div>
    <p class="center">${iapBadge()}</p>
    <h3 class="center">${t('Enjoying {app}?', { app: '<span lang="en">Game Dev Studio</span>' })}</h3>
    <p class="muted center">${t("Ads keep Game Dev Studio free. If you'd rather not see them, a one-time purchase with real money turns them off for good, and rewards come without an ad.")}</p>
    <div class="options mt">${removeAdsRow(ads)}${supporterRow(ads)}</div>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Maybe later')}</button></div>`;
}

function store(state: GameState, ads: MonetizationView): string {
  const boosts = STORE.filter((x) => x.kind !== 'upgrade');
  const upgrades = STORE.filter((x) => x.kind === 'upgrade');
  return `
    <h3>${t('Store')}</h3>
    <p class="muted">${t('Power-ups for your team. Boosts only count down while a game is in development.')}</p>
    ${ads.native ? `<h4>${ads.adFree ? t('Free for supporters') : t('Watch an ad for a reward')}</h4>${ads.adFree ? '' : `<p class="sub">${t('Optional. Each one plays a short video advertisement.')}</p>`}<div class="options">${REWARDS.filter((r) => !r.notInStore).map((r) => rewardRow(state, r, ads)).join('')}</div>` : ''}
    <h4>${t('Boosts')}</h4>
    <div class="options">${boosts.map((x) => storeRow(state, x)).join('')}</div>
    <h4>${t('Studio upgrades')}</h4>
    <div class="options">${upgrades.map((x) => storeRow(state, x)).join('')}</div>
    <h4>${t('Big investments')}</h4>
    ${state.officeLevel < VENTURE_OFFICE ? `<p class="muted">${t('For a studio on the Campus: huge projects that help forever, and buying out rival studios.')}</p>` : ''}
    <div class="options">${VENTURES.map((v) => ventureRow(state, v)).join('')}</div>
    <h4>${t('Buy a rival studio')}</h4>
    <div class="options">${acquisitions(state)}</div>
    <h4>${t('Studio look')}</h4>
    <div class="options">
      <button class="option" data-action="decor"><span class="emoji">🎨</span><span class="grow"><b>${t('Decorate')}</b><br/><span class="sub">${t('Paint the walls and floor, and buy decorations for the office.')}</span></span></button>
    </div>
    <div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
}

/** One row of colour swatches for the walls or the floor, with "Original" first. */
function swatches(state: GameState, surface: 'wall' | 'floor', paints: Paint[]): string {
  const current = state.decor?.[surface] ?? '';
  const price = paintPrice(state);
  const swatch = (id: string, name: string, color: string | null) => {
    const on = id === current;
    const cost = id ? price : 0;
    return `<button class="swatch${on ? ' on' : ''}${color ? '' : ' original'}" data-action="paint-${surface}" data-arg="${id}" ${on || cost > state.cash ? 'disabled' : ''} aria-label="${name}${on ? ` (${t('current')})` : ''}" title="${name}"${color ? ` style="--swatch:${color}"` : ''}></button>`;
  };
  return `<div class="swatches">${swatch('', t('Original'), null)}${paints.map((p) => swatch(p.id, p.name, p.color)).join('')}</div>`;
}

function decorRow(state: GameState, item: DecorItem, ads: MonetizationView = NO_ADS): string {
  const owned = ownsDecor(state, item.id);
  const placed = isPlaced(state, item.id);
  const price = decorPrice(state, item.id);
  const blocked = !owned && price > state.cash ? t('Not enough cash.') : null;
  const status = placed ? `<span class="tag good">${t('On show')}</span>` : owned ? `<span class="tag">${t('In storage')}</span>` : '';
  const extra = item.id === 'trophies' && owned ? ` ${t('You have {n} so far.', { n: trophyCount(state) })}` : '';
  const button = owned
    ? `<button class="btn small${placed ? ' ghost' : ''}" data-action="toggle-decor" data-arg="${item.id}">${placed ? t('Put away') : t('Place')}</button>`
    : item.supporter
      ? ads.supporter
        ? `<button class="btn small" data-action="buy-decor" data-arg="${item.id}">${t('Add · Free')}</button>`
        : `<span class="iap-badge">${t('Supporter Pack only')}</span>`
      : `<button class="btn small" data-action="buy-decor" data-arg="${item.id}" ${blocked ? 'disabled' : ''}>${t('Buy')} · ${money(price)}</button>`;
  return `
    <div class="option store-item">
      <span class="emoji">${item.icon}</span>
      <span class="grow"><b>${item.name}</b> ${status}<br/><span class="sub">${item.desc}${extra}</span>${blocked ? `<br/><span class="sub warn">${blocked}</span>` : ''}</span>
      ${button}
    </div>`;
}

function decorSheet(state: GameState, ads: MonetizationView): string {
  const wall = WALL_PAINTS.find((p) => p.id === state.decor?.wall)?.name ?? t('Original');
  const floor = FLOOR_PAINTS.find((p) => p.id === state.decor?.floor)?.name ?? t('Original');
  return `
    <h3>${t('Decorate')}</h3>
    <p class="muted">${t("Make the studio yours. It's just for looks, and it comes with you when you move.")}</p>
    <h4>${t('Walls')} · ${wall}</h4>
    ${swatches(state, 'wall', WALL_PAINTS)}
    <h4>${t('Floor')} · ${floor}</h4>
    ${swatches(state, 'floor', FLOOR_PAINTS)}
    <p class="sub">${t('A new colour costs {price}. Going back to the original is free.', { price: money(paintPrice(state)) })}</p>
    <h4>${t('Decorations')}</h4>
    <p class="sub">${t('Buy once, then place or put away for free.')}</p>
    <div class="options">${DECOR.filter((d) => !d.supporter).map((d) => decorRow(state, d)).join('')}</div>
    ${supporterDecor(state, ads)}
    <div class="btn-row"><button class="btn ghost" data-action="store">${t('Back to Store')}</button><button class="btn ghost" data-action="close">${t('Close')}</button></div>`;
}

/** The Supporter Pack's decorations: free for supporters, a peek (and the offer) for everyone else in the app. */
function supporterDecor(state: GameState, ads: MonetizationView): string {
  if (!ads.native || (!ads.supporter && !ads.supporterPrice && !SUPPORTER_DECOR.some((d) => ownsDecor(state, d.id)))) return '';
  return `
    <h4>🌟 ${t('Supporter exclusives')}</h4>
    <p class="sub">${ads.supporter ? t('Thanks for your support! These are yours in every studio.') : t('Not for in-game cash: these come with the Supporter Pack, a real-money purchase.')}</p>
    <div class="options">${SUPPORTER_DECOR.map((d) => decorRow(state, d, ads)).join('')}${ads.supporter ? '' : supporterRow(ads)}</div>`;
}

/** One buyable marketing option: icon, name, what it does, and a price button (or why not). */
function marketingRow(icon: string, name: string, desc: string, status: string, action: string, arg: string, price: number, blocked: string | null, done: boolean): string {
  return `
    <div class="option store-item">
      <span class="emoji">${icon}</span>
      <span class="grow"><b>${name}</b> ${status}<br/><span class="sub">${desc}</span>${blocked && !done ? `<br/><span class="sub warn">${blocked}</span>` : ''}</span>
      <button class="btn small" data-action="${action}" data-arg="${arg}" ${blocked ? 'disabled' : ''}>${done ? t('Done') : price ? money(price) : t('Free')}</button>
    </div>`;
}

function marketing(state: GameState): string {
  const parts: string[] = [`<h3>${t('Marketing')}</h3>`];
  const p = state.activity;
  const doneTag = `<span class="tag good">${t('Done')}</span>`;

  // Hype for the game in development.
  if (p?.kind === 'game') {
    const hype = Math.round(p.hype ?? 0);
    parts.push(`
    <h4>${t('Build hype for {game}', { game: esc(p.name) })}</h4>
    <div class="hype-row big">
      <span class="hype-label">📣 ${t('Hype')}</span>
      <div class="hype-bar"><i style="width:${hype}%"></i></div>
      <b>${hype}</b>
    </div>
    <p class="sub">${t("Hype grows by word of mouth while the game is shaping up well, and fades a little every week when it isn't. At launch it boosts sales and fans, but only if the reviews live up to it: a hyped flop gets a backlash.")}</p>
    <div class="options">${PROMOS.map((pr) => {
      const done = !!p.promos?.includes(pr.id);
      return marketingRow(pr.icon, pr.name, `${pr.desc} ${t('+{n} hype.', { n: pr.hype })}`, done ? doneTag : '', 'promo', pr.id, promoPrice(state, pr.id), promoBlocker(state, pr.id), done);
    }).join('')}</div>`);
  }

  // GameExpo.
  const weeks = weeksToExpo(state, WEEKS_PER_YEAR);
  const year = yearOf(state.week);
  const booked = state.expo?.year === year ? boothById(state.expo.booth) : null;
  let expo: string;
  const result = state.expo?.year === year ? state.expo.report : undefined;
  if (result) {
    const fans = num(result.fansAfter - result.fansBefore);
    const booth = lower(boothById(result.booth).name);
    expo = `<p class="sub">${
      result.game
        ? t('Your {booth} won {fans} fans and +{hype} hype for {game}.', { booth, fans, hype: Math.round((result.hypeAfter ?? 0) - (result.hypeBefore ?? 0)), game: esc(result.game) })
        : t('Your {booth} won {fans} fans.', { booth, fans })
    }</p>
    <div class="options"><button class="option" data-action="expo-results"><span class="emoji">🎪</span><span class="grow"><b>${t('See what GameExpo did')}</b></span></button></div>`;
  } else if (booked) {
    const booth = lower(booked.name);
    expo = `<p class="sub">${weeks ? tp(weeks, 'Your {booth} is booked · opens in {n} week.', 'Your {booth} is booked · opens in {n} weeks.', { booth }) : t('Your {booth} is booked.', { booth })} ${
      p?.kind === 'game' ? t('{game} will be on show.', { game: esc(p.name) }) : t('Start a game before then to show it off.')
    }</p>`;
  } else if (weeks !== null && weeks >= 1 && weeks <= EXPO_BOOKING_WEEKS) {
    expo = `<p class="sub">${tp(weeks, 'Opens in {n} week.', 'Opens in {n} weeks.')} ${t('A game in development gets hype and you win fans; with nothing to show, you win fewer fans.')}</p>
    <div class="options">${BOOTHS.map((b) => marketingRow('🎪', b.name, t('+{hype} hype, +{fans} fans.', { hype: b.hype, fans: fmtNum(b.fans) }), '', 'booth', b.id, boothPrice(state, b.id), boothBlocker(state, b.id), false)).join('')}</div>`;
  } else {
    const next = weeks === null || weeks < 1 ? year + 1 : year;
    expo = `<p class="sub">${t('GameExpo {year} is in June. Booking opens {weeks} weeks before.', { year: next, weeks: EXPO_BOOKING_WEEKS })}</p>`;
  }
  parts.push(`<h4>🎪 GameExpo ${booked || result || (weeks !== null && weeks >= 1) ? year : year + 1}</h4>${expo}`);

  // Games on sale.
  const selling = state.released.filter((g) => g.weeksOnMarket < SALES_WEEKS);
  parts.push(`<h4>${t('Games on sale')}</h4>`);
  if (!selling.length) parts.push(`<p class="sub">${t('Nothing on sale right now.')}</p>`);
  for (const g of selling) {
    parts.push(`<p class="sub"><b>${esc(g.name)}</b> · ${t('{n} weeks left on the charts', { n: SALES_WEEKS - g.weeksOnMarket })}</p>
    <div class="options">${SALES_PUSHES.map((sp) => {
      const done = !!g.pushes?.includes(sp.id);
      return marketingRow(sp.icon, sp.name, sp.desc, done ? doneTag : '', 'push', `${g.id}:${sp.id}`, salesPushPrice(state, sp.id), salesPushBlocker(state, g.id, sp.id), done);
    }).join('')}</div>`);
  }
  parts.push(`<div class="btn-row"><button class="btn ghost" data-action="close">${t('Close')}</button></div>`);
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
    <p class="muted center">${booth.name}${r.game ? ` · ${t('showing {game}', { game: `<b>${esc(r.game)}</b>` })}` : ` · ${t('nothing new to show')}`}</p>
    <div class="counters">
      ${hasHype ? `<div class="counter"><b>+${hype}</b><small>${t('Hype')}</small></div>` : ''}
      <div class="counter"><b>+${num(fans)}</b><small>${t('Fans')}</small></div>
      ${r.price !== undefined ? `<div class="counter"><b>${money(r.price)}</b><small>${t('Cost')}</small></div>` : ''}
    </div>
    <div class="summary">
      ${
        hasHype
          ? `<div class="line"><span>📣 ${t('Hype for {game}', { game: esc(r.game!) })}</span><b>${Math.round(r.hypeBefore!)} → ${Math.round(r.hypeAfter!)}</b></div>
      <div class="line"><span>${t('Sales boost at launch (reviews 7+)')}</span><b>+${boostBefore}% → +${boostAfter}%</b></div>`
          : ''
      }
      <div class="line"><span>👥 ${t('Fans')}</span><b>${num(r.fansBefore)} → ${num(r.fansAfter)}${fansPct !== null ? ` (+${fansPct}%)` : ''}</b></div>
    </div>
    <p class="sub">${
      hasHype
        ? `${capped ? `${t('Hype was already near the top, so the booth could only add part of its +{n}.', { n: booth.hype })} ` : ''}${t('Hype fades a little every week until launch unless the game is shaping up well. Great reviews turn it into extra sales and fans; a flop that was hyped up gets a backlash.')}`
        : t("With no game in development, the booth won half the usual {fans} fans. Start a game before next year's expo to build hype too.", { fans: num(booth.fans) })
    } ${t('More fans means more copies sold for every game you release.')}</p>
    <div class="btn-row"><button class="btn big" data-action="close">${t('Continue')}</button></div>`;
}

/** Millions of players, e.g. 3M or 1.1B. */
function players(millions: number): string {
  return num(millions * 1e6).replace(/[.,]0+(?=[MB])/, '').replace(/([.,]\d)0(?=[MB])/, '$1');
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
    k.strengths.length ? `<div class="kn-fit"><span>${t('Made for')}</span>${k.strengths.map((g) => `<span class="tag good">${esc(t(g))}</span>`).join('')}</div>` : '',
    k.weaknesses.length ? `<div class="kn-fit"><span>${t('Not for')}</span>${k.weaknesses.map((g) => `<span class="tag bad">${esc(t(g))}</span>`).join('')}</div>` : '',
  ].join('');
  return `
    <div class="keynote${k.own ? ' own' : ''}" data-action="keynote-skip">
      <div class="kn-lights" aria-hidden="true"></div>
      <p class="kn-eyebrow kn-in" ${step(0)}>${k.own ? t('{studio} keynote', { studio: esc(state.studioName) }) : t('{studio} presents', { studio: esc(k.maker) })}<span>${k.year}</span></p>
      <div class="kn-icon kn-in" ${step(1)}>${k.icon}</div>
      <h3 class="kn-name kn-in" ${step(2)}>${esc(k.name)}</h3>
      <p class="kn-kind kn-in" ${step(2)}>${t('The new {kind}', { kind: esc(lower(t(k.kind))) })}</p>
      <p class="kn-tagline kn-in" ${step(3)}>“${esc(t(k.tagline))}”</p>
      <div class="kn-specs kn-in" ${step(4)}>
        <div class="kn-spec"><b>${players(k.launchUsers)}</b><small>${t('Players at launch')}</small></div>
        <div class="kn-spec"><b>${players(k.peakUsers)}</b><small>${k.peakYear > k.year ? t('Expected by {year}', { year: k.peakYear }) : t('At its peak')}</small></div>
        <div class="kn-spec"><b>${k.license ? money(k.license) : t('Free')}</b><small>${t('Dev kit')}</small></div>
      </div>
      <div class="kn-in" ${step(5)}>${fit}</div>
      <div class="kn-crowd kn-in" ${step(5)} aria-hidden="true"><span>👏</span><span>📸</span><span>🤩</span><span>👏</span><span>🙌</span><span>📸</span><span>👏</span></div>
      <div class="btn-row kn-in" ${step(6)}>
        ${canMake ? `<button class="btn big" data-action="keynote-make" data-arg="${esc(k.platform!)}">${t('Make a game')}</button>` : ''}
        <button class="btn ${canMake ? 'ghost' : 'big'}" data-action="close">${canMake ? t('Later') : t('Back to work')}</button>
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
      <p class="kn-eyebrow kn-in" ${step(0)}>${t('Game of the Year')}<span>${g.goty}</span></p>
      <div class="kn-icon kn-in" ${step(1)}>${GOTY_ICON}</div>
      <h3 class="kn-name kn-in" ${step(2)}>${esc(g.name)}</h3>
      <p class="kn-kind kn-in" ${step(2)}>${t('by {studio}', { studio: esc(state.studioName) })}</p>
      <p class="kn-tagline kn-in" ${step(3)}>“${t('The best game of {year}.', { year: g.goty })}”</p>
      <div class="kn-specs kn-in" ${step(4)}>
        <div class="kn-spec"><b>${score1(g.score)}</b><small>${t('Review score')}</small></div>
        <div class="kn-spec"><b>${num(g.unitsSold)}</b><small>${t('Copies sold')}</small></div>
        <div class="kn-spec"><b>${num(g.fansGained)}</b><small>${t('Fans won')}</small></div>
      </div>
      <div class="kn-in" ${step(5)}><div class="kn-fit"><span>${topicById(g.topic).icon}</span><span class="tag good">${esc(topicById(g.topic).name)}</span><span class="tag good">${esc(genreById(g.genre).name)}</span></div></div>
      <div class="kn-crowd kn-in" ${step(5)} aria-hidden="true"><span>👏</span><span>🍾</span><span>🥳</span><span>👏</span><span>🙌</span><span>🎊</span><span>👏</span></div>
      <div class="btn-row kn-in" ${step(6)}>
        ${shareButton(g)}
        <button class="btn big" data-action="close">${t('Back to work')}</button>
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
      <span class="grow">${ads.adFree ? '' : `${adBadge()} `}<b>${t('Bailout')}</b> <span class="tag good">+${money(bailoutCash(state))}</span><br/><span class="sub">${
        ads.adFree
          ? t('As a supporter, no ad needed: the bank pays off your debt and gives you three months of running costs. One bailout per studio.')
          : t('Watch an ad and the bank pays off your debt and gives you three months of running costs. One bailout per studio.')
      }</span>${waiting ? `<br/><span class="sub warn">${waiting}</span>` : ''}</span>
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
  const studio = esc(state.studioName);
  const date = formatShortDate(state.week);
  const retiredText = state.endless
    ? extra
      ? tp(extra, '{studio} kept going {n} year past {last} and retires in {date}.', '{studio} kept going {n} years past {last} and retires in {date}.', { studio, last: LAST_YEAR, date })
      : t('{studio} kept going past {last} and retires in {date}.', { studio, last: LAST_YEAR, date })
    : t('{studio} has reached {date}. Time to retire.', { studio, date });
  return `
    <div class="big-emoji">${bankrupt ? '💸' : '🏆'}</div>
    <h3 class="center">${bankrupt ? t('Bankrupt!') : t('A legendary career')}</h3>
    <p class="muted center">${bankrupt ? (bailout ? t('The money ran out. But the bank is willing to give you one more chance.') : t('The money ran out. Every great studio has a failure or two. Try again!')) : retiredText}</p>
    ${bailout ? `<div class="options">${bailout}</div>` : ''}
    <div class="summary">
      <div class="line"><span>${t('Games released')}</span><b>${games.length}</b></div>
      <div class="line"><span>${t('Average score')}</span><b>${score1(avg)}</b></div>
      <div class="line"><span>${t('Total revenue')}</span><b>${money(state.totalRevenue)}</b></div>
      <div class="line"><span>${t('Fans')}</span><b>${num(state.fans)}</b></div>
      <div class="line"><span>${t('Final cash')}</span><b>${money(state.cash)}</b></div>
      ${best ? `<div class="line"><span>${t('Best game')}</span><b>${esc(best.name)} (${score1(best.score)})</b></div>` : ''}
    </div>
    ${bankrupt && !state.endless ? '' : careerRecap(state, sheet)}
    ${!bankrupt && !state.endless ? keepPlayingOffer() : ''}
    ${ads.native && !ads.adFree ? `<h4>${t('Play the next one ad-free')}</h4><div class="options">${removeAdsRow(ads)}${supporterRow(ads)}</div>` : ''}
    <div class="btn-row"><button class="btn big" data-action="reset">${t('Found a new studio')}</button></div>`;
}

/** After the last year: carry on with the same studio, for high scores only. */
function keepPlayingOffer(): string {
  return `
    <div class="options mt">
      <button class="option" data-action="keep-playing"><span class="emoji">🔁</span><span class="grow"><b>${t('Keep playing for high scores')}</b><br/><span class="sub">${t("Carry on with this studio past {last}. No new platforms or research arrive and the market stays as it is now: it's all about beating the records. Retire from the menu whenever you like.", { last: LAST_YEAR })}</span></span></button>
    </div>`;
}

/** A retired studio's title, highlights and the device's records. */
function careerRecap(state: GameState, sheet: Extract<Sheet, { kind: 'gameOver' }>): string {
  const c = careerStats(state);
  const title = careerTitle(c);
  const highlights = [
    c.masterpieces ? `<div class="line"><span>👑 ${t('Masterpieces')}</span><b>${c.masterpieces}${c.perfectTens ? ` (${tp(c.perfectTens, '{n} perfect 10', '{n} perfect 10s')})` : ''}</b></div>` : '',
    c.choice ? `<div class="line"><span>🏅 ${t("Critics' Choice")}</span><b>${c.choice}</b></div>` : '',
    c.gotyYears.length ? `<div class="line"><span>🏆 ${t('Game of the Year')}</span><b>${c.gotyYears.length > 3 ? t('{n} times', { n: c.gotyYears.length }) : c.gotyYears.join(', ')}</b></div>` : '',
    `<div class="line"><span>${t('Hits ({score}+ reviews)', { score: CAREER_HIT_SCORE })}</span><b>${c.hits}</b></div>`,
    c.bestSeller ? `<div class="line"><span>${t('Best seller')}</span><b>${esc(c.bestSeller.name)} (${t('{n} copies', { n: num(c.bestSeller.unitsSold) })})</b></div>` : '',
    c.longestSeries >= 2 ? `<div class="line"><span>${t('Longest series')}</span><b>${t('{n} games', { n: c.longestSeries })}</b></div>` : '',
  ].join('');
  const records = sheet.records;
  const beaten = new Set(sheet.beaten ?? []);
  const show = (key: RecordKey, v: number) => (key === 'revenue' ? money(v) : key === 'fans' ? num(v) : key === 'avgScore' ? score1(v) : `${v}`);
  const recordLines = records
    ? RECORD_KEYS.map(({ key, label }) => {
        const rec = records.best[key];
        if (!rec) return '';
        // A record set just now, or one this studio already holds (the ending can be reopened), or someone else's.
        const holder = beaten.has(key)
          ? ` <span class="tag good">🥇 ${t('New record')}</span>`
          : rec.studio === state.studioName
            ? ` <span class="tag good">🥇 ${t('Record')}</span>`
            : ` <span class="sub">${esc(rec.studio)}, ${rec.year}</span>`;
        return `<div class="line"><span>${label}</span><b>${show(key, rec.value)}${holder}</b></div>`;
      }).join('')
    : '';
  const recordNote = !records
    ? ''
    : records.careers <= 1
      ? `<p class="sub">${t('Your first finished career on this device. These are the records your next studio has to beat.')}</p>`
      : `<p class="sub">${t('Best of {n} finished careers on this device.', { n: records.careers })}${beaten.size ? ` ${tp(beaten.size, 'This one set {n} new record!', 'This one set {n} new records!')}` : ''}</p>`;
  return `
    <div class="career-title">
      <span class="emoji">${title.icon}</span>
      <span><b>${title.name}</b><br/><span class="sub">${title.desc}</span></span>
    </div>
    <h4>${t('Highlights')}</h4>
    <div class="summary">${highlights}</div>
    ${recordLines ? `<h4>${t('Records')}</h4>${recordNote}<div class="summary">${recordLines}</div>` : ''}`;
}

/** On the new-game sheet: a game that can't come out, or barely sell, before the studio retires. */
function retirementWarning(state: GameState, devWeeks: number): string {
  if (state.endless) return '';
  const left = TOTAL_WEEKS - state.week;
  if (devWeeks >= left)
    return `<p class="error">${t('The studio retires at the end of {last}, in {left} weeks. This game takes {weeks} weeks to make, so it would never come out.', { last: LAST_YEAR, left, weeks: devWeeks })}</p>`;
  const onSale = left - devWeeks;
  if (onSale < SALES_WEEKS)
    return `<p class="sub warn">${tp(onSale, 'The studio retires at the end of {last}: this game would be on sale for {n} week at most, not the usual {usual}.', 'The studio retires at the end of {last}: this game would be on sale for {n} weeks at most, not the usual {usual}.', { last: LAST_YEAR, usual: SALES_WEEKS })}</p>`;
  return '';
}
