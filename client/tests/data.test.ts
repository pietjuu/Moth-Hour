import { describe, expect, it } from 'vitest';
import { buildGameData, DataError, GAME_DATA } from '../src/sim/data';
import { rawData } from './support/helpers';

describe('game data', () => {
  it('loads and validates the shipped JSON files', () => {
    expect(GAME_DATA.balance.board).toEqual({ cols: 6, rows: 8 });
    expect(GAME_DATA.balance.startInk).toBe(150);
    expect(GAME_DATA.balance.pages).toBe(5);
    expect(GAME_DATA.balance.darkDamageMultiplier).toBe(0.5);
    expect(GAME_DATA.balance.refundRatio).toBe(0.5);
    expect(GAME_DATA.defenders.map((def) => def.id)).toEqual(['inkwell', 'slinger', 'bookend', 'lamp', 'stapler', 'fan']);
    expect(GAME_DATA.pests.map((def) => def.id)).toEqual(['bookmite', 'silverfish', 'golem', 'moth', 'leech', 'weevil']);
    expect(GAME_DATA.nights).toHaveLength(8);
  });

  it('matches the design numbers for defenders', () => {
    const def = (id: string) => GAME_DATA.defenderById.get(id);
    expect(def('inkwell')).toMatchObject({ cost: 50, hp: 100, produce: { amount: 25, interval: 10 } });
    expect(def('slinger')).toMatchObject({ cost: 100, hp: 100, shoot: { damage: 20, interval: 1.5 } });
    expect(def('bookend')).toMatchObject({ cost: 50, hp: 800 });
    expect(def('lamp')).toMatchObject({ cost: 75, hp: 100, light: { radius: 2 } });
    const stapler = def('stapler');
    expect(stapler).toMatchObject({ cost: 125, hp: 200 });
    expect((stapler?.melee?.damage ?? 0) / (stapler?.melee?.interval ?? 1)).toBe(60);
    expect(def('fan')).toMatchObject({ cost: 75, hp: 100, gust: { interval: 8, radius: 3, push: 1 } });
  });

  it('matches the design numbers for pests', () => {
    const pest = (id: string) => GAME_DATA.pestById.get(id);
    expect(pest('bookmite')).toMatchObject({ hp: 100, secondsPerCell: 5, chewDps: 20 });
    expect(pest('silverfish')).toMatchObject({ hp: 60, secondsPerCell: 2.5 });
    expect(pest('golem')).toMatchObject({ hp: 500, secondsPerCell: 8, splitOnDeath: { pest: 'bookmite', count: 2 } });
    expect(pest('moth')).toMatchObject({ hp: 80, secondsPerCell: 4, flying: true, seekLight: { interval: 4 } });
    expect(pest('leech')).toMatchObject({ hp: 120, secondsPerCell: 5, inkSteal: { perSecond: 10 } });
    expect(pest('weevil')).toMatchObject({ hp: 3000, secondsPerCell: 12, lampKnockout: { interval: 20, duration: 10 }, boss: true });
  });

  it('introduces the starting kit on night 1, then one new defender or pest per night', () => {
    const [first, ...rest] = GAME_DATA.nights;
    expect(first?.introduces.length).toBeGreaterThan(1);
    for (const night of rest) {
      expect(night.introduces, `night ${night.id}`).toHaveLength(1);
    }
    const introduced = GAME_DATA.nights.flatMap((night) => night.introduces.map((item) => `${item.kind}:${item.id}`));
    expect(new Set(introduced).size).toBe(introduced.length);
    for (const def of GAME_DATA.defenders) {
      expect(introduced).toContain(`defender:${def.id}`);
    }
    for (const pest of GAME_DATA.pests) {
      expect(introduced).toContain(`pest:${pest.id}`);
    }
  });

  it('only uses defenders and pests that have been introduced by each night', () => {
    const defenders = new Set<string>();
    const pests = new Set<string>();
    for (const night of GAME_DATA.nights) {
      for (const item of night.introduces) {
        (item.kind === 'defender' ? defenders : pests).add(item.id);
      }
      expect([...defenders].sort(), `night ${night.id} defenders`).toEqual([...night.defenders].sort());
      const used = new Set(night.waves.flatMap((wave) => wave.groups.map((group) => group.pest)));
      for (const pest of used) {
        expect(pests.has(pest), `night ${night.id} uses ${pest} before it is introduced`).toBe(true);
      }
      for (const item of night.introduces.filter((intro) => intro.kind === 'pest')) {
        expect(used.has(item.id), `night ${night.id} introduces ${item.id} but never sends it`).toBe(true);
      }
    }
  });

  it('lets endless mode use every defender', () => {
    expect([...GAME_DATA.endless.defenders].sort()).toEqual(GAME_DATA.defenders.map((def) => def.id).sort());
  });

  it('rejects an unknown pest in a wave, naming where it is', () => {
    const raw = rawData();
    raw.nights[0]!.waves[0]!.groups[0]!.pest = 'bookworm';
    expect(() => buildGameData(raw)).toThrow(DataError);
    expect(() => buildGameData(raw)).toThrow('nights[0].waves[0].groups[0].pest');
  });

  it('rejects unknown fields so typos do not pass silently', () => {
    const raw = rawData();
    (raw.defenders[0] as Record<string, unknown>)['cots'] = 50;
    expect(() => buildGameData(raw)).toThrow('defenders[0].cots');
  });

  it('rejects out-of-range numbers', () => {
    const raw = rawData();
    raw.defenders[1]!.cost = -10;
    expect(() => buildGameData(raw)).toThrow('defenders[1].cost');
    const columns = rawData();
    (columns.nights[0]!.waves[0]!.groups[0] as Record<string, unknown>)['col'] = 6;
    expect(() => buildGameData(columns)).toThrow('col');
  });

  it('rejects duplicate ids and nights out of order', () => {
    const duplicate = rawData();
    duplicate.pests[1]!.id = 'bookmite';
    expect(() => buildGameData(duplicate)).toThrow('duplicate id');
    const order = rawData();
    order.nights[1]!.id = 5;
    expect(() => buildGameData(order)).toThrow('nights[1].id');
  });

  it('keeps every roster within the six-card tray, without repeats', () => {
    const crowded = rawData();
    crowded.endless.defenders = [...crowded.endless.defenders, 'inkwell'];
    expect(() => buildGameData(crowded)).toThrow('endless.defenders: needs 1 to 6 defenders');
    const repeated = rawData();
    repeated.nights[0]!.defenders = ['inkwell', 'slinger', 'inkwell'];
    expect(() => buildGameData(repeated)).toThrow('nights[0].defenders: "inkwell" is listed twice');
    const empty = rawData();
    empty.nights[2]!.defenders = [];
    expect(() => buildGameData(empty)).toThrow('nights[2].defenders');
  });

  it('rejects a defender with two timed abilities', () => {
    const raw = rawData();
    (raw.defenders[0] as Record<string, unknown>)['shoot'] = { damage: 1, interval: 1, projectileSpeed: 5 };
    expect(() => buildGameData(raw)).toThrow('at most one');
  });
});
