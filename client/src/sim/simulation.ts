import { GAME_DATA } from './data';
import { chooseSteerColumn, columnBrightness, computeLight, type LightSource } from './light';
import { Rng, randomSeed } from './rng';
import type {
  Defender,
  DefenderDef,
  GameData,
  HitSource,
  NightDef,
  Pest,
  PestDef,
  PlaceResult,
  Projectile,
  SimEvent,
  SimStatus,
} from './types';
import {
  WaveDirector,
  emptyPlan,
  endlessPlan,
  nightPlan,
  type ResolvedSpawn,
  type ResolvedWave,
  type UpcomingSpawn,
  type WavePlan,
} from './waves';

/*
 * The game rules, with no rendering. The simulation advances in fixed ticks
 * (ticksPerSecond in balance.json, 60 by default) and draws every random
 * number from one seeded generator, so a run replays exactly from its seed
 * and the inputs. The Phaser scene reads the public state to draw it and
 * drains events to play effects and sounds.
 *
 * Board coordinates: columns (aisles) 0..cols-1 from the left, rows 0..rows-1
 * from the top. Pests walk down toward the reading desk below the last row. A
 * pest's `y` is the row coordinate of its body centre, so cell r spans
 * [r, r + 1); it reaches the desk when y >= rows.
 */

export type SimMode =
  | { readonly kind: 'night'; readonly night: NightDef }
  | { readonly kind: 'endless' }
  /** No waves: pests are placed with spawnPest(). Used by tests and the benchmark. */
  | { readonly kind: 'sandbox' };

export interface SimOptions {
  readonly mode: SimMode;
  readonly data?: GameData;
  /** Seed for the random generator. Nights default to their own seed, other modes to a random one. */
  readonly seed?: number;
  /** Defenders that start locked (the tutorial unlocks them one at a time). */
  readonly locked?: readonly string[];
}

export interface SimStats {
  pestsDefeated: number;
  defendersPlaced: number;
  defendersLost: number;
  inkEarned: number;
  inkSpent: number;
  inkRefunded: number;
  inkStolen: number;
  pagesEaten: number;
  damageDealt: number;
}

/** Tolerance for comparing positions that were computed by repeated addition. */
const EPSILON = 1e-6;

export class Simulation {
  readonly data: GameData;
  readonly mode: SimMode;
  readonly seed: number;
  readonly cols: number;
  readonly rows: number;
  readonly tps: number;
  /** Defender ids usable in this run, in card order. */
  readonly roster: readonly string[];
  readonly defenders: Defender[] = [];
  readonly pests: Pest[] = [];
  readonly projectiles: Projectile[] = [];
  readonly waves: WaveDirector;
  readonly stats: SimStats = {
    pestsDefeated: 0,
    defendersPlaced: 0,
    defendersLost: 0,
    inkEarned: 0,
    inkSpent: 0,
    inkRefunded: 0,
    inkStolen: 0,
    pagesEaten: 0,
    damageDealt: 0,
  };

  /** Ticks completed so far. */
  tick = 0;
  ink: number;
  pages: number;
  score = 0;
  status: SimStatus = 'running';
  /** Changes whenever the light map changes, so renderers can cache it. */
  lightVersion = 0;

  readonly #rng: Rng;
  readonly #grid: (Defender | null)[];
  #light: Uint8Array;
  #brightness: number[];
  readonly #cooldowns = new Map<string, number>();
  readonly #locked: Set<string>;
  #events: SimEvent[] = [];
  #nextUid = 1;
  readonly #liveByWave = new Map<number, number>();
  readonly #clearedWaves = new Set<number>();
  #lowestUnclearedWave = 1;

  constructor(options: SimOptions) {
    const data = options.data ?? GAME_DATA;
    this.data = data;
    this.mode = options.mode;
    this.cols = data.balance.board.cols;
    this.rows = data.balance.board.rows;
    this.tps = data.balance.ticksPerSecond;
    this.ink = data.balance.startInk;
    this.pages = data.balance.pages;

    let plan: WavePlan;
    let roster: readonly string[];
    let defaultSeed: number;
    switch (options.mode.kind) {
      case 'night':
        plan = nightPlan(options.mode.night, data);
        roster = options.mode.night.defenders;
        defaultSeed = options.mode.night.seed;
        break;
      case 'endless':
        plan = endlessPlan(data);
        roster = data.endless.defenders;
        defaultSeed = randomSeed();
        break;
      case 'sandbox':
        plan = emptyPlan(data);
        roster = data.defenders.map((def) => def.id);
        defaultSeed = randomSeed();
        break;
    }
    this.roster = roster;
    this.seed = (options.seed ?? defaultSeed) >>> 0;
    this.#rng = new Rng(this.seed);
    this.waves = new WaveDirector(plan, data, this.#rng);
    this.#grid = new Array<Defender | null>(this.cols * this.rows).fill(null);
    this.#light = new Uint8Array(this.cols * this.rows);
    this.#brightness = new Array<number>(this.cols).fill(0);
    this.#locked = new Set((options.locked ?? []).filter((id) => roster.includes(id)));
    for (const id of roster) {
      if (!data.defenderById.has(id)) {
        throw new Error(`Unknown defender "${id}" in roster`);
      }
      this.#cooldowns.set(id, 0);
    }
  }

  // ------------------------------------------------------------ queries

  get seconds(): number {
    return this.tick / this.tps;
  }

  /** How many lamps light each cell; index row * cols + col. Do not modify. */
  get light(): Uint8Array {
    return this.#light;
  }

  isLit(col: number, row: number): boolean {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return false;
    }
    return (this.#light[row * this.cols + col] ?? 0) > 0;
  }

  /** Whether the pest stands in a lit cell (and so takes full damage). */
  isPestLit(pest: Pest): boolean {
    return this.isLit(pest.col, Math.floor(pest.y));
  }

  defenderAt(col: number, row: number): Defender | null {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return null;
    }
    return this.#grid[row * this.cols + col] ?? null;
  }

  isLocked(id: string): boolean {
    return !this.roster.includes(id) || this.#locked.has(id);
  }

  /** Ticks until a defender of this type can be placed again. */
  cooldownTicks(id: string): number {
    return this.#cooldowns.get(id) ?? 0;
  }

  /** 1 right after placing, falling to 0 when the type is ready again. */
  cooldownFraction(id: string): number {
    const def = this.data.defenderById.get(id);
    const total = def === undefined ? 0 : Math.round(def.cooldown * this.tps);
    return total === 0 ? 0 : this.cooldownTicks(id) / total;
  }

  refundFor(defender: Defender): number {
    return Math.floor(defender.def.cost * this.data.balance.refundRatio);
  }

  canPlace(id: string, col: number, row: number): PlaceResult {
    if (this.status !== 'running') {
      return 'over';
    }
    const def = this.data.defenderById.get(id);
    if (def === undefined || this.isLocked(id)) {
      return 'locked';
    }
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return 'out-of-bounds';
    }
    if (this.defenderAt(col, row) !== null) {
      return 'occupied';
    }
    if (this.cooldownTicks(id) > 0) {
      return 'cooldown';
    }
    if (this.ink < def.cost) {
      return 'no-ink';
    }
    return 'ok';
  }

  /** Pests about to enter, for warning markers. */
  upcomingSpawns(withinSeconds: number): UpcomingSpawn[] {
    return this.waves.upcoming(this.tick, Math.round(withinSeconds * this.tps));
  }

  /** Seconds until the next wave starts, or null if none is scheduled. */
  secondsToNextWave(): number | null {
    const next = this.waves.nextWaveTick;
    return next === null ? null : Math.max(0, next - this.tick) / this.tps;
  }

  // ------------------------------------------------------------ player actions

  place(id: string, col: number, row: number): PlaceResult {
    const result = this.canPlace(id, col, row);
    if (result !== 'ok') {
      return result;
    }
    const def = this.#defenderDef(id);
    this.ink -= def.cost;
    this.stats.inkSpent += def.cost;
    this.stats.defendersPlaced++;
    this.#cooldowns.set(id, Math.round(def.cooldown * this.tps));
    const defender: Defender = {
      uid: this.#nextUid++,
      def,
      col,
      row,
      hp: def.hp,
      timer: def.produce ? Math.round(def.produce.interval * this.tps) : 0,
      disabledTicks: 0,
      placedTick: this.tick,
      lastActionTick: -1,
    };
    this.defenders.push(defender);
    this.#grid[row * this.cols + col] = defender;
    if (def.light) {
      this.#updateLight();
    }
    this.#emit({ type: 'placed', defender });
    return 'ok';
  }

  /** Removes the defender in the cell and refunds part of its cost. Returns the refund, or null if nothing was removed. */
  remove(col: number, row: number): number | null {
    if (this.status !== 'running') {
      return null;
    }
    const defender = this.defenderAt(col, row);
    if (defender === null) {
      return null;
    }
    const refund = this.refundFor(defender);
    this.ink += refund;
    this.stats.inkRefunded += refund;
    this.#detach(defender);
    this.#emit({ type: 'removed', defender, refund });
    return refund;
  }

  /** Makes a locked defender placeable. Returns false if it was not locked. */
  unlock(id: string): boolean {
    if (!this.#locked.delete(id)) {
      return false;
    }
    this.#emit({ type: 'unlocked', defenderId: id });
    return true;
  }

  /** Starts the next wave now instead of waiting. Returns false if no wave is waiting. */
  callNextWave(): boolean {
    return this.status === 'running' && this.waves.callNextWave(this.tick);
  }

  /** Puts a pest on the board directly (tests and the benchmark). */
  spawnPest(id: string, col: number, y = this.data.balance.pest.spawnY): Pest {
    const def = this.data.pestById.get(id);
    if (def === undefined) {
      throw new Error(`Unknown pest "${id}"`);
    }
    if (!Number.isInteger(col) || col < 0 || col >= this.cols) {
      throw new RangeError(`Column ${col} is off the board`);
    }
    return this.#addPest(def, col, y, 0, 1, false);
  }

  /** Returns and clears the events since the last call. */
  drainEvents(): SimEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }

  // ------------------------------------------------------------ the tick

  /** Advances the game by one fixed tick. Does nothing once the run is over. */
  step(): void {
    if (this.status !== 'running') {
      return;
    }
    for (const pest of this.pests) {
      pest.prevY = pest.y;
      pest.prevCol = pest.col;
    }
    for (const projectile of this.projectiles) {
      projectile.prevY = projectile.y;
    }
    this.#tickCooldowns();
    this.#tickLamps();
    this.#runWaves();
    this.#actDefenders();
    this.#moveProjectiles();
    this.#movePests();
    this.#sweep();
    this.#checkProgress();
    this.tick++;
  }

  /** Runs up to `ticks` ticks, stopping early when the run ends. Returns the ticks run. */
  advance(ticks: number): number {
    let ran = 0;
    while (ran < ticks && this.status === 'running') {
      this.step();
      ran++;
    }
    return ran;
  }

  // ------------------------------------------------------------ internals

  #emit(event: SimEvent): void {
    this.#events.push(event);
  }

  #defenderDef(id: string): DefenderDef {
    const def = this.data.defenderById.get(id);
    if (def === undefined) {
      throw new Error(`Unknown defender "${id}"`);
    }
    return def;
  }

  #ticks(seconds: number): number {
    return Math.max(1, Math.round(seconds * this.tps));
  }

  #updateLight(): void {
    const sources: LightSource[] = [];
    for (const defender of this.defenders) {
      if (defender.def.light && defender.disabledTicks === 0) {
        sources.push({ col: defender.col, row: defender.row, radius: defender.def.light.radius });
      }
    }
    this.#light = computeLight(this.cols, this.rows, sources);
    this.#brightness = columnBrightness(this.#light, this.cols, this.rows);
    this.lightVersion++;
  }

  /** Takes a defender off the board (removed by the player or destroyed). */
  #detach(defender: Defender): void {
    const index = this.defenders.indexOf(defender);
    if (index >= 0) {
      this.defenders.splice(index, 1);
    }
    const cell = defender.row * this.cols + defender.col;
    if (this.#grid[cell] === defender) {
      this.#grid[cell] = null;
    }
    for (const pest of this.pests) {
      if (pest.chewing === defender.uid) {
        pest.chewing = 0;
      }
    }
    if (defender.def.light) {
      this.#updateLight();
    }
  }

  #addPest(def: PestDef, col: number, y: number, wave: number, hpScale: number, fromSplit: boolean): Pest {
    const maxHp = def.hp * hpScale;
    const pest: Pest = {
      uid: this.#nextUid++,
      def,
      col,
      y,
      prevY: y,
      prevCol: col,
      hp: maxHp,
      maxHp,
      hpScale,
      wave,
      spawnTick: this.tick,
      chewing: 0,
      steerTimer: def.seekLight ? this.#ticks(def.seekLight.interval) : 0,
      knockoutTimer: def.lampKnockout ? this.#ticks(def.lampKnockout.interval) : 0,
      stealCarry: 0,
      lastHitTick: -1,
      lastPushTick: -1,
      gone: false,
    };
    this.pests.push(pest);
    this.#liveByWave.set(wave, (this.#liveByWave.get(wave) ?? 0) + 1);
    this.#emit({ type: 'pestSpawned', pest, fromSplit });
    return pest;
  }

  #tickCooldowns(): void {
    for (const [id, ticks] of this.#cooldowns) {
      if (ticks > 0) {
        this.#cooldowns.set(id, ticks - 1);
      }
    }
  }

  #tickLamps(): void {
    let changed = false;
    for (const defender of this.defenders) {
      if (defender.disabledTicks > 0) {
        defender.disabledTicks--;
        if (defender.disabledTicks === 0) {
          changed = true;
          this.#emit({ type: 'lampRestored', lamp: defender });
        }
      }
    }
    if (changed) {
      this.#updateLight();
    }
  }

  #runWaves(): void {
    const spawnY = this.data.balance.pest.spawnY;
    this.waves.update(this.tick, this.pests.length, this.data.balance.maxLivePests, {
      waveStarted: (wave: ResolvedWave) => {
        this.#emit({ type: 'waveStarted', wave: wave.number, total: this.waves.total, boss: wave.boss });
      },
      spawn: (spawn: ResolvedSpawn, wave: ResolvedWave) => {
        this.#addPest(spawn.pest, spawn.col, spawnY, wave.number, wave.hpScale, false);
      },
    });
  }

  #actDefenders(): void {
    for (const defender of this.defenders) {
      if (defender.timer > 0) {
        defender.timer--;
      }
      if (defender.timer > 0) {
        continue;
      }
      const def = defender.def;
      if (def.produce) {
        this.ink += def.produce.amount;
        this.stats.inkEarned += def.produce.amount;
        defender.timer = this.#ticks(def.produce.interval);
        defender.lastActionTick = this.tick;
        this.#emit({ type: 'inkProduced', defender, amount: def.produce.amount });
      } else if (def.shoot) {
        if (this.#hasShotTarget(defender)) {
          const y = defender.row + 0.5;
          const projectile: Projectile = {
            uid: this.#nextUid++,
            col: defender.col,
            y,
            prevY: y,
            damage: def.shoot.damage,
            speedPerTick: def.shoot.projectileSpeed / this.tps,
            ownerUid: defender.uid,
            gone: false,
          };
          this.projectiles.push(projectile);
          defender.timer = this.#ticks(def.shoot.interval);
          defender.lastActionTick = this.tick;
          this.#emit({ type: 'shot', defender, projectile });
        }
      } else if (def.melee) {
        const target = this.#meleeTarget(defender);
        if (target !== null) {
          defender.timer = this.#ticks(def.melee.interval);
          defender.lastActionTick = this.tick;
          this.#emit({ type: 'staple', defender, pest: target });
          this.#damagePest(target, def.melee.damage, 'staple');
        }
      } else if (def.gust) {
        this.#tryGust(defender, def.gust.radius, def.gust.push, def.gust.interval);
      }
    }
  }

  #isTargetable(pest: Pest): boolean {
    return !pest.gone && pest.y >= this.data.balance.pest.targetableY;
  }

  /** A slinger fires while some pest is in its column above its centre. */
  #hasShotTarget(defender: Defender): boolean {
    const limit = defender.row + 0.5;
    for (const pest of this.pests) {
      if (pest.col === defender.col && pest.y <= limit && this.#isTargetable(pest)) {
        return true;
      }
    }
    return false;
  }

  /** The front-most pest whose centre is in the cell directly above. */
  #meleeTarget(defender: Defender): Pest | null {
    const row = defender.row - 1;
    let best: Pest | null = null;
    for (const pest of this.pests) {
      if (pest.col !== defender.col || Math.floor(pest.y) !== row || !this.#isTargetable(pest)) {
        continue;
      }
      if (best === null || pest.y > best.y) {
        best = pest;
      }
    }
    return best;
  }

  #tryGust(fan: Defender, radius: number, push: number, interval: number): void {
    const limit = radius * radius;
    const inRange: Pest[] = [];
    for (const pest of this.pests) {
      if (pest.def.pushImmune || !this.#isTargetable(pest)) {
        continue;
      }
      const dc = pest.col - fan.col;
      const dr = Math.floor(pest.y) - fan.row;
      if (dc * dc + dr * dr <= limit) {
        inRange.push(pest);
      }
    }
    if (inRange.length === 0) {
      return;
    }
    const pushMinY = this.data.balance.pest.pushMinY;
    const pushed: Pest[] = [];
    for (const pest of inRange) {
      let lowest = Math.max(pest.y - push, pushMinY);
      if (!pest.def.flying) {
        lowest = Math.max(lowest, this.#pushLimit(pest));
      }
      const y = Math.min(pest.y, lowest);
      if (y < pest.y - EPSILON) {
        pest.y = y;
        pest.chewing = 0;
        pest.lastPushTick = this.tick;
        pushed.push(pest);
      }
    }
    fan.timer = this.#ticks(interval);
    fan.lastActionTick = this.tick;
    this.#emit({ type: 'gust', defender: fan, pushed });
  }

  /** The highest a walking pest can be pushed without backing into a defender behind it. */
  #pushLimit(pest: Pest): number {
    const radius = this.data.balance.pest.bodyRadius;
    for (let row = Math.floor(pest.y - radius + EPSILON) - 1; row >= 0; row--) {
      if (this.defenderAt(pest.col, row) !== null) {
        return row + 1 + radius;
      }
    }
    return -Infinity;
  }

  #moveProjectiles(): void {
    for (const projectile of this.projectiles) {
      if (projectile.gone) {
        continue;
      }
      const from = projectile.y;
      const to = from - projectile.speedPerTick;
      projectile.y = to;
      const target = this.#firstPestInPath(projectile.col, to, from);
      if (target !== null) {
        projectile.gone = true;
        this.#damagePest(target, projectile.damage, 'band');
      } else if (to < this.data.balance.pest.spawnY - 1) {
        projectile.gone = true;
      }
    }
  }

  /** The pest a projectile travelling up from `bottom` to `top` meets first. */
  #firstPestInPath(col: number, top: number, bottom: number): Pest | null {
    const radius = this.data.balance.pest.bodyRadius;
    let best: Pest | null = null;
    for (const pest of this.pests) {
      if (pest.col !== col || !this.#isTargetable(pest)) {
        continue;
      }
      if (pest.y - radius <= bottom && pest.y + radius >= top && (best === null || pest.y > best.y)) {
        best = pest;
      }
    }
    return best;
  }

  #damagePest(pest: Pest, amount: number, source: HitSource): void {
    if (pest.gone) {
      return;
    }
    const dark = !this.isPestLit(pest);
    const damage = dark ? amount * this.data.balance.darkDamageMultiplier : amount;
    pest.hp -= damage;
    pest.lastHitTick = this.tick;
    this.stats.damageDealt += damage;
    this.#emit({ type: 'hit', pest, damage, dark, source });
    if (pest.hp <= EPSILON) {
      this.#killPest(pest);
    }
  }

  #killPest(pest: Pest): void {
    pest.gone = true;
    pest.hp = 0;
    pest.chewing = 0;
    this.score += pest.def.points;
    this.stats.pestsDefeated++;
    this.#emit({ type: 'pestDied', pest, points: pest.def.points });
    const split = pest.def.splitOnDeath;
    if (split === undefined) {
      return;
    }
    const childDef = this.data.pestById.get(split.pest);
    if (childDef === undefined) {
      throw new Error(`Unknown pest "${split.pest}" in splitOnDeath`);
    }
    const { splitSpread, targetableY } = this.data.balance.pest;
    const children: Pest[] = [];
    for (let i = 0; i < split.count; i++) {
      const offset = (i - (split.count - 1) / 2) * splitSpread;
      const y = Math.min(this.rows - EPSILON, Math.max(targetableY, pest.y + offset));
      children.push(this.#addPest(childDef, pest.col, y, pest.wave, pest.hpScale, true));
    }
    this.#emit({ type: 'pestSplit', pest, children });
  }

  #movePests(): void {
    const radius = this.data.balance.pest.bodyRadius;
    for (const pest of this.pests) {
      if (pest.gone) {
        continue;
      }
      const def = pest.def;
      if (def.lampKnockout) {
        this.#tickKnockout(pest, def.lampKnockout.interval, def.lampKnockout.duration);
      }
      if (def.seekLight) {
        this.#tickSteer(pest, def.seekLight.interval);
      }
      const speed = 1 / (def.secondsPerCell * this.tps);
      if (def.flying) {
        pest.y += speed;
      } else {
        const blocker = this.#blockerAhead(pest);
        if (blocker !== null) {
          this.#chew(pest, blocker);
        } else {
          pest.chewing = 0;
          const front = Math.floor(pest.y + radius + EPSILON);
          let y = pest.y + speed;
          const nextFront = Math.floor(y + radius + EPSILON);
          if (nextFront > front && this.defenderAt(pest.col, nextFront) !== null) {
            y = nextFront - radius;
          }
          pest.y = y;
        }
      }
      if (pest.y >= this.rows) {
        this.#reachDesk(pest);
      }
    }
  }

  /** The defender in the cell the pest's front edge is in, if any. */
  #blockerAhead(pest: Pest): Defender | null {
    const front = Math.floor(pest.y + this.data.balance.pest.bodyRadius + EPSILON);
    return this.defenderAt(pest.col, front);
  }

  #chew(pest: Pest, blocker: Defender): void {
    pest.chewing = blocker.uid;
    const def = pest.def;
    blocker.hp -= def.chewDps / this.tps;
    if (def.inkSteal) {
      pest.stealCarry += def.inkSteal.perSecond;
      let stolen = 0;
      while (pest.stealCarry >= this.tps) {
        pest.stealCarry -= this.tps;
        if (this.ink > 0) {
          this.ink--;
          stolen++;
        }
      }
      if (stolen > 0) {
        this.stats.inkStolen += stolen;
        this.#emit({ type: 'inkStolen', pest, amount: stolen });
      }
    }
    if (blocker.hp <= EPSILON) {
      blocker.hp = 0;
      this.stats.defendersLost++;
      this.#detach(blocker);
      this.#emit({ type: 'defenderDestroyed', defender: blocker, by: pest });
    }
  }

  #tickSteer(pest: Pest, interval: number): void {
    pest.steerTimer--;
    if (pest.steerTimer > 0) {
      return;
    }
    pest.steerTimer = this.#ticks(interval);
    const target = chooseSteerColumn(pest.col, this.#brightness);
    if (target === pest.col) {
      return;
    }
    if (!pest.def.flying) {
      // A walker only changes aisle when the cells beside it are free.
      const radius = this.data.balance.pest.bodyRadius;
      const rows = [Math.floor(pest.y), Math.floor(pest.y + radius + EPSILON)];
      if (rows.some((row) => this.defenderAt(target, row) !== null)) {
        return;
      }
    }
    const from = pest.col;
    pest.col = target;
    pest.chewing = 0;
    this.#emit({ type: 'mothSteered', pest, from, to: target });
  }

  #tickKnockout(pest: Pest, interval: number, duration: number): void {
    pest.knockoutTimer--;
    if (pest.knockoutTimer > 0) {
      return;
    }
    pest.knockoutTimer = this.#ticks(interval);
    let nearest: Defender | null = null;
    let nearestDistance = Infinity;
    for (const defender of this.defenders) {
      if (!defender.def.light || defender.disabledTicks > 0) {
        continue;
      }
      const dc = defender.col - pest.col;
      const dy = defender.row + 0.5 - pest.y;
      const distance = dc * dc + dy * dy;
      if (distance < nearestDistance) {
        nearest = defender;
        nearestDistance = distance;
      }
    }
    if (nearest === null) {
      return;
    }
    nearest.disabledTicks = this.#ticks(duration);
    this.#updateLight();
    this.#emit({ type: 'lampKnockedOut', lamp: nearest, by: pest });
  }

  #reachDesk(pest: Pest): void {
    pest.gone = true;
    pest.chewing = 0;
    this.pages = Math.max(0, this.pages - 1);
    this.stats.pagesEaten++;
    this.#emit({ type: 'pageEaten', pest, pagesLeft: this.pages });
    if (this.pages === 0 && this.status === 'running') {
      this.status = 'lost';
      this.#emit({ type: 'lost' });
    }
  }

  /** Drops pests and projectiles that are gone. */
  #sweep(): void {
    let kept = 0;
    for (const pest of this.pests) {
      if (pest.gone) {
        this.#liveByWave.set(pest.wave, (this.#liveByWave.get(pest.wave) ?? 1) - 1);
      } else {
        this.pests[kept++] = pest;
      }
    }
    this.pests.length = kept;
    kept = 0;
    for (const projectile of this.projectiles) {
      if (!projectile.gone) {
        this.projectiles[kept++] = projectile;
      }
    }
    this.projectiles.length = kept;
  }

  #checkProgress(): void {
    const current = this.waves.waveNumber;
    for (let wave = this.#lowestUnclearedWave; wave <= current; wave++) {
      if (this.#clearedWaves.has(wave)) {
        continue;
      }
      const allSpawned = wave < current || this.waves.spawnDone;
      if (allSpawned && (this.#liveByWave.get(wave) ?? 0) === 0) {
        this.#clearedWaves.add(wave);
        this.#liveByWave.delete(wave);
        const bonus = this.mode.kind === 'endless' ? this.data.endless.waveClearBonus * wave : 0;
        this.score += bonus;
        this.#emit({ type: 'waveCleared', wave, bonus });
      }
    }
    while (this.#clearedWaves.has(this.#lowestUnclearedWave)) {
      this.#clearedWaves.delete(this.#lowestUnclearedWave);
      this.#lowestUnclearedWave++;
    }
    if (this.status === 'running' && this.mode.kind === 'night' && this.waves.finished && this.pests.length === 0) {
      this.status = 'won';
      this.#emit({ type: 'won' });
    }
  }
}
