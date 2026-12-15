/*
 * Data definitions (loaded from src/data/*.json) and the runtime entities of
 * the simulation. Defenders and pests are data-driven: a definition lists the
 * abilities it has, and the simulation implements each ability once.
 */

// ---------------------------------------------------------------- definitions

export interface DefenderDef {
  readonly id: string;
  readonly name: string;
  readonly cost: number;
  readonly hp: number;
  /** Seconds before another defender of this type can be placed. */
  readonly cooldown: number;
  readonly description: string;
  /** Advice shown after losing a night that introduced it. */
  readonly tip?: string;
  /** Adds `amount` Ink every `interval` seconds (Inkwell). */
  readonly produce?: { readonly amount: number; readonly interval: number };
  /** Fires a projectile up its own column at the nearest pest above (Band Slinger). */
  readonly shoot?: { readonly damage: number; readonly interval: number; readonly projectileSpeed: number };
  /** Hits the nearest pest in the adjacent cell above (Stapler). */
  readonly melee?: { readonly damage: number; readonly interval: number };
  /** Lights every cell whose distance from it is at most `radius` (Desk Lamp). */
  readonly light?: { readonly radius: number };
  /** Every `interval` seconds pushes pests within `radius` cells back `push` cells (Paper Fan). */
  readonly gust?: { readonly interval: number; readonly radius: number; readonly push: number };
}

export interface PestDef {
  readonly id: string;
  readonly name: string;
  readonly hp: number;
  readonly secondsPerCell: number;
  /** Damage per second dealt to the defender blocking it. */
  readonly chewDps: number;
  /** Endless-mode score for defeating it. */
  readonly points: number;
  /** Endless-mode wave budget cost. */
  readonly threat: number;
  readonly description: string;
  /** Advice shown after losing a night that introduced it. */
  readonly tip?: string;
  /** Flies over defenders instead of stopping to chew them (Lamp Moth). */
  readonly flying?: boolean;
  /** Every `interval` seconds shifts one column toward the brightest column. */
  readonly seekLight?: { readonly interval: number };
  /** Steals Ink while chewing (Ink Leech). */
  readonly inkSteal?: { readonly perSecond: number };
  /** Spawns `count` pests of type `pest` where it dies (Dust Golem). */
  readonly splitOnDeath?: { readonly pest: string; readonly count: number };
  /** Every `interval` seconds switches off the nearest lamp for `duration` seconds. */
  readonly lampKnockout?: { readonly interval: number; readonly duration: number };
  /** Paper Fans cannot push it. */
  readonly pushImmune?: boolean;
  readonly boss?: boolean;
}

export interface BalanceConfig {
  readonly board: { readonly cols: number; readonly rows: number };
  readonly ticksPerSecond: number;
  readonly startInk: number;
  readonly pages: number;
  /** Damage multiplier for hits on pests standing in dark cells. */
  readonly darkDamageMultiplier: number;
  /** Fraction of the cost refunded when a defender is removed. */
  readonly refundRatio: number;
  readonly pest: {
    /** Row coordinate (cell units) where pests appear, above the board. */
    readonly spawnY: number;
    /** Half the body length in cells; a walking pest stops this far from a blocker. */
    readonly bodyRadius: number;
    /** Pests can only be hit once their centre has reached this row coordinate. */
    readonly targetableY: number;
    /** Gusts never push a pest's centre above this row coordinate. */
    readonly pushMinY: number;
    /** Distance in cells between the pests a splitting pest breaks into. */
    readonly splitSpread: number;
  };
  readonly waves: {
    /** Seconds after a cleared board before the next wave starts. */
    readonly breather: number;
    /** Seconds after a wave finished spawning before the next one starts anyway. */
    readonly maxWait: number;
  };
  /** Safety cap: spawning pauses while this many pests are alive. */
  readonly maxLivePests: number;
}

export type ColumnSpec = number | readonly number[] | 'random';

export interface SpawnGroupDef {
  readonly pest: string;
  /** How many to spawn (default 1). */
  readonly count?: number;
  /** Seconds after the wave starts (default 0). */
  readonly at?: number;
  /** Seconds between spawns of this group (default 0). */
  readonly every?: number;
  /** A column, a list cycled through, or "random" (default). */
  readonly col?: ColumnSpec;
}

export interface WaveDef {
  readonly groups: readonly SpawnGroupDef[];
  readonly breather?: number;
  readonly maxWait?: number;
  /** Multiplies the hit points of every pest in the wave (endless scaling). */
  readonly hpMultiplier?: number;
}

export interface Introduction {
  readonly kind: 'defender' | 'pest';
  readonly id: string;
}

export interface NightDef {
  readonly id: number;
  readonly title: string;
  readonly tagline: string;
  readonly seed: number;
  /** Defenders available on this night, in card order. */
  readonly defenders: readonly string[];
  /** What this night introduces: night 1 brings the starting set, later nights exactly one. */
  readonly introduces: readonly Introduction[];
  /** Seconds before the first wave. */
  readonly firstWaveDelay: number;
  readonly waves: readonly WaveDef[];
}

export interface EndlessPestEntry {
  readonly pest: string;
  readonly fromWave: number;
  readonly weight: number;
}

export interface EndlessConfig {
  readonly defenders: readonly string[];
  readonly firstWaveDelay: number;
  readonly breather: number;
  readonly maxWait: number;
  /** Threat budget of wave n: base + perWave * (n - 1) + accel * (n - 1)^2. */
  readonly budget: { readonly base: number; readonly perWave: number; readonly accel: number };
  /** Most pests in one wave, whatever the budget. */
  readonly maxPestsPerWave: number;
  /** Seconds between spawns: max(min, start - decayPerWave * (n - 1)), with +-jitter. */
  readonly spawnInterval: { readonly start: number; readonly min: number; readonly decayPerWave: number; readonly jitter: number };
  /** From wave `fromWave`, pest hit points grow by `perWave` per wave. */
  readonly hpScaling: { readonly fromWave: number; readonly perWave: number };
  readonly pests: readonly EndlessPestEntry[];
  /**
   * A boss leads wave `firstWave` and every `every` waves after it. Boss waves
   * spend `escortShare` of the normal budget on escorts, which follow the boss
   * after `escortDelay` seconds; the boss itself is free.
   */
  readonly boss: {
    readonly pest: string;
    readonly firstWave: number;
    readonly every: number;
    readonly escortShare: number;
    readonly escortDelay: number;
  };
  /** Score bonus for clearing wave n is waveClearBonus * n. */
  readonly waveClearBonus: number;
  /** Endless mode opens once this night has been won (0: always open). */
  readonly unlockAfterNight: number;
}

export interface GameData {
  readonly balance: BalanceConfig;
  readonly defenders: readonly DefenderDef[];
  readonly pests: readonly PestDef[];
  readonly nights: readonly NightDef[];
  readonly endless: EndlessConfig;
  readonly defenderById: ReadonlyMap<string, DefenderDef>;
  readonly pestById: ReadonlyMap<string, PestDef>;
}

// ---------------------------------------------------------------- runtime

export interface Defender {
  readonly uid: number;
  readonly def: DefenderDef;
  readonly col: number;
  readonly row: number;
  hp: number;
  /** Ticks until the next action is ready (0 = ready). */
  timer: number;
  /** Lamps only: ticks left while knocked out by the Great Weevil. */
  disabledTicks: number;
  readonly placedTick: number;
  /** Tick of the last action (shot, staple, gust, Ink), for animation. */
  lastActionTick: number;
}

export interface Pest {
  readonly uid: number;
  readonly def: PestDef;
  /** Current column. Lamp Moths change it while steering. */
  col: number;
  /** Row coordinate of the body centre: cell r spans [r, r + 1). */
  y: number;
  /** Position at the start of the tick, for smooth rendering. */
  prevY: number;
  prevCol: number;
  hp: number;
  readonly maxHp: number;
  /** Hit point multiplier it was spawned with; pests it splits into inherit it. */
  readonly hpScale: number;
  /** 1-based wave the pest belongs to (0 for pests placed directly in tests). */
  readonly wave: number;
  readonly spawnTick: number;
  /** uid of the defender being chewed, or 0. */
  chewing: number;
  steerTimer: number;
  knockoutTimer: number;
  stealCarry: number;
  lastHitTick: number;
  lastPushTick: number;
  /** Set when the pest died or reached the desk; it is removed at the end of the tick. */
  gone: boolean;
}

export interface Projectile {
  readonly uid: number;
  readonly col: number;
  y: number;
  prevY: number;
  readonly damage: number;
  readonly speedPerTick: number;
  readonly ownerUid: number;
  /** Set when it hit something or left the board; removed at the end of the tick. */
  gone: boolean;
}

export type SimStatus = 'running' | 'won' | 'lost';

export type PlaceResult = 'ok' | 'out-of-bounds' | 'occupied' | 'locked' | 'cooldown' | 'no-ink' | 'over';

export type HitSource = 'band' | 'staple';

export type SimEvent =
  | { readonly type: 'placed'; readonly defender: Defender }
  | { readonly type: 'removed'; readonly defender: Defender; readonly refund: number }
  | { readonly type: 'defenderDestroyed'; readonly defender: Defender; readonly by: Pest }
  | { readonly type: 'inkProduced'; readonly defender: Defender; readonly amount: number }
  | { readonly type: 'inkStolen'; readonly pest: Pest; readonly amount: number }
  | { readonly type: 'shot'; readonly defender: Defender; readonly projectile: Projectile }
  | { readonly type: 'staple'; readonly defender: Defender; readonly pest: Pest }
  | { readonly type: 'hit'; readonly pest: Pest; readonly damage: number; readonly dark: boolean; readonly source: HitSource }
  | { readonly type: 'gust'; readonly defender: Defender; readonly pushed: readonly Pest[] }
  | { readonly type: 'pestSpawned'; readonly pest: Pest; readonly fromSplit: boolean }
  | { readonly type: 'pestDied'; readonly pest: Pest; readonly points: number }
  | { readonly type: 'pestSplit'; readonly pest: Pest; readonly children: readonly Pest[] }
  | { readonly type: 'pageEaten'; readonly pest: Pest; readonly pagesLeft: number }
  | { readonly type: 'mothSteered'; readonly pest: Pest; readonly from: number; readonly to: number }
  | { readonly type: 'lampKnockedOut'; readonly lamp: Defender; readonly by: Pest }
  | { readonly type: 'lampRestored'; readonly lamp: Defender }
  | { readonly type: 'unlocked'; readonly defenderId: string }
  | { readonly type: 'waveStarted'; readonly wave: number; readonly total: number | null; readonly boss: boolean }
  | { readonly type: 'waveCleared'; readonly wave: number; readonly bonus: number }
  | { readonly type: 'won' }
  | { readonly type: 'lost' };
