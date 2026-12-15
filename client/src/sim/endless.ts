import type { Rng } from './rng';
import type { EndlessConfig, EndlessPestEntry, GameData, PestDef, SpawnGroupDef, WaveDef } from './types';

/*
 * Endless mode builds each wave from a threat budget that grows every wave.
 * Pests are bought with the budget by weighted random picks, so the same seed
 * always produces the same run. A boss leads every few waves.
 */

/** Threat budget of wave n (1-based). */
export function endlessBudget(wave: number, config: EndlessConfig): number {
  const k = wave - 1;
  return config.budget.base + config.budget.perWave * k + config.budget.accel * k * k;
}

/** Hit point multiplier for pests in wave n. */
export function endlessHpScale(wave: number, config: EndlessConfig): number {
  const steps = wave - config.hpScaling.fromWave + 1;
  return steps > 0 ? 1 + config.hpScaling.perWave * steps : 1;
}

export function isBossWave(wave: number, config: EndlessConfig): boolean {
  return wave >= config.boss.firstWave && (wave - config.boss.firstWave) % config.boss.every === 0;
}

/** Average seconds between spawns in wave n. */
export function endlessSpawnInterval(wave: number, config: EndlessConfig): number {
  const { start, min, decayPerWave } = config.spawnInterval;
  return Math.max(min, start - decayPerWave * (wave - 1));
}

function pestOf(data: GameData, id: string): PestDef {
  const pest = data.pestById.get(id);
  if (pest === undefined) {
    throw new Error(`Unknown pest "${id}" in endless config`);
  }
  return pest;
}

/** Builds wave n of an endless run. */
export function endlessWaveDef(wave: number, data: GameData, rng: Rng): WaveDef {
  const config = data.endless;
  const cols = data.balance.board.cols;
  const groups: SpawnGroupDef[] = [];
  let budget = endlessBudget(wave, config);
  let time = 0;

  if (isBossWave(wave, config)) {
    const boss = pestOf(data, config.boss.pest);
    // Keep the boss off the outer aisles so it can always be reached.
    const col = cols > 2 ? rng.int(1, cols - 2) : rng.int(0, cols - 1);
    groups.push({ pest: boss.id, at: 0, col });
    budget *= config.boss.escortShare;
    time = config.boss.escortDelay;
  }

  const eligible: EndlessPestEntry[] = config.pests.filter((entry) => entry.fromWave <= wave);
  const interval = endlessSpawnInterval(wave, config);
  const jitter = config.spawnInterval.jitter;
  while (groups.length < config.maxPestsPerWave) {
    const affordable = eligible.filter((entry) => pestOf(data, entry.pest).threat <= budget);
    if (affordable.length === 0) {
      break;
    }
    const pest = pestOf(data, rng.weighted(affordable, (entry) => entry.weight).pest);
    groups.push({ pest: pest.id, at: Math.round(time * 100) / 100, col: rng.int(0, cols - 1) });
    budget -= pest.threat;
    time += interval * (1 + jitter * (2 * rng.next() - 1));
  }

  if (groups.length === 0) {
    // A budget below every eligible threat still sends one of the cheapest pests.
    let cheapest = pestOf(data, eligible[0]?.pest ?? config.pests[0]?.pest ?? '');
    for (const entry of eligible) {
      const pest = pestOf(data, entry.pest);
      if (pest.threat < cheapest.threat) {
        cheapest = pest;
      }
    }
    groups.push({ pest: cheapest.id, at: 0, col: rng.int(0, cols - 1) });
  }

  const hpMultiplier = endlessHpScale(wave, config);
  return {
    groups,
    breather: config.breather,
    maxWait: config.maxWait,
    ...(hpMultiplier === 1 ? {} : { hpMultiplier }),
  };
}
