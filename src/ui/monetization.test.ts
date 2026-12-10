import { beforeEach, describe, expect, it, vi } from 'vitest';

// A pretend AdMob plugin that behaves like the real Android one: the show call only settles when
// the reward is earned, and closing the video early only fires the Dismissed event.
type Listener = (e?: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
const emit = (name: string, e?: unknown) => listeners.get(name)?.forEach((f) => f(e));
let onShow: (resolve: (item: { type: string; amount: number }) => void, reject: (e: Error) => void) => void = () => {};
let consentFails = false;

const AdMob = {
  requestConsentInfo: vi.fn(async () => {
    if (consentFails) throw new Error('Publisher misconfiguration');
    return { status: 'NOT_REQUIRED', isConsentFormAvailable: false, canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
  }),
  showConsentForm: vi.fn(),
  initialize: vi.fn(async () => {}),
  prepareRewardVideoAd: vi.fn(async () => ({ adUnitId: 'x' })),
  prepareInterstitial: vi.fn(async () => ({ adUnitId: 'y' })),
  showRewardVideoAd: vi.fn(() => new Promise((resolve, reject) => onShow(resolve, reject))),
  showInterstitial: vi.fn(async () => {}),
  addListener: vi.fn(async (name: string, f: Listener) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name)!.add(f);
    return { remove: async () => void listeners.get(name)!.delete(f) };
  }),
};

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor-community/admob', () => ({
  AdMob,
  AdmobConsentStatus: { REQUIRED: 'REQUIRED' },
  MaxAdContentRating: { General: 'General' },
  RewardAdPluginEvents: { Rewarded: 'reward', Dismissed: 'dismissed', FailedToShow: 'failedToShow', FailedToLoad: 'failedToLoad' },
  InterstitialAdPluginEvents: { FailedToLoad: 'iFailedToLoad' },
}));
vi.mock('@capgo/native-purchases', () => ({
  NativePurchases: { isBillingSupported: async () => ({ isBillingSupported: false }) },
  PURCHASE_TYPE: { INAPP: 'inapp' },
}));

(globalThis as unknown as { window: unknown }).window = globalThis;

const { Monetization, rewardedUnit, interstitialUnit } = await import('./monetization');

async function ready() {
  const m = new Monetization();
  await m.init();
  await new Promise((r) => setTimeout(r, 0));
  return m;
}

describe('rewarded videos', () => {
  beforeEach(() => {
    listeners.clear();
    consentFails = false;
    vi.clearAllMocks();
  });

  it('pays out when the video is watched to the end', async () => {
    const m = await ready();
    onShow = (resolve) => setTimeout(() => {
      emit('reward');
      resolve({ type: 'coins', amount: 1 });
      emit('dismissed');
    });
    expect(await m.earnReward('investor')).toBe(true);
    expect(m.view().busy).toBe(false);
  });

  it('keeps ads working after the player closes a video early', async () => {
    const m = await ready();
    // Closed early: the plugin never settles the show call, it only fires Dismissed.
    onShow = () => setTimeout(() => emit('dismissed'));
    expect(await m.earnReward('investor')).toBe(false);
    expect(m.view().busy).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(m.view().rewardedReady.investor).toBe(true);
    // And the next video still plays.
    onShow = (resolve) => setTimeout(() => {
      emit('reward');
      resolve({ type: 'coins', amount: 1 });
      emit('dismissed');
    });
    expect(await m.earnReward('investor')).toBe(true);
  });

  it('gives up cleanly when a video fails to show', async () => {
    const m = await ready();
    onShow = () => setTimeout(() => emit('failedToShow', { code: 1 }));
    expect(await m.earnReward('investor')).toBe(false);
    expect(m.view().busy).toBe(false);
  });

  it('asks only for family-safe ads (Google Play Families policy)', async () => {
    await ready();
    expect(AdMob.requestConsentInfo).toHaveBeenCalledWith(expect.objectContaining({ tagForUnderAgeOfConsent: true }));
    expect(AdMob.initialize).toHaveBeenCalledWith(expect.objectContaining({ tagForChildDirectedTreatment: true, tagForUnderAgeOfConsent: true, maxAdContentRating: 'General' }));
  });

  it('still loads ads when the consent check fails', async () => {
    consentFails = true;
    const m = await ready();
    expect(AdMob.initialize).toHaveBeenCalled();
    expect(AdMob.prepareRewardVideoAd).toHaveBeenCalled();
    expect(m.view().rewardedReady.investor).toBe(true);
  });
});

describe('ad units per placement', () => {
  const config = {
    appId: 'app',
    rewardedId: 'shared-rewarded',
    interstitialId: 'shared-interstitial',
    placements: { rewarded: { investor: 'investor-unit', bailout: ' ' }, interstitial: { goty: 'goty-unit' } },
  };

  it('uses a placement\'s own unit, else the shared one', () => {
    expect(rewardedUnit('investor', config, false)).toBe('investor-unit');
    expect(rewardedUnit('espresso', config, false)).toBe('shared-rewarded');
    expect(rewardedUnit('bailout', config, false)).toBe('shared-rewarded');
    expect(interstitialUnit('goty', config, false)).toBe('goty-unit');
    expect(interstitialUnit('reviews', config, false)).toBe('shared-interstitial');
  });

  it('works with the old admob.json that has no placements', () => {
    const { placements: _, ...old } = config;
    expect(rewardedUnit('pitch', old, false)).toBe('shared-rewarded');
    expect(interstitialUnit('expo', old, false)).toBe('shared-interstitial');
  });

  it('plays Google\'s test ads in test builds, whatever the placement', () => {
    expect(rewardedUnit('investor', config, true)).toBe(rewardedUnit('pitch', config, true));
    expect(interstitialUnit('goty', config, true)).toBe(interstitialUnit('reviews', config, true));
    expect(rewardedUnit('investor', { ...config, rewardedId: '' }, false)).toBe(rewardedUnit('pitch', config, true));
  });

  it('shows the video loaded for the placement\'s unit', async () => {
    listeners.clear();
    vi.clearAllMocks();
    const m = await ready();
    onShow = (resolve) => setTimeout(() => {
      emit('reward');
      resolve({ type: 'coins', amount: 1 });
      emit('dismissed');
    });
    expect(await m.earnReward('pressTour')).toBe(true);
    const unit = rewardedUnit('pressTour');
    expect(AdMob.showRewardVideoAd).toHaveBeenCalledWith({ adId: unit });
    expect(AdMob.prepareRewardVideoAd).toHaveBeenCalledWith(expect.objectContaining({ adId: unit }));
  });
});
