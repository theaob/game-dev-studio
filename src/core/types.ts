import type { Keynote } from './keynote';
import type { GoalsState } from './goals';
import type { PendingDecision } from './events';

export type GenreId = 'action' | 'adventure' | 'rpg' | 'simulation' | 'strategy' | 'puzzle' | 'casual' | 'platformer' | 'shooter' | 'rhythm';
export type SizeId = 'small' | 'medium' | 'large';
export type MarketingId = 'none' | 'ads' | 'campaign' | 'global';

export interface Staff {
  id: number;
  name: string;
  design: number; // 1..10
  tech: number; // 1..10
  speed: number; // 0.7..1.4 multiplier
  salary: number; // per month
  founder?: boolean;
  hiredWeek: number;
  /** Weeks left "in the zone" (boosted output). Absent or 0 = normal. */
  zone?: number;
  /** Found by a headhunter: rare skills, faster, paid a premium. */
  rockstar?: boolean;
  /** Week a rival last tried to hire them away (see events.ts). */
  poachedWeek?: number;
}

export interface GameSpec {
  name: string;
  topic: string;
  genre: GenreId;
  platform: string;
  size: SizeId;
  marketing: MarketingId;
  /** Id of the released game this is a sequel to. */
  sequelOf?: number;
  /** Seed for the game's box cover art (see ui/cover.ts); absent on older saves. */
  cover?: number;
  /** Id of the studio's custom engine it's made with (see engines.ts); absent = no engine, basic tools only. */
  engine?: number;
  /** Upfront fee investors pledged after an elevator pitch (see rewards.ts); only while setting up a new game. */
  backing?: number;
}

/** Fix bugs, add design or tech points, or rework the game to shift points towards the genre's ideal split. */
export type PolishMode = 'bugs' | 'design' | 'tech' | 'rework';

export interface GameProject extends GameSpec {
  kind: 'game';
  startedWeek: number;
  /** Development weeks per phase (3 phases). */
  phaseWeeks: number;
  /** 0..2 = development phases, 3 = polishing (finished, awaiting release). */
  phase: number;
  weekInPhase: number;
  /** focus[phase][area] — raw slider values 0..100. */
  focus: number[][];
  awaitingFocus: boolean;
  polishWeeks: number;
  /** Team size added up over each development week, for the average (absent on older saves). */
  teamWeeks?: number;
  /** What the team works on while polishing (default: fixing bugs). */
  polishMode?: PolishMode;
  /** Weeks spent polishing design or tech; each one yields less than the last. */
  pointPolishWeeks?: number;
  /** Hype built by marketing during development (0..100), and the promos already run. */
  hype?: number;
  promos?: string[];
  /** Hype from the fans of a beloved original: the game's hype never fades below it. */
  fanHype?: number;
  /** Money spent on the game so far, by kind. */
  spend?: Spend;
  design: number;
  tech: number;
  bugs: number;
  /** Design/tech points produced per area (9 areas). */
  areaPoints: number[];
  /** Points contributed by each staff id, used for XP. */
  contrib: Record<number, { design: number; tech: number }>;
  /** Upfront money spent (license, size, marketing). */
  cost: number;
  /** Share of sales a publisher keeps, if one funded the game (see events.ts). */
  publisherCut?: number;
}

export interface ContractOffer {
  id: number;
  title: string;
  weeks: number;
  pay: number;
  rp: number;
}

export interface ContractJob {
  kind: 'contract';
  offer: ContractOffer;
  weeksDone: number;
}

/** A custom engine the studio built from the engine features it researched (see engines.ts). */
export interface Engine {
  id: number;
  name: string;
  /** Research ids of the engine features built into it. */
  features: string[];
  builtWeek: number;
}

/** Building a custom engine: the whole team works on it, like on a game, but there's nothing to sell. */
export interface EngineProject {
  kind: 'engine';
  name: string;
  features: string[];
  startedWeek: number;
  weeks: number;
  weeksDone: number;
  cost: number;
}

export type Activity = GameProject | ContractJob | EngineProject;

export interface ReleasedGame extends GameSpec {
  id: number;
  releaseWeek: number;
  devWeeks: number;
  design: number;
  tech: number;
  bugs: number;
  ppw: number;
  score: number;
  reviews: number[];
  targetUnits: number;
  unitsSold: number;
  revenue: number;
  weeksOnMarket: number;
  fansGained: number;
  unitPrice: number;
  cost: number;
  /** Part number in its series: 1 for an original, 2 for its sequel, and so on. */
  series?: number;
  /** Hype at launch, and the post-launch pushes used on it. */
  hype?: number;
  pushes?: string[];
  /** The free press tour (a reward video) was used on it. */
  pressTour?: boolean;
  /** Special recognition for a great score ('choice' or 'masterpiece'), see acclaim.ts. */
  acclaim?: string;
  /** Year it was named Game of the Year. */
  goty?: number;
  /** Everything spent on the game (saves from before this was tracked only have `cost`). */
  spend?: Spend;
  /** Copies sold and money made in each week on the market. */
  weekly?: { units: number[]; revenue: number[] };
  /** Share of sales a publisher keeps, if one funded the game (see events.ts). */
  publisherCut?: number;
}

export interface Spend {
  /** Production budget and dev kit license. */
  budget: number;
  /** Ad campaign, promos, GameExpo booth and post-launch pushes. */
  marketing: number;
  /** Salaries and rent while the team worked on it. */
  team: number;
}

export interface Knowledge {
  /** "topic|genre" -> fit level 0..4 (4 = a perfect combo) */
  combos: Record<string, number>;
  /** genre -> which of the 9 area importances are revealed */
  areas: Record<string, boolean[]>;
  /** genre -> design/tech balance revealed */
  balance: Record<string, boolean>;
}

export type NoticeKind = 'info' | 'good' | 'bad';

export interface Notice {
  week: number;
  text: string;
  kind: NoticeKind;
}

export interface GameState {
  version: number;
  rng: number;
  week: number;
  studioName: string;
  cash: number;
  fans: number;
  rp: number;
  officeLevel: number;
  staff: Staff[];
  candidates: Staff[];
  nextId: number;
  researched: string[];
  topics: string[];
  licenses: string[];
  activity: Activity | null;
  contractOffers: ContractOffer[];
  released: ReleasedGame[];
  knowledge: Knowledge;
  notices: Notice[];
  bestPPW: number;
  totalRevenue: number;
  debtStrikes: number;
  over: null | 'bankrupt' | 'retired';
  /**
   * Kept playing past the last year, for high scores only: no new platforms or research
   * arrive, the market stays as it was when the timeline ended, and the studio retires
   * whenever the player says (or goes bankrupt).
   */
  endless?: boolean;
  /** Active store boosts and the game-development weeks they have left. */
  boosts?: Partial<Record<string, number>>;
  /** Permanent store upgrades bought. */
  upgrades?: string[];
  /** The studio cat: whose lap it's on (boosting them), and how long until it wants another lap. */
  cat?: CatState;
  /** This year's GameExpo booth booking, what it cost and, once the expo has run, what it did. */
  expo?: { year: number; booth: string; price?: number; report?: ExpoReport };
  /** Industry news: this year's trend, rival releases and headlines. */
  industry?: IndustryState;
  /** A headhunter's search for a rockstar developer, with the weeks it has left. */
  headhunt?: { weeks: number };
  /** Studio goals: the three on the board, and how many are done (see goals.ts). */
  goals?: GoalsState;
  /** Week each ad reward was last claimed (Android app only). */
  adRewards?: Partial<Record<string, number>>;
  /** The one-time bankruptcy bailout (watched a video to escape the first bankruptcy). */
  bailoutUsed?: boolean;
  /** The studio's look: paint ids (absent = the office's own colours) and decorations. */
  decor?: DecorState;
  /** Big late-game investments bought (see ventures.ts). */
  ventures?: string[];
  /** Rival studios bought out. */
  acquired?: string[];
  /** Custom engines the studio has built, oldest first (absent on saves from before engines were built). */
  engines?: Engine[];
  /** Levels of the never-ending R&D projects (see rnd.ts). */
  rnd?: Partial<Record<string, number>>;
  /** The guided first game: the cards already dismissed, and whether it's finished or skipped (see guide.ts). */
  guide?: { seen?: string[]; done?: boolean };
  /** A decision event waiting for the player, and the week of the last one (see events.ts). */
  decision?: PendingDecision;
  lastDecisionWeek?: number;
  lastDecisionId?: string;
}

export interface DecorState {
  wall?: string;
  floor?: string;
  /** Decorations bought, and the ones on show. */
  owned?: string[];
  placed?: string[];
}

export interface Headline {
  week: number;
  icon: string;
  text: string;
  kind: NoticeKind;
}

export interface RivalGame {
  week: number;
  studio: string;
  name: string;
  genre: GenreId;
  topic: string;
  score: number;
}

export interface IndustryState {
  /** This year's hot genre and topic. */
  trend?: { year: number; genre: GenreId; topic: string };
  headlines: Headline[];
  rivalGames: RivalGame[];
}

export interface CatState {
  lap?: { staffId: number; weeks: number };
  /** Weeks of alone time left before the cat will sit on a lap again. */
  cooldown?: number;
}

/** What a GameExpo booth did for the studio. */
export interface ExpoReport {
  year: number;
  booth: string;
  /** What the booth cost (missing on saves from before this was tracked). */
  price?: number;
  /** The game in development that was on show, if any. */
  game?: string;
  hypeBefore?: number;
  hypeAfter?: number;
  fansBefore: number;
  fansAfter: number;
}

/** Insight lines shown after a release. */
export interface ReleaseReport {
  game: ReleasedGame;
  insights: { text: string; kind: NoticeKind }[];
  rpEarned: number;
}

export type SimEvent =
  | { type: 'points'; design: number; tech: number; bugs: number }
  | { type: 'needFocus'; phase: number }
  | { type: 'zone'; staffId: number; name: string }
  | { type: 'devComplete' }
  | { type: 'contractDone'; offer: ContractOffer }
  | { type: 'engineDone'; engine: Engine }
  | { type: 'notice'; notice: Notice }
  | { type: 'gameOver'; reason: 'bankrupt' | 'retired' }
  | { type: 'catLap'; staffId: number; name: string }
  | { type: 'catLeft'; staffId: number }
  | { type: 'expo'; report: ExpoReport }
  | { type: 'keynote'; keynote: Keynote }
  | { type: 'decision'; decision: PendingDecision };
