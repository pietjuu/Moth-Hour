import balanceJson from '../data/balance.json';
import defendersJson from '../data/defenders.json';
import endlessJson from '../data/endless.json';
import nightsJson from '../data/nights.json';
import pestsJson from '../data/pests.json';
import type {
  BalanceConfig,
  ColumnSpec,
  DefenderDef,
  EndlessConfig,
  EndlessPestEntry,
  GameData,
  Introduction,
  NightDef,
  PestDef,
  SpawnGroupDef,
  WaveDef,
} from './types';

/*
 * Validates the JSON data files and turns them into typed definitions. A
 * mistake in a data file (a typo in an id, a negative cost, a missing field)
 * fails loudly here with the path of the bad value, instead of misbehaving
 * somewhere in the game.
 */

export class DataError extends Error {
  constructor(path: string, message: string) {
    super(`Invalid game data at ${path}: ${message}`);
    this.name = 'DataError';
  }
}

type Json = Record<string, unknown>;

function object(value: unknown, path: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DataError(path, 'expected an object');
  }
  return value as Json;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new DataError(path, 'expected an array');
  }
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DataError(path, 'expected a non-empty string');
  }
  return value;
}

function optionalText(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : text(value, path);
}

interface NumberRules {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

function number(value: unknown, path: string, rules: NumberRules = {}): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DataError(path, 'expected a number');
  }
  if (rules.integer === true && !Number.isInteger(value)) {
    throw new DataError(path, `expected a whole number, got ${value}`);
  }
  if (rules.min !== undefined && value < rules.min) {
    throw new DataError(path, `must be at least ${rules.min}, got ${value}`);
  }
  if (rules.max !== undefined && value > rules.max) {
    throw new DataError(path, `must be at most ${rules.max}, got ${value}`);
  }
  return value;
}

function optionalNumber(value: unknown, path: string, rules: NumberRules = {}): number | undefined {
  return value === undefined ? undefined : number(value, path, rules);
}

function optionalFlag(value: unknown, path: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new DataError(path, 'expected true or false');
  }
  return value;
}

function onlyKeys(json: Json, path: string, allowed: readonly string[]): void {
  for (const key of Object.keys(json)) {
    if (!allowed.includes(key)) {
      throw new DataError(`${path}.${key}`, `unknown field (allowed: ${allowed.join(', ')})`);
    }
  }
}

function uniqueIds<T extends { readonly id: string }>(items: readonly T[], path: string): Map<string, T> {
  const byId = new Map<string, T>();
  items.forEach((item, index) => {
    if (!/^[a-z][a-z0-9-]*$/.test(item.id)) {
      throw new DataError(`${path}[${index}].id`, `"${item.id}" must be lowercase letters, digits or dashes`);
    }
    if (byId.has(item.id)) {
      throw new DataError(`${path}[${index}].id`, `duplicate id "${item.id}"`);
    }
    byId.set(item.id, item);
  });
  return byId;
}

// ---------------------------------------------------------------- balance

function parseBalance(raw: unknown): BalanceConfig {
  const path = 'balance';
  const json = object(raw, path);
  onlyKeys(json, path, ['board', 'ticksPerSecond', 'startInk', 'pages', 'darkDamageMultiplier', 'refundRatio', 'pest', 'waves', 'maxLivePests']);
  const board = object(json['board'], `${path}.board`);
  const pest = object(json['pest'], `${path}.pest`);
  const waves = object(json['waves'], `${path}.waves`);
  onlyKeys(board, `${path}.board`, ['cols', 'rows']);
  onlyKeys(pest, `${path}.pest`, ['spawnY', 'bodyRadius', 'targetableY', 'pushMinY', 'splitSpread']);
  onlyKeys(waves, `${path}.waves`, ['breather', 'maxWait']);
  const spawnY = number(pest['spawnY'], `${path}.pest.spawnY`, { max: 0 });
  const targetableY = number(pest['targetableY'], `${path}.pest.targetableY`, { max: 1 });
  if (targetableY <= spawnY) {
    throw new DataError(`${path}.pest.targetableY`, 'must be below spawnY, so new pests can be seen before they can be hit');
  }
  return {
    board: {
      cols: number(board['cols'], `${path}.board.cols`, { integer: true, min: 1, max: 12 }),
      rows: number(board['rows'], `${path}.board.rows`, { integer: true, min: 2, max: 16 }),
    },
    ticksPerSecond: number(json['ticksPerSecond'], `${path}.ticksPerSecond`, { integer: true, min: 10, max: 240 }),
    startInk: number(json['startInk'], `${path}.startInk`, { integer: true, min: 0 }),
    pages: number(json['pages'], `${path}.pages`, { integer: true, min: 1 }),
    darkDamageMultiplier: number(json['darkDamageMultiplier'], `${path}.darkDamageMultiplier`, { min: 0, max: 1 }),
    refundRatio: number(json['refundRatio'], `${path}.refundRatio`, { min: 0, max: 1 }),
    pest: {
      spawnY,
      bodyRadius: number(pest['bodyRadius'], `${path}.pest.bodyRadius`, { min: 0.05, max: 0.49 }),
      targetableY,
      pushMinY: number(pest['pushMinY'], `${path}.pest.pushMinY`, { min: 0 }),
      splitSpread: number(pest['splitSpread'], `${path}.pest.splitSpread`, { min: 0, max: 1 }),
    },
    waves: {
      breather: number(waves['breather'], `${path}.waves.breather`, { min: 0 }),
      maxWait: number(waves['maxWait'], `${path}.waves.maxWait`, { min: 0 }),
    },
    maxLivePests: number(json['maxLivePests'], `${path}.maxLivePests`, { integer: true, min: 1 }),
  };
}

// ---------------------------------------------------------------- defenders

function parseDefender(raw: unknown, path: string): DefenderDef {
  const json = object(raw, path);
  onlyKeys(json, path, ['id', 'name', 'cost', 'hp', 'cooldown', 'description', 'tip', 'produce', 'shoot', 'melee', 'light', 'gust']);
  const base = {
    id: text(json['id'], `${path}.id`),
    name: text(json['name'], `${path}.name`),
    cost: number(json['cost'], `${path}.cost`, { integer: true, min: 0 }),
    hp: number(json['hp'], `${path}.hp`, { min: 1 }),
    cooldown: number(json['cooldown'], `${path}.cooldown`, { min: 0 }),
    description: text(json['description'], `${path}.description`),
  };
  let def: DefenderDef = base;
  const tip = optionalText(json['tip'], `${path}.tip`);
  if (tip !== undefined) def = { ...def, tip };
  if (json['produce'] !== undefined) {
    const p = object(json['produce'], `${path}.produce`);
    onlyKeys(p, `${path}.produce`, ['amount', 'interval']);
    def = {
      ...def,
      produce: {
        amount: number(p['amount'], `${path}.produce.amount`, { integer: true, min: 1 }),
        interval: number(p['interval'], `${path}.produce.interval`, { min: 0.1 }),
      },
    };
  }
  if (json['shoot'] !== undefined) {
    const s = object(json['shoot'], `${path}.shoot`);
    onlyKeys(s, `${path}.shoot`, ['damage', 'interval', 'projectileSpeed']);
    def = {
      ...def,
      shoot: {
        damage: number(s['damage'], `${path}.shoot.damage`, { min: 0 }),
        interval: number(s['interval'], `${path}.shoot.interval`, { min: 0.1 }),
        projectileSpeed: number(s['projectileSpeed'], `${path}.shoot.projectileSpeed`, { min: 1, max: 60 }),
      },
    };
  }
  if (json['melee'] !== undefined) {
    const m = object(json['melee'], `${path}.melee`);
    onlyKeys(m, `${path}.melee`, ['damage', 'interval']);
    def = {
      ...def,
      melee: {
        damage: number(m['damage'], `${path}.melee.damage`, { min: 0 }),
        interval: number(m['interval'], `${path}.melee.interval`, { min: 0.05 }),
      },
    };
  }
  if (json['light'] !== undefined) {
    const l = object(json['light'], `${path}.light`);
    onlyKeys(l, `${path}.light`, ['radius']);
    def = { ...def, light: { radius: number(l['radius'], `${path}.light.radius`, { min: 0, max: 8 }) } };
  }
  if (json['gust'] !== undefined) {
    const g = object(json['gust'], `${path}.gust`);
    onlyKeys(g, `${path}.gust`, ['interval', 'radius', 'push']);
    def = {
      ...def,
      gust: {
        interval: number(g['interval'], `${path}.gust.interval`, { min: 0.5 }),
        radius: number(g['radius'], `${path}.gust.radius`, { min: 0, max: 8 }),
        push: number(g['push'], `${path}.gust.push`, { min: 0, max: 8 }),
      },
    };
  }
  const timed = [def.produce, def.shoot, def.melee, def.gust].filter((ability) => ability !== undefined);
  if (timed.length > 1) {
    throw new DataError(path, 'a defender can have at most one of produce, shoot, melee and gust');
  }
  return def;
}

// ---------------------------------------------------------------- pests

function parsePest(raw: unknown, path: string): PestDef {
  const json = object(raw, path);
  onlyKeys(json, path, [
    'id', 'name', 'hp', 'secondsPerCell', 'chewDps', 'points', 'threat', 'description', 'tip',
    'flying', 'seekLight', 'inkSteal', 'splitOnDeath', 'lampKnockout', 'pushImmune', 'boss',
  ]);
  let def: PestDef = {
    id: text(json['id'], `${path}.id`),
    name: text(json['name'], `${path}.name`),
    hp: number(json['hp'], `${path}.hp`, { min: 1 }),
    secondsPerCell: number(json['secondsPerCell'], `${path}.secondsPerCell`, { min: 0.5, max: 120 }),
    chewDps: number(json['chewDps'], `${path}.chewDps`, { min: 0 }),
    points: number(json['points'], `${path}.points`, { integer: true, min: 0 }),
    threat: number(json['threat'], `${path}.threat`, { min: 0.1 }),
    description: text(json['description'], `${path}.description`),
  };
  const tip = optionalText(json['tip'], `${path}.tip`);
  if (tip !== undefined) def = { ...def, tip };
  const flying = optionalFlag(json['flying'], `${path}.flying`);
  const pushImmune = optionalFlag(json['pushImmune'], `${path}.pushImmune`);
  const boss = optionalFlag(json['boss'], `${path}.boss`);
  if (flying !== undefined) def = { ...def, flying };
  if (pushImmune !== undefined) def = { ...def, pushImmune };
  if (boss !== undefined) def = { ...def, boss };
  if (json['seekLight'] !== undefined) {
    const s = object(json['seekLight'], `${path}.seekLight`);
    onlyKeys(s, `${path}.seekLight`, ['interval']);
    def = { ...def, seekLight: { interval: number(s['interval'], `${path}.seekLight.interval`, { min: 0.5 }) } };
  }
  if (json['inkSteal'] !== undefined) {
    const s = object(json['inkSteal'], `${path}.inkSteal`);
    onlyKeys(s, `${path}.inkSteal`, ['perSecond']);
    def = { ...def, inkSteal: { perSecond: number(s['perSecond'], `${path}.inkSteal.perSecond`, { integer: true, min: 1 }) } };
  }
  if (json['splitOnDeath'] !== undefined) {
    const s = object(json['splitOnDeath'], `${path}.splitOnDeath`);
    onlyKeys(s, `${path}.splitOnDeath`, ['pest', 'count']);
    def = {
      ...def,
      splitOnDeath: {
        pest: text(s['pest'], `${path}.splitOnDeath.pest`),
        count: number(s['count'], `${path}.splitOnDeath.count`, { integer: true, min: 1, max: 6 }),
      },
    };
  }
  if (json['lampKnockout'] !== undefined) {
    const k = object(json['lampKnockout'], `${path}.lampKnockout`);
    onlyKeys(k, `${path}.lampKnockout`, ['interval', 'duration']);
    def = {
      ...def,
      lampKnockout: {
        interval: number(k['interval'], `${path}.lampKnockout.interval`, { min: 1 }),
        duration: number(k['duration'], `${path}.lampKnockout.duration`, { min: 0.5 }),
      },
    };
  }
  return def;
}

// ---------------------------------------------------------------- waves

function parseColumn(value: unknown, path: string, cols: number): ColumnSpec {
  if (value === undefined || value === 'random') {
    return 'random';
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      throw new DataError(path, 'column list is empty');
    }
    return value.map((col, i) => number(col, `${path}[${i}]`, { integer: true, min: 0, max: cols - 1 }));
  }
  return number(value, path, { integer: true, min: 0, max: cols - 1 });
}

function parseWave(raw: unknown, path: string, pests: ReadonlyMap<string, PestDef>, cols: number): WaveDef {
  const json = object(raw, path);
  onlyKeys(json, path, ['groups', 'breather', 'maxWait', 'hpMultiplier']);
  const groups = array(json['groups'], `${path}.groups`).map((rawGroup, i): SpawnGroupDef => {
    const gPath = `${path}.groups[${i}]`;
    const g = object(rawGroup, gPath);
    onlyKeys(g, gPath, ['pest', 'count', 'at', 'every', 'col']);
    const pest = text(g['pest'], `${gPath}.pest`);
    if (!pests.has(pest)) {
      throw new DataError(`${gPath}.pest`, `unknown pest "${pest}"`);
    }
    const group: SpawnGroupDef = { pest, col: parseColumn(g['col'], `${gPath}.col`, cols) };
    const count = optionalNumber(g['count'], `${gPath}.count`, { integer: true, min: 1, max: 200 });
    const at = optionalNumber(g['at'], `${gPath}.at`, { min: 0 });
    const every = optionalNumber(g['every'], `${gPath}.every`, { min: 0 });
    return {
      ...group,
      ...(count === undefined ? {} : { count }),
      ...(at === undefined ? {} : { at }),
      ...(every === undefined ? {} : { every }),
    };
  });
  if (groups.length === 0) {
    throw new DataError(`${path}.groups`, 'a wave needs at least one spawn group');
  }
  const breather = optionalNumber(json['breather'], `${path}.breather`, { min: 0 });
  const maxWait = optionalNumber(json['maxWait'], `${path}.maxWait`, { min: 0 });
  const hpMultiplier = optionalNumber(json['hpMultiplier'], `${path}.hpMultiplier`, { min: 0.1 });
  return {
    groups,
    ...(breather === undefined ? {} : { breather }),
    ...(maxWait === undefined ? {} : { maxWait }),
    ...(hpMultiplier === undefined ? {} : { hpMultiplier }),
  };
}

/** The card tray fits six cards, picked with keys 1 to 6. */
export const MAX_ROSTER = 6;

/** The defenders offered as cards on a night (or in endless mode), in card order. */
function parseRoster(raw: unknown, path: string, defenders: ReadonlyMap<string, DefenderDef>): string[] {
  const roster = array(raw, path).map((id, i) => {
    const value = text(id, `${path}[${i}]`);
    if (!defenders.has(value)) {
      throw new DataError(`${path}[${i}]`, `unknown defender "${value}"`);
    }
    return value;
  });
  if (roster.length === 0 || roster.length > MAX_ROSTER) {
    throw new DataError(path, `needs 1 to ${MAX_ROSTER} defenders (the card tray holds ${MAX_ROSTER}), got ${roster.length}`);
  }
  const repeated = roster.find((id, i) => roster.indexOf(id) !== i);
  if (repeated !== undefined) {
    throw new DataError(path, `"${repeated}" is listed twice`);
  }
  return roster;
}

function parseNight(
  raw: unknown,
  path: string,
  defenders: ReadonlyMap<string, DefenderDef>,
  pests: ReadonlyMap<string, PestDef>,
  cols: number,
): NightDef {
  const json = object(raw, path);
  onlyKeys(json, path, ['id', 'title', 'tagline', 'seed', 'defenders', 'introduces', 'firstWaveDelay', 'waves']);
  const nightDefenders = parseRoster(json['defenders'], `${path}.defenders`, defenders);
  const introduces = array(json['introduces'], `${path}.introduces`).map((rawIntro, i): Introduction => {
    const iPath = `${path}.introduces[${i}]`;
    const intro = object(rawIntro, iPath);
    onlyKeys(intro, iPath, ['kind', 'id']);
    const kind = intro['kind'];
    const id = text(intro['id'], `${iPath}.id`);
    if (kind === 'defender') {
      if (!defenders.has(id)) throw new DataError(`${iPath}.id`, `unknown defender "${id}"`);
      return { kind, id };
    }
    if (kind === 'pest') {
      if (!pests.has(id)) throw new DataError(`${iPath}.id`, `unknown pest "${id}"`);
      return { kind, id };
    }
    throw new DataError(`${iPath}.kind`, 'expected "defender" or "pest"');
  });
  const waves = array(json['waves'], `${path}.waves`).map((wave, i) => parseWave(wave, `${path}.waves[${i}]`, pests, cols));
  if (waves.length === 0) {
    throw new DataError(`${path}.waves`, 'a night needs at least one wave');
  }
  return {
    id: number(json['id'], `${path}.id`, { integer: true, min: 1 }),
    title: text(json['title'], `${path}.title`),
    tagline: text(json['tagline'], `${path}.tagline`),
    seed: number(json['seed'], `${path}.seed`, { integer: true, min: 0, max: 0xffffffff }),
    defenders: nightDefenders,
    introduces,
    firstWaveDelay: number(json['firstWaveDelay'], `${path}.firstWaveDelay`, { min: 0 }),
    waves,
  };
}

// ---------------------------------------------------------------- endless

function parseEndless(
  raw: unknown,
  defenders: ReadonlyMap<string, DefenderDef>,
  pests: ReadonlyMap<string, PestDef>,
  nightCount: number,
): EndlessConfig {
  const path = 'endless';
  const json = object(raw, path);
  onlyKeys(json, path, [
    'defenders', 'firstWaveDelay', 'breather', 'maxWait', 'budget', 'maxPestsPerWave',
    'spawnInterval', 'hpScaling', 'pests', 'boss', 'waveClearBonus', 'unlockAfterNight',
  ]);
  const budget = object(json['budget'], `${path}.budget`);
  const spawn = object(json['spawnInterval'], `${path}.spawnInterval`);
  const hpScaling = object(json['hpScaling'], `${path}.hpScaling`);
  const boss = object(json['boss'], `${path}.boss`);
  onlyKeys(budget, `${path}.budget`, ['base', 'perWave', 'accel']);
  onlyKeys(spawn, `${path}.spawnInterval`, ['start', 'min', 'decayPerWave', 'jitter']);
  onlyKeys(hpScaling, `${path}.hpScaling`, ['fromWave', 'perWave']);
  onlyKeys(boss, `${path}.boss`, ['pest', 'firstWave', 'every', 'escortShare', 'escortDelay']);
  const knownPest = (value: unknown, p: string): string => {
    const id = text(value, p);
    if (!pests.has(id)) throw new DataError(p, `unknown pest "${id}"`);
    return id;
  };
  const entries = array(json['pests'], `${path}.pests`).map((rawEntry, i): EndlessPestEntry => {
    const ePath = `${path}.pests[${i}]`;
    const entry = object(rawEntry, ePath);
    onlyKeys(entry, ePath, ['pest', 'fromWave', 'weight']);
    return {
      pest: knownPest(entry['pest'], `${ePath}.pest`),
      fromWave: number(entry['fromWave'], `${ePath}.fromWave`, { integer: true, min: 1 }),
      weight: number(entry['weight'], `${ePath}.weight`, { min: 0.01 }),
    };
  });
  if (!entries.some((entry) => entry.fromWave === 1)) {
    throw new DataError(`${path}.pests`, 'at least one pest must appear from wave 1');
  }
  return {
    defenders: parseRoster(json['defenders'], `${path}.defenders`, defenders),
    firstWaveDelay: number(json['firstWaveDelay'], `${path}.firstWaveDelay`, { min: 0 }),
    breather: number(json['breather'], `${path}.breather`, { min: 0 }),
    maxWait: number(json['maxWait'], `${path}.maxWait`, { min: 0 }),
    budget: {
      base: number(budget['base'], `${path}.budget.base`, { min: 1 }),
      perWave: number(budget['perWave'], `${path}.budget.perWave`, { min: 0 }),
      accel: number(budget['accel'], `${path}.budget.accel`, { min: 0 }),
    },
    maxPestsPerWave: number(json['maxPestsPerWave'], `${path}.maxPestsPerWave`, { integer: true, min: 1 }),
    spawnInterval: {
      start: number(spawn['start'], `${path}.spawnInterval.start`, { min: 0.1 }),
      min: number(spawn['min'], `${path}.spawnInterval.min`, { min: 0.1 }),
      decayPerWave: number(spawn['decayPerWave'], `${path}.spawnInterval.decayPerWave`, { min: 0 }),
      jitter: number(spawn['jitter'], `${path}.spawnInterval.jitter`, { min: 0, max: 0.9 }),
    },
    hpScaling: {
      fromWave: number(hpScaling['fromWave'], `${path}.hpScaling.fromWave`, { integer: true, min: 1 }),
      perWave: number(hpScaling['perWave'], `${path}.hpScaling.perWave`, { min: 0 }),
    },
    pests: entries,
    boss: {
      pest: knownPest(boss['pest'], `${path}.boss.pest`),
      firstWave: number(boss['firstWave'], `${path}.boss.firstWave`, { integer: true, min: 1 }),
      every: number(boss['every'], `${path}.boss.every`, { integer: true, min: 1 }),
      escortShare: number(boss['escortShare'], `${path}.boss.escortShare`, { min: 0, max: 1 }),
      escortDelay: number(boss['escortDelay'], `${path}.boss.escortDelay`, { min: 0 }),
    },
    waveClearBonus: number(json['waveClearBonus'], `${path}.waveClearBonus`, { integer: true, min: 0 }),
    unlockAfterNight: number(json['unlockAfterNight'], `${path}.unlockAfterNight`, { integer: true, min: 0, max: nightCount }),
  };
}

// ---------------------------------------------------------------- entry point

export interface RawGameData {
  readonly balance: unknown;
  readonly defenders: unknown;
  readonly pests: unknown;
  readonly nights: unknown;
  readonly endless: unknown;
}

export function buildGameData(raw: RawGameData): GameData {
  const balance = parseBalance(raw.balance);
  const defenders = array(raw.defenders, 'defenders').map((d, i) => parseDefender(d, `defenders[${i}]`));
  const pests = array(raw.pests, 'pests').map((p, i) => parsePest(p, `pests[${i}]`));
  const defenderById = uniqueIds(defenders, 'defenders');
  const pestById = uniqueIds(pests, 'pests');
  pests.forEach((pest, i) => {
    if (pest.splitOnDeath && !pestById.has(pest.splitOnDeath.pest)) {
      throw new DataError(`pests[${i}].splitOnDeath.pest`, `unknown pest "${pest.splitOnDeath.pest}"`);
    }
  });
  const cols = balance.board.cols;
  const nights = array(raw.nights, 'nights').map((n, i) => parseNight(n, `nights[${i}]`, defenderById, pestById, cols));
  nights.forEach((night, i) => {
    if (night.id !== i + 1) {
      throw new DataError(`nights[${i}].id`, `nights must be numbered 1, 2, 3... in order; expected ${i + 1}`);
    }
  });
  const endless = parseEndless(raw.endless, defenderById, pestById, nights.length);
  return { balance, defenders, pests, nights, endless, defenderById, pestById };
}

/** The game's data, validated once at startup. */
export const GAME_DATA: GameData = buildGameData({
  balance: balanceJson,
  defenders: defendersJson,
  pests: pestsJson,
  nights: nightsJson,
  endless: endlessJson,
});
