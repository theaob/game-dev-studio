import { cycleThemeMode } from './theme';
import { cycleLang, isYou, lower, score1, t, tp } from '../i18n';
import { bestEngine, startEngine, suggestEngineName, unlockedFeatures } from '../core/engines';
import { rollCover } from './cover';
import { resolveDecision } from '../core/events';
import { availablePlatforms, createGame, doResearch, fire, hire, startHeadhunt, randomTitle, bookBooth, buyStoreItem, catLeaveLap, pushSales, runPromo, placeCatOnLap, releaseGame, keepPlaying, retireForGood, setPhaseFocus, setPolishMode, startContract, tooBuggy, startGame, tick, train, upgradeOffice, validateGame } from '../core/sim';
import { storeItemById } from '../core/data';
import { acquireRival, buyVenture, ventureById, type VentureId } from '../core/ventures';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { BoothId, PromoId, SalesPushId } from '../core/marketing';
import { normalizeFocus } from '../core/scoring';
import { sequelName } from '../core/sequels';
import type { GameSpec, GameState, GenreId, ReleasedGame, MarketingId, NoticeKind, PolishMode, SimEvent, SizeId } from '../core/types';
import { clearSave, loadAchievements, loadGame, loadGuideDone, loadRecords, saveAchievements, saveGame, saveGuideDone, saveRecords, type Unlock } from '../save';
import { guideStep, markGuideSeen, skipGuide, startGuide, type GuideStep } from '../core/guide';
import { coachCard } from './guide';
import { newAchievements } from '../core/achievements';
import { goalText, rewardText, swapGoal, updateGoals } from '../core/goals';
import { RECORD_KEYS, addCareer } from '../core/career';
import { doRnd, type RndId } from '../core/rnd';
import { WEEKS_PER_YEAR } from '../core/time';
import { OfficeScene } from './office';
import { OfficeLoading, hasWebGL } from './office-loading';
import { CAT_ID } from './office-common';
import type { OfficeView } from './office-view';
import { dec, money, num, roundMoney } from './format';
import { focusLean, newGameReachable, renderSheet, type Sheet } from './sheets';
import { ChartTooltip } from './tooltip';
import { shareGame } from './share';
import { gotyCelebration, releaseCelebration, throwParty } from './celebration';
import { Monetization, REMOVE_ADS_PRODUCT, SUPPORTER_PRODUCT, type BreakPlacement } from './monetization';
import { PlayGames } from './play-games';
import { claimBailout, claimPitch, claimPressTour, claimReward, investorCash, pitchBlocker, pressTourBlocker, researchGrant, rewardBlocker, type RewardId } from '../core/rewards';
import { buyDecor, decorById, repaint, toggleDecor, type DecorId } from '../core/decor';
import { DEFAULT_COLLECTION_SORT, SPEEDS, collectionDefaultDesc, dockLayoutKey, fitDockChips, renderDock, renderGames, type CollectionKey, type CollectionSort, renderNav, renderNews, renderResearch, renderStaff, renderTopbar, type RewardOffer, type Tab } from './views';

type StatKey = 'cash' | 'fans' | 'rp';

/** Real-time milliseconds per in-game week at 1x speed. */
const WEEK_MS = 2500;

/** Sheets that must be answered and can't be dismissed by tapping outside. */
const BLOCKING: Sheet['kind'][] = ['welcome', 'focus', 'review', 'gameOver', 'decision'];

/**
 * Sheets are full-screen pages: the content scrolls in a body, and a closing
 * button row at the end of the content is lifted into a footer pinned to the
 * bottom of the screen, so Close/Continue is always in reach.
 */
function fillSheet(sheet: HTMLElement, inner: string, keepScroll = false) {
  const old = sheet.querySelector<HTMLElement>('.sheet-body');
  const top = keepScroll && old ? old.scrollTop : 0;
  const body = document.createElement('div');
  body.className = 'sheet-body';
  body.innerHTML = inner;
  const last = body.lastElementChild;
  const nodes: Node[] = [body];
  if (last?.classList.contains('btn-row')) {
    last.classList.add('sheet-foot');
    nodes.push(last);
  }
  sheet.replaceChildren(...nodes);
  // Buying, building or toggling something redraws the sheet; keep the player's place in the list.
  if (top) body.scrollTop = top;
}

/** Which page of a sheet is showing: a new page starts at the top, a redraw of the same one keeps its scroll. */
function sheetPage(sheet: Sheet): string {
  switch (sheet.kind) {
    case 'newGame':
      return `newGame:${sheet.step}`;
    case 'focus':
      return `focus:${sheet.phase}`;
    case 'gameDetail':
      return `gameDetail:${sheet.id}`;
    default:
      return sheet.kind;
  }
}

/** How long to wait for the 3D office before settling on the 2D one. */
const OFFICE3D_TIMEOUT_MS = 10_000;
/** How much of the office (px) the full game card must leave in view between the HUD and the dock. */
const MIN_OFFICE_VIEW = 160;

export class App {
  private state: GameState | null;
  private tab: Tab = 'studio';
  /** How the Games tab's collection table is sorted (kept for the session, not saved). */
  private collectionSort: CollectionSort = DEFAULT_COLLECTION_SORT;
  private speed = 1;
  private sheet: Sheet | null = null;
  private queue: Sheet[] = [];
  private acc = 0;
  private last = 0;
  private reviewTimer = 0;
  /** A share card is being drawn: ignore repeat taps until the share sheet is up. */
  private sharing = false;
  private html: Record<string, string> = {};
  private els: Record<'top' | 'scroll' | 'scene' | 'dock' | 'main' | 'nav' | 'sheet' | 'fx' | 'toasts', HTMLElement>;
  /** Speed to resume at when un-pausing. */
  private lastSpeed = 1;
  /** Starts as the 2D office and upgrades to 3D once three.js has loaded (if WebGL works). */
  private office: OfficeView = hasWebGL() ? new OfficeLoading() : new OfficeScene();
  /** Values currently shown in the top bar; they glide towards the real ones. */
  private shownStats: Record<StatKey, number> | null = null;
  private lastStats: Record<StatKey, number> | null = null;
  /** Identifies the newest headline the player has seen on the News tab. */
  private newsSeen = '';
  private tooltip!: ChartTooltip;
  /** Ads and the "Remove ads" purchase (Android app only). */
  private ads = new Monetization();
  private lastDraw = 0;
  /** The player's own choice for the game card: true = compact, null = whatever fits. */
  private dockCompact: boolean | null = null;
  /** Whether the full card fitted, for the dock layout it was measured on. */
  private dockFit: { key: string; compact: boolean } | null = null;
  /** Achievements unlocked on this device, across every studio. */
  private unlocked: Record<string, Unlock> = loadAchievements();
  /** Google Play Games: mirrors achievements to the player's profile (Android app only). */
  private playGames = new PlayGames(() => Object.keys(this.unlocked));

  constructor(root: HTMLElement) {
    // A full-screen world with the interface floating on top, like a mobile game:
    // the office fills the screen, the HUD sits on top, an action dock above the
    // tab bar, and the other tabs slide up as panels over the world.
    root.innerHTML = `<div id="scene" class="stage"></div><div id="top" class="hud"></div><div id="dock" class="dock"></div><div id="scroll" class="panel scroll"><main id="main"></main></div><div id="nav"></div><div id="sheet-root"></div><div id="fx"></div><div class="toasts" id="toasts"></div>`;
    const $ = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
    this.els = { top: $('top'), scroll: $('scroll'), scene: $('scene'), dock: $('dock'), main: $('main'), nav: $('nav'), sheet: $('sheet-root'), fx: $('fx'), toasts: $('toasts') };

    this.els.scene.appendChild(this.office.el);
    this.wireOffice(this.office);
    this.loadOffice3D();
    root.addEventListener('click', (e) => this.onClick(e));
    this.tooltip = new ChartTooltip(root);
    root.addEventListener('input', (e) => this.onInput(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.save();
    });
    window.addEventListener('pagehide', () => this.save());
    // Android's back button steps back through the interface instead of closing the app.
    if (Capacitor.isNativePlatform()) void NativeApp.addListener('backButton', () => this.back());

    this.state = loadGame();
    if (this.state) relabelFounder(this.state);
    this.markNewsRead();
    if (!this.state) this.open({ kind: 'welcome', name: '' });
    else this.resumePrompts();

    this.render();
    requestAnimationFrame((t) => this.loop(t));

    this.ads.onChange = () => {
      this.render();
      if (this.sheet?.kind === 'store' || this.sheet?.kind === 'menu' || this.sheet?.kind === 'gameOver' || (this.sheet?.kind === 'newGame' && this.sheet.step === 4)) this.renderSheet();
    };
    void this.ads.init();

    this.playGames.onChange = () => {
      if (this.sheet?.kind === 'achievements') this.renderSheet();
    };
    void this.playGames.init();
  }

  // -------------------------------------------------------------------------
  // Loop
  // -------------------------------------------------------------------------

  private loop(t: number) {
    const dt = Math.min(250, t - (this.last || t));
    this.last = t;
    const s = this.state;
    if (s && !s.over && !this.sheet && SPEEDS[this.speed] > 0 && !document.hidden) {
      this.acc += dt * SPEEDS[this.speed];
      let steps = 0;
      while (this.acc >= WEEK_MS && !this.sheet && steps++ < 4) {
        this.acc -= WEEK_MS;
        this.step();
      }
    }
    this.updateStats(dt);
    this.els.top.querySelector<HTMLElement>('.week-dots .now')?.style.setProperty('--p', `${Math.min(1, this.acc / WEEK_MS)}`);
    // The office animates at ~30fps while visible.
    if (s && this.tab === 'studio' && !document.hidden && t - this.lastDraw > 32) {
      this.lastDraw = t;
      const top = this.els.top.getBoundingClientRect().bottom;
      const bottom = window.innerHeight - this.els.dock.getBoundingClientRect().top;
      this.office.setInsets?.(top, bottom);
      this.office.draw(s, t, !s.over && !this.sheet && SPEEDS[this.speed] > 0);
    }
    requestAnimationFrame((n) => this.loop(n));
  }

  private step() {
    const s = this.state!;
    const goty = s.released.filter((g) => g.goty !== undefined).length;
    const events = tick(s);
    // New Year looks back before it looks ahead: last year's award goes ahead of this year's console reveals.
    this.celebrateGoty(goty);
    for (const ev of events) this.handle(ev);
    // Past the last year it's all about high scores: each New Year raises the records this studio beat.
    if (s.endless && !s.over && s.week % WEEKS_PER_YEAR === 0) this.raiseRecords();
    if (s.week % 4 === 0) this.save();
    this.render();
  }

  private handle(ev: SimEvent) {
    switch (ev.type) {
      case 'points':
        this.bubbles(ev.design, ev.tech, ev.bugs);
        break;
      case 'needFocus':
        if (this.sheet?.kind !== 'focus') this.open({ kind: 'focus', phase: ev.phase, values: [50, 50, 50] });
        break;
      case 'devComplete':
        this.open({ kind: 'devComplete' });
        break;
      case 'notice':
        this.toast(ev.notice.text, ev.notice.kind);
        break;
      case 'gameOver': {
        this.save();
        // A retired studio joins the device's records; a bankrupt one may still be bailed out.
        // One that kept playing past the last year is already counted, and only raises them.
        const endless = !!this.state!.endless;
        if (ev.reason === 'retired' || endless) {
          const { records, beaten } = addCareer(loadRecords(), this.state!, !endless);
          saveRecords(records);
          this.open({ kind: 'gameOver', records, beaten });
        } else this.open({ kind: 'gameOver' });
        break;
      }
      case 'zone':
        this.office.celebrate(ev.staffId);
        this.toast(isYou(ev.name) ? t("🔥 You're in the zone!") : t('🔥 {name} is in the zone!', { name: ev.name }), 'good');
        this.vibrate(25);
        break;
      case 'catLap': {
        this.toast(catLapText(ev.name), 'good');
        break;
      }
      case 'catLeft':
        break;
      case 'expo':
        this.office.cheer(ev.report.game ? ['🎪', 'Expo!', '🤩', '🔥'] : ['🎪', '👋', 'Hi!']);
        this.open({ kind: 'expo' });
        break;
      case 'keynote':
        this.office.cheer(['📺', '🤯', 'Want!', '🎮']);
        this.open({ kind: 'keynote', keynote: ev.keynote });
        break;
      case 'decision':
        this.open({ kind: 'decision' });
        this.vibrate(20);
        break;
      case 'contractDone':
        this.office.cheer(['💰', 'Paid!', '💵']);
        this.vibrate(15);
        break;
      case 'engineDone':
        this.office.cheer(['⚙️', 'It runs!', '🚀']);
        this.vibrate(15);
        break;
    }
  }

  /** Re-opens prompts that were pending when the game was saved. */
  private resumePrompts() {
    const s = this.state!;
    if (s.over) this.open(s.over === 'retired' || s.endless ? { kind: 'gameOver', records: loadRecords() } : { kind: 'gameOver' });
    else if (s.activity?.kind === 'game' && s.activity.awaitingFocus) {
      this.open({ kind: 'focus', phase: s.activity.phase, values: [50, 50, 50] });
    }
    if (!s.over && s.decision) this.open({ kind: 'decision' });
  }

  /**
   * Cash, fans and research glide to their new values and flash green or red
   * when they change. Only the text is touched, so taps on the top bar are never lost.
   */
  private updateStats(dtMs: number) {
    const s = this.state;
    if (!s) {
      this.shownStats = this.lastStats = null;
      return;
    }
    const target: Record<StatKey, number> = { cash: s.cash, fans: s.fans, rp: Math.floor(s.rp) };
    const shown = (this.shownStats ??= { ...target });
    const last = (this.lastStats ??= { ...target });
    for (const key of ['cash', 'fans', 'rp'] as StatKey[]) {
      const el = this.els.top.querySelector<HTMLElement>(`[data-stat="${key}"]`);
      if (!el) continue;
      const diff = target[key] - shown[key];
      if (Math.abs(diff) < 1) shown[key] = target[key];
      else shown[key] += diff * Math.min(1, (dtMs / 1000) * 7);
      const change = target[key] - last[key];
      if (Math.abs(change) >= (key === 'cash' ? 500 : 1)) {
        el.classList.remove('up', 'down');
        void el.offsetWidth; // restart the flash animation
        el.classList.add(change > 0 ? 'up' : 'down');
        last[key] = target[key];
      }
      const v = shown[key];
      const text = key === 'cash' ? money(v) : key === 'fans' ? num(v) : t('{n} RP', { n: Math.floor(v) });
      const b = el.querySelector('b')!;
      if (b.textContent !== text) b.textContent = text;
      if (key === 'cash') el.classList.toggle('neg', target.cash < 0);
    }
  }

  /** Slide freshly shown content in. */
  private animateIn(el: HTMLElement) {
    el.classList.remove('enter');
    void el.offsetWidth;
    el.classList.add('enter');
  }

  /** After the last review lands: count the average up, throw confetti for a hit, and a party for an award. */
  private onReviewsShown(game: ReleasedGame) {
    const el = this.els.sheet.querySelector<HTMLElement>('[data-countup]');
    if (el && !el.dataset.done) {
      el.dataset.done = '1';
      const end = Number(el.dataset.countup);
      const start = performance.now();
      const stepFn = (now: number) => {
        const p = Math.min(1, (now - start) / 800);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = score1(end * eased);
        if (p < 1) requestAnimationFrame(stepFn);
      };
      requestAnimationFrame(stepFn);
    }
    const party = releaseCelebration(game);
    if (party) {
      // Let the average finish counting up before the trophy drops in.
      window.setTimeout(() => {
        throwParty(party, game.name);
        this.confetti();
        this.vibrate([30, 60, 30, 60, 60]);
      }, 700);
    } else if (game.score >= 8) this.confetti();
  }

  /** A studio playing past the last year raises the device's records it beats, and says so. */
  private raiseRecords() {
    const { records, beaten } = addCareer(loadRecords(), this.state!, false);
    if (!beaten.length) return;
    saveRecords(records);
    const labels = beaten.map((k) => lower(RECORD_KEYS.find((r) => r.key === k)!.label));
    this.toast(tp(beaten.length, '🥇 New record: {labels}!', '🥇 New records: {labels}!', { labels: labels.join(', ') }), 'good');
    this.office.cheer(['🥇', 'Record!', '📈']);
  }

  private celebrateGoty(before: number) {
    const s = this.state!;
    const winners = s.released.filter((g) => g.goty !== undefined);
    if (winners.length <= before) return;
    const g = winners.reduce((a, w) => (w.goty! > a.goty! ? w : a));
    this.office.cheer(gotyCelebration(g.goty!).cheer);
    // Its own full-screen page, queued like any other so it never lands on top of a keynote.
    this.open({ kind: 'goty', id: g.id });
  }

  /** The fanfare for a full-screen moment, played when its page comes up rather than when it was queued. */
  private onShown(sheet: Sheet) {
    if (sheet.kind === 'keynote') {
      this.confetti();
      this.vibrate(30);
    } else if (sheet.kind === 'goty') {
      this.confetti();
      this.vibrate([30, 60, 30, 60, 60]);
    }
  }

  private confetti() {
    const layer = document.createElement('div');
    layer.className = 'confetti';
    const colors = ['#dc4b2a', '#f2b33d', '#23877d', '#2f7fc1', '#2b2622', '#fff8ea'];
    for (let i = 0; i < 90; i++) {
      const p = document.createElement('i');
      p.style.left = `${Math.random() * 100}%`;
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
      p.style.setProperty('--spin', `${(Math.random() - 0.5) * 1440}deg`);
      p.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
      p.style.animationDelay = `${Math.random() * 0.4}s`;
      if (i % 3 === 0) p.style.borderRadius = '50%';
      layer.appendChild(p);
    }
    document.body.appendChild(layer);
    window.setTimeout(() => layer.remove(), 4000);
  }

  /**
   * Loads the three.js office while a loading card shows. The 2D office is only a
   * fallback (no WebGL, download failed or too slow), and once it's on screen it
   * stays for the session, so the office never visibly switches style mid-game.
   */
  private loadOffice3D() {
    if (!(this.office instanceof OfficeLoading)) return;
    const fallback = () => {
      if (this.office instanceof OfficeLoading) this.swapOffice(new OfficeScene());
    };
    const timer = window.setTimeout(fallback, OFFICE3D_TIMEOUT_MS);
    import('./office3d')
      .then(({ createOffice3D }) => {
        window.clearTimeout(timer);
        if (!(this.office instanceof OfficeLoading)) return;
        const view = createOffice3D();
        if (!view) return fallback();
        view.onLost = () => this.swapOffice(new OfficeScene());
        this.swapOffice(view);
      })
      .catch(() => {
        window.clearTimeout(timer);
        fallback();
      });
  }

  private swapOffice(view: OfficeView) {
    this.office.el.replaceWith(view.el);
    this.office = view;
    this.wireOffice(view);
    this.lastDraw = 0;
  }

  /** Lets the office tell the game when the player moves the cat on or off a lap. */
  private wireOffice(view: OfficeView) {
    view.onCatLap = (staffId) => {
      const s = this.state;
      if (!s) return false;
      const err = placeCatOnLap(s, staffId);
      if (err) {
        this.office.say(CAT_ID, '😾', 1.6);
        this.toast(err, 'info');
        return false;
      }
      const who = s.staff.find((x) => x.id === staffId);
      if (who) this.toast(catLapText(who.name), 'good');
      this.save();
      this.render();
      return true;
    };
    view.onCatLeave = () => {
      if (!this.state) return;
      catLeaveLap(this.state);
      this.save();
      this.render();
    };
  }

  /** Identifies a headline on the News tab. */
  private headlineKey(i: number): string {
    const h = this.state?.industry?.headlines[i];
    return h ? `${h.week}|${h.text}` : '';
  }

  private markNewsRead() {
    const n = this.state?.industry?.headlines.length ?? 0;
    if (this.state) this.newsSeen = this.headlineKey(n - 1);
  }

  private unreadNews(): number {
    const list = this.state?.industry?.headlines ?? [];
    for (let i = list.length - 1; i >= 0; i--) if (this.headlineKey(i) === this.newsSeen) return list.length - 1 - i;
    return Math.min(list.length, 9);
  }

  /**
   * A reward that's ready, offered as a chip on the studio screen (Android only), one at a time:
   * the investor when the studio is in the red, the Espresso Bar while a game is in development
   * (and none is running), and the research grant otherwise.
   */
  private rewardOffer(s: GameState): RewardOffer | null {
    const v = this.ads.view();
    if (v.busy || s.over) return null;
    // Families policy: anything that plays an ad must not look like game content. Chips that play one
    // carry an AD badge, say "Watch ad" and get their own style (see .ad-chip); supporters get a plain 🎁 chip.
    const ad = !v.adFree;
    const ready = (id: RewardId) => v.rewardedReady[id] && !rewardBlocker(s, id);
    // `what` follows "▶ Watch ad:" on an ad chip; `short` replaces it when the chip shares the row.
    // The Espresso chip skips "Watch ad" (Onur's call): the AD badge and ad styling still mark it.
    const offer = (id: RewardId, what: string, short: string, gift: string, how?: string): RewardOffer =>
      ad ? { id, ad, how, text: `▶ ${t('Watch ad')}: ${what}`, what, short } : { id, ad, text: `🎁 ${gift}`, what: gift, short };
    if (s.cash < 0 && ready('investor')) {
      const cash = money(investorCash(s));
      return offer('investor', t('+{cash} cash', { cash }), `+${roundMoney(investorCash(s))}`, t('In the red? Claim +{cash}', { cash }));
    }
    const a = s.activity;
    if (a?.kind === 'game' && a.phase < 3 && !s.boosts?.coffee && ready('espresso')) return offer('espresso', t('Espresso Bar'), t('Espresso Bar'), t('Free Espresso Bar'), '▶');
    if (a?.kind !== 'game' && ready('research')) {
      const rp = t('+{n} RP', { n: researchGrant(s) });
      return offer('research', rp, rp, t('Research grant: {rp}', { rp }));
    }
    return null;
  }

  /** The headhunter's free-search button on the Team tab, when that reward is ready. */
  private headhunterVideo(s: GameState): string {
    const v = this.ads.view();
    if (!v.native || rewardBlocker(s, 'headhunter')) return '';
    const on = v.rewardedReady.headhunter && !v.busy ? '' : 'disabled';
    return v.adFree
      ? `<button class="btn small ghost" data-action="ad-reward" data-arg="headhunter" ${on}>🎁 ${t('Free')}</button>`
      : `<button class="btn small ad-btn" data-action="ad-reward" data-arg="headhunter" aria-label="${t('Watch an ad for a free search')}" ${on}><span class="ad-badge">${t('AD')}</span> ${t('Watch ad')}</button>`;
  }

  /** Shows a full-screen ad at a natural break, maybe; after a few, offers Remove ads once. */
  private adBreak(placement: BreakPlacement) {
    const s = this.state;
    if (!s) return;
    void this.ads.maybeInterstitial(placement, s.released.length, () => this.toast(t('📺 Ad break: a short ad is coming up.'), 'info')).then((shown) => {
      if (shown && this.ads.takeNudge() && !this.sheet) this.open({ kind: 'supportOffer' });
    });
  }

  private save() {
    if (this.state) saveGame(this.state);
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  private set(key: keyof typeof this.els, html: string) {
    if (this.html[key] === html) return;
    this.html[key] = html;
    const el = this.els[key];
    // Wide charts start scrolled to the newest data and keep their place across re-renders.
    const fromEnd = [...el.querySelectorAll<HTMLElement>('[data-scroll-end]')].map((c) => c.scrollWidth - c.clientWidth - c.scrollLeft);
    el.innerHTML = html;
    el.querySelectorAll<HTMLElement>('[data-scroll-end]').forEach((c, i) => (c.scrollLeft = c.scrollWidth - c.clientWidth - (fromEnd[i] ?? 0)));
    this.tooltip.refresh();
  }

  /**
   * The game card shows in full when it leaves some of the office in view between the HUD and the
   * dock, and compact otherwise (say a GameExpo chip and a polishing game on a small phone). The fit
   * is measured once per layout, not every week, so the card doesn't flip back and forth.
   */
  private renderDockFitted(s: GameState) {
    const offer = this.rewardOffer(s);
    // The guided first game's coach card sits on top of the dock.
    const step = guideStep(s, { sheet: null, tab: this.tab });
    const coach = step ? coachCard(s, step) : '';
    const key = `${dockLayoutKey(s, offer)}|${step ?? ''}|${window.innerWidth}x${window.innerHeight}`;
    const measured = this.dockFit?.key === key;
    this.set('dock', coach + renderDock(s, offer, this.dockCompact ?? (measured && this.dockFit!.compact)));
    fitDockChips(this.els.dock);
    if (this.dockCompact !== null || measured || s.activity?.kind !== 'game') return;
    const room = this.els.dock.getBoundingClientRect().top - this.els.top.getBoundingClientRect().bottom;
    const compact = room < MIN_OFFICE_VIEW;
    this.dockFit = { key, compact };
    if (compact) {
      this.set('dock', coach + renderDock(s, offer, true));
      fitDockChips(this.els.dock);
    }
  }

  private render() {
    const s = this.state;
    if (s) {
      this.checkGoals(s);
      this.set('top', renderTopbar(s, this.speed, this.lastSpeed));
      this.updateStats(0);
      if (this.tab === 'news') this.markNewsRead();
      const studio = this.tab === 'studio';
      this.els.dock.hidden = !studio;
      this.els.scroll.hidden = studio;
      if (studio) {
        this.renderDockFitted(s);
      } else {
        const titles: Record<Exclude<Tab, 'studio'>, [string, string]> = {
          games: [t('Games'), t('{n} released', { n: s.released.length })],
          research: [t('Research'), `🔬 ${t('{n} RP', { n: Math.floor(s.rp) })}`],
          staff: [t('Team'), tp(s.staff.length, '{n} person', '{n} people')],
          news: [t('News'), ''],
        };
        const tab = this.tab as Exclude<Tab, 'studio'>;
        const [title, extra] = titles[tab];
        const view = { games: (st: GameState) => renderGames(st, this.collectionSort), research: renderResearch, staff: (st: GameState) => renderStaff(st, this.headhunterVideo(st)), news: renderNews }[tab];
        this.set('main', `<header class="panel-head"><h1>${title}</h1>${extra ? `<span class="panel-chip">${extra}</span>` : ''}</header>${view(s)}`);
      }
      this.set('nav', renderNav(this.tab, s, this.unreadNews()));
      this.checkAchievements(s);
    } else {
      this.set('top', '');
      this.els.dock.hidden = true;
      this.els.scroll.hidden = true;
      this.set('main', '');
      this.set('nav', '');
    }
    this.renderSheet();
  }

  private renderSheet() {
    const host = this.els.sheet;
    // Over a tab page or a full-screen sheet, toasts drop to the bottom so they don't cover its title.
    this.els.toasts.classList.toggle('low', !!this.sheet || this.tab !== 'studio');
    if (!this.sheet) {
      host.innerHTML = '';
      this.html.sheet = '';
      return;
    }
    const inner = renderSheet(this.state, this.sheet, this.ads.view(), this.unlocked, this.playGames.view());
    const existing = host.querySelector<HTMLElement>('.sheet');
    if (existing && host.dataset.kind === this.sheet.kind) {
      if (this.html.sheet !== inner) {
        const page = sheetPage(this.sheet);
        fillSheet(existing, inner, host.dataset.page === page);
        host.dataset.page = page;
        this.tooltip.refresh();
      }
    } else {
      host.innerHTML = `<div class="overlay" data-overlay><div class="sheet" role="dialog" aria-modal="true"></div></div>`;
      fillSheet(host.querySelector<HTMLElement>('.sheet')!, inner);
      host.dataset.kind = this.sheet.kind;
      host.dataset.page = sheetPage(this.sheet);
      host.querySelector<HTMLInputElement>('input.text-input')?.focus({ preventScroll: true });
      this.onShown(this.sheet);
    }
    this.html.sheet = inner;
  }

  private open(sheet: Sheet) {
    if (this.sheet) {
      this.queue.push(sheet);
      return;
    }
    this.sheet = sheet;
    this.renderSheet();
  }

  /** Swaps the current sheet for another one without animation glitches. */
  private replace(sheet: Sheet) {
    this.sheet = sheet;
    this.els.sheet.dataset.kind = '';
    this.renderSheet();
  }

  private close() {
    window.clearInterval(this.reviewTimer);
    this.sheet = this.queue.shift() ?? null;
    this.els.sheet.dataset.kind = '';
    // An award party belongs to the page it was thrown on; don't let it spill onto the next one.
    if (this.sheet) document.querySelector('.award-party')?.remove();
    this.acc = 0;
    this.render();
  }

  /** The back button: steps back inside a sheet, closes it, leaves a tab, or asks to quit. */
  private back() {
    this.tooltip.hide();
    const sheet = this.sheet;
    if (sheet?.kind === 'newGame' && sheet.step > 1) return this.action('ng-back', '');
    if (sheet?.kind === 'focus' && sheet.spec) return this.action('focus-back', '');
    if (sheet?.kind === 'welcome') {
      // Nothing behind the first screen: offer to quit, then come back to it.
      this.queue.unshift(sheet);
      return this.replace(this.exitConfirm());
    }
    if (sheet) {
      if (!BLOCKING.includes(sheet.kind)) this.close();
      return;
    }
    if (this.tab !== 'studio') return this.action('tab', 'studio');
    this.open(this.exitConfirm());
  }

  private exitConfirm(): Sheet {
    const text = this.state ? t('Your studio is saved and will be here when you come back.') : t('Leave the game?');
    return { kind: 'confirm', text, action: 'exit-app', confirmLabel: t('Exit game') };
  }

  /** Unlocks the achievements the studio has just earned, with a toast for each. */
  private checkAchievements(s: GameState) {
    // Wait until the reviews have been read, so a score achievement doesn't give the score away.
    if (this.sheet?.kind === 'review') return;
    const earned = newAchievements(s, new Set(Object.keys(this.unlocked)));
    if (!earned.length) return;
    for (const a of earned) this.unlocked[a.id] = { week: s.week, studio: s.studioName };
    saveAchievements(this.unlocked);
    this.playGames.unlock(earned.map((a) => a.id));
    // An old save can earn a handful at once: one toast for all of them.
    if (earned.length > 2) this.toast(t('🏆 {n} achievements unlocked! See them in the menu.', { n: earned.length }), 'achievement');
    else for (const a of earned) this.toast(`🏆 ${t('Achievement')}: ${a.icon} ${a.name}`, 'achievement');
    this.vibrate(20);
    if (this.sheet?.kind === 'menu' || this.sheet?.kind === 'achievements') this.renderSheet();
  }

  /** Pays out finished studio goals and deals new ones (render() then redraws an open goals sheet). */
  private checkGoals(s: GameState) {
    // Like achievements: a score goal waits until the reviews have been read.
    if (this.sheet?.kind === 'review') return;
    const done = updateGoals(s);
    for (const g of done) this.toast(`🎯 ${t('Goal done')}: ${goalText(g)}. ${rewardText(g.reward)}`, 'achievement');
    if (done.length) {
      this.office.cheer(['🎯', 'Goal!', '🙌', '✨']);
      this.vibrate(20);
      this.save();
    }
  }

  private toast(text: string, kind: NoticeKind | 'achievement' = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.els.toasts.appendChild(el);
    while (this.els.toasts.children.length > 3) this.els.toasts.firstElementChild!.remove();
    window.setTimeout(() => el.classList.add('out'), 2600);
    window.setTimeout(() => el.remove(), 3000);
  }

  private bubbles(design: number, tech: number, bugs: number) {
    if (this.tab !== 'studio') return;
    const counters = this.els.dock.querySelectorAll<HTMLElement>('#counters .counter');
    if (counters.length !== 3) return;
    const items: [number, string, string][] = [
      // All points are whole numbers: shown as e.g. "+12", "+2 🐛" or "−3 🐛".
      [design, design < 0 ? `−${-design}` : `+${design}`, 'var(--design)'],
      [tech, tech < 0 ? `−${-tech}` : `+${tech}`, 'var(--tech)'],
      [bugs, bugs < 0 ? `−${-bugs} 🐛` : `+${bugs} 🐛`, bugs < 0 ? 'var(--good)' : 'var(--bugs)'],
    ];
    items.forEach(([v, label, color], i) => {
      if (!v) return;
      const r = counters[i].getBoundingClientRect();
      const b = document.createElement('span');
      b.className = 'bubble';
      b.textContent = label;
      b.style.color = color;
      b.style.left = `${r.left + r.width / 2 - 18 + (Math.random() * 20 - 10)}px`;
      b.style.top = `${r.top - 6}px`;
      this.els.fx.appendChild(b);
      window.setTimeout(() => b.remove(), 1200);
    });
  }

  private vibrate(ms: number | number[]) {
    try {
      navigator.vibrate?.(ms);
    } catch {
      // not supported
    }
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private onInput(e: Event) {
    const el = e.target as HTMLInputElement;
    const sheet = this.sheet;
    if (!sheet) return;
    if (el.dataset.bind === 'studio' && sheet.kind === 'welcome') sheet.name = el.value;
    if (el.dataset.bind === 'engine-name' && sheet.kind === 'engines') sheet.name = el.value;
    if (el.dataset.bind === 'name' && sheet.kind === 'newGame') {
      sheet.draft.name = el.value;
      sheet.nameEdited = el.value.trim() !== '';
    }
    if (el.dataset.focus !== undefined && sheet.kind === 'focus') {
      sheet.values[Number(el.dataset.focus)] = Number(el.value);
      this.updateFocusLabels(sheet);
    }
    // What was typed is already on screen: keep the cached markup in step, so a re-render
    // from elsewhere (an ad finished loading, say) doesn't rebuild the sheet and drop the keyboard.
    if (el.dataset.bind) this.html.sheet = renderSheet(this.state, sheet, this.ads.view(), this.unlocked, this.playGames.view());
  }

  /** Updates slider labels in place so dragging stays smooth. */
  private updateFocusLabels(sheet: Extract<Sheet, { kind: 'focus' }>) {
    const host = this.els.sheet;
    normalizeFocus(sheet.values).forEach((v, i) => {
      const el = host.querySelector(`[data-share="${i}"]`);
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    if (!this.state) return;
    const lean = focusLean(this.state, sheet.phase, sheet.values, sheet.spec?.engine);
    const d = Math.round((lean.design / (lean.design + lean.tech || 1)) * 100);
    host.querySelector('[data-lean="d"]')!.textContent = `${d}%`;
    host.querySelector('[data-lean="t"]')!.textContent = `${100 - d}%`;
    host.querySelector<HTMLElement>('[data-lean-bar="d"]')!.style.width = `${d}%`;
  }

  private onClick(e: Event) {
    const target = e.target as HTMLElement;
    if (target.hasAttribute('data-overlay')) {
      if (this.sheet && !BLOCKING.includes(this.sheet.kind)) this.close();
      return;
    }
    const btn = target.closest<HTMLElement>('[data-action]');
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    this.tooltip.hide();
    this.vibrate(5);
    this.action(btn.dataset.action!, btn.dataset.arg ?? '');
  }

  private action(name: string, arg: string) {
    const s = this.state;
    const sheet = this.sheet;
    const report = (err: string | null) => {
      if (err) this.toast(err, 'bad');
      this.render();
      return !err;
    };

    switch (name) {
      // Global
      case 'speed':
        this.speed = Number(arg);
        if (this.speed > 0) this.lastSpeed = this.speed;
        this.acc = 0;
        this.render();
        return;
      case 'toggle-pause':
        this.speed = this.speed === 0 ? this.lastSpeed : 0;
        this.acc = 0;
        this.render();
        return;
      case 'cycle-speed':
        // 1× → 2× → 4× → 1×, and un-pause.
        this.lastSpeed = this.speed === 0 ? this.lastSpeed : (this.speed % (SPEEDS.length - 1)) + 1;
        this.speed = this.lastSpeed;
        this.acc = 0;
        this.render();
        return;
      case 'tab':
        if (this.tab !== arg) {
          this.tab = arg as Tab;
          this.els.scroll.scrollTop = 0;
          this.vibrate(6);
          this.render();
          this.animateIn(this.els.main);
        }
        return;
      case 'menu':
        this.open({ kind: 'menu' });
        return;
      case 'cycle-theme':
        cycleThemeMode();
        this.render();
        this.renderSheet();
        return;
      case 'cycle-lang':
        cycleLang();
        if (s) relabelFounder(s);
        this.render();
        this.renderSheet();
        return;
      case 'help':
        this.replace({ kind: 'help' });
        return;
      case 'close': {
        // Natural breaks: after a game's reviews and after GameExpo. Maybe a full-screen ad (rare, never for ad-free players).
        const atBreak = sheet?.kind === 'review' ? 'reviews' : sheet?.kind === 'expo' ? 'expo' : sheet?.kind === 'goty' ? 'goty' : null;
        this.close();
        // Never break into another full-screen moment that was waiting its turn.
        if (atBreak && !this.sheet) this.adBreak(atBreak);
        return;
      }
      case 'remove-ads':
      case 'buy-supporter': {
        const supporter = name === 'buy-supporter';
        void this.ads.buy(supporter ? SUPPORTER_PRODUCT : REMOVE_ADS_PRODUCT).then((err) => {
          if (err) this.toast(err, 'bad');
          else {
            this.toast(supporter ? t('🌟 Thanks for your support! Your decorations are in the Decorate sheet.') : t('Ads removed. Thanks for your support!'), 'good');
            if (this.sheet?.kind === 'supportOffer') this.close();
          }
          if (this.sheet) this.renderSheet();
          this.render();
        });
        return;
      }
      case 'restore-purchases':
        void this.ads.restore().then((msg) => this.toast(msg, 'info'));
        return;
      case 'privacy-options':
        void this.ads.showPrivacyOptions();
        return;
      case 'achievements':
        this.replace({ kind: 'achievements' });
        return;
      case 'play-achievements':
        void this.playGames.showAchievements().then((ok) => {
          if (!ok) this.toast(t("Couldn't open Google Play Games. Check that you're signed in and online."), 'bad');
        });
        return;
      case 'save':
        if (s && saveGame(s) && sheet?.kind === 'menu') {
          sheet.saved = true;
          this.renderSheet();
        }
        return;
      case 'ask-reset':
        this.replace({ kind: 'confirm', text: t('This deletes your current studio for good.'), action: 'reset', confirmLabel: t('Delete & restart') });
        return;
      case 'reset':
        clearSave();
        this.state = null;
        this.queue = [];
        this.tab = 'studio';
        this.sheet = null;
        this.open({ kind: 'welcome', name: '' });
        this.render();
        return;
      case 'exit-app':
        this.save();
        void NativeApp.exitApp();
        return;
      case 'start-studio': {
        const name = sheet?.kind === 'welcome' ? sheet.name : '';
        this.state = createGame(name);
        startGuide(this.state, loadGuideDone());
        this.markNewsRead();
        this.save();
        this.close();
        if (!this.state.guide) this.toast(t('Tip: start with a small game, or take a contract for quick cash.'), 'info');
        return;
      }
    }

    if (!s) return;

    switch (name) {
      // The guided first game
      case 'guide-next':
        markGuideSeen(s, arg as GuideStep);
        if (s.guide?.done) saveGuideDone();
        this.save();
        this.render();
        return;
      case 'guide-skip':
        skipGuide(s);
        saveGuideDone();
        this.save();
        this.toast(t('Tutorial skipped. "How to play" in the menu has the rules.'), 'info');
        this.render();
        return;

      // Studio
      case 'new-game': {
        const draft: GameSpec = { name: '', topic: '', genre: '' as GenreId, platform: 'pc', size: 'small', marketing: 'none', cover: rollCover(), engine: bestEngine(s)?.id };
        this.open({ kind: 'newGame', step: 1, draft });
        return;
      }
      case 'keynote-skip':
        this.els.sheet.querySelector('.keynote')?.classList.add('skip');
        return;
      case 'keynote-make': {
        const draft: GameSpec = { name: '', topic: '', genre: '' as GenreId, platform: arg, size: 'small', marketing: 'none', cover: rollCover(), engine: bestEngine(s)?.id };
        this.replace({ kind: 'newGame', step: 1, draft });
        return;
      }
      case 'contracts':
        this.open({ kind: 'contracts' });
        return;
      case 'engines':
        this.open({ kind: 'engines', name: suggestEngineName(s), features: unlockedFeatures(s).map((f) => f.id) });
        return;
      case 'pick-feature':
        if (sheet?.kind === 'engines') {
          sheet.features = sheet.features.includes(arg) ? sheet.features.filter((f) => f !== arg) : [...sheet.features, arg];
          sheet.error = undefined;
          this.renderSheet();
        }
        return;
      case 'engine-random-name':
        if (sheet?.kind === 'engines') {
          sheet.name = suggestEngineName(s);
          this.renderSheet();
        }
        return;
      case 'engine-start':
        if (sheet?.kind === 'engines') {
          const err = startEngine(s, sheet.name, sheet.features);
          if (err) {
            sheet.error = err;
            this.renderSheet();
          } else {
            this.close();
            this.office.cheer(['⚙️', '🔧', "Let's build!"]);
            this.save();
            this.render();
          }
        }
        return;
      case 'goals':
        this.open({ kind: 'goals' });
        return;
      case 'goal-swap':
        if (report(swapGoal(s, Number(arg)))) this.save();
        return;
      case 'store':
        if (sheet?.kind === 'decor') this.replace({ kind: 'store' });
        else this.open({ kind: 'store' });
        return;
      case 'decor':
        if (sheet?.kind === 'store') this.replace({ kind: 'decor' });
        else this.open({ kind: 'decor' });
        return;
      case 'paint-wall':
      case 'paint-floor':
      case 'buy-decor':
      case 'toggle-decor': {
        const err =
          name === 'buy-decor'
            ? buyDecor(s, arg as DecorId, this.ads.view().supporter)
            : name === 'toggle-decor'
              ? toggleDecor(s, arg as DecorId)
              : repaint(s, name === 'paint-wall' ? 'wall' : 'floor', arg);
        if (report(err)) {
          if (name === 'buy-decor') this.office.cheer(['😍', 'Nice!', decorById(arg).icon]);
          this.save();
          if (this.sheet?.kind === 'decor') this.renderSheet();
        }
        return;
      }
      case 'marketing':
        this.open({ kind: 'marketing' });
        return;
      case 'dock-toggle':
        this.dockCompact = this.els.dock.querySelector('.dock-card.compact') === null;
        this.render();
        return;
      case 'expo-results':
        // Tapped inside the marketing page: open() would only queue the results behind it, so nothing seemed to happen.
        // Show them now and come back to marketing when they close (which also skips the post-Expo ad break).
        if (sheet) this.queue.unshift(sheet);
        this.replace({ kind: 'expo' });
        return;
      case 'promo':
      case 'booth':
      case 'push': {
        const err =
          name === 'promo'
            ? runPromo(s, arg as PromoId)
            : name === 'booth'
              ? bookBooth(s, arg as BoothId)
              : pushSales(s, Number(arg.split(':')[0]), arg.split(':')[1] as SalesPushId);
        if (report(err)) {
          this.office.cheer(name === 'push' ? ['📈', 'Sales!', '💸'] : name === 'booth' ? ['🎪', 'Expo!', '🤩'] : ['📣', 'Hype!', '🔥']);
          if (sheet?.kind === 'marketing') this.renderSheet();
        }
        return;
      }
      case 'ad-reward': {
        const id = arg as RewardId;
        if (!report(rewardBlocker(s, id))) return;
        void this.ads.earnReward(id).then((watched) => {
          if (!watched) {
            this.toast(t('Watch the whole ad to get the reward.'), 'info');
          } else if (report(claimReward(s, id))) {
            this.office.cheer(id === 'investor' ? ['💼', '💰', 'Yes!'] : id === 'research' ? ['🔬', '💡', 'Eureka!'] : id === 'headhunter' ? ['🎸', '🔎', 'Rockstar!'] : ['☕', 'Yum!', '⚡']);
            this.save();
          }
          if (this.sheet?.kind === 'store') this.renderSheet();
          this.render();
        });
        return;
      }
      case 'pitch': {
        if (sheet?.kind !== 'newGame') return;
        const draft = sheet.draft;
        if (!report(pitchBlocker(s, draft))) return;
        void this.ads.earnReward('pitch').then((watched) => {
          if (!watched) {
            this.toast(t('Watch the whole ad to pitch to the investors.'), 'info');
          } else if (report(claimPitch(s, draft))) {
            this.toast(t('💼 The investors loved it! They pay the upfront costs when development starts.'), 'good');
            this.office.cheer(['🎤', '💼', 'Funded!']);
            this.vibrate(15);
          }
          if (this.sheet?.kind === 'newGame') this.renderSheet();
        });
        return;
      }
      case 'press-tour': {
        const id = Number(arg);
        if (!report(pressTourBlocker(s, id))) return;
        void this.ads.earnReward('pressTour').then((watched) => {
          if (!watched) {
            this.toast(t('Watch the whole ad to send the game on tour.'), 'info');
          } else if (report(claimPressTour(s, id))) {
            this.office.cheer(['🎤', '📰', 'On tour!']);
            this.vibrate(15);
            this.save();
          }
          if (this.sheet?.kind === 'review' || this.sheet?.kind === 'gameDetail') this.renderSheet();
        });
        return;
      }
      case 'keep-playing':
        if (report(keepPlaying(s))) {
          this.save();
          this.close();
          this.office.cheer(['🔁', 'One more year!', '🥇']);
        }
        return;
      case 'ask-retire':
        this.replace({ kind: 'confirm', text: t('Retire the studio now? The career ends here and its records are saved.'), action: 'retire', confirmLabel: t('Retire') });
        return;
      case 'retire':
        if (report(retireForGood(s))) {
          // Straight from the confirmation to the ending.
          this.sheet = null;
          this.els.sheet.dataset.kind = '';
          this.handle({ type: 'gameOver', reason: 'retired' });
        }
        return;
      case 'bailout':
        void this.ads.earnReward('bailout').then((watched) => {
          if (!watched) {
            this.toast(t('Watch the whole ad to get the bailout.'), 'info');
          } else if (report(claimBailout(s))) {
            this.save();
            this.close();
            this.toast(t("🏦 The bank bailed you out. There won't be another one!"), 'good');
            this.office.cheer(['🏦', '💰', 'Phew!']);
            this.vibrate(25);
          }
          if (this.sheet?.kind === 'gameOver') this.renderSheet();
        });
        return;
      case 'buy': {
        const item = storeItemById(arg);
        const bugsBefore = s.activity?.kind === 'game' ? s.activity.bugs : 0;
        if (report(buyStoreItem(s, item.id))) {
          this.office.cheer(item.cheer);
          if (item.id === 'bugbash' && s.activity?.kind === 'game') {
            // Close the store so the player sees the bug counter drop.
            if (sheet?.kind === 'store') this.close();
            const fixed = bugsBefore - s.activity.bugs;
            window.setTimeout(() => this.bubbles(0, 0, -fixed), 250);
          } else if (sheet?.kind === 'store') {
            this.renderSheet();
          }
        }
        return;
      }
      case 'venture':
        if (report(buyVenture(s, arg as VentureId))) {
          this.office.cheer([ventureById(arg).icon, '🎉', 'Wow!']);
          if (sheet?.kind === 'store') this.renderSheet();
        }
        return;
      case 'acquire':
        if (report(acquireRival(s, arg))) {
          this.office.cheer(['🤝', '🏢', '💼']);
          if (sheet?.kind === 'store') this.renderSheet();
        }
        return;
      case 'contract':
        if (sheet?.kind === 'contracts') this.close();
        report(startContract(s, Number(arg)));
        return;
      case 'polish-mode':
        if (sheet?.kind === 'devComplete') this.close();
        report(setPolishMode(s, arg as PolishMode));
        return;
      case 'polish-start':
        if (sheet?.kind === 'devComplete') this.close();
        return;
      case 'release':
      case 'release-yes': {
        // A buggy game gets marked down, so ask once before shipping it.
        const p = s.activity;
        if (name === 'release' && p?.kind === 'game' && tooBuggy(p)) {
          const bugs = Math.round(p.bugs);
          this.replace({
            kind: 'confirm',
            text: tp(bugs, '{game} still has {n} bug. Reviewers will mark it down. A few more weeks of fixing bugs would help.', '{game} still has {n} bugs. Reviewers will mark it down. A few more weeks of fixing bugs would help.', { game: p.name }),
            action: 'release-yes',
            confirmLabel: tp(bugs, '🚀 Release with {n} bug', '🚀 Release with {n} bugs'),
            keepLabel: t('🐛 Keep fixing bugs'),
          });
          return;
        }
        if (sheet?.kind === 'devComplete' || sheet?.kind === 'confirm') this.sheet = null;
        const r = releaseGame(s);
        if (typeof r === 'string') {
          report(r);
          return;
        }
        this.vibrate(20);
        this.save();
        // The team reacts once the review screen closes.
        const sc = r.game.score;
        this.office.cheer(releaseCelebration(r.game)?.cheer ?? (sc >= 8 ? ['🎉', '🥳', 'Yes!', '🏆'] : sc >= 6 ? ['🙂', 'Not bad', '👍'] : sc >= 4 ? ['😐', 'Meh', '🤷'] : ['😩', 'Ouch', '💔']));
        this.replace({ kind: 'review', report: r, shown: 0 });
        this.render();
        this.reviewTimer = window.setInterval(() => {
          if (this.sheet?.kind !== 'review') return window.clearInterval(this.reviewTimer);
          this.sheet.shown++;
          this.vibrate(10);
          this.renderSheet();
          if (this.sheet.shown >= 4) {
            window.clearInterval(this.reviewTimer);
            this.onReviewsShown(this.sheet.report.game);
          }
        }, 650);
        return;
      }
      case 'skip-reviews':
        if (sheet?.kind === 'review') {
          window.clearInterval(this.reviewTimer);
          sheet.shown = 4;
          this.renderSheet();
          this.onReviewsShown(sheet.report.game);
        }
        return;
      case 'collection-sort': {
        const key = arg as CollectionKey;
        const cur = this.collectionSort;
        this.collectionSort = cur.key === key ? { key, desc: !cur.desc } : { key, desc: collectionDefaultDesc(key) };
        this.vibrate(6);
        this.render();
        return;
      }
      case 'game-detail':
        this.open({ kind: 'gameDetail', id: Number(arg) });
        return;
      case 'share-game': {
        const g = s?.released.find((x) => x.id === Number(arg));
        if (!g || this.sharing) return;
        this.sharing = true;
        void shareGame(s!.studioName, g).then((r) => {
          this.sharing = false;
          if (r === 'downloaded') this.toast(t('📸 Picture saved and the link copied. Post it anywhere!'), 'good');
          else if (r === 'failed') this.toast(t("Couldn't open sharing on this device."), 'bad');
        });
        return;
      }

      // New game wizard
      case 'random-name':
        if (sheet?.kind === 'newGame') {
          if (sheet.draft.genre) sheet.draft.name = randomTitle(sheet.draft.genre, sheet.draft.name, sheet.draft.topic || undefined);
          sheet.nameEdited = false;
          this.renderSheet();
        }
        return;
      case 'reroll-cover':
        if (sheet?.kind === 'newGame') {
          sheet.draft.cover = rollCover();
          this.renderSheet();
        }
        return;
      case 'more-sequels':
        if (sheet?.kind === 'newGame') {
          sheet.allSequels = true;
          this.renderSheet();
        }
        return;
      case 'pick-sequel':
        if (sheet?.kind === 'newGame') {
          const d = sheet.draft;
          const original = arg === 'none' ? undefined : s.released.find((g) => g.id === Number(arg));
          if (original) {
            d.sequelOf = original.id;
            d.topic = original.topic;
            d.genre = original.genre;
            d.name = sequelName(original);
          } else if (d.sequelOf !== undefined) {
            d.sequelOf = undefined;
            d.name = d.genre ? randomTitle(d.genre, undefined, d.topic || undefined) : '';
            sheet.nameEdited = false;
          }
          sheet.error = undefined;
          this.renderSheet();
        }
        return;
      case 'pick-genre':
      case 'pick-topic':
      case 'pick-platform':
      case 'pick-size':
      case 'pick-marketing':
      case 'pick-engine':
        if (sheet?.kind === 'newGame') {
          const d = sheet.draft;
          if (name === 'pick-genre') {
            // The title is chosen after the genre: suggest one that fits, unless the player wrote their own.
            if (d.genre !== arg && !sheet.nameEdited) d.name = randomTitle(arg as GenreId, undefined, d.topic || undefined);
            d.genre = arg as GenreId;
          }
          if (name === 'pick-topic') {
            // ...and it picks up the topic too, once there's a genre to go with it.
            if (d.topic !== arg && d.genre && !sheet.nameEdited) d.name = randomTitle(d.genre, d.name, arg);
            d.topic = arg;
          }
          if (name === 'pick-platform') d.platform = arg;
          if (name === 'pick-engine') d.engine = arg ? Number(arg) : undefined;
          if (name === 'pick-size') d.size = arg as SizeId;
          if (name === 'pick-marketing') d.marketing = arg as MarketingId;
          sheet.error = undefined;
          this.renderSheet();
        }
        return;
      case 'ng-next':
        if (sheet?.kind === 'newGame' && sheet.step < 4) {
          const d = sheet.draft;
          const err = sheet.step === 1 ? (d.genre ? '' : t('Pick a genre.')) : sheet.step === 2 ? (!d.topic ? t('Pick a topic.') : !d.name.trim() ? t('Give your game a name.') : '') : '';
          if (err) {
            sheet.error = err;
          } else {
            sheet.step = (sheet.step + 1) as 2 | 3 | 4;
            sheet.error = undefined;
            if (!availablePlatforms(s).some((p) => p.id === d.platform)) d.platform = 'pc';
          }
          this.replace(sheet);
        }
        return;
      case 'ng-goto':
        if (sheet?.kind === 'newGame') {
          const n = Number(arg);
          if (n >= 1 && n <= 4 && n !== sheet.step && newGameReachable(sheet.draft, n)) {
            sheet.step = n as 1 | 2 | 3 | 4;
            sheet.error = undefined;
            if (!availablePlatforms(s).some((p) => p.id === sheet.draft.platform)) sheet.draft.platform = 'pc';
            this.replace(sheet);
          }
        }
        return;
      case 'ng-back':
        if (sheet?.kind === 'newGame' && sheet.step > 1) {
          sheet.step = (sheet.step - 1) as 1 | 2 | 3;
          sheet.error = undefined;
          this.replace(sheet);
        }
        return;
      case 'ng-focus':
        if (sheet?.kind === 'newGame') {
          const err = validateGame(s, sheet.draft);
          if (err) {
            sheet.error = err;
            this.renderSheet();
          } else {
            this.replace({ kind: 'focus', phase: 0, values: [50, 50, 50], spec: sheet.draft });
          }
        }
        return;
      case 'focus-back':
        if (sheet?.kind === 'focus' && sheet.spec) this.replace({ kind: 'newGame', step: 4, draft: sheet.spec });
        return;
      case 'focus-go':
        if (sheet?.kind === 'focus') {
          const err = sheet.spec ? startGame(s, sheet.spec, sheet.values) : setPhaseFocus(s, sheet.values);
          if (err) {
            sheet.error = err;
            this.renderSheet();
          } else {
            // The guide explains the later phases once.
            if (!sheet.spec && s.guide) markGuideSeen(s, 'phase');
            this.close();
          }
        }
        return;

      // Research & staff
      case 'research':
        report(doResearch(s, arg));
        return;
      case 'rnd':
        report(doRnd(s, arg as RndId));
        return;
      case 'decide': {
        const r = resolveDecision(s, Number(arg));
        if (!r.ok) {
          this.toast(r.error, 'bad');
          return;
        }
        this.close();
        this.toast(r.text, 'info');
        this.save();
        this.render();
        return;
      }
      case 'hire':
        if (report(hire(s, Number(arg)))) this.office.say(Number(arg), '👋 Hi!', 3);
        return;
      case 'headhunt':
        report(startHeadhunt(s));
        return;
      case 'fire': {
        const who = s.staff.find((x) => x.id === Number(arg));
        if (who) this.open({ kind: 'confirm', text: t("Let {name} go? They won't come back.", { name: who.name }), action: 'fire-yes', arg, confirmLabel: t('Let go') });
        return;
      }
      case 'fire-yes':
        this.close();
        report(fire(s, Number(arg)));
        return;
      case 'train': {
        const [id, skill] = arg.split(':');
        if (report(train(s, Number(id), skill as 'design' | 'tech'))) this.toast(t('Training complete: +{n} skill', { n: dec(0.5, 1) }), 'good');
        return;
      }
      case 'office':
        report(upgradeOffice(s));
        return;
    }
  }
}

/** The toast when the office cat picks a lap. */
function catLapText(name: string): string {
  return isYou(name)
    ? t('🐈 The cat curled up on your lap: +30% output while it stays.')
    : t("🐈 The cat curled up on {name}'s lap: +30% output while it stays.", { name: name.split(' ')[0] });
}

/** The founder keeps the default name "You" in the player's language. */
function relabelFounder(state: GameState) {
  for (const s of state.staff) if (s.founder && isYou(s.name)) s.name = t('You');
}
