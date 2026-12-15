import { describe, expect, it } from 'vitest';
import { buildGameData, GAME_DATA } from '../src/sim/data';
import { DEFAULT_TIP, lossTip } from '../src/tips';
import { rawData } from './support/helpers';

const ALL = GAME_DATA.endless.defenders;
const night = (id: number) => GAME_DATA.nights[id - 1]!;
const tipOf = (id: string) => GAME_DATA.defenderById.get(id)?.tip ?? GAME_DATA.pestById.get(id)?.tip;

describe('lossTip', () => {
  it('asks for more Inkwells first', () => {
    const tip = lossTip({ placed: new Map([['slinger', 4], ['lamp', 1]]), roster: ALL, night: night(6), data: GAME_DATA });
    expect(tip).toBe(tipOf('inkwell'));
  });

  it('then for light, if the player never placed a lamp', () => {
    const tip = lossTip({ placed: new Map([['inkwell', 3], ['slinger', 4]]), roster: ALL, night: night(6), data: GAME_DATA });
    expect(tip).toBe(tipOf('lamp'));
  });

  it('then for whatever the night introduced', () => {
    const placed = new Map([['inkwell', 3], ['slinger', 4], ['lamp', 1]]);
    expect(lossTip({ placed, roster: ALL, night: night(6), data: GAME_DATA })).toBe(tipOf('leech'));
    expect(lossTip({ placed, roster: ALL, night: night(3), data: GAME_DATA })).toBe(tipOf('stapler'));
    expect(lossTip({ placed, roster: ALL, night: night(8), data: GAME_DATA })).toBe(tipOf('weevil'));
  });

  it('only asks for defenders the player had', () => {
    const tip = lossTip({ placed: new Map([['inkwell', 3]]), roster: ['inkwell', 'slinger'], night: night(2), data: GAME_DATA });
    expect(tip).toBe(tipOf('silverfish'));
  });

  it('falls back to general advice when the data has no tips', () => {
    const raw = rawData();
    for (const def of [...raw.defenders, ...raw.pests] as { tip?: string }[]) {
      delete def.tip;
    }
    const data = buildGameData(raw);
    expect(lossTip({ placed: new Map(), roster: ALL, night: data.nights[5]!, data })).toBe(DEFAULT_TIP);
    expect(lossTip({ placed: new Map([['inkwell', 2], ['lamp', 1]]), roster: ALL, night: null, data })).toBe(DEFAULT_TIP);
  });
});
