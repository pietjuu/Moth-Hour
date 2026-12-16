/** Fixed logical resolution. Phaser scales this canvas to fit any screen. */
export const GAME_WIDTH = 720;
export const GAME_HEIGHT = 960;

/** Palette: deep navy shadows, warm amber lamplight, cream paper, ink-blue accents. */
export const COLORS = {
  night: 0x060a16,
  navy: 0x0b1226,
  navyMid: 0x141f3d,
  navyLight: 0x22305a,
  amber: 0xffb54d,
  amberLight: 0xffd38a,
  amberDeep: 0xe08a24,
  cream: 0xf3e6c8,
  creamDark: 0xd9c49a,
  paper: 0xfff4dc,
  ink: 0x2b4a8b,
  inkLight: 0x4f7bd1,
  inkDeep: 0x1a2c5c,
  danger: 0xd9534f,
  good: 0x7fc98a,
} as const;

export const CSS_COLORS = {
  amber: '#ffb54d',
  amberLight: '#ffd38a',
  cream: '#f3e6c8',
  creamDark: '#d9c49a',
  paper: '#fff4dc',
  ink: '#2b4a8b',
  inkLight: '#8fb0ff',
  navy: '#0b1226',
  muted: '#8e9bc0',
  danger: '#ff8a7a',
  good: '#9fe0a8',
} as const;

export const FONT_SERIF = "Georgia, 'Times New Roman', serif";
export const FONT_SANS = "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif";

/** Vertical bands of the game screen, top to bottom. */
export const HUD_HEIGHT = 64;
export const BOARD_TOP = 100;
/** Room for the board: it is sized to fit 6 x 8 cells of 88 px. */
const BOARD_MAX_WIDTH = 560;
const BOARD_MAX_HEIGHT = 704;
export const DESK_HEIGHT = 44;
export const TRAY_TOP = BOARD_TOP + BOARD_MAX_HEIGHT + DESK_HEIGHT;
export const TRAY_HEIGHT = GAME_HEIGHT - TRAY_TOP;

export interface CellRef {
  readonly col: number;
  readonly row: number;
}

/** Converts between board coordinates (columns, row coordinates) and screen pixels. */
export class BoardGeometry {
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;

  constructor(cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.cell = Math.floor(Math.min(BOARD_MAX_WIDTH / cols, BOARD_MAX_HEIGHT / rows));
    this.width = this.cell * cols;
    this.height = this.cell * rows;
    this.x = Math.round((GAME_WIDTH - this.width) / 2);
    this.y = BOARD_TOP + Math.round((BOARD_MAX_HEIGHT - this.height) / 2);
  }

  /** Screen x of the centre of a column (fractional columns allowed). */
  colX(col: number): number {
    return this.x + (col + 0.5) * this.cell;
  }

  /** Screen y of a row coordinate (a pest's y, or row + 0.5 for a cell centre). */
  rowY(y: number): number {
    return this.y + y * this.cell;
  }

  /** The cell under a screen point, or null outside the board. */
  cellAt(px: number, py: number): CellRef | null {
    const col = Math.floor((px - this.x) / this.cell);
    const row = Math.floor((py - this.y) / this.cell);
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return null;
    }
    return { col, row };
  }

  get bottom(): number {
    return this.y + this.height;
  }

  /** The gap in the shelf above a column, where its pests crawl out. */
  slot(col: number): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
    const top = HUD_HEIGHT + 6;
    return { x: this.x + (col + 0.2) * this.cell, y: top, width: this.cell * 0.6, height: this.y - top };
  }
}
