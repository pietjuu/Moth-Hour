import { describe, expect, it } from 'vitest';
import { BoardGeometry, BOARD_TOP, DESK_HEIGHT, GAME_HEIGHT, GAME_WIDTH, HUD_HEIGHT, TRAY_HEIGHT, TRAY_TOP } from '../src/ui/layout';

describe('layout', () => {
  it('uses the 720 x 960 portrait canvas', () => {
    expect(GAME_WIDTH).toBe(720);
    expect(GAME_HEIGHT).toBe(960);
    expect(GAME_HEIGHT).toBeGreaterThan(GAME_WIDTH);
  });

  it('stacks the HUD, board, desk and card tray without overlap', () => {
    const geo = new BoardGeometry(6, 8);
    expect(HUD_HEIGHT).toBeLessThanOrEqual(BOARD_TOP);
    expect(geo.y).toBeGreaterThanOrEqual(BOARD_TOP);
    expect(geo.bottom + DESK_HEIGHT).toBeLessThanOrEqual(TRAY_TOP);
    expect(TRAY_TOP + TRAY_HEIGHT).toBe(GAME_HEIGHT);
  });
});

describe('BoardGeometry', () => {
  const geo = new BoardGeometry(6, 8);

  it('fits 6 x 8 cells of 88 px, centred horizontally', () => {
    expect(geo.cell).toBe(88);
    expect(geo.width).toBe(528);
    expect(geo.height).toBe(704);
    expect(geo.x).toBe(96);
    expect(geo.x * 2 + geo.width).toBe(GAME_WIDTH);
  });

  it('maps cell centres to the right cell', () => {
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 6; col++) {
        expect(geo.cellAt(geo.colX(col), geo.rowY(row + 0.5))).toEqual({ col, row });
      }
    }
  });

  it('treats cell edges as half-open and everything outside as off the board', () => {
    expect(geo.cellAt(geo.x, geo.y)).toEqual({ col: 0, row: 0 });
    expect(geo.cellAt(geo.x + geo.cell, geo.y)).toEqual({ col: 1, row: 0 });
    expect(geo.cellAt(geo.x - 1, geo.y + 10)).toBeNull();
    expect(geo.cellAt(geo.x + geo.width, geo.y + 10)).toBeNull();
    expect(geo.cellAt(geo.x + 10, geo.y - 1)).toBeNull();
    expect(geo.cellAt(geo.x + 10, geo.bottom)).toBeNull();
  });

  it('places pests above the board while their row coordinate is negative', () => {
    expect(geo.rowY(-0.5)).toBe(geo.y - geo.cell / 2);
    expect(geo.rowY(8)).toBe(geo.bottom);
  });

  it('shrinks cells to fit other board sizes', () => {
    const wide = new BoardGeometry(8, 8);
    expect(wide.cell).toBe(70);
    expect(wide.x * 2 + wide.width).toBe(GAME_WIDTH);
    const tall = new BoardGeometry(6, 10);
    expect(tall.height).toBeLessThanOrEqual(704);
    expect(tall.bottom + DESK_HEIGHT).toBeLessThanOrEqual(TRAY_TOP);
  });
});
