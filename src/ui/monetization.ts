import { t } from '../i18n';
/**
 * Ads (Google AdMob) and the "Remove ads" and "Supporter Pack" purchases (Google Play Billing).
 * Either purchase turns off interstitials and gives reward-video rewards without the video.
 * Only the Android app shows ads: on the web and itch.io everything here is
 * switched off, and the plugins aren't even loaded.
 */
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';

import admob from '../../admob.json';
import type { RewardId } from '../core/rewards';

/** Every place in the game that plays a reward video: the rewards plus the press tour and the bailout. */
export type RewardPlacement = RewardId | 'pressTour' | 'bailout';
export const REWARD_PLACEMENTS: readonly RewardPlacement[] = ['investor', 'espresso', 'research', 'headhunter', 'pitch', 'pressTour', 'bailout'];
/** Every natural break that can show a full-screen ad. */
export type BreakPlacement = 'reviews' | 'expo' | 'goty';
export const BREAK_PLACEMENTS: readonly BreakPlacement[] = ['reviews', 'expo', 'goty'];

export interface AdmobConfig {
  appId: string;
  rewardedId: string;
  interstitialId: string;
  /**
   * Optional ad units of their own for each placement, so AdMob reports how each one is used.
   * A placement left empty (or missing) uses the shared `rewardedId` / `interstitialId`.
   */
  placements?: {
    rewarded?: Partial<Record<RewardPlacement, string>>;
    interstitial?: Partial<Record<BreakPlacement, string>>;
  };
}

/** Google's sample ad units: always fill, never pay. */
const TEST_REWARDED = 'ca-app-pub-3940256099942544/5224354917';
const TEST_INTERSTITIAL = 'ca-app-pub-3940256099942544/1033173712';
const CONFIG: AdmobConfig = admob;
/**
 * The real ad units live in `admob.json` (they ship inside the app, so they aren't secret).
 * The dev server and pull request builds (`VITE_ADMOB_TEST_ADS`) show Google's test ads instead,
 * because tapping your own real ads can get the AdMob account suspended.
 */
const TEST_ADS = import.meta.env.DEV || !!import.meta.env.VITE_ADMOB_TEST_ADS || !CONFIG.rewardedId;
const TESTING = TEST_ADS;

/** The ad unit a reward video placement plays: its own, else the shared rewarded unit, else Google's test unit. */
export function rewardedUnit(placement: RewardPlacement, config: AdmobConfig = CONFIG, test = TEST_ADS): string {
  if (test || !config.rewardedId) return TEST_REWARDED;
  return config.placements?.rewarded?.[placement]?.trim() || config.rewardedId;
}

/** The ad unit a natural break plays: its own, else the shared interstitial unit, else Google's test unit. */
export function interstitialUnit(placement: BreakPlacement, config: AdmobConfig = CONFIG, test = TEST_ADS): string {
  if (test || !config.interstitialId) return TEST_INTERSTITIAL;
  return config.placements?.interstitial?.[placement]?.trim() || config.interstitialId;
}

/** Loaded ads go stale after an hour (they stop paying), so reload ones that sat unused this long. */
const AD_STALE_MS = 50 * 60 * 1000;

/**
 * Google Play Families policy: the game's audience includes children and there is no age screen, so every
 * player is treated as a child. Ad requests are tagged child-directed (COPPA) and under the age of consent
 * (GDPR), which turns off personalised ads, and only ads rated G (general audiences) are served.
 */
const FAMILY_SAFE_ADS = { tagForChildDirectedTreatment: true, tagForUnderAgeOfConsent: true } as const;

/** How long the "Ad break" notice shows before a full-screen ad, so it never pops up unannounced. */
const AD_BREAK_NOTICE_MS = 1200;

/** The one-time "Remove ads" product, as set up in the Play Console. */
export const REMOVE_ADS_PRODUCT = 'remove_ads';
/** The one-time "Supporter Pack": everything in Remove ads plus exclusive decorations. */
export const SUPPORTER_PRODUCT = 'supporter_pack';
export type ProductId = typeof REMOVE_ADS_PRODUCT | typeof SUPPORTER_PRODUCT;

/** Interstitials are rare: never in the first minutes of a session, and minutes apart. */
const SESSION_GRACE_MS = 3 * 60 * 1000;
const INTERSTITIAL_GAP_MS = 4 * 60 * 1000;
/** And never before the player has released this many games. */
export const INTERSTITIAL_MIN_RELEASES = 3;

const AD_FREE_KEY = 'game-dev-studio/ad-free';
const SUPPORTER_KEY = 'game-dev-studio/supporter';
/** Interstitials this device has shown, and whether the one-time Remove ads offer has been made. */
const ADS_SEEN_KEY = 'game-dev-studio/ads-seen';
const NUDGED_KEY = 'game-dev-studio/ad-nudge';
/** The Remove ads offer pops up once, after this many interstitials. */
export const NUDGE_AFTER_ADS = 3;

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: Play remembers purchases anyway, and the counters just restart.
  }
}

type AdMobModule = typeof import('@capacitor-community/admob');
type PurchasesModule = typeof import('@capgo/native-purchases');

export interface MonetizationView {
  /** Running in the Android app (ads and purchases exist at all). */
  native: boolean;
  /** Per placement, a reward can be claimed now: its video is loaded, or the player bought a pack and needs no video. */
  rewardedReady: Record<RewardPlacement, boolean>;
  /** The player bought "Remove ads" or the Supporter Pack: no interstitials, rewards without videos. */
  adFree: boolean;
  /** The player bought the Supporter Pack (exclusive decorations). */
  supporter: boolean;
  /** The localised prices, once Play has told us. */
  removeAdsPrice?: string;
  supporterPrice?: string;
  /** EEA/UK players must be able to reopen the consent form. */
  privacyOptions: boolean;
  /** A purchase or ad is in progress. */
  busy: boolean;
}

/** On the dev server, `?fake-ads` pretends to be the Android app so the ad and purchase UI can be tried in a browser. */
const FAKE = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('fake-ads');

export class Monetization {
  readonly native = FAKE || Capacitor.isNativePlatform();
  private admob?: AdMobModule;
  private purchases?: PurchasesModule;
  private canRequestAds = false;
  /** Ad units with a loaded ad, and when it loaded (several placements can share one unit). */
  private readonly rewardedLoaded = new Map<string, number>();
  private readonly interstitialLoaded = new Map<string, number>();
  /** Ad units being loaded right now, so one isn't requested twice. */
  private readonly loading = new Set<string>();
  /** Every placement ready, on the dev server with `?fake-ads`. */
  private fakeReady = false;
  private privacyOptions = false;
  private removeAds = false;
  private supporter = false;
  private removeAdsPrice?: string;
  private supporterPrice?: string;
  private busy = false;
  private readonly sessionStart = Date.now();
  private lastAdAt = 0;
  /** Called whenever something the UI shows changes (an ad loaded, a purchase went through). */
  onChange: () => void = () => {};

  constructor() {
    // Remembered from the last time Play answered; the purchase check below confirms it.
    this.removeAds = readKey(AD_FREE_KEY) === '1';
    this.supporter = readKey(SUPPORTER_KEY) === '1';
  }

  private get adFree(): boolean {
    return this.removeAds || this.supporter;
  }

  view(): MonetizationView {
    return {
      native: this.native,
      rewardedReady: Object.fromEntries(
        REWARD_PLACEMENTS.map((p) => [p, this.native && (this.adFree || this.fakeReady || this.rewardedLoaded.has(rewardedUnit(p)))]),
      ) as Record<RewardPlacement, boolean>,
      adFree: this.adFree,
      supporter: this.supporter,
      removeAdsPrice: this.removeAdsPrice,
      supporterPrice: this.supporterPrice,
      privacyOptions: this.privacyOptions,
      busy: this.busy,
    };
  }

  /** Loads the plugins, asks for consent where the law needs it, and preloads ads. Safe to call once at start-up. */
  async init(): Promise<void> {
    if (FAKE) {
      this.fakeReady = true;
      this.privacyOptions = true;
      this.removeAdsPrice = '$2.99';
      this.supporterPrice = '$4.99';
      this.onChange();
      return;
    }
    if (!this.native) return;
    await Promise.allSettled([this.initAds(), this.initPurchases()]);
    this.onChange();
  }

  private async initAds() {
    try {
      this.admob = await import('@capacitor-community/admob');
      const { AdMob, AdmobConsentStatus, MaxAdContentRating } = this.admob;
      // Google's consent form (UMP) for players in the EEA, UK and Switzerland.
      try {
        let consent = await AdMob.requestConsentInfo({ tagForUnderAgeOfConsent: FAMILY_SAFE_ADS.tagForUnderAgeOfConsent });
        if (consent.status === AdmobConsentStatus.REQUIRED && consent.isConsentFormAvailable) consent = await AdMob.showConsentForm();
        this.canRequestAds = consent.canRequestAds;
        this.privacyOptions = String(consent.privacyOptionsRequirementStatus) === 'REQUIRED';
      } catch (e) {
        // The consent check itself failed (offline, or AdMob's "Privacy & messaging" isn't set up for this app).
        // That used to switch ads off for the whole session. Without a consent answer the Ads SDK only
        // serves limited, non-personalised ads where the law needs consent, so carry on.
        console.warn('Ads: consent check failed, loading ads anyway', e);
        this.canRequestAds = true;
      }
      if (!this.canRequestAds) {
        console.warn('Ads: the player has not allowed ads');
        return;
      }
      await AdMob.initialize({ initializeForTesting: TESTING, ...FAMILY_SAFE_ADS, maxAdContentRating: MaxAdContentRating.General });
      this.listen();
      this.loadAllRewarded();
      this.loadAllInterstitials();
    } catch (e) {
      console.warn('Ads unavailable', e);
    }
  }

  private listen() {
    const { AdMob, RewardAdPluginEvents, InterstitialAdPluginEvents } = this.admob!;
    // Shows in `adb logcat` as Capacitor/Console: code 3 is "no fill" (normal for a new AdMob app for a while).
    // Retrying is done per ad unit where it was loaded, below.
    void AdMob.addListener(RewardAdPluginEvents.FailedToLoad, (e) => console.warn('Ads: rewarded video failed to load', e?.code, e?.message));
    void AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, (e) => console.warn('Ads: interstitial failed to load', e?.code, e?.message));
  }

  /** Preloads one video for each distinct ad unit the reward placements use (just one unit until admob.json gives placements their own). */
  private loadAllRewarded() {
    for (const unit of new Set(REWARD_PLACEMENTS.map((p) => rewardedUnit(p)))) void this.loadRewarded(unit);
  }

  private loadAllInterstitials() {
    if (this.adFree) return;
    for (const unit of new Set(BREAK_PLACEMENTS.map((p) => interstitialUnit(p)))) void this.loadInterstitial(unit);
  }

  private async loadRewarded(unit: string) {
    if (!this.admob || !this.canRequestAds || this.loading.has(unit)) return;
    this.loading.add(unit);
    try {
      await this.admob.AdMob.prepareRewardVideoAd({ adId: unit, isTesting: TESTING });
      this.rewardedLoaded.set(unit, Date.now());
      this.refreshWhenStale(unit, () => this.rewardedLoaded, () => this.loadRewarded(unit));
      this.onChange();
    } catch {
      this.rewardedLoaded.delete(unit);
      this.onChange();
      // Try again later rather than hammering the network.
      window.setTimeout(() => void this.loadRewarded(unit), 60_000);
    } finally {
      this.loading.delete(unit);
    }
  }

  private async loadInterstitial(unit: string) {
    if (!this.admob || !this.canRequestAds || this.adFree || this.loading.has(unit)) return;
    this.loading.add(unit);
    try {
      await this.admob.AdMob.prepareInterstitial({ adId: unit, isTesting: TESTING });
      this.interstitialLoaded.set(unit, Date.now());
      this.refreshWhenStale(unit, () => this.interstitialLoaded, () => this.loadInterstitial(unit));
    } catch {
      this.interstitialLoaded.delete(unit);
      window.setTimeout(() => void this.loadInterstitial(unit), 120_000);
    } finally {
      this.loading.delete(unit);
    }
  }

  /** Reloads an ad that is still unused once it's about to go stale. */
  private refreshWhenStale(unit: string, loaded: () => Map<string, number>, reload: () => Promise<void>) {
    const at = loaded().get(unit);
    window.setTimeout(() => {
      if (loaded().get(unit) !== at || this.busy) return;
      loaded().delete(unit);
      void reload();
    }, AD_STALE_MS);
  }

  /**
   * Earns a reward: players who bought a pack get it right away, everyone else watches a video.
   * Resolves true when the reward should be given.
   */
  async earnReward(placement: RewardPlacement): Promise<boolean> {
    if (this.native && this.adFree && !this.busy) return true;
    return this.showRewarded(placement);
  }

  /** Shows a rewarded video. Resolves true only if the player watched it to the end. */
  private async showRewarded(placement: RewardPlacement): Promise<boolean> {
    if (FAKE) return this.fakeAd(true);
    const unit = rewardedUnit(placement);
    if (!this.admob || !this.rewardedLoaded.has(unit) || this.busy) return false;
    const { AdMob, RewardAdPluginEvents } = this.admob;
    this.busy = true;
    this.rewardedLoaded.delete(unit);
    this.onChange();
    const handles: PluginListenerHandle[] = [];
    let rewarded = false;
    try {
      // The plugin's show call only settles when the reward is earned: if the player closes the video
      // early it never settles. Waiting on it alone left `busy` stuck on, which turned off every
      // video and full-screen ad until the app restarted. So finish when the ad closes or fails to show.
      await new Promise<void>((resolve) => {
        void (async () => {
          try {
            handles.push(await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => (rewarded = true)));
            handles.push(await AdMob.addListener(RewardAdPluginEvents.Dismissed, () => resolve()));
            handles.push(await AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => resolve()));
            const item = await AdMob.showRewardVideoAd({ adId: unit });
            if (item && item.amount !== undefined) rewarded = true;
          } catch (e) {
            // Not loaded after all, or failed to show: no reward.
            console.warn('Ads: rewarded video failed to show', e);
            resolve();
          }
        })();
      });
    } finally {
      await Promise.allSettled(handles.map((h) => h.remove()));
      this.busy = false;
      this.lastAdAt = Date.now();
      void this.loadRewarded(unit);
      this.onChange();
    }
    return rewarded;
  }

  /**
   * Maybe shows a full-screen ad at a natural break. Never for ad-free players, early in a session or too often.
   * `announce` runs first and the ad waits a moment, so the player is told an ad is coming (Families policy).
   * Resolves true if an ad was shown.
   */
  async maybeInterstitial(placement: BreakPlacement, releases: number, announce: () => void = () => {}): Promise<boolean> {
    if (FAKE) {
      if (this.adFree || releases < INTERSTITIAL_MIN_RELEASES) return false;
      announce();
      console.info(`[fake-ads] ${placement} interstitial would show now`);
      this.countAd();
      return true;
    }
    const unit = interstitialUnit(placement);
    if (!this.admob || this.adFree || !this.interstitialLoaded.has(unit) || this.busy) return false;
    const now = Date.now();
    if (releases < INTERSTITIAL_MIN_RELEASES) return false;
    if (now - this.sessionStart < SESSION_GRACE_MS || now - this.lastAdAt < INTERSTITIAL_GAP_MS) return false;
    this.busy = true;
    this.interstitialLoaded.delete(unit);
    let shown = false;
    try {
      announce();
      await new Promise((r) => window.setTimeout(r, AD_BREAK_NOTICE_MS));
      await this.admob.AdMob.showInterstitial({ adId: unit });
      shown = true;
      this.countAd();
    } catch {
      // Ignore: no ad this time.
    } finally {
      this.busy = false;
      this.lastAdAt = Date.now();
      void this.loadInterstitial(unit);
    }
    return shown;
  }

  private countAd() {
    writeKey(ADS_SEEN_KEY, String((Number(readKey(ADS_SEEN_KEY)) || 0) + 1));
  }

  /** True once, after the player's NUDGE_AFTER_ADS-th interstitial: time to offer Remove ads. Marks the offer made. */
  takeNudge(): boolean {
    if (!this.native || this.adFree || readKey(NUDGED_KEY) === '1') return false;
    if ((Number(readKey(ADS_SEEN_KEY)) || 0) < NUDGE_AFTER_ADS) return false;
    writeKey(NUDGED_KEY, '1');
    return true;
  }

  /** Reopens Google's consent form so players can change their choice. */
  async showPrivacyOptions(): Promise<void> {
    try {
      await this.admob?.AdMob.showPrivacyOptionsForm();
    } catch (e) {
      console.warn('Privacy options unavailable', e);
    }
  }

  /** Dev only: a pretend ad that takes a moment and always pays out. */
  private async fakeAd(result: boolean): Promise<boolean> {
    this.busy = true;
    this.onChange();
    await new Promise((r) => window.setTimeout(r, 600));
    this.busy = false;
    this.onChange();
    return result;
  }

  // ---------------------------------------------------------------------------
  // Remove ads (Google Play Billing)
  // ---------------------------------------------------------------------------

  private async initPurchases() {
    try {
      this.purchases = await import('@capgo/native-purchases');
      const { NativePurchases, PURCHASE_TYPE } = this.purchases;
      const { isBillingSupported } = await NativePurchases.isBillingSupported();
      if (!isBillingSupported) return;
      await this.refreshOwnership();
      const { products } = await NativePurchases.getProducts({ productIdentifiers: [REMOVE_ADS_PRODUCT, SUPPORTER_PRODUCT], productType: PURCHASE_TYPE.INAPP });
      for (const p of products) {
        if (p.identifier === REMOVE_ADS_PRODUCT) this.removeAdsPrice = p.priceString;
        if (p.identifier === SUPPORTER_PRODUCT) this.supporterPrice = p.priceString;
      }
    } catch (e) {
      console.warn('Purchases unavailable', e);
    }
  }

  /** Asks Play which one-time products this account owns. */
  private async refreshOwnership() {
    if (!this.purchases) return;
    const { NativePurchases, PURCHASE_TYPE } = this.purchases;
    const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
    const owns = (id: ProductId) => purchases.some((p) => p.productIdentifier === id && (p.purchaseState === undefined || p.purchaseState === '1'));
    // If Play can't be reached this throws and the remembered state stays; ads only come back when Play
    // answers that the purchase is gone (a refund).
    this.setOwned(owns(REMOVE_ADS_PRODUCT), owns(SUPPORTER_PRODUCT));
  }

  private setOwned(removeAds: boolean, supporter: boolean) {
    this.removeAds = removeAds;
    this.supporter = supporter;
    writeKey(AD_FREE_KEY, removeAds ? '1' : null);
    writeKey(SUPPORTER_KEY, supporter ? '1' : null);
    this.loadAllInterstitials();
  }

  /** Buys "Remove ads" or the Supporter Pack. Returns an error message, or null on success. */
  async buy(product: ProductId): Promise<string | null> {
    const owned = () => (product === SUPPORTER_PRODUCT ? this.supporter : this.adFree);
    if (FAKE) {
      this.setOwned(this.removeAds || product === REMOVE_ADS_PRODUCT, this.supporter || product === SUPPORTER_PRODUCT);
      this.onChange();
      return null;
    }
    if (!this.purchases) return t('Purchases are only available in the Android app from Google Play.');
    if (owned()) return null;
    const { NativePurchases, PURCHASE_TYPE } = this.purchases;
    this.busy = true;
    this.onChange();
    try {
      const bought = await NativePurchases.purchaseProduct({ productIdentifier: product, productType: PURCHASE_TYPE.INAPP, quantity: 1 });
      if (bought.purchaseState !== undefined && bought.purchaseState !== '1') return t('Your payment is pending. It will switch on once it goes through.');
      this.setOwned(this.removeAds || product === REMOVE_ADS_PRODUCT, this.supporter || product === SUPPORTER_PRODUCT);
      return null;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      return /cancel/i.test(msg) ? t('Purchase cancelled.') : t('The purchase did not go through. Please try again.');
    } finally {
      this.busy = false;
      this.onChange();
    }
  }

  /** Restores purchases after a reinstall or on a new phone. Returns a message for the player. */
  async restore(): Promise<string> {
    if (!this.purchases) return t('Purchases are only available in the Android app from Google Play.');
    try {
      await this.purchases.NativePurchases.restorePurchases();
      await this.refreshOwnership();
      this.onChange();
      if (this.supporter) return t('Supporter Pack restored. Thanks for your support!');
      return this.adFree ? t('Ads removed. Thanks for your support!') : t('No purchases found for this Google account.');
    } catch {
      return t('Could not reach Google Play. Please try again.');
    }
  }
}
