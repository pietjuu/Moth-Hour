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
