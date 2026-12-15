import * as Phaser from 'phaser';
import type { Simulation } from '../sim/simulation';
import type { Defender, DefenderDef, Pest } from '../sim/types';
import type { UpcomingSpawn } from '../sim/waves';
import { LAMP_OFF_KEY, pestCells, spriteKey } from './art';
import { BoardGeometry, COLORS, DESK_HEIGHT, GAME_HEIGHT, GAME_WIDTH, HUD_HEIGHT } from './layout';

/*
 * Draws the simulation: the library floor, lamplight, defenders, pests and
 * rubber bands. Positions are interpolated between the last two simulation
 * ticks so motion stays smooth at any frame rate. Nothing here changes the
 * simulation; effects for one-off events live in Effects.
 */

export const DEPTH = {
  background: 0,
  light: 5,
  glow: 6,
  preview: 8,
  warning: 19,
  ground: 20,
  projectiles: 40,
  flyers: 45,
  effects: 50,
  bars: 55,
  hud: 60,
  tray: 70,
  overlay: 90,
} as const;

/** How a defender's sprite moves when it acts. */
type Motion = 'bounce' | 'recoil' | 'chomp' | 'sway' | 'none';

const MOTION_MS: Readonly<Record<Motion, number>> = { bounce: 380, recoil: 170, chomp: 150, sway: 560, none: 0 };
const POP_MS = 240;
/** Seconds of warning before a pest crawls out of the shelf. */
const WARN_SECONDS = 3;
/** Multiplied into the colours of pests standing in the dark, where they take half damage. */
const DARK_TINT = 0x8d96bb;
/** Multiplied into a light-giving defender other than the Desk Lamp while it is knocked out. */
const DIMMED_TINT = 0x5a6080;

function motionFor(def: DefenderDef): Motion {
  if (def.produce) {
    return 'bounce';
  }
  if (def.shoot) {
    return 'recoil';
  }
  if (def.melee) {
    return 'chomp';
  }
  if (def.gust) {
    return 'sway';
  }
  return 'none';
}

function easeOutBack(t: number): number {
  const c = 1.70158;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

interface DefenderView {
  readonly defender: Defender;
  readonly sprite: Phaser.GameObjects.Image;
  readonly glow: Phaser.GameObjects.Image | null;
  readonly motion: Motion;
  readonly bornAt: number;
  lastAction: number;
  actedAt: number;
  lampOff: boolean;
  lampChangedAt: number;
  frame: number;
}

type PestTint = 'none' | 'dark' | 'flash';

interface PestView {
  readonly pest: Pest;
  readonly sprite: Phaser.GameObjects.Image;
  readonly baseScale: number;
  readonly flying: boolean;
  readonly phase: number;
  /** Column and row coordinate as drawn; they glide after sudden moves (steering, gusts). */
  displayCol: number;
  displayY: number;
  gliding: boolean;
  tint: PestTint;
  frame: number;
}

interface Warning {
  readonly icon: Phaser.GameObjects.Image;
  pest: string;
}

const BOOK_COLORS = [0x2b4a8b, 0xd9534f, 0xe08a24, 0x4f7bd1, 0x7d3f66, 0x3f6b4a, 0xd9c49a, 0x1a2c5c];

export class BoardView {
  readonly geometry: BoardGeometry;
  readonly #scene: Phaser.Scene;
  readonly #sim: Simulation;
  readonly #light: Phaser.GameObjects.Graphics;
  readonly #bars: Phaser.GameObjects.Graphics;
  readonly #warningGlow: Phaser.GameObjects.Graphics;
  readonly #warnings: Warning[] = [];
  readonly #soonest: (UpcomingSpawn | null)[];
  readonly #defenders = new Map<number, DefenderView>();
  readonly #pests = new Map<number, PestView>();
  readonly #projectiles = new Map<number, Phaser.GameObjects.Image>();
  readonly #projectilePool: Phaser.GameObjects.Image[] = [];
  readonly #seen = new Set<number>();
  #lightVersion = -1;
  #frame = 0;
  #lastTime: number | null = null;

  constructor(scene: Phaser.Scene, sim: Simulation) {
    this.#scene = scene;
    this.#sim = sim;
    this.geometry = new BoardGeometry(sim.cols, sim.rows);
    this.#drawBackground();
    this.#light = scene.add.graphics().setDepth(DEPTH.light);
    this.#bars = scene.add.graphics().setDepth(DEPTH.bars);
    this.#warningGlow = scene.add.graphics().setDepth(DEPTH.warning);
    for (let col = 0; col < sim.cols; col++) {
      const icon = scene.add.image(this.geometry.colX(col), this.#slotCentreY(), '__DEFAULT').setVisible(false).setDepth(DEPTH.warning);
      this.#warnings.push({ icon, pest: '' });
    }
    this.#soonest = new Array<UpcomingSpawn | null>(sim.cols).fill(null);
  }

  /** Sprite of a defender, for effects. */
  defenderSprite(uid: number): Phaser.GameObjects.Image | null {
    return this.#defenders.get(uid)?.sprite ?? null;
  }

  pestSprite(uid: number): Phaser.GameObjects.Image | null {
    return this.#pests.get(uid)?.sprite ?? null;
  }

  /** Screen position of a pest as currently drawn. */
  pestPosition(pest: Pest): { x: number; y: number } {
    const view = this.#pests.get(pest.uid);
    if (view !== undefined) {
      return { x: view.sprite.x, y: view.sprite.y };
    }
    return { x: this.geometry.colX(pest.col), y: this.geometry.rowY(pest.y) };
  }

  /** Screen position of the centre of a cell. */
  cellCentre(col: number, row: number): { x: number; y: number } {
    return { x: this.geometry.colX(col), y: this.geometry.rowY(row + 0.5) };
  }

  /** Detaches a pest's sprite so an effect can animate it out; the view forgets it. */
  releasePest(uid: number): Phaser.GameObjects.Image | null {
    const view = this.#pests.get(uid);
    if (view === undefined) {
      return null;
    }
    this.#pests.delete(uid);
    return view.sprite;
  }

  /** Detaches a defender's sprite (and drops its lamp glow) so an effect can animate it out. */
  releaseDefender(uid: number): Phaser.GameObjects.Image | null {
    const view = this.#defenders.get(uid);
    if (view === undefined) {
      return null;
    }
    this.#defenders.delete(uid);
    view.glow?.destroy();
    return view.sprite;
  }

  /**
   * Brings the drawing up to date. `alpha` is how far we are between the last
   * tick and the next; `time` is the game clock in ms, which stops while paused.
   */
  render(alpha: number, time: number): void {
    const dt = this.#lastTime === null ? 16.7 : Math.min(100, Math.max(0, time - this.#lastTime));
    this.#lastTime = time;
    this.#frame++;
    this.#syncLight();
    this.#syncDefenders(time);
    this.#syncPests(alpha, time, dt);
    this.#syncProjectiles(alpha);
    this.#syncWarnings(time);
    this.#drawBars();
  }

  // ------------------------------------------------------------ background

  #slotCentreY(): number {
    return (HUD_HEIGHT + 6 + this.geometry.y) / 2;
  }

  #drawBackground(): void {
    const g = this.#scene.make.graphics({}, false);
    const geo = this.geometry;
    g.fillStyle(COLORS.navy, 1);
    g.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Bookshelves on both sides of the aisles.
    const shelfTop = HUD_HEIGHT;
    const shelfBottom = geo.bottom + DESK_HEIGHT;
    for (const [x0, x1] of [
      [0, geo.x - 6],
      [geo.x + geo.width + 6, GAME_WIDTH],
    ] as const) {
      g.fillStyle(0x0e1630, 1);
      g.fillRect(x0, shelfTop, x1 - x0, shelfBottom - shelfTop);
      let seed = x0 * 7 + 13;
      const rand = (): number => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };
      for (let shelfY = shelfTop + 96; shelfY < shelfBottom; shelfY += 96) {
        let x = x0 + 6;
        while (x < x1 - 10) {
          const w = 9 + Math.floor(rand() * 9);
          const h = 52 + Math.floor(rand() * 30);
          if (x + w > x1 - 6) {
            break;
          }
          const color = BOOK_COLORS[Math.floor(rand() * BOOK_COLORS.length)] ?? COLORS.ink;
          const lean = rand() < 0.12;
          g.fillStyle(color, 0.55);
          if (lean) {
            g.fillTriangle(x, shelfY, x + w, shelfY, x + w + 8, shelfY - h + 4);
            g.fillTriangle(x, shelfY, x + 8, shelfY - h + 4, x + w + 8, shelfY - h + 4);
            x += w + 10;
          } else {
            g.fillRect(x, shelfY - h, w, h);
            g.fillStyle(0xffd38a, 0.25);
            g.fillRect(x + 2, shelfY - h + 8, w - 4, 2);
            g.fillRect(x + 2, shelfY - 12, w - 4, 2);
            x += w + 1;
          }
        }
        g.fillStyle(0x3a2612, 1);
        g.fillRect(x0, shelfY, x1 - x0, 8);
        g.fillStyle(0x5a3b1c, 1);
        g.fillRect(x0, shelfY, x1 - x0, 3);
      }
    }

    // The floor between the shelves: dark tiles, with faint floorboard seams running down the aisles.
    for (let row = 0; row < geo.rows; row++) {
      for (let col = 0; col < geo.cols; col++) {
        const shade = (row + col) % 2 === 0 ? 0x18233f : 0x1b2746;
        const left = geo.x + col * geo.cell;
        const top = geo.y + row * geo.cell;
        g.fillStyle(shade, 1);
        g.fillRect(left, top, geo.cell, geo.cell);
        g.fillStyle(0x0b1226, 0.35);
        g.fillRect(left + Math.round(geo.cell / 3), top, 1, geo.cell);
        g.fillRect(left + Math.round((geo.cell * 2) / 3), top, 1, geo.cell);
      }
    }
    g.lineStyle(1, 0x2c3a63, 0.6);
    for (let col = 0; col <= geo.cols; col++) {
      g.lineBetween(geo.x + col * geo.cell, geo.y, geo.x + col * geo.cell, geo.bottom);
    }
    for (let row = 0; row <= geo.rows; row++) {
      g.lineBetween(geo.x, geo.y + row * geo.cell, geo.x + geo.width, geo.y + row * geo.cell);
    }

    // The top shelf the pests crawl out from.
    g.fillStyle(0x3a2612, 1);
    g.fillRect(geo.x - 10, HUD_HEIGHT, geo.width + 20, geo.y - HUD_HEIGHT);
    g.fillStyle(0x221608, 1);
    for (let col = 0; col < geo.cols; col++) {
      g.fillRoundedRect(geo.x + col * geo.cell + geo.cell * 0.2, HUD_HEIGHT + 6, geo.cell * 0.6, geo.y - HUD_HEIGHT - 6, 6);
    }

    // The reading desk at the bottom of the aisles.
    const deskY = geo.bottom;
    g.fillStyle(0x5a3410, 1);
    g.fillRect(geo.x - 10, deskY, geo.width + 20, DESK_HEIGHT);
    g.fillStyle(0x7a4a1c, 1);
    g.fillRect(geo.x - 10, deskY, geo.width + 20, 6);
    g.fillStyle(0x3a220a, 1);
    g.fillRect(geo.x - 10, deskY + DESK_HEIGHT - 4, geo.width + 20, 4);

    g.generateTexture('board-background', GAME_WIDTH, GAME_HEIGHT);
    g.destroy();
    this.#scene.add.image(0, 0, 'board-background').setOrigin(0, 0).setDepth(DEPTH.background);
  }

  // ------------------------------------------------------------ light

  #syncLight(): void {
    if (this.#lightVersion === this.#sim.lightVersion) {
      return;
    }
    this.#lightVersion = this.#sim.lightVersion;
    const geo = this.geometry;
    const g = this.#light;
    g.clear();
    const light = this.#sim.light;
    for (let row = 0; row < geo.rows; row++) {
      for (let col = 0; col < geo.cols; col++) {
        const count = light[row * geo.cols + col] ?? 0;
        if (count === 0) {
          continue;
        }
        g.fillStyle(COLORS.amber, count > 1 ? 0.3 : 0.22);
        g.fillRect(geo.x + col * geo.cell, geo.y + row * geo.cell, geo.cell, geo.cell);
        g.lineStyle(2, COLORS.amberLight, 0.18);
        g.strokeRect(geo.x + col * geo.cell + 1, geo.y + row * geo.cell + 1, geo.cell - 2, geo.cell - 2);
      }
    }
  }

  // ------------------------------------------------------------ defenders

  #syncDefenders(time: number): void {
    const frame = this.#frame;
    for (const defender of this.#sim.defenders) {
      const view = this.#defenders.get(defender.uid) ?? this.#createDefender(defender, time);
      view.frame = frame;
      if (defender.lastActionTick !== view.lastAction) {
        view.lastAction = defender.lastActionTick;
        view.actedAt = time;
      }
      if (view.glow !== null) {
        this.#syncLamp(view, view.glow, time);
      }
      this.#pose(view, time);
    }
    for (const [uid, view] of this.#defenders) {
      if (view.frame !== frame) {
        view.sprite.destroy();
        view.glow?.destroy();
        this.#defenders.delete(uid);
      }
    }
  }

  #syncLamp(view: DefenderView, glow: Phaser.GameObjects.Image, time: number): void {
    const defender = view.defender;
    const off = defender.disabledTicks > 0;
    if (off !== view.lampOff) {
      view.lampOff = off;
      view.lampChangedAt = time;
      if (defender.def.id === 'lamp') {
        view.sprite.setTexture(off ? LAMP_OFF_KEY : spriteKey(defender.def.id));
      } else if (off) {
        view.sprite.setTint(DIMMED_TINT);
      } else {
        view.sprite.clearTint();
      }
    }
    if (off) {
      // The bulb sputters for a moment, then goes dark.
      const since = time - view.lampChangedAt;
      glow.setVisible(since < 420 && Math.floor(since / 60) % 2 === 0).setAlpha(0.35);
    } else {
      glow.setVisible(true).setAlpha(0.5 + Math.sin(time / 420 + defender.uid) * 0.06);
    }
  }

  /** Scale and rotation from the landing pop and the defender's action motion. */
  #pose(view: DefenderView, time: number): void {
    let sx = 1;
    let sy = 1;
    let rotation = 0;
    const age = time - view.bornAt;
    if (age < POP_MS) {
      const s = 0.6 + 0.4 * easeOutBack(Math.max(0, age) / POP_MS);
      sx = s;
      sy = s;
    }
    const duration = MOTION_MS[view.motion];
    const since = time - view.actedAt;
    if (since >= 0 && since < duration) {
      const k = since / duration;
      const wave = Math.sin(Math.PI * k);
      switch (view.motion) {
        case 'bounce':
          sy *= 1 + 0.14 * wave;
          sx *= 1 - 0.06 * wave;
          break;
        case 'recoil':
          sy *= 1 - 0.16 * (1 - k);
          sx *= 1 + 0.08 * (1 - k);
          break;
        case 'chomp':
          sy *= 1 - 0.22 * wave;
          sx *= 1 + 0.06 * wave;
          break;
        case 'sway':
          rotation = 0.3 * Math.sin(k * Math.PI * 3) * (1 - k);
          break;
        case 'none':
          break;
      }
    }
    view.sprite.setScale(sx, sy).setRotation(rotation);
  }

  #createDefender(defender: Defender, time: number): DefenderView {
    const geo = this.geometry;
    const centre = this.cellCentre(defender.col, defender.row);
    // Anchored at the base so squashes keep it standing on the floor.
    const sprite = this.#scene.add.image(centre.x, 0, spriteKey(defender.def.id)).setOrigin(0.5, 1);
    sprite.setY(centre.y + sprite.height / 2).setDepth(DEPTH.ground + (defender.row + 0.5) / 100);
    let glow: Phaser.GameObjects.Image | null = null;
    if (defender.def.light) {
      const diameter = (defender.def.light.radius * 2 + 1.4) * geo.cell;
      glow = this.#scene.add
        .image(centre.x, centre.y - geo.cell * 0.1, 'glow')
        .setDisplaySize(diameter, diameter)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(0.5)
        .setDepth(DEPTH.glow);
    }
    const view: DefenderView = {
      defender,
      sprite,
      glow,
      motion: motionFor(defender.def),
      bornAt: time,
      lastAction: defender.lastActionTick,
      actedAt: -Infinity,
      lampOff: false,
      lampChangedAt: time,
      frame: this.#frame,
    };
    this.#defenders.set(defender.uid, view);
    return view;
  }

  // ------------------------------------------------------------ pests

  #syncPests(alpha: number, time: number, dt: number): void {
    const geo = this.geometry;
    const sim = this.#sim;
    const frame = this.#frame;
    const tick = sim.tick;
    // Fraction of the remaining distance covered this frame when gliding.
    const glide = 1 - Math.pow(0.8, dt / 16.67);
    for (const pest of sim.pests) {
      const view = this.#pests.get(pest.uid) ?? this.#createPest(pest);
      view.frame = frame;
      if (view.displayCol !== pest.col) {
        view.displayCol += (pest.col - view.displayCol) * glide;
        if (Math.abs(pest.col - view.displayCol) < 0.01) {
          view.displayCol = pest.col;
        }
      }
      const y = pest.prevY + (pest.y - pest.prevY) * alpha;
      if (!view.gliding && Math.abs(y - view.displayY) > 0.15) {
        view.gliding = true;
      }
      if (view.gliding) {
        view.displayY += (y - view.displayY) * glide;
        if (Math.abs(y - view.displayY) < 0.01) {
          view.gliding = false;
          view.displayY = y;
        }
      } else {
        view.displayY = y;
      }

      const sprite = view.sprite;
      const t = time / 1000 + view.phase;
      let wobble: number;
      let bob: number;
      if (view.flying) {
        wobble = Math.sin(t * 3) * 0.06;
        sprite.setScale(view.baseScale * (0.82 + Math.abs(Math.sin(t * 14)) * 0.18), view.baseScale);
        bob = Math.sin(t * 2.4) * geo.cell * 0.05;
      } else {
        const chewing = pest.chewing !== 0;
        const speed = chewing ? 16 : 8;
        wobble = Math.sin(t * speed) * (chewing ? 0.1 : 0.06);
        bob = chewing ? -Math.abs(Math.sin(t * speed)) * geo.cell * 0.04 : 0;
        sprite.setDepth(DEPTH.ground + view.displayY / 100 + 0.001);
      }
      sprite.setRotation(wobble);
      sprite.setPosition(geo.colX(view.displayCol), geo.rowY(view.displayY) + bob);

      const tint: PestTint = pest.lastHitTick >= 0 && tick - pest.lastHitTick < 5 ? 'flash' : sim.isPestLit(pest) ? 'none' : 'dark';
      if (tint !== view.tint) {
        view.tint = tint;
        if (tint === 'flash') {
          sprite.setTintFill(0xffffff);
        } else if (tint === 'dark') {
          sprite.setTint(DARK_TINT);
        } else {
          sprite.clearTint();
        }
      }
    }
    for (const [uid, view] of this.#pests) {
      if (view.frame !== frame) {
        view.sprite.destroy();
        this.#pests.delete(uid);
      }
    }
  }

  #createPest(pest: Pest): PestView {
    const geo = this.geometry;
    const sprite = this.#scene.add.image(geo.colX(pest.col), geo.rowY(pest.y), spriteKey(pest.def.id));
    const flying = pest.def.flying === true;
    sprite.setDepth(flying ? DEPTH.flyers : DEPTH.ground);
    const baseScale = (geo.cell * pestCells(pest.def.id)) / sprite.width;
    sprite.setScale(baseScale);
    const view: PestView = {
      pest,
      sprite,
      baseScale,
      flying,
      phase: ((pest.uid * 0.6180339) % 1) * 10,
      displayCol: pest.col,
      displayY: pest.y,
      gliding: false,
      tint: 'none',
      frame: this.#frame,
    };
    this.#pests.set(pest.uid, view);
    return view;
  }

  // ------------------------------------------------------------ projectiles

  #syncProjectiles(alpha: number): void {
    const geo = this.geometry;
    const seen = this.#seen;
    seen.clear();
    for (const projectile of this.#sim.projectiles) {
      seen.add(projectile.uid);
      let sprite = this.#projectiles.get(projectile.uid);
      if (sprite === undefined) {
        sprite = this.#projectilePool.pop() ?? this.#scene.add.image(0, 0, 'band').setDepth(DEPTH.projectiles);
        this.#projectiles.set(projectile.uid, sprite);
      }
      const y = projectile.prevY + (projectile.y - projectile.prevY) * alpha;
      sprite.setPosition(geo.colX(projectile.col), geo.rowY(y)).setVisible(y > -0.2);
    }
    for (const [uid, sprite] of this.#projectiles) {
      if (!seen.has(uid)) {
        sprite.setVisible(false);
        this.#projectilePool.push(sprite);
        this.#projectiles.delete(uid);
      }
    }
  }

  // ------------------------------------------------------------ warnings

  /** Pulses the shelf openings where pests are about to crawl out, showing what is coming. */
  #syncWarnings(time: number): void {
    const soonest = this.#soonest;
    soonest.fill(null);
    for (const spawn of this.#sim.upcomingSpawns(WARN_SECONDS)) {
      if (soonest[spawn.col] === null) {
        soonest[spawn.col] = spawn;
      }
    }
    const g = this.#warningGlow;
    g.clear();
    const geo = this.geometry;
    const slotTop = HUD_HEIGHT + 6;
    const slotHeight = geo.y - slotTop;
    const slotWidth = geo.cell * 0.6;
    const pulse = 0.5 + 0.5 * Math.sin(time / 130);
    this.#warnings.forEach((warning, col) => {
      const spawn = soonest[col] ?? null;
      if (spawn === null) {
        warning.icon.setVisible(false);
        return;
      }
      g.fillStyle(spawn.pest.boss ? COLORS.danger : COLORS.amber, 0.16 + 0.22 * pulse);
      g.fillRoundedRect(geo.x + col * geo.cell + geo.cell * 0.2, slotTop, slotWidth, slotHeight, 6);
      const icon = warning.icon;
      if (warning.pest !== spawn.pest.id) {
        warning.pest = spawn.pest.id;
        icon.setTexture(spriteKey(spawn.pest.id));
        icon.setScale(Math.min((slotHeight * 0.92) / icon.height, (slotWidth * 0.8) / icon.width));
      }
      icon.setVisible(true).setAlpha(0.55 + 0.45 * pulse);
    });
  }

  // ------------------------------------------------------------ health bars

  #drawBars(): void {
    const g = this.#bars;
    g.clear();
    const geo = this.geometry;
    const width = geo.cell * 0.56;
    for (const view of this.#defenders.values()) {
      const defender = view.defender;
      if (defender.hp >= defender.def.hp) {
        continue;
      }
      const centre = this.cellCentre(defender.col, defender.row);
      this.#bar(g, centre.x - width / 2, centre.y + geo.cell * 0.36, width, defender.hp / defender.def.hp, COLORS.good);
    }
    for (const view of this.#pests.values()) {
      const pest = view.pest;
      if (pest.hp >= pest.maxHp || pest.y < -0.3) {
        continue;
      }
      const barWidth = Math.max(width * 0.7, view.sprite.displayWidth * 0.7);
      const x = view.sprite.x - barWidth / 2;
      const y = view.sprite.y - view.sprite.displayHeight / 2 - 8;
      this.#bar(g, x, y, barWidth, pest.hp / pest.maxHp, pest.def.boss ? COLORS.amber : COLORS.danger);
    }
  }

  #bar(g: Phaser.GameObjects.Graphics, x: number, y: number, width: number, fraction: number, color: number): void {
    g.fillStyle(0x02040b, 0.75);
    g.fillRect(x - 1, y - 1, width + 2, 7);
    g.fillStyle(color, 1);
    g.fillRect(x, y, Math.max(0, width * Math.min(1, fraction)), 5);
  }
}
