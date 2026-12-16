/*
 * All of the game's art, drawn in code as SVG and rasterised into textures at
 * start-up. Nothing is downloaded. Sprites face down the board, the way the
 * pests travel. Colours follow the palette in layout.ts: navy shadows, amber
 * lamplight, cream paper and ink-blue accents.
 */

import type { BoardGeometry } from './layout';

export interface ArtPiece {
  readonly key: string;
  /** Size in pixels to rasterise at. */
  readonly width: number;
  readonly height: number;
  /** viewBox width and height the drawing uses. */
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly body: string;
}

export function svgMarkup(piece: ArtPiece): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${piece.width}" height="${piece.height}" ` +
    `viewBox="0 0 ${piece.viewWidth} ${piece.viewHeight}">${piece.body}</svg>`
  );
}

const OUTLINE = '#0b1226';
const SHADOW = '<ellipse cx="50" cy="90" rx="32" ry="6" fill="#02040b" opacity=".45"/>';

// ------------------------------------------------------------ defenders (100 x 100)

const INKWELL = `${SHADOW}
<path d="M22 52c0-9 7-14 15-14h26c8 0 15 5 15 14v26c0 8-6 12-14 12H36c-8 0-14-4-14-12z" fill="#1a2c5c" stroke="${OUTLINE}" stroke-width="3"/>
<path d="M26 60h48v18c0 6-4 8-10 8H36c-6 0-10-2-10-8z" fill="#2b4a8b"/>
<path d="M26 60c8 4 16-3 24 0s16 4 24 0" fill="none" stroke="#4f7bd1" stroke-width="3"/>
<rect x="37" y="25" width="26" height="15" rx="3" fill="#2b4a8b" stroke="${OUTLINE}" stroke-width="3"/>
<rect x="34" y="64" width="32" height="15" rx="2" fill="#f3e6c8" stroke="#d9c49a" stroke-width="1.5"/>
<path d="M39 69h22M39 74h14" stroke="#2b4a8b" stroke-width="2" stroke-linecap="round"/>
<path d="M30 48c1-4 4-6 8-6" fill="none" stroke="#8fb0ff" stroke-width="3" stroke-linecap="round" opacity=".8"/>
<path d="M51 32 78 5" stroke="#6b4a24" stroke-width="2.5"/>
<path d="M56 28c6-12 16-20 30-24-4 13-13 21-27 27z" fill="#fff4dc" stroke="#d9c49a" stroke-width="2"/>
<path d="M60 26c6-6 13-12 21-17" fill="none" stroke="#d9c49a" stroke-width="1.5"/>`;

const SLINGER = `${SHADOW}
<path d="M43 90V60L21 25l9-6 20 30 20-30 9 6-22 35v30z" fill="#e08a24" stroke="#5a3410" stroke-width="3" stroke-linejoin="round"/>
<path d="M46 62v26M54 62v26" stroke="#ffb54d" stroke-width="2" opacity=".7"/>
<rect x="41" y="70" width="18" height="8" rx="2" fill="#f3e6c8" stroke="#5a3410" stroke-width="2"/>
<rect x="41" y="80" width="18" height="5" fill="#2b4a8b"/>
<path d="M25 22c8 16 17 22 25 22s17-6 25-22" fill="none" stroke="#d9534f" stroke-width="4" stroke-linecap="round"/>
<ellipse cx="50" cy="43" rx="9" ry="6" fill="#8c2f2a" stroke="#5a1a16" stroke-width="2"/>
<circle cx="50" cy="40" r="4" fill="#fff4dc"/>`;

const BOOKEND = `${SHADOW}
<path d="M16 88V20c0-4 3-7 7-7h17v60h46v15z" fill="#22305a" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
<path d="M20 22v62" stroke="#4f7bd1" stroke-width="2" opacity=".5"/>
<path d="M29 31a9 9 0 1 0 6 15 7 7 0 1 1-6-15z" fill="#ffb54d"/>
<circle cx="28" cy="62" r="2.5" fill="#ffb54d"/><circle cx="28" cy="78" r="2.5" fill="#ffb54d"/>
<rect x="43" y="30" width="14" height="43" fill="#d9534f" stroke="${OUTLINE}" stroke-width="2.5"/>
<path d="M46 36h8M46 66h8" stroke="#ffd38a" stroke-width="2"/>
<rect x="58" y="24" width="12" height="49" fill="#2b4a8b" stroke="${OUTLINE}" stroke-width="2.5"/>
<path d="M60 31h8M60 64h8" stroke="#ffd38a" stroke-width="2"/>
<path d="m71 73 10-38 10 3-10 35z" fill="#f3e6c8" stroke="${OUTLINE}" stroke-width="2.5" stroke-linejoin="round"/>`;

function lampBody(on: boolean): string {
  const bulb = on ? '#ffe7a8' : '#3b4566';
  const glow = on ? '<ellipse cx="50" cy="50" rx="30" ry="12" fill="#ffd38a" opacity=".45"/>' : '';
  return `${SHADOW}
${glow}
<ellipse cx="50" cy="84" rx="24" ry="7" fill="#e08a24" stroke="#5a3410" stroke-width="3"/>
<path d="M47 84V44h6v40" fill="#ffb54d" stroke="#5a3410" stroke-width="2.5"/>
<ellipse cx="50" cy="48" rx="15" ry="6" fill="${bulb}"/>
<path d="M15 47c4-18 18-29 35-29s31 11 35 29z" fill="#2b4a8b" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
<path d="M24 41c5-10 14-16 26-17" fill="none" stroke="#8fb0ff" stroke-width="3" stroke-linecap="round" opacity=".7"/>
<path d="M71 47v13" stroke="#ffb54d" stroke-width="2"/><circle cx="71" cy="62" r="3" fill="#ffb54d"/>`;
}

const STAPLER = `${SHADOW}
<path d="M12 81h76v8H12z" fill="#4a5470" stroke="${OUTLINE}" stroke-width="2.5"/>
<path d="M17 79h63c5 0 8-3 8-7v-4H22c-5 0-8 3-8 7z" fill="#a3abc0" stroke="${OUTLINE}" stroke-width="2.5"/>
<path d="M13 63c0-13 8-21 22-21l48 5c6 1 8 5 6 10l-2 6-67 3c-5 0-7-1-7-3z" fill="#2b4a8b" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
<path d="M22 50c4-3 9-4 15-4l42 4" fill="none" stroke="#8fb0ff" stroke-width="3" stroke-linecap="round" opacity=".75"/>
<circle cx="21" cy="68" r="5" fill="#ffb54d" stroke="#5a3410" stroke-width="2"/>
<path d="M80 64h6v4h-6z" fill="#d9c49a"/>`;

const FAN = `${SHADOW}
<path d="M50 84 12 44a54 54 0 0 1 76 0z" fill="#fff4dc" stroke="${OUTLINE}" stroke-width="3" stroke-linejoin="round"/>
<path d="m50 84-29-47a54 54 0 0 1 14-7zm0 0-1-56a54 54 0 0 1 15 2zm0 0 28-46a54 54 0 0 1 10 9z" fill="#4f7bd1" opacity=".85"/>
<path d="m50 84-38-40m38 40-29-47m29 47-15-54m15 54-1-56m1 56 14-54m-14 54 28-46m-28 46 38-40" stroke="#22305a" stroke-width="1.6"/>
<path d="M16 41a52 52 0 0 1 68 0" fill="none" stroke="#ffb54d" stroke-width="3"/>
<circle cx="50" cy="83" r="5" fill="#e08a24" stroke="#5a3410" stroke-width="2"/>`;

// ------------------------------------------------------------ pests (facing down)

const BOOKMITE = `
<ellipse cx="32" cy="56" rx="17" ry="4" fill="#02040b" opacity=".4"/>
<g stroke="#4a3018" stroke-width="2.5" stroke-linecap="round" fill="none">
<path d="M19 24 9 18M18 32H6m13 8-9 7M45 24l10-6M46 32h12M45 40l9 7"/></g>
<ellipse cx="32" cy="28" rx="15" ry="17" fill="#c9a26b" stroke="#4a3018" stroke-width="2.5"/>
<path d="M19 22c8 3 18 3 26 0M18 30c9 3 19 3 28 0" fill="none" stroke="#8a6338" stroke-width="2"/>
<ellipse cx="32" cy="45" rx="10" ry="8" fill="#a87d45" stroke="#4a3018" stroke-width="2.5"/>
<path d="M27 51c-3 4-1 8 3 7m7-7c3 4 1 8-3 7" fill="none" stroke="#4a3018" stroke-width="2.5" stroke-linecap="round"/>
<circle cx="28" cy="45" r="2" fill="#1b1206"/><circle cx="36" cy="45" r="2" fill="#1b1206"/>
<path d="M26 17c3-3 9-4 13-2" fill="none" stroke="#f3e6c8" stroke-width="2" stroke-linecap="round" opacity=".6"/>`;

const SILVERFISH = `
<ellipse cx="28" cy="66" rx="12" ry="3" fill="#02040b" opacity=".4"/>
<g stroke="#5d6680" stroke-width="2" stroke-linecap="round" fill="none">
<path d="M22 4 16 0m6 6-2-6m14 4 6-4m-6 6 2-6"/>
<path d="m18 30-8-3m8 11-9 1m9 7-7 5m20-21 8-3m-8 11 9 1m-9 7 7 5"/>
<path d="M24 62c-6 5-10 9-14 10m22-8c6 5 10 9 14 10"/></g>
<path d="M28 6c8 0 12 10 12 24 0 16-5 30-12 36-7-6-12-20-12-36 0-14 4-24 12-24z" fill="#c4ccdc" stroke="#4a5470" stroke-width="2.5"/>
<path d="M19 20h18M18 28h20M18 36h20M19 44h18M21 52h14" stroke="#8792ab" stroke-width="1.6"/>
<path d="M24 12c-2 8-2 30 1 44" fill="none" stroke="#fff" stroke-width="2" opacity=".55"/>
<circle cx="24" cy="58" r="1.6" fill="#1b2030"/><circle cx="32" cy="58" r="1.6" fill="#1b2030"/>`;

const GOLEM = `
<ellipse cx="50" cy="92" rx="34" ry="6" fill="#02040b" opacity=".45"/>
<path d="M18 62c-8-6-6-18 3-20-2-12 10-21 20-15 4-9 18-9 22 0 11-5 22 4 19 15 9 3 10 15 2 20 4 10-5 21-16 18-5 8-19 9-25 1-10 5-23-3-21-13-7 0-9-4-4-6z" fill="#7d8296" stroke="#3a3e4e" stroke-width="3" stroke-linejoin="round"/>
<path d="M30 40c6-4 14-4 18 0m10-2c6-3 12-2 16 2M26 76c6 3 13 3 18 0m14 2c6 2 12 1 16-3" fill="none" stroke="#5a5f72" stroke-width="2.5" stroke-linecap="round"/>
<circle cx="34" cy="52" r="5" fill="#9ba0b2"/><circle cx="70" cy="66" r="6" fill="#9ba0b2"/><circle cx="56" cy="34" r="4" fill="#9ba0b2"/>
<ellipse cx="40" cy="62" rx="6" ry="5" fill="#1a1d28"/><ellipse cx="60" cy="62" rx="6" ry="5" fill="#1a1d28"/>
<circle cx="40" cy="62" r="3" fill="#ffb54d"/><circle cx="60" cy="62" r="3" fill="#ffb54d"/>
<path d="M44 74c4 2 8 2 12 0" fill="none" stroke="#1a1d28" stroke-width="3" stroke-linecap="round"/>
<path d="M12 70c-6 4-7 10-3 12m79-12c6 4 7 10 3 12" fill="none" stroke="#3a3e4e" stroke-width="5" stroke-linecap="round"/>`;

const MOTH = `
<ellipse cx="40" cy="62" rx="22" ry="4" fill="#02040b" opacity=".35"/>
<path d="M38 26C24 6 6 6 3 16c-3 12 10 22 31 20zm4 0C56 6 74 6 77 16c3 12-10 22-31 20z" fill="#f3e6c8" stroke="#6b5434" stroke-width="2.5" stroke-linejoin="round"/>
<path d="M36 34C22 36 10 44 12 52c2 7 14 5 25-8zm8 0c14 2 26 10 24 18-2 7-14 5-25-8z" fill="#d9b27a" stroke="#6b5434" stroke-width="2.5" stroke-linejoin="round"/>
<circle cx="18" cy="19" r="6" fill="#ffb54d" stroke="#6b5434" stroke-width="2"/><circle cx="18" cy="19" r="2.5" fill="#2b4a8b"/>
<circle cx="62" cy="19" r="6" fill="#ffb54d" stroke="#6b5434" stroke-width="2"/><circle cx="62" cy="19" r="2.5" fill="#2b4a8b"/>
<path d="M10 28c8 2 16 3 24 3m36-3c-8 2-16 3-24 3" fill="none" stroke="#c9a26b" stroke-width="1.5"/>
<ellipse cx="40" cy="34" rx="6" ry="16" fill="#8a6338" stroke="#4a3018" stroke-width="2.5"/>
<path d="M35 28h10M35 34h10M36 40h8" stroke="#6b4a24" stroke-width="1.5"/>
<path d="M38 49c-4 5-9 8-14 9m18-9c4 5 9 8 14 9" fill="none" stroke="#4a3018" stroke-width="2" stroke-linecap="round"/>
<path d="M26 57l-3-3m4 1-1-4m31 6 3-3m-4 1 1-4" stroke="#4a3018" stroke-width="1.5"/>`;

const LEECH = `
<ellipse cx="28" cy="64" rx="15" ry="3.5" fill="#02040b" opacity=".4"/>
<path d="M28 4c11 0 17 9 17 22 0 15-4 26-8 31-2 4-6 6-9 6s-7-2-9-6c-4-5-8-16-8-31C11 13 17 4 28 4z" fill="#1a2c5c" stroke="#070d1f" stroke-width="2.5"/>
<path d="M14 18c9 3 19 3 28 0M13 28c10 3 20 3 30 0M14 38c9 3 19 3 28 0M17 47c7 2 15 2 22 0" fill="none" stroke="#2b4a8b" stroke-width="2.5"/>
<path d="M20 12c-3 8-3 20-1 30" fill="none" stroke="#8fb0ff" stroke-width="2.5" stroke-linecap="round" opacity=".65"/>
<ellipse cx="28" cy="58" rx="7" ry="5" fill="#6a1f3a" stroke="#070d1f" stroke-width="2"/>
<circle cx="28" cy="58" r="3" fill="#120612"/>
<path d="M23 55l1 2m4-3v2m4-1-1 2" stroke="#f3e6c8" stroke-width="1.2"/>
<circle cx="22" cy="50" r="1.8" fill="#ffd38a"/><circle cx="34" cy="50" r="1.8" fill="#ffd38a"/>`;

const WEEVIL = `
<ellipse cx="60" cy="118" rx="40" ry="6" fill="#02040b" opacity=".5"/>
<g stroke="#2a1420" stroke-width="5" stroke-linecap="round" fill="none">
<path d="M30 42 12 32l-6 6m24 20H8l-4 8m28 8-16 14-2 8m70-62 18-10 6 6M90 58h22l4 8m-28 8 16 14 2 8"/></g>
<ellipse cx="60" cy="52" rx="32" ry="40" fill="#5b2c4a" stroke="#2a1420" stroke-width="3.5"/>
<path d="M60 12v80" stroke="#2a1420" stroke-width="3"/>
<path d="M36 26c5 30 5 50 1 62m47-62c-5 30-5 50-1 62" fill="none" stroke="#7d3f66" stroke-width="3"/>
<path d="M44 20l4 9 4-11 4 11 4-12 4 12 4-11 4 11 4-9" fill="none" stroke="#ffb54d" stroke-width="3" stroke-linejoin="round"/>
<circle cx="45" cy="44" r="3.5" fill="#ffb54d"/><circle cx="75" cy="44" r="3.5" fill="#ffb54d"/>
<circle cx="47" cy="66" r="3" fill="#ffb54d"/><circle cx="73" cy="66" r="3" fill="#ffb54d"/>
<path d="M42 16c6-4 14-6 22-5" fill="none" stroke="#c98bb3" stroke-width="3" stroke-linecap="round" opacity=".6"/>
<ellipse cx="60" cy="94" rx="15" ry="9" fill="#4a2038" stroke="#2a1420" stroke-width="3"/>
<circle cx="52" cy="92" r="3" fill="#ffd38a"/><circle cx="68" cy="92" r="3" fill="#ffd38a"/>
<path d="M56 102h8l-1 16h-6z" fill="#4a2038" stroke="#2a1420" stroke-width="3" stroke-linejoin="round"/>
<path d="M57 118l-4 4m10-4 4 4" stroke="#2a1420" stroke-width="3" stroke-linecap="round"/>
<path d="M57 106c-8 0-14 4-17 10l-3 2m26-12c8 0 14 4 17 10l3 2" fill="none" stroke="#2a1420" stroke-width="2.5" stroke-linecap="round"/>`;

// ------------------------------------------------------------ small pieces

const BAND = `
<path d="M7 3c-4 0-5 5-4 9 1 5 2 9 4 9s3-4 4-9c1-4 0-9-4-9z" fill="none" stroke="#d9534f" stroke-width="2.5"/>
<circle cx="7" cy="7" r="2.6" fill="#fff4dc"/>`;

const INK_DROP = `
<path d="M14 2C10 9 5 14 5 19a9 9 0 0 0 18 0c0-5-5-10-9-17z" fill="#4f7bd1" stroke="#0b1226" stroke-width="2"/>
<path d="M10 18c0 3 2 5 4 5" fill="none" stroke="#c7d6ff" stroke-width="2" stroke-linecap="round"/>`;

const PAGE = `
<path d="M3 2h14l6 6v20H3z" fill="#fff4dc" stroke="#6b5434" stroke-width="2" stroke-linejoin="round"/>
<path d="M17 2v6h6" fill="#d9c49a" stroke="#6b5434" stroke-width="2" stroke-linejoin="round"/>
<path d="M7 13h12M7 18h12M7 23h8" stroke="#2b4a8b" stroke-width="1.8" stroke-linecap="round"/>`;

const PAGE_LOST = `
<path d="M3 2h14l6 6v20H3z" fill="none" stroke="#3b4566" stroke-width="2" stroke-dasharray="3 3" stroke-linejoin="round"/>`;

const PAUSE = `
<circle cx="20" cy="20" r="18" fill="#141f3d" stroke="#d9c49a" stroke-width="2.5"/>
<rect x="13" y="12" width="5" height="16" rx="1.5" fill="#f3e6c8"/><rect x="22" y="12" width="5" height="16" rx="1.5" fill="#f3e6c8"/>`;

const SOUND_ON = `
<circle cx="20" cy="20" r="18" fill="#141f3d" stroke="#d9c49a" stroke-width="2.5"/>
<path d="M10 16h5l6-5v18l-6-5h-5z" fill="#f3e6c8"/>
<path d="M25 15c2 3 2 7 0 10m3-13c4 5 4 11 0 16" fill="none" stroke="#f3e6c8" stroke-width="2.2" stroke-linecap="round"/>`;

const SOUND_OFF = `
<circle cx="20" cy="20" r="18" fill="#141f3d" stroke="#d9c49a" stroke-width="2.5"/>
<path d="M10 16h5l6-5v18l-6-5h-5z" fill="#8e9bc0"/>
<path d="m25 16 7 8m0-8-7 8" stroke="#ff8a7a" stroke-width="2.5" stroke-linecap="round"/>`;

const REMOVE = `
<path d="M8 30 26 12l12 12-18 18H8z" fill="#e88e8a" stroke="#0b1226" stroke-width="2.5" stroke-linejoin="round"/>
<path d="m26 12 6-6 12 12-6 6z" fill="#f3e6c8" stroke="#0b1226" stroke-width="2.5" stroke-linejoin="round"/>
<path d="M8 42h34" stroke="#d9c49a" stroke-width="2.5" stroke-linecap="round"/>`;

const LOCK = `
<rect x="6" y="18" width="28" height="22" rx="4" fill="#d9c49a" stroke="#0b1226" stroke-width="2.5"/>
<path d="M12 18v-5a8 8 0 0 1 16 0v5" fill="none" stroke="#d9c49a" stroke-width="4"/>
<circle cx="20" cy="28" r="3" fill="#0b1226"/>`;

const GLOW = `
<defs><radialGradient id="g"><stop offset="0" stop-color="#ffd38a" stop-opacity=".9"/>
<stop offset=".45" stop-color="#ffb54d" stop-opacity=".35"/><stop offset="1" stop-color="#ffb54d" stop-opacity="0"/></radialGradient></defs>
<circle cx="50" cy="50" r="50" fill="url(#g)"/>`;

const PUFF = `
<defs><radialGradient id="p"><stop offset="0" stop-color="#ffffff" stop-opacity=".9"/>
<stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>
<circle cx="50" cy="50" r="50" fill="url(#p)"/>`;

/** A four-pointed glint; white, so effects can tint it. */
const SPARK = `<path d="M12 0 L14.6 9.4 L24 12 L14.6 14.6 L12 24 L9.4 14.6 L0 12 L9.4 9.4 Z" fill="#ffffff"/>`;

/** A gust of air: a soft white stroke that fades toward its tail. */
const STREAK = `
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/>
<stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient></defs>
<rect x="1" y="0" width="6" height="48" rx="3" fill="url(#s)"/>`;

/** A torn scrap of paper. */
const SCRAP = `<path d="M1 3 L12 1 L15 9 L9 13 L2 11 Z" fill="#f3e6c8" stroke="#b9a479" stroke-width="1"/>`;

/** The key of the texture for a defender or pest id. */
export const spriteKey = (id: string): string => `sprite-${id}`;
export const LAMP_OFF_KEY = 'sprite-lamp-off';

const DEFENDER_ART: Record<string, string> = {
  inkwell: INKWELL,
  slinger: SLINGER,
  bookend: BOOKEND,
  lamp: lampBody(true),
  stapler: STAPLER,
  fan: FAN,
};

interface PestArt {
  readonly body: string;
  readonly viewWidth: number;
  readonly viewHeight: number;
  /** Width on the board, in cells. */
  readonly cells: number;
}

const PEST_ART: Record<string, PestArt> = {
  bookmite: { body: BOOKMITE, viewWidth: 64, viewHeight: 64, cells: 0.68 },
  silverfish: { body: SILVERFISH, viewWidth: 56, viewHeight: 72, cells: 0.52 },
  golem: { body: GOLEM, viewWidth: 100, viewHeight: 100, cells: 0.98 },
  moth: { body: MOTH, viewWidth: 80, viewHeight: 66, cells: 0.86 },
  leech: { body: LEECH, viewWidth: 56, viewHeight: 68, cells: 0.56 },
  weevil: { body: WEEVIL, viewWidth: 120, viewHeight: 124, cells: 1.22 },
};

/** Fallback drawings so a defender or pest added only to the JSON still has a sprite. */
function genericDefender(): string {
  return `${SHADOW}<rect x="22" y="22" width="56" height="62" rx="10" fill="#22305a" stroke="${OUTLINE}" stroke-width="3"/>
<circle cx="50" cy="50" r="14" fill="#ffb54d"/>`;
}

function genericPest(): string {
  return `<ellipse cx="32" cy="32" rx="18" ry="22" fill="#8a6338" stroke="#4a3018" stroke-width="3"/>
<circle cx="26" cy="44" r="3" fill="#ffd38a"/><circle cx="38" cy="44" r="3" fill="#ffd38a"/>`;
}

export function pestCells(id: string): number {
  return PEST_ART[id]?.cells ?? 0.7;
}

// ------------------------------------------------------------ interface panels
//
// Card frames, lit cells and shelf glows are drawn once here rather than with
// Phaser graphics, which re-trace every rounded corner on every frame.

/** Defender cards in the tray, and the remove tool beside them. */
export const CARD = { width: 92, height: 100, removeWidth: 70, radius: 10 } as const;
/** Room around a panel so a 4 px border is not cut off. */
export const PANEL_MARGIN = 3;

interface PanelStyle {
  readonly fill: string;
  readonly fillOpacity?: number;
  readonly stroke?: string;
  readonly strokeWidth?: number;
}

function panel(key: string, width: number, height: number, radius: number, style: PanelStyle): ArtPiece {
  const m = PANEL_MARGIN;
  const stroke = style.stroke === undefined ? '' : ` stroke="${style.stroke}" stroke-width="${style.strokeWidth ?? 2}"`;
  const body = `<rect x="${m}" y="${m}" width="${width}" height="${height}" rx="${radius}" fill="${style.fill}" fill-opacity="${style.fillOpacity ?? 1}"${stroke}/>`;
  return { key, width: width + 2 * m, height: height + 2 * m, viewWidth: width + 2 * m, viewHeight: height + 2 * m, body };
}

/** A lit board cell: an amber wash with a faint rim, stronger where two lamps overlap. */
function litCell(key: string, cell: number, opacity: number): ArtPiece {
  const body =
    `<rect width="${cell}" height="${cell}" fill="#ffb54d" fill-opacity="${opacity}"/>` +
    `<rect x="1" y="1" width="${cell - 2}" height="${cell - 2}" fill="none" stroke="#ffd38a" stroke-opacity=".18" stroke-width="2"/>`;
  return { key, width: cell, height: cell, viewWidth: cell, viewHeight: cell, body };
}

function interfacePieces(geometry: BoardGeometry): ArtPiece[] {
  const { width, height, removeWidth, radius } = CARD;
  const slot = geometry.slot(0);
  const slotWidth = Math.round(slot.width);
  const slotHeight = Math.round(slot.height);
  return [
    panel('ui-card', width, height, radius, { fill: '#f3e6c8', stroke: '#d9c49a', strokeWidth: 2 }),
    panel('ui-card-selected', width, height, radius, { fill: '#f3e6c8', stroke: '#ffb54d', strokeWidth: 4 }),
    panel('ui-card-locked', width, height, radius, { fill: '#22305a', stroke: '#d9c49a', strokeWidth: 2 }),
    panel('ui-card-shade', width, height, radius, { fill: '#0b1226', fillOpacity: 0.62 }),
    panel('ui-remove', removeWidth, height, radius, { fill: '#141f3d', stroke: '#22305a', strokeWidth: 2 }),
    panel('ui-remove-selected', removeWidth, height, radius, { fill: '#22305a', stroke: '#ffb54d', strokeWidth: 4 }),
    litCell('ui-light-1', geometry.cell, 0.22),
    litCell('ui-light-2', geometry.cell, 0.3),
    {
      key: 'ui-slot',
      width: slotWidth,
      height: slotHeight,
      viewWidth: slotWidth,
      viewHeight: slotHeight,
      body: `<rect width="${slotWidth}" height="${slotHeight}" rx="6" fill="#ffffff"/>`,
    },
  ];
}

/** Every texture the game needs, sized for the board's cells. */
export function buildArt(geometry: BoardGeometry, defenderIds: readonly string[], pestIds: readonly string[]): ArtPiece[] {
  const cell = geometry.cell;
  const size = Math.round(cell * 0.96);
  const pieces: ArtPiece[] = [];
  for (const id of defenderIds) {
    pieces.push({ key: spriteKey(id), width: size, height: size, viewWidth: 100, viewHeight: 100, body: DEFENDER_ART[id] ?? genericDefender() });
  }
  pieces.push({ key: LAMP_OFF_KEY, width: size, height: size, viewWidth: 100, viewHeight: 100, body: lampBody(false) });
  for (const id of pestIds) {
    const art = PEST_ART[id] ?? { body: genericPest(), viewWidth: 64, viewHeight: 64, cells: 0.7 };
    const width = Math.round(cell * art.cells);
    pieces.push({
      key: spriteKey(id),
      width,
      height: Math.round((width * art.viewHeight) / art.viewWidth),
      viewWidth: art.viewWidth,
      viewHeight: art.viewHeight,
      body: art.body,
    });
  }
  const small = (key: string, body: string, width: number, height: number, viewWidth: number, viewHeight: number): void => {
    pieces.push({ key, width, height, viewWidth, viewHeight, body });
  };
  small('band', BAND, Math.round(cell * 0.16), Math.round(cell * 0.27), 14, 24);
  small('icon-ink', INK_DROP, 30, 30, 28, 28);
  small('icon-ink-small', INK_DROP, 18, 18, 28, 28);
  small('icon-page', PAGE, 24, 28, 26, 30);
  small('icon-page-lost', PAGE_LOST, 24, 28, 26, 30);
  small('icon-pause', PAUSE, 44, 44, 40, 40);
  small('icon-sound-on', SOUND_ON, 44, 44, 40, 40);
  small('icon-sound-off', SOUND_OFF, 44, 44, 40, 40);
  small('icon-remove', REMOVE, 44, 44, 50, 50);
  small('icon-lock', LOCK, 30, 30, 40, 44);
  small('glow', GLOW, 256, 256, 100, 100);
  small('puff', PUFF, 64, 64, 100, 100);
  small('spark', SPARK, 24, 24, 24, 24);
  small('streak', STREAK, 8, 48, 8, 48);
  small('scrap', SCRAP, 16, 14, 16, 14);
  pieces.push(...interfacePieces(geometry));
  return pieces;
}
