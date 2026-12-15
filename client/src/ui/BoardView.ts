import * as Phaser from 'phaser';
import type { Simulation } from '../sim/simulation';
import type { Defender, Pest, Projectile } from '../sim/types';
import { LAMP_OFF_KEY, pestCells, spriteKey } from './art';
import { BoardGeometry, COLORS, DESK_HEIGHT, GAME_HEIGHT, GAME_WIDTH, HUD_HEIGHT } from './layout';

/*
 * Draws the simulation: the library floor, lamplight, defenders, pests and
 * rubber bands. Positions are interpolated between the last two simulation
 * ticks so motion stays smooth at any frame rate.
 */

export const DEPTH = {
  background: 0,
  light: 5,
  glow: 6,
  preview: 8,
  ground: 20,
  projectiles: 40,
  flyers: 45,
  effects: 50,
  bars: 55,
  hud: 60,
  tray: 70,
  overlay: 90,
} as const;

interface DefenderView {
  readonly defender: Defender;
  readonly sprite: Phaser.GameObjects.Image;
  lampOff: boolean;
}

interface PestView {
  readonly pest: Pest;
  readonly sprite: Phaser.GameObjects.Image;
  /** Column shown on screen; eases toward the pest's column when a moth steers. */
  displayCol: number;
  readonly phase: number;
}

const BOOK_COLORS = [0x2b4a8b, 0xd9534f, 0xe08a24, 0x4f7bd1, 0x7d3f66, 0x3f6b4a, 0xd9c49a, 0x1a2c5c];

export class BoardView {
  readonly geometry: BoardGeometry;
  readonly #scene: Phaser.Scene;
  readonly #sim: Simulation;
  readonly #light: Phaser.GameObjects.Graphics;
  readonly #bars: Phaser.GameObjects.Graphics;
  readonly #glows = new Map<number, Phaser.GameObjects.Image>();
  readonly #defenders = new Map<number, DefenderView>();
  readonly #pests = new Map<number, PestView>();
  readonly #projectiles = new Map<number, Phaser.GameObjects.Image>();
  readonly #projectilePool: Phaser.GameObjects.Image[] = [];
  #lightVersion = -1;

  constructor(scene: Phaser.Scene, sim: Simulation) {
    this.#scene = scene;
    this.#sim = sim;
    this.geometry = new BoardGeometry(sim.cols, sim.rows);
    this.#drawBackground();
    this.#light = scene.add.graphics().setDepth(DEPTH.light);
    this.#bars = scene.add.graphics().setDepth(DEPTH.bars);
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

  /** Detaches a pest's sprite so an effect can animate it out; the view forgets it. */
  releasePest(uid: number): Phaser.GameObjects.Image | null {
    const view = this.#pests.get(uid);
    if (view === undefined) {
      return null;
    }
    this.#pests.delete(uid);
    return view.sprite;
  }

  releaseDefender(uid: number): Phaser.GameObjects.Image | null {
    const view = this.#defenders.get(uid);
    if (view === undefined) {
      return null;
    }
    this.#defenders.delete(uid);
    this.#glows.get(uid)?.destroy();
    this.#glows.delete(uid);
    return view.sprite;
  }

  /** Brings the drawing up to date. `alpha` is how far we are between the last tick and the next. */
  render(alpha: number, time: number): void {
    this.#syncLight();
    this.#syncDefenders(time);
    this.#syncPests(alpha, time);
    this.#syncProjectiles(alpha);
    this.#drawBars();
  }

  // ------------------------------------------------------------ background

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
    const seen = new Set<number>();
    for (const defender of this.#sim.defenders) {
      seen.add(defender.uid);
      let view = this.#defenders.get(defender.uid);
      if (view === undefined) {
        view = this.#createDefender(defender);
      }
      const lampOff = defender.def.light !== undefined && defender.disabledTicks > 0;
      if (lampOff !== view.lampOff) {
        view.lampOff = lampOff;
        view.sprite.setTexture(lampOff ? LAMP_OFF_KEY : spriteKey(defender.def.id));
        this.#glows.get(defender.uid)?.setVisible(!lampOff);
      }
      const glow = this.#glows.get(defender.uid);
      if (glow !== undefined && !lampOff) {
        glow.setAlpha(0.5 + Math.sin(time / 420 + defender.uid) * 0.06);
      }
    }
    for (const [uid, view] of this.#defenders) {
      if (!seen.has(uid)) {
        view.sprite.destroy();
        this.#defenders.delete(uid);
        this.#glows.get(uid)?.destroy();
        this.#glows.delete(uid);
      }
    }
  }

  #createDefender(defender: Defender): DefenderView {
    const geo = this.geometry;
    const x = geo.colX(defender.col);
    const y = geo.rowY(defender.row + 0.5);
    const sprite = this.#scene.add.image(x, y, spriteKey(defender.def.id)).setDepth(DEPTH.ground + (defender.row + 0.5) / 100);
    // A small pop as it lands.
    sprite.setScale(0.6);
    this.#scene.tweens.add({ targets: sprite, scale: 1, duration: 220, ease: 'Back.Out' });
    const view: DefenderView = { defender, sprite, lampOff: false };
    this.#defenders.set(defender.uid, view);
    if (defender.def.light) {
      const diameter = (defender.def.light.radius * 2 + 1.4) * geo.cell;
      const glow = this.#scene.add
        .image(x, y - geo.cell * 0.1, 'glow')
        .setDisplaySize(diameter, diameter)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(0.5)
        .setDepth(DEPTH.glow);
      this.#glows.set(defender.uid, glow);
    }
    return view;
  }

  // ------------------------------------------------------------ pests

  #syncPests(alpha: number, time: number): void {
    const geo = this.geometry;
    const seen = new Set<number>();
    const tick = this.#sim.tick;
    for (const pest of this.#sim.pests) {
      seen.add(pest.uid);
      let view = this.#pests.get(pest.uid);
      if (view === undefined) {
        view = this.#createPest(pest);
      }
      // Ease toward the current column (moths change aisle in one tick).
      view.displayCol += (pest.col - view.displayCol) * 0.18;
      if (Math.abs(pest.col - view.displayCol) < 0.01) {
        view.displayCol = pest.col;
      }
      const y = pest.prevY + (pest.y - pest.prevY) * alpha;
      const sprite = view.sprite;
      const flying = pest.def.flying === true;
      const chewing = pest.chewing !== 0;
      const t = time / 1000 + view.phase;
      let wobble: number;
      let bob = 0;
      if (flying) {
        wobble = Math.sin(t * 3) * 0.06;
        sprite.setScale(sprite.getData('baseScale') * (0.82 + Math.abs(Math.sin(t * 14)) * 0.18), sprite.getData('baseScale'));
        bob = Math.sin(t * 2.4) * geo.cell * 0.05;
      } else {
        const speed = chewing ? 16 : 8;
        wobble = Math.sin(t * speed) * (chewing ? 0.1 : 0.06);
        bob = chewing ? Math.abs(Math.sin(t * speed)) * -geo.cell * 0.04 : 0;
      }
      sprite.setRotation(wobble);
      sprite.setPosition(geo.colX(view.displayCol), geo.rowY(y) + bob);
      if (!flying) {
        sprite.setDepth(DEPTH.ground + y / 100 + 0.001);
      }
      const hitAge = tick - pest.lastHitTick;
      if (pest.lastHitTick >= 0 && hitAge < 5) {
        sprite.setTintFill(0xffffff);
      } else {
        sprite.clearTint();
      }
    }
    for (const [uid, view] of this.#pests) {
      if (!seen.has(uid)) {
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
    sprite.setScale(baseScale).setData('baseScale', baseScale);
    const view: PestView = { pest, sprite, displayCol: pest.col, phase: (pest.uid * 0.6180339) % 1 * 10 };
    this.#pests.set(pest.uid, view);
    return view;
  }

  // ------------------------------------------------------------ projectiles

  #syncProjectiles(alpha: number): void {
    const geo = this.geometry;
    const seen = new Set<number>();
    for (const projectile of this.#sim.projectiles) {
      seen.add(projectile.uid);
      let sprite = this.#projectiles.get(projectile.uid);
      if (sprite === undefined) {
        sprite = this.#takeProjectile(projectile);
      }
      const y = projectile.prevY + (projectile.y - projectile.prevY) * alpha;
      sprite.setPosition(geo.colX(projectile.col), geo.rowY(y));
      sprite.setVisible(y > -0.2);
    }
    for (const [uid, sprite] of this.#projectiles) {
      if (!seen.has(uid)) {
        sprite.setVisible(false);
        this.#projectilePool.push(sprite);
        this.#projectiles.delete(uid);
      }
    }
  }

  #takeProjectile(projectile: Projectile): Phaser.GameObjects.Image {
    const sprite = this.#projectilePool.pop() ?? this.#scene.add.image(0, 0, 'band').setDepth(DEPTH.projectiles);
    sprite.setVisible(true);
    this.#projectiles.set(projectile.uid, sprite);
    return sprite;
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
      const x = view.sprite.x - width / 2;
      const y = view.sprite.y + geo.cell * 0.36;
      this.#bar(g, x, y, width, defender.hp / defender.def.hp, COLORS.good);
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
