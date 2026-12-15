import { describe, expect, it } from 'vitest';
import { cellsInRadius, chooseSteerColumn, columnBrightness, computeLight } from '../src/sim/light';

describe('lamplight', () => {
  it('lights a 13-cell disc of radius 2 in open floor', () => {
    const cells = cellsInRadius(2, 4, 2, 6, 8);
    expect(cells).toHaveLength(13);
    expect(cells).toContainEqual({ col: 2, row: 2 });
    expect(cells).toContainEqual({ col: 4, row: 4 });
    expect(cells).toContainEqual({ col: 3, row: 5 });
    // (dc, dr) = (2, 1) is sqrt(5) away: outside the radius.
    expect(cells).not.toContainEqual({ col: 4, row: 5 });
  });

  it('clips the disc at the board edges', () => {
    expect(cellsInRadius(0, 0, 2, 6, 8)).toHaveLength(6);
    expect(cellsInRadius(5, 7, 2, 6, 8)).toHaveLength(6);
  });

  it('counts overlapping lamps per cell', () => {
    const light = computeLight(6, 8, [
      { col: 1, row: 3, radius: 2 },
      { col: 3, row: 3, radius: 2 },
    ]);
    expect(light[3 * 6 + 2]).toBe(2);
    expect(light[3 * 6 + 0]).toBe(1);
    expect(light[3 * 6 + 5]).toBe(1);
    expect(light[0 * 6 + 5]).toBe(0);
  });

  it('measures how many cells of each column are lit', () => {
    const light = computeLight(6, 8, [{ col: 4, row: 6, radius: 2 }]);
    expect(columnBrightness(light, 6, 8)).toEqual([0, 0, 1, 3, 4, 3]);
  });

  describe('steering toward light', () => {
    it('stays put on a dark board', () => {
      expect(chooseSteerColumn(2, [0, 0, 0, 0, 0, 0])).toBe(2);
    });

    it('stays put in a brightest column', () => {
      expect(chooseSteerColumn(4, [0, 0, 1, 3, 4, 3])).toBe(4);
    });

    it('moves one column at a time toward the brightest column', () => {
      expect(chooseSteerColumn(0, [0, 0, 1, 3, 4, 3])).toBe(1);
      expect(chooseSteerColumn(5, [5, 0, 0, 0, 0, 1])).toBe(4);
    });

    it('prefers the nearest brightest column', () => {
      expect(chooseSteerColumn(1, [4, 0, 0, 0, 0, 4])).toBe(0);
      expect(chooseSteerColumn(4, [4, 0, 0, 0, 0, 4])).toBe(5);
    });

    it('breaks a tie between equally near columns toward the middle', () => {
      expect(chooseSteerColumn(2, [4, 0, 0, 0, 4, 0])).toBe(3);
      expect(chooseSteerColumn(3, [0, 4, 0, 0, 0, 4])).toBe(2);
    });
  });
});
