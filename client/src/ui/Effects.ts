import * as Phaser from 'phaser';
import type { Simulation } from '../sim/simulation';
import type { Defender, Pest, SimEvent } from '../sim/types';
import { DEPTH, type BoardView } from './BoardView';
import type { Hud } from './Hud';
import { labelTexture } from './labels';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_WIDTH } from './layout';

/*
 * One-off visual feedback for simulation events: floating numbers, puffs,
 * sparks, gusts, a lamp being zapped, pages torn off the desk and wave
 * banners. Particles are pooled images moved by a tiny integrator instead of
 * tweens, so a crowded board does not allocate every frame.
 */

export interface EffectsOptions {
  /** Endless mode shows the points each pest is worth as it falls. */
  readonly showPoints: boolean;
}

interface BurstOptions {
  /** Lifetime in ms. */
  readonly life: number;
  /** Velocity in px per second. */
  readonly vx?: number;
  readonly vy?: number;
  /** Downward acceleration in px per second squared. */
  readonly gravity?: number;
  readonly scale?: readonly [number, number];
  readonly alpha?: readonly [number, number];
  /** Fraction of the lifetime before the alpha starts to change. */
  readonly fadeAt?: number;
  /** Radians per second. */
  readonly spin?: number;
  readonly rotation?: number;
  readonly tint?: number;
  readonly depth?: number;
  readonly additive?: boolean;
  /** Ms before it appears. */
  readonly delay?: number;
  /** Fly to this point along an arc instead of moving by velocity. */
  readonly to?: { readonly x: number; readonly y: number };
}

interface Particle {
  sprite: Phaser.GameObjects.Image;
  /** Pooled particles go back to the pool; adopted board sprites are destroyed. */
  pooled: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  scaleFrom: number;
  scaleTo: number;
  baseScaleX: number;
  baseScaleY: number;
  alphaFrom: number;
  alphaTo: number;
  fadeAt: number;
  spin: number;
  fromX: number;
  fromY: number;
  toX: number | null;
  toY: number;
}

interface Zap {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  age: number;
  readonly life: number;
}

interface Theft {
  x: number;
  y: number;
  amount: number;
  wait: number;
}

const MAX_PARTICLES = 320;
const THEFT_LABEL_MS = 450;

export class Effects {
  readonly #scene: Phaser.Scene;
  readonly #board: BoardView;
  readonly #hud: Hud;
  readonly #sim: Simulation;
  readonly #options: EffectsOptions;
  readonly #active: Particle[] = [];
  readonly #pool: Particle[] = [];
  readonly #zapGraphics: Phaser.GameObjects.Graphics;
  readonly #zaps: Zap[] = [];
  readonly #thefts = new Map<number, Theft>();
  #banner: Phaser.GameObjects.Container | null = null;

  constructor(scene: Phaser.Scene, board: BoardView, hud: Hud, sim: Simulation, options: EffectsOptions) {
    this.#scene = scene;
    this.#board = board;
    this.#hud = hud;
    this.#sim = sim;
    this.#options = options;
    this.#zapGraphics = scene.add.graphics().setDepth(DEPTH.effects + 2);
  }

  /** Number of particles in flight (for tests of the pool cap and the benchmark readout). */
  get activeCount(): number {
    return this.#active.length;
  }

  handle(event: SimEvent): void {
    switch (event.type) {
      case 'placed':
        this.#landed(event.defender);
        break;
      case 'removed':
        this.#removed(event.defender, event.refund);
        break;
      case 'defenderDestroyed':
        this.#destroyed(event.defender);
        break;
      case 'inkProduced':
        this.#inkProduced(event.defender, event.amount);
        break;
      case 'inkStolen':
        this.#inkStolen(event.pest, event.amount);
        break;
      case 'staple':
        this.#staple(event.pest);
        break;
      case 'hit':
        this.#hit(event.pest, event.damage, event.dark);
        break;
      case 'gust':
        this.#gust(event.defender, event.pushed);
        break;
      case 'pestSpawned':
        if (event.fromSplit) {
          this.#splitChild(event.pest);
        }
        break;
      case 'pestDied':
        this.#pestDied(event.pest, event.points);
        break;
      case 'pestSplit':
        this.#split(event.pest);
        break;
      case 'pageEaten':
        this.#pageEaten(event.pest, event.pagesLeft);
        break;
      case 'mothSteered':
        this.#steered(event.pest);
        break;
      case 'lampKnockedOut':
        this.#knockout(event.lamp, event.by);
        break;
      case 'lampRestored':
        this.#restored(event.lamp);
        break;
      case 'waveStarted':
        this.#waveStarted(event.wave, event.total, event.boss);
        break;
      case 'waveCleared':
        this.#waveCleared(event.bonus);
        break;
      case 'won':
        this.#dawn();
        break;
      case 'lost':
        this.#bookEaten();
        break;
      // Projectiles are drawn by the board, and the tray shows a card unlocking.
      case 'shot':
      case 'unlocked':
        break;
    }
  }

  /** A ring of sparks, such as on a card that has just become available. */
  sparkle(x: number, y: number): void {
    this.#radial('spark', x, y, 12, 150, { life: 520, scale: [0.8, 0.2], alpha: [1, 0], tint: COLORS.amberLight, additive: true, depth: DEPTH.overlay });
  }

  /** Advances every effect by `dt` ms of game time (0 while paused). */
  update(dt: number): void {
    const step = dt / 1000;
    const active = this.#active;
    let kept = 0;
    for (let i = 0; i < active.length; i++) {
      const p = active[i];
      if (p === undefined) {
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        this.#retire(p);
        continue;
      }
      active[kept++] = p;
      if (p.age < 0) {
        continue;
      }
      const t = p.age / p.life;
      if (p.toX !== null) {
        const eased = t * t;
        p.x = p.fromX + (p.toX - p.fromX) * eased;
        p.y = p.fromY + (p.toY - p.fromY) * eased - Math.sin(Math.PI * t) * 50;
      } else {
        p.vy += p.gravity * step;
        p.x += p.vx * step;
        p.y += p.vy * step;
      }
      const scale = p.scaleFrom + (p.scaleTo - p.scaleFrom) * t;
      const fade = t <= p.fadeAt ? 0 : (t - p.fadeAt) / (1 - p.fadeAt);
      p.sprite
        .setVisible(true)
        .setPosition(p.x, p.y)
        .setScale(p.baseScaleX * scale, p.baseScaleY * scale)
        .setAlpha(p.alphaFrom + (p.alphaTo - p.alphaFrom) * fade);
      if (p.spin !== 0) {
        p.sprite.rotation += p.spin * step;
      }
    }
    active.length = kept;
    this.#updateThefts(dt);
    this.#drawZaps(dt);
  }

  /** A large title across the board, such as "Wave 2". */
  banner(title: string, subtitle: string, tone: 'normal' | 'boss' | 'good' = 'normal'): void {
    const scene = this.#scene;
    this.#banner?.destroy();
    const geo = this.#board.geometry;
    const container = scene.add.container(GAME_WIDTH / 2, geo.y + geo.cell * 2.3).setDepth(DEPTH.effects + 5);
    const color = tone === 'boss' ? CSS_COLORS.danger : tone === 'good' ? CSS_COLORS.good : CSS_COLORS.cream;
    const heading = scene.add
      .text(0, subtitle === '' ? 0 : -14, title, { fontFamily: FONT_SERIF, fontSize: '44px', color, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setShadow(0, 3, '#000000', 8, false, true);
    const width = Math.max(300, heading.width + 70);
    const height = subtitle === '' ? 78 : 104;
    const plate = scene.add.graphics();
    plate.fillStyle(COLORS.night, 0.74);
    plate.fillRoundedRect(-width / 2, -height / 2, width, height, 16);
    plate.lineStyle(2, tone === 'boss' ? COLORS.danger : COLORS.amberDeep, 0.7);
    plate.strokeRoundedRect(-width / 2, -height / 2, width, height, 16);
    container.add([plate, heading]);
    if (subtitle !== '') {
      container.add(
        scene.add.text(0, 30, subtitle, { fontFamily: FONT_SANS, fontSize: '20px', color: CSS_COLORS.amberLight }).setOrigin(0.5),
      );
    }
    container.setAlpha(0).setScale(0.9);
    this.#banner = container;
    scene.tweens.chain({
      targets: container,
      tweens: [
        { alpha: 1, scale: 1, duration: 240, ease: 'Back.Out' },
        { alpha: 0, y: container.y - 24, duration: 420, delay: 1400, ease: 'Quad.In' },
      ],
      onComplete: () => {
        container.destroy();
        if (this.#banner === container) {
          this.#banner = null;
        }
      },
    });
  }

  // ------------------------------------------------------------ particles

  #spawn(texture: string, x: number, y: number, o: BurstOptions): Particle | null {
    if (this.#active.length >= MAX_PARTICLES) {
      return null;
    }
    let p = this.#pool.pop();
    if (p === undefined) {
      p = {
        sprite: this.#scene.add.image(x, y, texture),
        pooled: true,
        age: 0,
        life: 1,
        x,
        y,
        vx: 0,
        vy: 0,
        gravity: 0,
        scaleFrom: 1,
        scaleTo: 1,
        baseScaleX: 1,
        baseScaleY: 1,
        alphaFrom: 1,
        alphaTo: 0,
        fadeAt: 0,
        spin: 0,
        fromX: x,
        fromY: y,
        toX: null,
        toY: 0,
      };
    }
    const sprite = p.sprite;
    sprite
      .setTexture(texture)
      .setPosition(x, y)
      .setDepth(o.depth ?? DEPTH.effects)
      .setRotation(o.rotation ?? 0)
      .setBlendMode(o.additive === true ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
    if (o.tint === undefined) {
      sprite.clearTint();
    } else {
      sprite.setTint(o.tint);
    }
    this.#configure(p, x, y, o);
    p.baseScaleX = 1;
    p.baseScaleY = 1;
    sprite.setScale(p.scaleFrom).setAlpha(p.alphaFrom).setVisible(p.age >= 0);
    this.#active.push(p);
    return p;
  }

  /** Animates a sprite released by the board (a dying pest, a removed defender), then destroys it. */
  #adopt(sprite: Phaser.GameObjects.Image, o: BurstOptions): void {
    const p: Particle = {
      sprite,
      pooled: false,
      age: 0,
      life: 1,
      x: sprite.x,
      y: sprite.y,
      vx: 0,
      vy: 0,
      gravity: 0,
      scaleFrom: 1,
      scaleTo: 1,
      baseScaleX: sprite.scaleX,
      baseScaleY: sprite.scaleY,
      alphaFrom: 1,
      alphaTo: 0,
      fadeAt: 0,
      spin: 0,
      fromX: sprite.x,
      fromY: sprite.y,
      toX: null,
      toY: 0,
    };
    this.#configure(p, sprite.x, sprite.y, o);
    this.#active.push(p);
  }

  #configure(p: Particle, x: number, y: number, o: BurstOptions): void {
    p.age = -(o.delay ?? 0);
    p.life = o.life;
    p.x = x;
    p.y = y;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.gravity = o.gravity ?? 0;
    p.scaleFrom = o.scale?.[0] ?? 1;
    p.scaleTo = o.scale?.[1] ?? 1;
    p.alphaFrom = o.alpha?.[0] ?? 1;
    p.alphaTo = o.alpha?.[1] ?? 0;
    p.fadeAt = Math.min(0.95, Math.max(0, o.fadeAt ?? 0));
    p.spin = o.spin ?? 0;
    p.fromX = x;
    p.fromY = y;
    p.toX = o.to?.x ?? null;
    p.toY = o.to?.y ?? 0;
  }

  #retire(p: Particle): void {
    if (p.pooled) {
      p.sprite.setVisible(false);
      this.#pool.push(p);
    } else {
      p.sprite.destroy();
    }
  }

  #label(text: string, x: number, y: number, color: string, size: number, life = 760): void {
    const key = labelTexture(this.#scene.textures, text, color, size);
    this.#spawn(key, x, y, { life, vy: -46, fadeAt: 0.45, alpha: [1, 0], depth: DEPTH.effects + 3 });
  }

  /** Several particles flying out from a point. */
  #radial(texture: string, x: number, y: number, count: number, speed: number, o: BurstOptions): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const v = speed * (0.6 + Math.random() * 0.4);
      this.#spawn(texture, x, y, { ...o, vx: Math.cos(angle) * v + (o.vx ?? 0), vy: Math.sin(angle) * v + (o.vy ?? 0) });
    }
  }

  #cellCentre(defender: Defender): { x: number; y: number } {
    return this.#board.cellCentre(defender.col, defender.row);
  }

  // ------------------------------------------------------------ defenders

  #landed(defender: Defender): void {
    const c = this.#cellCentre(defender);
    const foot = c.y + this.#board.geometry.cell * 0.34;
    for (let i = -2; i <= 2; i++) {
      this.#spawn('puff', c.x + i * 8, foot, { life: 420, vx: i * 55, vy: -16, scale: [0.26, 0.6], alpha: [0.45, 0], tint: COLORS.creamDark });
    }
  }

  #removed(defender: Defender, refund: number): void {
    const c = this.#cellCentre(defender);
    const sprite = this.#board.releaseDefender(defender.uid);
    if (sprite !== null) {
      this.#adopt(sprite, { life: 320, vy: -70, scale: [1, 0.7], alpha: [1, 0] });
    }
    this.#radial('spark', c.x, c.y, 6, 120, { life: 360, scale: [0.6, 0.2], alpha: [1, 0], tint: COLORS.amberLight, additive: true });
    this.#label(`+${refund}`, c.x, c.y - 12, CSS_COLORS.amberLight, 24);
    this.#hud.flashInk(true);
  }

  #destroyed(defender: Defender): void {
    const c = this.#cellCentre(defender);
    const sprite = this.#board.releaseDefender(defender.uid);
    if (sprite !== null) {
      this.#adopt(sprite, { life: 380, gravity: 300, spin: 1.4, scale: [1, 0.55], alpha: [1, 0], fadeAt: 0.2 });
    }
    for (let i = 0; i < 7; i++) {
      this.#spawn('scrap', c.x + (Math.random() - 0.5) * 30, c.y, {
        life: 700,
        vx: (Math.random() - 0.5) * 240,
        vy: -60 - Math.random() * 120,
        gravity: 620,
        spin: (Math.random() - 0.5) * 14,
        rotation: Math.random() * 6,
        alpha: [1, 0],
        fadeAt: 0.5,
      });
    }
    this.#spawn('puff', c.x, c.y + 10, { life: 520, scale: [0.5, 1.3], alpha: [0.5, 0], tint: 0x8a7a66 });
  }

  #inkProduced(defender: Defender, amount: number): void {
    const c = this.#cellCentre(defender);
    this.#label(`+${amount}`, c.x, c.y - 28, CSS_COLORS.amberLight, 22);
    const target = this.#hud.inkIcon;
    this.#spawn('icon-ink-small', c.x, c.y - 20, { life: 680, to: { x: target.x, y: target.y }, scale: [1.2, 1], alpha: [1, 0.6], fadeAt: 0.8, depth: DEPTH.hud + 1 });
    this.#hud.flashInk(true);
  }

  #inkStolen(pest: Pest, amount: number): void {
    const at = this.#board.pestPosition(pest);
    const theft = this.#thefts.get(pest.uid);
    if (theft === undefined) {
      this.#thefts.set(pest.uid, { x: at.x, y: at.y, amount, wait: 0 });
    } else {
      theft.x = at.x;
      theft.y = at.y;
      theft.amount += amount;
    }
  }

  /** Shows stolen Ink as one "-n" every so often per leech instead of a label every few ticks. */
  #updateThefts(dt: number): void {
    for (const [uid, theft] of this.#thefts) {
      theft.wait -= dt;
      if (theft.wait > 0) {
        continue;
      }
      if (theft.amount <= 0) {
        this.#thefts.delete(uid);
        continue;
      }
      this.#label(`-${theft.amount}`, theft.x + 14, theft.y - 20, CSS_COLORS.danger, 20);
      this.#spawn('icon-ink-small', theft.x, theft.y + 16, { life: 500, vy: -30, scale: [0.9, 0.5], alpha: [0.9, 0], tint: 0xff8a7a });
      this.#hud.flashInk(false);
      theft.amount = 0;
      theft.wait = THEFT_LABEL_MS;
    }
  }

  #staple(pest: Pest): void {
    const at = this.#board.pestPosition(pest);
    this.#spawn('spark', at.x, at.y + 12, { life: 200, scale: [0.6, 1.2], alpha: [1, 0], spin: 5, tint: 0xe6edff, additive: true });
  }

  #gust(fan: Defender, pushed: readonly Pest[]): void {
    const c = this.#cellCentre(fan);
    const geo = this.#board.geometry;
    const reach = (fan.def.gust?.radius ?? 3) * geo.cell;
    const life = 520;
    for (let i = 0; i < 9; i++) {
      const x = c.x + (Math.random() - 0.5) * geo.cell * 1.8;
      this.#spawn('streak', x, c.y - geo.cell * 0.3, {
        life,
        vy: -reach / (life / 1000),
        scale: [0.8, 1.3],
        alpha: [0.7, 0],
        fadeAt: 0.35,
        tint: 0xcfe0ff,
        delay: i * 22,
      });
    }
    for (const pest of pushed) {
      const at = this.#board.pestPosition(pest);
      this.#spawn('streak', at.x - 10, at.y + 24, { life: 360, vy: -220, alpha: [0.8, 0], tint: 0xffffff });
      this.#spawn('streak', at.x + 10, at.y + 30, { life: 360, vy: -220, alpha: [0.8, 0], tint: 0xffffff, delay: 40 });
    }
  }

  // ------------------------------------------------------------ pests

  #hit(pest: Pest, damage: number, dark: boolean): void {
    const at = this.#board.pestPosition(pest);
    const x = at.x + (Math.random() - 0.5) * 16;
    // Dim, smaller numbers in the dark: the hit only did half damage there.
    this.#label(String(Math.round(damage)), x, at.y - 20, dark ? CSS_COLORS.muted : CSS_COLORS.amberLight, dark ? 15 : 19, 560);
    this.#spawn('spark', at.x, at.y + 6, {
      life: 160,
      scale: [0.35, 0.75],
      alpha: [0.9, 0],
      tint: dark ? 0x8e9bc0 : 0xffd38a,
      additive: !dark,
      rotation: Math.random(),
    });
  }

  #splitChild(pest: Pest): void {
    const at = this.#board.pestPosition(pest);
    this.#spawn('puff', at.x, at.y, { life: 380, scale: [0.3, 0.7], alpha: [0.5, 0], tint: 0x9a8a78 });
  }

  #pestDied(pest: Pest, points: number): void {
    const at = this.#board.pestPosition(pest);
    const sprite = this.#board.releasePest(pest.uid);
    if (sprite !== null) {
      sprite.clearTint();
      this.#adopt(sprite, { life: 340, vy: -24, spin: pest.def.flying === true ? 6 : 3, scale: [1, 0.35], alpha: [1, 0] });
    }
    this.#spawn('puff', at.x, at.y, { life: 420, scale: [0.4, 1], alpha: [0.55, 0], tint: 0xd9c49a });
    this.#radial('spark', at.x, at.y, pest.def.boss === true ? 14 : 4, pest.def.boss === true ? 260 : 100, {
      life: 380,
      scale: [0.55, 0.2],
      alpha: [1, 0],
      tint: COLORS.amberLight,
      additive: true,
    });
    if (this.#options.showPoints && points > 0) {
      this.#label(`+${points}`, at.x, at.y - 30, CSS_COLORS.amber, 18);
    }
    if (pest.def.boss === true) {
      this.#scene.cameras.main.flash(260, 255, 211, 138);
      this.banner(`${pest.def.name} is beaten`, 'The library breathes again', 'good');
    }
  }

  #split(pest: Pest): void {
    const at = this.#board.pestPosition(pest);
    this.#radial('puff', at.x, at.y, 7, 150, { life: 620, scale: [0.4, 1.1], alpha: [0.55, 0], tint: 0x9a8a78 });
    this.#scene.cameras.main.shake(140, 0.003);
  }

  #pageEaten(pest: Pest, pagesLeft: number): void {
    const sprite = this.#board.releasePest(pest.uid);
    if (sprite !== null) {
      this.#adopt(sprite, { life: 300, vy: 110, scale: [1, 0.4], alpha: [1, 0] });
    }
    const page = this.#hud.nextPagePosition(pagesLeft + 1);
    this.#spawn('icon-page', page.x, page.y, { life: 950, vy: -110, gravity: 80, spin: 4.5, alpha: [1, 0], fadeAt: 0.4, depth: DEPTH.hud + 1 });
    for (let i = 0; i < 6; i++) {
      this.#spawn('scrap', page.x, page.y, {
        life: 750,
        vx: (Math.random() - 0.5) * 240,
        vy: -70 - Math.random() * 120,
        gravity: 420,
        spin: (Math.random() - 0.5) * 14,
        rotation: Math.random() * 6,
        alpha: [1, 0],
        fadeAt: 0.5,
        depth: DEPTH.hud + 1,
      });
    }
    this.#scene.cameras.main.shake(220, 0.007);
  }

  #steered(pest: Pest): void {
    const at = this.#board.pestPosition(pest);
    this.#radial('spark', at.x, at.y, 3, 60, { life: 420, scale: [0.5, 0.15], alpha: [0.9, 0], tint: COLORS.amberLight, additive: true });
  }

  // ------------------------------------------------------------ lamps

  #knockout(lamp: Defender, by: Pest): void {
    const from = this.#board.pestPosition(by);
    const to = this.#cellCentre(lamp);
    this.#zaps.push({ x0: from.x, y0: from.y, x1: to.x, y1: to.y - 22, age: 0, life: 340 });
    this.#radial('spark', to.x, to.y - 22, 7, 170, { life: 420, scale: [0.7, 0.2], alpha: [1, 0], tint: 0xbfd8ff, additive: true });
    this.#spawn('puff', to.x, to.y - 30, { life: 1000, vy: -36, scale: [0.3, 0.95], alpha: [0.6, 0], tint: 0x555b70 });
  }

  #restored(lamp: Defender): void {
    const c = this.#cellCentre(lamp);
    this.#spawn('glow', c.x, c.y - 10, { life: 480, scale: [0.2, 0.9], alpha: [0.8, 0], additive: true, depth: DEPTH.glow + 1 });
  }

  /** Crackling bolts from the Great Weevil to the lamp it knocks out, redrawn with fresh jitter each frame. */
  #drawZaps(dt: number): void {
    const g = this.#zapGraphics;
    g.clear();
    let kept = 0;
    for (const zap of this.#zaps) {
      zap.age += dt;
      if (zap.age >= zap.life) {
        continue;
      }
      this.#zaps[kept++] = zap;
      const fade = 1 - zap.age / zap.life;
      const points: { x: number; y: number }[] = [];
      const segments = 7;
      const dx = zap.x1 - zap.x0;
      const dy = zap.y1 - zap.y0;
      const length = Math.hypot(dx, dy) || 1;
      const nx = -dy / length;
      const ny = dx / length;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const offset = i === 0 || i === segments ? 0 : (Math.random() - 0.5) * 26;
        points.push({ x: zap.x0 + dx * t + nx * offset, y: zap.y0 + dy * t + ny * offset });
      }
      g.lineStyle(6, 0x7fa8ff, 0.35 * fade);
      g.strokePoints(points);
      g.lineStyle(2, 0xffffff, fade);
      g.strokePoints(points);
    }
    this.#zaps.length = kept;
  }

  // ------------------------------------------------------------ waves

  #waveStarted(wave: number, total: number | null, boss: boolean): void {
    if (boss) {
      const name = this.#sim.data.pests.find((def) => def.boss === true)?.name ?? 'Something big';
      this.banner(`${name} approaches`, `Wave ${wave} · keep the lamps lit`, 'boss');
      return;
    }
    const subtitle = total === null ? '' : wave === total && total > 1 ? 'The last wave of the night' : `of ${total}`;
    this.banner(`Wave ${wave}`, subtitle);
  }

  // ------------------------------------------------------------ the end of the night

  /** A wash over the board that the result card appears on top of. Light adds to the board; shadow covers it. */
  #wash(kind: 'light' | 'shadow', top: number, bottom: number, alphaTop: number, alphaBottom: number, duration: number): void {
    const geo = this.#board.geometry;
    const wash = this.#scene.add.graphics().setDepth(DEPTH.effects - 1).setAlpha(0);
    if (kind === 'light') {
      wash.setBlendMode(Phaser.BlendModes.ADD);
    }
    wash.fillGradientStyle(top, top, bottom, bottom, alphaTop, alphaTop, alphaBottom, alphaBottom);
    wash.fillRect(geo.x, geo.y, geo.width, geo.height);
    this.#scene.tweens.add({ targets: wash, alpha: 1, duration, ease: 'Sine.Out' });
  }

  /** Won: morning light reaches the aisles and the saved pages glint. */
  #dawn(): void {
    this.#wash('light', COLORS.amberDeep, COLORS.amber, 0.36, 0.12, 1100);
    this.#scene.cameras.main.flash(450, 255, 236, 200);
    const pages = this.#sim.pages;
    for (let i = 1; i <= pages; i++) {
      const page = this.#hud.nextPagePosition(i);
      for (let k = 0; k < 4; k++) {
        this.#spawn('spark', page.x + (Math.random() - 0.5) * 18, page.y - 6, {
          life: 900,
          delay: k * 110 + i * 40,
          vx: (Math.random() - 0.5) * 40,
          vy: -80 - Math.random() * 70,
          scale: [0.9, 0.25],
          alpha: [1, 0],
          fadeAt: 0.3,
          tint: COLORS.amberLight,
          additive: true,
          depth: DEPTH.hud + 1,
        });
      }
    }
    const total = this.#sim.data.balance.pages;
    this.banner('First light', pages >= total ? 'Every page is safe' : `${pages} of ${total} pages saved`, 'good');
  }

  /** Lost: the lamps seem to gutter and a cold shadow falls over the aisles. */
  #bookEaten(): void {
    this.#wash('shadow', COLORS.night, COLORS.danger, 0.55, 0.3, 900);
    this.#scene.cameras.main.shake(420, 0.01);
    this.#scene.cameras.main.flash(260, 120, 24, 24);
    const subtitle = this.#sim.mode.kind === 'endless' ? `The library held until wave ${this.#sim.waves.waveNumber}` : 'The pests have the book';
    this.banner('Not a page left', subtitle, 'boss');
  }

  #waveCleared(bonus: number): void {
    if (bonus > 0) {
      const icon = this.#hud.inkIcon;
      this.#label(`Wave bonus +${bonus}`, GAME_WIDTH / 2, icon.y + 46, CSS_COLORS.good, 22, 1200);
    }
  }
}
