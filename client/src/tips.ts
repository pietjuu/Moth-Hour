import type { GameData, NightDef } from './sim/types';

/*
 * One piece of advice for the lose screen. Habits come first (too little
 * Ink income, never lighting the floor), then whatever the night introduced,
 * newest first. Tips are part of the defender and pest data.
 */

export const DEFAULT_TIP = 'Pests stop to chew whatever blocks their aisle. Give your Slingers something to hide behind.';

export interface TipInput {
  /** How many of each defender type the player placed during the night. */
  readonly placed: ReadonlyMap<string, number>;
  /** Defender types the player could use. */
  readonly roster: readonly string[];
  /** The night that was lost; null in endless mode. */
  readonly night: NightDef | null;
  readonly data: GameData;
}

export function lossTip({ placed, roster, night, data }: TipInput): string {
  const count = (id: string): number => placed.get(id) ?? 0;
  const available = data.defenders.filter((def) => roster.includes(def.id));

  const producers = available.filter((def) => def.produce !== undefined);
  const firstProducer = producers[0];
  if (firstProducer !== undefined && producers.reduce((sum, def) => sum + count(def.id), 0) < 2) {
    return firstProducer.tip ?? DEFAULT_TIP;
  }

  const lights = available.filter((def) => def.light !== undefined);
  const firstLight = lights[0];
  if (firstLight !== undefined && lights.every((def) => count(def.id) === 0)) {
    return firstLight.tip ?? DEFAULT_TIP;
  }

  if (night !== null) {
    for (const intro of [...night.introduces].reverse()) {
      const tip = intro.kind === 'defender' ? data.defenderById.get(intro.id)?.tip : data.pestById.get(intro.id)?.tip;
      if (tip !== undefined) {
        return tip;
      }
    }
  }
  return DEFAULT_TIP;
}
